const deck=read('deck',{page:0,slides:[{title:t('新演示文稿','New presentation'),body:'',notes:''}]});
const save=()=>write('deck',deck);
function slideAt(i) {
  const {title,body}=deck.slides[i];
  const lines=body.split('\n').filter(s=>s.trim());
  return h('section',{className:'slide'},
    h('small',null,(i+1)+' / '+deck.slides.length),
    h('h2',null,title||t('无标题','Untitled')),
    lines.length && lines.every(s=>/^[-*] /.test(s))
      ? h('ul',null,lines.map(s=>h('li',null,s.slice(2)))) : h('p',null,body));
}
function present() {
  const dialog=h('dialog',{className:'present'});
  let i=deck.page;
  const change=delta=>{
    i=Math.min(deck.slides.length-1,Math.max(0,i+delta));
    const prev=btn(t('上一页','Back'),()=>change(-1));
    const next=btn(t('下一页','Next'),()=>change(1),'primary');
    prev.disabled=!i;
    next.disabled=i===deck.slides.length-1;
    dialog.replaceChildren(slideAt(i),h('div',{className:'actions'},prev,next,btn(t('结束','Exit'),()=>dialog.close())));
  };
  dialog.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)) change(e.key==='ArrowLeft'?-1:1);
  };
  dialog.onclose=()=>{dialog.remove();deck.page=i;save();render();};
  document.body.append(dialog);change(0);dialog.showModal();
}
function render() {
  const i=deck.page, slides=deck.slides, page=slides[i];
  const preview=h('div');
  const jump=j=>{deck.page=j;save();render();};
  const picker=h('select',{'aria-label':t('当前页','Current slide'),onchange:e=>jump(+e.target.value)},
    slides.map((s,n)=>h('option',{value:n,selected:i===n},(n+1)+'  '+s.title)));
  const insert=obj=>{
    if(slides.length===40) return notify(t('最多 40 页','Up to 40 slides'));
    slides.splice(i+1,0,obj);jump(i+1);
  };
  const move=delta=>{
    slides.splice(i,1);slides.splice(i+delta,0,page);jump(i+delta);
  };
  function input(key,label,maxLength,rows) {
    const node=h(rows?'textarea':'input',{rows,value:page[key],maxLength,oninput:()=>{
      page[key]=node.value;picker.options[i].text=(i+1)+'  '+page.title;
      save();preview.replaceChildren(slideAt(i));
    }});
    return field(label,node);
  }
  preview.append(slideAt(i));
  const actions=h('div',{className:'actions'},
    btn(t('新增','Add'),()=>insert({title:'',body:'',notes:''})),
    btn(t('复制此页','Duplicate'),()=>insert({...page})),
    i>0 && btn(t('前移','Move up'),()=>move(-1)),i<slides.length-1 && btn(t('后移','Move down'),()=>move(1)),
    slides.length>1 && btn(t('删除','Delete'),()=>{
      const deleted=slides.splice(i,1)[0];jump(Math.min(i,slides.length-1));
      root.prepend(btn(t('撤销删除','Undo deletion'),()=>{slides.splice(i,0,deleted);jump(i);}));
    },'danger'));
  const ai=btn(t('助手改写本页','Suggest rewrite'),async()=>{
    if(!page.body.trim()&&!page.title.trim())return notify(t('先写一个标题','Enter a title first'));
    ai.disabled=true;
    const original=page.body;
    try {
      const result=await window.ulemi.ai(t('为这页幻灯片精简正文，保留事实，只输出正文，使用短句和换行，不超过 500 字。','Rewrite this slide concisely. Retain facts and return only the body, under 500 characters.')+'\n'+page.title+'\n'+original);
      if(!ai.isConnected)return;
      const box=h('textarea',{rows:5,value:result.slice(0,2000),maxLength:2000});
      const proposal=h('article',null,field(t('建议稿','Suggestion'),box),h('div',{className:'actions'},
        btn(t('采用建议','Apply'),()=>{
          if(original!==page.body)return notify(t('正文已修改，请重新生成','Body changed. Request a fresh draft.'));
          page.body=box.value;save();render();
        },'primary'),btn(t('放弃','Discard'),()=>proposal.remove())));
      ai.after(proposal);
    }catch(e){notify(e.message);}finally{ai.disabled=false;}
  });
  root.replaceChildren(h('div',{className:'row'},picker,btn(t('放映','Present'),present,'primary')),preview,
    h('section',null,actions,input('title',t('标题','Title'),120),input('body',t('正文','Body'),2000,5),
      h('small',null,t('每行用「- 」开头可生成项目列表。','Start each line with “- ” for a bulleted list.')),
      window.ulemi?.ai && ai,input('notes',t('演讲备注','Speaker notes'),900,2)),
    btn(t('复制整份讲稿','Export outline'),()=>showText(t('讲稿','Outline'),slides.map(s=>'# '+s.title+'\n\n'+s.body+(s.notes?'\n\n> '+s.notes:'')).join('\n\n---\n\n'))));
}
render();
