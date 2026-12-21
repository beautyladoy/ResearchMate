using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

internal sealed partial class ToolbarHost
{
    public sealed class Todo {
        public string id, title, place="", repeat="", subject="";
        public long at, last, eventAt, later, laterFor;
        public int lead, days, monthDay;
        public bool done;
    }

    public sealed class TodoBook {
        public List<Todo> items = new List<Todo>();
        public int minutes = 60;
        public bool ai = false;
        public long next;
    }

    TodoBook tasks;
    long retryReminder;
    CancellationTokenSource reminderJob;
    string TaskFile { get { return Path.Combine(Profile,"research-tasks.json"); } }
    static long NowSeconds { get { return DateTimeOffset.UtcNow.ToUnixTimeSeconds(); } }

    // "eventAt" is the occurrence. "at" is its next alert, possibly before the event.
    static void SetAlert(Todo item,long now) {
        long early=item.eventAt-60L*item.lead;
        item.at=early>now?early:item.eventAt;
    }
    static long Trigger(Todo item) {
        return item.later>0 && (item.at==0 || item.later<item.at)?item.later:item.at;
    }
    static void Advance(Todo item,long now) {
        if(String.IsNullOrEmpty(item.repeat)) {item.at=0;return;}
        DateTime date=DateTimeOffset.FromUnixTimeSeconds(item.eventAt).LocalDateTime;
        DateTime today=DateTimeOffset.FromUnixTimeSeconds(now).LocalDateTime;
        int missed=Math.Max(0,(today.Date-date.Date).Days);
        int step=item.repeat=="biweekly"?14:7;
        if(item.repeat=="daily" || item.days!=0) date=date.AddDays(Math.Max(0,missed-1));
        else if(item.repeat=="weekly" || item.repeat=="biweekly") date=date.AddDays(Math.Max(0,missed/step-1)*step);
        else if(item.repeat=="yearly") date=date.AddYears(Math.Max(0,today.Year-date.Year-1));
        else date=date.AddMonths(Math.Max(0,(today.Year-date.Year)*12+today.Month-date.Month-1));
        do {
            if(item.days!=0) {
                do {date=date.AddDays(1);} while((item.days & (1<<(int)date.DayOfWeek))==0);
            } else if(item.repeat=="daily") date=date.AddDays(1);
            else if(item.repeat=="weekly" || item.repeat=="biweekly") date=date.AddDays(step);
            else {
                date=date.AddMonths(item.repeat=="yearly"?12:1);
                date=date.AddDays(Math.Min(item.monthDay,DateTime.DaysInMonth(date.Year,date.Month))-date.Day);
            }
            item.eventAt=new DateTimeOffset(date).ToUnixTimeSeconds();
        } while(item.eventAt<=now);
        SetAlert(item,now);
    }

    static void Configure(Todo item,Dictionary<string,object> data,long now) {
        item.place=((string)data["place"]).Trim();
        item.subject=((string)data["subject"]).Trim();
        item.repeat=(string)data["repeat"];
        item.days=Convert.ToInt32(data["days"]);
        item.lead=Convert.ToInt32(data["lead"]);
        item.monthDay=Convert.ToInt32(data["monthDay"]);
        item.eventAt=Convert.ToInt64(data["eventAt"]);
        if(item.place.Length>80 || item.subject.Length>240 || item.eventAt<0 || item.eventAt>253370764799L ||
           item.lead<0 || item.lead>10080 || item.days<0 || item.days>127 ||
           !new[]{"","daily","weekly","biweekly","workdays","weekend","monthly","yearly"}.Contains(item.repeat) ||
           (item.eventAt==0 && item.repeat!="")) throw new InvalidDataException();
        if(item.repeat=="workdays") item.days=62;
        else if(item.repeat=="weekend") item.days=65;
        else if(item.repeat!="weekly") item.days=0;
        if(item.monthDay<1 || item.monthDay>31)
            item.monthDay=DateTimeOffset.FromUnixTimeSeconds(item.eventAt).LocalDateTime.Day;
        item.later=item.laterFor=0;
        SetAlert(item,now);
    }

    void CancelReminder() {
        if(reminderJob==null) return;
        reminderJob.Cancel();
        reminderJob=null;
    }

    void SaveTasks(TodoBook book) {
        string path=TaskFile, temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            File.WriteAllText(temp,json.Serialize(book),Utf8);
            if(File.Exists(path)) File.Replace(temp,path,null);
            else File.Move(temp,path);
            tasks=book;
        } finally {
            if(File.Exists(temp)) File.Delete(temp);
        }
    }

    void TaskCommand(string kind, Dictionary<string,object> data) {
        try {
            if(tasks==null) {
                var book=File.Exists(TaskFile)?json.Deserialize<TodoBook>(File.ReadAllText(TaskFile,Utf8)):new TodoBook();
                if(book==null || book.items==null || book.items.Any(t=>t==null || String.IsNullOrEmpty(t.title)))
                    throw new InvalidDataException();
                tasks=book;
            }
            string action=kind=="todoInit"?"init":(string)data["action"];
            if(action=="preview") {
                var first=tasks.items.FirstOrDefault(t=>!t.done);
                if(first!=null && reminderJob==null) ShowReminder(first,true);
                return;
            }
            if(action!="init") {
                // Change a copy so a failed write cannot change the live schedule.
                var next=json.Deserialize<TodoBook>(json.Serialize(tasks));
                long now=NowSeconds;
                if(action=="settings") {
                    int minutes=Convert.ToInt32(data["minutes"]);
                    if(!new[]{0,15,30,60,120,240}.Contains(minutes)) throw new InvalidDataException();
                    if(minutes!=next.minutes) next.next=0;
                    next.minutes=minutes;
                    next.ai=(bool)data["ai"];
                } else {
                    var item=action=="add"?new Todo{id=Guid.NewGuid().ToString("N")}:
                        next.items.Find(t=>t.id==(string)data["id"]);
                    if(item==null) throw new InvalidDataException();
                    switch(action) {
                        case "add":
                        case "edit":
                            string title=((string)data["title"]).Trim();
                            if(title.Length==0 || title.Length>240) throw new InvalidDataException();
                            item.title=title;
                            Configure(item,data,now);
                            if(action=="add") next.items.Add(item);
                            break;
                        case "done":
                            item.later=item.laterFor=0;
                            if((bool)data["done"] && !String.IsNullOrEmpty(item.repeat)) {
                                // A reminder for the previous occurrence must never finish the next one.
                                if(!data.ContainsKey("occurrence") || Convert.ToInt64(data["occurrence"])==item.eventAt)
                                    Advance(item,now);
                                action="advanced";
                            } else {
                                item.done=(bool)data["done"];
                                if(item.done) item.at=0;
                                else if(item.eventAt>now) SetAlert(item,now);
                            }
                            break;
                        case "delete": next.items.Remove(item); break;
                        case "snooze":
                            item.later=now+600;
                            item.laterFor=Convert.ToInt64(data["occurrence"]);
                            break;
                        default: throw new InvalidDataException();
                    }
                }
                if(next.minutes==0 || !next.items.Any(t=>!t.done)) next.next=0;
                else if(next.next==0) next.next=now+60L*next.minutes;
                SaveTasks(next);
                CancelReminder();
                retryReminder=0;
            }
            Post(new {type="todoState",book=tasks,action});
        } catch(Exception) {
            Post(new {type="todoError",message="待办读写失败，请检查本机文件 research-tasks.json。"});
        }
    }

    void CheckReminder() {
        if(tasks==null || tasks.minutes==0 || reminderJob!=null || gesture!=null) return;
        long now=NowSeconds;
        if(now<retryReminder) return;
        // A chosen time takes priority. Untimed tasks rotate, least recently seen first.
        var due=tasks.items.Where(t=>!t.done && Trigger(t)>0 && Trigger(t)<=now).OrderBy(Trigger).FirstOrDefault();
        if(due==null && tasks.next>0 && now>=tasks.next)
            due=tasks.items.Where(t=>!t.done && Trigger(t)==0 && t.eventAt==0).OrderBy(t=>t.last).FirstOrDefault();
        if(due!=null) ShowReminder(due,false);
    }

    async void ShowReminder(Todo item,bool preview) {
        var job=reminderJob=new CancellationTokenSource();
        try {
            string line=null;
            if(tasks.ai) {
                job.CancelAfter(9000);
                try {
                    line=await Task.Run(()=>DeepSeek.Reminder(String.IsNullOrWhiteSpace(item.subject)?item.title:item.subject,job.Token));
                } catch(Exception) { /* Offline wording is also used on a timeout. */ }
            }
            if(job!=reminderJob || exiting || !ready) return;
            long occurrence=item.eventAt;
            if(!preview) {
                long now=NowSeconds;
                var next=json.Deserialize<TodoBook>(json.Serialize(tasks));
                var current=next.items.Find(t=>t.id==item.id);
                if(current.later>0 && current.later<=now && (current.at==0 || current.at>now)) {
                    occurrence=current.laterFor;
                    current.later=current.laterFor=0;
                } else {
                    if(current.laterFor==current.eventAt || current.later<=now) current.later=current.laterFor=0;
                    if(current.eventAt>now) current.at=current.eventAt;
                    else Advance(current,now);
                }
                current.last=now;
                next.next=now+60L*next.minutes;
                SaveTasks(next);
                Post(new {type="todoState",book=tasks,action="tick"});
            }
            string[] phrases={
                "还记得这件事吗？现在方便的话，先花五分钟开个头吧。",
                "来提醒你一下，这件事还在清单上。要不要趁现在做一点？",
                "手头的事忙完了吗？有空可以接着做这件事啦。"
            };
            string message=line??phrases[NowSeconds%phrases.Length];
            Reveal();
            Post(new {type="todoReminder",id=item.id,message,generated=line!=null,preview,occurrence});
            // Several due times can pass while the computer sleeps.
            if(!preview) retryReminder=NowSeconds+46;
        } catch(Exception) {
            retryReminder=NowSeconds+60;
            if(!exiting && ready) Post(new {type="todoError",message="待办提醒暂时无法显示，将稍后重试。"});
        } finally {
            if(reminderJob==job) reminderJob=null;
            job.Dispose();
        }
    }
}
