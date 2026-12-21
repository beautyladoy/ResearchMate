"use strict";
const researchIdeas=(()=>{
  const panel=el("ideaPanel"), body=el("ideaBody"), review=el("ideaReview"), fields=el("ideaFields");
  const category=el("ideaCategory"), project=el("ideaProject"), stage=el("ideaStage");
  const feedback=el("ideaFeedback"), library=el("ideaLibrary"), rows=el("ideaRows");
  const scope=el("ideaScope"), kind=el("ideaKind"), search=el("ideaSearch");
  const photo=el("ideaPhoto"), preview=el("ideaPreview"), source=el("ideaSource");
  const related=el("ideaRelated"), connections=el("ideaConnections"), anchor=el("ideaAnchor");
  const study=el("ideaStudy"), reportPane=el("ideaReport"), form=el("ideaForm");
  const fusion=el("ideaFusion"), basis=el("ideaBasis");
  let refs=null,paperRef=null;
  let viewToken=0, badgeToken=0, weekOffset=0, ratingBusy=false, studyUrl="";
  let relationToken=0, supplement="", pairing=false;
  const rules=[
    ["失败教训",/失败|踩坑|出错|错误|教训|泄漏|泄露|偏误|无效|反例|误用/],
    ["效率提升",/效率|节省|省时|自动化|批量|快捷|加速|并行|脚本|工作流/],
    ["实验经验",/实验|参数|样本|随机种子|回测|基准|敏感性|对照组|消融/],
    ["科研方法",/证明|建模|推导|对偶|求解|算法|估计量|回归|优化方法/],
    ["知识积累",/文献|定义|定理|概念|论文|综述|笔记|结论/]
  ];
  const categories=["科研灵感",...rules.map(r=>r[0])];
  const pending=new Map();
  let serial=0, listing=0, reading=0, timer, current=null, latest=0, dirty=false;
  let image="", origin="", objectUrl="", shortcut=false, saving=false, processing=false;
  const hint=()=>shortcut?t("Ctrl + Enter 保存 · Ctrl + Alt + I 快速打开"):t("Ctrl + Enter 保存 · Enter 换行");
  const suggest=()=>rules.find(r=>r[1].test(body.value))?.[0]||categories[0];
  function command(action,data={}) {
    const request=++serial;
    return new Promise((resolve,reject)=>{
      pending.set(request,{resolve,reject});
      send({type:"idea",action,request,...data});
    });
  }
  function report(error) {feedback.textContent=error.message;}
  function options(target,all,values) {
    const selected=target.value;
    target.replaceChildren(new Option(t(all),""));
    for(const value of values) target.add(new Option(target===scope?value:t(value),value));
    if(values.includes(selected)) target.value=selected;
  }
  options(category,"自动分类",categories);
  options(kind,"全部分类",categories);
  options(scope,"全部项目",[]);
  document.addEventListener("languageChanged",()=>{
    options(category,"自动分类",categories);
    options(kind,"全部分类",categories);
    if(scope.options[0])scope.options[0].text=t("全部项目");
    if(!dirty && !current)feedback.textContent=hint();
  });
  function markDirty() {
    if(!dirty) clearRelations();
    if(!dirty) send({type:"ideaEditing",active:true});
    dirty=true;feedback.textContent=hint();
    el("ideaReset").textContent=current?t("取消编辑"):t("清空");
    el("ideaReset").hidden=false;
    category.options[0].textContent=body.value.trim()?bi("自动 · ","Auto · ")+t(suggest()):t("自动分类");
  }
  function render() {
    preview.innerHTML=chatMarkdown(body.value).html;
  }
  function displayPreview(on) {
    preview.hidden=!on;body.hidden=on;
    el("ideaRender").textContent=on?t("编辑原文"):t("预览");
    if(on) render();
  }
  function imageURL(value) {
    const [header,encoded]=value.split(",");
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes],{type:header.slice(5,-7)}));
  }
  function setPhoto(value) {
    image=value;
    if(objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl="";photo.hidden=!value;
    const img=photo.querySelector("img");img.removeAttribute("src");
    if(!value) return;
    objectUrl=imageURL(value);
    img.src=objectUrl;
  }
  function setSource(value) {
    origin=value;source.hidden=!value;
    source.querySelector("span").textContent=value;
  }
  function reset(note=null) {
    paperRef=note?.paperId?{paperId:note.paperId,paperPage:note.paperPage}:null;
    clearRelations();supplement="";refs=null;
    basis.replaceChildren();basis.hidden=!(note?.basis && note.origin);
    if(!basis.hidden) {
      for(const i of [0,2]) {
        const rev=Number(note.basis[i+1]);
        const b=make("button",basis,"查看来源 "+(i?"B":"A")+" · 第 "+rev+" 版");
        b.type="button";b.onclick=()=>load(note.basis[i],rev);
      }
    }
    current=note;dirty=false;
    send({type:"ideaEditing",active:false});
    body.value=note?.body||"";project.value=note?.project??scope.value;
    el("ideaWrite").textContent=note?t("查看记录"):t("随手记");
    category.value=note?.category||"";category.options[0].textContent=t("自动分类");
    stage.value=note?.stage||"初步想法";review.value=note?.reflection||"";
    review.hidden=!review.value;
    el("ideaReflect").textContent=review.hidden?t("＋ 复盘"):t("复盘");
    setSource(note?.origin||"");setPhoto(note?.image||"");
    displayPreview(!!note && !!note.body);
    el("ideaMeta").hidden=!note;el("ideaReset").hidden=!note;
    el("ideaReset").textContent=note?t("返回列表"):t("清空");
    el("ideaSave").textContent=note?t("保存修改"):t("保存");
    if(note) {
      const old=note.revision<latest;
      el("ideaDate").textContent=new Date(note.stamp).toLocaleString("zh-CN",{dateStyle:"short",timeStyle:"short"})+" · 版本 "+note.revision+"/"+latest;
      el("ideaPrev").disabled=note.revision<=1;
      el("ideaNext").disabled=!old;
      el("ideaArchive").textContent=note.archived?t("还原"):t("归档");
      el("ideaArchive").disabled=old;
      if(old) el("ideaSave").textContent=t("另存为最新版");
      if(!old && !note.archived) findRelated(note);
    }
  }
  function clearRelations() {
    relationToken++;related.hidden=true;connections.replaceChildren();
  }
  function expandRelations(on) {
    connections.hidden=!on;
    el("ideaCollapse").textContent=on?t("收起"):t("展开");
    el("ideaCollapse").setAttribute("aria-expanded",String(on));
  }
  el("ideaCollapse").onclick=()=>expandRelations(connections.hidden);
  async function findRelated(seed,afterSave=false) {
    const token=++relationToken;
    try {
      const result=await command("related",{id:seed.id});
      if(token!==relationToken || dirty) return;
      const {linked,matches,ignored}=result;
      connections.replaceChildren();
      related.hidden=!(linked.length || matches.length || ignored.length);
      if(related.hidden) return;
      expandRelations(true);
      el("ideaRelatedTitle").textContent=linked.length?"已关联 "+linked.length+" · 推荐 "+matches.length:"相关灵感 "+matches.length;
      anchor.hidden=!afterSave;
      anchor.textContent="刚保存 · "+(seed.body.trim().replace(/\s+/g," ")||"图片记录");
      anchor.title="打开刚保存的记录";
      anchor.onclick=()=>load(seed.id);
      function add(parent,item,state) {
        const row=document.createElement("div");
        row.className="idea-match "+state;
        function button(label,action,css) {
          const b=document.createElement("button");b.type="button";b.textContent=label;
          b.onclick=action;b.className=css;row.append(b);return b;
        }
        const title=button(item.body.replace(/\s+/g," ")||"图片记录",()=>load(item.id),"idea-match-text");
        title.title=item.body||"打开图片记录";
        const reason=document.createElement("small");
        reason.textContent=[state==="linked"?"已关联":item.why,item.project].filter(Boolean).join(" · ");
        title.append(reason);
        if(state==="suggested") {
          button("建立关联",()=>decide(item.id,"link"),"idea-link");
          if(seed.body.trim()) button("补充",()=>load(item.id,0,seed),"idea-append").title="将本条原文追加到这条记录，编辑后再保存";
          button("忽略",()=>decide(item.id,"ignore"),"idea-skip");
        } else button(state==="linked"?"解除关联":"恢复推荐",()=>decide(item.id,"clear"),"idea-clear");
        parent.append(row);
      }
      async function decide(other,kind) {
        if(pairing || token!==relationToken || dirty) return;
        pairing=true;
        try {
          await command("pair",{id:seed.id,other,kind});
          if(token!==relationToken) return;
          feedback.textContent=kind==="link"?"已双向关联，打开任一条都能找到另一条。":kind==="ignore"?"已忽略，可在下方恢复。":"已更新关联";
          findRelated(seed,afterSave);
        } catch(error) {if(token===relationToken) report(error);}
        finally {pairing=false;}
      }
      for(const item of linked) add(connections,item,"linked");
      for(const item of matches) add(connections,item,"suggested");
      if(ignored.length) {
        const details=document.createElement("details"), label=document.createElement("summary");
        label.textContent="已忽略 "+ignored.length+" 条";details.append(label);
        for(const item of ignored) add(details,item,"ignored");
        connections.append(details);
      }
      connections.scrollTop=0;
    } catch(error) {
      if(token===relationToken) feedback.textContent+=" · 关联查询失败，可重开记录再试。";
    }
  }
  function selectView(view) {
    ++viewToken;++reading;
    if(studyUrl) {URL.revokeObjectURL(studyUrl);studyUrl="";}
    for(const [id,pane] of [["ideaWrite",form],["ideaBrowse",library],["ideaDaily",study],["ideaWeekly",reportPane],["ideaExplore",fusion]]) {
      pane.hidden=pane!==view;
      el(id).setAttribute("aria-pressed",String(pane===view));
    }
    el("ideaWrite").textContent=form.hidden?(dirty?t("返回草稿"):t("随手记")):(current?t("查看记录"):t("随手记"));
    feedback.textContent="";showLast(panel);
    return viewToken;
  }
  function tab(browse,notice="") {
    selectView(browse?library:form);
    feedback.textContent=browse?notice:hint();
    if(browse) {list(false,notice);search.focus({preventScroll:true});}
    else if(!body.hidden) body.focus({preventScroll:true});
  }
  function badge(left) {
    const node=el("ideaBadge");node.hidden=!left;node.textContent=left||"";
    el("ideaDaily").title=left?"今天还有 "+left+" 条可回顾":"查看今日回顾";
  }
  async function refreshBadge() {
    const token=++badgeToken;
    try {
      const result=await command("reviewCount");
      if(token===badgeToken) badge(result.left);
    } catch {if(token===badgeToken) badge(0);}
  }
  function make(tag,parent,text) {
    const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
  }
  function shortDate(day) {return day.slice(5).replace("-","/");}
  function excerpt(tag,parent,text) {
    const node=make(tag,parent,"");
    node.innerHTML=chatMarkdown(text.replace(/\s+/g," ")).html;
    return node;
  }
  async function daily(message="") {
    const refresh=!study.hidden;
    const token=selectView(study);
    study.hidden=!refresh;feedback.textContent="正在整理今日回顾…";
    try {
      const data=await command("daily");
      if(token!==viewToken) return;
      const {card,done,left,intervals,next}=data;
      ++badgeToken;badge(left);
      study.hidden=false;
      const dots=el("ideaDots"), ratings=el("ideaRatings"), completed=el("ideaCompleted"), undo=el("ideaUndo");
      dots.replaceChildren();ratings.replaceChildren();completed.replaceChildren();
      const total=done.length+left;
      el("ideaProgress").textContent=shortDate(data.day)+" · "+(total?bi("已回顾 ","Reviewed ")+done.length+" / "+total:t("今日回顾"));
      for(let i=0;i<total;i++) make("i",dots,"").className=i<done.length?"done":i===done.length?"active":"";
      undo.hidden=!done.length;
      async function respond(action,args) {
        if(ratingBusy || token!==viewToken) return;
        ratingBusy=true;
        for(const b of study.querySelectorAll("button")) b.disabled=true;
        try {
          const res=await command(action,{day:data.day,...args});
          if(action==="rate") window.companion?.react("done",left===1?t("今日回顾完成"):args.rating==="已掌握"?"已掌握一条":"回顾已记录","review");
          if(token===viewToken) await daily(res.message);
          else refreshBadge();
        } catch(error) {
          if(token===viewToken) await daily(error.message);
        } finally {
          ratingBusy=false;
          for(const b of study.querySelectorAll("button")) b.disabled=false;
        }
      }
      undo.onclick=()=>respond("undoReview",{id:done.at(-1).id,key:done.at(-1).key});
      const img=el("ideaStudyImage"), text=el("ideaStudyText"), note=el("ideaStudyReflection");
      img.hidden=!card?.image;img.removeAttribute("src");note.hidden=!card?.reflection;
      el("ideaStudyPrompt").hidden=!card;
      el("ideaStudyCard").scrollTop=0;
      if(card) {
        el("ideaStudyMeta").textContent=[card.project,t(card.category),t(card.stage),data.previous?bi("上次 · ","Last · ")+t(data.previous):bi("首次回顾","First review")].filter(Boolean).join(" ／ ");
        text.innerHTML=chatMarkdown(card.body).html;
        if(card.image) img.src=studyUrl=imageURL(card.image);
        if(card.reflection) note.innerHTML=chatMarkdown("**"+t("复盘")+"**\n\n"+card.reflection).html;
        el("ideaStudyOpen").onclick=()=>load(card.id);
        for(const rating of ["已掌握","有启发","需要验证","暂时搁置"]) {
          const days=intervals[rating];
          const b=make("button",ratings,t(rating));b.type="button";b.dataset.rating=rating;
          make("small",b,days===1?bi("明天","Tomorrow"):days+bi(" 天后"," days"));
          b.onclick=()=>respond("rate",{id:card.id,revision:card.revision,rating});
        }
      } else {
        el("ideaStudyMeta").textContent=done.length?t("今天的回顾已完成"):t("暂无到期灵感");
        text.textContent=next?bi("下一次回顾安排在 ","Next review on ")+next+bi("。","."):t("在「随手记」保存想法后，就能在这里回顾。");
      }
      for(const r of done) {
        const b=make("button",completed,"");b.type="button";
        excerpt("span",b,r.body||"图片记录");make("small",b,r.rating+" · "+shortDate(r.due)+" 再看");
        b.onclick=()=>load(r.id);
      }
      feedback.textContent=message || (card?t("选择反馈只安排复习，不改变验证状态。"):"");
      showLast(panel);
    } catch(error) {if(token===viewToken) report(error);}
  }
  async function weekly(offset) {
    const token=selectView(reportPane);
    reportPane.hidden=true;feedback.textContent="正在汇总…";
    try {
      const data=await command("week",{offset});
      if(token!==viewToken) return;
      weekOffset=data.offset;reportPane.hidden=false;
      el("ideaRange").textContent=data.start.replaceAll("-","/")+" – "+shortDate(data.end);
      el("ideaBackWeek").disabled=weekOffset<=-520;
      el("ideaThisWeek").disabled=el("ideaNextWeek").disabled=!weekOffset;
      const groups=el("ideaGroups");groups.replaceChildren();groups.scrollTop=0;
      const count={};
      for(const [key,label] of [["added","新增想法"],["verified","已验证与个人规则"],["failed","失败与教训"],["pending","待验证"],["rating","回顾过的灵感"]]) {
        const rows=data.items.filter(item=>item[key]);
        count[key]=rows.length;
        if(!rows.length) continue;
        const group=make("details",groups,"");group.dataset.key=key;
        group.open=key!=="rating" || groups.childElementCount===1;
        const summary=make("summary",group,t(label));
        make("small",summary,String(rows.length));
        for(const item of rows) {
          const b=make("button",group,"");b.type="button";b.title="打开这条灵感的最新版本";
          excerpt("span",b,item.body||"图片记录");
          if(item.reflection) excerpt("div",b,"复盘 · "+item.reflection);
          make("small",b,[item.project,t(item.stage),item.rating?bi("反馈 · ","Rating · ")+t(item.rating):"",key==="pending" && item.carried?bi("此前记录","Earlier"):""].filter(Boolean).join(" · "));
          b.onclick=()=>load(item.id);
        }
      }
      const brief=el("ideaBrief");
      brief.textContent=bi("新增 "+count.added+" 条  ·  验证与规则 "+count.verified+" 条  ·  教训 "+count.failed+" 条  ·  回顾 "+data.reviews+" 次",`${count.added} new · ${count.verified} verified · ${count.failed} lessons · ${data.reviews} reviews`);
      const focus=data.items.find(i=>i.pending && i.rating==="需要验证") || data.items.find(i=>i.pending);
      if(focus) {
        const b=make("button",brief,"");b.type="button";
        excerpt("span",b,"下一步核对 · "+(focus.body||"图片记录"));
        b.onclick=()=>load(focus.id);
      }
      if(!groups.childElementCount) make("p",groups,bi("这周还没有可汇总的灵感。","No ideas this week."));
      feedback.textContent=count.pending?"还有 "+count.pending+" 条待验证。点开一条，写下最小可行的验证步骤。":bi("按周一至周日汇总，点击记录打开最新版。","Monday to Sunday. Click a note to open its latest version.");
      showLast(panel);
    } catch(error) {if(token===viewToken) report(error);}
  }
  const left=el("fusionLeft"),right=el("fusionRight"),pickA=el("fusionPickA"),pickB=el("fusionPickB");
  let pool=[],states,combos=[],pos=0,manual=null,limited=false,ungrouped=false;
  const subset=select=>pool.filter(n=>!select.value || n.project===select.value.slice(1));
  function setChoices(select,items,selected) {
    select.replaceChildren(...items.map(n=>new Option(ideaFusion.title(n)+" · "+(n.project||"未分组"),n.id)));
    if(items.some(n=>n.id===selected)) select.value=selected;
    select.disabled=!items.length;
  }
  function renderFusion() {
    const pair=combos[pos], result=el("fusionResult"),hint=el("fusionHint");
    result.hidden=!pair;el("fusionNew").hidden=!!pair;
    hint.textContent=manual?"自由配对 · A 提供经验，B 提供待解问题。":
      ungrouped?"项目不足两个，当前按内容推荐，不区分项目。":"跨项目推荐 · A 提供经验，B 提供待解问题。";
    if(limited) hint.textContent+=" 仅列出最近 3000 条。";
    feedback.textContent="";
    if(!pair) {
      hint.textContent=pool.length<2?bi("至少需要两条有文字的灵感。可先写下一个方法和一个想研究的问题。","Add two ideas with text, such as a method and an open question."):
        manual?"请选择两条不同的记录，或更换项目范围。":"没有匹配的组合。可切换到自由配对，手选两条灵感。";
      return;
    }
    const {a,b}=pair,plan=ideaFusion.plan(pair);
    const sources=el("fusionSources");sources.replaceChildren();
    for(const [n,k] of [[a,"A"],[b,"B"]]) {
      const details=make("details",sources,""),summary=make("summary",details,"");
      make("small",summary,k+" · "+(n.project||"未分组")+" · "+n.stage);
      excerpt("div",summary,ideaFusion.title(n));
      if(n.body) excerpt("div",details,n.body);
      if(n.reflection) excerpt("div",details,"复盘 · "+n.reflection);
      if(n.origin) make("small",details,n.origin);
      const openNote=make("button",details,(n.shortened?"节选 · ":"")+"查看原记录 ↗");
      openNote.type="button";openNote.onclick=()=>load(n.id);
    }
    el("fusionReason").textContent=plan.type+" · "+plan.reason;
    el("fusionQuestion").innerHTML=chatMarkdown(plan.question).html;
    el("fusionExperiment").textContent="怎么验证　"+plan.test;
    el("fusionReject").textContent="何时停止　"+plan.reject;
    el("fusionScroll").scrollTop=0;
    el("fusionCount").textContent=(pos+1)+" / "+combos.length;
    for(const id of ["fusionCount","fusionPrev","fusionNext"]) el(id).hidden=manual;
    el("fusionPrev").disabled=!pos;el("fusionNext").disabled=pos>=combos.length-1;
    el("fusionDraft").onclick=()=>{
      if(dirty || saving || processing) {feedback.textContent="先保存或清空随手记中的草稿。";return;}
      reset();tab(false);
      refs={fusionA:a.id,revA:a.revision,fusionB:b.id,revB:b.revision};
      body.value=plan.draft;project.value=b.project;category.value="科研灵感";stage.value="待验证";
      setSource("跨项目探索 · A "+(a.project||"未分组")+" v"+a.revision+" → B "+(b.project||"未分组")+" v"+b.revision);
      markDirty();body.focus();body.setSelectionRange(0,0);body.scrollTop=0;
      feedback.textContent="可修改假设与验证方案。保存后会关联两条来源，原记录保持不变。";
    };
    el("fusionAsk").onclick=()=>{
      const error=window.prepareFusionQuestion(plan.prompt);
      if(error) {feedback.textContent=error;return;}
      panel.hidden=true;el("ideaButton").setAttribute("aria-expanded","false");
    };
    feedback.textContent=manual && ungrouped?"还没分好项目也可以配对。点「自动推荐」可按内容寻找组合。":manual?"本地草案，尚未验证。点 A 或 B 看摘录，Codex 推演只填入问题。":
      "按两侧各最近 80 条原始记录推荐。点 A 或 B 查看摘录。";
  }
  function matchFusion(idA=pickA.value,idB=pickB.value) {
    ++reading;
    const l=subset(left),r=subset(right);
    pos=0;
    el("fusionManual").hidden=!manual;
    el("fusionMode").textContent=manual?t("自动推荐"):t("自由配对");
    if(manual) {
      setChoices(pickA,l,idA);
      setChoices(pickB,r.filter(n=>n.id!==pickA.value),idB);
      const a=l.find(n=>n.id===pickA.value),b=r.find(n=>n.id===pickB.value);
      combos=a && b?[ideaFusion.compare(a,b,states,true)]:[];
    } else combos=ideaFusion.rank(l,r,states,ungrouped);
    renderFusion();
  }
  async function explore() {
    const token=selectView(fusion);
    fusion.hidden=true;feedback.textContent="正在本机查找项目交集…";
    try {
      const data=await command("fusion");
      if(token!==viewToken) return;
      pool=data.items;limited=data.truncated;states=ideaFusion.prepare(data);
      const projects=[...new Set(pool.map(n=>n.project).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"zh"));
      for(const select of [left,right]) {
        const before=select.value;
        select.replaceChildren(new Option((select===left?"A · ":"B · ")+t("全部项目"),""));
        for(const name of projects) select.add(new Option(name,"#"+name));
        if(pool.some(n=>!n.project)) select.add(new Option(bi("未分组","No project"),"#"));
        if([...select.options].some(o=>o.value===before)) select.value=before;
      }
      const wasUngrouped=ungrouped;
      ungrouped=projects.length<2;
      if(manual===null || wasUngrouped!==ungrouped) {
        manual=ungrouped;
        if(manual) {
          const first=ideaFusion.rank(subset(left),subset(right),states,true)[0];
          if(first) {fusion.hidden=false;matchFusion(first.a.id,first.b.id);showLast(panel);return;}
        }
      }
      fusion.hidden=false;matchFusion();showLast(panel);
    } catch(error) {if(token===viewToken) report(error);}
  }
  el("ideaExplore").onclick=explore;
  for(const select of [left,right,pickA,pickB]) select.onchange=()=>matchFusion();
  el("fusionMode").onclick=()=>{
    const pair=combos[pos];manual=!manual;
    matchFusion(pair?.a.id,pair?.b.id);
  };
  el("fusionPrev").onclick=()=>{if(pos>0) {pos--;renderFusion();}};
  el("fusionNext").onclick=()=>{if(pos+1<combos.length) {pos++;renderFusion();}};
  el("fusionNew").onclick=()=>el("ideaWrite").click();
  el("fusionSwap").onclick=()=>{
    const pair=combos[pos];
    [left.value,right.value]=[right.value,left.value];
    if(pair) manual=true;
    matchFusion(pair?.b.id,pair?.a.id);
  };
  function open() {
    if(wantBall) {orbAction="ideaButton";setFold(false);return;}
    focusWorkspace("idea");
    if(current && !dirty && !saving && !processing) reset();
    panel.hidden=false;el("ideaButton").setAttribute("aria-expanded","true");
    tab(false);refreshBadge();
    if(!el("ideaProjects").children.length) list();
  }
  function close() {
    panel.hidden=true;el("ideaButton").setAttribute("aria-expanded","false");
    el("ideaButton").focus({preventScroll:true});
  }
  function capture(text,label) {
    open();
    if(saving || processing || dirty) {
      feedback.textContent="先保存或清空当前草稿，再点一次摘录。";return;
    }
    reset();setSource(label.slice(0,1024));
    body.value=text.slice(0,60000);markDirty();
    if(text.length>60000) feedback.textContent="已摘录前 60000 个字符，请核对后保存。";
    body.focus({preventScroll:true});body.setSelectionRange(body.value.length,body.value.length);
  }
  async function list(more=false,notice="") {
    const token=++listing;
    const offset=more?rows.childElementCount:0;
    el("ideaMore").hidden=true;
    try {
      const result=await command("list",{offset,project:scope.value,category:kind.value,search:search.value,archived:el("ideaArchived").checked});
      if(token!==listing) return;
      options(scope,"全部项目",result.projects);
      el("ideaProjects").replaceChildren(...result.projects.map(s=>new Option(s,s)));
      if(!offset) rows.replaceChildren();
      for(const item of result.items) {
        const row=document.createElement("button");row.type="button";
        const text=document.createElement("span"), meta=document.createElement("small");
        if(item.body) text.innerHTML=chatMarkdown(item.body.replace(/\s+/g," ")).html;
        else text.textContent="图片记录";
        meta.textContent=[t(item.category),item.project,t(item.stage),item.image?bi("附图","Image"):"",item.links && !item.archived?"关联 "+item.links+" 条":"",new Date(item.stamp).toLocaleDateString(document.documentElement.lang)].filter(Boolean).join(" · ");
        row.append(text,meta);row.onclick=()=>load(item.id);
        rows.append(row);
      }
      el("ideaMore").hidden=!result.more;
      if(!library.hidden) feedback.textContent=notice || (rows.childElementCount?"":(search.value||scope.value||kind.value?bi("没有匹配的记录。","No matching ideas."):bi("这里还没有记录。","No ideas yet.")));
    } catch(error) {if(token===listing) report(error);}
  }
  async function load(id,revision=0,appendFrom=null) {
    if(saving || processing) return;
    if(dirty) {feedback.textContent="还有未保存的修改，请先保存或取消编辑。";return;}
    const token=++reading;
    try {
      const note=await command("get",{id,revision});
      if(token!==reading || dirty || panel.hidden || saving || processing) return;
      if(appendFrom && (note.archived || note.body.length+appendFrom.body.length+7>body.maxLength)) {
        feedback.textContent=note.archived?"记录已经归档。":"合并后超过字数上限，请改用建立关联。";return;
      }
      latest=note.last || note.revision;
      reset(note);tab(false);
      if(appendFrom) {
        supplement=appendFrom.id;
        body.value=(note.body?note.body+"\n\n":"")+"补充记录\n"+appendFrom.body.trim();
        displayPreview(false);markDirty();body.focus();
        body.setSelectionRange(body.value.length,body.value.length);body.scrollTop=body.scrollHeight;
        el("ideaSave").textContent="保存并关联";
        el("ideaArchive").disabled=true;
        feedback.textContent="已在末尾追加原文，保存后生成新版并关联两条记录。";
      }
    } catch(error) {report(error);}
  }
  async function save(archive=false) {
    if(saving || processing) return;
    if(!image && !body.value.trim()) {feedback.textContent="请先写下想法或添加图片。";return;}
    const value={id:current?.id||crypto.randomUUID(),revision:current?latest:0,body:body.value,
      project:project.value.trim(),category:category.value||suggest(),stage:stage.value,
      reflection:review.value,origin,image,supplement,...refs,...paperRef,archived:archive?!current.archived:!!current?.archived};
    saving=true;fields.disabled=true;feedback.textContent="正在保存…";
    send({type:"ideaEditing",active:true});
    try {
      const saved=await command("save",value);
      window.companion?.react("done",archive?"灵感已更新":value.fusionA || value.supplement?"已关联灵感":value.reflection?"已保存复盘":t("已存灵感"),"idea");
      refreshBadge();
      const editing=!!current;
      reset();
      const notice=value.fusionA?"已保存并关联 A、B 两条来源。":value.supplement?"已保存新版并关联两条记录。":
        archive?(value.archived?"已归档":"已还原"):"已保存 · "+value.category;
      if(editing) tab(true,notice);
      else {
        project.value=value.project;list();
        findRelated({id:saved.id,body:value.body},true);
        feedback.textContent=notice;
      }
    } catch(error) {markDirty();report(error);}
    finally {
      saving=false;fields.disabled=processing;
      if(!panel.hidden && !form.hidden && !body.hidden) body.focus({preventScroll:true});
    }
  }
  async function attach(file) {
    if(!file || processing || saving) return;
    if(image) {feedback.textContent="每条可附一张图，请先移除已有图片。";return;}
    processing=true;fields.disabled=true;
    send({type:"ideaEditing",active:true});
    feedback.textContent="正在处理图片…";
    try {
      if(!/^image\/(png|jpeg|webp|bmp)$/.test(file.type)) throw Error("请选择 PNG、JPEG、WebP 或 BMP 图片。");
      const bitmap=await createImageBitmap(file);
      const canvas=document.createElement("canvas");
      const scale=Math.min(1,2560/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext("2d");
      try {ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);}
      finally {bitmap.close();}
      let value=canvas.toDataURL();
      if(value.length>6000000) value=canvas.toDataURL("image/jpeg",.9);
      if(value.length>6000000) throw Error("图片过大，请裁剪后重试。");
      setPhoto(value);markDirty();
    } catch(error) {report(error);}
    finally {
      processing=false;fields.disabled=saving;
      send({type:"ideaEditing",active:dirty});
      if(!form.hidden && !panel.hidden && !body.hidden) body.focus({preventScroll:true});
    }
  }
  el("ideaButton").onclick=()=>panel.hidden?open():close();
  el("ideaClose").onclick=close;
  el("ideaWrite").onclick=()=>{
    if(form.hidden && current && !dirty && !processing && !saving) reset();
    tab(false);
  };
  el("ideaBrowse").onclick=()=>tab(true);
  el("ideaDaily").onclick=()=>daily();
  el("ideaWeekly").onclick=()=>weekly(weekOffset);
  el("ideaBackWeek").onclick=()=>weekly(weekOffset-1);
  el("ideaNextWeek").onclick=()=>weekly(weekOffset+1);
  el("ideaThisWeek").onclick=()=>weekly(0);
  let calendarDay=new Date().toDateString();
  setInterval(()=>{
    const now=new Date().toDateString();
    if(now===calendarDay) return;
    calendarDay=now;
    if(panel.hidden) return;
    if(!study.hidden) daily();
    else {refreshBadge();if(!reportPane.hidden && !weekOffset) weekly(0);}
  },30000);
  el("ideaForm").onsubmit=e=>{e.preventDefault();save();};
  el("ideaForm").oninput=e=>{if(e.target!==el("ideaFile")) markDirty();};
  el("ideaReflect").onclick=()=>{review.hidden=!review.hidden;if(!review.hidden) review.focus();};
  el("ideaRender").onclick=()=>{displayPreview(preview.hidden);if(!body.hidden) body.focus();};
  el("ideaReset").onclick=()=>{
    if(dirty && el("ideaReset").textContent!=="确认放弃") {
      el("ideaReset").textContent="确认放弃";feedback.textContent="再次点击将放弃未保存的内容。";return;
    }
    const browse=!!current;reset();tab(browse);
  };
  el("ideaPrev").onclick=()=>load(current.id,current.revision-1);
  el("ideaNext").onclick=()=>load(current.id,current.revision+1);
  el("ideaArchive").onclick=()=>save(true);
  el("ideaDetach").onclick=()=>{refs=paperRef=null;basis.hidden=true;setSource("");markDirty();};
  el("ideaAttach").onclick=()=>el("ideaFile").click();
  el("ideaFile").onchange=e=>{attach(e.target.files[0]);e.target.value="";};
  el("ideaRemove").onclick=()=>{setPhoto("");markDirty();};
  el("ideaMore").onclick=()=>list(true);
  search.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>list(),160);};
  scope.onchange=kind.onchange=el("ideaArchived").onchange=()=>list();
  window.addEventListener("keydown",e=>{
    if(e.isComposing || panel.hidden || !panel.contains(e.target)) return;
    if(e.key==="Escape") close();
    else if(e.ctrlKey && e.key==="Enter" && !form.hidden) save();
    else return;
    e.preventDefault();e.stopImmediatePropagation();
  },true);
  for(const event of ["paste","dragenter","dragover","drop"]) {
    window.addEventListener(event,e=>{
      if(!panel.contains(e.target)) return;
      const transfer=e.clipboardData||e.dataTransfer;
      e.stopImmediatePropagation();
      if(!transfer?.files?.length && !Array.from(transfer?.types||[]).includes("Files")) return;
      e.preventDefault();
      if(event!=="paste" && event!=="drop") return;
      if(form.hidden || transfer.files.length!==1) {feedback.textContent="在随手记中一次添加一张图片。";return;}
      attach(transfer.files[0]);
    },true);
  }
  chrome.webview.addEventListener("message",({data:m})=>{
    if(m.type==="ideaResult") {
      const request=pending.get(m.request);
      if(!request) return;
      pending.delete(m.request);
      if(m.error) request.reject(new Error(m.error));else request.resolve(m.result);
    } else if(m.type==="ideaOpen") open();
    else if(m.type==="ideaShortcut") {
      shortcut=m.available;
      el("ideaButton").title=el("orbIdea").title=shortcut?"科研灵感 · Ctrl + Alt + I":t("科研灵感");
    }
  });
  send({type:"ideaInit"});
  return {open,capture,
    occupied:()=>dirty || processing || saving,
    activeProject:()=>scope.value || (!current?project.value.trim():""),
    paperProject:doc=>command("paperProject",{doc}),
    paperSearch:(paper,search,project)=>command("paperIdeas",{doc:paper.id,page:paper.page||0,rev:paper.rev||"",
      title:paper.title.slice(0,900),selection:(paper.selection||"").slice(0,2500),project,search}),
    quickSave(text,paper,group) {
      open();
      if(dirty || processing || saving) return;
      if(group!==undefined) project.value=group;
      if(paper) {
        paperRef={paperId:paper.id,paperPage:paper.page||0};
        setSource(paper.title.slice(0,900)+(paper.page?" · 第 "+paper.page+" 页":""));
      }
      if(!text && !paper && !group) return;
      body.value=text || paper?.selection || "";markDirty();
      if(text) save();else body.focus();
    },
    search:query=>command("list",{offset:0,project:"",category:"",search:query,archived:false}),
    browse(query,id) {
      open();
      if(id) {load(id);return;}
      search.value=query;scope.value=kind.value="";el("ideaArchived").checked=false;
      tab(true);
    }
  };
})();
