"use strict";
window.companion=(()=>{
  const root=document.documentElement,grip=el("grip"),options=el("motionOptions");
  const preview=el("motionPortrait");
  preview.append(grip.querySelector(".companion").cloneNode(true));
  const parts=selector=>Array.from(document.querySelectorAll(".companion "+selector));
  const lids=parts(".lid"),lashes=parts(".lash"),eyes=parts(".eyelids"),
        signs=parts(".companion-sign");
  const reduce=matchMedia("(prefers-reduced-motion: reduce)");
  let mode="",preferred="natural",state="",flash=null,flashTimer,blinkTimer,blinkFrame;
  const defaults={name:"",avatar:"mint",expression:"smile",quiet:false};
  const portraits={mint:"mint.svg",peach:"peach.svg"};
  const editor=el("personalPane"),nickname=el("buddyName"),personalOpen=el("personalOpen");
  const stars=parts(".star-eyes"),rightEyes=parts(".eyelids > g:last-child");
  let profile={...defaults},quietTimer=0,quiet=false,edited=false;
  function personal(open) {
    if(!open && editor.hidden) return;
    editor.hidden=!open;
    el("motionHeading").textContent=open?t("个性化陪伴"):t("头像动效");
    if(!open && flash?.activity==="preview") {
      clearTimeout(flashTimer);flash=null;sync();
    }
    personalOpen.setAttribute("aria-expanded",String(open));
    personalOpen.textContent=open?t("返回"):t("个性化");
    toolsPane.scrollTop=0;
    if(!open && !toolsPane.hidden) personalOpen.focus({preventScroll:true});
    wake();
  }
  personalOpen.onclick=()=>personal(editor.hidden);
  function cleanName(text) {
    return Array.from(typeof text==="string"?text.trim():"").slice(0,8).join("");
  }
  function configure(value,save=false) {
    profile={name:cleanName(value?.name),avatar:Object.hasOwn(portraits,value?.avatar)?value.avatar:"mint",
      expression:["smile","wink","stars"].includes(value?.expression)?value.expression:"smile",quiet:value?.quiet===true};
    nickname.value=profile.name;
    el("buddyQuiet").checked=profile.quiet;
    for(const b of editor.querySelectorAll("input[type=radio]"))
      b.checked=b.value===(b.name==="buddyLook"?profile.avatar:profile.expression);
    root.dataset.avatar=profile.avatar;
    for(const img of [...parts(".companion-head img"),el("todoAlert").querySelector("img")])
      if(img.getAttribute("src")!==portraits[profile.avatar]) img.src=portraits[profile.avatar];
    el("todoAlert").querySelector("strong").textContent=profile.name || "ResearchMate";
    if(save) {edited=true;send({type:"companionSave",...profile});}
    updateContext();wake();sync(true);
  }
  nickname.oninput=e=>{
    if(e.isComposing) return;
    const name=cleanName(nickname.value);
    if(Array.from(nickname.value).length>8) nickname.value=name;
    if(profile.name===name) return;
    profile.name=name;
    edited=true;send({type:"companionSave",...profile});
    el("todoAlert").querySelector("strong").textContent=name || "ResearchMate";
    updateContext();
  };
  nickname.oncompositionend=()=>nickname.oninput({isComposing:false});
  nickname.onblur=()=>{nickname.value=profile.name;};
  nickname.onkeydown=e=>{if(!e.isComposing && e.key==="Enter"){e.preventDefault();nickname.blur();}};
  editor.onchange=({target:b})=>{
    if(b.name==="buddyLook") configure({...profile,avatar:b.value},true);
    if(b.name==="buddyFace") {configure({...profile,expression:b.value},true);el("buddyTry").click();}
    if(b.id==="buddyQuiet") configure({...profile,quiet:b.checked},true);
  };
  el("buddyReset").onclick=()=>{
    configure(defaults,true);apply("natural");send({type:"motionChange",value:"natural"});
    react("done","已恢复默认");
  };
  el("buddyTry").onclick=()=>react("done","完成表情预览","preview");


  function canDim() {
    return profile.quiet && !el("chatCard").hidden && activePanel==="chat" &&
      toolsPane.hidden && el("todoAlert").hidden && flash?.kind!=="error" && el("chatThinking").hidden;
  }
  function wake() {
    clearTimeout(quietTimer);quietTimer=0;
    if(quiet) {quiet=false;delete root.dataset.quiet;apply(preferred);}
    else armQuiet();
  }
  function armQuiet() {
    if(!canDim()) {
      if(quietTimer || quiet) wake();
    } else if(!quiet && !quietTimer) {
      quietTimer=setTimeout(()=>{
        quietTimer=0;
        if(canDim()) {quiet=true;root.dataset.quiet="";apply(preferred);}
      },6000);
    }
  }
  for(const event of ["pointermove","pointerdown","keydown","focusin"])
    document.addEventListener(event,wake,{passive:true});
  const signsByState={
    idle:"",
    think:'<circle cx="4" cy="9" r="1.65"/><circle cx="9" cy="9" r="1.65"/><circle cx="14" cy="9" r="1.65"/>',
    done:'<path d="m3 9 4 4 8-9" stroke="currentColor" fill="none" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>',
    idea:'<path d="M7 13C7 10 3 10 3 6a6 6 0 0 1 12 0c0 4-4 4-4 7zm0 2h4v2H7Z"/>',
    review:'<path d="M1 3q4-2 7 1v12q-3-3-7-1zm16 0q-4-2-7 1v12q3-3 7-1z"/>',
    error:'<rect x="7.4" y="2" width="3.2" height="9" rx="1.6"/><circle cx="9" cy="14" r="1.7"/>',
    focus:'<path d="m2 16 1-5 8-8 4 4-8 8zm10-14 1-1q1-1 2 0l2 2q1 1 0 2l-1 1z"/>',
    remind:'<path d="M9 1 11.4 6.1 17 7 13 11 14 16.6 9 14 4 16.6 5 11 1 7 6.6 6.1z"/>'
  };
  function attr(nodes,key,value) {for(const n of nodes) n.setAttribute(key,value);}
  function eyelid(t,happy=false) {
    attr(eyes,"visibility",t<.01?"hidden":"visible");
    if(t<.01) return;
    // A curved lash sweeps over each eye, following the original 192px illustration.
    const outer=115+10*t,inner=118+7*t,c=101+(happy?9:39)*t;
    const edge="M58 "+outer+" Q70 "+c+" 84 "+inner;
    attr(lids,"d",edge+" L86 "+(inner+1)+" Q88 104 68 107 L60 110 L56 114 L56 "+(outer+2)+"Z");
    attr(lashes,"d",edge+" M59 "+outer+" l-3 -2");
    if(t>.95) attr(lids,"d","M56 112 Q69 103 82 109 Q88 113 86 133 Q76 141 60 135 L56 123Z");
  }
  function cancelBlink() {
    clearTimeout(blinkTimer);cancelAnimationFrame(blinkFrame);eyelid(0);
    attr(rightEyes,"visibility","inherit");attr(stars,"visibility","hidden");
  }
  function celebrate() {
    if(profile.expression==="stars") attr(stars,"visibility","visible");
    else {
      eyelid(1,true);
      if(profile.expression==="wink") attr(rightEyes,"visibility","hidden");
    }
  }
  function blink() {
    if(mode==="still" || document.hidden || state==="done") return;
    const start=performance.now();
    function tick(now) {
      const ms=now-start;
      if(ms>182) {eyelid(0);scheduleBlink();return;}
      const t=Math.max(0,Math.min(1,ms/60,(182-ms)/94));
      eyelid(t*t*(3-2*t));blinkFrame=requestAnimationFrame(tick);
    }
    blinkFrame=requestAnimationFrame(tick);
  }
  function scheduleBlink() {
    clearTimeout(blinkTimer);
    if(mode!=="still" && !document.hidden)
      blinkTimer=setTimeout(blink,(mode==="soft"?7200:3100)+Math.random()*4100);
  }
  function react(kind,text,activity="") {
    clearTimeout(flashTimer);flash={kind,text,activity};
    flashTimer=setTimeout(()=>{flash=null;sync();updateContext();},kind==="error"?3200:activity?2100:1450);
    sync(true);updateContext();
  }
  function decide() {
    if(!el("todoAlert").hidden) return ["remind","待办提醒"];
    if(flash?.kind==="error") return ["error",flash.text];
    if(flash?.activity==="preview" && !editor.hidden) return ["done",flash.text];
    if(!el("chatThinking").hidden) return ["think",el("chatThinking").title];
    if(el("translate").getAttribute("aria-busy")==="true") return ["think","正在翻译"];
    if(flash) return [flash.kind,flash.text];
    if(document.body.dataset.fold==="full" && document.activeElement?.matches("input:not([type]),input[type=text],input[type=search],textarea:not([readonly])"))
      return ["focus","正在输入"];
    return ["idle","待机中"];
  }
  function sync(force=false) {
    armQuiet();
    const [next,description]=decide();
    const caption=reduce.matches?"系统已开启减少动态效果":description;
    if(el("motionStatus").textContent!==caption) el("motionStatus").textContent=caption;
    if(grip.getAttribute("aria-description")!==description) grip.setAttribute("aria-description",description);
    if(state===next && force!==true) return;
    state=next;root.dataset.companion=next;
    const glyph=next==="done" && signsByState[flash?.activity]?flash.activity:next;
    for(const s of signs) s.innerHTML=signsByState[glyph]?'<svg viewBox="0 0 18 18" fill="currentColor">'+signsByState[glyph]+'</svg>':"";
    cancelBlink();
    if(state==="done" && (mode==="natural" || flash?.activity==="preview")) celebrate();else scheduleBlink();
  }
  function apply(value) {
    preferred=value;mode=reduce.matches || quiet?"still":value;
    root.dataset.motion=mode;
    for(const button of options.querySelectorAll("input")) button.checked=button.value===preferred;
    sync(true);
  }
  options.onchange=e=>{
    apply(e.target.value);
    send({type:"motionChange",value:preferred});
    if(mode==="natural") react("done","自然动效已开启");
  };
  reduce.addEventListener("change",()=>apply(preferred));
  document.addEventListener("visibilitychange",()=>sync(true));
  grip.addEventListener("pointermove",e=>{
    if(mode!=="natural" || e.buttons || e.pointerType!=="mouse") return;
    const b=grip.getBoundingClientRect();
    grip.style.setProperty("--look",((e.clientX-b.left)/b.width-.5)*9+"deg");
  });
  grip.addEventListener("pointerleave",()=>grip.style.removeProperty("--look"));
  for(const event of ["focusin","focusout"]) document.addEventListener(event,()=>queueMicrotask(sync));
  const observer=new MutationObserver(()=>sync());
  for(const id of ["quickTools","chatThinking","todoAlert","translate","chatCard","panel"])
    observer.observe(el(id),{attributes:true,attributeFilter:["hidden","aria-busy","title"]});
  observer.observe(document.body,{attributes:true,attributeFilter:["data-mode","data-fold"]});
  chrome.webview.addEventListener("message",({data:m})=>{
    if(m.type==="companionProfile" && !edited) {
      try {configure(JSON.parse(m.value));} catch {configure(defaults);}
    } else if(m.type==="companionError") notice("无法读写助手设置");
    else if(m.type==="motionSetting") {
      apply(m.value);
      if(m.failed) notice("无法保存头像动效偏好");
    } else if(m.type==="todoError") react("error","待办未更新");
  });
  apply(preferred);send({type:"motionInit"});send({type:"companionInit"});
  return {react,personal,get name(){return profile.name;},
    get feedback(){return state==="done" && flash?.activity && flash.activity!=="preview"?flash.text:"";}};
})();
