const draft=read('clip',{name:'',start:0,end:0});
const file=h('input',{type:'file',accept:'video/*'});
const source=h('video',{controls:true,playsInline:true,preload:'auto'});
const start=h('input',{type:'number',min:0,step:.1,value:draft.start});
const end=h('input',{type:'number',min:0,step:.1,value:draft.end});
const status=h('p',null,draft.name?t('重新选择此素材继续剪辑 ','Resume by selecting ')+draft.name:t('导入本机视频，设定起止时间后预览。','Choose a video to preview a time range.'));
const progress=h('progress',{max:1,value:0,hidden:true});
const tools=h('section',{hidden:true});
let until,srcURL,outURL,stopExport;
const seconds=v=>Math.round(v*1000)/1000;
function save() {
  draft.start=start.valueAsNumber;draft.end=end.valueAsNumber;
  if(valid())write('clip',draft);
}
function valid(){
  return 0<=start.valueAsNumber && start.valueAsNumber<end.valueAsNumber && end.valueAsNumber<=source.duration+.001;
}
function load(blob,name) {
  source.pause();until=null;tools.hidden=true;result.hidden=true;
  if(outURL){URL.revokeObjectURL(outURL);outURL=null;result.replaceChildren();}
  if(srcURL)URL.revokeObjectURL(srcURL);
  srcURL=URL.createObjectURL(blob);
  source.onloadeddata=async()=>{
    // Some browser recordings omit the container duration.
    if(!Number.isFinite(source.duration)){
      source.currentTime=1e8;
      await new Promise(resolve=>{
        const done=()=>{source.removeEventListener('durationchange',done);clearTimeout(timeout);resolve();};
        const timeout=setTimeout(done,3500);
        source.addEventListener('durationchange',done);
      });
      source.currentTime=0;
    }
    const duration=seconds(source.duration);
    if(!(duration>0&&Number.isFinite(duration)))return status.textContent=t('无法读取视频时长，请更换素材。','Could not determine duration. Try another video.');
    start.max=end.max=duration;
    if(draft.name!==name||!valid()){start.value=0;end.value=duration;}
    draft.name=name;save();
    status.textContent=name+'  '+duration+' s';
    tools.hidden=false;
  };
  source.onerror=()=>status.textContent=t('无法播放，请换用其他格式。','Unsupported video. Choose another format.');
  source.src=srcURL;
}
file.onchange=()=>{const f=file.files[0];if(f)load(f,f.name);file.value='';};
start.onchange=end.onchange=save;
source.ontimeupdate=()=>{
  if(until!=null && source.currentTime>=until){source.pause();until=null;}
};
const capture=btn(t('开始录屏','Record screen'),async()=>{
  capture.disabled=file.disabled=true;
  try{
    const blob=await window.ulemi.capture();
    if(!blob?.size)throw Error(t('没有录制内容','Recording is empty'));
    load(blob,t('屏幕录制 ','Screen recording ')+new Date().toLocaleTimeString());
  }catch(e){notify(e.message);}finally{capture.disabled=file.disabled=false;}
});
const preview=btn(t('预览片段','Preview selection'),async()=>{
  if(!valid())return notify(t('请检查起点和终点。','Check the start and end times.'));
  until=+end.value;source.currentTime=+start.value;
  try{await source.play();}catch(e){notify(e.message);}
});
const result=h('section',{hidden:true});
const cancel=btn(t('取消导出','Cancel export'),()=>stopExport?.());
const render=btn(t('生成片段','Render clip'),async()=>{
  if(!valid())return notify(t('请检查起点和终点。','Check the start and end times.'));
  if(!window.MediaRecorder || !source.captureStream)return notify(t('请使用支持视频录制的 Chromium 浏览器。','Open in a Chromium browser with media recording support.'));
  source.pause();until=null;
  const inputs=[file,start,end,render,preview,capture,...tools.querySelectorAll('button')];
  const begin=+start.value,finish=+end.value;
  for(const control of inputs) control.disabled=true;
  source.controls=false;progress.hidden=cancel.hidden=cancel.disabled=false;progress.value=0;
  result.hidden=true;
  let stream,recorder,clock,canceled=false,error;
  try {
    source.currentTime=begin;
    source.playbackRate=1;
    if(source.seeking)await new Promise((resolve,reject)=>{
      const wait=setTimeout(()=>reject(Error(t('定位失败','Seek timeout'))),6000);
      source.addEventListener('seeked',()=>{clearTimeout(wait);resolve();},{once:true});
    });
    stream=source.captureStream();
    const mimeType=['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(v=>MediaRecorder.isTypeSupported(v));
    if(!mimeType||!stream.getVideoTracks().length)throw Error(t('该格式无法导出','This format cannot be exported'));
    recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2500000});
    const chunks=[];
    let bytes=0;
    recorder.ondataavailable=e=>{
      if((bytes+=e.data.size)>64*1024*1024){
        error=Error(t('请缩短片段到 64 MiB 以内','Shorten your clip to under 64 MiB'));
        if(recorder.state!=='inactive')recorder.stop();
      }else if(e.data.size)chunks.push(e.data);
    };
    const finished=new Promise(resolve=>{recorder.onstop=resolve;});
    recorder.onerror=()=>{error=Error(t('导出失败','Export failed'));};
    stopExport=()=>{canceled=true;if(recorder.state!=='inactive')recorder.stop();};
    recorder.start(500);
    await source.play();
    clock=setInterval(()=>{
      progress.value=(source.currentTime-begin)/(finish-begin);
      if((source.currentTime>=finish||source.ended||source.error)&&recorder.state!=='inactive')recorder.stop();
    },25);
    await finished;
    if(error)throw error;
    if(canceled)return;
    if(!chunks.length)throw Error(t('片段过短','Clip too short'));
    const blob=new Blob(chunks,{type:mimeType.split(';')[0]});
    if(outURL)URL.revokeObjectURL(outURL);
    outURL=URL.createObjectURL(blob);
    result.replaceChildren(h('h2',null,t('成片','Clip')+'  '+(blob.size/1048576).toFixed(2)+' MiB'),
      h('video',{src:outURL,controls:true,playsInline:true}),
      window.ulemi?.videoExport ? btn(t('导出视频','Export video'),()=>{
        parent.postMessage({bridge:'ulemi',action:'exportVideo',blob},'*');
      },'primary') : h('small',null,t('在电脑浏览器打开工作区可下载成片。','Open your workspace in a desktop browser to download a rendered clip.')));
    result.hidden=false;
  }catch(e){notify(e.message);}
  finally{
    clearInterval(clock);stopExport=null;
    if(recorder&&recorder.state!=='inactive')recorder.stop();
    stream?.getTracks().forEach(track=>track.stop());
    source.pause();source.controls=true;
    for(const control of inputs)control.disabled=false;
    cancel.hidden=progress.hidden=true;
  }
},'primary');
cancel.hidden=true;
const mark=(label,input)=>btn(label,()=>{input.value=seconds(source.currentTime);save();});
tools.append(source,h('div',{className:'row'},field(t('起点（秒）','Start (s)'),start),field(t('终点（秒）','End (s)'),end)),
  h('div',{className:'actions'},mark(t('当前位置设为起点','Mark in'),start),mark(t('设为终点','Mark out'),end)),
  h('div',{className:'actions'},preview,render,cancel),progress);
root.append(h('section',null,field(t('视频文件','Video file'),file),window.ulemi?.capture&&capture,status,
  h('small',null,t('工作区只保存剪辑时间和文件名。素材与成片仅在当前页面，关闭前请导出。生成期间请保持窗口可见。','Your workspace saves the filename and cut times. Keep this window visible while rendering. Export before closing.'))),tools,result);
