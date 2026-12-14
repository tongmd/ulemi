const layouts=[
  [[0,0,1,1],[1,1,0,0],[],[]],
  [[0,1,2,2],[1,1,2,0],[2,0,0,1],[]],
  [[0,2,1,1],[2,0,0,0],[1,2,1,2],[]],
  [[1,0,2,0],[2,1,2,1],[0,2,1,0],[]],
  [[0,0,1,0],[1,2,1,2],[2,1,2,0],[]]
];
const yard=read('dock',{level:0,best:[]});
const scene=canvasScene(yard);
const status=h('p',{'aria-live':'polite'});
const back=btn(t('撤销','Undo'),()=>{
  const [from,to]=yard.history.pop();
  yard.stacks[from].push(yard.stacks[to].pop());yard.selected=-1;
  refresh();store();
});
const more=btn(t('下一关','Next'),()=>{yard.level=(yard.level+1)%layouts.length;reset();store();},'primary');
function reset() {
  yard.stacks=layouts[yard.level].map(a=>a.slice());
  yard.selected=-1;yard.history=[];
  refresh();
}
function store() { write('dock',yard); }
function refresh() {
  const solved=yard.stacks.every(col=>!col.length || (col.length===4 && col.every(n=>n===col[0])));
  if(solved) yard.best[yard.level]=Math.min(yard.best[yard.level]||Infinity,yard.history.length);
  tally(t('关卡 ','Level ')+(yard.level+1),t('步数 ','Moves ')+yard.history.length,t('最佳 ','Best ')+(yard.best[yard.level]||'—'));
  status.textContent=solved?t('装船完成！','Sorted and ready!'):t('选择一列，再点目标列。只可放在同类箱上或空位。','Pick a stack, then a destination. Stack matching cargo together or use a free space.');
  back.disabled=!yard.history.length;
  more.hidden=!solved;
  scene.draw();
}
function pick(index) {
  if(!more.hidden) return;
  const from=yard.selected;
  const col=yard.stacks[index];
  if(from===index) yard.selected=-1;
  else if(from<0) {
    if(!col.length) return;
    yard.selected=index;
  } else {
    if(col.length===4 || col.length && col.at(-1)!==yard.stacks[from].at(-1)) {
      yard.selected=index;
      scene.draw();
      return;
    }
    col.push(yard.stacks[from].pop());
    yard.history.push([from,index]);
    yard.selected=-1;
    refresh();store();
    return;
  }
  scene.draw();
}
scene.canvas.onpointerdown=e=>pick(clamp(Math.floor(scene.coords(e).x/90),0,3));
if(yard.stacks) refresh(); else reset();
root.append(score,scene.canvas,keys(...[1,2,3,4].map(n=>btn(String(n),()=>pick(n-1)))),status,
  group('row',back,btn(t('重新排列','Restart level'),()=>{reset();store();}),more));

// Canvas scene
function paint(c, s) {
  c.save();
  const W = 360, H = 260, TAU = 6.2832, BAYS = [45, 135, 225, 315];
  const stacks = (s && Array.isArray(s.stacks)) ? s.stacks : [[], [], [], []];
  const sel = (s && typeof s.selected === 'number') ? s.selected : -1;
  const grad = (y0, y1, st) => { const g = c.createLinearGradient(0, y0, 0, y1); st.forEach(([k, v]) => g.addColorStop(k, v)); return g; };
  const poly = (pts, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fill(); };
  const dot = (x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };

  // Deep ocean backdrop, rhythmic swells & hull wake
  c.fillStyle = grad(0, H, [[0, '#0C354D'], [0.55, '#155470'], [1, '#1E6C84']]); c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(155,228,242,0.16)'; c.lineWidth = 1.6;
  for (let row = 0; row < 6; row++) {
    const wy = row < 3 ? 12 + row * 14 : 242 + (row - 3) * 8; c.beginPath();
    for (let x = 0; x <= W; x += 24) { const y = wy + Math.sin(x * 0.055 + row * 1.7) * 2.4; if (x === 0) c.moveTo(x, y); else c.lineTo(x, y); }
    c.stroke();
  }
  c.fillStyle = 'rgba(226,247,255,0.22)';
  for (let i = 0; i < 6; i++) { c.fillRect(16 + i * 58, 43 + (i & 1) * 2, 28, 2); c.fillRect(28 + i * 56, 236 + (i & 1) * 2, 32, 2.5); }
  c.fillStyle = 'rgba(6,22,34,0.42)'; c.fillRect(0, 234, W, 9);

  // Cargo ship bulwark, weathered steel deck, bollards & red-oxide hull
  c.fillStyle = '#1B3040'; c.fillRect(0, 46, W, 11); c.fillStyle = '#C9D8E0'; c.fillRect(0, 46, W, 2.5);
  c.fillStyle = grad(57, 214, [[0, '#44545F'], [0.5, '#3A4953'], [1, '#313F48']]); c.fillRect(0, 57, W, 157);
  c.fillStyle = 'rgba(16,26,34,0.26)'; for (const dx of [90, 180, 270]) c.fillRect(dx - 0.75, 57, 1.5, 157);
  c.fillStyle = 'rgba(255,255,255,0.06)'; for (let y = 84; y < 208; y += 30) c.fillRect(0, y, W, 1);
  for (const bx of [10, 90, 180, 270, 350]) { dot(bx, 52, 3.2, '#12212C'); dot(bx, 51.5, 1.5, '#E5B94E'); }
  c.fillStyle = '#7E93A1'; c.fillRect(0, 212, W, 3); c.fillStyle = '#1B3040'; c.fillRect(0, 215, W, 10);
  c.fillStyle = '#B33D2E'; c.fillRect(0, 225, W, 8); c.fillStyle = '#EBF5FA'; c.fillRect(0, 233, W, 2);
  c.fillStyle = 'rgba(255,255,255,0.12)'; for (let x = 18; x < W; x += 45) c.fillRect(x, 217, 10, 3);

  // Four loading bay pads (clear empty slot reticle + active bay glow)
  for (let i = 0; i < 4; i++) {
    const cx = BAYS[i], active = i === sel, st = stacks[i] || [];
    if (active) { c.fillStyle = grad(57, 208, [[0, 'rgba(255,227,110,0.04)'], [1, 'rgba(255,227,110,0.16)']]); c.fillRect(cx - 41, 57, 82, 151); }
    c.fillStyle = '#23313B'; c.fillRect(cx - 35, 186, 70, 21);
    c.strokeStyle = active ? '#FFE46E' : '#C9A954'; c.lineWidth = active ? 2.2 : 1.6; c.beginPath();
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x0 = cx + sx * 35, y0 = 196.5 + sy * 10.5;
      c.moveTo(x0, y0 - sy * 6); c.lineTo(x0, y0); c.lineTo(x0 - sx * 8, y0);
    }
    c.stroke();
    for (const sx of [-28, 28]) for (const sy of [190, 203]) dot(cx + sx, sy, 2, '#121C24');
    if (st.length === 0) {
      c.strokeStyle = active ? 'rgba(255,228,110,0.68)' : 'rgba(201,169,84,0.4)'; c.lineWidth = 1.4; c.beginPath();
      c.arc(cx, 196.5, 6.5, 0, TAU); c.moveTo(cx - 10, 196.5); c.lineTo(cx + 10, 196.5); c.moveTo(cx, 190); c.lineTo(cx, 203); c.stroke();
    }
  }

  // 2.5D corrugated containers (3 distinct color + geometric symbol triads)
  const PAL = [
    { f: '#D94B3B', t: '#F27563', r: '#A12D21', h: '#FFA091', sym: '#FFF7EB' },
    { f: '#237CC0', t: '#52A9E8', r: '#165385', h: '#8FD4FF', sym: '#F2FAFF' },
    { f: '#E5A224', t: '#F8CA57', r: '#A86C0E', h: '#FFE599', sym: '#1A2C3B' }
  ];
  const drawBox = (cx, by, kind, lifted) => {
    const p = PAL[((kind % 3) + 3) % 3], hw = 33, bh = 25, td = 11, fy = by - bh, ry = fy - td;
    if (!lifted) { c.fillStyle = 'rgba(10,17,24,0.34)'; c.fillRect(cx - hw + 2, by, hw * 2 - 1, 3.5); }
    poly([cx - hw + 3, ry, cx + hw - 3, ry, cx + hw, fy, cx - hw, fy], p.t);
    c.fillStyle = p.f; c.fillRect(cx - hw, fy, hw * 2, bh);
    c.fillStyle = p.r; for (let x = cx - 24; x <= cx + 24; x += 8) c.fillRect(x, fy + 2, 2.2, bh - 4);
    c.fillStyle = p.h; c.fillRect(cx - hw, fy, hw * 2, 1.5);
    c.fillStyle = '#1D2933'; for (const dx of [-hw, hw - 4]) for (const dy of [fy, by - 4]) c.fillRect(cx + dx, dy, 4, 4);
    if (lifted) {
      c.strokeStyle = 'rgba(255,232,120,0.85)'; c.lineWidth = 2; c.beginPath();
      c.moveTo(cx - hw + 2, ry - 1); c.lineTo(cx + hw - 2, ry - 1); c.lineTo(cx + hw + 1, fy); c.lineTo(cx + hw + 1, by + 1); c.lineTo(cx - hw - 1, by + 1); c.lineTo(cx - hw - 1, fy); c.closePath(); c.stroke();
    }
    const sy = fy + bh * 0.52;
    if (kind === 0) { c.strokeStyle = p.sym; c.lineWidth = 2.6; c.beginPath(); c.arc(cx, sy, 6.2, 0, TAU); c.stroke(); dot(cx, ry + td * 0.5, 2.4, p.sym); }
    else if (kind === 1) { poly([cx, sy - 6.6, cx + 7.2, sy + 5.6, cx - 7.2, sy + 5.6], p.sym); c.fillStyle = p.sym; c.fillRect(cx - 6, ry + td * 0.4, 12, 2.2); }
    else { poly([cx, sy - 7, cx + 7, sy, cx, sy + 7, cx - 7, sy], p.sym); poly([cx, ry + 2.5, cx + 5, ry + 5.5, cx, ry + 8.5, cx - 5, ry + 5.5], p.sym); }
  };
  for (let i = 0; i < 4; i++) {
    const cx = BAYS[i], st = stacks[i] || [];
    for (let k = 0; k < st.length; k++) {
      const restBy = 204 - k * 25;
      if (i === sel && k === st.length - 1) {
        const liftBy = restBy - 28, roofY = liftBy - 36;
        c.fillStyle = 'rgba(10,17,24,0.42)'; c.beginPath(); c.ellipse(cx, restBy - 5, 27, 5, 0, 0, TAU); c.fill();
        c.strokeStyle = '#C9D8E2'; c.lineWidth = 1.6; c.beginPath();
        c.moveTo(cx - 19, 0); c.lineTo(cx - 19, roofY + 3); c.moveTo(cx + 19, 0); c.lineTo(cx + 19, roofY + 3); c.stroke();
        c.fillStyle = '#222F3A'; c.fillRect(cx - 28, roofY - 2, 56, 5);
        c.fillStyle = '#F5C445'; c.fillRect(cx - 28, roofY - 2, 8, 7); c.fillRect(cx + 20, roofY - 2, 8, 7);
        drawBox(cx, liftBy, st[k], true);
      } else drawBox(cx, restBy, st[k], false);
    }
  }
  c.restore();
}
