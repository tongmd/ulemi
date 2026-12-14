const doc=read('paper',{source:'\\documentclass{article}\n\\begin{document}\n\\section{'+t('引言','Introduction')+'}\n\n\\end{document}',notes:[]});
const editor=h('textarea',{className:'source',value:doc.source,rows:13,maxLength:90000,spellcheck:false});
const count=h('small'), findings=h('div',{className:'stack'}), paper=h('article',{className:'paper'}), comments=h('div',{className:'stack'});
const file=h('input',{type:'file',accept:'.tex,.txt,text/plain'});
const save=()=>write('paper',doc);
function inspect() {
  const lines=doc.source.split('\n'), env=[], refs=[], labels=new Set(), problems=[], braces=[];
  const preview=[];
  lines.forEach((line,index)=>{
    const code=line.replace(/(?<!\\)%.*/,'');
    for(const m of code.matchAll(/\\(begin|end|label|ref|eqref)\{([^{}]+)\}|\\.|[{}]/g)) {
      const [,cmd,arg]=m;
      if(cmd==='begin')env.push([arg,index]);
      if(cmd==='end'){
        if(env.at(-1)?.[0]===arg)env.pop();
        else problems.push([index,t('环境闭合不匹配 ','Unmatched end ')+arg]);
      }
      if(cmd==='label'){
        if(labels.has(arg))problems.push([index,t('重复标签 ','Duplicate label ')+arg]);
        labels.add(arg);
      }
      if(cmd==='ref'||cmd==='eqref')refs.push([arg,index]);
      if(m[0]==='{')braces.push(index);
      if(m[0]==='}'&&!braces.length)problems.push([index,t('多余的右花括号','Unexpected closing brace')]);
      else if(m[0]==='}')braces.pop();
    }
    const head=code.match(/^\s*\\(title|section|subsection|chapter)\*?\{(.+)\}/);
    if(preview.length<180&&code.trim()&&!/^\s*\\(documentclass|usepackage|begin|end|label|maketitle)\b/.test(code))
      preview.push(h(head?(head[1]==='subsection'?'h3':'h2'):'p',null,head?head[2]:code.replace(/\\(?:textbf|emph|textit)\{([^{}]+)\}/g,'$1')));
  });
  for(const [name,index] of env)problems.push([index,t('环境未闭合 ','Unclosed environment ')+name]);
  for(const index of braces)problems.push([index,t('左花括号未闭合','Unclosed brace')]);
  for(const [key,index] of refs)if(!labels.has(key))problems.push([index,t('未定义标签 ','Unknown label ')+key]);
  count.textContent=lines.length+t(' 行，',' lines, ')+problems.length+t(' 处待核对',' issues');
  findings.replaceChildren(...problems.slice(0,25).map(([i,text])=>btn('L'+(i+1)+'  '+text,()=>{
    const pos=lines.slice(0,i).reduce((n,s)=>n+s.length+1,0);
    editor.focus();editor.setSelectionRange(pos,pos+lines[i].length);
  })));
  paper.replaceChildren(...preview);
}
function reviews() {
  comments.replaceChildren(...doc.notes.map(note=>{
    const remove=()=>{doc.notes.splice(doc.notes.indexOf(note),1);save();reviews();};
    const box=h('textarea',{rows:3,value:note.text,maxLength:1600,oninput:()=>{note.text=box.value;save();}});
    return h('details',{className:'comment',open:true},h('summary',null,note.quote.slice(0,65)),
      h('blockquote',null,note.quote),field(t('修改建议','Proposed text'),box),h('div',{className:'actions'},
        btn(t('替换原文','Replace'),()=>{
          const s=doc.source;
          const i=s.slice(note.pos,note.pos+note.quote.length)===note.quote?note.pos:s.indexOf(note.quote);
          if(i<0||i!==note.pos&&i!==s.lastIndexOf(note.quote))return notify(t('原文位置已变，请重新选择','Original text moved. Select it again.'));
          const next=s.slice(0,i)+note.text+s.slice(i+note.quote.length);
          if(next.length>editor.maxLength)return notify(t('超过长度限制','Paper too long'));
          editor.value=doc.source=next;remove();inspect();
        },'primary'),btn(t('忽略','Dismiss'),remove)));
  }));
}
async function suggest(ai) {
  const pos=editor.selectionStart, quote=editor.value.slice(pos,editor.selectionEnd);
  if(!quote.trim()||quote.length>1600)return notify(t('先在源码中选中 1 到 1600 个字符。','Select 1 to 1600 characters of source.'));
  if(doc.notes.length>=25)return notify(t('先处理已有建议','Resolve existing reviews first.'));
  const source=doc.source;
  let text=quote;
  if(ai){
    review.disabled=true;
    try{text=(await window.ulemi.ai(t('精修下段 LaTeX。保留命令、公式、引用和事实。仅输出替换文本。','Polish this LaTeX excerpt preserving commands, math, references and facts. Return only the replacement.')+'\n'+quote)).slice(0,1600);}
    catch(e){notify(e.message);return;}finally{review.disabled=false;}
  }
  if(doc.source!==source)return notify(t('原文已更改，请重新审阅','Source changed. Review again.'));
  doc.notes.unshift({quote,text,pos});save();reviews();comments.scrollIntoView({block:'nearest'});
}
const review=btn(t('助手审阅选段','Review selection'),()=>suggest(true));
editor.oninput=()=>{doc.source=editor.value;save();clearTimeout(check);check=setTimeout(inspect,250);};
let check;
file.onchange=async()=>{
  const f=file.files[0];if(!f)return;
  file.value='';
  if(f.size>360000)return notify(t('文件过大','File too large'));
  const s=await f.text();
  if(s.length>editor.maxLength||s.includes('\0'))return notify(t('请导入九万字符以内的文本。','Import text up to 90,000 characters.'));
  const prompt=h('div',{className:'actions'},btn(t('替换当前稿件和批注','Replace draft and notes'),()=>{
    doc.notes=[];editor.value=doc.source=s;save();inspect();reviews();prompt.remove();
  }),btn(t('取消','Cancel'),()=>prompt.remove()));
  file.parentNode.after(prompt);
};
root.append(field(t('LaTeX 源码','LaTeX source'),editor),count,h('div',{className:'actions'},
  btn(t('检查','Check'),inspect),btn(t('建议修改选段','Suggest edit'),()=>suggest(false),'primary'),window.ulemi?.ai&&review),
  findings,comments,h('details',null,h('summary',null,t('结构预览，最多 180 段','Outline preview, up to 180 blocks')),paper),
  field(t('导入 .tex','Import .tex'),file),btn(t('复制源码','Copy source'),()=>showText('LaTeX',doc.source)));
inspect();reviews();
