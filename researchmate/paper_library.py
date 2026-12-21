"""Local research cards and page-level search. No network or model calls."""
import json
from pathlib import Path
import re
import time

def setup(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS cards(
      doc TEXT PRIMARY KEY, note TEXT DEFAULT '', summary TEXT DEFAULT '',
      summary_rev TEXT DEFAULT '', metadata TEXT DEFAULT '{}', meta_rev TEXT DEFAULT '');
    CREATE VIRTUAL TABLE IF NOT EXISTS page_search USING fts5(
      body, content='pages', content_rowid='rowid', tokenize='trigram');
    CREATE TRIGGER IF NOT EXISTS search_insert AFTER INSERT ON pages BEGIN
      INSERT INTO page_search(rowid,body) VALUES (new.rowid,new.body);
    END;
    CREATE TRIGGER IF NOT EXISTS search_delete AFTER DELETE ON pages BEGIN
      INSERT INTO page_search(page_search,rowid,body) VALUES ('delete',old.rowid,old.body);
    END;
    """)
    with db:
        if not db.execute("SELECT 1 FROM settings WHERE k='search_v1'").fetchone():
            db.execute("INSERT INTO page_search(page_search) VALUES('rebuild')")
            db.execute("INSERT INTO settings VALUES('search_v1','1')")

def metadata(db,doc,rev,record):
    data=json.dumps({k:str(record.get(k) or '')[:4000] for k in
        ('title','authors','year','doi','abstract','key','library')},ensure_ascii=False)
    with db:
        db.execute("""INSERT INTO cards(doc,metadata,meta_rev) VALUES(?,?,?)
          ON CONFLICT(doc) DO UPDATE SET metadata=excluded.metadata,meta_rev=excluded.meta_rev
          WHERE metadata<>excluded.metadata OR meta_rev<>excluded.meta_rev""",(doc,data,rev))

def excerpt(text,terms,size):
    pos=next((i for term in terms if (i:=text.lower().find(term.lower()))>=0),0)
    start=max(0,min(len(text)-size,pos-size//3))
    return ('…' if start else '')+text[start:start+size]+('…' if start+size<len(text) else '')

def search(db,q):
    if not q:return {}
    words=q.lower().split()[:8]
    long=[w for w in words if len(w)>=3]
    if long:
        expr=' AND '.join('"'+w.replace('"','""')+'"' for w in long)
        rows=db.execute("""SELECT p.doc,p.n,p.body FROM page_search
          JOIN pages p ON p.rowid=page_search.rowid WHERE page_search MATCH ?
          ORDER BY rank LIMIT 1500""",(expr,))
    else:
        rows=db.execute("SELECT doc,n,body FROM pages WHERE instr(lower(body),?)>0",(words[0],))
    hits={}
    for doc,n,body in rows:
        if doc not in hits and all(w in body.lower() for w in words):
            hits[doc]=(n,excerpt(body,words,172))
    return hits

def request(db,m):
    doc=m.get('id','')
    op=m['library']
    if op=='note':
        if not db.execute("SELECT 1 FROM docs WHERE id=? AND path<>''",(doc,)).fetchone():
            raise ValueError("文献不存在")
        with db:
            db.execute("""INSERT INTO cards(doc,note) VALUES(?,?)
              ON CONFLICT(doc) DO UPDATE SET note=excluded.note""",(doc,str(m.get('note',''))[:8000]))
    if op in ('card','note'):
        row=db.execute("""SELECT d.title,d.rev,d.total,d.page,d.status,c.note,
          CASE WHEN c.summary_rev=d.rev THEN c.summary END,
          CASE WHEN c.meta_rev=d.rev THEN c.metadata END FROM docs d
          LEFT JOIN cards c ON c.doc=d.id WHERE d.id=? AND d.path<>''""",(doc,)).fetchone()
        if not row:raise ValueError("未找到这篇文献")
        title,rev,total,page,status,note,summary,meta=row
        meta=json.loads(meta or '{}')
        first=db.execute("SELECT n,body FROM pages WHERE doc=? AND n<=3 ORDER BY n",(doc,)).fetchall()
        intro=''
        if status=='ready' and first:
            n,body=next(((n,b) for n,b in first if re.search(r'\babstract\b|摘要',b,re.I)),first[0])
            part=re.split(r'\babstract\b|摘要',body,maxsplit=1,flags=re.I)
            intro=f'第 {n} 页 · '+re.split(r'\bkey\s*words?\b|关键词|\b1\s*\.?\s*introduction\b',part[-1],maxsplit=1,flags=re.I)[0][:1100]
        return dict(op=op,id=doc,title=title,rev=rev,page=page,total=total,status=status,
                    note=note or '',summary=summary or '',meta=meta,intro=intro)
    q=' '.join(str(m.get('query','')).split())[:120]
    hits=search(db,q)
    rows=[]
    for d,title,rev,pg,total,status,note,summary,meta in db.execute("""SELECT d.id,d.title,d.rev,d.page,d.total,d.status,c.note,
        CASE WHEN c.summary_rev=d.rev THEN c.summary END,CASE WHEN c.meta_rev=d.rev THEN c.metadata END
        FROM docs d LEFT JOIN cards c ON c.doc=d.id WHERE d.path<>'' ORDER BY d.used DESC"""):
        n,body=hits.get(d,(0,'')) if status=='ready' else (0,'')
        local=' '.join([title,note or '',summary or '',*json.loads(meta or '{}').values()]).lower()
        if q and not n and not all(w in local for w in q.lower().split()):continue
        rows.append(dict(id=d,title=title,page=pg,total=total,rev=rev,status=status,
                         hit=n,snippet=body,notes=bool(note),saved=bool(summary)))
    offset=max(0,int(m.get('offset',0)))
    return dict(op='list',query=q,count=len(rows),offset=offset,rows=rows[offset:offset+30])

def sources(profile,scope,question):
    from .paper_sense import connect,revision
    start=time.monotonic()
    docs=scope['docs']
    if not 1<=len(docs)<=4 or len({d['id'] for d in docs})!=len(docs):
        raise ValueError("请在知识库选择 1 至 4 篇论文。")
    db=connect(profile)
    try:
        db.execute('BEGIN')
        refs=[]
        out=['仅以以下论文原文作为证据。每项结论标明论文短标题和 PDF 页码，信息不足时明确指出。']
        terms=re.findall(r'[a-z0-9][a-z0-9-]{2,}|[\u4e00-\u9fff]{2,}',question.lower())
        terms=[w for w in terms if w not in ('the','and','what','for','this','that','from','pdf')][:18]
        for i,entry in enumerate(docs,1):
            doc=entry['id']
            row=db.execute("SELECT title,path,rev,status FROM docs WHERE id=?",(doc,)).fetchone()
            if not row or row[2]!=entry['rev'] or row[3]!='ready' or not Path(row[1]).is_file() or revision(Path(row[1]))!=row[2]:
                raise ValueError("文献已变动或尚未完成索引，请重新打开原文再选。")
            out.append(f'文献 {i}《{row[0]}》')
            pages={}
            for n,b in db.execute("SELECT n,body FROM pages WHERE doc=? AND length(body)>20",(doc,)):
                low=b.lower()
                score=sum(min(5,low.count(w)) for w in terms)
                pages[n]=(score,b)
            selected=[]
            def take(n,near):
                if n in pages and n not in selected:
                    selected.append(n)
                    body=excerpt(pages[n][1],near, min(2800,16000//(len(docs)*6)))
                    out.append(f'[文献 {i} · PDF 第 {n} 页] '+body)
            take(entry.get('hit'),terms)
            take(1,['abstract','摘要'])
            for group in (['conclusion','limitations','future research','结论','局限'],
                          ['methodology','formulation','methods','model','模型','方法'],
                          ['results','experiments','findings','结果','实验']):
                candidates=[n for n,(_,b) in pages.items() if n not in selected and any(t in b[:900].lower() for t in group)]
                if candidates:take(candidates[0],group)
            for n in sorted(pages,key=lambda j:(-pages[j][0],j)):
                if len(selected)>=6:break
                take(n,terms)
            if not selected:raise ValueError("未找到可读原文。")
            refs.append(f'[{i}] '+','.join(map(str,selected)))
        return '\n'.join(out),refs,round((time.monotonic()-start)*1000)
    finally:db.close()

def save_summary(profile,entry,answer):
    from .paper_sense import connect
    db=connect(profile)
    try:
        with db:
            if not db.execute("SELECT 1 FROM docs WHERE id=? AND rev=?",(entry['id'],entry['rev'])).fetchone():
                raise OSError("论文已更新")
            db.execute("""INSERT INTO cards(doc,summary,summary_rev) VALUES(?,?,?)
              ON CONFLICT(doc) DO UPDATE SET summary=excluded.summary,summary_rev=excluded.summary_rev""",
              (entry['id'],answer[:50000],entry['rev']))
    finally:db.close()
