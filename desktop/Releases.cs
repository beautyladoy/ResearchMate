using System;
using System.IO;
using System.Net;
using System.Diagnostics;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal static class ReleaseFeed {
    public static bool Valid(string repo) {
        return repo!=null && Regex.IsMatch(repo,@"\A[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}\z");
    }
    public static string Page(string repo) {
        if(!Valid(repo)) throw new ArgumentException();
        return "https://github.com/"+repo+"/releases/latest";
    }
    public static string Issues(string repo) {
        if(!Valid(repo)) throw new ArgumentException();
        return "https://github.com/"+repo+"/issues/new/choose";
    }
    public static Version Parse(string body) {
        var data=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(body);
        Version next;
        string tag=Convert.ToString(data["tag_name"]);
        if(!Object.Equals(data["draft"],false) || !Object.Equals(data["prerelease"],false)
           || !Regex.IsMatch(tag,@"\Av?\d+\.\d+\.\d+\z") || !Version.TryParse(tag.TrimStart('v'),out next))
            throw new InvalidDataException();
        return next;
    }
    public static Version Get(string repo) {
        if(!Valid(repo)) throw new ArgumentException();
        // Older Framework targets default to TLS 1.0 even on current Windows.
        // Leave OS-managed protocols alone, upgrade legacy-only defaults.
        var protocols=ServicePointManager.SecurityProtocol;
        if((int)protocols!=0 && (protocols & SecurityProtocolType.Tls12)==0)
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        var req=(HttpWebRequest)WebRequest.Create("https://api.github.com/repos/"+repo+"/releases/latest");
        req.UserAgent="ResearchMate-Update-Check";
        req.Accept="application/vnd.github+json";
        req.AllowAutoRedirect=false;
        req.Timeout=12000;req.ReadWriteTimeout=12000;
        using(var response=(HttpWebResponse)req.GetResponse())
        using(var input=new StreamReader(response.GetResponseStream())) {
            if(response.StatusCode!=HttpStatusCode.OK)throw new InvalidDataException();
            var buf=new char[1024*1024];
            int count=input.ReadBlock(buf,0,buf.Length);
            if(count==buf.Length)throw new InvalidDataException();
            return Parse(new string(buf,0,count));
        }
    }
}

internal sealed partial class ToolbarHost {
    static string DefaultRepository() {
        try {
            string name=File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"repository.txt")).Trim();
            if(ReleaseFeed.Valid(name)) return name;
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
        return "";
    }
    static readonly Version CurrentRelease=new Version(typeof(ToolbarHost).Assembly.GetName().Version.ToString(3));
    bool checking;
    void AutoCheck() {
        if(!settings.completed || !settings.autoCheck || !ReleaseFeed.Valid(settings.repository)) return;
        string stamp=Path.Combine(Profile,"last-check.txt");
        try {
            if(File.Exists(stamp) && (DateTime.UtcNow-File.GetLastWriteTimeUtc(stamp)).TotalHours<24 &&
               File.ReadAllText(stamp)==settings.repository)return;
            File.WriteAllText(stamp,settings.repository,Utf8);
        } catch(IOException){return;} catch(UnauthorizedAccessException){return;}
        CheckRelease(settings.repository,true);
    }
    async void CheckRelease(string repository,bool automatic) {
        if(checking || !ReleaseFeed.Valid(repository)) {
            if(!automatic) Post(new {type="releaseResult",repository,error=checking?"busy":"invalid"});
            return;
        }
        checking=true;
        string error=null;
        Version latest=null;
        try {latest=await Task.Run(()=>ReleaseFeed.Get(repository));}
        catch(WebException ex) {
            using(var r=ex.Response as HttpWebResponse) {
                error=r!=null && r.StatusCode==HttpStatusCode.NotFound?"empty":"network";
            }
        }
        catch(Exception) {error="invalidRelease";}
        finally {checking=false;}
        if(exiting || !ready || (automatic && (!settings.autoCheck || repository!=settings.repository))) return;
        Post(new {type="releaseResult",repository,automatic,error,
                  latest=latest==null?"":latest.ToString(),available=latest!=null && latest>CurrentRelease});
    }
    void OpenResource(string id,string repository=null) {
        string url;
        switch(id) {
            case "webview":url="https://developer.microsoft.com/en-us/microsoft-edge/webview2/";break;
            case "python":url="https://www.python.org/downloads/windows/";break;
            case "codex":url="https://developers.openai.com/codex/app/";break;
            case "pdf":url="https://www.tug.org/texlive/windows.html";break;
            case "issues":if(!ReleaseFeed.Valid(repository))return;url=ReleaseFeed.Issues(repository);break;
            case "release":if(!ReleaseFeed.Valid(repository))return;url=ReleaseFeed.Page(repository);break;
            default:return;
        }
        try {using(Process.Start(new ProcessStartInfo(url){UseShellExecute=true})) {}}
        catch(System.ComponentModel.Win32Exception) {if(ready && !exiting) Post(new {type="operationError",operation="openResource"});}
    }
}
