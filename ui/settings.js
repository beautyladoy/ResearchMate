"use strict";
let services={provider:"codex",language:"zh"};
function providerName(p=services.provider) {return {codex:"Codex",deepseek:"DeepSeek",openai:"OpenAI"}[p];}
function serviceMessage(code) {
  const messages={
    badRepository:["请输入有效的 GitHub 仓库名，例如 owner/repository。","Use a GitHub repository in owner/repository form."],
    missingKey:["请先填写 API 密钥。","Enter an API key first."],
    lockedKey:["密钥无法解锁，请在本机重新填写。","Key locked. Enter it again on this PC."],
    badKey:["请检查密钥格式，去掉空格。","Check the key format and remove spaces."],
    invalidKey:["密钥无效或已撤销。","The key is invalid or revoked."],
    balance:["账户余额不足。","Insufficient funds."],
    denied:["账号没有访问权限。","Access denied for this account."],
    rateLimit:["请求受限，请检查额度或稍后重试。","Check your quota or retry later."],
    unsupported:["模型不支持此请求，请检查模型、图片和上下文长度。","Check model, image support and context length."],
    modelMissing:["模型不可用，请核对模型 ID。","Model unavailable. Check its ID."],
    interrupted:["回答未完整生成，请重试。","Response incomplete. Try again."],
    wrongHistory:["找不到当前服务的历史，请新建对话。","History unavailable for this provider. Start a new chat."],
    networkError:["网络连接失败，请检查网络或代理。","Connection failed. Check network or proxy."],
    serviceError:["无法读取服务响应，请稍后重试。","Service unavailable. Try again later."],
    pythonError:["无法启动 Python 3.11+，请检查环境。","Python 3.11+ unavailable. Check setup."],
    login:["请先登录 Codex，再重新测试。","Sign in to Codex and retry."],
    noModels:["没有可用的模型。","No models available."],
    timeout:["连接超时，请检查网络。","Timed out. Check your network."],
    saveFailed:["保存失败，请检查数据目录权限。","Cannot save. Check profile permissions."],
    badModel:["请填写有效的模型 ID。","Enter a valid model ID."],
    occupied:["请先处理提问草稿或等待本次回答结束，再切换服务。","Finish your draft or wait for the reply before switching providers."]
  };
  return messages[code]?bi(...messages[code]):t(code);
}
(()=>{
  const box=el("setup"),language=el("setupLanguage"),secret=el("apiSecret"),model=el("apiModel");
  let draft,page,checks={},counter=0,saving=false;
  function room(){box.style.setProperty("--setup-room",Math.max(230,screen.availHeight-strip.offsetHeight-26)+"px");}
  layoutObserver.observe(box);
  window.addEventListener("resize",room);
  function fail(message="") {
    el("setupError").textContent=message;
    el("setupError").hidden=!message;
  }
  const repo=el("repository"),auto=el("autoCheck");
  const repoOk=value=>/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,99}$/.test(value);
  let release=null,checking="";
  function resource(resource,repository=""){send({type:"openResource",resource,repository});}
  function releasePanel() {
    const name=draft.repository,valid=repoOk(name),result=release?.repository===name?release:null;
    const busy=!!checking;
    el("versionInfo").textContent="v"+services.version+"   ·   Windows x64";
    el("checkNow").disabled=busy||!valid;
    el("checkNow").setAttribute("aria-busy",String(busy));
    el("checkNow").textContent=busy?bi("检查中","Checking"):bi("检查更新","Check now");
    el("repoLabel").textContent=bi("GitHub 发布仓库","GitHub release repository");
    el("autoLabel").textContent=bi("启动时自动检查更新，每天最多一次","Check on startup, at most once a day");
    el("releaseHelp").textContent=bi("仅向 GitHub 查询正式版本，不会自动下载或安装。请只填写你信任的项目仓库。","Only stable releases are queried. No automatic downloads or installs. Use a trusted repository.");
    auto.disabled=!valid;
    el("openRelease").hidden=el("openIssues").hidden=!valid;
    el("openIssues").textContent=bi("反馈与建议 ↗","Give feedback ↗");
    el("openRelease").textContent=bi("发布与下载 ↗","View releases ↗");
    el("releaseStatus").textContent=!name?bi("未绑定发布仓库。","No release repository linked."):
      !valid?serviceMessage("badRepository"):!result?"":result.error==="empty"?bi("仓库不存在或没有公开的正式版本。","Repository or public release not found."):
      result.error?bi("暂时无法检查更新，请稍后重试。","Could not check for updates. Try again later."):
      result.available?bi("发现新版本 ","New version ")+"v"+result.latest:bi("已是最新版本。","Up to date.");
  }
  repo.oninput=()=>{
    draft.repository=repo.value.trim();fail();
    if(!repoOk(draft.repository))auto.checked=draft.autoCheck=false;
    releasePanel();
  };
  auto.onchange=()=>{draft.autoCheck=auto.checked;};
  el("checkNow").onclick=()=>{
    checking=draft.repository;release=null;releasePanel();
    send({type:"checkRelease",repository:checking});
  };
  el("openIssues").onclick=()=>resource("issues",draft.repository);
  el("openRelease").onclick=()=>resource("release",draft.repository);
  el("releaseTab").onclick=()=>tab("release");
  function open() {
    if(!box.hidden) return;
    toolsOpen(false);window.commandBar?.hide();
    draft={...services,deepseekKey:"",openaiKey:""};
    repo.value=draft.repository;auto.checked=draft.autoCheck;
    language.value=draft.language;checks={};saving=false;
    box.hidden=false;strip.inert=true;room();
    tab(services.completed?"api":"env");
    probe("local");
  }
  function close() {
    if(saving) return;
    box.hidden=true;strip.inert=false;
    secret.value="";draft=null;checks={};
    setLanguage(services.language);updateContext();
    moreTools.focus({preventScroll:true});
  }
  function tab(next) {
    page=next;fail();
    for(const name of ["api","env","release"]) {
      el(name+"Page").hidden=page!==name;
      el(name+"Tab").setAttribute("aria-pressed",String(page===name));
    }
    el("setupHeading").textContent=services.completed?bi("设置","Settings"):bi("欢迎使用 ResearchMate","Welcome to ResearchMate");
    el("releaseTab").textContent=bi("关于与更新","Updates");
    releasePanel();
    el("envTab").textContent=bi("运行环境","Environment");
    el("apiTab").textContent=bi("模型服务","Models");
    el("envIntro").textContent=bi("灵感、待办和 PDF 索引可离线使用。问答服务按需配置。","Ideas, tasks and PDF indexing work offline. Chat is optional.");
    el("apiIntro").textContent=bi("选择默认问答服务。切换后分别保留各自的历史。","Choose a chat provider. Each keeps its own history.");
    el("setupSave").textContent=page==="env"?bi("下一步  →","Next  →"):bi("保存并使用","Save & use");
    el("setupSkip").textContent=services.completed?bi("取消","Cancel"):bi("稍后配置","Set up later");
    box.querySelector(".setup-content").scrollTop=0;
    environment();fields();
  }
  function environment() {
    const data=checks.local?.result, scan=el("rescan");
    scan.disabled=!data;scan.setAttribute("aria-busy",String(!data));
    scan.textContent=data?bi("重新检测","Check again"):bi("正在检测…","Checking…");
    const rows=el("envRows");rows.replaceChildren();
    const info=[
      ["ResearchMate",true,bi("本机灵感、每日回顾与待办","Local ideas, reviews and tasks")],
      ["Python",data?.compatible,data?.runtime?bi("随应用提供 · 无需另装","Bundled with ResearchMate"):bi("问答与论文索引","Chat and paper indexing"),bi("安装 Python 3.11+ 并加入 PATH，重启应用。","Add Python 3.11+ to PATH and restart.")],
      ["Codex",data?.codex,bi("已找到程序，登录状态可在下一步测试","App found. Test sign-in in Models."),bi("安装并登录 Codex，或选用其他服务。","Install and sign in, or use another provider.")],
      [data?.pdfium?bi("PDF 文本 · 内置","PDF text · built-in"):"PDF · pdftotext",data?.pdftotext,bi("提取文字并建立索引","Extract text and build an index")],
      [data?.pdfium?bi("PDF 扫描页 · 内置","PDF scans · built-in"):"PDF · pdftoppm",data?.pdftoppm,bi("把扫描页转换为图片","Convert scanned pages into images")]
    ];
    for(const [name,ok,details,fix] of info) {
      const row=document.createElement("div"),wrap=document.createElement("div"),label=document.createElement("strong"),note=document.createElement("small"),tag=document.createElement("span");
      const unknown=ok===undefined && name!=="Python";
      row.className="check-item";row.dataset.state=ok?"ok":!data||unknown?"pending":"help";
      label.textContent=name;
      note.textContent=ok||!data?details:unknown?bi("需要先配置 Python","Configure Python first"):
        fix||bi("安装 Poppler 或 TeX Live 并加入 PATH。","Add Poppler or TeX Live to PATH.");
      tag.textContent=ok?(name==="Python"?data.python:bi("已就绪","Ready")):!data?"…":unknown?bi("未检测","Unchecked"):bi("待配置","Set up");
      wrap.append(label,note);row.append(wrap);
      if(data&&!unknown&&!ok) {
        const get=document.createElement("button");
        get.type="button";get.textContent=bi("获取 ↗","Get ↗");
        get.onclick=()=>resource(name==="Python"?"python":name==="Codex"?"codex":"pdf");
        row.append(get);
      } else row.append(tag);
      rows.append(row);
    }
  }
  function fields() {
    const p=draft.provider,api=p!=="codex",source=draft[p+"Source"],cleared=draft[p+"Key"]===null;
    for(const button of el("providers").children) button.setAttribute("aria-pressed",String(button.dataset.provider===p));
    el("apiFields").hidden=!api;el("codexInfo").hidden=api;
    el("codexInfo").textContent=bi("使用本机 Codex 的登录账号。可在提问框旁选择模型、浏览项目和续聊。","Use the signed-in Codex account. Choose a model beside the chat box and resume project threads.");
    secret.value=draft[p+"Key"]||"";model.value=draft[p+"Model"]||"";
    el("secretLabel").textContent=providerName(p)+" API Key";
    el("removeSecret").hidden=!["saved","locked"].includes(source);
    el("removeSecret").textContent=cleared?bi("撤销","Undo"):bi("移除","Remove");
    secret.placeholder=cleared?bi("保存后移除本机密钥","Local key will be removed"):
      source==="saved"?bi("已加密保存 · 输入可替换","Encrypted key saved · type to replace"):
      source==="env"?bi("已从环境变量读取","Using environment variable"):
      source==="locked"?bi("无法解锁，请重新填写","Locked key · re-enter"):bi("粘贴密钥，仅保存在本机","Paste key · stored locally");
    el("modelLabel").textContent=bi("模型 ID","Model ID");
    el("apiHint").textContent=api?bi("密钥用当前 Windows 账户加密。测试只查询模型列表。翻译和 AI 提醒始终使用 DeepSeek。","Keys use Windows account encryption. Tests only list models. Translation and AI reminders always use DeepSeek."):
      bi("测试只检查登录状态与模型列表，不发送问题，也不创建对话。","Tests check sign-in and list models without creating a chat or sending prompts.");
    result();
  }
  function result() {
    const p=draft.provider,check=checks[p],data=check?.result,btn=el("testService"),status=el("probeStatus");
    const busy=!!check && !data;
    btn.disabled=busy;btn.setAttribute("aria-busy",String(busy));
    btn.textContent=busy?bi("测试中…","Testing…"):bi("测试连接","Test connection");
    const ids=data?.models||[];
    el("apiChoices").replaceChildren(...ids.map(id=>new Option(id,id)));
    const missing=p!=="codex" && !ids.includes(model.value.trim());
    status.dataset.state=data?.error?"error":missing?"":"ok";
    status.textContent=!data?"":data.error?serviceMessage(data.error):missing?
      bi("已连接，列表中没有此 ID，请从下拉框选择。","Connected. Select a listed model ID."):
      bi("已连接 · "+ids.length+" 个模型","Connected · "+ids.length+" models");
  }
  function probe(provider) {
    const request=++counter;
    checks[provider]={request};
    if(provider==="local")environment();else result();
    send({type:"checkService",provider,request,draft:draft[provider+"Key"]});
  }
  function save(skip) {
    if(saving)return;
    if(!skip && page==="env")return tab("api");
    const values=skip?{...services,language:draft.language,deepseekKey:"",openaiKey:""}:draft;
    if((values.repository || values.autoCheck) && !repoOk(values.repository)) {
      tab("release");repo.focus();return fail(serviceMessage("badRepository"));
    }
    if(values.provider!==services.provider && (window.commandChat.occupied() || el("chatQuestion").value)) return fail(serviceMessage("occupied"));
    for(const p of ["deepseek","openai"]) {
      if(/^sk-/i.test(values[p+"Model"]) || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/.test(values[p+"Model"])) {
        draft.provider=p;tab("api");model.focus();return fail(serviceMessage("badModel"));
      }
    }
    saving=true;box.inert=true;
    send({...values,type:"saveServices"});
  }
  el("setupOpen").onclick=open;
  el("setupClose").onclick=close;
  el("setupSkip").onclick=()=>services.completed?close():save(true);
  el("setupSave").onclick=()=>save(false);
  el("envTab").onclick=()=>tab("env");el("apiTab").onclick=()=>tab("api");
  el("rescan").onclick=()=>probe("local");
  el("testService").onclick=()=>probe(draft.provider);
  el("providers").onclick=e=>{
    if(e.target.dataset.provider) {draft.provider=e.target.dataset.provider;fail();fields();}
  };
  language.onchange=()=>{draft.language=language.value;setLanguage(language.value);tab(page);};
  model.oninput=()=>{draft[draft.provider+"Model"]=model.value.trim();fail();result();};
  secret.oninput=()=>{draft[draft.provider+"Key"]=secret.value.trim();delete checks[draft.provider];fail();result();};
  el("removeSecret").onclick=()=>{
    const key=draft.provider+"Key";
    draft[key]=draft[key]===null?"":null;delete checks[draft.provider];fields();
  };
  window.addEventListener("keydown",e=>{
    if(box.hidden)return;
    if(e.key==="Escape" && !e.isComposing){e.preventDefault();close();}
    if(e.ctrlKey && e.key.toLowerCase()==="k") e.preventDefault();
    e.stopImmediatePropagation();
  },true);
  chrome.webview.addEventListener("message",({data:m})=>{
    if(m.type==="services") {
      saving=false;box.inert=false;
      const changed=services.provider!==m.provider;
      services=m;setLanguage(m.language);
      el("setupVersion").textContent=m.version.split(".").slice(0,2).join(".");
      document.dispatchEvent(new CustomEvent("providerChanged",{detail:{changed}}));
      if(m.saved) close();
      else if(!m.completed) open();
    } else if(m.type==="releaseResult") {
      if(!m.automatic)checking="";
      release=m;
      el("setupOpen").classList.toggle("new-release",m.available && services.repository===m.repository);
      if(m.available && m.automatic)notice(bi("发现新版，请查看「设置 → 关于与更新」","New version available in Settings → Updates"));
      if(draft)releasePanel();
    } else if(m.type==="serviceCheck" && checks[m.provider]?.request===m.request && draft) {
      checks[m.provider]=m;
      if(m.provider==="local") environment();else if(m.provider===draft.provider) result();
    } else if(m.type==="saveFailed") {
      saving=false;box.inert=false;fail(serviceMessage(m.error));
    }
  });
})();
