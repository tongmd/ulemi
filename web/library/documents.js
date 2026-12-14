// Keep long documents immutable. Navigating or taking notes only saves the current reading state.
function documents(samples, render) {
  const items=[];
  for(let i=0;i<localStorage.length;i++) {
    const key=localStorage.key(i);
    if (key?.startsWith(prefix+'document.')) items.push(read(key.slice(prefix.length)));
  }
  items.sort((a,b)=>b.added-a.added);
  let current=read('current','sample0');
  const examples = samples.map(([title,text],i)=>({id:'sample'+i,title,text}));
  const picker = h('select',{'aria-label':t('选择资料','Choose document')});
  const title = h('input',{maxLength:80,placeholder:t('可选标题','Optional title')});
  const body = h('textarea',{rows:6,maxLength:180000,placeholder:t('粘贴内容或选择文本文件','Paste text or choose a file')});
  const file = h('input',{type:'file',accept:'.md,.txt,.markdown,text/plain,text/markdown'});
  const stage = h('div',{className:'stack'});
  const select = id => {
    current=id;
    write('current',id);
    open();
  };
  file.onchange = async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    if (chosen.size>750000) { file.value=''; return notify(t('请分段导入较大的文件。','Split this document into smaller files.')); }
    try {
      const raw = await chosen.text();
      if (raw.includes('\0') || raw.includes('\uFFFD') || raw.length > body.maxLength)
        return notify(t('请使用 18 万字符以内的 UTF-8 文本。','Use UTF-8 text with up to 180,000 characters.'));
      body.value = raw;
      title.value = chosen.name.replace(/\.(txt|md|markdown)$/i,'').slice(0,80);
    } catch { notify(t('文件读取失败，请重试。','Could not read this file.')); }
    finally { file.value=''; }
  };
  const panel = h('details',null,h('summary',null,t('添加资料','Add document')),
    field(t('文本或 Markdown 文件','Text or Markdown file'),file),
    field(t('标题','Title'),title),field(t('正文','Text'),body),
    btn(t('导入','Import'),()=>{
      const text = body.value.trim();
      if (!text) return notify(t('请添加正文。','Add text first.'));
      const item = {id:uid(),text,added:Date.now(),title:title.value.trim()||text.split('\n',1)[0].slice(0,40)};
      write('document.'+item.id,item);
      items.unshift(item);
      panel.open=false;
      body.value=title.value='';
      select(item.id);
    },'primary'));
  function open() {
    const all = items.concat(examples);
    const doc = all.find(d=>d.id===current)||all[0];
    picker.replaceChildren(...all.map(d=>h('option',{value:d.id},d.title)));
    picker.value=doc.id;
    const text = doc.text;
    const key = 'progress.'+doc.id;
    const state = read(key,{});
    const save = () => write(key,state);
    const draw = () => {
      if (picker.value!==doc.id) return;
      stage.replaceChildren(...render({doc,text,state,save,draw}));
    };
    draw();
  }
  picker.onchange=()=>select(picker.value);
  root.replaceChildren(picker,panel,stage);
  open();
}
