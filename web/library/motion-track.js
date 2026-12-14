// Median block motion in a downsampled luminance image. Output follows the scene on screen.
const W=160,H=96;
const canvas=h('canvas',{width:W,height:H,hidden:true});
const ctx=canvas.getContext('2d',{willReadFrequently:true});
function frame(image) {
  ctx.drawImage(image,0,0,W,H);
  const rgba=ctx.getImageData(0,0,W,H).data;
  const out=new Uint8Array(W*H);
  for(let i=0;i<out.length;i++)out[i]=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4;
  return out;
}
function estimate(a,b) {
  const votes=[];
  for(let y=20;y<H-16;y+=19)for(let x=20;x<W-16;x+=23){
    const i=y*W+x;
    let lo=255,hi=0;
    for(let j=-5;j<=5;j+=2)for(let k=-5;k<=5;k+=2){
      const n=a[i+j*W+k];lo=Math.min(n,lo);hi=Math.max(n,hi);
    }
    if(hi-lo<25)continue;
    let best=Infinity,next=Infinity,v;
    for(let dy=-10;dy<=10;dy++)for(let dx=-10;dx<=10;dx++){
      let loss=0;
      const offset=dy*W+dx;
      for(let j=-5;j<=5;j+=2)for(let k=-5;k<=5;k+=2){
        const p=i+j*W+k;
        loss+=Math.abs(a[p]-b[p+offset]);
      }
      if(loss<best){next=best;best=loss;v=[dx,dy];}
      else if(loss<next)next=loss;
    }
    if(best<1000&&next>best*1.05)votes.push(v);
  }
  const median=axis=>votes.map(v=>v[axis]).sort((x,y)=>x-y)[Math.floor(votes.length/2)];
  if(votes.length<3)return [0,0,0];
  const x=median(0),y=median(1),inliers=votes.filter(v=>Math.hypot(v[0]-x,v[1]-y)<2).length;
  if(inliers<votes.length/2)return [0,0,0];
  return [x,y,inliers];
}
const file=h('input',{type:'file',multiple:true,accept:'image/*,video/*'});
const fps=h('input',{type:'number',min:1,max:30,step:1,value:10});
const progress=h('progress',{value:0,hidden:true});
const output=h('section',{hidden:true});
const run=btn(t('分析运动','Track motion'),processFiles,'primary');
function render({path,name,width,height}) {
  const xs=path.map(p=>p.x),ys=path.map(p=>p.y);
  const left=Math.min(...xs),top=Math.min(...ys);
  const scale=Math.min(288/Math.max(1,Math.max(...xs)-left),152/Math.max(1,Math.max(...ys)-top));
  const points=path.map(p=>[16+scale*(p.x-left),14+scale*(p.y-top)]);
  const svg=(tag,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
    return node;
  };
  const chart=svg('svg',{class:'track',viewBox:'0 0 320 180','aria-label':t('位移轨迹','Motion path')});
  chart.append(svg('polyline',{points:points.map(v=>v.join(',')).join(' ')}),svg('circle',{cx:points.at(-1)[0],cy:points.at(-1)[1],r:2}));
  const cursor=svg('circle',{r:5});
  chart.append(cursor);
  const seek=h('input',{type:'range',min:0,max:points.length-1,value:0,'aria-label':t('帧','Frame')});
  const pos=h('output');
  seek.oninput=()=>{
    const i=+seek.value,p=path[i];
    cursor.setAttribute('cx',points[i][0]);cursor.setAttribute('cy',points[i][1]);
    pos.textContent=p.time+' s   X '+p.x+' px   Y '+p.y+' px  '+(i&&!p.matches?t('低置信度','Uncertain'):'');
  };
  seek.oninput();
  const csv=['seconds,x_px,y_px,matches',...path.map(p=>[p.time,p.x,p.y,p.matches].join(','))].join('\n');
  output.replaceChildren(h('h2',null,name),h('small',null,width+' × '+height+'   '+path.length+t(' 帧',' frames')+'   '+path.slice(1).filter(p=>!p.matches).length+t(' 帧未匹配',' unmatched')),chart,seek,pos,
    h('div',{className:'actions'},btn('CSV',()=>showText('CSV',csv)),
      btn(t('复制动画关键帧','Copy keyframes'),()=>showText(t('平移关键帧','Translation keyframes'),JSON.stringify(path.map(p=>({offset:p.time/path.at(-1).time,transform:'translate('+p.x+'px,'+p.y+'px)'})),null,2)))));output.hidden=false;
}
function wait(video,event){
  return new Promise((resolve,reject)=>{
    function done(e){
      clearTimeout(timer);
      video.removeEventListener(event,done);video.removeEventListener('error',done);
      if(e?.type===event)resolve();else reject(Error(t('读取视频失败，请尝试其他文件','Video decoding failed. Try a different file.')));
    }
    video.addEventListener(event,done);video.addEventListener('error',done);
    const timer=setTimeout(done,10000);
  });
}
async function processFiles(){
  const files=[...file.files],rate=fps.valueAsNumber;
  if(!fps.checkValidity()||!Number.isInteger(rate))return notify(t('请选择 1 至 30 帧每秒','Choose 1 to 30 fps'));
  if(!files.length)return notify(t('先选择素材','Select media first'));
  const path=[];
  let width,height,prev,dx=0,dy=0,url,video;
  function add(image,index){
    width??=image.videoWidth||image.width;height??=image.videoHeight||image.height;
    if(width!==(image.videoWidth||image.width)||height!==(image.videoHeight||image.height))throw Error(t('图片尺寸须一致','Images must have the same dimensions.'));
    const current=frame(image);
    const [x,y,matches]=prev?estimate(prev,current):[0,0,0];
    prev=current;dx+=x;dy+=y;
    path.push({time:+(index/rate).toFixed(4),x:Math.round(dx*width/W),y:Math.round(dy*height/H),matches});
    progress.value=index+1;
  }
  file.disabled=run.disabled=fps.disabled=true;progress.hidden=false;progress.value=0;
  try{
    if(files.length===1&&files[0].type.startsWith('video/')){
      url=URL.createObjectURL(files[0]);
      video=h('video',{muted:true,playsInline:true,preload:'auto'});
      const loaded=wait(video,'loadeddata');video.src=url;await loaded;
      if(!Number.isFinite(video.duration))throw Error(t('视频时长未知','Unknown video duration'));
      progress.max=Math.min(240,Math.ceil(video.duration*rate));
      for(let i=0;i<progress.max;i++){
        if(i){const ready=wait(video,'seeked');video.currentTime=i/rate;await ready;}
        add(video,i);
      }
    }else{
      if(files.length<2||files.length>240||files.some(x=>!x.type.startsWith('image/')))throw Error(t('选择 2 到 240 张图像，或一段视频','Select 2 to 240 images or one video.'));
      files.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
      progress.max=files.length;
      for(const [i,f] of files.entries()){
        const image=await createImageBitmap(f);
        try{add(image,i);}finally{image.close();}
      }
    }
    if(path.length<2)throw Error(t('素材过短，请提高帧率','Too short. Increase the frame rate.'));
    const data={name:files[0].name,width,height,path};
    write('motion',data);render(data);
  }catch(e){notify(e.message);}
  finally{
    file.disabled=run.disabled=fps.disabled=false;progress.hidden=true;
    if(video){video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
  }
}
root.append(h('section',null,field(t('视频或按文件名排序的图片序列','Video or images in filename order'),file),
  field(t('每秒采样帧数','Frames per second'),fps),run,progress,
  h('small',null,t('估计画面相对首帧的二维位移，向右和向下为正。最多采样前 240 帧，纹理不足或切镜时保留上一帧位置。','Tracks 2D image motion relative to the first frame, positive right and down. Samples up to 240 frames. Weak matches hold the last position.'))),output);
const existing=read('motion',null);
if(existing)render(existing);
