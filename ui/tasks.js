"use strict";
(() => {
  const panel=el("todoPanel"), bubble=el("todoAlert"), button=el("todoButton");
  const input=el("todoTitle"), time=el("todoTime"), save=el("todoSave");
  const interval=el("todoInterval"), ai=el("todoAI"), feedback=el("todoFeedback");
  let book={items:[],minutes:60,ai:true}, editing="", reminder="", timer=0, refold=false;
  const pending=()=>book.items.filter(item=>!item.done);
  const change=(action,fields={})=>send({type:"todoChange",action,...fields});
  const repeat=el("todoRepeat"), lead=el("todoLead"), place=el("todoPlace"), hint=el("todoHint"), days=el("todoDays");
  const labels={daily:"每天",weekly:"每周",workdays:"周一至五",weekend:"周六、日",biweekly:"每两周",monthly:"每月",yearly:"每年"};
  const week="日一二三四五六";
  let manual=false, plan={}, occurrence=0;
  function localStamp(sec) {
    if(!sec) return "";
    const d=new Date(sec*1000);
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  }
  function pretty(sec) {
    const d=new Date(sec*1000);
    if(document.documentElement.lang==="en")return d.toLocaleString("en-US",{dateStyle:"medium",timeStyle:"short"});
    return (d.getFullYear()===new Date().getFullYear()?"":d.getFullYear()+"年")+
      (d.getMonth()+1)+"月"+d.getDate()+"日 周"+week[d.getDay()]+" "+localStamp(sec).slice(11);
  }
  function schedule(p,at=p.eventAt,preview=false) {
    const bits=[];
    if(at) bits.push(pretty(at));
    if(p.repeat) {
      let name=t(labels[p.repeat]);
      if(p.repeat==="weekly" && p.days) name+=[1,2,3,4,5,6,0].filter(d=>p.days&(1<<d)).map(d=>week[d]).join("、");
      if(p.repeat==="monthly" && p.monthDay) name+=p.monthDay+"号";
      bits.push(name);
    }
    if(p.place) bits.push(p.place);
    if(preview && at) bits.push(p.lead && at-60*p.lead>Date.now()/1000?"提前 "+p.lead+" 分钟及到点提醒":"到点提醒");
    return bits.join(" · ");
  }
  function paintPlan() {
    days.hidden=repeat.value!=="weekly";
    for(const b of days.children) b.setAttribute("aria-pressed",String(!!(plan.days & (1<<b.value))));
    hint.textContent=plan.error || schedule(plan,plan.eventAt,true);
    hint.toggleAttribute("data-warn",!!plan.error);
    hint.hidden=!hint.textContent;
    hint.title=t("点击调整时间、地点和重复规则");
  }
  function fill(p) {
    plan={eventAt:0,place:"",repeat:"",days:0,lead:0,monthDay:0,...p};
    time.value=localStamp(plan.eventAt);lead.value=plan.lead;
    repeat.value=plan.repeat;place.value=plan.place;
    if(plan.repeat==="weekly" && !plan.days && plan.eventAt) plan.days=1<<new Date(plan.eventAt*1000).getDay();
    paintPlan();
  }
  function readPlan(target) {
    manual=true;
    const eventAt=time.value?new Date(time.value).getTime()/1000:0;
    const day=eventAt?1<<new Date(eventAt*1000).getDay():0;
    if(target===repeat || target===time) {
      plan.monthDay=0;
      if(target===repeat || !plan.days || !(plan.days & (plan.days-1))) plan.days=day;
    }
    Object.assign(plan,{eventAt,place:place.value.trim(),repeat:repeat.value,lead:Number(lead.value),error:""});
    if(!eventAt && (plan.repeat||plan.lead)) plan.error="请先选择事件时间。";
    if(plan.repeat==="weekly" && !(plan.days&day)) plan.error="首次日期需要与所选星期一致，请修改时间或星期。";
    if(eventAt && eventAt*1000<Date.now()-59000) plan.error="请选择之后的事件时间。";
    paintPlan();
  }
  for(const d of [1,2,3,4,5,6,0]) {
    const b=document.createElement("button");b.type="button";b.value=d;b.textContent=week[d];
    b.onclick=()=>{plan.days^=1<<d;readPlan(b);};days.append(b);
  }
  for(const field of [time,place,lead,repeat]) field.oninput=()=>readPlan(field);
  function recognize() {manual=false;fill({...parseTodo(input.value),source:input.value.trim()});}
  input.oninput=e=>{if(!manual && !e.isComposing) recognize();};
  input.oncompositionend=()=>{if(!manual) recognize();};
  el("todoParse").onclick=recognize;
  hint.onclick=()=>setTimeRow(el("todoTimeRow").hidden);

  function openPanel(open) {
    if(open) focusWorkspace("todo");
    panel.hidden=!open;
    button.setAttribute("aria-expanded",String(open));
    if(open) {
      showLast(panel);
      input.focus({preventScroll:true});
    }
  }
  function setTimeRow(open) {
    el("todoTimeRow").hidden=!open;
    el("todoWhen").setAttribute("aria-expanded",String(open));
  }
  function edit(item) {
    editing=item?.id || "";
    input.value=item?.subject || item?.title || "";
    manual=!!item;
    fill(item?{...item,eventAt:item.eventAt||item.at}:{});
    setTimeRow(!!editing);
    save.textContent=editing?t("保存"):t("添加");
    el("todoCancel").hidden=!editing;
    if(!panel.hidden) input.focus({preventScroll:true});
  }
  function taskRow(item) {
    const row=document.createElement("div");
    row.className="task-row";
    const box=document.createElement("input");
    box.type="checkbox";box.checked=item.done;
    box.title=item.repeat?"完成本次，保留下次提醒":item.done?"重新打开":"完成";
    box.setAttribute("aria-label",box.title+" "+item.title);
    box.onchange=()=>change("done",{id:item.id,done:box.checked});
    const title=document.createElement("button");
    title.className="task-title";title.textContent=item.subject||item.title;title.title=t("编辑待办与提醒时间");
    title.onclick=()=>edit(item);
    if(item.eventAt || item.at || item.place || item.later) {
      const label=document.createElement("small");
      label.textContent=schedule(item,item.eventAt||item.at);
      if(item.later) label.textContent+=" · "+localStamp(item.later).slice(11)+" 再提醒";
      else if(!item.done && item.at && item.at<item.eventAt) label.textContent+=" · 提前 "+item.lead+" 分钟";
      else if(!item.done && !item.at && item.eventAt) label.textContent+=" · 已提醒";
      title.append(label);
    }
    const remove=document.createElement("button");
    remove.title=t("删除待办");remove.setAttribute("aria-label","删除 "+item.title);
    remove.className="task-delete";remove.textContent="×";
    remove.onclick=()=>{
      if(remove.dataset.confirm) change("delete",{id:item.id});
      else {
        remove.textContent=t("删除？");remove.dataset.confirm="yes";
        setTimeout(()=>{remove.textContent="×";delete remove.dataset.confirm;},3000);
      }
    };
    row.append(box,title,remove);
    return row;
  }
  document.addEventListener("languageChanged",()=>{
    for(const b of days.children)b.textContent=bi(week[+b.value],"SMTWTFS"[+b.value]);
    render();
  });
  function render() {
    const list=el("todoItems"), left=pending().sort((a,b)=>(a.later||a.at||Infinity)-(b.later||b.at||Infinity));
    const completed=book.items.filter(t=>t.done);
    const expanded=list.querySelector("details")?.open || false;
    for(const entry of [button,el("orbTodo")]) entry.classList.toggle("has-tasks",left.length>0);
    el("orbTodo").title=left.length?"待办 · "+left.length+bi(" 项未完成"," open"):"待办清单";
    el("orbTodo").setAttribute("aria-label",el("orbTodo").title);
    button.title="ResearchMate · "+left.length+bi(" 项待办"," tasks");
    el("todoCount").textContent=left.length+bi(" 项未完成"," open");
    el("todoPreview").disabled=!left.length;
    list.replaceChildren(...left.map(taskRow));
    if(!left.length) {
      const empty=document.createElement("p");
      empty.textContent=completed.length?t("都做完啦，歇一会儿吧。"):t("还没有待办，写下第一件事吧。");
      list.append(empty);
    }
    if(completed.length) {
      const done=document.createElement("details"), summary=document.createElement("summary");
      done.open=expanded;
      summary.textContent=t("已完成")+" · "+completed.length;
      done.append(summary,...completed.map(taskRow));list.append(done);
    }
    interval.value=String(book.minutes);ai.checked=book.ai;
    if(!book.minutes) feedback.textContent=t("已暂停全部自动提醒，包括定时提醒。");
    else if(book.ai) feedback.textContent=t("提醒时将该条待办标题发送给 DeepSeek。");
    else feedback.textContent=t("使用本机提醒文案。");
  }
  button.onclick=()=>openPanel(panel.hidden);
  window.commandTodo={
    occupied:()=>!!(editing || input.value.trim() || save.disabled || manual),
    start(text) {
      openPanel(true);
      if(!text) return;
      input.value=text;recognize();el("todoForm").requestSubmit();
    }
  };
  el("todoClose").onclick=()=>openPanel(false);
  el("todoWhen").onclick=()=>setTimeRow(el("todoTimeRow").hidden);
  el("todoCancel").onclick=()=>edit(null);
  el("todoClear").onclick=()=>{manual=true;fill({});if(!editing) setTimeRow(false);};
  el("todoForm").onsubmit=e=>{
    e.preventDefault();
    const title=input.value.trim();
    if(!title) {input.focus();return;}
    if(time.value!==localStamp(plan.eventAt)) readPlan(time);
    if(!manual && plan.source!==title) recognize();
    if(plan.eventAt && plan.eventAt*1000<Date.now()-59000) {
      plan.error="这个时间已经过去，请重新识别或修改时间。";paintPlan();
    }
    if(plan.error) {setTimeRow(true);return;}
    const {eventAt,place:location,repeat:rule,days:mask,lead:minutes,monthDay}=plan;
    const subject=plan.source===title ? plan.subject : title;
    save.disabled=true;
    change(editing?"edit":"add",{id:editing,title,subject,eventAt,place:location,repeat:rule,days:mask,lead:minutes,monthDay});
  };
  interval.onchange=ai.onchange=()=>change("settings",{minutes:Number(interval.value),ai:ai.checked});
  el("todoPreview").onclick=()=>{
    feedback.textContent="准备提醒中…";el("todoPreview").disabled=true;change("preview");
  };
  function dismiss() {
    clearTimeout(timer);
    bubble.hidden=true;reminder="";
    if(refold) setFold(true);
    refold=false;
  }
  function showReminder(m) {
    const item=pending().find(t=>t.id===m.id);
    if(!item) return;
    reminder=m.id;
    refold=refold || wantBall;
    if(wantBall) setFold(false);
    bubble.hidden=false;
    el("reminderText").textContent=m.message;
    occurrence=m.occurrence||0;
    el("reminderTask").textContent=item.subject||item.title;
    el("reminderSchedule").textContent=schedule(item,occurrence);
    el("reminderDone").textContent=item.repeat?"完成本次":t("已完成");
    el("reminderCount").textContent="还有 "+pending().length+" 项待办";
    el("reminderLater").disabled=!book.minutes;
    showLast(bubble);
    clearTimeout(timer);timer=setTimeout(dismiss,45000);
    if(m.preview) {
      el("todoPreview").disabled=false;
      feedback.textContent=m.generated?"这句提醒来自 DeepSeek。":"这句提醒使用本机文案。";
    }
  }
  document.addEventListener("pointerdown",e=>{
    if(!bubble.hidden && !bubble.contains(e.target)) refold=false;
  });
  document.addEventListener("keydown",e=>{
    if(e.isComposing) return;
    if(e.key!=="Escape") {refold=false;return;}
    if(!bubble.hidden) dismiss();
    else if(!panel.hidden) {
      if(editing) edit(null);else openPanel(false);
    } else return;
    e.stopImmediatePropagation();
  },true);
  el("reminderDone").onclick=()=>change("done",{id:reminder,done:true,occurrence});
  el("reminderLater").onclick=()=>change("snooze",{id:reminder,occurrence});
  el("reminderClose").onclick=dismiss;
  el("reminderList").onclick=()=>{refold=false;dismiss();openPanel(true);};

  window.chrome.webview.addEventListener("message",({data:m})=>{
    if(m.type==="todoState") {
      const before=pending().length;
      book=m.book;render();
      const after=pending().length;
      const label={add:"已记下待办",edit:"已更新待办",advanced:"本次已完成",
        done:after>before?"已恢复待办":after?"完成一项":"待办已清空"}[m.action];
      if(label) window.companion?.react("done",label,"task");
      if(m.action==="add" || m.action==="edit" || (editing && !book.items.some(t=>t.id===editing))) {
        save.disabled=false;edit(null);
      }
      if(reminder && (!pending().some(t=>t.id===reminder) || ["snooze","edit","advanced"].includes(m.action) || !book.minutes)) dismiss();
      if(m.action==="advanced") feedback.textContent="本次已完成，下次提醒已保留。";
    } else if(m.type==="todoReminder") showReminder(m);
    else if(m.type==="todoError") {
      render();save.disabled=false;feedback.textContent=m.message;
      if(panel.hidden) notice(m.message);
    } else if(m.type==="showFull") refold=false;
  });
  send({type:"todoInit"});
})();
