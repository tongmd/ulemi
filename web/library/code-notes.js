const languages={
  'C#':'abstract async await base bool break byte case catch char class const continue decimal default delegate do double dynamic else enum event explicit extern false finally fixed float for foreach if implicit in int interface internal is lock long namespace new null object operator out override params partial private protected public readonly record ref return sealed short static string struct switch this throw true try typeof uint ulong unchecked unsafe using var virtual void while yield',
  Dart:'abstract as assert async await base break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory false final finally for get hide if implements import in interface is late library mixin new null of on operator part required rethrow return sealed set show static super switch sync this throw true try typedef var void when while with yield',
  Kotlin:'abstract actual annotation as break by catch class companion const constructor continue data do else enum expect external false final finally for fun get if import in infix init inline inner interface internal is lateinit null object open operator out override package private protected public return sealed set super suspend this throw true try typealias val var when where while',
  Swift:'actor any as associatedtype async await break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate final for func get guard if import in init inout internal is let mutating nil nonisolated open operator override private protocol public repeat rethrows return self Self set some static struct subscript super switch throw throws true try typealias var where while',
  Typst:'align and as assert auto bibliography block box break cite content continue else emph enum false figure for grid heading if image import in include let line list math none not or page par place raw return set show strong table text true type while'
};
const state={lang:'Kotlin',files:{Kotlin:'fun main() {\n    println("Hello")\n}'}};
const picker=h('select',{'aria-label':t('编程语言','Language')},Object.keys(languages).map(lang=>h('option',{value:lang,selected:lang===state.lang},lang)));
const source=h('textarea',{className:'source',rows:10,maxLength:78000,spellcheck:false,'aria-label':t('源码','Source')});
const code=h('pre',{className:'code-view'}),stats=h('small');
const file=h('input',{type:'file',accept:'.cs,.dart,.kt,.kts,.swift,.typ,.txt'});
function highlight() {
  const text=source.value,words=new Set(languages[state.lang].split(' ')),typst=state.lang==='Typst';
  let start=0;
  const rich=document.createDocumentFragment();
  const tokens=/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?(?:"""|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[@#]?[A-Za-z_]\w*|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b/g;
  for(const m of text.matchAll(tokens)){
    const token=m[0],first=token[0];
    const kind=first==='/'?'comment':first==='"'||first==="'"?'literal':/\d/.test(first)?'number':words.has(typst?token.replace(/^#/,''):token)?'keyword':'#@'.includes(first)?'annotation':'';
    if(!kind)continue;
    rich.append(text.slice(start,m.index),h('span',{className:kind},token));
    start=m.index+token.length;
  }
  rich.append(text.slice(start));code.replaceChildren(rich);
  stats.textContent=state.lang+'   '+text.split('\n').length+t(' 行',' lines');
}
function openFile() {picker.value=state.lang;source.value=state.files[state.lang]||'';highlight();}
source.oninput=()=>{state.files[state.lang]=source.value;write('code.'+state.lang,source.value);highlight();};
picker.onchange=()=>{state.lang=picker.value;write('language',state.lang);openFile();};
file.onchange=async()=>{
  const f=file.files[0];if(!f)return;
  file.value='';
  if(f.size>312000)return notify(t('文件过大','File too large'));
  const text=await f.text();
  if(text.length>source.maxLength||text.includes('\0'))return notify(t('请选择有效的文本文件','Select a valid text file'));
  const lang=({cs:'C#',dart:'Dart',kt:'Kotlin',kts:'Kotlin',swift:'Swift',typ:'Typst'})[f.name.split('.').pop()]||state.lang;
  const confirm=h('div',{className:'actions'},btn(t('替换当前笔记 ','Replace note ')+lang,()=>{
    picker.value=lang;picker.onchange();source.value=text;source.oninput();confirm.remove();
  }),btn(t('取消','Cancel'),()=>confirm.remove()));
  file.parentNode.after(confirm);
};
const review=btn(t('解释选中代码','Explain selection'),async()=>{
  const text=source.value.slice(source.selectionStart,source.selectionEnd)||source.value;
  if(!text.trim()||text.length>6000)return notify(t('请选择 1 到 6000 个字符。','Select 1 to 6000 characters.'));
  review.disabled=true;
  try{showText(t('解释','Explanation'),await window.ulemi.ai(t('简要解释以下代码的作用和边界情况，不执行。','Explain the code and its edge cases without executing it.')+'\n'+state.lang+'\n'+text));}
  catch(e){notify(e.message);}finally{review.disabled=false;}
});
state.lang=read('language',state.lang);
for(const lang of Object.keys(languages))state.files[lang]=read('code.'+lang,state.files[lang]||'');
root.append(picker,stats,source,h('div',{className:'actions'},btn(t('复制源码','Copy code'),()=>showText(state.lang,source.value)),window.ulemi?.ai&&review),code,
  field(t('从文件导入','Import file'),file));
openFile();
