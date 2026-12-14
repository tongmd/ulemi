const stories = [
  ['An extra seat','Mia saved an extra seat beside her. A stranger arrived with a broken umbrella. They shared a map and found a shortcut home.'],
  ['A quiet place','The market closed early. In the sudden quiet, I could hear a bicycle bell across the river. I followed the sound to a narrow bridge.'],
  ['A second attempt','Our first design failed in the rain. Instead of starting again, we changed one small detail. The next attempt lasted all winter.']
];
const glossary = {
  saved:'预留了',extra:'额外的',seat:'座位',beside:'在旁边',stranger:'陌生人',arrived:'到达了',broken:'破损的',
  umbrella:'雨伞',shared:'共用',map:'地图',found:'找到了',shortcut:'近路',home:'家',
  market:'市场',closed:'关门了',early:'早早地',sudden:'突然的',quiet:'寂静',hear:'听见',bicycle:'自行车',bell:'铃声',
  across:'在另一边',river:'河流',followed:'跟随',sound:'声音',narrow:'狭窄的',bridge:'桥',
  design:'设计',failed:'失败了',rain:'雨',instead:'转而',starting:'开始',again:'再次',changed:'改变了',small:'微小的',
  detail:'细节',attempt:'尝试',lasted:'持续了',winter:'冬季'
};
const favorite=read('vocabulary',[]);
const scores=read('scores',{right:0,total:0});
function mix(items) {
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}
documents(stories,({doc,text,state,save,draw})=>{
  const word=/[A-Za-z]+(?:['’-][A-Za-z]+)*/g;
  const start=state.start||0;
  const tail=text.slice(start+900,start+1250);
  const space=tail.search(/\s/);
  const end=space<0?start+1250:start+901+space;
  const page=text.slice(start,end);
  const article=h('article',{className:'words',lang:'en'});
  const details=h('section',{className:'stack'});
  const saved=h('details',null);
  const test=h('section',{className:'stack'});
  function vocabulary() {
    const summary=h('summary',null,t('生词本 ','My words ')+favorite.length);
    saved.replaceChildren(summary);
    if(!favorite.length) saved.append(h('p',null,t('点上面的英文单词加入生词本。','Tap a word in the passage to save it.')));
    else saved.append(btn(t('导出单词','Export words'),()=>showText(t('生词本','My words'),favorite.map(f=>[f.key,f.meaning,f.sentence].join('\t')).join('\n'))));
    for (const f of favorite) saved.append(h('div',{className:'row'},
      btn(f.key,()=>learn(f.key,f.sentence)),h('span',null,f.meaning),
      btn(t('移除','Remove'),()=>{
        favorite.splice(favorite.indexOf(f),1);write('vocabulary',favorite);vocabulary();details.replaceChildren();
      })));
  }
  function learn(key,sentence) {
    const found=favorite.find(f=>f.key===key);
    const meaning=h('input',{type:'text',maxLength:140,value:found?.meaning||(Object.hasOwn(glossary,key)?glossary[key]:''),placeholder:t('填写词义或联想','Add a meaning or mnemonic')});
    const add=btn(found?t('更新词义','Update meaning'):t('收藏单词','Save word'),()=>{
      const entry={key,sentence,meaning:meaning.value.trim()};
      const i=favorite.findIndex(f=>f.key===key);
      if(i<0)favorite.unshift(entry);else favorite[i]=entry;
      write('vocabulary',favorite);vocabulary();add.textContent=t('已保存','Saved');
    },'primary');
    const row=h('div',{className:'actions'},add);
    if(window.ulemi?.ai) {
      const explain=btn(t('查询语境词义','Explain word'),async()=>{
        explain.disabled=true;
        try {
          const result=await window.ulemi.ai(t('只给出这个英文单词在例句里的中文释义和词性，限四十字。','Define the word in this sentence in under twenty words.'),{selected:[key,sentence]});
          if(result)meaning.value=String(result).slice(0,140);
        } catch {notify(t('未查到释义，可自行填写。','Enter your own definition.'));}
        finally {explain.disabled=false;}
      });
      row.append(explain);
    }
    details.replaceChildren(h('h2',null,key),h('p',{lang:'en'},sentence),field(t('词义','Meaning'),meaning),row);
    window.ulemi?.setContext({title:doc.title,selected:[key,sentence]});
    details.scrollIntoView({block:'nearest'});
  }
  const tokens=[];
  let cursor=0;
  for(const match of page.matchAll(word)){
    const key=match[0].toLowerCase(), i=match.index;
    const prior=page.slice(0,i).split(/[.?!\n]/).at(-1);
    const sentence=(prior.slice(-130)+page.slice(i).split(/[.?!\n]/)[0].slice(0,180)).trim();
    article.append(page.slice(cursor,i),btn(match[0],()=>learn(key,sentence)));
    cursor=i+match[0].length;
    if(key.length>=3)tokens.push({key,sentence});
  }
  article.append(page.slice(cursor));
  const nav=h('div',{className:'row'});
  function move(offset){state.start=offset;save();draw();}
  if(start)nav.append(btn(t('上一段','Previous'),()=>move(state.history.pop())));
  if(end<text.length)nav.append(btn(t('下一段','Next'),()=>{(state.history||=[]).push(start);move(end)}));
  function quiz() {
    const pool=favorite.length?favorite:tokens;
    const item=pool[Math.floor(Math.random()*pool.length)];
    if(!item)return notify(t('请先添加英文内容。','Add a passage in English first.'));
    const others=[...new Set([...pool.map(f=>f.key),...tokens.map(f=>f.key),...Object.keys(glossary)])].filter(w=>w!==item.key);
    const options=mix([item.key,...mix(others).slice(0,2)]);
    const input=item.sentence.replace(word,s=>s.toLowerCase()===item.key?'______':s);
    const answers=h('div',{className:'actions'});
    for(const key of options) answers.append(btn(key,()=>{
      scores.total++;if(key===item.key)scores.right++;
      write('scores',scores);
      const result=key===item.key?t('答对了！','Correct! '):t('正确答案是 ','Answer ');
      answers.replaceChildren(h('strong',null,result+item.key),h('small',null,scores.right+' / '+scores.total),btn(t('下一题','Next question'),quiz));
    }));
    test.replaceChildren(h('p',{lang:'en'},input),answers);
  }
  vocabulary();
  window.ulemi?.setContext({title:doc.title,selected:[page]});
  return [h('small',{className:'muted'},t('点一个词查看释义。','Tap a word to study it.')),article,nav,details,
    btn(t('完形小测','Cloze quiz'),quiz,'primary'),test,saved];
});
