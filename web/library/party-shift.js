const defaults=t('望远镜 雨靴 洗衣机 充电器 吹风机 电梯 书包 自行车 西瓜 开罐器 树懒 章鱼 松鼠 长颈鹿 骆驼 海豹 孔雀 狐狸 蝴蝶 青蛙 滑雪 偷吃 踢毽子 剪头发 跳绳 迷路 修水管 打嗝 放风筝 吃火锅 捕蝴蝶 拧瓶盖 等公交 擦玻璃 做瑜伽 弹吉他 看牙医 拍照 钓鱼 种花','Telescope Boots Laundry Charger Hairdryer Elevator Backpack Bicycle Watermelon Toaster Sloth Octopus Squirrel Giraffe Camel Seal Peacock Fox Butterfly Frog Skiing Sneaking Juggling Haircut Skipping Lost Plumbing Hiccups Kite Soup Catching Twisting Waiting Window Yoga Guitar Dentist Photo Fishing Planting').split(' ');
const match=read('match',{points:[0,0],turn:0,seconds:45,words:[],deck:[]});
const names=[t('山队','Hills'),t('海队','Waves')];
let end,interval,points,current;
const store=()=>write('match',match);
function lobby() {
  clearInterval(interval);
  const duration=h('select',null,...[30,45,60,90].map(n=>new Option(n+t(' 秒',' s'),n)));
  duration.value=match.seconds;
  const custom=h('textarea',{rows:4,maxLength:4000,value:match.words.join('\n'),placeholder:t('每行一个词，留空使用内置词库','One per line, leave empty for built-in clues')});
  const apply=()=>{
    const words=Array.from(new Set(custom.value.split(/\n/).map(w=>w.trim().slice(0,24)).filter(Boolean)));
    if(words.length===1) return notify(t('至少输入两个词','Enter at least two clues'));
    if(words.join('\n')!==match.words.join('\n')) match.deck=[];
    match.words=words;
    match.seconds=Number(duration.value);
    store();start();
  };
  tally(...names.map((name,i)=>name+' '+match.points[i]));
  root.replaceChildren(score,h('section',null,h('h2',null,names[match.turn%2]+t(' 来比划',' goes next')),
    h('p',null,t('拿起手机面向比划者。每猜对一个得一分，回合结束后交换。','Face the screen toward the performer. Score one point per correct guess, then swap teams.')),
    btn(t('开始本轮','Start turn'),apply,'primary'),field(t('每轮时间','Turn length'),duration),
    h('details',null,h('summary',null,t('自选词库','Custom clues')),custom),
    btn(t('比分归零','Reset match'),()=>{match.points=[0,0];match.turn=0;store();lobby();})));
}
function start() {
  points=0;end=Date.now()+match.seconds*1000;
  const word=h('div',{className:'play-word'});
  function next(correct) {
    if(Date.now()>=end) return finish();
    if(correct) points++;
    if(!match.deck.length) {
      match.deck=shuffle(match.words.length?match.words:defaults);
      if(match.deck.at(-1)===current) match.deck.unshift(match.deck.pop());
    }
    current=match.deck.pop();
    word.textContent=current;
    update();
  }
  function update() {
    const left=Math.ceil((end-Date.now())/1000);
    if(left<=0) return finish();
    tally(names[match.turn%2],left+t(' 秒',' s'),t('猜中 ','Correct ')+points);
  }
  function finish() {
    clearInterval(interval);
    match.points[match.turn%2]+=points;
    match.turn++;store();lobby();
    notify(t('本轮得分 ','Turn score ')+points);
  }
  root.replaceChildren(score,h('section',null,word,keys(
    btn(t('跳过','Pass'),()=>next(false)),btn(t('猜对了','Correct'),()=>next(true),'primary')),
    btn(t('结束本轮','End turn'),finish)));
  interval=setInterval(update,150);
  next(false);
}
lobby();
