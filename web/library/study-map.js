const outlineSample = t(
  '# 从问题到证据\n## 如何提出问题\n- 明确比较对象\n- 选定可观察的结果\n## 怎样收集证据\n- 记录时间和条件\n- 保留不符合预期的观察\n## 怎样得出结论\n- 尝试另一种解释\n- 标出尚未验证的部分',
  '# From a question to evidence\n## Ask a question\n- Define the comparison\n- Choose an observable outcome\n## Collect evidence\n- Log conditions and time\n- Keep surprises\n## Draw a conclusion\n- Consider an alternative\n- State what remains uncertain');
function outline(text) {
  const tree = {depth:0,children:[]}, path=[tree], lines=[];
  const plain=!/^\s*#{1,6}\s+/m.test(text);
  let newSection=true;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {newSection=true;continue;}
    const heading = line.match(/^(#{1,6})\s+/), bullet = line.match(/^(?:[-+*]|\d+[.)、])\s*/);
    const title=plain && (newSection || /[:：]$/.test(line) || /^第.{1,6}[章节]/.test(line));
    const depth = heading ? heading[1].length : bullet ? 7+Math.floor(raw.search(/\S/)/2) : title?1:6;
    newSection=false;
    while (path.at(-1).depth>=depth || path.length>8) path.pop();
    const node = {num:lines.length, text:line.slice((heading||bullet)?.[0].length||0)||line, depth, children:[],parent:path.at(-1)};
    node.parent.children.push(node); path.push(node); lines.push(node);
  }
  return {tree,lines};
}
documents([[t('从问题到证据','From a question to evidence'),outlineSample]],({doc,text,state,draw,save})=>{
  const {tree,lines} = outline(text);
  const focus = lines[state.focus]||tree;
  const seen = new Set(state.seen || []);
  const go = node => { state.focus=node.num; save(); draw(); };
  const path = h('nav',{className:'row'},btn(t('完整大纲','Full outline'),()=>go(tree)));
  const ancestors = [];
  for(let p=focus.parent;p?.parent;p=p.parent) ancestors.unshift(p);
  for(const p of ancestors) path.append(btn(p.text.slice(0,28),()=>go(p)));
  const stats = h('small',{className:'muted'});
  const count = () => { stats.textContent=t('已掌握 ','Learned ')+seen.size+' / '+lines.length; };
  count();
  const mark = n => {
    const box=h('input',{type:'checkbox',checked:seen.has(n.num),'aria-label':t('已掌握 ','Learned ')+n.text.slice(0,24)});
    box.onchange=()=>{ if(box.checked) seen.add(n.num);else seen.delete(n.num);state.seen=[...seen];save();count(); };
    return box;
  };
  function branch(n) {
    const entry = h('div',{className:'row'},mark(n),btn(n.text.slice(0,88),()=>go(n)));
    if (!n.children.length) return h('li',null,entry);
    const fold=h('details',null,h('summary',null,n.children.length+t(' 个分支',' branches')));
    fold.ontoggle=()=>{ if(fold.open && fold.childElementCount===1)fold.append(children(n)); };
    fold.open=n.parent===focus;
    return h('li',null,entry,fold);
  }
  function children(n) {
    const ul=h('ul',{className:'outline'});
    let end=0;
    function more() {
      const slice=n.children.slice(end,end+40);
      end+=slice.length;
      ul.append(...slice.map(branch));
      if(end<n.children.length) {
        const li=h('li',null,btn(t('更多分支','Load more'),()=>{li.remove();more()})); ul.append(li);
      }
    }
    more(); return ul;
  }
  const excerpt = [focus.text || doc.title,...focus.children.map(n=>n.text)].join('\n').slice(0,3000);
  window.ulemi?.setContext({title:doc.title,selected:[excerpt]});
  const article = h('article',{className:'stack'},h('h2',null,focus.text||doc.title));
  if(focus.parent)article.append(field(t('已掌握','Learned'),mark(focus)));
  if(window.ulemi?.ai){
    const output=h('p',{className:'passage'});
    const explain=btn(t('讲解当前分支','Explain this branch'),async()=>{
      explain.disabled=true;output.textContent=t('整理中…','Working…');
      try {output.textContent=await window.ulemi.ai(t('用简短例子讲解选中的知识点，最后给一道自测题。','Explain the selected idea with a short example and a self-test.'),{selected:[excerpt]});}
      catch {output.textContent=t('未生成讲解。','No explanation was generated.');}
      finally {explain.disabled=false;}
    });
    article.append(explain,output);
  }
  if(focus.children.length)article.append(children(focus));
  return [path,stats,article];
});
