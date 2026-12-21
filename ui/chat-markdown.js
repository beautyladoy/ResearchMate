"use strict";
const chatMarkdown=(()=>{
  const md=markdownit({html:false,linkify:false,breaks:true});
  const escape=md.utils.escapeHtml;
  // Treat paired emphasis around Chinese punctuation as emphasis as well.
  md.inline.ruler.before("escape","chat_strong",(state,silent)=>{
    const start=state.pos,src=state.src;
    const mark=src.startsWith("\\*\\*",start)?"\\*\\*":"**";
    if(!src.startsWith(mark,start) || /\s/.test(src[start+mark.length]||" ")) return false;
    const end=src.indexOf(mark,start+mark.length);
    if(end<0 || end>=state.posMax || /\s/.test(src[end-1])) return false;
    const inside=src.slice(start+mark.length,end);
    if(inside.includes("\n\n") || /[*\u0060$\\[\]<>_]/.test(inside)) return false;
    if(!silent) {
      state.push("strong_open","strong",1);
      state.push("text","",0).content=inside;
      state.push("strong_close","strong",-1);
    }
    state.pos=end+mark.length;return true;
  });
  md.inline.ruler.before("escape","chat_math",(state,silent)=>{
    const s=state.src,start=state.pos;
    const open=["\\(","\\[","$$","$"].find(mark=>s.startsWith(mark,start));
    if(!open || (open==="$" && /\s/.test(s[start+1]||" "))) return false;
    const close=open==="\\("?"\\)":open==="\\["?"\\]":open;
    const end=s.indexOf(close,start+open.length);
    if(end<=start+open.length || end>=state.posMax) return false;
    const body=s.slice(start+open.length,end);
    if(open==="$" && (/\s$/.test(body)||body.includes("\n"))) return false;
    if(!silent) {
      const t=state.push("chat_math","",0);
      t.content=body;t.markup=open;
    }
    state.pos=end+close.length;return true;
  });
  md.renderer.rules.chat_math=(tokens,i)=>{
    const t=tokens[i];
    return katex.renderToString(t.content,{output:"mathml",displayMode:t.markup==="$$"||t.markup==="\\[",
      throwOnError:false,trust:false,strict:"ignore",maxExpand:500,maxSize:20});
  };
  // Render link labels and image descriptions locally, including in old chats.
  md.renderer.rules.link_open=()=>"<span class=\"chat-link\">";
  md.renderer.rules.link_close=()=>"</span>";
  md.renderer.rules.image=(tokens,i)=>escape(tokens[i].content);
  function plain(tokens) {
    let text="";
    for(const t of tokens) {
      if(t.children) text+=plain(t.children);
      else if(t.type==="chat_math") text+="\\("+t.content+"\\)";
      else if(["text","code_inline","code_block","fence","image"].includes(t.type)) text+=t.content;
      else if(t.type==="softbreak" || t.type==="hardbreak" || ["paragraph_close","heading_close","list_item_close","tr_close"].includes(t.type)) text+="\n";
      else if(t.type==="td_close" || t.type==="th_close") text+=" ";
    }
    return text;
  }
  return (source,streaming=false)=>{
    const tokens=md.parse(source,{});
    if(streaming) for(const t of tokens) for(const child of t.children||[]) {
      if(child.type==="text") child.content=child.content.replace(/(^|[\s，。！？：；（、\u3400-\u9fff])\*\*(?=\S|$)/g,"$1");
    }
    return {html:md.renderer.render(tokens,md.options,{}),text:plain(tokens).trimEnd()};
  };
})();
