using System;
using System.Diagnostics;
using System.IO;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal sealed partial class ToolbarHost {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int count);
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    Process paperWorker;
    readonly System.Windows.Forms.Timer paperTimer=new System.Windows.Forms.Timer {Interval=300};
    Task paperWrites=Task.FromResult(true);
    bool sensing, paperEnabled, paperStarted;
    string lastReader="",lastSelection="",copyText="";
    uint lastCopy;
    DateTime lastSample, retryPaper;
    IntPtr lastPaperWindow;

    void InitPapers() {
        if(!paperStarted) {
            paperStarted=true;
            paperTimer.Tick+=SamplePaper;
            lastCopy=GetClipboardSequenceNumber();
            paperTimer.Start();
        }
        if(paperWorker!=null) { SendPaper(new {action="refresh"});return; }
        try {
            var info=Service("papers");
            paperWorker=Process.Start(info);
            ReadPapers(paperWorker);
        } catch(Exception) {PaperStopped();}
    }
    void PaperStopped() {
        paperWorker=null;paperEnabled=false;
        retryPaper=DateTime.UtcNow.AddSeconds(15);
        if(!exiting && ready) Post(new {type="paperState",mode="off",error="文献服务未连接，请检查 Python 3.11+ 和 RESEARCHMATE_PYTHON 设置。"});
    }
    async void ReadPapers(Process worker) {
        try {
            string line;
            while((line=await worker.StandardOutput.ReadLineAsync())!=null && !exiting && paperWorker==worker) {
                if(!ready)continue;
                var msg=json.Deserialize<Dictionary<string,object>>(line);
                paperEnabled=(string)msg["mode"]!="off";
                if(!paperEnabled) {lastReader="";lastSelection="";copyText="";}
                Post(msg);
            }
        } catch(Exception) {}
        finally {
            if(worker==paperWorker)PaperStopped();
            worker.Dispose();
        }
    }
    void StopPapers() {
        paperTimer.Stop();
        if(paperWorker!=null)try {paperWorker.StandardInput.Close();}catch(Exception){}
    }
    async Task PaperWrite(Process worker,Task previous,byte[] data) {
        try {
            await previous;
            if(worker!=paperWorker || exiting)return;
            var stream=worker.StandardInput.BaseStream;
            await stream.WriteAsync(data,0,data.Length);
            await stream.FlushAsync();
        } catch(Exception) {}
    }
    void SendPaper(object data) {
        if(paperWorker!=null)paperWrites=PaperWrite(paperWorker,paperWrites,Utf8.GetBytes(json.Serialize(data)+"\n"));
    }
    void PaperRequest(Dictionary<string,object> data,CoreWebView2WebMessageReceivedEventArgs e) {
        if(paperWorker==null)InitPapers();
        string action=Convert.ToString(data["action"]);
        if(action=="file") {
            if(e.AdditionalObjects!=null)foreach(object f in e.AdditionalObjects) {
                var file=f as CoreWebView2File;
                if(file!=null && file.Path.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))
                    SendPaper(new {action="file",path=file.Path});
                return;
            }
        } else if(action=="mode" || action=="page" || action=="pick" || action=="choose" || action=="clear" || action=="refresh") {
            if(action=="mode") {lastSample=DateTime.MinValue;lastCopy=GetClipboardSequenceNumber();}
            SendPaper(data);
        }
    }
    internal sealed class PaperView {
        public string app="", title="", url="", text="";
        public int page,ms;
        public string action="observe";
    }
    static string PaperTitle(IntPtr hwnd) {
        var buffer=new StringBuilder(1024);
        GetWindowText(hwnd,buffer,buffer.Capacity);
        return buffer.ToString();
    }
    static string Selection(AutomationElement root) {
        try {
            var docs=root.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document));
            for(int i=docs.Count-1;i>=0;i--) {
                object pattern;
                if(!docs[i].Current.IsOffscreen && docs[i].TryGetCurrentPattern(TextPattern.Pattern,out pattern)) {
                    var ranges=((TextPattern)pattern).GetSelection();
                    if(ranges.Length>0) {
                        string selected=ranges[0].GetText(2500).Trim();
                        if(selected.Length>=3)return selected;
                    }
                }
            }
        } catch(Exception){}
        return "";
    }
    internal static PaperView ProbeReader(IntPtr hwnd,string app,string title,bool checkSelection) {
        var watch=Stopwatch.StartNew();
        var v=new PaperView {app=app,title=Regex.Replace(title,@"\s+[-–—]\s+(?:Google Chrome|WPS Office|WPS PDF|Zotero)(?:\s+.*)?$","",RegexOptions.IgnoreCase).Trim()};
        if(app=="WPS" && !v.title.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))return null;
        if(app=="Zotero" && title==v.title)return null;
        if(app=="Chrome") {
            var root=AutomationElement.FromHandle(hwnd);
            var edits=root.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit));
            bool viewer=false;
            foreach(AutomationElement edit in edits) {
                string id=edit.Current.AutomationId;
                if(id=="pageSelector") {
                    viewer=true;
                    Int32.TryParse(Convert.ToString(edit.GetCurrentPropertyValue(ValuePattern.ValueProperty)),out v.page);
                } else if(id=="view_1012" || edit.Current.Name=="地址和搜索栏" || edit.Current.Name=="Address and search bar") {
                    v.url=Convert.ToString(edit.GetCurrentPropertyValue(ValuePattern.ValueProperty));
                }
            }
            if(!viewer && !Regex.IsMatch(v.url,@"\.pdf($|[?#])",RegexOptions.IgnoreCase))return null;
            if(String.IsNullOrWhiteSpace(v.url))return null;
            if(v.url.StartsWith("file:",StringComparison.OrdinalIgnoreCase))v.url=new Uri(v.url).LocalPath;
            else if(!v.url.Contains("://") && !Regex.IsMatch(v.url,@"^[a-zA-Z]:[\\/]"))v.url="https://"+v.url;
            if(checkSelection && viewer)v.text=Selection(root);
        } else if(checkSelection)v.text=Selection(AutomationElement.FromHandle(hwnd));
        v.ms=(int)watch.ElapsedMilliseconds;
        return v;
    }
    bool mouseDown,checkSelection;
    async void SamplePaper(object sender,EventArgs e) {
        if(!ready || exiting)return;
        if(paperWorker==null) {if(DateTime.UtcNow>=retryPaper)InitPapers();return;}
        if(!paperEnabled || gesture!=null)return;
        try {
            uint sequence=GetClipboardSequenceNumber();
            bool copied=lastCopy!=sequence;
            lastCopy=sequence;
            IntPtr hwnd=GetForegroundWindow();
            int pid;
            GetWindowThreadProcessId(hwnd,out pid);
            if(pid<=0)return;
            string name;
            using(var process=Process.GetProcessById(pid))name=process.ProcessName.ToLowerInvariant();
            string app=name=="chrome"?"Chrome":name=="zotero"?"Zotero":(name=="wps" || name=="wpspdf")?"WPS":"";
            if(app=="")return;
            string title=PaperTitle(hwnd);
            if(String.IsNullOrEmpty(title))return;
            string key=app+"|"+title;
            bool changed=lastPaperWindow!=hwnd || key!=lastReader;
            if(changed) {
                lastReader=key;lastPaperWindow=hwnd;lastSelection="";copyText="";
                lastSample=DateTime.MinValue;
            }
            bool down=GetAsyncKeyState(1)<0;
            if(mouseDown && !down)checkSelection=true;
            mouseDown=down;
            if(copied && (app!="Chrome" || title.IndexOf(".pdf",StringComparison.OrdinalIgnoreCase)>=0 || activePdf==key)) {
                int owner;
                GetWindowThreadProcessId(GetClipboardOwner(),out owner);
                bool sameReader=owner==pid;
                if(!sameReader && app=="WPS" && owner>0)
                    using(var other=Process.GetProcessById(owner)) sameReader=other.ProcessName=="wpspdf" || other.ProcessName=="wps";
                if(sameReader && Clipboard.ContainsText()) {
                    string text=Clipboard.GetText().Trim();
                    if(text.Length>=3 && text.Length<=20000 && !DeepSeek.PrivateToken(text))
                        copyText=text.Substring(0,Math.Min(text.Length,2500));
                }
            }
            if(sensing || down || (copyText=="" && !checkSelection && (DateTime.UtcNow-lastSample).TotalMilliseconds<
                (app=="Chrome" && activePdf!=key?5000:app=="WPS"?2500:800)))return;
            sensing=true;
            try {
                bool inspect=checkSelection;
                checkSelection=false;lastSample=DateTime.UtcNow;
                var snapshot=await Task.Run(()=>ProbeReader(hwnd,app,title,inspect));
                if(exiting || !ready || !paperEnabled || lastReader!=key || title!=PaperTitle(hwnd))return;
                if(snapshot==null){activePdf="";copyText="";return;}
                activePdf=key;
                if(copyText!=""){snapshot.text=copyText;copyText="";}
                else if(snapshot.text==lastSelection)snapshot.text="";
                if(snapshot.text!="")lastSelection=snapshot.text;
                SendPaper(snapshot);
            } finally {sensing=false;}
        } catch(Exception) { /* Reader closed, inaccessible, or clipboard busy. */ }
    }
    string activePdf="";
}
