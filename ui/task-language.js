"use strict";
// All dates are local wall-clock dates. Only the reviewed result is persisted.
function parseTodo(source, now=new Date()) {
  const out={eventAt:0,place:"",repeat:"",days:0,lead:0,monthDay:0,error:"",subject:source.trim()};
  let s=source.normalize("NFKC").trim().replace(/星期|礼拜/g,"周").replace(/週/g,"周");
  const digits="零一二三四五六七八九", n="[0-9零〇一二两三四五六七八九十百]+";
  const num=v=>{
    if(!v) return 0;
    const x=v.replace(/[两〇]/g,c=>c==="两"?"二":"零").replace(/[零一二三四五六七八九]/g,c=>digits.indexOf(c));
    if(x.includes("百")) {const [l,r]=x.split("百");return 100*(+l||1)+num(r);}
    if(x.includes("十")) {const [l,r]=x.split("十");return 10*(+l||1)+(+r||0);}
    return Number(x);
  };
  const take=re=>{const m=s.match(re);if(m) s=s.replace(m[0]," ");return m;};
  const fail=msg=>({...out,error:msg});
  s=s.replace(new RegExp("("+n+")个半(小时|钟头)","g"),"$1$2半");
  const duration="(半|"+n+")(?:个)?(分钟|分|小时|钟头|天|刻钟)(半)?";
  const minutes=m=>(m[1]==="半"?.5:num(m[1]))*({天:1440,小时:60,钟头:60,刻钟:15}[m[2]]||1)+(m[3]?30:0);
  const exact=take(/(?:不要|不用|无需|不)提前(?:提醒)?|准时提醒|到点提醒/);
  const advance=take(new RegExp("提前\\s*"+duration+"(?:提醒我?)?"));
  const relative=take(new RegExp(duration+"(?:之|以)?后"));
  const weekdays="日一二三四五六";
  s=s.replace(/每个([周月])/g,"每$1").replace(/每周\s*周/g,"每周").replace(/每周([一二三四五六日天]{2,7})(?![点时分])/g,(_,ds)=>"每周"+[...ds].join("、"));
  s=s.replace(/(?<![每本下这隔])周一\s*(?:至|到|[-~])\s*周?五/g,"每周一至五");
  const span=new RegExp("("+n+"\\s*(?:点|时|:)(?:半|一刻|三刻|"+n+"分?)?)\\s*(?:到|至|[-~–—])\\s*(?:上午|下午|中午|晚上)?"+n+"\\s*(?:点|时|:)(?:半|一刻|三刻|"+n+"分?)?");
  s=s.replace(span,"$1");
  if(/每隔|每(?:两|[2-9])天|每(?:个)?小时|每周第/.test(s)) return fail("请点「定时」确认具体日期和重复方式。");
  const weekly=take(/(每两周|每2周|隔周|每周|下下周|下周|本周|这周|周(?=[一二三四五六日天1-7]))([一二三四五六日天1-7](?:\s*(?:、|,|和|及|至|到|[-~])\s*(?:每?周)?[一二三四五六日天1-7])*)?(?!末|年)/);
  const cycle=take(/每(?:个)?工作日|工作日|每(?:个)?周末|周末|每(?:一)?天|每日|每晚|每早|每月(?:底|末)?|每年/);
  if(cycle) {
    const word=cycle[0];
    out.repeat=word.includes("工作日")?"workdays":word.includes("周末")?(word==="周末"?"":"weekend"):
      word.includes("月")?"monthly":word==="每年"?"yearly":"daily";
    if(word==="每晚") s="晚上"+s;
    if(word==="每早") s="早上"+s;
  }
  const week=weekly?.[1]||"";
  if(week.startsWith("每")||week==="隔周") out.repeat=week==="每周"?"weekly":"biweekly";
  if(weekly?.[2]) {
    let prev=-1;
    for(const part of weekly[2].matchAll(/([^一二三四五六日天1-7]*)([一二三四五六日天1-7])/g)) {
      const day=weekdays.indexOf(part[2])>=0?weekdays.indexOf(part[2]):num(part[2].replace("天","7"))%7;
      if(prev>=0 && /[至到~-]/.test(part[1])) for(let i=(prev+1)%7;i!==day;i=(i+1)%7) out.days|=1<<i;
      out.days|=1<<day;prev=day;
    }
    if((out.days & (out.days-1)) && out.repeat!=="weekly") return fail("多个星期几请用「每周一、三、五」或分开添加。");
  }
  if(out.repeat==="workdays") out.days=62;
  if(out.repeat==="weekend" || cycle?.[0]==="周末") out.days=65;
  const date=take(new RegExp("(?:([0-9]{4})年)?("+n+")月("+n+")(?:号|日)?")) ||
    take(/(?<![\d./:-])(?:(\d{4})[-/.])?(\d{1,2})[-/](\d{1,2})(?![\d./:-])/);
  const dayOfMonth=!date && take(new RegExp("(下月|下个月|本月|这个月)?("+n+")(?:号|日)(?!楼|线|门|室|车)"));
  const dayWord=take(/(?:大后天|后天|明天|明日|明早|明晚|今天|今日|今晚|今早)(?!的)/);
  if(dayWord && /(?:大后天|后天|明天|明日|明早|明晚|今天|今日|今晚|今早)(?!的)/.test(s))
    return fail("识别到多个日期，请分别添加待办。");
  const period=take(/凌晨|清晨|早晨|早上|上午|中午|下午|傍晚|晚上|夜里/);
  const part=period?.[0] || (dayWord?.[0].endsWith("晚")?"晚上":dayWord?.[0].endsWith("早")?"早上":"");
  const clockRE=new RegExp("("+n+")\\s*(?:点|时(?!间|长|候)|:)(?:\\s*(半|一刻|三刻|"+n+")(?!\\d|会议室|教室|室|楼|栋)(?:分(?:钟)?)?)?\\s*(am|pm)?","i");
  const clock=take(clockRE);
  const hinted=!!(clock||date||dayOfMonth||dayWord||part||relative||week||cycle);
  if(clock && clockRE.test(s)) return fail("识别到多个时间，请在「定时」中确认一个开始时间。");
  if((relative && (clock||week||dayWord||date||out.repeat)) || (dayWord && date)) return fail("时间有冲突，请手动确认。");
  if(!hinted && advance) return fail("还需要填写事件时间，才能提前提醒。");
  if(!hinted && /每隔|每两天|每[个]?小时|下个月|下星期|下礼拜|月底|几天后/.test(s)) return fail("请点「定时」确认具体日期和重复方式。");
  s=s.replace(/([楼馆室])\s+([A-Z]?\d+)\s*(楼|室)?/g,"$1$2$3");
  const site=take(/(?:地点|位置|地址)\s*[:为]?\s*([^,。;!?\n]{1,60})/) ||
    take(/(?:^|[\s,，])@([^,。;!?\s]{1,48})/) ||
    take(/(?:(?<![现正])在|前往|去|到)\s*([^,。;!?\s]{1,40}?)(?=开组会|开会|上课|听课|见面|讨论|答辩|面试|参加|汇报|做实验|学习|看书|自习|吃饭|拿快递|集合|找人|找老师|提交|签到|跑步|打球|复诊|约会|见导师|买|锻炼|和|跟|与|[,\s。;!?]|$)/) ||
    take(/(?:^|[\s,])((?:[\w\u4e00-\u9fff]{0,12})?(?:会议室|教室|图书馆|实验室|教学楼|办公室|咖啡馆|体育馆|报告厅|研讨室|食堂|腾讯会议|Zoom)(?:[一二三四五六七八九十\d]+楼)?(?:\s*[A-Z]?\d{1,6}(?:室)?)?)/i);
  if(site) out.place=site[1].trim();
  const subject=s.replace(/^\s*(?:请|麻烦)?(?:提醒我|记得|帮我记一下|我要)/,"").replace(/^[\s,;。]+|[\s,;。]+$/g,"").replace(/\s+/g," ");
  out.subject=subject||source.trim();
  if(!hinted) return out;
  const value=new Date(now);
  if(relative) {
    const delay=minutes(relative);
    if(!Number.isFinite(delay)||delay<=0||delay>5256000) return fail("请核对倒计时长度。");
    value.setTime(now.getTime()+delay*60000);
  } else {
    const hours={凌晨:5,清晨:7,早晨:8,早上:8,上午:9,中午:12,下午:14,傍晚:18,晚上:19,夜里:21};
    let h=clock?num(clock[1]):(hours[part]??9);
    const min=clock?({半:30,一刻:15,三刻:45}[clock[2]]??num(clock[2])):0;
    if(h<12 && (/下午|傍晚|晚上|夜里/.test(part) || (part==="中午"&&h<6)||clock?.[3]?.toLowerCase()==="pm")) h+=12;
    if(h===12 && (/凌晨|上午|早上/.test(part)||clock?.[3]?.toLowerCase()==="am")) h=0;
    if(!Number.isInteger(h)||!Number.isInteger(min)||h>23||min>59||clock?.[0].trim().endsWith(":")) return fail("时间不正确，请核对小时和分钟。");
    value.setHours(h,min,0,0);
    const addDays=k=>value.setDate(value.getDate()+k);
    if(date || dayOfMonth || out.repeat==="monthly") {
      let year=date?.[1]?+date[1]:now.getFullYear();
      let month=date?num(date[2])-1:now.getMonth();
      if(dayOfMonth?.[1]?.startsWith("下") && ++month>11) {month=0;year++;}
      const day=date?num(date[3]):dayOfMonth?num(dayOfMonth[2]):/底|末/.test(cycle?.[0])?31:now.getDate();
      if(day<1 || day>31 || month<0 || month>11 || year<1970 || year>9998) return fail("请检查日期。");
      const assign=()=>{
        const limit=new Date(year,month+1,0).getDate();
        value.setFullYear(year,month,Math.min(day,limit));
        return day<=limit || out.repeat==="monthly";
      };
      if(!assign()) return fail("这个日期不存在，请重新选择。");
      if(out.repeat==="monthly") out.monthDay=day;
      if(value<=now && !date?.[1]) {
        if(date) year++;
        else if(!dayOfMonth?.[1]) {if(++month>11){month=0;year++;}}
        if(!assign()) return fail("这个日期不存在，请重新选择。");
      }
    } else if(dayWord) addDays(dayWord[0]==="大后天"?3:dayWord[0]==="后天"?2:dayWord[0].startsWith("明")?1:0);
    else if(/^下|本|这/.test(week)) {
      addDays((week==="下下周"?14:week==="下周"?7:0)-(now.getDay()+6)%7);
    } else if(value<=now) addDays(!out.days && out.repeat==="weekly"?7:!out.days && out.repeat==="biweekly"?14:1);
    if(out.days) {
      for(let i=0;i<7 && !(out.days & (1<<value.getDay()));i++) addDays(1);
    }
    if(value<=now) return fail("这个时间已经过去，请点「定时」调整。");
  }
  out.eventAt=Math.floor(value.getTime()/1000);
  out.lead=exact?0:advance?minutes(advance):relative?0:out.place?30:15;
  if(!Number.isInteger(out.lead)||out.lead<0||out.lead>10080) return fail("提前量请设为 0 至 10080 分钟。");
  return out;
}
