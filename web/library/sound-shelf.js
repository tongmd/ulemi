// Original scores. Each digit is a scale degree on an eighth-note grid.
// Each piece has an introduction, two themes, an interlude, a reprise and a coda.
const originals=[
  {
    title:t('云谷回声','Valley Echo'),bpm:76,key:60,pattern:[1,5,8,10,5,8,10,8],
    harmony:[1,5,6,4,1,2,5,1],bridge:[6,3,4,1,2,6,4,5],
    theme:['3-5-6-53','2-5---32','1-36--53','4-6-5---','3-5-8-75','6--5-4-2','32-5--72','1-------'],
    middle:['6-8-9-86','7---5-32','4-6-8-96','5---3-5-','4--6-9-8','6---3-6-','45-6--8-','7-5-2---']
  },
  {
    title:t('月光渡口','Moonlit Ferry'),bpm:82,key:58,pattern:[1,8,10,5,8,12],
    harmony:[6,4,1,5,2,3,4,6],bridge:[1,3,6,5,4,2,5,3],
    theme:['6--53-','4-6-8-','5---32','2--5--','4-2-4-','3-5-7-','8-6-45','6-----'],
    middle:['8--9-8','7-5-3-','6--86-','5---32','4-6-8-','9--8-6','7--5-2','3-----']
  },
  {
    title:t('沿海慢车','Coastline'),bpm:94,key:62,pattern:[1,5,10,8,12,10,5,10],
    harmony:[4,5,3,6,2,5,1,1],bridge:[6,4,1,5,6,2,4,5],
    theme:['6-68-65-','5--7-95-','3-35--73','6---5-3-','4-46-42-','5-27-95-','8---53-2','3-------'],
    middle:['3-68--98','6---46-8','5-35--83','2---75-2','3-68--36','4--6-9-8','6-84--65','7---5---']
  }
];
const rate=24000;
const cycle=Float32Array.from({length:65536},(_,i)=>Math.sin(2*Math.PI*i/65536));
const sine=phase=>cycle[phase & 65535];
function compose(song) {
  const {bpm,key,pattern,harmony,bridge,theme,middle}=song;
  const unit=Math.round(rate*30/bpm),bar=pattern.length;
  const intro=harmony.slice(0,4);
  const chords=[...intro,...harmony,...bridge,...intro,...harmony,...harmony.slice(4)];
  const mix=new Float32Array(chords.length*bar*unit+rate);
  // Cache the instrument samples only while rendering this song.
  const samples=new Map();
  function note(at,degree,beats,volume,voice) {
    const k=degree+100*voice;
    if(!samples.has(k)) {
      const d=degree-1;
      const midi=key+12*Math.floor(d/7)+[0,2,4,5,7,9,11][(d%7+7)%7];
      const freq=440*2**((midi-69)/12);
      const wave=new Float32Array(rate*[3,1.8,3][voice]);
      const decay=Math.exp(-[.88,2.1,.95][voice]/rate);
      const attack=rate*[.035,.008,.012][voice];
      const speed=cycle.length*freq/rate;
      for(let i=0,envelope=1;i<wave.length;i++,envelope*=decay) {
        const phase=speed*i;
        const tone=sine(phase)+envelope*(.24*sine(2.002*phase)+.11*sine(3*phase));
        const color=voice===2 ? .35*sine(phase*1.003)+.18*envelope*sine(phase*(bar===6?4.16:4.01)) : 0;
        wave[i]=(tone+color)*Math.min(1,i/attack)*envelope;
      }
      samples.set(k,wave);
    }
    const wave=samples.get(k);
    const start=Math.round(at*unit);
    const n=Math.min(wave.length,Math.round(beats*unit),mix.length-start);
    const release=Math.min(rate*.23,n/2);
    for(let i=0;i<n;i++) mix[start+i]+=wave[i]*volume*Math.min(1,(n-i)/release);
  }
  for(let m=0;m<chords.length;m++) {
    const chord=chords[m];
    const phrase=theme[m-4]||middle[m-12]||theme[m-24]||'';
    const at=m*bar,level=m<4?.55+m*.1:m>=32?1-(m-32)*.14:1;
    note(at,chord-14,bar,.25*level,0);
    if(phrase && bpm>90)note(at+bar/2,chord-10,bar/2,.14,0);
    for(let i=0;i<bar;i++) {
      if(m===35 && i>2)break;
      const step=m>=20&&m<24?pattern[(bar-i)%bar]:pattern[i];
      note(at+i+(i%2?.035:0),chord+step-8,4,.12*level,1);
      if(phrase[i] && phrase[i]!=='-') {
        let hold=1;
        while(phrase[i+hold]==='-')hold++;
        note(at+i,Number(phrase[i]),hold+.65,.21*level,2);
        if(m>=24 && i===0)note(at+i,Number(phrase[i])+7,hold+.4,.055,1);
      }
    }
    if(m===35)note(at,harmony[0]===6?6:8,bar,.2,2);
  }
  const bytes=new Uint8Array(44+mix.length*2),header=new DataView(bytes.buffer);
  function tag(pos,text){bytes.set(new TextEncoder().encode(text),pos);}
  tag(0,'RIFF');header.setUint32(4,bytes.length-8,true);tag(8,'WAVEfmt ');
  header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,1,true);
  header.setUint32(24,rate,true);header.setUint32(28,rate*2,true);
  header.setUint16(32,2,true);header.setUint16(34,16,true);
  tag(36,'data');header.setUint32(40,mix.length*2,true);
  const delay=Math.floor(unit*.75);
  for(let i=0;i<mix.length;i++) {
    if(i>=delay)mix[i]+=.17*mix[i-delay];
    const fade=Math.min(1,(mix.length-i)/rate);
    header.setInt16(44+i*2,clamp(mix[i]*fade,-1,1)*30000,true);
  }
  return new Blob([bytes],{type:'audio/wav'});
}
const shelf=read('shelf',[]);
const localFiles=new Map();
const deck=h('audio',{controls:true,preload:'metadata'});
const currentTrack=h('h2',{'aria-live':'polite'});
const previous=btn(t('上一首','Previous'),()=>advance(-1));
const toggle=btn(t('播放','Play'),()=>deck.paused?resume():deck.pause(),'primary');
const next=btn(t('下一首','Next'),()=>advance(1));
const queue=group('stack');
const files=h('input',{type:'file',multiple:true,accept:'audio/*,.mp3,.m4a,.wav,.aac,.flac,.ogg'});
const titleBox=h('input',{maxLength:120,placeholder:t('曲目名','Track title')});
const linkBox=h('input',{type:'url',maxLength:1500,placeholder:'https://'});
const links=group('stack');
const mode=h('select',null,...[
  ['loop',t('列表循环','Repeat all')],['one',t('单曲循环','Repeat one')],
  ['shuffle',t('随机播放','Shuffle')],['once',t('播完停止','Play through once')]
].map(([value,label])=>h('option',{value},label)));
mode.value=read('mode','loop');
function repeat(){deck.loop=mode.value==='one';}
mode.onchange=()=>{repeat();write('mode',mode.value);};
repeat();
let selected,source;
const failed=new Set();
const controls=new Map();
function tracks() {
  return [...originals,...shelf.filter(item=>localFiles.has(item.id))];
}
function refresh() {
  toggle.textContent=!deck.paused?t('暂停','Pause'):deck.currentTime&&!deck.ended?t('继续','Resume'):t('播放','Play');
  currentTrack.textContent=selected.title;
  for(const [item,button] of controls) button.setAttribute('aria-pressed',item===selected);
}
function resume() {
  const url=source;
  deck.play().catch(err=>{
    if(source===url && err.name==='NotAllowedError')notify(t('请轻点播放继续。','Tap Play to continue.'));
  });
}
function select(item,play=true) {
  const old=source;
  selected=item;
  source=URL.createObjectURL(item.id?localFiles.get(item.id):compose(item));
  deck.src=source;
  if(old)URL.revokeObjectURL(old);
  refresh();
  if(play)resume();
}
function advance(delta,auto=false) {
  const all=tracks(),available=all.filter(item=>!failed.has(item));
  if(!available.length)return;
  if(auto && mode.value==='shuffle' && available.length>1) {
    return select(shuffle(available.filter(item=>item!==selected))[0]);
  }
  const i=all.indexOf(selected);
  for(let n=1;n<=all.length;n++) {
    const j=i+delta*n;
    if(auto && mode.value==='once' && j>=all.length)return refresh();
    const item=all[(j+all.length)%all.length];
    if(!failed.has(item))return select(item);
  }
}
deck.onplay=deck.onpause=refresh;
deck.onended=()=>advance(1,true);
deck.onerror=()=>{
  if(!deck.error)return;
  failed.add(selected);
  notify(t('无法播放这首曲目，已跳过。','Skipped an unsupported track.'));
  advance(1);
};
function save() {write('shelf',shelf);list();}
function list() {
  controls.clear();queue.replaceChildren();links.replaceChildren();
  let prior;
  for(const item of [...originals,...shelf]) {
    const actions=group('actions');
    if(item.link) actions.append(btn(t('查看链接','Show link'),()=>showText(item.title,item.link)));
    else if(!item.id || localFiles.has(item.id)) {
      const button=btn(item.id?t('播放','Play'):item.title,()=>{
        failed.delete(item);
        if(selected===item&&!deck.error)resume();
        else select(item);
      });
      button.title=item.title;controls.set(item,button);actions.append(button);
    }
    if(item.id) {
      if(!item.link) {
        const before=prior;
        if(before)actions.append(btn(t('上移','Move up'),()=>{
          shelf.splice(shelf.indexOf(item),1);shelf.splice(shelf.indexOf(before),0,item);save();
        }));
        prior=item;
      }
      actions.append(btn(t('移除','Remove'),()=>{
        if(item===selected)select(originals[0],!deck.paused);
        localFiles.delete(item.id);failed.delete(item);
        shelf.splice(shelf.indexOf(item),1);save();
      }));
    }
    if(!item.id)queue.append(actions);
    else if(item.link)links.append(h('article',null,h('h3',null,item.title),actions));
    else if(localFiles.has(item.id))queue.append(h('article',null,h('h3',null,item.title),actions));
    else queue.append(h('article',null,h('h3',null,item.title),h('small',null,t('请重新选择此文件','Choose this file again')),actions));
  }
  refresh();
}
files.onchange=()=>{
  let first;
  for(const file of files.files) {
    if(!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|aac|flac|ogg)$/i.test(file.name))continue;
    let track=shelf.find(item=>item.title===file.name && item.bytes===file.size);
    if(!track) {
      if(shelf.length>=100){notify(t('曲目上限为 100 首。','Up to 100 tracks.'));break;}
      track={id:uid(),title:file.name,bytes:file.size};shelf.push(track);
    }
    localFiles.set(track.id,file);failed.delete(track);first??=track;
  }
  files.value='';
  if(!first)return notify(shelf.length>=100?t('曲目上限为 100 首。','Up to 100 tracks.'):t('请选择音频文件。','Choose an audio file.'));
  save();select(first);
};
function addLink() {
  let url;
  try {
    url=new URL(linkBox.value.trim());
    if(url.protocol!=='https:'||url.username||url.password) throw Error();
  } catch {return notify(t('请填写有效的 HTTPS 链接。','Enter a valid HTTPS link.'));}
  if(shelf.some(row=>row.link===url.href))return notify(t('已收藏','Already saved'));
  if(shelf.length>=100) return notify(t('曲目上限为 100 首。','Up to 100 tracks.'));
  shelf.push({title:titleBox.value.trim()||url.hostname,id:uid(),link:url.href});
  linkBox.value=titleBox.value='';save();
}
root.append(h('section',{className:'play-deck'},currentTrack,deck,keys(previous,toggle,next),
  field(t('播放模式','Playback'),mode)),
  h('section',null,h('h2',null,t('歌单','Playlist')),queue,field(t('添加本机音乐','Add local music'),files),
  h('small',null,t('歌单保存在工作区，音频只在本机播放。重新打开后请重新选择本机文件。','The playlist stays in your workspace. Select local files again after reopening. Audio stays on this device.'))),
  h('details',null,h('summary',null,t('收藏曲目链接','Bookmark a music link')),group('stack',titleBox,linkBox,btn(t('收藏','Save'),addLink,'primary')),links));
select(originals[0],false);list();
