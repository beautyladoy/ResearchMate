using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Linq;
using System.Text.RegularExpressions;
using System.Globalization;

internal sealed partial class ToolbarHost
{
    const int IdeaHotkeyId=0x4950;
    bool ideaHotkey, ideaEditing;
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd,int id,uint modifiers,uint key);

    // Windows ships SQLite. Each revision is a single atomic insert, including the optional image.
    sealed class IdeaStore : IDisposable {
        const string Library="winsqlite3.dll";
        [DllImport(Library,CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int sqlite3_open16(string path,out IntPtr db);
        [DllImport(Library)] static extern int sqlite3_open_v2(byte[] path,out IntPtr db,int flags,IntPtr vfs);
        [DllImport(Library)] static extern int sqlite3_close(IntPtr db);
        [DllImport(Library)] static extern int sqlite3_busy_timeout(IntPtr db,int ms);
        [DllImport(Library,CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int sqlite3_prepare16_v2(IntPtr db,string sql,int bytes,out IntPtr stmt,IntPtr tail);
        [DllImport(Library,CharSet=CharSet.Unicode,ExactSpelling=true)] static extern int sqlite3_bind_text16(IntPtr stmt,int index,string value,int bytes,IntPtr lifetime);
        [DllImport(Library)] static extern int sqlite3_step(IntPtr stmt);
        [DllImport(Library)] static extern int sqlite3_finalize(IntPtr stmt);
        [DllImport(Library)] static extern int sqlite3_column_count(IntPtr stmt);
        [DllImport(Library)] static extern IntPtr sqlite3_column_text16(IntPtr stmt,int index);
        [DllImport(Library)] static extern int sqlite3_changes(IntPtr db);
        IntPtr db;
        readonly string paperIndex;
        const string Latest=" FROM notes n WHERE revision=(SELECT max(revision) FROM notes WHERE id=n.id) ";
        public IdeaStore(string profile) {
            paperIndex=Path.Combine(profile,"paper-library","index.sqlite3");
            try {
                Check(sqlite3_open16(Path.Combine(profile,"research-ideas.sqlite3"),out db));
                Check(sqlite3_busy_timeout(db,3000));
                Query(@"CREATE TABLE IF NOT EXISTS notes(
                    id TEXT, revision INTEGER, stamp INTEGER, body TEXT, project TEXT, category TEXT,
                    stage TEXT, reflection TEXT, origin TEXT, image TEXT, archived INTEGER,
                    PRIMARY KEY(id,revision))");
                Query(@"CREATE TABLE IF NOT EXISTS idea_pairs(
                    a TEXT NOT NULL,b TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('link','ignore')),
                    PRIMARY KEY(a,b),CHECK(a<b))");
                Query(@"CREATE TABLE IF NOT EXISTS idea_reviews(
                    id TEXT NOT NULL, revision INTEGER NOT NULL, day TEXT NOT NULL, rating TEXT NOT NULL,
                    days INTEGER NOT NULL, due TEXT NOT NULL, PRIMARY KEY(id,day))");
                Query("CREATE INDEX IF NOT EXISTS reviews_by_day ON idea_reviews(day)");
                Query(@"CREATE TABLE IF NOT EXISTS idea_fusions(
                    id TEXT PRIMARY KEY,source_a TEXT NOT NULL,rev_a INTEGER NOT NULL,
                    source_b TEXT NOT NULL,rev_b INTEGER NOT NULL,CHECK(source_a<>source_b))");
                Query(@"CREATE TABLE IF NOT EXISTS idea_papers(
                    id TEXT,revision INTEGER,doc TEXT NOT NULL,page INTEGER NOT NULL,PRIMARY KEY(id,revision))");
                Query("CREATE INDEX IF NOT EXISTS ideas_by_paper ON idea_papers(doc,id,revision)");
            } catch { Dispose();throw; }
        }
        public void Dispose() {if(db!=IntPtr.Zero) {sqlite3_close(db);db=IntPtr.Zero;}}
        static void Check(int code) {
            if(code!=0) throw new IOException("无法访问本机灵感库，请检查可用空间和文件权限后重试。");
        }
        List<string[]> Query(string sql,params string[] values) {
            return Scan(sql,values).ToList();
        }
        IEnumerable<string[]> Scan(string sql,params string[] values) {
            return ScanConnection(db,sql,values);
        }
        static IEnumerable<string[]> ScanConnection(IntPtr connection,string sql,params string[] values) {
            IntPtr stmt;
            Check(sqlite3_prepare16_v2(connection,sql,-1,out stmt,IntPtr.Zero));
            try {
                for(int i=0;i<values.Length;i++)
                    Check(sqlite3_bind_text16(stmt,i+1,values[i],-1,new IntPtr(-1)));
                int rc;
                while((rc=sqlite3_step(stmt))==100) {
                    var row=new string[sqlite3_column_count(stmt)];
                    for(int i=0;i<row.Length;i++) row[i]=Marshal.PtrToStringUni(sqlite3_column_text16(stmt,i))??"";
                    yield return row;
                }
                if(rc!=101) Check(rc);
            } finally {sqlite3_finalize(stmt);}
        }
        static string Field(Dictionary<string,object> data,string name,int limit) {
            string value=((string)data[name]).Trim();
            if(value.Length>limit || value.IndexOf('\0')>=0) throw new InvalidDataException("内容超出长度限制，请分开记录。");
            return value;
        }
        static object Note(string[] row,object basis=null,int last=0) {
            return new {id=row[0],revision=int.Parse(row[1]),stamp=long.Parse(row[2]),body=row[3],project=row[4],
                category=row[5],stage=row[6],reflection=row[7],origin=row[8],image=row[9],archived=row[10]=="1",
                links=row.Length>11?int.Parse(row[11]):0,basis,last,
                paperId=row.Length>12?row[12]:"",paperPage=row.Length>13?int.Parse(row[13]):0};
        }
        // Keep one undirected decision per pair. Changing a relationship never edits either note.
        void Pair(string id,string other,string kind) {
            other=Guid.Parse(other).ToString("N");
            if(id==other) throw new InvalidDataException("不能关联同一条记录。");
            if(kind=="clear") {
                Query("DELETE FROM idea_pairs WHERE a=min(?1,?2) AND b=max(?1,?2)",id,other);
                return;
            }
            Query(@"INSERT OR REPLACE INTO idea_pairs SELECT min(?1,?2),max(?1,?2),?3
                WHERE (SELECT count(*)"+Latest+" AND archived=0 AND id IN (?1,?2))=2",id,other,kind);
            if(sqlite3_changes(db)!=1) throw new InvalidDataException("记录已归档或不存在，请重新打开。");
        }
        // Compare original text and review locally. Project and category only break close ties.
        static readonly string[][] Topics={
            new[]{"参数筛选","筛选参数","参数搜索","超参数","调参","确定实验参数","grid search","hyperparameter","parameter tuning"},
            new[]{"小样本","小规模","少量样本","子样本","small sample","subsample"},
            new[]{"敏感性分析","敏感度分析","sensitivity analysis"},
            new[]{"消融实验","消融分析","ablation"},
            new[]{"数据泄漏","信息泄漏","数据泄露","data leakage","look-ahead bias"},
            new[]{"时间序列","时序预测","time series","time-series"},
            new[]{"对照组","控制组","control group"},
            new[]{"滚动回测","滚动验证","walk-forward"},
            new[]{"随机种子","random seed"},
            new[]{"计算成本","计算时间","计算开销","算力成本","计算资源","computational cost"}
        };
        static readonly Regex Words=new Regex(@"[\u3400-\u9fff]{2,}|[a-z][a-z0-9_]{1,}",RegexOptions.Compiled);
        static readonly HashSet<string> Noise=new HashSet<string>(
            "可以 一个 一下 这个 那个 如果 需要 使用 进行 通过 然后 时候 如何 我们 研究 实验 分析 方法 结果 问题 不同 可能 模型 数据 论文 文献 发现 提高 采用 考虑 直接 对于 以及 其他 之前 之后 是否 影响 in an the for is of on at to as or it be by are and with from this that use using not can how model data study research results".Split(' '));
        sealed class Features {
            public HashSet<string> tokens=new HashSet<string>(), topics=new HashSet<string>();
            public Features(string raw) {
                string text=raw.ToLowerInvariant();
                foreach(var topic in Topics)
                    if(topic.Any(t=>text.IndexOf(t,StringComparison.Ordinal)>=0)) topics.Add(topic[0]);
                foreach(Match match in Words.Matches(text)) {
                    string s=match.Value;
                    if(s[0]<'\u3400') tokens.Add(s);
                    else for(int i=1;i<s.Length;i++) tokens.Add(s.Substring(i-1,2));
                }
                tokens.ExceptWith(Noise);
            }
        }
        sealed class MatchItem {
            public string id,body,project,why;
            public double score;
            public long stamp;
        }
        object Related(string id) {
            const string cols="SELECT id,body,reflection,project,category,stamp";
            var seed=Query(cols+Latest+" AND archived=0 AND id=?1",id).SingleOrDefault();
            if(seed==null) throw new InvalidDataException("请打开未归档的记录。");
            var features=new Features(seed[1]+"\n"+seed[2]);
            var states=Query("SELECT CASE WHEN a=?1 THEN b ELSE a END,kind FROM idea_pairs WHERE a=?1 OR b=?1",id)
                .ToDictionary(r=>r[0],r=>r[1]);
            var linked=new List<MatchItem>();
            var ignored=new List<MatchItem>();
            var matches=new List<MatchItem>();
            foreach(var row in Scan(cols+Latest+" AND archived=0 AND id<>?1",id)) {
                string title=row[1];
                if(title.Length>150) title=title.Substring(0,Char.IsHighSurrogate(title[149])?149:150);
                var item=new MatchItem{id=row[0],body=title,project=row[3],stamp=long.Parse(row[5])};
                string state;
                if(states.TryGetValue(item.id,out state)) {
                    (state=="link"?linked:ignored).Add(item);continue;
                }
                if(features.tokens.Count==0 && features.topics.Count==0) continue;
                string text=row[1]+"\n"+row[2];
                var other=new Features(text);
                var topics=other.topics.Where(features.topics.Contains).ToList();
                int hits=other.tokens.Count(features.tokens.Contains);
                double similarity=hits/Math.Sqrt(Math.Max(1.0,(double)other.tokens.Count*features.tokens.Count));
                bool exact=seed[1].Length>1 && seed[1]==row[1];
                if(!exact && topics.Count==0 && (hits<2 || similarity<0.12)) continue;
                bool project=seed[3]!="" && seed[3]==row[3];
                item.score=(exact?10:0)+similarity+Math.Min(3,topics.Count)*.27+
                    Math.Min(hits,10)*.012+(project ? .06 : 0)+(seed[4]==row[4] ? .02 : 0);
                var reasons=new List<string>();
                if(exact) reasons.Add("原文相同");
                else if(topics.Count>0) reasons.Add("共同主题 · "+String.Join("、",topics.Take(3)));
                else {
                    // Rejoin overlapping Chinese word pairs so the explanation is readable.
                    var phrases=new List<string>();
                    foreach(Match m in Words.Matches(text.ToLowerInvariant())) {
                        string s=m.Value;
                        if(s[0]<'\u3400') {if(features.tokens.Contains(s)) phrases.Add(s);continue;}
                        int start=0;
                        for(int i=1;i<=s.Length;i++) {
                            if(i<s.Length && features.tokens.Contains(s.Substring(i-1,2))) continue;
                            if(i-start>=2) phrases.Add(s.Substring(start,Math.Min(12,i-start)));
                            start=i;
                        }
                    }
                    reasons.Add("共同用词 · "+String.Join("、",phrases.Distinct().OrderByDescending(s=>s.Length).Take(3)));
                }
                if(project) reasons.Add("同一项目");
                item.why=String.Join(" · ",reasons);
                matches.Add(item);
            }
            return new {linked=linked.OrderByDescending(m=>m.stamp).ToArray(),ignored,
                matches=matches.OrderByDescending(m=>m.score).ThenByDescending(m=>m.stamp).Take(3).ToArray()};
        }
        // Only read a page from the exact version currently displayed by the PDF reader.
        object PaperIdeas(Dictionary<string,object> data) {
            string doc=Field(data,"doc",64),title=Field(data,"title",900),selection=Field(data,"selection",2500);
            string search=Field(data,"search",120),project=Field(data,"project",80);
            int page=Math.Max(0,Convert.ToInt32(data["page"]));
            if(selection=="" && page>0 && File.Exists(paperIndex)) {
                // The Python index and Windows note store can have different SQLite encodings.
                IntPtr index=IntPtr.Zero;
                try {
                    Check(sqlite3_open_v2(Utf8.GetBytes(paperIndex+"\0"),out index,1,IntPtr.Zero));
                    var content=ScanConnection(index,@"SELECT substr(p.body,1,1800) FROM pages p
                        JOIN docs d ON d.id=p.doc WHERE p.doc=?1 AND p.n=?2 AND d.rev=?3 AND d.status='ready'",
                        doc,page.ToString(),Field(data,"rev",200)).FirstOrDefault();
                    if(content!=null) selection=content[0];
                } catch(IOException) {} // Source and title matching still work during index rebuilds.
                finally {if(index!=IntPtr.Zero) sqlite3_close(index);}
            }
            var seed=new Features(title+"\n"+selection);
            var matches=new List<MatchItem>();
            foreach(var row in Scan(@"SELECT id,substr(body,1,900),substr(reflection,1,400),project,stamp,origin,
                (SELECT page FROM idea_papers p WHERE p.id=n.id AND p.revision=n.revision AND p.doc=?1)"+Latest+@"
                AND archived=0 AND (?2='' OR instr(lower(body||char(10)||reflection||char(10)||origin||char(10)||project),lower(?2))>0)
                ORDER BY stamp DESC,id",doc,search)) {
                bool sameDoc=row[6]!="" || (title!="" && (row[5]==title || row[5].StartsWith(title+" · 第 ",StringComparison.Ordinal)));
                bool samePage=sameDoc && page>0 && row[6]==page.ToString();
                bool sameProject=project!="" && row[3]==project;
                var features=new Features(row[1]+"\n"+row[2]);
                var topic=Topics.Select(t=>t[0]).FirstOrDefault(t=>seed.topics.Contains(t)&&features.topics.Contains(t));
                int overlap=features.tokens.Count(seed.tokens.Contains);
                double similarity=overlap/Math.Sqrt(Math.Max(1.0,(double)features.tokens.Count*seed.tokens.Count));
                bool related=topic!=null || (overlap>=2 && similarity>=.07);
                if(search=="" && !sameDoc && !related && !sameProject) continue;
                string why=samePage?"同一页":sameDoc?"同一论文":topic??(related?"共同用词":sameProject?"同一项目":row[3]);
                double score=(samePage?8:sameDoc?4:0)+(topic!=null?1:0)+similarity+(sameProject ? .15 : 0);
                matches.Add(new MatchItem{id=row[0],body=row[1],project=row[3],why=why,score=score,stamp=long.Parse(row[4])});
            }
            return new {items=matches.OrderByDescending(m=>m.score).ThenByDescending(m=>m.stamp).Take(4).ToArray(),more=matches.Count>4};
        }
        // Calendar days are local. Store ISO dates so that midnight and DST never shorten an interval.
        static string Iso(DateTime date) {return date.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);}
        static Dictionary<string,int> Intervals(int previous) {
            return new Dictionary<string,int>{
                {"已掌握",Math.Min(90,Math.Max(7,previous*2))},
                {"有启发",3},{"需要验证",1},{"暂时搁置",14}
            };
        }
        List<string[]> Due(string today) {
            // Oldest scheduled card first, followed by unseen notes in creation order.
            return Query(@"SELECT n.id,n.revision,CASE WHEN r.rating='已掌握' THEN r.days ELSE 0 END,r.rating,r.due
                FROM notes n LEFT JOIN idea_reviews r ON r.id=n.id AND r.day=(
                    SELECT max(day) FROM idea_reviews WHERE id=n.id)
                WHERE n.revision=(SELECT max(revision) FROM notes WHERE id=n.id) AND n.archived=0
                AND (r.id IS NULL OR r.due<=?1)
                ORDER BY coalesce(r.due,?1),r.id IS NULL,
                    (SELECT stamp FROM notes WHERE id=n.id AND revision=1),n.id LIMIT 3",today);
        }
        object Daily(Dictionary<string,object> data,string action,DateTime date) {
            string today=Iso(date);
            bool writing=action=="rate" || action=="undoReview";
            Query(writing?"BEGIN IMMEDIATE":"BEGIN");
            var done=Query(@"SELECT r.id,r.rating,r.due,substr(n.body,1,100),r.rowid FROM idea_reviews r
                JOIN notes n ON n.id=r.id AND n.revision=r.revision WHERE r.day=?1 ORDER BY r.rowid",today);
            var queue=Due(today);
            if(writing) {
                if((string)data["day"]!=today) throw new InvalidDataException("日期已变，请重新打开今日回顾。");
                string id=Guid.Parse((string)data["id"]).ToString("N");
                if(action=="undoReview") {
                    if(done.Count==0 || done.Last()[0]!=id || done.Last()[4]!=(string)data["key"])
                        throw new InvalidDataException("回顾进度已更新，请重新打开今日回顾。");
                    Query("DELETE FROM idea_reviews WHERE id=?1 AND day=?2",id,today);
                    Query("COMMIT");
                    return new {message="已撤销上一次反馈。"};
                }
                if(done.Count>=3 || queue.Count==0 || queue[0][0]!=id ||
                    int.Parse(queue[0][1])!=Convert.ToInt32(data["revision"]))
                    throw new InvalidDataException("记录或进度已更新，请重新打开今日回顾。");
                string rating=Field(data,"rating",12);
                int days=Intervals(int.Parse(queue[0][2]))[rating];
                string due=Iso(date.AddDays(days));
                Query("INSERT INTO idea_reviews(id,revision,day,rating,days,due) VALUES(?1,?2,?3,?4,?5,?6)",
                    id,queue[0][1],today,rating,days.ToString(),due);
                Query("COMMIT");
                return new {message=rating+" · 下次安排在 "+due};
            }
            int left=Math.Max(0,Math.Min(3-done.Count,queue.Count));
            if(action=="reviewCount") {
                Query("COMMIT");
                return new {left};
            }
            object card=null;
            string next="";
            if(left>0) {
                var first=queue[0];
                card=Note(Query("SELECT * FROM notes WHERE id=?1 AND revision=?2",first[0],first[1]).Single());
            } else {
                next=queue.Count>0?Iso(date.AddDays(1)):Query(@"SELECT min(due) FROM idea_reviews r
                    WHERE day=(SELECT max(day) FROM idea_reviews WHERE id=r.id)
                    AND (SELECT archived FROM notes WHERE id=r.id ORDER BY revision DESC LIMIT 1)=0")[0][0];
            }
            Query("COMMIT");
            return new {day=today,card,left,next,previous=left>0?queue[0][3]:"",
                intervals=Intervals(left>0?int.Parse(queue[0][2]):0),
                done=done.Select(r=>new {id=r[0],rating=r[1],due=r[2],body=r[3],key=r[4]}).ToArray()};
        }
        object Week(int offset,DateTime date) {
            offset=Math.Max(-520,Math.Min(0,offset));
            DateTime monday=date.AddDays(7*offset-((int)date.DayOfWeek+6)%7),end=monday.AddDays(7);
            // Use the last revision visible at the end of the selected week, never later edits.
            string startMs=new DateTimeOffset(monday).ToUnixTimeMilliseconds().ToString();
            string endMs=new DateTimeOffset(end).ToUnixTimeMilliseconds().ToString();
            Query("BEGIN");
            var history=Query(@"SELECT id,rating,day FROM idea_reviews WHERE day>=?1 AND day<?2 ORDER BY day,rowid",
                Iso(monday),Iso(end));
            var ratings=history.GroupBy(r=>r[0]).ToDictionary(g=>g.Key,g=>g.Last()[1]);
            var items=new List<object>();
            foreach(var row in Scan(@"SELECT n.id,substr(body,1,180),project,stage,category,substr(reflection,1,180),
                    (SELECT stamp FROM notes WHERE id=n.id AND revision=1),
                    (SELECT stage FROM notes WHERE id=n.id AND stamp<CAST(?1 AS INTEGER) ORDER BY revision DESC LIMIT 1),
                    (SELECT category FROM notes WHERE id=n.id AND stamp<CAST(?1 AS INTEGER) ORDER BY revision DESC LIMIT 1),
                    n.stamp,(SELECT rating FROM idea_reviews r WHERE r.id=n.id AND r.day<?3
                        AND r.revision=n.revision ORDER BY r.day DESC LIMIT 1)
                FROM notes n WHERE n.revision=(SELECT max(revision) FROM notes WHERE id=n.id AND stamp<CAST(?2 AS INTEGER))
                AND n.archived=0 ORDER BY n.stamp DESC",startMs,endMs,Iso(end))) {
                string rating;
                ratings.TryGetValue(row[0],out rating);
                long start=long.Parse(startMs);
                bool added=long.Parse(row[6])>=start;
                bool verified=(row[3]=="已验证" || row[3]=="个人规则") && row[7]!=row[3];
                bool failed=(row[3]=="已否定" && row[7]!=row[3]) || (row[4]=="失败教训" && row[8]!=row[4]);
                bool pending=row[3]=="待验证" || row[10]=="需要验证";
                if(!added && !verified && !failed && !pending && rating==null) continue;
                items.Add(new {id=row[0],body=row[1],project=row[2],stage=row[3],category=row[4],reflection=row[5],
                    added,verified,failed,pending,rating,carried=long.Parse(row[9])<start});
            }
            Query("COMMIT");
            return new {start=Iso(monday),end=Iso(end.AddDays(-1)),offset,items,reviews=history.Count};
        }
        public object Execute(Dictionary<string,object> data) {
            string action=(string)data["action"];
            if(action=="paperIdeas") return PaperIdeas(data);
            if(action=="paperProject") {
                var previous=Query("SELECT project"+Latest+@"AND archived=0 AND EXISTS
                    (SELECT 1 FROM idea_papers p WHERE p.id=n.id AND p.revision=n.revision AND p.doc=?1)
                    ORDER BY stamp DESC LIMIT 1",Field(data,"doc",64));
                var groups=Query("SELECT DISTINCT project"+Latest+"AND project<>'' ORDER BY project COLLATE NOCASE");
                return new {project=previous.Count>0?previous[0][0]:"",projects=groups.ConvertAll(r=>r[0])};
            }
            if(action=="daily" || action=="reviewCount" || action=="rate" || action=="undoReview")
                return Daily(data,action,DateTime.Today);
            if(action=="week") return Week(Convert.ToInt32(data["offset"]),DateTime.Today);
            if(action=="list") {
                string search=Field(data,"search",200), project=Field(data,"project",80), category=Field(data,"category",24);
                int offset=Math.Max(0,Convert.ToInt32(data["offset"]));
                var rows=Query(@"SELECT id,revision,stamp,substr(body,1,160),project,category,stage,'',substr(origin,1,80),
                    CASE WHEN image<>'' THEN 'attached' ELSE '' END,archived,
                    (SELECT count(*) FROM idea_pairs p WHERE kind='link' AND (a=n.id OR b=n.id)
                      AND (SELECT archived FROM notes x WHERE x.id=CASE WHEN a=n.id THEN b ELSE a END
                           ORDER BY revision DESC LIMIT 1)=0)"+Latest+@"
                    AND archived=?1 AND (?2='' OR project=?2) AND (?3='' OR category=?3)
                    AND (?4='' OR instr(lower(body||char(10)||reflection||char(10)||origin||char(10)||project),lower(?4))>0)
                    ORDER BY stamp DESC,id LIMIT 31 OFFSET ?5", (bool)data["archived"]?"1":"0",project,category,search,offset.ToString());
                var projects=Query("SELECT DISTINCT project"+Latest+"AND project<>'' ORDER BY project COLLATE NOCASE");
                bool more=rows.Count>30;
                if(more) rows.RemoveAt(30);
                return new {items=rows.ConvertAll(r=>Note(r)),more,projects=projects.ConvertAll(r=>r[0])};
            }
            if(action=="fusion") {
                // Only excerpts reach the local comparison UI. Derived notes are not fed back into suggestions.
                var candidates=Query(@"SELECT id,revision,project,stage,category,substr(body,1,640),
                    substr(reflection,1,320),substr(origin,1,160),length(body)>640 OR length(reflection)>320,
                    EXISTS(SELECT 1 FROM idea_fusions f WHERE f.id=n.id)"+Latest+@"
                    AND archived=0 AND (body<>'' OR reflection<>'') ORDER BY stamp DESC,id LIMIT 3001");
                var pairs=Query("SELECT a,b,kind FROM idea_pairs");
                return new {truncated=candidates.Count>3000,pairs,items=candidates.Take(3000).Select(r=>new {
                    id=r[0],revision=int.Parse(r[1]),project=r[2],stage=r[3],category=r[4],body=r[5],
                    reflection=r[6],origin=r[7],shortened=r[8]=="1",derived=r[9]=="1"}).ToArray()};
            }
            string id=Guid.Parse((string)data["id"]).ToString("N");
            if(action=="related") return Related(id);
            if(action=="pair") {
                Pair(id,(string)data["other"],(string)data["kind"]);
                return new {ok=true};
            }
            int rev=Convert.ToInt32(data["revision"]);
            if(action=="get") {
                var rows=Query(@"SELECT n.*,0,coalesce(p.doc,''),coalesce(p.page,0) FROM notes n LEFT JOIN idea_papers p
                    ON p.id=n.id AND p.revision=n.revision WHERE n.id=?1 AND (?2='0' OR n.revision=?2) ORDER BY n.revision DESC LIMIT 1",id,rev.ToString());
                if(rows.Count==0) throw new InvalidDataException("找不到这条记录，请刷新灵感库。");
                var basis=Query("SELECT source_a,rev_a,source_b,rev_b FROM idea_fusions WHERE id=?1",id);
                int last=rev==0?int.Parse(rows[0][1]):int.Parse(Query("SELECT max(revision) FROM notes WHERE id=?1",id)[0][0]);
                return Note(rows[0],basis.SingleOrDefault(),last);
            }
            if(action!="save") throw new InvalidDataException("未知操作。");
            var body=Field(data,"body",60000);
            var image=Field(data,"image",6000000);
            if(body=="" && image=="") throw new InvalidDataException("请先写下想法或添加图片。");
            if(image!="" && !image.StartsWith("data:image/png;base64,") && !image.StartsWith("data:image/jpeg;base64,"))
                throw new InvalidDataException("请使用 PNG 或 JPEG 图片。");
            string supplement=data.ContainsKey("supplement")?(string)data["supplement"]:"";
            bool fusion=data.ContainsKey("fusionA") && rev==0;
            string doc=data.ContainsKey("paperId")?Field(data,"paperId",64):"";
            // Closing this connection rolls back both writes if either one fails.
            bool transaction=fusion || !String.IsNullOrEmpty(supplement) || doc!="";
            if(transaction) Query("BEGIN IMMEDIATE");
            Query(@"INSERT INTO notes SELECT ?1,CAST(?2 AS INTEGER)+1,?3,?4,?5,?6,?7,?8,?9,?10,?11
                WHERE COALESCE((SELECT max(revision) FROM notes WHERE id=?1),0)=CAST(?2 AS INTEGER)",
                id,rev.ToString(),DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(),body,Field(data,"project",80),
                Field(data,"category",24),Field(data,"stage",20),Field(data,"reflection",20000),
                Field(data,"origin",1024),image,(bool)data["archived"]?"1":"0");
            if(sqlite3_changes(db)!=1) throw new InvalidDataException("这条记录已有新版本，请复制你的修改后重新打开。");
            if(doc!="") Query("INSERT INTO idea_papers VALUES(?1,?2,?3,?4)",id,(rev+1).ToString(),doc,
                Math.Max(0,Convert.ToInt32(data["paperPage"])).ToString());
            if(fusion) {
                string a=Guid.Parse((string)data["fusionA"]).ToString("N");
                string b=Guid.Parse((string)data["fusionB"]).ToString("N");
                string ra=Convert.ToInt32(data["revA"]).ToString(),rb=Convert.ToInt32(data["revB"]).ToString();
                if(a==b || Query(@"SELECT id FROM notes WHERE (id=?1 AND revision=?2) OR
                    (id=?3 AND revision=?4)",a,ra,b,rb).Count!=2)
                    throw new InvalidDataException("来源版本不可用，草稿仍保留。");
                Pair(id,a,"link");Pair(id,b,"link");
                Query("INSERT INTO idea_fusions VALUES(?1,?2,?3,?4,?5)",id,a,ra,b,rb);
            }
            if(!String.IsNullOrEmpty(supplement)) {
                Pair(id,supplement,"link");
            }
            if(transaction) Query("COMMIT");
            return new {id,revision=rev+1};
        }
    }

    async void IdeaCommand(Dictionary<string,object> data) {
        object request=data["request"];
        try {
            string profile=Profile;
            var result=await Task.Run(()=>{using(var store=new IdeaStore(profile)) return store.Execute(data);});
            if(ready && !exiting) Post(new {type="ideaResult",request,result});
        } catch(Exception err) {
            if(ready && !exiting) Post(new {type="ideaResult",request,error=err.Message});
        }
    }
}
