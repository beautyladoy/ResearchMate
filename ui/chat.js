"use strict";
(() => {
  const question=el("chatQuestion"), log=el("chatLog"), status=el("chatStatus");
  const pane=el("chatPane"), history=el("chatHistoryPane"), preview=el("chatAnswer");
  let key=0,sequence=0,busy=false,reply=null;
  let rawAnswer="",renderTimer=0;
  let waitClock=0;
  function stopClock() {clearInterval(waitClock);waitClock=0;delete status.dataset.elapsed;}
  function startClock() {
    stopClock();
    const start=performance.now();
    waitClock=setInterval(()=>{
      const seconds=Math.floor((performance.now()-start)/1000);
      if(status.textContent && seconds>=3) status.dataset.elapsed=" · "+seconds+" 秒";
      else delete status.dataset.elapsed;
    },1000);
  }
  let threadId=null,threadCursor=null,turnCursor=null,browseRequest=0,loadRequest=0,loading=false,loadOlder=false;
  let searchTimer=0,lastRead=0;
  const picker=el("threadPicker"), title=el("threadTitle");
  const card=el("chatCard"),scope=el("threadScope");
  const model=el("chatModel");
  let localThread=true,selectedModel="",refreshingModels=false;
  function displayModels(models,preferred) {
    if(services.provider!=="codex") {
      selectedModel=services[services.provider+"Model"];
      model.replaceChildren(new Option(selectedModel,selectedModel));
      model.title=providerName()+" · "+selectedModel;
      return;
    }
    const choices=models || [];
    selectedModel=preferred || choices.find(item=>item.default)?.id || choices[0]?.id || "";
    model.replaceChildren();
    if(!choices.some(item=>item.id===selectedModel)) {
      model.add(new Option(selectedModel || t("默认模型"),selectedModel));
    }
    for(const item of choices) {
      const label=item.label.replace(/^(GPT-\d+(?:\.\d+)?)-/i,"$1 ");
      const option=new Option(label,item.id);
      option.title=item.label;
      model.add(option);
    }
    model.add(new Option(t("刷新模型列表…"),"refresh"));
    model.value=selectedModel;
    model.title=selectedModel || t("使用 Codex 默认模型");
  }
  displayModels(preferences.models,preferences.chatModel);
  model.onchange=()=>{
    if(model.value==="refresh") {
      model.value=selectedModel;
      refreshingModels=true;update();
      status.textContent=t("正在读取可用模型…");
      cmd("chatModels");return;
    }
    selectedModel=model.value;model.title=selectedModel;
    send({type:"setPreference",chatModel:selectedModel});
  };
  const foldedMessages=new Set();
  let historyTop=null,projectId=null,projects=[],attachments=[],preparingFiles=0,attachmentEpoch=0;
  let lastActivity=0,activityRequest=0;
  function cmd(type,more={}) {send({type,chatKey:key,...more});}
  let dismissed=false;
  function activateChat() {
    if(!key) {key=++sequence;cmd("chatNew");}
  }
  pane.addEventListener("focusin",activateChat);
  pane.addEventListener("pointerdown",activateChat);
  el("dismissReply").onclick=()=>{dismissed=true;update();question.focus({preventScroll:true});};
  function update() {
    const wasHidden=card.hidden;
    card.hidden=dismissed || !history.hidden || !preview.hasChildNodes();
    if(wasHidden && !card.hidden) showLast(card);
    el("chatThinking").hidden=!busy;
    el("chatThinking").title=reply?"正在生成回答":providerName()+bi(" 正在思考"," is thinking");
    el("chatThinking").setAttribute("aria-label",el("chatThinking").title);
    el("chatSubmit").disabled=busy || loading || preparingFiles>0 || (!question.value.trim() && !attachments.length);
    el("chatAttach").disabled=loading;
    model.disabled=services.provider!=="codex" || busy || refreshingModels;
    el("chatJump").disabled=!threadId;
    el("chatBrowse").disabled=loading;
    el("chatNew").disabled=busy;
    el("chatEnd").disabled=busy;
    el("olderTurns").hidden=!picker.hidden || !turnCursor;
    el("olderTurns").disabled=loading || busy;
  }
  function foldAnswer(container,button,folded) {
    container.classList.toggle("folded-answer",folded);
    button.setAttribute("aria-expanded",String(!folded));
    button.title=folded?t("展开这条回答"):t("收起这条回答");button.textContent=folded?t("展开回答"):t("收起");
    container.querySelector(".answer-fold").inert=folded;
  }
  el("foldReply").onclick=()=>foldAnswer(card,el("foldReply"),!card.classList.contains("folded-answer"));
  function nearEnd(node) {return node.scrollHeight-node.clientHeight-node.scrollTop<12;}
  function showLatestAnswer() {
    const row=log.querySelector(".assistant:last-of-type");
    if(row && !busy) log.scrollTop+=row.getBoundingClientRect().top-log.getBoundingClientRect().top;
    else log.scrollTop=log.scrollHeight;
  }
  function showHistory(open) {
    if(!open && !history.hidden) historyTop=nearEnd(log)?null:log.scrollTop;
    history.hidden=!open;
    if(open) showLast(history);
    if(activePanel==="chat") send({type:"chatLayout",view:open?"history":"compact"});
    const button=el("chatHistory");
    button.setAttribute("aria-expanded",String(open));
    button.title=open?t("收起对话历史"):t("展开对话历史");
    button.setAttribute("aria-label",button.title);
    update();
    if(open) {
      if(!threadId && !busy && !log.childElementCount) {showPicker(true);return;}
      if(!picker.hidden) {showPicker(true);return;}
      if(historyTop===null) showLatestAnswer();else log.scrollTop=historyTop;
      log.focus({preventScroll:true});
      if(threadId && !busy && !loading && (!lastRead || (!localThread && historyTop===null && Date.now()-lastRead>8000))) loadTurns(false);
    }
  }
  function fitQuestion() {
    question.style.height="21px";
    if(question.scrollHeight>21) question.style.height=Math.min(64,question.scrollHeight)+"px";
  }
  function messageNode(cls,text,id) {
    const p=document.createElement(cls==="assistant"?"div":"p");p.className=cls;
    if(cls==="assistant") {
      p.innerHTML='<div class="answer-heading"><strong>Codex</strong><button class="paw" type="button"></button></div><div class="answer-fold"><div class="answer-inner"><div class="answer-prose"></div></div></div>';
      p.querySelector("strong").textContent=providerName();
      const button=p.querySelector(".paw");
      button.onclick=()=>{
        const folded=!p.classList.contains("folded-answer");foldAnswer(p,button,folded);
        if(id) {if(folded) foldedMessages.add(id);else foldedMessages.delete(id);}
      };
      foldAnswer(p,button,foldedMessages.has(id));
      if(text) {p.querySelector(".answer-prose").innerHTML=chatMarkdown(text).html;addCapture(p,text);}
    }
    else p.textContent=text;
    return p;
  }
  function addCapture(row,source) {
    const collect=document.createElement("button");
    collect.type="button";collect.textContent=bi("记灵感","Save idea");collect.className="chat-capture";
    collect.onclick=e=>{e.stopPropagation();researchIdeas.capture(source,providerName()+" · "+title.textContent);};
    row.querySelector(".answer-heading").append(collect);
  }
  function line(cls,text) {
    const p=messageNode(cls,text);
    log.append(p);log.scrollTop=log.scrollHeight;return p;
  }
  function fillScopes() {
    scope.replaceChildren(new Option(t("浮窗对话 · 本机"),"floating"));
    if(services.provider==="codex") scope.add(new Option(t("全部对话 · Codex"),"recent"));
  }
  document.addEventListener("providerChanged",({detail})=>{
    const direct=services.provider!=="codex";
    if(detail.changed) {
      projectId=null;projects=[];ordinary=false;
      if(key || threadId) reset(activePanel==="chat");
    }
    if(detail.changed || !key) fillScopes();
    if(!threadId && !log.childElementCount)title.textContent=picker.hidden?t("当前对话"):t("对话历史");
    el("chatJump").hidden=direct;
    el("threadArchive").parentElement.hidden=direct;
    el("chatButton").title=providerName()+bi(" 对话"," chat");
    el("fusionAsk").textContent=bi("推演 ↗","Draft prompt ↗");
    el("paperTip").textContent=bi("索引保存在本机。自动跟随会读取前台 PDF 与选段。提问时将相关片段发送给 ","Local index. Follow reads the active PDF and selection. Questions share relevant excerpts with ")+providerName()+".";
    displayModels(preferences.models,preferences.chatModel);
    update();paintPaper();updateContext();
  });
  function showPicker(open) {
    clearTimeout(searchTimer);
    browseRequest++;activityRequest++;
    picker.hidden=!open;log.hidden=open;
    el("chatBrowse").textContent=open?t("返回当前对话"):t("对话列表");
    el("chatBrowse").hidden=open && !threadId && !log.childElementCount;
    title.hidden=open && !el("chatBrowse").hidden;
    if(!threadId && !log.childElementCount) title.textContent=open?t("对话历史"):t("当前对话");
    el("chatBrowse").setAttribute("aria-expanded",String(open));update();
    if(open) {
      scope.value="floating";el("threadArchive").checked=false;el("threadSearch").value="";
      listThreads(false);el("threadSearch").focus();
    }
  }
  function listThreads(more) {
    clearTimeout(searchTimer);
    if(!more) {el("threadRows").replaceChildren();threadCursor=null;}
    el("threadMore").hidden=true;el("threadStatus").textContent=t("正在读取…");
    cmd("chatList",{request:++browseRequest,scope:scope.value,search:el("threadSearch").value.trim(),archived:el("threadArchive").checked,cursor:more?threadCursor:null});
  }
  function updateActivity(force=false) {
    if(scope.value==="floating" || !key || picker.hidden || history.hidden || activePanel!=="chat" || document.body.dataset.fold!=="full" || (!force && Date.now()-lastActivity<7000)) return;
    const box=el("threadRows").getBoundingClientRect(),ids=[];
    for(const row of el("threadRows").children) {
      const r=row.getBoundingClientRect();if(r.bottom>=box.top && r.top<=box.bottom) ids.push(row.dataset.thread);
      if(r.top>box.bottom || ids.length>=40) break;
    }
    if(ids.length) {lastActivity=Date.now();cmd("chatActivity",{request:++activityRequest,ids});}
  }
  setInterval(()=>updateActivity(),7000);
  function loadTurns(older) {
    loading=true;loadOlder=older;update();
    cmd("chatLoad",{request:++loadRequest,threadId,scope:localThread?"floating":"recent",cursor:older?turnCursor:null});
  }
  function renderReply(final) {
    clearTimeout(renderTimer);renderTimer=0;
    if(!reply) return;
    const follow=nearEnd(log), followPreview=nearEnd(preview);
    const formatted=chatMarkdown(rawAnswer,!final);
    reply.querySelector(".answer-prose").innerHTML=formatted.html;preview.innerHTML=formatted.html;
    update();
    if(final) addCapture(reply,rawAnswer);
    if(follow) log.scrollTop=log.scrollHeight;
    if(followPreview) preview.scrollTop=preview.scrollHeight;
  }
  let sensed={mode:"off"},linked=null,ordinary=false,sourceInfo="";
  const paperEl=el("paperBox"),paperMore=el("paperMore");
  const paperCmd=(action,extra={})=>send({type:"paperRequest",action,...extra});
  const samePaper=(a,b)=>a?.id===b?.id && a?.rev===b?.rev;
  const kb=el("kbPane"),chosen=new Map(),notes=new Map();
  let requestNo=0,searchDelay,kbDoc=null,libraryScope=null,offset=0;
  function queryLibrary(library,extra={}) {
    clearTimeout(searchDelay);
    paperCmd("refresh",{library,request:++requestNo,...extra});
  }
  function listLibrary(start=0) {
    offset=start;
    el("kbHint").textContent="正在检索本机索引…";
    queryLibrary("list",{query:el("kbSearch").value,offset});
  }
  function showLibrary(open) {
    kb.hidden=!open;
    el("kbToggle").setAttribute("aria-expanded",String(open));
    if(open) {paperDetails(false);listLibrary();}
  }
  function kbNode(tag,text) {
    const node=document.createElement(tag);node.textContent=text;
    if(tag==="button")node.type="button";
    return node;
  }
  function selectionCount() {
    el("kbAsk").disabled=!chosen.size;
    el("kbAsk").textContent=chosen.size?"提问 · "+chosen.size:t("对比提问");
    el("kbAsk").title=[...chosen.values()].map(d=>d.title).join("\n");
  }
  function drawLibrary(r) {
    const hint=el("kbHint"),rows=el("kbRows"),tools=el("kbTools");
    if(r.error){hint.textContent=r.error;return;}
    const list=r.op==="list";
    rows.hidden=tools.hidden=!list;el("kbCard").hidden=list;
    if(list) {
      kbDoc=null;
      rows.replaceChildren();
      hint.textContent=r.count?r.count+" 篇 · 点击标题看卡片，勾选 1–4 篇提问":
        (r.query?"未找到匹配内容，试试原文中的关键词。":"打开本地 PDF 后自动收录，索引保存在本机。");
      if(chosen.size) {
        const clear=kbNode("button","清空选择");clear.style.float="right";
        clear.onclick=()=>{chosen.clear();selectionCount();listLibrary(offset);};hint.prepend(clear);
      }
      for(const d of r.rows) {
        const wrap=kbNode("div","");wrap.className="kb-row";
        const check=kbNode("input","");check.type="checkbox";check.checked=chosen.has(d.id);
        check.disabled=d.status!=="ready";check.setAttribute("aria-label","选择 "+d.title);
        check.onchange=()=>{
          if(check.checked && chosen.size>=4){check.checked=false;hint.textContent="一次最多选择 4 篇。";return;}
          if(check.checked)chosen.set(d.id,d);else chosen.delete(d.id);
          selectionCount();
        };
        const link=kbNode("button","");
        link.append(kbNode("strong",d.title),kbNode("small",[
          d.status==="ready"?(d.page?"读到第 "+d.page+" 页 / ":"")+d.total+" 页":
            ({scan:"扫描件",indexing:"索引中",error:"提取失败"}[d.status]||"未索引"),
          d.saved?"研究卡":"",d.notes?"有笔记":"",d.id===sensed.id?"当前":""
        ].filter(Boolean).join(" · ")));
        if(d.hit)link.append(kbNode("span","第 "+d.hit+" 页 · "+d.snippet));
        link.onclick=()=>queryLibrary("card",{id:d.id});wrap.append(check,link);rows.append(wrap);
      }
      for(const [label,start] of [["上一页",r.offset-30],["下一页",r.offset+30]]) {
        if(start>=0 && start<r.count) {const b=kbNode("button",label);b.onclick=()=>listLibrary(start);rows.append(b);}
      }
      rows.scrollTop=0;
      return;
    }
    kbDoc=r;
    hint.textContent=bi("本机保存 · 提问或生成研究卡时发送原文片段给 ","Questions and cards share excerpts with ")+providerName();
    const detail=el("kbDetail"),meta=r.meta;
    detail.replaceChildren(kbNode("strong",meta.title||r.title),
      kbNode("small",[meta.authors,meta.year,meta.doi,r.total?r.total+" 页":""].filter(Boolean).join(" · ")));
    if(r.summary) {
      const answer=kbNode("div","");answer.className="answer-prose";answer.innerHTML=chatMarkdown(r.summary).html;
      detail.append(kbNode("small","AI 研究卡 · 请核对原文"),answer);
    }
    if(meta.abstract||r.intro)detail.append(kbNode("p",meta.abstract?"Zotero 摘要 · "+meta.abstract:r.intro));
    detail.scrollTop=0;
    if(r.op==="note" && notes.get(r.id)===r.note)notes.delete(r.id);
    el("kbNote").value=notes.get(r.id)??r.note;
    el("kbSaved").textContent=notes.has(r.id)?"尚未保存":r.op==="note"?"已保存在本机":"笔记仅保存在本机";
    el("kbGenerate").disabled=r.status!=="ready";
    el("kbGenerate").textContent=r.summary?"重新生成研究卡":t("生成研究卡");
  }
  function prepareLibrary(docs,card=false) {
    if(busy||loading||attachments.length||preparingFiles||question.value.trim()){
      el("kbHint").textContent="请先处理当前问题或附件，再切换到知识库提问。";return;
    }
    reset(false,true);ordinary=true;projectId=null;
    libraryScope={card,docs:docs.map(({id,rev,hit,title})=>({id,rev,hit:hit||0,title}))};
    showLibrary(false);
    question.value=card?"请用中文生成研究卡，分项概括研究问题、研究缺口、模型与假设、决策变量、求解方法、主要贡献、局限和后续方向。各项标注 PDF 页码，区分原文与推测，缺少证据时标明。":
      docs.length>1?"请对比这些论文的研究问题、方法和主要发现。每项给出论文短标题和 PDF 页码。":"";
    fitQuestion();update();paintPaper();question.focus();question.select();
  }
  el("kbToggle").onclick=()=>showLibrary(kb.hidden);
  el("kbSearch").oninput=()=>{clearTimeout(searchDelay);searchDelay=setTimeout(()=>listLibrary(),220);};
  el("kbSearch").onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();listLibrary();}};
  el("kbAsk").onclick=()=>prepareLibrary([...chosen.values()]);
  el("kbBack").onclick=()=>listLibrary(offset);
  el("kbCurrent").onclick=()=>queryLibrary("card",{id:sensed.id});
  el("kbNote").oninput=e=>{notes.set(kbDoc.id,e.target.value);el("kbSaved").textContent="尚未保存";};
  el("kbSave").onclick=()=>queryLibrary("note",{id:kbDoc.id,note:el("kbNote").value});
  el("kbRead").onclick=()=>{showLibrary(false);paperCmd("pick",{id:kbDoc.id});};
  el("kbGenerate").onclick=()=>prepareLibrary([kbDoc],true);
  el("kbExit").onclick=()=>{
    if(busy||loading||attachments.length||preparingFiles){status.textContent="请先完成当前操作。";return;}
    const draft=libraryScope.card?"":question.value;
    ordinary=false;reset(false,true);linked=sensed.id?sensed:null;
    question.value=draft;fitQuestion();paintPaper();update();
  };
  function paperDetails(open) {
    if(open)showLibrary(false);
    paperMore.hidden=!open;
    el("paperName").setAttribute("aria-expanded",String(open));
    el("paperOptions").textContent=open?"⌃":"⌄";
  }
  function paintPaper() {
    const p=sensed, has=!!p.id, locked=p.mode==="lock", use=linked && samePaper(linked,p);
    const modes={ready:"已索引",scan:"扫描件 · 请截图提问",error:"无法提取文字",indexing:"正在索引",web:"网页 PDF · 请复制选段或关联本地 PDF"};
    const desc=modes[p.status]||p.error||"切换到 Zotero、WPS 或 Chrome 中的 PDF";
    const name=el("paperName");
    name.classList.toggle("native",p.source==="Zotero · 原生");
    el("kbCurrent").disabled=!p.id||!p.path;
    el("kbScope").hidden=!libraryScope;
    if(libraryScope)el("kbScope").querySelector("span").textContent=
      (libraryScope.card?"生成研究卡 · 发送后保存到本机":"知识库提问")+bi(" · 发送所选原文片段给 "," · Share excerpts with ")+providerName()+" · "+
      libraryScope.docs.map(d=>d.title.slice(0,32)).join(" / ");
    name.textContent=has?(use?"":"可切换 · ")+p.title:(p.error|| (p.mode==="off"?t("论文感知已关闭"):t("论文感知 · 等待 PDF")));
    name.title=(p.path||p.title||"")+" · "+desc+bi(" · 点击查看设置"," · Settings");
    el("paperPage").textContent=p.status==="indexing"?"索引中":p.status==="web"&&!p.selection?"需选段":p.status==="scan"?"扫描件":
      p.page?bi("第 ","Page ")+p.page+(p.total?" / "+p.total:"")+bi(" 页",""):p.total?p.total+" 页":"";
    el("paperPin").textContent=locked?t("已锁定"):p.mode==="off"?t("开启"):has?t("跟随"):t("选 PDF");
    el("paperPin").title=locked?t("恢复自动跟随"):has?t("锁定本篇论文"):t("选择本地 PDF 或开启跟随");
    el("paperPin").setAttribute("aria-pressed",String(locked));
    el("paperUse").hidden=!has || !!use || !!libraryScope;
    el("ideaPaper").hidden=!has;
    el("paperQuote").hidden=!p.selection;
    el("paperQuote").title=(p.selection||"").slice(0,160);
    el("paperMode").value=p.mode;
    el("paperMode").options[1].disabled=!has;
    el("paperJump").hidden=el("paperSet").hidden=!has;
    const number=el("paperNumber");
    if(document.activeElement!==number)number.value=p.page||"";
    number.max=p.total||99999;
    el("paperPath").textContent=[p.source,p.path].filter(Boolean).join(" · ");
    el("paperExcerpt").hidden=!p.selection;
    el("paperExcerpt").querySelector("span").textContent=p.selection||"";
    el("paperChoices").replaceChildren();
    for(const path of p.choices||[]) {
      const b=document.createElement("button");b.type="button";b.textContent=path;
      b.onclick=()=>paperCmd("choose",{path});el("paperChoices").append(b);
    }
    const recent=el("paperRecent");
    if(document.activeElement!==recent) {
      recent.replaceChildren(new Option(t("最近阅读 · 选择后锁定"),""));
      for(const doc of p.recent||[]) {
        const o=new Option(doc.title+" · "+doc.path,doc.id);o.title=doc.path;recent.add(o);
      }
      recent.hidden=!p.recent?.length;
    }
    el("paperInfo").textContent=[p.error||desc, p.ms!=null&&has?"识别 "+p.ms+" ms":"", p.cost?"索引 "+p.cost+" ms":"",sourceInfo].filter(Boolean).join(" · ");
    question.placeholder=libraryScope?t("针对所选文献提问…"):use?(p.selection?t("针对选段提问…"):t("针对这篇论文提问…")):t("问点什么…");
  }
  function syncPaper(force=false) {
    if(libraryScope)return;
    const p=sensed;
    if(activePanel!=="chat")return;
    if(linked && samePaper(linked,p)) {
      linked=p;
      return;
    }
    if(!linked && !p.id)return;
    if(busy || preparingFiles || loading || (!force && p.mode!=="off" && (question.value.trim() || attachments.length || ordinary ||
      (!linked && (threadId || log.childElementCount || !picker.hidden)))))return;
    const wasOpen=!history.hidden,old=question.value;
    if(attachments.length){status.textContent=t("请先处理已添加的附件。");return;}
    if(key || threadId || log.childElementCount || !history.hidden)reset(false,true);
    ordinary=false;projectId=null;linked=p.id?p:null;
    question.value=old;fitQuestion();
    if(services.provider==="codex" && linked?.thread) {
      threadId=linked.thread;title.textContent=linked.title;
      if(wasOpen) showHistory(true);
    }
    update();
  }
  document.addEventListener("paperOpenChat",()=>{syncPaper();paintPaper();});
  el("ideaAnswer").onclick=()=>researchIdeas.capture(rawAnswer,providerName()+" · "+title.textContent);
  el("ideaPaper").onclick=()=>researchIdeas.capture(sensed.selection||"",sensed.title+(sensed.page?" · 第 "+sensed.page+" 页":""));
  el("paperOptions").onclick=el("paperName").onclick=()=>paperDetails(paperMore.hidden);
  el("paperQuote").onclick=()=>paperDetails(true);
  el("paperMode").onchange=e=>paperCmd("mode",{value:e.target.value});
  el("paperPin").onclick=()=>{
    if(sensed.mode==="auto" && !sensed.id)el("paperOpen").click();
    else paperCmd("mode",{value:sensed.mode==="auto"?"lock":"auto"});
  };
  el("paperUse").onclick=()=>{syncPaper(true);paintPaper();};
  el("paperOpen").onclick=()=>el("paperFile").click();
  el("paperFile").onchange=e=>{
    const file=e.target.files[0];if(!file)return;
    chrome.webview.postMessageWithAdditionalObjects({type:"paperRequest",action:"file"},[file]);e.target.value="";
  };
  el("paperRecent").onchange=e=>{if(e.target.value)paperCmd("pick",{id:e.target.value});e.target.value="";};
  el("paperClear").onclick=()=>paperCmd("clear");
  el("paperSet").onclick=()=>{
    const field=el("paperNumber");
    if(field.value && field.reportValidity())paperCmd("page",{value:+field.value});
  };
  el("paperNumber").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();el("paperSet").click();}};
  function reset(open,stay=false) {
    libraryScope=null;el("kbScope").hidden=true;
    linked=null;sourceInfo="";
    localThread=true;refreshingModels=false;
    dismissed=false;
    stopClock();
    clearTimeout(renderTimer);clearTimeout(searchTimer);renderTimer=0;rawAnswer="";
    if(key) cmd("chatEnd");
    key=open||stay?++sequence:0;busy=false;reply=null;log.replaceChildren();question.value="";
    clearAttachments();foldedMessages.clear();foldAnswer(card,el("foldReply"),false);
    threadId=null;threadCursor=null;turnCursor=null;lastRead=0;loading=false;title.textContent=t("当前对话");
    el("threadRows").replaceChildren();el("threadStatus").textContent="";showPicker(false);
    preview.replaceChildren();status.textContent="";showHistory(false);historyTop=null;fitQuestion();
    if(stay) cmd("chatNew");
    else if(open) {
      cmd("chatNew");panel("chat");
      question.focus({preventScroll:true});
    } else panel("");
    update();
  }
  function submit(includePaper=true) {
    if(busy || loading) {status.textContent="请等当前内容加载完成后再发送。";return;}
    if(preparingFiles) return;
    if(services.provider!=="codex" && ["missing","locked"].includes(services[services.provider+"Source"])) {
      status.textContent=bi("请在「更多 → 设置」中配置 ","Open More → Settings to configure ")+providerName()+" API Key";
      return;
    }
    const files=attachments.filter(a=>a.file).map(a=>a.file),images=attachments.filter(a=>a.url).map(a=>a.url);
    const text=question.value.trim() || (images.length?"请描述图片中的内容。":"");
    if(!text && !files.length) return;
    focusWorkspace();
    if(includePaper && linked && !samePaper(linked,sensed)) {
      status.textContent="当前论文已变更，请点「切换」确认或新建对话。";return;
    }
    if(includePaper && linked && !files.length && !images.length && !["ready","indexing"].includes(linked.status) && !linked.selection) {
      status.textContent="请复制一段原文或关联本地 PDF，也可以截图提问。";return;
    }
    activateChat();
    dismissed=false;
    clearTimeout(renderTimer);renderTimer=0;rawAnswer="";
    busy=true;reply=null;preview.replaceChildren();historyTop=null;showPicker(false);foldAnswer(card,el("foldReply"),false);
    if(!threadId) title.textContent=(text || files.map(f=>f.name).join("、")).slice(0,64);
    if(files.length) line("paper","文献 · "+files.map(f=>f.name).join("、"));
    if(text) line("user",(images.length?"图片 · "+images.length+" 张\n":"")+text);
    status.textContent=files.length?"正在打开文献…":bi("正在连接 ","Connecting to ")+providerName()+"…";
    startClock();
    const msg={type:"chatSend",chatKey:key,threadId,projectId,model:selectedModel,question:text,images,count:files.length};
    if(libraryScope)msg.libraryScope=libraryScope;
    if(includePaper && linked) {
      const {id,title,page,selection,rev,status}=linked;
      msg.paper={id,title,page,selection,rev,status};
    }
    try {
      if(files.length) window.chrome.webview.postMessageWithAdditionalObjects(msg,files);
      else send(msg);
      question.value="";fitQuestion();clearAttachments();
    } catch(e) {stopClock();busy=false;status.textContent="无法打开附件，请重新选择。";}
    update();
  }
  el("chatBack").onclick=()=>{showHistory(false);closePanel();};
  el("chatHistory").onclick=()=>{
    const visible=history.getClientRects().length>0;
    focusWorkspace();
    showHistory(!visible);
  };
  el("chatBrowse").onclick=()=>showPicker(picker.hidden);
  el("threadSearch").oninput=()=>{browseRequest++;clearTimeout(searchTimer);searchTimer=setTimeout(()=>listThreads(false),scope.value==="floating"?50:220);};
  el("threadArchive").onchange=()=>listThreads(false);
  scope.onchange=()=>{activityRequest++;listThreads(false);};
  el("threadMore").onclick=()=>listThreads(true);
  el("olderTurns").onclick=()=>loadTurns(true);
  el("threadRows").onclick=e=>{
    const row=e.target.closest("button[data-thread]");if(!row || busy) return;
    const name=row.title,id=row.dataset.thread;projectId=row.dataset.project || null;
    const local=scope.value==="floating";
    reset(true);ordinary=true;localThread=local;threadId=id;title.textContent=name;showHistory(true);paintPaper();
  };
  el("chatJump").onclick=()=>{if(threadId) cmd("chatJump",{threadId});};
  pane.addEventListener("keydown",e=>{
    if(e.key!=="Escape" || e.isComposing) return;
    if(!history.hidden) {
      e.stopPropagation();showHistory(false);el("chatHistory").focus();
    }
  });
  // Drag the transcript itself with a mouse. Touch, wheel and scrollbar
  // keep their native scrolling, and Shift-drag remains text selection.
  let scrollDrag=null;
  log.addEventListener("pointerdown",e=>{
    if(e.target.closest("button") || e.pointerType!=="mouse" || e.button!==0 || e.shiftKey ||
       log.scrollHeight<=log.clientHeight || e.clientX>=log.getBoundingClientRect().left+log.clientWidth) return;
    scrollDrag={id:e.pointerId,x:e.clientX,y:e.clientY,top:log.scrollTop};
  });
  log.addEventListener("pointermove",e=>{
    if(scrollDrag?.id!==e.pointerId) return;
    if(!(e.buttons&1)) {finishDrag();return;}
    const dy=e.clientY-scrollDrag.y;
    if(!log.hasPointerCapture(e.pointerId)) {
      if(Math.abs(dy)<5) return;
      if(Math.abs(e.clientX-scrollDrag.x)>Math.abs(dy)) {finishDrag();return;}
      log.setPointerCapture(e.pointerId);log.classList.add("drag-scroll");getSelection()?.removeAllRanges();
    }
    log.scrollTop=scrollDrag.top-dy;
  });
  function finishDrag() {
    if(scrollDrag && log.hasPointerCapture(scrollDrag.id)) log.releasePointerCapture(scrollDrag.id);
    scrollDrag=null;log.classList.remove("drag-scroll");
  }
  for(const event of ["pointerup","pointercancel","lostpointercapture"]) log.addEventListener(event,finishDrag);
  el("chatButton").onclick=()=>{
    const covered=!el("ideaPanel").hidden || !el("todoPanel").hidden;
    focusWorkspace();
    if(!key) {projectId=null;ordinary=false;reset(true);syncPaper();paintPaper();}
    else if(activePanel==="chat" && !covered) closePanel();
    else {panel("chat");question.focus({preventScroll:true});}
  };
  window.commandChat={
    paper:()=>sensed.id && sensed.mode!=="off"?sensed:null,
    hasLibrary:()=>!!libraryScope,
    project:()=>projects.find(p=>p.id===projectId)?.name || "",
    occupied:()=>busy || loading || preparingFiles || attachments.length || !!question.value.trim(),
    open(text,paper) {
      if(!key) {ordinary=!paper;projectId=null;reset(true);}
      else panel("chat");
      if(paper) {
        syncPaper(true);
      } else if(!libraryScope && (sensed.id || linked)) {ordinary=true;linked=null;}
      paintPaper();
      if(!history.hidden) showHistory(false);
      question.focus({preventScroll:true});
      if(!text) return;
      question.value=text;fitQuestion();update();
      submit(!!paper);
    },
    browse(query,id) {
      if(!key) el("chatButton").click();else panel("chat");
      paperEl.hidden=false;
      el("kbSearch").value=query;
      if(id) {
        kb.hidden=false;el("kbToggle").setAttribute("aria-expanded","true");
        paperDetails(false);queryLibrary("card",{id});
      } else showLibrary(true);
      requestAnimationFrame(()=>paperEl.scrollIntoView({block:"nearest"}));
    }
  };
  el("chatNew").onclick=()=>{
    if(!picker.hidden) projectId=projects.some(p=>p.id===scope.value)?scope.value:null;
    reset(true);ordinary=false;linked=sensed.id?sensed:null;paintPaper();
  };
  el("chatEnd").onclick=()=>{ordinary=false;reset(false);};
  // A deliberate handoff only. The user reviews the question before sending.
  window.prepareFusionQuestion=text=>{
    if(busy || loading || preparingFiles || attachments.length || question.value.trim() || libraryScope)
      return "请先处理当前问答、草稿或附件，再填入推演问题。";
    if(linked || threadId || log.childElementCount)
      return "请先在问答历史中关闭当前对话，避免混入其他上下文。";
    ordinary=true;projectId=null;
    if(!key) reset(true);
    else panel("chat");
    question.value=text;fitQuestion();paintPaper();update();
    question.focus({preventScroll:true});question.setSelectionRange(0,0);question.scrollTop=0;
    status.textContent="已填入 A、B 摘录和草案。核对后点击发送。";
    return "";
  };
  el("chatAttach").onclick=()=>el("chatFile").click();
  el("chatFile").onchange=e=>{const files=Array.from(e.target.files);e.target.value="";if(files.length)attach(files);};
  el("chatForm").onsubmit=e=>{e.preventDefault();submit();};
  question.oninput=()=>{fitQuestion();update();};
  question.onkeydown=e=>{
    if(e.key==="Enter" && !e.shiftKey && !e.isComposing && e.keyCode!==229) {e.preventDefault();if(!busy)submit();}
  };
  const isPaper=f=>/\.(pdf|docx|txt|md)$/i.test(f.name);
  const isImage=f=>/^image\/(png|jpeg|webp|bmp|gif)$/i.test(f.type) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name);
  function drawAttachments() {
    const list=el("chatAttachments");list.replaceChildren();list.hidden=!attachments.length;
    for(const attachment of attachments) {
      const chip=document.createElement("span");chip.className="attachment-chip";
      if(attachment.thumb) {const thumb=document.createElement("img");thumb.src=attachment.thumb;thumb.alt="";chip.append(thumb);}
      const label=document.createElement("span");label.textContent=attachment.name;label.title=attachment.name;chip.append(label);
      const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.title="移除 "+attachment.name;
      remove.onclick=()=>{
        if(attachment.thumb) URL.revokeObjectURL(attachment.thumb);
        attachments=attachments.filter(a=>a!==attachment);
        if(!attachments.length && status.textContent.startsWith("点发送会")) status.textContent="";
        drawAttachments();
      };
      chip.append(remove);list.append(chip);
    }
    update();
  }
  function clearAttachments() {
    attachmentEpoch++;preparingFiles=0;
    for(const a of attachments) if(a.thumb) URL.revokeObjectURL(a.thumb);
    attachments=[];drawAttachments();
  }
  async function prepareImage(file) {
    const bitmap=await createImageBitmap(file);
    const scale=Math.min(1,2560/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
    try {ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);} finally {bitmap.close();}
    let url=canvas.toDataURL("image/png");if(url.length>1800000) url=canvas.toDataURL("image/jpeg",.88);
    return {name:file.name||"剪贴板图片",url,thumb:URL.createObjectURL(file)};
  }
  async function attach(files) {
    if(!files.length) return;
    activateChat();
    if(files.some(f=>!isImage(f) && !isPaper(f))) {status.textContent="请选择图片、PDF、Word 或文本。";return;}
    const epoch=attachmentEpoch, staged=[];
    if(files.some(isImage)) status.textContent="正在准备图片…";
    preparingFiles++;update();
    try {
      for(const f of files) staged.push(isImage(f)?await prepareImage(f):{name:f.name,file:f});
      if(epoch!==attachmentEpoch) return;
      const combined=attachments.concat(staged),images=combined.filter(a=>a.url);
      if(images.length>8 || images.reduce((sum,a)=>sum+a.url.length,0)>18*1024*1024) throw Error("图片过多或过大，请分次发送。");
      attachments=combined;staged.length=0;status.textContent=bi("点发送会将附件交给 ","Send attachments to ")+providerName()+bi("。只发文献可留待后续提问。"," for follow-up questions.");drawAttachments();
    } catch(err) {if(epoch===attachmentEpoch) status.textContent=err.message.startsWith("图片过多")?err.message:"无法读取图片，请重新选择。";return;}
    finally {
      for(const a of staged) if(a.thumb) URL.revokeObjectURL(a.thumb);
      if(epoch===attachmentEpoch) {preparingFiles--;update();}
    }
    question.focus({preventScroll:true});
  }
  window.addEventListener("paste",e=>{
    if(!el("setup").hidden || e.target===el("commandInput") || activePanel!=="chat") return;
    const files=Array.from(e.clipboardData?.items||[]).filter(i=>i.kind==="file").map(i=>i.getAsFile()).filter(Boolean);
    if(!files.length) return;
    e.preventDefault();e.stopImmediatePropagation();attach(files);
  },true);
  window.addEventListener("drop",e=>{
    if(!el("setup").hidden) {e.preventDefault();return;}
    const files=Array.from(e.dataTransfer.files);
    const chatImage=activePanel==="chat" && files.some(isImage);
    if(!files.length || !(files.some(isPaper) || chatImage)) return;
    e.preventDefault();e.stopImmediatePropagation();strip.classList.remove("drag-image");setFold(false);
    if(!key) reset(true);else panel("chat");
    attach(files);
  },true);
  window.chrome.webview.addEventListener("message",({data:m})=>{
    if(m.type==="libraryResult"){if(m.request===requestNo)drawLibrary(m.result);return;}
    if(m.type==="paperState") {
      sensed=m;paperEl.hidden=false;
      if(el("palette").hidden) syncPaper();
      paintPaper();return;
    }
    if(m.type==="chatLimits") {document.documentElement.style.setProperty("--chat-history-max",m.height+"px");return;}
    if(m.type==="preferences") {
      displayModels(m.models,m.chatModel);
      return;
    }
    if(!key || m.chatKey!==key) return;
    switch(m.type) {
      case "chatModels":
        refreshingModels=false;
        if(m.models) {
          const previous=selectedModel;
          displayModels(m.models,m.models.some(item=>item.id===selectedModel)?selectedModel:"");
          if(selectedModel!==previous) send({type:"setPreference",chatModel:selectedModel});
        }
        status.textContent=m.error || "";update();break;
      case "chatThread":threadId=m.threadId;update();break;
      case "chatSources":
        sourceInfo="检索 "+m.elapsed+" ms"+(m.pages.length?" · 引用候选页 "+m.pages.join("、"):" · 仅选段");
        paintPaper();break;
      case "chatThreads": {
        if(m.request!==browseRequest) break;
        if(m.projects) projects=m.projects;
        const picked=scope.value;
        fillScopes();
        const group=document.createElement("optgroup");group.label="项目";
        for(const p of projects) group.append(new Option(p.name,p.id));
        if(projects.length) scope.append(group,new Option(bi("未归入项目","Unassigned"),"ungrouped"));
        if(Array.from(scope.options).some(o=>o.value===picked)) scope.value=picked;
        for(const thread of m.threads) {
          const row=document.createElement("button");row.type="button";row.dataset.thread=thread.id;
          row.dataset.project=thread.project||"";row.title=thread.title;
          const label=document.createElement("span");label.textContent=thread.title;row.append(label);
          const groupName=projects.find(p=>p.id===thread.project)?.name;
          if(scope.value==="recent" && groupName) {const tag=document.createElement("small");tag.textContent=groupName;row.append(tag);}
          const spinner=document.createElement("i");spinner.className="spinner";spinner.hidden=!thread.active && !(busy && thread.id===threadId);spinner.title=t("正在生成回答");row.append(spinner);
          el("threadRows").append(row);
        }
        threadCursor=m.cursor;el("threadMore").hidden=!threadCursor;
        el("threadStatus").textContent=el("threadRows").childElementCount?"":bi("没有找到对话。","No chats yet.");updateActivity(true);break;
      }
      case "chatActivity":
        if(m.request===activityRequest) for(const row of el("threadRows").children) row.querySelector(".spinner").hidden=!m.ids.includes(row.dataset.thread) && !(busy && threadId===row.dataset.thread);
        break;
      case "chatTranscript": {
        if(m.request!==loadRequest || m.threadId!==threadId) break;
        const height=log.scrollHeight,top=log.scrollTop,follow=nearEnd(log);
        const nodes=m.messages.map(row=>messageNode(row.role,row.text,row.id));
        if(loadOlder) {log.prepend(...nodes);log.scrollTop=top+log.scrollHeight-height;}
        else {
          log.replaceChildren(...nodes);if(follow) showLatestAnswer();else log.scrollTop=top;
        }
        reply=null;turnCursor=m.cursor;loading=false;lastRead=Date.now();update();break;
      }
      case "chatBrowseError":
        if(!picker.hidden && m.request===browseRequest) el("threadStatus").textContent=m.message;
        else if(m.request===loadRequest) {loading=false;status.textContent=serviceMessage(m.message);update();}
        break;
      case "chatStatus":status.textContent=serviceMessage(m.message);break;
      case "chatRead":line("paper","已读 · "+m.name);break;
      case "chatDelta": {
        if(waitClock) stopClock();
        if(!reply) reply=line("assistant","");
        rawAnswer+=m.text;if(!renderTimer) renderTimer=setTimeout(()=>renderReply(false),40);
        status.textContent="";break;
      }
      case "chatDone":
        if(libraryScope?.card){libraryScope.card=false;paintPaper();}
        stopClock();renderReply(true);busy=false;lastRead=Date.now();
        if(linked)paperCmd("refresh");
        status.textContent=m.warning || (reply?"":bi("文献已读，可以直接追问。","Paper ready for follow-up questions."));
        if(!picker.hidden && scope.value==="floating") listThreads(false);
        update();window.companion?.react("done",reply?bi("回答完成","Answered"):bi("文献已读","Paper ready"));break;
      case "chatError":stopClock();renderReply(false);busy=false;refreshingModels=false;status.textContent=serviceMessage(m.message);update();window.companion?.react("error",bi("问答未完成","Chat failed"));break;
    }
  });
  update();
})();
