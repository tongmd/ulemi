// Original scores. Each digit is a scale degree on an eighth-note grid.
// Each piece has an introduction, two themes, an interlude, a reprise and a coda.
const rate=24000;
const originals=[
  {
    keyId:'orig-0',cover:0,
    title:t('云谷回声','Valley Echo'),
    sub:t('Ulemi 原创 秋日缓慢散步','Ulemi Original Autumn Walk'),
    bpm:76,key:60,pattern:[1,5,8,10,5,8,10,8],
    harmony:[1,5,6,4,1,2,5,1],bridge:[6,3,4,1,2,6,4,5],
    theme:['3-5-6-53','2-5---32','1-36--53','4-6-5---','3-5-8-75','6--5-4-2','32-5--72','1-------'],
    middle:['6-8-9-86','7---5-32','4-6-8-96','5---3-5-','4--6-9-8','6---3-6-','45-6--8-','7-5-2---']
  },
  {
    keyId:'orig-1',cover:1,
    title:t('月光渡口','Moonlit Ferry'),
    sub:t('Ulemi 原创 月夜轻舟曲','Ulemi Original Moonlit Boat'),
    bpm:82,key:58,pattern:[1,8,10,5,8,12],
    harmony:[6,4,1,5,2,3,4,6],bridge:[1,3,6,5,4,2,5,3],
    theme:['6--53-','4-6-8-','5---32','2--5--','4-2-4-','3-5-7-','8-6-45','6-----'],
    middle:['8--9-8','7-5-3-','6--86-','5---32','4-6-8-','9--8-6','7--5-2','3-----']
  },
  {
    keyId:'orig-2',cover:2,
    title:t('沿海慢车','Coastline'),
    sub:t('Ulemi 原创 旅途钢琴曲','Ulemi Original Coastal Piano'),
    bpm:94,key:62,pattern:[1,5,10,8,12,10,5,10],
    harmony:[4,5,3,6,2,5,1,1],bridge:[6,4,1,5,6,2,4,5],
    theme:['6-68-65-','5--7-95-','3-35--73','6---5-3-','4-46-42-','5-27-95-','8---53-2','3-------'],
    middle:['3-68--98','6---46-8','5-35--83','2---75-2','3-68--36','4--6-9-8','6-84--65','7---5---']
  }
];
for(const song of originals) {
  song.duration=(36*song.pattern.length*Math.round(rate*30/song.bpm)+rate)/rate;
}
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

// Inline SVG helpers (standard DOM, CSP safe).
const SVG_NS='http://www.w3.org/2000/svg';
function s(tag,attrs,...children) {
  const el=document.createElementNS(SVG_NS,tag);
  for(const [k,v] of Object.entries(attrs||{})) {
    if(v!=null)el.setAttribute(k,String(v));
  }
  el.append(...children.flat(Infinity).filter(c=>c!=null && c!==false));
  return el;
}
function coverArt(kind,prefix) {
  if(kind===0) {
    const id=prefix+'-pine';
    return s('svg',{viewBox:'0 0 240 240','aria-hidden':'true'},
      s('defs',null,s('linearGradient',{id,x1:0,y1:0,x2:0,y2:1},
        s('stop',{offset:'0%','stop-color':'#E9EFE7'}),
        s('stop',{offset:'55%','stop-color':'#C6D8CC'}),
        s('stop',{offset:'100%','stop-color':'#406954'}))),
      s('rect',{width:240,height:240,fill:'url(#'+id+')'}),
      s('circle',{cx:164,cy:64,r:28,fill:'#FAF6EB',opacity:.9}),
      s('path',{d:'M0 156 Q 60 122, 128 148 T 240 134 L 240 240 L 0 240 Z',fill:'#5D846E'}),
      s('path',{d:'M0 182 Q 86 154, 158 180 T 240 172 L 240 240 L 0 240 Z',fill:'#2E5441'}),
      s('g',{fill:'#213E30'},
        s('polygon',{points:'44,118 22,190 66,190'}),
        s('polygon',{points:'88,104 60,196 116,196'}),
        s('polygon',{points:'184,126 162,198 206,198'})),
      s('path',{d:'M24 94 Q 78 82, 134 96',stroke:'#FFFFFF','stroke-width':2.5,'stroke-linecap':'round',opacity:.55,fill:'none'}),
      s('path',{d:'M108 112 Q 162 104, 214 114',stroke:'#FFFFFF','stroke-width':2,'stroke-linecap':'round',opacity:.45,fill:'none'}));
  }
  if(kind===1) {
    const id=prefix+'-dusk';
    return s('svg',{viewBox:'0 0 240 240','aria-hidden':'true'},
      s('defs',null,s('linearGradient',{id,x1:0,y1:0,x2:0,y2:1},
        s('stop',{offset:'0%','stop-color':'#F1D8BE'}),
        s('stop',{offset:'52%','stop-color':'#DC9E74'}),
        s('stop',{offset:'100%','stop-color':'#4A5A53'}))),
      s('rect',{width:240,height:240,fill:'url(#'+id+')'}),
      s('circle',{cx:120,cy:112,r:40,fill:'#FDF2E2',opacity:.88}),
      s('rect',{x:0,y:136,width:240,height:104,fill:'#3B5148',opacity:.82}),
      s('path',{d:'M78 156 H162 M90 172 H150 M102 188 H138',stroke:'#F8DEC0','stroke-width':4,'stroke-linecap':'round',opacity:.72}),
      s('path',{d:'M0 136 Q 60 116, 120 132 T 240 124 L 240 144 L 0 144 Z',fill:'#2A3B34'}),
      s('circle',{cx:48,cy:126,r:6,fill:'#F6C88F'}),
      s('circle',{cx:192,cy:120,r:6,fill:'#F6C88F'}));
  }
  if(kind===2) {
    const desk=prefix+'-desk',glow=prefix+'-glow';
    return s('svg',{viewBox:'0 0 240 240','aria-hidden':'true'},
      s('defs',null,
        s('linearGradient',{id:desk,x1:0,y1:0,x2:1,y2:1},
          s('stop',{offset:'0%','stop-color':'#2D3B34'}),
          s('stop',{offset:'100%','stop-color':'#1E2722'})),
        s('radialGradient',{id:glow,cx:.5,cy:.36,r:.55},
          s('stop',{offset:'0%','stop-color':'#F8DDA9','stop-opacity':.72}),
          s('stop',{offset:'100%','stop-color':'#F8DDA9','stop-opacity':0}))),
      s('rect',{width:240,height:240,fill:'url(#'+desk+')'}),
      s('rect',{width:240,height:240,fill:'url(#'+glow+')'}),
      s('path',{d:'M84 64 L156 64 L140 38 L100 38 Z',fill:'#E3C391'}),
      s('rect',{x:117,y:16,width:6,height:24,fill:'#9DA99F'}),
      s('rect',{x:38,y:164,width:164,height:10,rx:5,fill:'#46584E'}),
      s('rect',{x:86,y:128,width:44,height:36,rx:8,fill:'#EFE8D8'}),
      s('path',{d:'M130 136 h10 a8 8 0 010 16 h-10',fill:'none',stroke:'#EFE8D8','stroke-width':4}),
      s('path',{d:'M100 118 Q 106 108, 100 98 M114 118 Q 120 108, 114 98',stroke:'#F8E7C8','stroke-width':2.5,'stroke-linecap':'round',fill:'none',opacity:.7}));
  }
  return s('svg',{viewBox:'0 0 240 240','aria-hidden':'true'},
    s('rect',{width:240,height:240,fill:'#E4EDE6'}),
    s('circle',{cx:120,cy:120,r:78,fill:'#242924'}),
    s('circle',{cx:120,cy:120,r:54,fill:'none',stroke:'#FFFFFF','stroke-opacity':.14,'stroke-width':2}),
    s('circle',{cx:120,cy:120,r:38,fill:'none',stroke:'#FFFFFF','stroke-opacity':.1,'stroke-width':1.5}),
    s('circle',{cx:120,cy:120,r:26,fill:'#C47843'}),
    s('circle',{cx:120,cy:120,r:7,fill:'#F9F7F1'}));
}
function icon(name) {
  const base={viewBox:'0 0 24 24','aria-hidden':'true'};
  if(name==='play') return s('svg',{...base,width:22,height:22,fill:'currentColor'},s('path',{d:'M8 5.5v13l10.5-6.5L8 5.5z'}));
  if(name==='pause') return s('svg',{...base,width:22,height:22,fill:'currentColor'},
    s('rect',{x:6.5,y:5.5,width:3.8,height:13,rx:1.4}),
    s('rect',{x:13.7,y:5.5,width:3.8,height:13,rx:1.4}));
  if(name==='prev') return s('svg',{...base,width:20,height:20,fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'},
    s('path',{d:'M6 6v12'}),s('path',{d:'M18 6l-8.5 6L18 18V6z',fill:'currentColor',stroke:'none'}));
  if(name==='next') return s('svg',{...base,width:20,height:20,fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'},
    s('path',{d:'M18 6v12'}),s('path',{d:'M6 6l8.5 6L6 18V6z',fill:'currentColor',stroke:'none'}));
  if(name==='heart') return s('svg',{...base,width:18,height:18,fill:'none',stroke:'currentColor','stroke-width':1.9,'stroke-linecap':'round','stroke-linejoin':'round'},
    s('path',{d:'M12 20.4l-1.3-1.2C5.5 14.5 2.5 11.7 2.5 8.2A4.7 4.7 0 017.2 3.5c1.9 0 3.7.9 4.8 2.4a5.9 5.9 0 014.8-2.4 4.7 4.7 0 014.7 4.7c0 3.5-3 6.3-8.2 11L12 20.4z'}));
  if(name==='heartFill') return s('svg',{...base,width:18,height:18,fill:'currentColor',stroke:'currentColor','stroke-width':1.6},
    s('path',{d:'M12 20.4l-1.3-1.2C5.5 14.5 2.5 11.7 2.5 8.2A4.7 4.7 0 017.2 3.5c1.9 0 3.7.9 4.8 2.4a5.9 5.9 0 014.8-2.4 4.7 4.7 0 014.7 4.7c0 3.5-3 6.3-8.2 11L12 20.4z'}));
  if(name==='sound') return s('svg',{...base,width:19,height:19,fill:'none',stroke:'currentColor','stroke-width':1.9,'stroke-linecap':'round','stroke-linejoin':'round'},
    s('path',{d:'M11 5L6 9H3v6h3l5 4V5z'}),
    s('path',{d:'M15.5 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12'}));
  return s('svg',{...base,width:19,height:19,fill:'none',stroke:'currentColor','stroke-width':1.9,'stroke-linecap':'round','stroke-linejoin':'round'},
    s('path',{d:'M11 5L6 9H3v6h3l5 4V5z'}),
    s('path',{d:'M16 9l5 6M21 9l-5 6'}));
}
function formatTime(sec) {
  const total=Number.isFinite(sec)&&sec>0 ? Math.floor(sec) : 0;
  return String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
}
function setIconButton(button,iconName,label) {
  button.replaceChildren(icon(iconName),h('span',{className:'sr-only'},label));
  button.title=label;
}
function trackKey(item) {
  return item.id || item.keyId;
}

const shelf=read('shelf',[]);
const likes=new Set(read('likes',['orig-0']));
const localFiles=new Map();
const deck=h('audio',{preload:'metadata',className:'vinyl-audio'});
const vinylDisc=h('div',{className:'vinyl-disc'});
const stageCover=h('div',{className:'vinyl-cover'});
const currentTrack=h('h2',{className:'vinyl-track-title','aria-live':'polite'});
const currentSub=h('p',{className:'vinyl-track-sub'});
const scrubber=h('input',{type:'range',className:'vinyl-scrubber',min:0,max:100,step:.1,value:0,'aria-label':t('播放进度','Playback progress')});
const curTime=h('span',null,'00:00');
const totalTime=h('span',null,'00:00');
const likeBtn=h('button',{type:'button',className:'vinyl-icon-btn',onclick:toggleLike});
const previous=h('button',{type:'button',className:'vinyl-icon-btn',onclick:()=>advance(-1)});
const toggle=h('button',{type:'button',className:'primary vinyl-play-btn',onclick:()=>deck.paused?resume():deck.pause()});
const next=h('button',{type:'button',className:'vinyl-icon-btn',onclick:()=>advance(1)});
const muteBtn=h('button',{type:'button',className:'vinyl-icon-btn',onclick:()=>{deck.muted=!deck.muted;refresh();}});
setIconButton(previous,'prev',t('上一首','Previous'));
setIconButton(next,'next',t('下一首','Next'));

const queue=group('vinyl-list');
const files=h('input',{type:'file',multiple:true,accept:'audio/*,.mp3,.m4a,.wav,.aac,.flac,.ogg'});
const titleBox=h('input',{maxLength:120,placeholder:t('曲目名','Track title')});
const linkBox=h('input',{type:'url',maxLength:1500,placeholder:'https://'});
const links=group('stack vinyl-links-list');
const mode=h('select',null,...[
  ['loop',t('列表循环','Repeat all')],['one',t('单曲循环','Repeat one')],
  ['shuffle',t('随机播放','Shuffle')],['once',t('播完停止','Play through once')]
].map(([value,label])=>h('option',{value},label)));
mode.value=read('mode','loop');
function repeat(){deck.loop=mode.value==='one';}
mode.onchange=()=>{repeat();write('mode',mode.value);};
repeat();

let selected,source,shownCover=-1,scrubbing=false;
const failed=new Set();
const controls=new Map();
const rowMeta=new Map();
const rowHost=new Map();

function tracks() {
  return [...originals,...shelf.filter(item=>localFiles.has(item.id))];
}
function trackDuration(item) {
  if(item===selected && Number.isFinite(deck.duration) && deck.duration>0) return deck.duration;
  return item && item.duration ? item.duration : 0;
}
function syncProgress() {
  const dur=trackDuration(selected);
  const cur=Number.isFinite(deck.currentTime)?deck.currentTime:0;
  if(!scrubbing) {
    scrubber.max=dur>0?dur:100;
    scrubber.value=dur>0?clamp(cur,0,dur):0;
  }
  const shown=scrubbing?Number(scrubber.value):cur;
  const pct=dur>0?clamp(shown/dur*100,0,100):0;
  scrubber.style.setProperty('--pct',pct.toFixed(2)+'%');
  curTime.textContent=formatTime(shown);
  totalTime.textContent=dur>0?formatTime(dur):'--:--';
}
function toggleLike() {
  if(!selected)return;
  const key=trackKey(selected);
  if(likes.has(key))likes.delete(key);
  else likes.add(key);
  write('likes',[...likes]);
  refresh();
}
function refresh() {
  if(!selected)return;
  const playing=!deck.paused;
  const label=playing?t('暂停','Pause'):deck.currentTime&&!deck.ended?t('继续','Resume'):t('播放','Play');
  setIconButton(toggle,playing?'pause':'play',label);
  vinylDisc.classList.toggle('playing',playing);
  currentTrack.textContent=selected.title;
  currentSub.textContent=selected.sub||t('本机音频','Local audio');
  const coverKind=selected.id?3:selected.cover;
  if(shownCover!==coverKind) {
    shownCover=coverKind;
    stageCover.replaceChildren(coverArt(coverKind,'stage'));
  }
  const liked=likes.has(trackKey(selected));
  likeBtn.classList.toggle('is-liked',liked);
  likeBtn.setAttribute('aria-pressed',liked);
  setIconButton(likeBtn,liked?'heartFill':'heart',liked?t('取消喜欢','Remove favorite'):t('喜欢','Favorite'));
  muteBtn.classList.toggle('is-muted',deck.muted);
  muteBtn.classList.toggle('is-sound',!deck.muted);
  muteBtn.setAttribute('aria-pressed',deck.muted);
  setIconButton(muteBtn,deck.muted?'muted':'sound',deck.muted?t('取消静音','Unmute'):t('静音','Mute'));
  for(const [item,button] of controls) button.setAttribute('aria-pressed',item===selected);
  for(const [item,host] of rowHost) host.classList.toggle('is-active',item===selected);
  for(const [item,meta] of rowMeta) {
    const activePlaying=item===selected && playing;
    meta.textContent=activePlaying?t('播放中','Playing'):formatTime(trackDuration(item));
    meta.classList.toggle('is-playing',activePlaying);
  }
  syncProgress();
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
  scrubbing=false;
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
scrubber.onpointerdown=()=>{scrubbing=true;};
scrubber.onpointerup=scrubber.onpointercancel=()=>{scrubbing=false;syncProgress();};
scrubber.oninput=()=>{
  const dur=trackDuration(selected);
  const val=Number(scrubber.value);
  const pct=dur>0?clamp(val/dur*100,0,100):0;
  scrubber.style.setProperty('--pct',pct.toFixed(2)+'%');
  curTime.textContent=formatTime(val);
  if(Number.isFinite(deck.duration)&&deck.duration>0)deck.currentTime=clamp(val,0,deck.duration);
};
scrubber.onchange=()=>{
  scrubbing=false;
  if(Number.isFinite(deck.duration)&&deck.duration>0)deck.currentTime=clamp(Number(scrubber.value),0,deck.duration);
  syncProgress();
};
deck.onplay=deck.onpause=deck.onvolumechange=refresh;
deck.ontimeupdate=deck.onseeked=syncProgress;
deck.onloadedmetadata=deck.ondurationchange=()=>{
  if(selected && Number.isFinite(deck.duration) && deck.duration>0) selected.duration=deck.duration;
  syncProgress();
};
deck.onended=()=>advance(1,true);
deck.onerror=()=>{
  if(!deck.error)return;
  failed.add(selected);
  notify(t('无法播放这首曲目，已跳过。','Skipped an unsupported track.'));
  advance(1);
};
function save() {write('shelf',shelf);list();}
function list() {
  controls.clear();rowMeta.clear();rowHost.clear();
  queue.replaceChildren();links.replaceChildren();
  let prior,rowIndex=0;
  for(const item of [...originals,...shelf]) {
    if(!item.id) {
      const meta=h('span',{className:'vinyl-row-meta'},formatTime(item.duration));
      const row=h('button',{
        type:'button',className:'vinyl-track-row','aria-label':item.title,title:item.title,
        onclick:()=>{
          failed.delete(item);
          if(selected===item&&!deck.error)resume();
          else select(item);
        }
      },
        h('span',{className:'vinyl-thumb'},coverArt(item.cover,'row-'+(rowIndex++))),
        h('span',{className:'vinyl-row-main'},
          h('span',{className:'vinyl-row-title'},item.title),
          h('span',{className:'vinyl-row-sub'},item.sub)),
        meta);
      controls.set(item,row);rowMeta.set(item,meta);
      queue.append(row);
      continue;
    }
    const actions=group('actions vinyl-row-actions');
    if(item.link) {
      actions.append(btn(t('查看链接','Show link'),()=>showText(item.title,item.link)));
    } else if(localFiles.has(item.id)) {
      const button=btn(t('播放','Play'),()=>{
        failed.delete(item);
        if(selected===item&&!deck.error)resume();
        else select(item);
      });
      button.title=item.title;controls.set(item,button);actions.append(button);
    }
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
    if(item.link) {
      links.append(h('article',null,h('h3',null,item.title),actions));
    } else {
      const ready=localFiles.has(item.id);
      const card=h('article',{className:'vinyl-local-row'},
        h('span',{className:'vinyl-thumb'},coverArt(3,'row-'+(rowIndex++))),
        h('div',{className:'vinyl-row-main'},
          h('h3',{className:'vinyl-row-title'},item.title),
          h('small',{className:'vinyl-row-sub'},ready?t('本机音频','Local audio'):t('请重新选择此文件','Choose this file again'))),
        actions);
      rowHost.set(item,card);
      queue.append(card);
    }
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

const stage=h('section',{className:'play-deck vinyl-stage'},
  deck,
  h('div',{className:'vinyl-sleeve-stage'},vinylDisc,stageCover),
  currentTrack,
  currentSub,
  h('div',{className:'vinyl-progress'},
    scrubber,
    h('div',{className:'vinyl-time-row'},curTime,totalTime)),
  h('div',{className:'vinyl-controls'},likeBtn,previous,toggle,next,muteBtn),
  h('p',{className:'vinyl-note'},t('三首原创曲目，可离线连播','Three original pieces for offline playback')),
  h('div',{className:'vinyl-mode-bar'},field(t('播放模式','Playback'),mode)));

const side=h('div',{className:'vinyl-side'},
  h('section',{className:'vinyl-playlist-panel'},
    h('h2',{className:'vinyl-section-title'},t('今日黑胶歌单','Vinyl Playlist')),
    queue),
  h('div',{className:'vinyl-import-card'},
    field(t('添加本机音乐','Add local music'),files),
    h('small',{className:'vinyl-hint'},t('歌单保存在工作区，音频只在本机播放。重新打开后请重新选择本机文件。','The playlist stays in your workspace. Select local files again after reopening. Audio stays on this device.'))),
  h('details',{className:'vinyl-links-panel'},
    h('summary',null,t('收藏曲目链接','Bookmark a music link')),
    group('stack vinyl-links-form',titleBox,linkBox,btn(t('收藏','Save'),addLink,'primary')),
    links));

root.append(h('div',{className:'vinyl-layout'},stage,side));
select(originals[0],false);list();
