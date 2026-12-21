using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("ResearchMate")]
[assembly: System.Reflection.AssemblyProduct("ResearchMate")]
[assembly: System.Reflection.AssemblyVersion("0.4.1.0")]
[assembly: System.Reflection.AssemblyFileVersion("0.4.1.0")]

internal sealed partial class ToolbarHost : Form
{
    static readonly Encoding Utf8 = new UTF8Encoding(false);
    static readonly string Assets = Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"ui");
    const string Page = "https://researchmate.invalid/index.html";
    readonly string cache, placement;
    readonly WebView2 view = new WebView2();
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32000000 };
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 750 };
    readonly System.Windows.Forms.Timer orbTimer = new System.Windows.Forms.Timer { Interval = 90 };
    DateTime orbUntil;
    bool orbNear,orbPinned;
    const int PaletteId=0x4951;
    bool paletteRegistered;
    // The compact WebView is in private mode. Keep the companion profile alongside motion preferences.
    void CompanionProfile(Dictionary<string,object> data) {
        string path=Path.Combine(Profile,"toolbar-companion.json"), temp=null;
        try {
            if(data==null) {
                Post(new {type="companionProfile",value=File.Exists(path)?File.ReadAllText(path,Utf8):"{}"});
                return;
            }
            string name=(string)data["name"], avatar=(string)data["avatar"], expression=(string)data["expression"];
            if(name==null || name.Length>24 || !(avatar=="mint" || avatar=="peach") ||
               !(expression=="smile" || expression=="wink" || expression=="stars")) throw new InvalidDataException();
            var settings=new {name,avatar,expression,quiet=(bool)data["quiet"]};
            temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            File.WriteAllText(temp,json.Serialize(settings),Utf8);
            if(File.Exists(path)) File.Replace(temp,path,null); else File.Move(temp,path);
        } catch(IOException) {Post(new {type="companionError"});}
          catch(UnauthorizedAccessException) {Post(new {type="companionError"});}
        finally {if(temp!=null && File.Exists(temp)) try {File.Delete(temp);} catch(IOException) {} catch(UnauthorizedAccessException) {}}
    }
    void AvatarMotion(string value) {
        string path=Path.Combine(Profile,"toolbar-motion.txt");
        bool failed=false;
        try {
            if(value==null) value=File.Exists(path)?File.ReadAllText(path,Utf8).Trim():"natural";
            else if(value=="still" || value=="natural" || value=="soft") File.WriteAllText(path,value,Utf8);
        } catch(IOException) {failed=true;} catch(UnauthorizedAccessException) {failed=true;}
        if(value!="soft" && value!="still") value="natural";
        Post(new {type="motionSetting",value,failed});
    }
    static readonly HashSet<string> PaletteNames=new HashSet<string>{"query","idea","translate","find","todo"};
    readonly List<string> recentCommands=new List<string>();
    void PaletteHistory(string name) {
        string path=Path.Combine(Profile,"toolbar-recent.txt");
        try {
            if(name==null) {
                recentCommands.Clear();
                if(File.Exists(path)) foreach(var entry in File.ReadLines(path)) {
                    if(PaletteNames.Contains(entry)) recentCommands.Add(entry);
                    if(recentCommands.Count==32) break;
                }
            } else {
                if(name=="clear") recentCommands.Clear();
                else if(PaletteNames.Contains(name)) {
                    recentCommands.Insert(0,name);
                    if(recentCommands.Count>32) recentCommands.RemoveAt(32);
                } else return;
                File.WriteAllLines(path,recentCommands,Utf8);
            }
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
        Post(new {type="paletteHistory",names=recentCommands});
    }
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window,int id);
    void SetupPalette(bool? preference) {
        string path=Path.Combine(Profile,"toolbar-commands.txt");
        bool enabled=false;
        try {
            if(preference.HasValue) File.WriteAllText(path,preference.Value?"1":"0");
            enabled=File.Exists(path)?File.ReadAllText(path).Trim()=="1":false;
        } catch(IOException) {enabled=paletteRegistered;} catch(UnauthorizedAccessException) {enabled=paletteRegistered;}
        if(enabled && !ideaHotkey) ideaHotkey=RegisterHotKey(Handle,IdeaHotkeyId,0x4003,(uint)Keys.I);
        if(!enabled && ideaHotkey && UnregisterHotKey(Handle,IdeaHotkeyId)) ideaHotkey=false;
        Post(new {type="ideaShortcut",available=ideaHotkey});
        if(enabled && !paletteRegistered) paletteRegistered=RegisterHotKey(Handle,PaletteId,0x4002,(uint)Keys.K);
        if(!enabled && paletteRegistered && UnregisterHotKey(Handle,PaletteId)) paletteRegistered=false;
        Post(new {type="paletteShortcut",available=paletteRegistered,enabled});
    }
    string OrbSettings { get {return Path.Combine(Profile,"toolbar-orb.txt");} }
    Point stripAnchor, gesturePointer, gestureAnchor;
    int stripHeight=36, stripOffset, readingHeadroom, gestureWidth, dpi=96;
    int StripTop { get { return folded?Math.Max(0,(stripHeight-expandedStripHeight)/2):stripOffset; } }
    int expandedWidth,expandedHeight,expandedStripHeight;
    int ballWidth,minimumFullWidth;
    int readerWidthDip;
    int compactWidthDip,historyWidthDip;
    readonly string[] surfaceNames={"strip","panel","chatDock","chatCard","chatHistoryPane"};
    readonly int[] surfaceHeights=new int[5];
    Rectangle gestureBounds;
    string heightTarget;
    int targetHeight,targetMinimum;
    Point readerAnchor;
    string chatLayout="reader";
    bool folded;
    string gesture;
    double gestureScale;
    IntPtr gestureMonitor;
    bool above;
    CancellationTokenSource translationJob;
    Process chatWorker;
    Task chatWrites=Task.FromResult(true);
    int chatKey;

    void CloseChat() {
        var worker=chatWorker;
        chatWorker=null;
        chatWrites=Task.FromResult(true);
        if(worker!=null) {
            try {worker.StandardInput.Close();} catch(IOException) {} catch(InvalidOperationException) {}
        }
    }

    async Task WriteChat(Process worker,int key,Task previous,byte[] bytes) {
        try {
            await previous;
            if(worker!=chatWorker) return;
            var stream=worker.StandardInput.BaseStream;
            await stream.WriteAsync(bytes,0,bytes.Length);
            await stream.FlushAsync();
        } catch(Exception err) {
            if(worker==chatWorker && ready && !exiting) Post(new {type="chatError",chatKey=key,message="无法发送浮窗请求。"+err.Message});
        }
    }

    async void PumpChat(Process worker, int key) {
        try {
            string line;
            while((line=await worker.StandardOutput.ReadLineAsync())!=null) {
                if(chatWorker!=worker || !ready || exiting) continue;
                var message=json.Deserialize<Dictionary<string,object>>(line);
                message["chatKey"]=key;
                Post(message);
            }
        } catch(IOException) {} catch(ArgumentException) {}
        finally {
            if(chatWorker==worker) {
                chatWorker=null;
                if(!exiting && ready) Post(new {type="chatError",chatKey=key,message="对话进程已结束，请新建对话。"});
            }
            worker.Dispose();
        }
    }

    object LocalHistory(string kind, Dictionary<string,object> data, int key,string directory) {
        string folder=Path.Combine(Profile,directory);
        int offset=Math.Max(0,Convert.ToInt32(data["cursor"]));
        var reader=new JavaScriptSerializer { MaxJsonLength=32000000 };
        if(kind=="chatLoad") {
            string id=Guid.ParseExact((string)data["threadId"],"D").ToString("D");
            var lines=new List<string>();
            using(var input=new FileStream(Path.Combine(folder,id+".jsonl"),FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete))
            using(var stream=new StreamReader(input,Utf8)) {
                stream.ReadLine();
                string line;
                while((line=stream.ReadLine())!=null) lines.Add(line);
            }
            int end=Math.Max(0,lines.Count-offset),start=Math.Max(0,end-24);
            var messages=new List<object>();
            for(int i=start;i<end;i++) {
                var row=reader.Deserialize<Dictionary<string,object>>(lines[i]);
                row.Remove("notes");
                messages.Add(row);
            }
            return new {type="chatTranscript",chatKey=key,request=data["request"],threadId=id,
                        messages,cursor=start>0?(int?)(lines.Count-start):null};
        }
        var files=Directory.Exists(folder)?new DirectoryInfo(folder).GetFiles("*.jsonl"):new FileInfo[0];
        Array.Sort(files,(a,b)=>b.LastWriteTimeUtc.CompareTo(a.LastWriteTimeUtc));
        var threads=new List<object>();
        int matched=0;
        foreach(var file in files) {
            try {
                string line;
                using(var input=new FileStream(file.FullName,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete))
                using(var stream=new StreamReader(input,Utf8)) line=stream.ReadLine();
                var entry=reader.Deserialize<Dictionary<string,object>>(line);
                if(!Object.Equals(entry["archived"],data["archived"]) ||
                   ((string)entry["title"]).IndexOf((string)data["search"],StringComparison.OrdinalIgnoreCase)<0) continue;
                if(matched++<offset) continue;
                if(threads.Count==40) break;
                threads.Add(entry);
            } catch(IOException) {} catch(ArgumentException) {} catch(KeyNotFoundException) {}
        }
        return new {type="chatThreads",chatKey=key,request=data["request"],threads,
                    cursor=matched>offset+threads.Count?(int?)(offset+threads.Count):null};
    }

    async void ReadLocalHistory(string kind, Dictionary<string,object> data, int key) {
        object response;
        try {
            string directory=ChatDirectory;
            response=await Task.Run(()=>LocalHistory(kind,data,key,directory));
        } catch(Exception) {
            response=new {type="chatBrowseError",chatKey=key,request=data["request"],message="无法读取本机记录，请从 Codex 对话打开。"};
        }
        if(ready && !exiting && chatKey==key) Post(response);
    }

    void ChatCommand(string kind, Dictionary<string,object> data, CoreWebView2WebMessageReceivedEventArgs e) {
        int key=Convert.ToInt32(data["chatKey"]);
        if(kind=="chatNew") {CloseChat();chatKey=key;return;}
        if(key!=chatKey) return;
        if(kind=="chatEnd") {CloseChat();chatKey=0;return;}
        object scope;
        if((kind=="chatList" || kind=="chatLoad") && data.TryGetValue("scope",out scope) && Object.Equals(scope,"floating")) {
            ReadLocalHistory(kind,data,key);return;
        }
        try {
            data.Remove("credential");
            data["provider"]=settings.provider;
            if(Api(settings.provider)) {
                if(kind!="chatSend") return;
                data["model"]=settings.provider=="openai"?settings.openaiModel:settings.deepseekModel;
                data["credential"]=Credential(settings,settings.provider);
                if((string)data["credential"]=="") {Post(new {type="chatError",chatKey=key,message="missingKey"});return;}
            }
            if(kind=="chatJump") {
                Guid id;
                if(!Guid.TryParseExact(Convert.ToString(data["threadId"]),"D",out id)) throw new InvalidDataException("对话编号无效。");
                using(Process.Start(new ProcessStartInfo("codex://threads/"+id.ToString("D")){UseShellExecute=true})) {}
                return;
            }
            if(kind=="chatSend") {
                var files=new List<string>();
                if(e.AdditionalObjects!=null) foreach(object value in e.AdditionalObjects) {
                    var file=value as CoreWebView2File;
                    if(file!=null) files.Add(file.Path);
                }
                data["files"]=files;
                if(files.Count!=Convert.ToInt32(data["count"])) throw new InvalidDataException("附件未能打开，请重新选择。");
            }
            if(kind=="chatSend" || kind=="chatList" || kind=="chatLoad" || kind=="chatModels") {
                if(chatWorker==null) {
                    var start=Service("chat");
                    chatWorker=Process.Start(start);
                    PumpChat(chatWorker,key);
                }
            }
            if(chatWorker!=null) {
                byte[] bytes=Utf8.GetBytes(json.Serialize(data)+"\n");
                chatWrites=WriteChat(chatWorker,key,chatWrites,bytes);
            }
        } catch(Exception err) {
            if(kind=="chatModels") {Post(new {type="chatModels",chatKey=key,error=err.Message});return;}
            if(kind=="chatList" || kind=="chatLoad") {Post(new {type="chatBrowseError",chatKey=key,request=data["request"],message=err.Message});return;}
            Post(new {type="chatError",chatKey=key,message="无法连接浮窗对话。"+err.Message});
        }
    }

    void Reveal()
    {
        if(!Visible) Show();
        if(WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams {
        get {
            var style=base.CreateParams;
            style.ExStyle |= 0x80; // WS_EX_TOOLWINDOW excludes the overlay from Alt+Tab.
            return style;
        }
    }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point,uint flags);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int type,out uint x,out uint y);
    static int MonitorDpi(Point point) {
        uint x,y;return GetDpiForMonitor(MonitorFromPoint(point,2),0,out x,out y)==0?(int)x:96;
    }
    static int Scale(int value,int to,int from) {return (int)Math.Round(value*(double)to/from);}
    // Older placements used Windows' virtual 96-DPI desktop coordinates.
    static Point LegacyLocation(Point logical) {
        var before=SetThreadDpiAwarenessContext(new IntPtr(-1));
        Rectangle virtualBounds;string device;
        try {var screen=Screen.FromPoint(logical);virtualBounds=screen.Bounds;device=screen.DeviceName;}
        finally {SetThreadDpiAwarenessContext(before);}
        var native=Array.Find(Screen.AllScreens,s=>s.DeviceName==device) ?? Screen.PrimaryScreen;
        var bounds=native.Bounds;int monitorDpi=MonitorDpi(bounds.Location);
        return new Point(bounds.Left+Scale(logical.X-virtualBounds.Left,monitorDpi,96),
                         bounds.Top+Scale(logical.Y-virtualBounds.Top,monitorDpi,96));
    }
    ToolbarHost(string root)
    {

        Profile=root;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        cache=Path.Combine(Profile,"cache");
        Directory.CreateDirectory(cache);
        placement=Path.Combine(Profile,"toolbar-bounds.txt");
        Text="ResearchMate"; TopMost=true; ShowInTaskbar=false;
        AutoScaleMode=AutoScaleMode.None; StartPosition=FormStartPosition.Manual;
        FormBorderStyle=FormBorderStyle.None; ControlBox=false;
        dpi=MonitorDpi(Cursor.Position); stripHeight=Scale(36,dpi,96);
        ClientSize=new Size(Scale(400,dpi,96),stripHeight); MinimumSize=new Size(Scale(308,dpi,96),1);
        var area=Screen.FromPoint(Cursor.Position).WorkingArea;
        Location=new Point(area.Right-Width-22,area.Bottom-Height-22);
        try {
            var n=Array.ConvertAll(File.ReadAllText(placement).Trim().Split(','),int.Parse);
            if(n.Length>=7) {compactWidthDip=n[5];historyWidthDip=n[6];}
            if(n.Length>7) Array.Copy(n,7,surfaceHeights,0,Math.Min(surfaceHeights.Length,n.Length-7));
            var pos=n.Length>=5?new Point(n[0],n[1]):LegacyLocation(new Point(n[0],n[1]));
            area=Screen.FromPoint(pos).WorkingArea;dpi=MonitorDpi(pos);stripHeight=Scale(36,dpi,96);
            MinimumSize=new Size(Scale(308,dpi,96),1);
            int w=Math.Min(area.Width,Math.Max(MinimumSize.Width,Scale(n[2],dpi,n.Length>=5?Math.Max(48,n[4]):96)));
            Bounds=new Rectangle(Math.Max(area.Left,Math.Min(area.Right-w,pos.X)),Math.Max(area.Top,Math.Min(area.Bottom-stripHeight,pos.Y)),w,stripHeight);
        } catch(IOException) {} catch(FormatException) {} catch(OverflowException) {} catch(IndexOutOfRangeException) {}
        stripAnchor=Location;
        BackColor=Color.FromArgb(16,17,18); TransparencyKey=BackColor; Opacity=.97;
        orbTimer.Tick+=(s,e)=>CheckOrb();
        FormClosed+=(s,e)=>orbTimer.Dispose();
        view.BackColor=BackColor; view.DefaultBackgroundColor=Color.Transparent;
        view.Dock=DockStyle.Fill; Controls.Add(view);
        Shown+=Start;
        FormClosing+=(s,e)=>{
            if(translationJob!=null) translationJob.Cancel();

            exiting=true;
            StopPapers(); CancelReminder(); CloseChat(); SaveBounds();
            timer.Stop(); tray.Visible=false; tray.Dispose();
            if(paletteRegistered) UnregisterHotKey(Handle, PaletteId);
            if(ideaHotkey) UnregisterHotKey(Handle, IdeaHotkeyId);
        };
        var menu=new ContextMenuStrip();
        menu.Items.Add("打开 ResearchMate",null,(s,e)=>ShowApp());
        menu.Items.Add("退出",null,(s,e)=>Close());
        tray=new NotifyIcon {Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),
            Text=Text, ContextMenuStrip=menu, Visible=true};
        tray.DoubleClick+=(s,e)=>ShowApp();
    }
    readonly NotifyIcon tray;
    bool ready, exiting, dirtyBounds;
    string Profile {get;set;}
    void ShowApp() {
        Reveal();Activate();view.Focus();
        if(ready) Post(new {type="showFull"});
    }
    ProcessStartInfo Service(string role) {
        var python=Environment.GetEnvironmentVariable("RESEARCHMATE_PYTHON");
        var embedded=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"runtime","python.exe");
        if(String.IsNullOrWhiteSpace(python) && File.Exists(embedded)) python=embedded;
        if(String.IsNullOrWhiteSpace(python)) {
            foreach(var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
                var folder=dir.Trim().Trim('"');
                if(!Path.IsPathRooted(folder)) continue;
                var candidate=Path.Combine(folder,"python.exe");
                if(File.Exists(candidate) && new FileInfo(candidate).Length>0) {python=candidate;break;}
            }
        }
        if(String.IsNullOrWhiteSpace(python) || !Path.IsPathRooted(python) || !File.Exists(python))
            throw new InvalidOperationException("请安装 Python 3.11+，或将 RESEARCHMATE_PYTHON 设为 python.exe 的完整路径。");
        var info=new ProcessStartInfo(python,
            "-E -s -B -m researchmate "+role) {
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,
            RedirectStandardInput=true,RedirectStandardOutput=true,StandardOutputEncoding=Utf8
        };
        info.EnvironmentVariables["RESEARCHMATE_HOME"]=Profile;
        info.EnvironmentVariables.Remove("DEEPSEEK_API_KEY");
        info.EnvironmentVariables.Remove("OPENAI_API_KEY");
        return info;
    }
    void SaveBounds()
    {
        if(!dirtyBounds || WindowState!=FormWindowState.Normal) return;
        try {
            var anchor=chatLayout=="reader"?stripAnchor:readerAnchor;
            int width=chatLayout=="reader"?(folded?expandedWidth:Width):Scale(readerWidthDip,dpi,96);
            File.WriteAllText(placement,String.Join(",",anchor.X,anchor.Y,width,stripHeight,dpi,compactWidthDip,historyWidthDip)+","+String.Join(",",surfaceHeights));
            dirtyBounds=false;
        } catch(IOException) {}
    }
    [StructLayout(LayoutKind.Sequential)]
    struct NativeRect { public int left,top,right,bottom; }
    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
    const uint MoveOnly=0x0001 | 0x0004 | 0x0010 | 0x0100; // NOSIZE | NOZORDER | NOACTIVATE | NOCOPYBITS
    protected override void WndProc(ref Message message) {
        if(message.Msg==0x0312 && message.WParam.ToInt32()==PaletteId && ready) {
            // Capture a keyboard selection before the reader loses focus.
            checkSelection=true;
            SamplePaper(this,EventArgs.Empty);
            Reveal();Activate();view.Focus();
            Post(new {type="paletteOpen"});
            return;
        }
        if(message.Msg==0x0312 && message.WParam.ToInt32()==IdeaHotkeyId && ready) {
            Reveal();Activate();view.Focus();
            Post(new {type="ideaOpen"});
            return;
        }
        if(message.Msg==0x02E0 && ready) { // WM_DPICHANGED supplies a new physical window rectangle.
            var rect=(NativeRect)Marshal.PtrToStructure(message.LParam,typeof(NativeRect));
            int oldDpi=dpi;dpi=message.WParam.ToInt32()&65535;stripHeight=Scale(stripHeight,dpi,oldDpi);
            minimumFullWidth=Scale(minimumFullWidth,dpi,oldDpi);
            stripOffset=Scale(stripOffset,dpi,oldDpi);
            readingHeadroom=Scale(readingHeadroom,dpi,oldDpi);
            ballWidth=Scale(ballWidth,dpi,oldDpi);
            if(folded) {
                expandedWidth=Scale(expandedWidth,dpi,oldDpi);
                expandedHeight=Scale(expandedHeight,dpi,oldDpi);
                expandedStripHeight=Scale(expandedStripHeight,dpi,oldDpi);
            }
            MinimumSize=new Size(folded?1:Math.Min(Screen.FromPoint(new Point(rect.left,rect.top)).WorkingArea.Width,minimumFullWidth),1);
            stripAnchor=new Point(rect.left,rect.top+StripTop);
            PlaceSurface(rect.right-rect.left,rect.bottom-rect.top);
            if(gesture!=null){gestureMonitor=IntPtr.Zero;gesturePointer=Cursor.Position;gestureAnchor=stripAnchor;gestureWidth=Width;}
            return;
        }
        base.WndProc(ref message);
    }

    void PlaceSurface(int width, int height) {
        if(folded) {width=ballWidth;height=stripHeight;}
        width=Math.Max(MinimumSize.Width,width);
        var area=Screen.FromRectangle(new Rectangle(stripAnchor,new Size(width,stripHeight))).WorkingArea;
        width=Math.Min(area.Width,width);
        height=Math.Min(area.Height,Math.Max(stripHeight,height));
        stripAnchor.X=Math.Max(area.Left,Math.Min(area.Right-width,stripAnchor.X));
        stripAnchor.Y=Math.Max(area.Top,Math.Min(area.Bottom-(folded?stripHeight-StripTop:stripHeight),stripAnchor.Y));
        int offset=folded?StripTop:Math.Min(StripTop,height-stripHeight);
        if(folded || offset==0 || gesture!=null) readingHeadroom=0;
        readingHeadroom=Math.Max(readingHeadroom,offset);
        int preferredTop=Math.Max(stripAnchor.Y,area.Top+readingHeadroom)-offset;
        bool dockAbove=preferredTop+height>area.Bottom;
        int top=Math.Max(area.Top,Math.Min(preferredTop,area.Bottom-height));
        var bounds=new Rectangle(stripAnchor.X,top,width,height);
        if(bounds!=Bounds) {
            // Translate the existing layered surface. Let DWM reveal the old location.
            if(bounds.Size!=Size || !SetWindowPos(Handle,IntPtr.Zero,bounds.X,bounds.Y,0,0,MoveOnly))
                Bounds=bounds;
        }
        if(above!=dockAbove) {above=dockAbove; if(ready) Post(new {type="dock",above=above});}
        dirtyBounds=true;
    }

    // Transparent pixels between the shortcut buttons pass mouse events to other windows.
    // Check the whole folded area, with a small grace period for crossing the gaps.
    void CheckOrb() {
        if(!ready || !folded || exiting || !Visible) return;
        var zone=Bounds;
        int margin=Scale(orbNear?9:3,dpi,96);
        zone.Inflate(margin,margin);
        if(zone.Contains(Cursor.Position)) orbUntil=DateTime.UtcNow.AddMilliseconds(320);
        bool near=DateTime.UtcNow<orbUntil;
        if(near==orbNear) return;
        orbNear=near;
        Post(new {type="orbHover",near});
    }
    void SetBallMode(bool collapse,object sequence,int width,int height) {
        if(collapse!=folded) {
            if(collapse) {
                expandedWidth=Width;expandedHeight=Height;expandedStripHeight=stripHeight;
                ballWidth=width;stripHeight=height;
            } else stripHeight=expandedStripHeight;
            folded=collapse;
            MinimumSize=new Size(folded?1:Math.Min(Screen.FromPoint(stripAnchor).WorkingArea.Width,minimumFullWidth),1);
            PlaceSurface(expandedWidth,expandedHeight);
        }
        orbNear=false;
        orbTimer.Enabled=folded && !orbPinned;
        if(folded) {orbUntil=DateTime.UtcNow.AddMilliseconds(600);CheckOrb();}
        Post(new {type="ballState",collapsed=folded,sequence=sequence});
    }

    void SetChatLayout(string mode) {
        if(mode==chatLayout || (mode!="reader" && mode!="history" && mode!="compact")) return;
        if(chatLayout=="reader") {
            readerWidthDip=Scale(folded?expandedWidth:Width,96,dpi);
            readerAnchor=stripAnchor;
        }
        chatLayout=mode;
        var area=Screen.FromPoint(readerAnchor).WorkingArea;
        int normal=Scale(readerWidthDip,dpi,96);
        int preferred=mode=="history"?historyWidthDip:compactWidthDip;
        int width=mode=="reader"?normal:Math.Min(area.Width,preferred>0?Scale(preferred,dpi,96):Math.Max(normal,Scale(mode=="history"?636:540,dpi,96)));
        stripAnchor=readerAnchor;
        if(folded) expandedWidth=width;
        else PlaceSurface(width,Height);
        Post(new {type="chatLimits",height=Math.Max(80,Scale(area.Height,96,dpi)-60)});
    }

    void WindowDrag(Dictionary<string,object> data) {
        string phase=(string)data["phase"];
        if(phase=="begin") {
            double scale=gestureScale=(double)ClientSize.Width/Math.Max(1,Convert.ToInt32(data["width"]));
            gesturePointer=PointToScreen(new Point((int)Math.Round(Convert.ToDouble(data["x"])*scale),
                (int)Math.Round(Convert.ToDouble(data["y"])*scale)));
            gestureMonitor=MonitorFromPoint(gesturePointer,2);
            gesture=(string)data["action"];gestureAnchor=new Point(Left,Top+StripTop);gestureWidth=Width;
            gestureBounds=Bounds;
            if(gesture.StartsWith("edge-")) {
                heightTarget=Convert.ToString(data["target"]);targetHeight=Convert.ToInt32(data["targetHeight"]);targetMinimum=Convert.ToInt32(data["minimum"]);
            }
        } else if(phase=="move" && gesture!=null) {
            var pos=Cursor.Position;
            // Use the coordinates of this input event, even when later events are already queued.
            // Across displays, Windows supplies the common physical coordinate space.
            bool sameDisplay=gestureMonitor!=IntPtr.Zero && MonitorFromPoint(pos,2)==gestureMonitor;
            int dx=sameDisplay?(int)Math.Round(Convert.ToDouble(data["dx"])*gestureScale):pos.X-gesturePointer.X;
            int dy=sameDisplay?(int)Math.Round(Convert.ToDouble(data["dy"])*gestureScale):pos.Y-gesturePointer.Y;
            if(gesture.StartsWith("edge-")) {
                string edge=gesture.Substring(5);
                var area=Screen.FromRectangle(gestureBounds).WorkingArea;
                int l=gestureBounds.Left,r=gestureBounds.Right,t=gestureBounds.Top,b=gestureBounds.Bottom;
                int minHeight=Math.Min(area.Height,Math.Max(1,gestureBounds.Height+(int)Math.Ceiling((targetMinimum-targetHeight)*gestureScale)));
                if(edge.Contains("w")) l=Math.Max(area.Left,Math.Min(r-MinimumSize.Width,l+dx));
                if(edge.Contains("e")) r=Math.Min(area.Right,Math.Max(l+MinimumSize.Width,r+dx));
                if(edge.Contains("n")) t=Math.Max(area.Top,Math.Min(b-minHeight,t+dy));
                if(edge.Contains("s")) b=Math.Min(area.Bottom,Math.Max(t+minHeight,b+dy));
                Bounds=Rectangle.FromLTRB(l,t,r,b);
                int offset=StripTop;
                stripAnchor=new Point(l,t+Math.Max(0,offset));
                if(edge.Contains("w") || edge.Contains("e")) {
                    if(chatLayout=="compact") compactWidthDip=Scale(Width,96,dpi);
                    if(chatLayout=="history") historyWidthDip=Scale(Width,96,dpi);
                }
                if(chatLayout!="reader") readerAnchor=stripAnchor;
                if(edge.Contains("n") || edge.Contains("s")) {
                    int index=Array.IndexOf(surfaceNames,heightTarget);
                    if(index>=0) {
                        surfaceHeights[index]=Math.Max(targetMinimum,targetHeight+(int)Math.Round((Height-gestureBounds.Height)/gestureScale));
                        Post(new {type="edgeHeight",target=heightTarget,height=surfaceHeights[index]});
                    }
                }
                dirtyBounds=true;return;
            }
            var previous=stripAnchor;
            if(gesture=="move") stripAnchor=new Point(gestureAnchor.X+dx,gestureAnchor.Y+dy);
            PlaceSurface(gesture=="width"?gestureWidth+dx:Width,Height);
            if(chatLayout!="reader" && gesture=="move") readerAnchor.Offset(stripAnchor.X-previous.X,stripAnchor.Y-previous.Y);
        } else if(phase=="end") {gesture=null;SaveBounds();}
    }

    void Post(object value) { view.CoreWebView2.PostWebMessageAsJson(json.Serialize(value)); }
    async void TranslateClipboard(int request,string text=null) {
        if(translationJob!=null) translationJob.Cancel();
        using(var job=new CancellationTokenSource()) {
            translationJob=job;
            string result=null,error=null;
            try {

                if(text==null) text=Clipboard.GetText();
                if(text.Length>30000) throw new InvalidOperationException("请分段翻译，每次最多三万字。");
                result=await Task.Run(()=>DeepSeek.Translate(text,job.Token),job.Token);
                job.Token.ThrowIfCancellationRequested();
            } catch(OperationCanceledException) {
                error="翻译已取消。";
            } catch(InvalidOperationException err) {
                error=err.Message;
            } catch(Exception) {
                error="无法完成翻译，请稍后重试。";
            } finally {
                if(translationJob==job) {
                    translationJob=null;
                    if(!exiting && ready) Post(new {type="translationResult",request,text=error==null?result:null,error});
                }
            }
        }
    }

    void Preferences(Dictionary<string,object> change=null) {
        string path=Path.Combine(Profile,"preferences.json");
        var cfg=new Dictionary<string,object>();
        try {
            if(File.Exists(path)) cfg=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(path,Utf8)) ?? cfg;
        } catch(ArgumentException) {} catch(IOException) {}
        object value;
        if(change!=null) {
            if(change.TryGetValue("scheme",out value)) cfg["toolbar_scheme"]=value;
            if(change.TryGetValue("chatModel",out value)) cfg["chat_model"]=value;
            File.WriteAllText(path,json.Serialize(cfg),Utf8);
        }
        string scheme=cfg.TryGetValue("toolbar_scheme",out value) && Object.Equals(value,"dark")?"dark":"light";
        string chatModel=cfg.TryGetValue("chat_model",out value)?value as string:null;
        object models=null;
        try {
            string file=Path.Combine(Profile,"chat-models.json");
            if(File.Exists(file)) models=json.DeserializeObject(File.ReadAllText(file,Utf8));
        } catch(IOException) {} catch(ArgumentException) {}

        Post(new {type="preferences",scheme,chatModel,models});
    }
    void BrowserEvent(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if(new Uri(e.Source).GetLeftPart(UriPartial.Path)!=Page) return;
        string kind="";
        try {
            var data=json.Deserialize<Dictionary<string,object>>(e.WebMessageAsJson);
            kind=(string)data["type"];
            if(kind=="ready") {
                ready=true;
                try {orbPinned=File.Exists(OrbSettings) && File.ReadAllText(OrbSettings).Trim()=="1";}
                catch(IOException) {} catch(UnauthorizedAccessException) {}
                Post(new {type="orbPrefs",pinned=orbPinned});
                InitPapers();
                for(int i=0;i<surfaceNames.Length;i++)
                    if(surfaceHeights[i]>0) Post(new {type="edgeHeight",target=surfaceNames[i],height=surfaceHeights[i]});
                Post(new {type="dock",above=above});

                Preferences();
                LoadServices();
            } else if(kind=="checkRelease") {
                CheckRelease((string)data["repository"],false);
            } else if(kind=="openResource") {
                OpenResource((string)data["resource"],data.ContainsKey("repository")?(string)data["repository"]:null);
            } else if(kind=="saveServices") {
                SaveServices(data);
            } else if(kind=="checkService") {
                CheckService(data);
            } else if(kind=="exit") {
                Close();
            } else if(kind=="pinOrb") {
                bool requested=(bool)data["pinned"];
                try {
                    File.WriteAllText(OrbSettings,requested?"1":"0");
                    orbPinned=requested;
                } finally {Post(new {type="orbPrefs",pinned=orbPinned});}
            } else if(kind=="companionInit" || kind=="companionSave") {
                CompanionProfile(kind=="companionInit"?null:data);
            } else if(kind=="motionInit" || kind=="motionChange") {
                AvatarMotion(kind=="motionInit"?null:(string)data["value"]);
            } else if(kind=="paletteInit") {
                SetupPalette(null);
                PaletteHistory(null);
            } else if(kind=="paletteUse") {
                PaletteHistory((string)data["name"]);
            } else if(kind=="paletteGlobal") {
                SetupPalette((bool)data["enabled"]);
            } else if(kind=="paletteEditing") {
                return;
            } else if(kind=="ideaInit") {
                // Global shortcuts are opt-in to avoid stealing keys from other applications.
                Post(new {type="ideaShortcut",available=ideaHotkey});
            } else if(kind=="ideaEditing") {
                ideaEditing=(bool)data["active"];
            } else if(kind=="idea") {
                IdeaCommand(data);
            } else if(kind=="paperRequest") {
                PaperRequest(data,e);
            } else if(kind=="todoInit" || kind=="todoChange") {
                TaskCommand(kind,data);
            } else if(kind=="setPreference") {
                Preferences(data);
            } else if(kind=="chatLayout") {
                SetChatLayout(Convert.ToString(data["view"]));
            } else if(kind=="surfaceSize") {
                if(folded || (gesture!=null && gesture.StartsWith("edge-"))) return;
                if(data.ContainsKey("pixelRatio") && Math.Abs(Convert.ToDouble(data["width"])*Convert.ToDouble(data["pixelRatio"])-ClientSize.Width)>4) return;
                double scale=(double)ClientSize.Width/Math.Max(1,Convert.ToInt32(data["width"]));
                if(data.ContainsKey("minWidth")) {
                    minimumFullWidth=(int)Math.Ceiling(Convert.ToInt32(data["minWidth"])*scale);
                    MinimumSize=new Size(Math.Min(Screen.FromPoint(stripAnchor).WorkingArea.Width,minimumFullWidth),1);
                }
                stripHeight=Math.Max(1,(int)Math.Round(Convert.ToInt32(data["stripHeight"])*scale));
                stripOffset=data.ContainsKey("stripTop")?Math.Max(0,(int)Math.Round(Convert.ToDouble(data["stripTop"])*scale)):0;
                PlaceSurface(Width,(int)Math.Ceiling(Convert.ToInt32(data["height"])*scale));
            } else if(kind=="ballMode") {
                double ratio=data.ContainsKey("pixelRatio")?Convert.ToDouble(data["pixelRatio"]):dpi/96.0;
                int width=data.ContainsKey("width")?Convert.ToInt32(data["width"]):36;
                int height=data.ContainsKey("height")?Convert.ToInt32(data["height"]):36;
                SetBallMode((bool)data["collapsed"],data["sequence"],(int)Math.Ceiling(width*ratio),(int)Math.Ceiling(height*ratio));
            } else if(kind=="windowDrag") {
                WindowDrag(data);
            } else if(kind=="nudge") {
                string direction=(string)data["direction"];
                stripAnchor.Offset(direction=="ArrowLeft"?-8:direction=="ArrowRight"?8:0,
                                  direction=="ArrowUp"?-8:direction=="ArrowDown"?8:0);
                PlaceSurface(Width,Height);
            } else if(kind=="chatNew" || kind=="chatEnd" || kind=="chatSend" || kind=="chatList" || kind=="chatLoad" || kind=="chatJump" || kind=="chatActivity" || kind=="chatModels") {
                ChatCommand(kind,data,e);
            } else if(kind=="translateClipboard") {
                TranslateClipboard(Convert.ToInt32(data["request"]),data.ContainsKey("text")?(string)data["text"]:null);
            } else if(kind=="cancelTranslation") {
                if(translationJob!=null) translationJob.Cancel();
            }
        } catch(ObjectDisposedException) {}
          catch(Exception err) {
            if(!(err is IOException || err is UnauthorizedAccessException || err is ArgumentException ||
                 err is InvalidOperationException || err is InvalidDataException)) throw;

            Post(new {type="operationError",operation=kind});
        }
    }

    async void Start(object sender, EventArgs args)
    {
        try {
            var options=new CoreWebView2EnvironmentOptions("--disable-gpu --disable-gpu-compositing");
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(cache,"webview-compact"),options);
            var controller=env.CreateCoreWebView2ControllerOptions(); controller.IsInPrivateModeEnabled=true;
            controller.DefaultBackgroundColor=Color.Transparent;
            await view.EnsureCoreWebView2Async(env,controller);
            var web=view.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled=false; web.Settings.AreDevToolsEnabled=false;
            web.Settings.IsStatusBarEnabled=false; web.Settings.AreHostObjectsAllowed=false; web.Settings.IsZoomControlEnabled=false;
            web.AddWebResourceRequestedFilter("https://researchmate.invalid/*",CoreWebView2WebResourceContext.All);
            web.WebResourceRequested+=(s,e)=>{
                string path=new Uri(e.Request.Uri).AbsolutePath;
                string mime=path=="/index.html"?"text/html":path=="/app.css" || path=="/settings.css"?"text/css":path=="/locale.js" || path=="/settings.js" || path=="/app.js" || path=="/commands.js" || path=="/companion.js" || path=="/tasks.js" || path=="/idea-fusion.js" || path=="/ideas.js" || path=="/task-language.js" || path=="/chat.js" || path=="/chat-markdown.js" || path=="/markdown-it.min.js" || path=="/katex.min.js"?"text/javascript":null;
                if(path=="/mark.png") mime="image/png";
                if(path=="/mint.svg" || path=="/peach.svg") mime="image/svg+xml";
                if(mime!=null) {
                    try {
                        var bytes=File.ReadAllBytes(Path.Combine(Assets,path.Substring(1)));
                        e.Response=env.CreateWebResourceResponse(new MemoryStream(bytes),200,"OK",
                            "Content-Type: "+mime+"; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
                        return;
                    } catch(IOException) {}
                }
                e.Response=env.CreateWebResourceResponse(null,404,"Not Found","");
            };
            web.NavigationStarting+=(s,e)=>{if(new Uri(e.Uri).GetLeftPart(UriPartial.Path)!=Page) e.Cancel=true;};
            web.NewWindowRequested+=(s,e)=>{e.Handled=true;};
            web.WebMessageReceived+=BrowserEvent;
            web.ProcessFailed+=(s,e)=>{if(!exiting){exiting=true;Close();}};
            web.Navigate(Page+"?v="+DateTime.UtcNow.Ticks);

            timer.Tick+=(s,e)=>{ if(gesture==null) SaveBounds();if(ready && !exiting) CheckReminder(); };
            timer.Start();
        } catch(Exception err) {
            if(MessageBox.Show("请检查 Microsoft Edge WebView2 Runtime。打开微软安装页面？\nOpen Microsoft’s WebView2 installer page?\n\n"+err.Message,Text,MessageBoxButtons.YesNo,MessageBoxIcon.Warning)==DialogResult.Yes) OpenResource("webview");
            Close();
        }
    }

    [STAThread]
    static int Main() {
        try {SetProcessDpiAwarenessContext(new IntPtr(-4));} catch(EntryPointNotFoundException) {}
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string profile=Environment.GetEnvironmentVariable("RESEARCHMATE_HOME");
        if(String.IsNullOrWhiteSpace(profile))
            profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ResearchMate");
        profile=Path.GetFullPath(profile);
        bool owner;
        string hash=BitConverter.ToString(SHA256.Create().ComputeHash(Utf8.GetBytes(profile.ToUpperInvariant()))).Replace("-","");
        using(var instance=new Mutex(true,"Local\\ResearchMate-"+hash,out owner)) {
            if(!owner) {MessageBox.Show("ResearchMate 已在运行，请双击托盘图标。","ResearchMate");return 0;}
            Application.Run(new ToolbarHost(profile));
        }
        return 0;
    }
}
