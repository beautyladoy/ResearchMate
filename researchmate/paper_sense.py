"""Local-only PDF detection, indexing and bounded question retrieval."""
import ctypes
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import sqlite3
import threading
import time
import unicodedata
from urllib.parse import unquote, urlsplit
import winreg

from .chat_papers import poppler
from . import paper_library

def norm(s):
    return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', s).casefold())

def digest(s):
    return hashlib.sha256(s.encode('utf-8')).hexdigest()

def revision(path):
    s = path.stat()
    return f"{s.st_size}-{s.st_mtime_ns}"

def local_pdf(file):
    raw = str(file or '')
    if not re.match(r'^[a-zA-Z]:[\\/]', raw) or not raw.lower().endswith('.pdf'):
        return None
    try:
        p = Path(raw)
        if p.is_file() and 0 < p.stat().st_size <= 256*1024*1024:
            return p.resolve()
    except (OSError, ValueError):
        pass
    return None

def read_json(file):
    try:
        return json.loads(file.read_text('utf-8-sig'))
    except (OSError, ValueError):
        return {}

@lru_cache(maxsize=3)
def storage_names(storage, directory_version, minute):
    # An import can precede both session.json and the database checkpoint.
    # Cache names only. Do not open documents to identify the active tab.
    names={}
    with os.scandir(storage) as folders:
        for folder in folders:
            if not re.fullmatch('[A-Z0-9]{8}',folder.name):continue
            try:
                if not folder.is_dir(follow_symlinks=False):continue
                with os.scandir(folder.path) as files:
                    for entry in files:
                        if entry.name.lower().endswith('.pdf') and entry.is_file(follow_symlinks=False):
                            names.setdefault(norm(entry.name[:-4]),[]).append(Path(entry.path))
            except OSError:continue
    return names

def zotero_files(title,libraries):
    # Zotero moves the creator and optional year from the end of the tab
    # to the front of the filename. Preserve separators inside the title.
    title=re.sub(r'(?i)\.pdf$','',title).strip()
    keys={norm(title)}
    bare=''
    parts=re.split(r'\s+[-–—]\s+',title)
    if len(parts)>=2:
        dated=bool(re.fullmatch(r'\d{4}[a-z]?',parts[-1],re.I))
        count=2 if dated and len(parts)>=3 else 1
        body=norm(' '.join(parts[:-count]))
        keys.add(norm(' '.join(parts[-count:]))+body)
        # Avoid dropping a subtitle on an undated tab when matching a
        # title-only file. Only strip a recognizable bibliographic suffix.
        if dated or re.search(r'(?:等|et al\.?)$',parts[-1],re.I):
            bare=body
    exact,plain=set(),set()
    for library in libraries:
        storage=library/'storage'
        try:
            names=storage_names(storage,storage.stat().st_mtime_ns,int(time.monotonic()/60))
        except OSError:continue
        for key in keys:
            if key:exact.update(names.get(key,()))
        if len(bare)>=12:plain.update(names.get(bare,()))
    for candidates in (exact,plain):
        paths=sorted({p for f in candidates if (p:=local_pdf(f))})
        if paths:return paths
    return []

def zotero(title,choices=None):
    root = Path(os.environ["APPDATA"])/'Zotero/Zotero/Profiles'
    libraries=set()
    for profile in root.glob('*'):
        if not profile.is_dir():continue
        library = Path.home()/'Zotero'
        try:prefs=(profile/'prefs.js').read_text('utf8',errors='ignore')
        except OSError:prefs=''
        custom=re.search(r'user_pref\("extensions.zotero.dataDir", (".*?")\);',prefs)
        if custom and 'user_pref("extensions.zotero.useDataDir", true)' in prefs:
            try:library=Path(json.loads(custom[1]))
            except ValueError:continue
        if not library.is_absolute():continue
        libraries.add(library)
        data = read_json(profile/'session.json')
        tabs = [tab for window in data.get('windows',[]) for tab in window.get('tabs',[])
                if tab.get('type')=='reader' and norm(tab.get('title',''))==norm(title)]
        active = [t for t in tabs if t.get('selected')]
        if len(active)==1:
            tabs=active
        if len(tabs)!=1:
            continue
        dbfile=library/'zotero.sqlite'
        if not dbfile.is_file(): continue
        # Only read the on-disk snapshot. Zotero can hold an exclusive lock.
        try:
            db=sqlite3.connect(dbfile.as_uri()+'?mode=ro&immutable=1',uri=True,timeout=.1)
            try:
                row=db.execute("SELECT i.key,a.path FROM itemAttachments a JOIN items i USING(itemID) WHERE i.itemID=?",
                               (tabs[0].get('data',{}).get('itemID'),)).fetchone()
            finally:
                db.close()
        except sqlite3.Error:continue
        if row and row[1]:
            key,raw=row
            folder=library/'storage'/key
            path=local_pdf(folder/raw[8:] if raw.startswith('storage:') else raw)
            if path:return path,folder/'.zotero-reader-state'
    paths=zotero_files(title,libraries or {Path.home()/'Zotero'})
    if len(paths)==1:return paths[0],paths[0].parent/'.zotero-reader-state'
    if choices is not None:choices.extend(paths)
    return None,None

def wps_files(name):
    if Path(name).name!=name or not name.lower().endswith('.pdf'):return []
    paths=set()
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r"Software\Kingsoft\Office\6.0\pdf\RecentFiles\files") as root:
            for i in range(min(200,winreg.QueryInfoKey(root)[0])):
                with winreg.OpenKey(root,winreg.EnumKey(root,i)) as entry:
                    try: raw=winreg.QueryValueEx(entry,"path")[0]
                    except OSError: continue
                    if Path(raw).name.casefold()==name.casefold():
                        paths.add(raw)
    except OSError: pass
    recent=Path(os.environ["APPDATA"])/'Microsoft/Windows/Recent'/(name+'.lnk')
    if recent.exists():
        try:
            from win32com.client import Dispatch
            target=Dispatch("WScript.Shell").CreateShortcut(str(recent)).TargetPath
            if Path(target).name.casefold()==name.casefold():paths.add(target)
        except Exception: pass
    return sorted({p for f in paths if (p:=local_pdf(f))})

def connect(profile):
    return sqlite3.connect(profile/'paper-library'/'index.sqlite3',timeout=2)

def init(profile):
    (profile/'paper-library').mkdir(exist_ok=True,parents=True)
    db=connect(profile)
    db.executescript("""
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY,path TEXT,title TEXT,rev TEXT,page INTEGER DEFAULT 0,
        total INTEGER DEFAULT 0,status TEXT,used REAL,cost INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS pages(doc TEXT,n INTEGER,body TEXT,match TEXT,PRIMARY KEY(doc,n));
    CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
    """)
    paper_library.setup(db)
    return db

def index_pdf(profile, doc, path, rev):
    start=time.monotonic()
    try:
        data=poppler("pdftotext",["-enc","UTF-8","-l","1500",str(path),"-"])
        if len(data)>32*1024*1024: raise ValueError()
        pages=data.decode('utf-8-sig','replace').split('\f')
        if pages and not pages[-1].strip():pages.pop()
        if not pages: raise ValueError()
        bodies=[re.sub(r'\s+',' ',re.sub(r'(?<=[a-z])-\r?\n(?=[a-z])','',s)).strip()[:60000] for s in pages]
        rows=[(doc,i,b,norm(b)) for i,b in enumerate(bodies,1)]
        status='ready' if any(len(r[3])>=12 for r in rows) else 'scan'
        if revision(path)!=rev:return
    except (ValueError,OSError,TimeoutError):
        rows=[];status='error'
    db=connect(profile)
    try:
        with db:
            if not db.execute("UPDATE docs SET total=?,status=?,cost=? WHERE id=? AND rev=?",
                              (len(rows),status,int(1000*(time.monotonic()-start)),doc,rev)).rowcount:return
            db.execute("DELETE FROM pages WHERE doc=?",(doc,))
            db.executemany("INSERT INTO pages VALUES(?,?,?,?)",rows)
    finally: db.close()

def locate(db,doc,text,current=0):
    target=norm(text)
    if len(target)<3:return 0
    matches=[r[0] for r in db.execute("SELECT n FROM pages WHERE doc=? AND instr(match,?)>0 LIMIT 32",(doc,target))]
    return matches[0] if len(matches)==1 else current if current in matches else 0

def context(profile, paper, question):
    """Retrieve only from the exact revision displayed at submit time."""
    doc=paper['id']
    db=connect(profile)
    start=time.monotonic()
    try:
        db.execute('BEGIN')
        row=db.execute("SELECT title,path,rev,total,status FROM docs WHERE id=?",(doc,)).fetchone()
        if not row or row[2]!=paper.get("rev") or (row[1] and revision(Path(row[1]))!=row[2]):
            raise ValueError("论文已经变动，请重新选择或等待识别更新。")
        name,path,rev,total,status=row
        page=int(paper.get('page') or 0)
        selection=str(paper.get('selection') or '')[:2500]
        if status not in ('ready','indexing') and not selection:
            raise ValueError("还没有可用原文，请复制 PDF 中的选段，等索引完成，或改用普通问答。扫描件可用截图提问。")
        parts=[f"当前文献《{name}》，PDF 页码按文件顺序计算。"]
        if selection:parts.append("用户选段："+selection)
        words=set(re.findall(r"[a-z0-9][a-z0-9_.-]{2,}|[\u4e00-\u9fff]{2,}",question.lower()))
        words={w for w in words if w not in ('and','what','how','the','this','that','why','for','from','are')}
        terms=set()
        for word in words:
            if '\u4e00'<=word[0]<='\u9fff' and len(word)>3:
                terms.update(word[i:i+2] for i in range(len(word)-1))
            else:terms.add(word)
        terms=sorted(terms,key=len,reverse=True)[:18]
        scores=[]
        if status=='indexing' and path and not selection:
            first=str(page or 1)
            single=poppler("pdftotext",["-f",first,"-l",first,"-enc","UTF-8",path,"-"])
            body=single.decode("utf8","replace").strip()
            if body:scores.append((1000,int(first),body))
        if status=='ready':
            for n,body in db.execute('SELECT n,body FROM pages WHERE doc=? AND length(body)>0',(doc,)):
                lower=body.lower()
                score=sum(min(5,lower.count(t)) for t in terms)
                if n==page:score+=1000
                elif page and abs(n-page)==1:score+=3
                elif not page and n==1:score+=5
                if score:scores.append((score,n,body))
        cited=[]
        for score,n,body in sorted(scores,key=lambda r:(-r[0],r[1]))[:4]:
            size=4600 if n==page else 1650
            near=body.casefold().find(selection[:45].casefold()) if n==page and selection else -1
            if near<0:near=next((i for t in terms if (i:=body.lower().find(t))>=0),0)
            pos=max(0,min(len(body)-size,near-size//3))
            parts.append(f"[PDF 第 {n} 页"+(" · 当前页" if n==page else "")+"] "+body[pos:pos+size])
            cited.append(n)
        if not cited and not selection:raise ValueError("未找到可读页面，请选择原文或截图。")
        return '\n'.join(parts),cited,round((time.monotonic()-start)*1000)
    finally:db.close()

class Reader:
    def __init__(self,profile,emit):
        self.profile=profile
        self.db=init(profile)
        self.emit=emit
        self.mode=self.get('mode') or 'off'
        self.doc=''
        self.selection=''
        self.source=''
        self.last=None
        self.last_check=0
        self.pagefile=None
        self.seen_page=0
        self.waiting=''
        self.error=''
        self.jobs=queue.LifoQueue()
        self.events=queue.Queue()
        self.queued=set()
        self.pending=''
        self.detect_ms=0
        self.detect_key=None
        self.native_selection=''
        self.choices=[]
        self.webkey=''
        threading.Thread(target=self.worker,daemon=True).start()
        if self.mode=='lock':
            self.pick(self.get('locked'))
        self.publish()

    def get(self,key):
        row=self.db.execute('SELECT v FROM settings WHERE k=?',(key,)).fetchone()
        return row[0] if row else ''
    def set(self,key,value):
        with self.db:self.db.execute('INSERT OR REPLACE INTO settings VALUES(?,?)',(key,value))
    def worker(self):
        while True:
            args=self.jobs.get()
            try:index_pdf(self.profile,*args)
            except Exception:pass
            self.events.put(dict(action='indexed',args=args))
    def pick(self,doc):
        row=self.db.execute("SELECT path,title FROM docs WHERE id=?",(doc,)).fetchone()
        if not row:return
        p=local_pdf(row[0])
        if p:self.open(p,row[1],source='本机')
        else:self.error="文件已移动，请重新关联 PDF。"
    def open(self,path,title,page=0,source='',pagefile=None,remote=''):
        name=str(path) if path else ''
        doc=digest(os.path.normcase(name) if name else remote)
        rev=revision(path) if path else 'remote'
        row=self.db.execute('SELECT rev,status FROM docs WHERE id=?',(doc,)).fetchone()
        changed=doc!=self.doc or not row or row[0]!=rev
        if changed:
            self.selection=self.pending=''
            self.seen_page=0
        self.doc=doc
        self.source=source
        self.pagefile=pagefile
        self.error=''
        self.choices=[]
        if not row or row[0]!=rev:
            with self.db:
                self.db.execute("INSERT OR REPLACE INTO docs(id,path,title,rev,status,used) VALUES(?,?,?,?,?,?)",
                    (doc,name,title,rev,'indexing' if path else 'web',time.time()))
        elif changed:
            with self.db:self.db.execute('UPDATE docs SET used=? WHERE id=?',(time.time(),doc))
        if path and (not row or row[0]!=rev or row[1]=='indexing'):
            job=(doc,path,rev)
            if job not in self.queued:
                self.queued.add(job);self.jobs.put(job)
        self.update_page(page)

    def update_page(self,n=0):
        if self.pagefile:
            n=int(read_json(self.pagefile).get('pageIndex',-1))+1
        if n and n!=self.seen_page:
            self.seen_page=n;self.selection=self.pending=''
            self.page(n)
    def page(self,n):
        with self.db:self.db.execute('UPDATE docs SET page=? WHERE id=? AND (total=0 OR ?<=total)',(max(n,0),self.doc,n))
    def select(self,text):
        if not self.doc:return
        text=text.strip()[:2500]
        row=self.db.execute('SELECT page,status FROM docs WHERE id=?',(self.doc,)).fetchone()
        if not row:return
        page,status=row
        if status=='indexing':self.pending=text;self.selection='';return
        n=locate(self.db,self.doc,text,page) if text else 0
        if n or (text and status=='web' and self.source=='Chrome'):
            self.selection=text;self.error=''
            if n:self.page(n)
        else:
            self.selection=''
            if text:self.error='未能唯一定位选段，试试多复制一句。'
        self.pending=''

    def native(self,title,m):
        packet=read_json(self.profile/'paper-library'/'zotero-current.json')
        if not isinstance(packet,dict) or packet.get('v')!=1:return False
        d=packet.get('reader')
        if not isinstance(d,dict) or abs(time.time()-packet.get('at',0)/1000)>9:return False
        window=re.sub(r'\s+[-–—]\s+Zotero$','',d.get('windowTitle',''))
        if not norm(title) or norm(title) not in {norm(window),norm(d.get('tab',''))}:return False
        path=local_pdf(d.get('path'))
        if not path:return False
        start=time.monotonic()
        key=('Zotero',title,'')
        page=int(d.get('page') or 0)
        changed=self.detect_key!=key or self.source!='Zotero · 原生' or self.doc!=digest(os.path.normcase(str(path)))
        if changed or start-self.last_check>=3:
            self.open(path,title,page,'Zotero · 原生',None if page else path.parent/'.zotero-reader-state')
            paper_library.metadata(self.db,self.doc,revision(path),d)
            self.webkey=''
            self.detect_key=key
            self.last_check=start
            self.detect_ms=round((time.monotonic()-start)*1000)+int(m.get('ms',0))
        else:
            if page:self.pagefile=None
            self.update_page(page)
        text=d.get('text','').strip()[:2500]
        if text and (changed or self.native_selection!=text):
            self.selection=text
            self.pending=self.error=''
        elif not text and self.native_selection and self.selection==self.native_selection:
            self.selection=''
        self.native_selection=text
        if not text and m.get('text'):self.select(m['text'])
        return True

    def detect(self,m):
        app=m['app']
        title=m['title'].strip()
        if app=='Zotero' and self.native(title,m):return
        if self.source=='Zotero · 原生':self.detect_key=None
        self.native_selection=''
        url=m.get('url','')
        key=(app,title,url)
        page=int(m.get('page') or 0)
        if self.detect_key==key and time.monotonic()-self.last_check<3:
            self.update_page(page)
        else:
            start=time.monotonic()
            self.detect_key=key
            self.last_check=start
            path=pagefile=None
            remote=''
            self.webkey=''
            self.choices=[]
            if app=='Zotero':
                path,pagefile=zotero(title,self.choices)
            if app=='WPS':
                self.choices=wps_files(title)
                if len(self.choices)==1:path=self.choices[0]
            if app=='Chrome':
                u=urlsplit(url)
                raw=unquote(u.path.lstrip('/')) if u.scheme=='file' else unquote(url)
                path=local_pdf(raw)
                if not path and u.scheme in ('https','http'):
                    remote=u._replace(fragment='').geturl()
                    self.webkey='binding:'+digest(remote)
                    path=local_pdf(self.get(self.webkey))
            if path or remote:
                self.open(path,title,page,app,pagefile,remote)
            else:
                self.doc='';self.selection=self.pending='';self.pagefile=None
                self.source=app
                self.error='有同名文件，请选择对应的 PDF。' if self.choices else '未能定位，请关联本地 PDF。'
                if app=='Zotero' and not self.choices:self.error='Zotero 未匹配，点「选 PDF」关联原文。'
            self.detect_ms=round((time.monotonic()-start)*1000)+int(m.get('ms',0))
        if m.get('text'):self.select(m['text'])
    def publish(self):
        data=dict(type='paperState',mode=self.mode,error=self.error,source=self.source,
                  selection=self.selection,ms=self.detect_ms,choices=[str(p) for p in self.choices])
        if self.doc:
            row=self.db.execute('SELECT title,rev,page,total,status,cost,path FROM docs WHERE id=?',(self.doc,)).fetchone()
            data.update(id=self.doc,title=row[0],rev=row[1],page=row[2],total=row[3],
                        status=row[4],cost=row[5],path=row[6])
            saved=read_json(self.profile/'paper-library'/(self.doc+'.json'))
            if saved.get('rev')==row[1] and re.fullmatch('[0-9a-f-]{36}',saved.get('thread','')) and (self.profile/'floating-chats'/(saved['thread']+'.jsonl')).is_file():
                data['thread']=saved['thread']
        data['recent']=[dict(id=r[0],title=r[1],path=r[2]) for r in self.db.execute("SELECT id,title,path FROM docs WHERE path<>'' ORDER BY used DESC LIMIT 16")]
        if data!=self.last:self.emit(data);self.last=data
    def command(self,m):
        action=m['action']
        if action=='indexed':
            self.queued.discard(m['args'])
            if self.pending and self.doc==m['args'][0]:self.select(self.pending)
        elif action=='observe':
            if self.mode=='auto':self.detect(m)
            elif self.mode=='lock' and self.doc and self.detect_key==(m['app'],m['title'].strip(),m.get('url','')):
                self.update_page(int(m.get('page') or 0))
                if m.get('text'):self.select(m['text'])
            elif self.mode=='lock' and self.doc and m.get('text') and self.source!='Chrome':
                if locate(self.db,self.doc,m['text']):self.select(m['text'])
            else:return
        elif action=='mode':
            mode=m['value']
            if mode not in ('off','auto','lock'):return
            if mode=='lock':
                if not self.doc:return
                self.set('locked',self.doc)
            else:
                self.detect_key=None
                if mode=='off':
                    self.doc=self.error=self.selection=self.pending=self.source=''
                    self.webkey=''
                    self.choices=[]
            self.mode=mode;self.set('mode',mode)
        elif action in ('pick','file','choose'):
            self.error=''
            if action in ('file','choose'):
                path=local_pdf(m['path'])
                if not path or (action=='choose' and path not in self.choices):raise ValueError()
                if self.webkey and self.source=='Chrome' and self.mode=='auto':
                    self.set(self.webkey,str(path))
                self.open(path,path.name,source='本机')
            else:self.pick(m['id'])
            if not self.error:
                self.detect_key=None
                self.mode='lock';self.set('locked',self.doc);self.set('mode','lock')
        elif action=='page':
            self.page(int(m.get('value',0)));self.selection=self.pending=self.error=''
        elif action=='clear':self.selection=self.pending=self.error=''
        elif action=='refresh':
            if m.get('library'):
                try:result=paper_library.request(self.db,m)
                except Exception:result={'error':'读取知识库失败，请重试。'}
                self.emit(dict(type='libraryResult',mode=self.mode,request=m.get('request'),result=result))
                return
            self.last=None
        self.publish()

def main():
    import msvcrt
    handle=ctypes.windll.kernel32.GetStdHandle
    handle.restype=ctypes.c_void_p
    from .config import APP_DIR as profile
    with os.fdopen(msvcrt.open_osfhandle(handle(-10),os.O_RDONLY|os.O_BINARY),'rb') as inp, \
         os.fdopen(msvcrt.open_osfhandle(handle(-11),os.O_WRONLY|os.O_BINARY),'wb') as out:
        def emit(obj):
            out.write((json.dumps(obj,ensure_ascii=False)+'\n').encode());out.flush()
        reader=Reader(profile,emit)
        signal=profile/'paper-library'/'listening'
        def heartbeat():
            while True:
                try:
                    if reader.mode=='off':signal.unlink(missing_ok=True)
                    else:signal.touch()
                except OSError:pass
                time.sleep(4)
        threading.Thread(target=heartbeat,daemon=True).start()
        def pump():
            try:
                for line in inp:reader.events.put(json.loads(line))
            finally:reader.events.put(None)
        threading.Thread(target=pump,daemon=True).start()
        while True:
            cmd=reader.events.get()
            if cmd is None:break
            try:reader.command(cmd)
            except Exception:
                if cmd.get('action')=='observe':
                    reader.doc=reader.selection='';reader.detect_key=None
                reader.error='暂时无法读取，请重新选择 PDF。'
                reader.publish()
