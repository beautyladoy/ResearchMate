"use strict";
const el = id => document.getElementById(id);
const send=data=>window.chrome.webview.postMessage(data);
let activePanel="",noticeTimer=0,preferences={};
const strip = el("strip");
const surfaces = el("surfaces"), translation = el("translation");
const toolsPane=el("quickTools"), moreTools=el("moreTools");
function toolsOpen(open,focus=false) {
  if(!open) window.companion?.personal(false);
  toolsPane.hidden=!open;
  moreTools.setAttribute("aria-expanded",String(open));
  if(focus) (open?el("translate"):moreTools).focus({preventScroll:true});
}
function focusWorkspace(except) {
  toolsOpen(false);
  if(except!=="idea" && !el("ideaPanel").hidden) el("ideaClose").click();
  if(except!=="todo" && !el("todoPanel").hidden) el("todoClose").click();
}
function setOrbPin(on) {
  document.body.classList.toggle("orb-pinned",on);
  el("pinOrb").setAttribute("aria-pressed",String(on));
}
function updateContext() {
  let heading=window.companion?.name || "ResearchMate",detail="已就绪";
  if(!el("ideaPanel").hidden) {
    heading="科研灵感";detail=el("ideaPanel").querySelector(".idea-head [aria-pressed=true]")?.innerText || "随手记";
  } else if(!el("todoPanel").hidden) {
    heading=t("待办清单");detail=el("todoCount").textContent || t("待办");
  } else if(activePanel==="chat") {
    heading=providerName();detail=!el("chatThinking").hidden?el("chatThinking").title:
      !el("chatHistoryPane").hidden?"对话历史":"对话";
  } else if(!translation.hidden) {
    detail=el("translate").getAttribute("aria-busy")==="true"?"正在翻译":"译文";
  }
  if(window.companion?.feedback) detail=window.companion.feedback;
  for(const [id,value] of [["contextTitle",heading],["contextDetail",detail]]) {
    const label=id==="contextDetail" || heading!==window.companion?.name?t(value):value;
    if(el(id).textContent!==label) {el(id).textContent=label;el(id).title=label;}
  }
}
{
  const icons={
    settings:"M3 7h3m4 0h11M3 17h10m4 0h4M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m7 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    search:"M17 10a7 7 0 11-14 0 7 7 0 0114 0z M15 15l6 6",
    ask:"M7 19l-4 2 1-5a9 9 0 113 3z M8 10h8 M8 14h5",
    idea:"M9 17c0-4-4-4-4-9a7 7 0 0114 0c0 5-4 5-4 9z M10 21h4",
    more:"M5 12h.1M12 12h.1M19 12h.1",
    language:"M3 5h12 M9 2v3 M5 8c1 4 4 7 7 8 M13 5c-1 5-5 10-10 12 M12 21l5-12 5 12 M14 17h6",
    todo:"M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z M7 12l3 3 7-7",
    paste:"M8 4H6a2 2 0 00-2 2v13a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-2 M8 2h8v5H8z M8 13h8 M12 9v8",
    theme:"M20.7 14A9 9 0 0110 3.3 8 8 0 0020.7 14z",
    pin:"M9 4h10 M11 4l-2 8-3 2h13l-3-2 1-8 M12 14v7",
    close:"M6 6l12 12M6 18L18 6",fold:"M6 15l6-6 6 6",
    send:"M12 20V4 M5 11l7-7 7 7",past:"M3 4v6h6M3 10a9 9 0 119 11 9 9 0 01-8-5M12 7v5l3 2",
    jump:"M13 4h7v7m0-7L10 14M9 5H5v14h14v-4",
    attach:"M20 11l-8 8a6 6 0 01-8-8l8-8a4 4 0 016 6l-8 8a2 2 0 01-3-3l8-8"
  };
  const replace=(b,key)=>{b.replaceChildren();b.dataset.glyph=key;};
  for(const [id,key] of Object.entries({chatBack:"close",chatSubmit:"send",chatHistory:"past",chatJump:"jump",chatAttach:"attach"})) replace(el(id),key);
  for(const b of el("orbActions").children) replace(b,el(b.dataset.tool).dataset.glyph);
  for(const b of document.querySelectorAll("[data-glyph]")) {
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",icons[b.dataset.glyph]);svg.append(path);b.prepend(svg);
  }
  const statusObserver=new MutationObserver(updateContext);
  for(const id of ["todoCount","ideaBadge"]) statusObserver.observe(el(id),{childList:true});
  for(const id of ["ideaPanel","todoPanel","chatThinking","panel","chatHistoryPane","translate","ideaWrite","ideaBrowse","ideaDaily","ideaWeekly","ideaExplore"])
    statusObserver.observe(el(id),{attributes:true,attributeFilter:["hidden","aria-pressed","aria-busy","data-view","title"]});
  statusObserver.observe(document.body,{attributes:true,attributeFilter:["data-mode"]});
  statusObserver.observe(el("notice"),{attributes:true,attributeFilter:["hidden","class"]});
  moreTools.onclick=e=>toolsOpen(toolsPane.hidden,!e.detail);
  el("pinOrb").onclick=()=>{
    const pinned=!document.body.classList.contains("orb-pinned");
    setOrbPin(pinned);send({type:"pinOrb",pinned});
  };
  toolsPane.addEventListener("click",e=>{
    const b=e.target.closest("button");
    if(!b || ["pinOrb","readerTheme","personalOpen"].includes(b.id)) return;
    toolsOpen(false);
  },true);
  document.addEventListener("click",e=>{
    if(!toolsPane.hidden && !toolsPane.contains(e.target) && !moreTools.contains(e.target)) toolsOpen(false);
  },true);
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape" && !toolsPane.hidden && !e.isComposing) {
      e.preventDefault();e.stopImmediatePropagation();
      if(!el("personalPane").hidden) window.companion.personal(false);
      else toolsOpen(false,true);
    }
  },true);
  // Native hover spans the transparent gaps. Keyboard focus uses :focus-within.
}
let surfaceOrder=0;
// Reorder only on opening, never on a new subtitle line or streamed token.
function showLast(node) {
  node.style.order=String(++surfaceOrder);
  requestAnimationFrame(()=>{
    if(node.offsetHeight && surfaces.scrollHeight>surfaces.clientHeight)
      surfaces.scrollTop=surfaces.scrollHeight;
  });
}
let surfaceSize = "";
let wantBall=false, foldTimer=0, foldSequence=0,orbAction=null;
let dragOrigin=null, draggedTarget=null;
function foldPhase(phase) {
  document.body.dataset.fold=phase;
  strip.tabIndex=phase==="full"?0:-1;
  el("grip").setAttribute("aria-expanded",String(!wantBall));
  el("grip").setAttribute("aria-label",wantBall?t("展开主栏"):t("收起为悬浮头像"));
  el("grip").title=wantBall?t("双击头像展开"):t("双击头像收起");
}
function setFold(value) {
  if(value===wantBall) return;
  wantBall=value;
  const sequence=++foldSequence;
  clearTimeout(foldTimer);
  if(value) {
    window.commandBar?.hide();
    toolsOpen(false);
    document.body.classList.remove("orb-awake");
    foldPhase("closing");
    el("grip").focus({preventScroll:true});
    const delay=matchMedia("(prefers-reduced-motion: reduce)").matches?0:210;
    foldTimer=setTimeout(()=>{
      foldPhase("ball");
      send({type:"ballMode",collapsed:true,sequence,width:strip.offsetWidth,height:strip.offsetHeight,pixelRatio:devicePixelRatio});
    },delay);
  } else {
    foldPhase("opening");
    send({type:"ballMode",collapsed:false,sequence});
  }
}
function finishUnfold(sequence) {
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(sequence!==foldSequence || wantBall) return;
    foldPhase("full");surfaceSize="";sizeWindow();
    const action=orbAction;orbAction=null;
    if(action==="ideaButton") researchIdeas.open();
    else if(action==="chatButton" && activePanel==="chat") {focusWorkspace();el("chatQuestion").focus();}
    else if(action==="todoButton" && !el("todoPanel").hidden) {
      showLast(el("todoPanel"));
      el("todoTitle").focus({preventScroll:true});
    }
    else if(action) {
      el(action).click();
    }
  }));
}
function sizeWindow() {
  if(document.body.dataset.fold!=="full") return;
  toolsPane.style.setProperty("--tools-room",Math.max(140,screen.availHeight-strip.offsetHeight-160)+"px");
  surfaces.style.setProperty("--strip-width",strip.getBoundingClientRect().width+"px");
  const available=screen.availHeight-strip.offsetHeight-toolsPane.offsetHeight-16;
  el("palette").style.setProperty("--palette-room",Math.max(110,available-40)+"px");
  surfaces.style.maxHeight=Math.max(64,available)+"px";
  const height=Math.ceil(document.body.getBoundingClientRect().height);
  const stripTop=strip.getBoundingClientRect().top;
  const anchorHeight=strip.offsetHeight;
  // The status column grows to fill the window. Never count its current width as a minimum.
  const minWidth=document.documentElement.lang==="en"?465:430;
  const size=[innerWidth,height,anchorHeight,stripTop,minWidth,devicePixelRatio].join("/");
  if(innerWidth && height && size!==surfaceSize) {
    surfaceSize=size;
    send({type:"surfaceSize",width:innerWidth,height,stripHeight:anchorHeight,stripTop,pixelRatio:devicePixelRatio,minWidth});
  }
}
const layoutObserver=new ResizeObserver(sizeWindow);
layoutObserver.observe(document.body);
layoutObserver.observe(strip);
layoutObserver.observe(toolsPane);
const minimumHeights={strip:36,panel:100,chatDock:40,chatCard:68,chatHistoryPane:145};
function setSurfaceHeight(id,height) {
  if(!Object.hasOwn(minimumHeights,id) || !Number.isFinite(height)) return;
  height=Math.max(minimumHeights[id],Math.min(screen.availHeight-55,height));
  const target=el(id);target.dataset.sized="";target.style.setProperty("--user-height",height+"px");
}
function resizeTarget(edge) {
  if(activePanel==="chat") {
    if(!el("chatHistoryPane").hidden) return "chatHistoryPane";
    if(!el("chatCard").hidden && !el("chatCard").classList.contains("folded-answer")) return "chatCard";
    return "chatDock";
  }
  if(activePanel) return "panel";
  return "strip";
}
for(const edge of ["n","s","e","w","ne","nw","se","sw"]) {
  const handle=document.createElement("i");handle.dataset.edge=edge;el("windowEdges").append(handle);
}
function applyScheme(value) {
  if(!document.documentElement.dataset.scheme && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    requestAnimationFrame(()=>requestAnimationFrame(()=>document.body.classList.add("theme-ready")));
  }
  const dark=value==="dark";document.documentElement.dataset.scheme=dark?"dark":"light";
  const b=el("readerTheme");b.querySelector("span").textContent=dark?t("浅色模式"):t("深色模式");
  b.title=dark?t("切换浅色"):t("切换深色");b.setAttribute("aria-label",b.title);
}
el("readerTheme").onclick=()=>{
  const scheme=document.documentElement.dataset.scheme==="dark"?"light":"dark";
  applyScheme(scheme);send({type:"setPreference",scheme});
};
function dragSurface(e) {
  if(e.target.closest("#chatPane,#sourceQuote,#ideaPanel textarea,#ideaPreview,#ideaStudyCard,#ideaGroups,#fusionScroll")) return false;
  if(e.target.closest("button,select,input,textarea,label,a,[role=button],[contenteditable=true],#resize")) return false;
  // Let WebView handle the scrollbars, including the narrow overlay tracks.
  for(let node=e.target;node && node!==document.body;node=node.parentElement) {
    if(node.scrollHeight<=node.clientHeight && node.scrollWidth<=node.clientWidth) continue;
    const rect=node.getBoundingClientRect(), style=getComputedStyle(node);
    if(node.scrollHeight>node.clientHeight && /auto|scroll/.test(style.overflowY) && e.clientX>=rect.right-Math.max(12,node.offsetWidth-node.clientWidth)) return false;
    if(node.scrollWidth>node.clientWidth && /auto|scroll/.test(style.overflowX) && e.clientY>=rect.bottom-Math.max(12,node.offsetHeight-node.clientHeight)) return false;
  }
  return true;
}
document.addEventListener("pointerdown",e=>{
  if(!e.isPrimary || e.button!==0) return;
  draggedTarget=null;
  const clickable=e.target.closest("#grip,[data-cue]"),resize=e.target.closest("#resize,[data-edge]");
  if(clickable?.hasAttribute("data-cue") && (e.shiftKey || e.pointerType==="touch")) return;
  if(!clickable && !resize && !dragSurface(e)) return;
  e.preventDefault();
  const surface=clickable || resize || e.target.closest("#strip,#panel") || document.body;
  dragOrigin={target:surface,x:e.screenX,y:e.screenY,id:e.pointerId,moved:false,resize:!!resize};
  surface.setPointerCapture(e.pointerId);
  const edge=resize?.dataset.edge,target=resizeTarget(edge);
  send({type:"windowDrag",phase:"begin",action:edge?"edge-"+edge:resize?"width":"move",x:e.clientX,y:e.clientY,width:innerWidth,target,targetHeight:el(target).offsetHeight,minimum:minimumHeights[target]});
});
function trackDrag(e) {
  if(dragOrigin?.id!==e.pointerId) return;
  if(!dragOrigin.moved) {
    if(Math.hypot(e.screenX-dragOrigin.x,e.screenY-dragOrigin.y)<4) return;
    dragOrigin.moved=true;
    draggedTarget=dragOrigin.target;
    if(!dragOrigin.resize) document.body.classList.add("moving-window");
  }
  send({type:"windowDrag",phase:"move",dx:e.screenX-dragOrigin.x,dy:e.screenY-dragOrigin.y});
}
function endDrag(e) {
  if(dragOrigin?.id!==e.pointerId) return;
  if(e.type==="pointerup") trackDrag(e);
  send({type:"windowDrag",phase:"end"});
  if(dragOrigin.resize) requestAnimationFrame(()=>{surfaceSize="";sizeWindow();});
  dragOrigin=null;
  document.body.classList.remove("moving-window");
}
document.addEventListener("pointermove",trackDrag);
for(const kind of ["pointerup","pointercancel","lostpointercapture"]) document.addEventListener(kind,endDrag);
document.addEventListener("dragstart",e=>{if(dragOrigin) e.preventDefault();});
document.addEventListener("click",e=>{
  if(e.detail && draggedTarget?.contains(e.target)) {e.preventDefault();e.stopImmediatePropagation();}
},true);
el("grip").onclick=e=>{
  if(!e.detail) setFold(!wantBall);
};
el("grip").ondblclick=e=>{
  if(e.button===0 && !draggedTarget) setFold(!wantBall);
};
el("orbActions").onclick=e=>{
  const button=e.target.closest("[data-tool]");
  if(wantBall && button) {orbAction=button.dataset.tool;setFold(false);}
};
strip.onkeydown=e=>{
  if(e.target!==strip && e.target!==el("grip")) return;
  if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) return;
  e.preventDefault();send({type:"nudge",direction:e.key});
};
function notice(message) {
  clearTimeout(noticeTimer);
  el("notice").textContent=message; el("notice").hidden=false;
  noticeTimer=setTimeout(()=>{el("notice").hidden=true;},3500);
}
let translationRequest=0, translating=false;
function closeTranslation() {
  if(translating) send({type:"cancelTranslation"});
  translationRequest++;translating=false;
  el("translate").setAttribute("aria-busy","false");
  el("translate").setAttribute("aria-expanded","false");
  translation.hidden=true;
  el("translationText").value="";el("translationStatus").textContent="";
  moreTools.focus({preventScroll:true});
}
el("closeTranslation").onclick=closeTranslation;
el("translate").onclick=()=>translateText("");
function translateText(text) {
  const request=++translationRequest;
  translating=true;translation.hidden=false;showLast(translation);
  el("translate").setAttribute("aria-expanded","true");
  el("translate").setAttribute("aria-busy","true");
  el("translationText").value="";el("translationText").hidden=true;
  el("translationStatus").hidden=false;el("translationStatus").textContent=t("翻译中…");
  send({type:"translateClipboard",request,...(text?{text}:{})});
}
function panel(mode,passive=false) {
  if(mode && !passive) focusWorkspace();
  const wasChat=activePanel==="chat";
  activePanel=mode;
  document.body.classList.toggle("chat-open",mode==="chat");
  el("panel").dataset.view=mode;
  el("panel").hidden=!mode;
  el("chatPane").hidden=mode!=="chat";
  if(mode==="chat" && !wasChat) {
    showLast(el("paperBox"));
    showLast(el("chatDock"));
    if(!el("chatCard").hidden) showLast(el("chatCard"));
    if(!el("chatHistoryPane").hidden) showLast(el("chatHistoryPane"));
    queueMicrotask(()=>document.dispatchEvent(new Event("paperOpenChat")));
  } else if(mode && mode!=="chat") showLast(el("panel"));
  if(wasChat || mode==="chat") send({type:"chatLayout",view:mode==="chat" && !passive?(el("chatHistoryPane").hidden?"compact":"history"):"reader"});
  el("chatButton").setAttribute("aria-expanded",String(mode==="chat"));
}
function closePanel() {
  panel("");
  el("chatButton").focus();
}
el("exitApp").onclick=()=>send({type:"exit"});
document.addEventListener("keydown",e=>{
  if(e.key!=="Escape" || e.isComposing) return;
  if(!translation.hidden) closeTranslation();
  else if(activePanel) closePanel();
});
window.addEventListener("dragover",e=>{
  if(e.dataTransfer?.types.includes("Files")) e.preventDefault();
});
window.chrome.webview.addEventListener("message",e=>{
  const m=e.data;
  if(m.type==="orbPrefs") {setOrbPin(m.pinned);return;}
  if(m.type==="orbHover") {document.body.classList.toggle("orb-awake",m.near);return;}
  if(m.type==="ballState") {
    if(m.initial && m.collapsed) {wantBall=false;setFold(true);}
    else if(!m.collapsed && !wantBall && m.sequence===foldSequence) finishUnfold(m.sequence);
    return;
  }
  if(m.type==="showFull") {setFold(false);return;}
  if(m.type==="translationResult") {
    if(translation.hidden || m.request!==translationRequest) return;
    translating=false;el("translate").setAttribute("aria-busy","false");
    window.companion?.react(m.error?"error":"done",m.error?t("翻译未完成"):t("翻译完成"));
    el("translationStatus").textContent=serviceMessage(m.error || "");el("translationStatus").hidden=!m.error;
    el("translationText").value=m.text || "";el("translationText").hidden=!!m.error;
    el("translationText").scrollTop=0;
    showLast(translation);
    return;
  }
  if(m.type==="edgeHeight") {setSurfaceHeight(m.target,m.height);return;}
  if(m.type==="dock") {document.body.classList.toggle("above",m.above); return;}
  if(m.type==="preferences") {preferences=m;applyScheme(m.scheme);}
  if(m.type==="operationError") notice("操作失败，请检查本地设置。");
});
document.addEventListener("DOMContentLoaded",()=>send({type:"ready"}));
