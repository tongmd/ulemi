const readingSample = t(
  '回家的路上，我常路过一间修钟表的小铺。柜台边的钟有快有慢，整点时总有一只孤零零地响。\n\n一个雨天，我进去换表带，随口问师傅为什么不把时间都对齐。他扶正眼镜说，客人来取时，他想让每个客人都能听见自己的那只钟。\n\n后来走过那扇窗，我总要站一会儿，等下一声钟响。',
  'On my walk home I passed a tiny clock shop. Each clock on the counter kept its own time. Their bells rang one by one.\n\nOne wet evening I went in for a new watch strap. I asked the owner why the clocks disagreed. He set his glasses straight. “When people come to collect a clock,” he said, “I want them to hear their own.”\n\nAfter that, I would pause at his window and wait for the next bell.');
function paginate(text) {
  const pages=[];
  let from=0;
  while(from<text.length){
    let to=from+850;
    if(to>=text.length)to=text.length;
    else {
      const tail=text.slice(to-240,to);
      const cut=Math.max(...['\n','。','！','？',' '].map(c=>tail.lastIndexOf(c)));
      if(cut>=0)to+=cut+1-240;
      if(/[\uD800-\uDBFF]/.test(text[to-1]))to--;
    }
    pages.push(text.slice(from,to));from=to;
  }
  return pages.length?pages:[''];
}
documents([[t('等下一声钟响','Waiting for the next bell'),readingSample]],({doc,text,state,save,draw})=>{
  const pages=paginate(text);
  const index=Math.min(state.page||0,pages.length-1);
  const go=i=>{state.page=i;save();draw();};
  const bar=h('div',{className:'row'});
  const prev=btn(t('上一页','Previous'),()=>go(index-1)),next=btn(t('下一页','Next'),()=>go(index+1));
  prev.disabled=index===0;
  next.disabled=index===pages.length-1;
  bar.append(prev,h('small',null,(index+1)+' / '+pages.length),next);
  const jump=h('input',{type:'range',min:1,max:pages.length,value:index+1,'aria-label':t('跳转页码','Jump to page')});
  jump.onchange=()=>go(Number(jump.value)-1);
  const offset=pages.slice(0,index).reduce((n,s)=>n+s.length,0);
  const search=h('input',{type:'search',maxLength:180,value:state.query||'',placeholder:t('搜索全文','Search book'),'aria-label':t('搜索全文','Search book')});
  function find(){
    const term=search.value.trim();
    if(!term)return;
    const from=state.query===term && state.hit>=offset && state.hit<offset+pages[index].length?state.hit+term.length:offset;
    const source=text.toLowerCase(), needle=term.toLowerCase();
    let pos=source.indexOf(needle,from);
    if(pos<0)pos=source.indexOf(needle);
    if(pos<0)return notify(t('没有匹配内容。','No matches.'));
    state.query=term;state.hit=pos;
    let page=0;
    while(page<pages.length-1 && pos>=pages[page].length)pos-=pages[page++].length;
    go(page);
  }
  search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)find();};
  search.onsearch=()=>{if(!search.value){state.query='';go(index)}};
  const article=h('article',{className:'passage'});
  const value=pages[index], needle=state.query;
  const hit=needle?state.hit-offset:-1;
  if(!(hit>=0 && hit<value.length)) article.textContent=value;
  else article.append(value.slice(0,hit),h('mark',null,text.slice(state.hit,state.hit+needle.length)),value.slice(hit+needle.length));
  const notes=state.notes||=[];
  const note=h('textarea',{rows:3,maxLength:1200,placeholder:t('选中原文后摘录，或直接记下想法','Select text above or add a thought')});
  const quote=h('blockquote',{hidden:true});
  document.onselectionchange=()=>{
    const sel=getSelection();
    if(sel?.rangeCount && !sel.isCollapsed && article.contains(sel.anchorNode) && article.contains(sel.focusNode)){
      quote.textContent=sel.toString().trim().slice(0,850);quote.hidden=!quote.textContent;
    }
  };
  const saveNote=btn(t('保存笔记','Save note'),()=>{
    const thought=note.value.trim();
    if(!thought && !quote.textContent)return notify(t('请先选中原文或写下想法。','Select a passage or write a note.'));
    notes.unshift({page:index,thought,quote:quote.textContent});
    save();draw();notify(t('笔记已保存。','Note saved.'));
  },'primary');
  const list=h('details',null,h('summary',null,t('我的笔记 ','My notes ')+notes.length));
  if(notes.length)list.append(btn(t('导出笔记','Export notes'),()=>showText(doc.title,notes.map(n=>[n.page+1,n.quote,n.thought].join('\n')).join('\n\n'))));
  for(const n of notes)list.append(h('section',null,btn(t('返回第 ','Page ')+(n.page+1)+t(' 页',''),()=>go(n.page)),
    n.quote?h('blockquote',null,n.quote):null,h('p',null,n.thought)));
  window.ulemi?.setContext({title:doc.title,page:index+1,selected:[value]});
  return [h('div',{className:'row'},search,btn(t('查找下一处','Find next'),find)),article,bar,jump,
    quote,field(t('摘录与想法','Reading note'),note),saveNote,list];
});
