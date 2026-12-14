const shelf=read('shelf',[]);
const localFiles=new Map();
const deck=h('audio',{controls:true,preload:'metadata'});
const currentTrack=h('h2',null,t('选择一首曲目','Pick a track'));
const queue=group('stack');
const titleBox=h('input',{maxLength:120,placeholder:t('曲目名','Track title')});
const linkBox=h('input',{type:'url',maxLength:1500,placeholder:'https://'});
const files=h('input',{type:'file',multiple:true,accept:'audio/*'});
// Generate a short original tune on demand. Audio bytes stay in this tab.
function compose() {
  const rate=22050,beat=Math.floor(rate*.32),length=beat*64;
  const bytes=new Uint8Array(44+length*2),header=new DataView(bytes.buffer);
  function tag(pos,text){bytes.set(new TextEncoder().encode(text),pos);}
  tag(0,'RIFF');header.setUint32(4,bytes.length-8,true);tag(8,'WAVEfmt ');
  header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,1,true);
  header.setUint32(24,rate,true);header.setUint32(28,rate*2,true);
  header.setUint16(32,2,true);header.setUint16(34,16,true);
  tag(36,'data');header.setUint32(40,length*2,true);
  const tones=[0,7,14,9,4,11,7,0,12,11,7,4,9,14,7,2];
  for(let i=0;i<length;i++) {
    const step=Math.floor(i/beat),age=(i%beat)/rate;
    const rootNote=220*Math.pow(2,[0,-5,-3,-7][Math.floor(step/16)]/12);
    const phase=2*Math.PI*age*rootNote*Math.pow(2,tones[step%16]/12);
    const pluck=Math.min(1,age*150)*Math.exp(-16*age)*(Math.sin(phase)+.2*Math.sin(phase*2));
    const bassAge=(i%(beat*4))/rate;
    const bass=Math.sin(Math.PI*bassAge*rootNote)*Math.min(1,bassAge*30)*Math.exp(-4*bassAge);
    header.setInt16(44+i*2,(pluck+bass*.7)*11200,true);
  }
  return new File([bytes],t('云谷回声','Valley Echo'),{type:'audio/wav'});
}
function sample() {
  if(!localFiles.has('demo')) localFiles.set('demo',compose());
  play('demo');
}
let selected,source;
function unload() {
  deck.pause();
  deck.removeAttribute('src');deck.load();
  if(source) URL.revokeObjectURL(source);
  source=null;
}
function play(id) {
  const blob=localFiles.get(id);
  if(!blob)return;
  unload();
  selected=id;
  currentTrack.textContent=blob.name;
  source=URL.createObjectURL(blob);
  deck.src=source;
  deck.play().catch(err=>{if(err.name!=='AbortError')notify(t('浏览器无法播放此文件','This file could not be played'));});
}
deck.onended=()=>{
  const tracks=shelf.filter(item=>localFiles.has(item.id));
  const next=tracks[tracks.findIndex(item=>item.id===selected)+1];
  if(next)play(next.id);
};
function save() {write('shelf',shelf);list();}
function list() {
  queue.replaceChildren();
  if(!shelf.length) queue.append(h('p',{className:'empty'},t('添加音频文件或收藏喜欢的曲目链接。','Add audio files or save music links.')));
  shelf.forEach((item,i)=>{
    const actions=group('actions');
    if(item.link) {
      actions.append(btn(t('查看链接','Show link'),()=>showText(item.title,item.link)));
    } else if(localFiles.has(item.id)) actions.append(btn(t('播放','Play'),()=>play(item.id),'primary'));
    else actions.append(h('small',null,t('重新选择同名音频即可播放','Select this audio file again to play it.')));
    if(i>0) actions.append(btn(t('上移','Move up'),()=>{shelf.splice(i,1);shelf.splice(i-1,0,item);save();}));
    actions.append(btn(t('移除','Remove'),()=>{
      if(item.id===selected) {unload();currentTrack.textContent=t('选择一首曲目','Pick a track');selected=null;}
      localFiles.delete(item.id);shelf.splice(i,1);save();
    }));
    queue.append(h('article',null,h('h3',null,item.title),actions));
  });
}
files.onchange=()=>{
  for(const file of files.files) {
    if(!file.type.startsWith('audio/')) continue;
    let track=shelf.find(item=>item.title===file.name && item.bytes===file.size);
    if(!track) {
      if(shelf.length>=100){notify(t('曲目上限为 100 首。','Up to 100 tracks.'));break;}
      track={id:uid(),title:file.name,bytes:file.size};
      shelf.push(track);
    }
    localFiles.set(track.id,file);
  }
  files.value='';save();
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
root.append(h('section',{className:'play-deck'},currentTrack,deck,btn(t('试听原创曲「云谷回声」','Listen to Valley Echo'),sample),field(t('本机音频','Local audio'),files),
  h('small',null,t('歌单保存在工作区，音频仅在此设备播放。重新打开后请重新选择文件。','The playlist stays in your workspace. Audio stays on this device. Select files again after reopening.'))),
  h('details',null,h('summary',null,t('收藏曲目链接','Bookmark a music link')),group('stack',titleBox,linkBox,btn(t('收藏','Save'),addLink,'primary'))),queue);
list();
