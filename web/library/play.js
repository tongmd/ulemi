const group=(className,...nodes)=>h('div',{className},...nodes);
const keys=(...buttons)=>group('play-keys',...buttons);
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
const score=group('play-score');
function tally(...entries) {
  if(entries.length!==score.children.length) {
    score.replaceChildren(...entries.map(v=>h('span',null,v)));
  } else entries.forEach((value,i)=>{
    const node=score.children[i];
    if(node.textContent!==value)node.textContent=value;
  });
}
function shuffle(items) {
  const out=items.slice();
  for(let i=out.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1));
    [out[i],out[j]]=[out[j],out[i]];
  }
  return out;
}
function canvasScene(state) {
  const canvas=h('canvas',{className:'play-scene',width:720,height:520,'aria-label':document.title});
  const c=canvas.getContext('2d');
  c.scale(2,2);
  function draw() {
    c.save();
    paint(c,state);
    c.restore();
  }
  function coords(ev) {
    const r=canvas.getBoundingClientRect();
    return {x:(ev.clientX-r.left)*360/r.width,y:(ev.clientY-r.top)*260/r.height};
  }
  return {canvas,draw,coords};
}
function hotkeys(bindings) {
  addEventListener('keydown',e=>{
    if(e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,select,button') || document.querySelector('dialog[open]')) return;
    const action=Object.hasOwn(bindings,e.code) && bindings[e.code];
    if(action) {e.preventDefault();action();}
  });
}
// Only run frames during a round. Leaving the page freezes the clock.
function round(state,scene,step,reset,begin=()=>{}) {
  const best=read('scores',{best:0});
  let playing=false,last,frame,ended=false;
  const control=btn(t('开始','Start'),toggle,'primary');
  const status=h('p',{'aria-live':'polite'});
  function saveBest() {
    if(state.score>best.best) {
      best.best=state.score;
      write('scores',best);
    }
    window.ulemi?.setContext({score:state.score,best:best.best});
  }
  function tick(now) {
    if (!playing) return;
    const dt=Math.min(.06,(now-last)/1000);
    last=now;
    const result=step(dt);
    scene.draw();
    tally(t('得分 ','Score ')+state.score,t('最佳 ','Best ')+Math.max(best.best,state.score),state.extra);
    if (result) {
      playing=false;ended=true;
      saveBest();
      status.textContent=result;
      control.textContent=t('再来一次','Replay');
    } else frame=requestAnimationFrame(tick);
  }
  function pause() {
    if (!playing) return;
    playing=false;
    cancelAnimationFrame(frame);
    control.textContent=t('继续','Resume');
    saveBest();
  }
  function toggle() {
    if(playing) return pause();
    if(ended) {reset();ended=false;}
    begin();
    playing=true;
    last=performance.now();
    control.blur();
    control.textContent=t('暂停','Pause');
    status.textContent='';
    frame=requestAnimationFrame(tick);
  }
  addEventListener('blur',pause);
  addEventListener('pagehide',pause);
  document.addEventListener('visibilitychange',()=>{if(document.hidden) pause();});
  reset();
  scene.draw();
  tally(t('得分 ','Score ')+state.score,t('最佳 ','Best ')+best.best,state.extra);
  return {control,status,toggle,active:()=>playing};
}
// The pine and journal share a gesture model. Commit changes on release.
function stickerPage(initial,names,pine=false) {
  const state=read('page',{pieces:initial,paper:0,night:true});
  state.selected=-1;
  state.time=0;
  const scene=canvasScene(state),pointers=new Map();
  const current=()=>state.pieces[state.selected];
  const snapshot=()=>JSON.stringify({pieces:state.pieces,paper:state.paper,night:state.night});
  const history=[];
  let prior=snapshot(),start;
  const tools=keys(
    btn('−',()=>resize(-5)),btn('+',()=>resize(5)),
    btn(t('旋转','Rotate'),()=>{current().turn+=Math.PI/8;commit();}),
    btn(t('移除','Remove'),()=>{state.pieces.splice(state.selected,1);state.selected=-1;commit();})
  );
  const undo=btn(t('撤销','Undo'),()=>{
    prior=history.pop();
    Object.assign(state,JSON.parse(prior),{selected:-1});
    write('page',JSON.parse(prior));draw();
  });
  function resize(n) {
    current().size=clamp(current().size+n,20,92);commit();
  }
  function draw() {
    tools.hidden=!current();undo.disabled=!history.length;
    scene.draw();
  }
  function commit() {
    pointers.clear();
    const next=snapshot();
    if(next!==prior) {
      history.push(prior);
      if(history.length>30) history.shift();
      prior=next;write('page',JSON.parse(next));
    }
    draw();
  }
  function add(kind,text) {
    const n=state.pieces.length;
    if(n>=80) return notify(t('画面已满，请先移除一项。','Remove a piece to make room.'));
    state.pieces.push({kind,text,x:130+(n*31)%100,y:90+(n*17)%88,size:pine?32:50,turn:0});
    state.selected=n;commit();
  }
  const dist=()=>{
    const [a,b]=pointers.values();
    return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
  };
  scene.canvas.onpointerdown=e=>{
    if(pointers.size>=2) return;
    const p=scene.coords(e);
    if(!pointers.size) {
      state.selected=state.pieces.findLastIndex(item=>
        Math.abs(p.x-item.x)<item.size*(item.text?1.5:.58)&&Math.abs(p.y-item.y)<item.size*.6);
      draw();
      if(!current()) return;
      start={x:current().x-p.x,y:current().y-p.y};
    }
    scene.canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,p);
    if(pointers.size===2)start.ratio=current().size/dist();
  };
  scene.canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId)||!current())return;
    const p=scene.coords(e);
    pointers.set(e.pointerId,p);
    if(pointers.size===2) current().size=clamp(start.ratio*dist(),20,92);
    else {
      current().x=clamp(p.x+start.x,10,350);
      current().y=clamp(p.y+start.y,10,250);
    }
    scene.draw();
  };
  scene.canvas.onlostpointercapture=e=>{
    if(!pointers.delete(e.pointerId)||!current())return;
    if(pointers.size) {
      const p=pointers.values().next().value;
      start={x:current().x-p.x,y:current().y-p.y};
    } else commit();
  };
  const palette=group('play-choices',...names.map((name,i)=>btn(name,()=>add(i))));
  const backdrop=btn(pine?t('切换昼夜','Day or night'):t('更换纸张','Change paper'),()=>{
    if(pine)state.night=!state.night;
    else state.paper=(state.paper+1)%3;
    commit();
  });
  root.append(scene.canvas,tools,palette);
  if(!pine) {
    const text=h('input',{maxLength:12,placeholder:t('写几个字','A short message')});
    root.append(group('row',text,btn(t('添加文字','Add text'),()=>{
      if(text.value.trim()) {add(0,text.value.trim());text.value='';}
    })));
  }
  root.append(group('row',backdrop,undo,btn(t('清空','Clear'),()=>{state.pieces=[];state.selected=-1;commit();})),
    h('small',null,t('拖动摆放，双指缩放。每次松手自动保存。','Drag to arrange, pinch to resize. Changes save on release.')));
  draw();
  if(pine && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let last=0;
    function animate(now) {
      if(now-last>65) {last=now;state.time=now/1000;scene.draw();}
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }
}
