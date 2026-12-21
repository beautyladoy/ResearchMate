using System;
using System.IO;
using System.Collections.Generic;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed partial class ToolbarHost
{
    sealed class ServiceOptions {
        public string language = "zh";
        public string provider = "codex";
        public string openaiModel = "gpt-4.1-mini";
        public string deepseekModel = Environment.GetEnvironmentVariable("DEEPSEEK_MODEL") ?? "deepseek-flash";
        public string openaiProtected = "";
        public string deepseekProtected = "";
        public bool completed = false;
        public string repository = DefaultRepository();
        public bool autoCheck = false;
        public int settingsVersion = 0;
    }
    ServiceOptions settings = new ServiceOptions();
    string OptionsFile {get {return Path.Combine(Profile,"services.json");}}
    string ChatDirectory {get {return settings.provider=="codex"?"floating-chats":"chats-"+settings.provider;}}
    static bool Api(string name) {return name=="deepseek" || name=="openai";}
    static string ModelId(string id) {
        id=(id??"").Trim();
        if(id.StartsWith("sk-",StringComparison.OrdinalIgnoreCase) || !Regex.IsMatch(id,@"^[A-Za-z0-9][A-Za-z0-9.:_/-]{0,159}$")) throw new ArgumentException("badModel");
        return id;
    }
    static string Protect(string draft,string stored) {
        if(draft=="") return stored;
        if(draft==null) return "";
        if(!Regex.IsMatch(draft,@"^[!-~]{5,1024}$")) throw new ArgumentException("badKey");
        return Convert.ToBase64String(ProtectedData.Protect(Utf8.GetBytes(draft),null,DataProtectionScope.CurrentUser));
    }
    static string Credential(ServiceOptions opts,string provider) {
        if(!Api(provider)) return "";
        string secret=provider=="openai"?opts.openaiProtected:opts.deepseekProtected;
        if(!String.IsNullOrEmpty(secret)) {
            try {return Utf8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(secret),null,DataProtectionScope.CurrentUser));}
            catch(CryptographicException) {throw new InvalidOperationException("lockedKey");}
            catch(FormatException) {throw new InvalidOperationException("lockedKey");}
        }
        return (Environment.GetEnvironmentVariable(provider.ToUpperInvariant()+"_API_KEY")??"").Trim();
    }
    string SourceOf(string provider) {
        try {
            if(Credential(settings,provider).Length==0) return "missing";
            return String.IsNullOrEmpty(provider=="openai"?settings.openaiProtected:settings.deepseekProtected)?"env":"saved";
        } catch(InvalidOperationException) {return "locked";}
    }
    void LoadServices() {
        try {
            if(File.Exists(OptionsFile)) {
                var saved=json.Deserialize<ServiceOptions>(File.ReadAllText(OptionsFile,Utf8));
                if(saved==null || (!Api(saved.provider) && saved.provider!="codex")) throw new ArgumentException();
                // Only pre-0.4 unlinked profiles inherit the packaged source.
                // Respect users who clear the field after upgrading.
                if(saved.settingsVersion==0 && !saved.autoCheck && String.IsNullOrEmpty(saved.repository))
                    saved.repository=DefaultRepository();
                settings=saved;
            }
        } catch(Exception) {Post(new {type="operationError",operation="loadServices"});}
        PublishServices(false);
        AutoCheck();
    }
    void PublishServices(bool saved) {
        var s=settings;
        DeepSeek.GetKey=()=>Credential(s,"deepseek");
        DeepSeek.Model=s.deepseekModel;
        tray.ContextMenuStrip.Items[0].Text=s.language=="en"?"Open ResearchMate":"打开 ResearchMate";
        tray.ContextMenuStrip.Items[1].Text=s.language=="en"?"Quit":"退出";
        Post(new {type="services",saved,s.language,s.provider,s.completed,s.repository,s.autoCheck,version=CurrentRelease.ToString(),s.openaiModel,s.deepseekModel,
                  openaiSource=SourceOf("openai"),deepseekSource=SourceOf("deepseek")});
    }
    void SaveServices(Dictionary<string,object> data) {
        string tmp=OptionsFile+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            var next=new ServiceOptions {
                language=(string)data["language"]=="en"?"en":"zh",
                provider=(string)data["provider"],
                openaiModel=ModelId((string)data["openaiModel"]),
                deepseekModel=ModelId((string)data["deepseekModel"]),
                openaiProtected=Protect((string)data["openaiKey"],settings.openaiProtected),
                deepseekProtected=Protect((string)data["deepseekKey"],settings.deepseekProtected),
                settingsVersion=1,
                repository=((string)data["repository"]??"").Trim(),
                autoCheck=(bool)data["autoCheck"],
                completed=true
            };
            if((next.autoCheck || next.repository!="") && !ReleaseFeed.Valid(next.repository)) throw new ArgumentException("badRepository");
            if(!Api(next.provider) && next.provider!="codex") throw new ArgumentException();
            File.WriteAllText(tmp,json.Serialize(next),Utf8);
            if(File.Exists(OptionsFile)) File.Replace(tmp,OptionsFile,null);
            else File.Move(tmp,OptionsFile);
            if(next.provider!=settings.provider) {CloseChat();chatKey=0;}
            settings=next;
            PublishServices(true);
            if(settings.provider=="codex") Preferences();
        } catch(Exception ex) {
            string error=ex.Message=="badRepository" || ex.Message=="badModel" || ex.Message=="badKey"?ex.Message:"saveFailed";
            Post(new {type="saveFailed",error});
        } finally {try {File.Delete(tmp);} catch(IOException) {} catch(UnauthorizedAccessException) {}}
    }
    static object Probe(ProcessStartInfo start,string provider,string credential) {
        using(var worker=Process.Start(start)) {
            var serializer=new JavaScriptSerializer();
            byte[] bytes=Utf8.GetBytes(serializer.Serialize(new {provider,credential})+"\n");
            var read=worker.StandardOutput.ReadToEndAsync();
            worker.StandardInput.BaseStream.Write(bytes,0,bytes.Length);
            worker.StandardInput.Close();
            if(!worker.WaitForExit(provider=="codex"?44000:26000)) {
                worker.Kill();
                return new {error="timeout"};
            }
            if(worker.ExitCode!=0 || !read.Wait(1200)) return new {error="pythonError"};
            return serializer.DeserializeObject(read.Result);
        }
    }
    async void CheckService(Dictionary<string,object> data) {
        object request=data["request"];
        string provider=(string)data["provider"];
        object result;
        try {
            if(provider!="local" && provider!="codex" && !Api(provider)) throw new ArgumentException();
            string key="";
            if(Api(provider)) {
                var draft=(string)data["draft"];
                if(draft==null) key=Credential(new ServiceOptions(),provider);
                else key=draft.Length>0?draft:Credential(settings,provider);
            }
            if(Api(provider) && key.Length==0) result=new {error="missingKey"};
            else if(Api(provider) && !Regex.IsMatch(key,@"^[!-~]{5,1024}$")) result=new {error="badKey"};
            else {
                var start=Service("check");
                result=await Task.Run(()=>Probe(start,provider,key));
            }
        } catch(Exception err) {result=new {error=err.Message=="lockedKey"?"lockedKey":"pythonError"};}
        if(!exiting && ready) Post(new {type="serviceCheck",request,provider,result});
    }
}
