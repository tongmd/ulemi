const root = document.getElementById('root');
const t = (zh,en) => document.documentElement.lang.startsWith('zh') ? zh : en;
function h(tag,props,...children) {
  const node = document.createElement(tag);
  node.append(...children.flat(Infinity).filter(c => c != null && c !== false));
  for (const [attr,value] of Object.entries(props || {})) {
    if (value == null) continue;
    if (attr.includes('-')) node.setAttribute(attr,value);
    else node[attr] = value;
  }
  return node;
}
const btn = (text,onclick,className='') => h('button',{type:'button',className,onclick},text);
const field = (label,node) => h('label',null,h('span',null,label),node);
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(3)),v=>v.toString(36)).join('');
function today() {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}
let timer;
function notify(text) {
  const tip = document.getElementById('notice');
  tip.textContent = text;
  clearTimeout(timer);
  timer = setTimeout(()=>{tip.textContent=''},4000);
}
function showText(title,text) {
  const box=h('textarea',{rows:10,readOnly:true,value:text,'aria-label':title});
  const dialog=h('dialog',{},h('h2',{},title),box,h('div',{className:'actions'},
    btn(t('复制','Copy'),()=>{box.select();document.execCommand('copy')}),
    btn(t('关闭','Close'),()=>dialog.close())));
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  box.select();
}
// Keep downloaded tools and on-device tools in their own storage namespaces.
const prefix = window.ulemi ? '' : 'local.'+document.documentElement.dataset.tool+'.';
// A remote storage change invalidates the in-memory editor. Keep any
// unsaved text visible for copying, and require a reload before saving.
let stale=false;
addEventListener('storage',event=>{
  if (stale || event.key && !event.key.startsWith(prefix)) return;
  stale=true;
  const dialog=h('dialog',{},h('p',null,t('其他窗口更新了记录。重新加载后才能保存，请先复制未保存的内容。','Records changed elsewhere. Copy unsaved text before reloading to continue.')),
    btn(t('返回复制','Go back to copy'),()=>dialog.close()),
    btn(t('重新加载','Reload'),()=>location.reload(),'primary'));
  document.body.append(dialog);
  dialog.showModal();
  dialog.onclose=()=>{root.before(btn(t('重新加载','Reload'),()=>location.reload()));};
});
function read(key,fallback) {
  const raw=localStorage.getItem(prefix+key);
  return raw===null ? fallback : JSON.parse(raw);
}
function write(key,value) {
  if (stale) {
    const msg=t('请重新加载后再保存','Reload before saving.');
    notify(msg);
    throw new Error(msg);
  }
  try {localStorage.setItem(prefix+key,JSON.stringify(value));}
  catch(e) {
    notify(t('未保存，请检查内容长度或剩余存储空间','Could not save. Check content length or available storage.'));
    throw e;
  }
}
