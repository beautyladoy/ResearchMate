"use strict";
window.commandBar=(()=>{
  const pane=el("palette"), input=el("commandInput"), rows=el("commandRows"), hint=el("commandHint");
  const launcher=el("commandOpen"), globalKey=el("commandGlobal");
  const commands=[
    ["query","提问","在当前对话中问 Codex","ask"],
    ["idea","记下","保存一条科研灵感","idea"],
    ["translate","翻译","DeepSeek · 留空翻译剪贴板","language"],
    ["find","查找","同时搜索本机论文和灵感","search"],
    ["todo","待办","识别时间并添加提醒","todo"]
  ].map(([name,title,help,icon])=>({name,title,help,icon}));
  let choices=[],cursor=0,parsed,sequence=0,debounce,timeout,results=null,composing=false;
  let conflict=false, protectedDraft=false;
  const group=el("commandGroup"),include=el("usePaper"),details=el("sourceDetails"),source=el("sourceTitle");
  let recent=[],paper=null,paperProject="",projectEdited=false,projectRequest=0,sticky=false;
  function remember(name) {send({type:"paletteUse",name});}
  function ranked() {
    const weight=c=>recent.reduce((n,x,i)=>n+(x===c.name?Math.pow(.84,i):0),0);
    return commands.slice().sort((a,b)=>weight(b)-weight(a));
  }
  function sameSource(a,b) {
    return a?.id===b?.id && a?.rev===b?.rev && a?.page===b?.page && a?.selection===b?.selection;
  }
  function selectedPaper() {return include.checked?paper:null;}
  function projectName() {
    return (el("ideaScope").value || (selectedPaper() && paperProject) || commandChat.project() || researchIdeas.activeProject()).slice(0,80);
  }
  function follow(p) {
    const id=++projectRequest;
    paper=p;paperProject="";details.hidden=true;
    source.setAttribute("aria-expanded","false");
    if(!projectEdited) group.value=projectName();
    researchIdeas.paperProject(p?.id||"").then(r=>{
      if(id!==projectRequest || projectEdited || pane.hidden) return;
      el("ideaProjects").replaceChildren(...r.projects.map(s=>new Option(s,s)));
      paperProject=r.project;
      const before=group.value;group.value=projectName();
      if(before!==group.value && parsed?.matches[0]?.name==="find") update();
    }).catch(()=>{});
  }
  function context() {
    const {matches,prefix,plain}=parsed;
    const name=plain||prefix?matches[0]?.name:"";
    const canUse=["query","idea","find"].includes(name) && !(name==="query" && commandChat.hasLibrary());
    const changed=!sameSource(paper,commandChat.paper());
    el("commandProject").hidden=name!=="idea";
    el("commandPaper").hidden=!canUse || (!paper && !changed);
    el("commandContext").hidden=el("commandPaper").hidden && el("commandProject").hidden;
    el("sourceChanged").hidden=!changed;
    if(el("commandPaper").hidden) {details.hidden=true;source.setAttribute("aria-expanded","false");return;}
    const label=paper?[paper.title,paper.page?"第 "+paper.page+" 页":"",paper.selection?"已选 "+paper.selection.length+" 字":""].filter(Boolean):[bi("未附论文","No paper")];
    const kind=name==="query"?"提问附带":name==="idea"?"记录来源":"相关灵感";
    source.replaceChildren(node("small",include.checked?kind:"已移除"),node("span",label[0]));
    if(label.length>1) source.append(node("small",label.slice(1).join(" · ")));
    source.title=label.join(" · ")+" · 点击预览";
    el("sourceAction").textContent=!include.checked?"本次不附带论文和选段。":name==="query"?bi("选段和相关页面将发送给 ","Share excerpts with ")+providerName():
      name==="idea"?"保存论文名和页码。未填写想法时，选段会放入可编辑的草稿。":"在本机按论文、页码、主题和项目匹配。";
    el("sourceQuote").textContent=paper?.selection||"未检测到选段。可在 PDF 中选中文字后按 Ctrl + C，再打开命令框。";
    el("sourceChanged").textContent=commandChat.paper()?t("更新来源"):"移除旧来源";
  }
  source.onclick=()=>{details.hidden=!details.hidden;source.setAttribute("aria-expanded",String(!details.hidden));};
  el("sourceChanged").onclick=()=>{include.checked=true;follow(commandChat.paper());update();input.focus();};
  include.onchange=()=>{
    details.hidden=true;source.setAttribute("aria-expanded","false");
    if(!projectEdited) group.value=projectName();
    update();input.focus();
  };
  group.oninput=()=>{projectEdited=true;protect();};
  group.onkeydown=e=>{if(e.key==="Enter" && !e.isComposing) {e.preventDefault();input.focus();}};
  el("forgetCommands").onclick=()=>{remember("clear");input.focus();};
  function protect() {
    const active=!!input.value.trim() || projectEdited;
    if(active!==protectedDraft) {protectedDraft=active;send({type:"paletteEditing",active});}
  }
  function parse() {
    const value=input.value.trimStart();
    const match=/^[\\＼]([a-z]*)(\s*)([\s\S]*)$/i.exec(value);
    if(!value) return {matches:ranked(),text:"",prefix:""};
    if(!match) {
      const text=value.trim();
      const timed=text.length<=240 && !/[\n?？]/.test(text) && parseTodo(text).eventAt;
      return {matches:commands.filter(c=>c.name===(timed?"todo":"query")),text,plain:true};
    }
    const prefix=match[1].toLowerCase(),text=match[3].trim();
    const matches=prefix?commands.filter(c=>c.name.startsWith(prefix)):ranked();
    // Short forms may carry Chinese text without a space. Never send an unknown command.
    if(!prefix && text || !match[2] && text && !/^[\u3400-\u9fff]/.test(text)) return {matches:[],text,prefix};
    return {matches,text,prefix,space:!!match[2]};
  }
  function hide(clear=false) {
    sequence++;clearTimeout(debounce);clearTimeout(timeout);results=null;
    pane.hidden=true;launcher.setAttribute("aria-expanded","false");
    if(clear) {input.value="";projectEdited=false;}
    sticky=!!input.value.trim() || projectEdited;
    protect();
    launcher.classList.toggle("has-input",!!input.value.trim());
    if(pane.contains(document.activeElement)) launcher.focus({preventScroll:true});
  }
  function show() {
    if(!el("setup").hidden)return;
    if(wantBall || document.body.dataset.fold!=="full") {
      orbAction="commandOpen";setFold(false);return;
    }
    toolsOpen(false);
    if(pane.hidden && !sticky) {
      include.checked=true;projectEdited=false;follow(commandChat.paper());
    }
    pane.hidden=false;
    launcher.setAttribute("aria-expanded","true");launcher.classList.remove("has-input");
    update();input.focus({preventScroll:true});
  }
  function complete(c) {
    if(!c) return;
    input.value="\\"+c.name+" "+parsed.text;
    input.focus();input.setSelectionRange(input.value.length,input.value.length);update();
  }
  function move(index) {
    if(!choices.length) return;
    cursor=(index+choices.length)%choices.length;
    for(const [i,c] of choices.entries()) c.button.setAttribute("aria-selected",String(i===cursor));
    const b=choices[cursor].button;
    input.setAttribute("aria-activedescendant",b.id);
    b.scrollIntoView({block:"nearest"});
  }
  function node(tag,text) {
    const n=document.createElement(tag);n.textContent=text;return n;
  }
  function option(c,title,detail="",side="") {
    const b=document.createElement("button");b.type="button";b.tabIndex=-1;
    b.setAttribute("role","option");b.id="commandOption"+choices.length;
    const icon=document.querySelector('[data-glyph="'+c.icon+'"] svg');
    if(icon) b.append(icon.cloneNode(true));
    const label=node("strong",title);
    if(c.name && !parsed.plain && parsed.prefix) {
      label.replaceChildren(node("b",title.slice(0,parsed.prefix.length+1)),title.slice(parsed.prefix.length+1));
    }
    b.append(label,node("span",detail),node("small",side));b.title=[title,detail].filter(Boolean).join("  ");
    b.onmousedown=e=>e.preventDefault();
    b.onclick=()=>c.kind?openResult(c):parsed.text?execute(c):complete(c);
    rows.append(b);choices.push({...c,button:b});
  }
  function render() {
    const previous=choices[cursor]?.key;
    choices=[];rows.replaceChildren();input.removeAttribute("aria-activedescendant");
    const {matches,text,prefix,plain}=parsed;
    context();
    el("forgetCommands").hidden=!!prefix || !!plain || !recent.length;
    if(results) {
      for(const kind of ["ideas","papers"]) {
        if(kind==="papers" && !text) continue;
        const group=results[kind],isIdea=kind==="ideas",title=isIdea?"灵感":"论文";
        const heading=node("div",title+"  ·  "+(group?.status || (group?.items.length?"本机匹配":"无匹配")));
        heading.className="command-group";rows.append(heading);
        if(!group?.items.length) continue;
        const add=(id,title,detail)=>option({kind,id,key:kind+id,icon:isIdea?"idea":"search"},title,detail,"↗");
        for(const r of group.items.slice(0,3)) {
          add(r.id,isIdea?r.body||"图片记录":r.title,isIdea?r.why||r.project||r.category:r.hit?"第 "+r.hit+" 页":"文献卡");
        }
        if(group.more && text) add("","查看全部"+title+"结果","");
      }
      hint.textContent=t("↑ ↓ 选择  ·  Enter 打开  ·  Esc 收起");
    } else {
      for(const c of matches) {
        const partial=!plain && prefix!==c.name;
        const count=recent.filter(name=>name===c.name).length;
        const side=!prefix && !plain && count?(recent[0]===c.name?t("最近"):count+bi(" 次","×")):text || !partial?"Enter":"Tab";
        const help=text?({translate:"用 DeepSeek 翻译输入的文字",query:bi("发送到 ","Send to ")+providerName(),idea:"保存到本机灵感库",todo:"添加到待办清单"})[c.name]:c.help;
        option(c,"\\"+c.name,t(c.title)+"  ·  "+(c.name==="query"&&!text?bi("使用 ","Using ")+providerName():t(help||c.help)),side);
      }
      hint.textContent=!matches.length?"没有匹配命令。输入 \\ 查看列表。":
        !text?t("↑ ↓ 选择  ·  Tab 补全  ·  Enter 确认"):
        t("Enter 执行  ·  Shift + Enter 换行");
    }
    if(matches[0]?.name==="query" && (prefix||plain) && commandChat.hasLibrary()) hint.textContent="沿用已选的知识库文献范围。";
    if(conflict && !input.value) hint.textContent="全局快捷键被占用，可点击主栏放大镜。";
    cursor=0;
    move(Math.max(0,choices.findIndex(c=>c.key && c.key===previous)));
    el("commandRun").disabled=!choices.length;
  }
  function receive(kind,id,items=[],more=false,status="") {
    if(id!==sequence || !results) return;
    results[kind]={items,more:more||items.length>3,status};render();
  }
  function search(text,id) {
    const p=selectedPaper();
    const notes=p?researchIdeas.paperSearch(p,text,group.value.trim()):researchIdeas.search(text);
    notes.then(r=>receive("ideas",id,r.items,r.more,p && r.items.length?"按论文相关度排序":""))
      .catch(()=>receive("ideas",id,[],false,"暂时无法搜索"));
    if(!text) return;
    send({type:"paperRequest",action:"refresh",library:"list",request:-id,query:text,offset:0});
    timeout=setTimeout(()=>receive("papers",id,[],false,"文献服务暂未响应"),6500);
  }
  function update() {
    protect();input.style.height="auto";input.style.height=Math.min(90,input.scrollHeight)+"px";
    parsed=parse();cursor=0;choices=[];results=null;
    const id=++sequence;
    clearTimeout(debounce);clearTimeout(timeout);
    const {matches,text}=parsed;
    if(matches[0]?.name==="find" && parsed.prefix && (text || (selectedPaper() && (parsed.prefix==="find" || parsed.space)))) {
      const state={items:[],status:text.length>120?"关键词限 120 字":"搜索中…"};
      results={ideas:state,papers:state};
      if(text.length<=120) debounce=setTimeout(()=>search(text,id),200);
    }
    render();
  }
  function warn(text) {hint.textContent=text;input.focus();}
  function openResult(c) {
    if(c.kind==="ideas" && c.id && researchIdeas.occupied()) return warn("灵感有未保存的内容，请先处理草稿。");
    const text=parsed.text;
    remember("find");
    hide(true);
    if(c.kind==="ideas") researchIdeas.browse(text,c.id);
    else commandChat.browse(text,c.id);
  }
  function execute(c=choices[cursor]) {
    if(!c || composing || pane.hidden) return;
    if(c.kind) return openResult(c);
    const {text,prefix}=parsed;
    if(!text && (prefix!==c.name || c.name==="find")) return complete(c);
    const p=c.name==="query" && commandChat.hasLibrary()?null:selectedPaper();
    if(!el("commandPaper").hidden && include.checked && !sameSource(paper,commandChat.paper()))
      return warn("来源已变更，请更新来源或取消勾选。");
    if(c.name==="query" && commandChat.occupied()) return warn("对话正忙或有未发送内容，请先处理。");
    if(text) {
      if(c.name==="idea" && researchIdeas.occupied()) return warn("灵感有未保存的内容，请先处理草稿。");
      if(c.name==="todo" && commandTodo.occupied()) return warn("待办仍在编辑，请先保存或取消。");
      if(c.name==="todo" && (text.length>240 || text.includes("\n"))) return warn("请用一行写一条待办，最多 240 字。");
    }
    const groupName=group.value.trim();
    remember(c.name);hide(true);
    switch(c.name) {
      case "query":commandChat.open(text,p);break;
      case "idea":researchIdeas.quickSave(text,p,groupName);break;
      case "todo":commandTodo.start(text);break;
      case "translate":translateText(text);break;
    }
  }
  input.oninput=e=>{
    if(e.isComposing || composing) return;
    // Only expand an intentional trailing space, never modify pasted text or an IME pre-edit.
    if(e.inputType==="insertText" && e.data===" " && /^[\\＼][a-z]+ $/i.test(input.value)
        && input.selectionStart===input.value.length) {
      const match=parse();
      if(match.matches.length===1 && match.prefix!==match.matches[0].name)
        input.value="\\"+match.matches[0].name+" ";
    }
    update();
  };
  input.oncompositionstart=()=>{composing=true;};
  input.oncompositionend=()=>{composing=false;update();};
  input.onpaste=e=>{
    e.stopPropagation();
    if(!e.clipboardData?.getData("text/plain") && e.clipboardData?.files.length) {
      e.preventDefault();warn("这里输入文字。图片请粘贴到提问框。");
    }
  };
  window.addEventListener("keydown",e=>{
    if(e.isComposing || composing || e.keyCode===229) {
      if(e.target===input) e.stopImmediatePropagation();
      return;
    }
    if(e.ctrlKey && !e.shiftKey && !e.altKey && e.code==="KeyK") {
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat) show();return;
    }
    if(pane.hidden) return;
    if(e.key==="Escape") {e.preventDefault();e.stopImmediatePropagation();hide();return;}
    if(e.target!==input) return;
    e.stopImmediatePropagation();
    if(e.key==="ArrowDown" || e.key==="ArrowUp") {
      if(input.value.includes("\n") && !results) return;
      e.preventDefault();move(cursor+(e.key==="ArrowDown"?1:-1));
    } else if(e.key==="Tab" && !e.shiftKey && choices[cursor]?.name) {
      e.preventDefault();complete(choices[cursor]);
    } else if(e.key==="Enter" && !e.shiftKey) {
      e.preventDefault();if(!e.repeat) execute();
    }
  },true);
  launcher.onclick=()=>pane.hidden?show():hide();
  el("commandClose").onclick=()=>hide();
  el("commandRun").onclick=()=>execute();
  globalKey.onchange=()=>send({type:"paletteGlobal",enabled:globalKey.checked});
  document.addEventListener("click",e=>{
    if(!pane.hidden && !pane.contains(e.target) && !launcher.contains(e.target) && e.target.closest("button,select")) hide();
  },true);
  chrome.webview.addEventListener("message",({data:m})=>{
    if(m.type==="paletteHistory") {
      recent=m.names;
      if(!pane.hidden && !input.value.trim()) update();
    }
    if(m.type==="paperState" && !pane.hidden) {
      const current=commandChat.paper();
      if(!input.value.trim() && !projectEdited) {follow(current);update();}
      else {
        if(sameSource(paper,current)) paper=current;
        context();
      }
    }
    if(m.type==="paletteOpen") show();
    if(m.type==="ideaOpen") hide();
    if(m.type==="paletteShortcut") {
      globalKey.checked=m.available;conflict=m.enabled&&!m.available;
      launcher.title=m.available?t("快捷命令 · Ctrl + K"):t("快捷命令 · 浮窗内 Ctrl + K");
      if(!pane.hidden) render();
    }
    if(m.type==="libraryResult" && m.request===-sequence && results) {
      clearTimeout(timeout);
      const r=m.result;receive("papers",sequence,r.rows||[],false,r.error||"");
    }
  });
  send({type:"paletteInit"});
  return {hide};
})();
