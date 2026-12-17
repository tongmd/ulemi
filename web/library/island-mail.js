const route=read('ride',{best:0});
const scene=canvasScene(route);
const status=h('p',{'aria-live':'polite'});
const retry=btn(t('重新规划','Retry'),()=>start(route.map));
function neighbors(i) {
  return [i-7,i+7,i-1,i+1].filter(n=>n>=0 && n<35 && Math.abs(i%7-n%7)<=1 && !route.blocks.includes(n));
}
function path(a,b) {
  const queue=[[a]],seen=new Set([a]);
  for(const chain of queue) {
    const last=chain.at(-1);
    if(last===b) return chain.slice(1);
    for(const v of neighbors(last)) {
      if(seen.has(v))continue;
      seen.add(v);queue.push([...chain,v]);
    }
  }
  return null;
}
function start(map,persist=true) {
  if(!map) {
    do {
      const [depot,goal,...rest]=shuffle(Array.from({length:34},(_,i)=>i+1));
      map={depot,goal,blocks:rest.slice(0,9)};
      Object.assign(route,map);
    } while(!path(0,map.depot)||!path(map.depot,map.goal)||path(0,map.depot).length+path(map.depot,map.goal).length<11);
  }
  Object.assign(route,map,{map,time:0,player:0,loaded:false,steps:0,finished:false});
  route.limit=path(0,map.depot).length+path(map.depot,map.goal).length+3;
  update(persist);
}
function update(persist=true) {
  let text=route.loaded?t('邮包已取，前往收件人。','Parcel collected. Ride to the recipient.'):t('先到邮局领取邮包。','Visit the post office first.');
  if(route.loaded && route.player===route.goal) {
    if(!route.finished) {route.finished=true;route.best++;}
    text=t('邮件送达！','Delivered!');
  } else if(route.steps>=route.limit) {
    route.finished=true;
    text=t('体力耗尽。试试另一条路线。','Out of energy. Try another path.');
  }
  status.textContent=text;
  tally(t('已送达 ','Delivered ')+route.best,t('剩余步数 ','Moves left ')+(route.limit-route.steps));
  if(persist) write('ride',route);
  scene.draw();
}
function move(index) {
  if(route.finished||!neighbors(route.player).includes(index))return;
  route.player=index;route.steps++;route.time+=.25;
  if(index===route.depot) route.loaded=true;
  update();
}
scene.canvas.onpointerdown=e=>{
  const {x,y}=scene.coords(e);
  move(clamp(Math.floor((y-5)/50),0,4)*7+clamp(Math.floor((x-5)/50),0,6));
};
const dirs=[['←',-1,'ArrowLeft'],['↑',-7,'ArrowUp'],['↓',7,'ArrowDown'],['→',1,'ArrowRight']];
hotkeys(Object.fromEntries(dirs.map(([,d,k])=>[k,()=>move(route.player+d)])));
// Two devices opening a new game share the first route without racing to save it.
if(route.map) update(false);
else start({depot:6,goal:28,blocks:[9,10,11,12,15,22,23,24,32]},false);
root.append(score,scene.canvas,keys(...dirs.map(([k,d])=>btn(k,()=>move(route.player+d)))),status,
  h('small',null,t('点相邻格或用方向键骑行。','Ride with the arrow keys or tap a neighboring square.')),
  group('row',retry,btn(t('新路线','New route'),()=>start(),'primary')));

// Canvas scene
function paint(c, s) {
    const t = s.time || 0, blocks = new Set(s.blocks || []), T = Math.PI * 2;
  const pos = i => [30 + 50 * ((i | 0) % 7), 30 + 50 * (((i | 0) / 7) | 0)];
  const box = (x, y, w, h, r, f, st, lw) => {
    const k = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + k, y); c.arcTo(x + w, y, x + w, y + h, k); c.arcTo(x + w, y + h, x, y + h, k);
    c.arcTo(x, y + h, x, y, k); c.arcTo(x, y, x + w, y, k); c.closePath();
    if (f) { c.fillStyle = f; c.fill(); }
    if (st) { c.strokeStyle = st; c.lineWidth = lw || 1; c.stroke(); }
  };
  const circ = (x, y, r, f) => { c.fillStyle = f; c.beginPath(); c.arc(x, y, r, 0, T); c.fill(); };
  const ell = (x, y, rx, ry, rot, f) => { c.fillStyle = f; c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, T); c.fill(); };
  c.save();
  const sea = c.createLinearGradient(0, 0, 0, 260);
  sea.addColorStop(0, '#5CB7C9'); sea.addColorStop(.55, '#429AB3'); sea.addColorStop(1, '#317E9B');
  c.fillStyle = sea; c.fillRect(0, 0, 360, 260);
  const wv = Math.sin(t * 2.1) * 1.4;
  box(2.5, 2.5, 355, 255, 20, 'rgba(156,230,236,.38)');
  box(5 - wv * .4, 5 - wv * .4, 350 + wv * .8, 250 + wv * .8, 17, 0, 'rgba(255,255,255,.58)', 1.6);
  box(6, 6, 348, 248, 15, '#E8D5A7'); box(8, 8, 344, 244, 13, '#BDD89A');
  // 7x5 grid: sunlit coastal stone roads & natural obstacles
  for (let i = 0; i < 35; i++) {
    const col = i % 7, row = (i / 7) | 0, cx = 30 + 50 * col, cy = 30 + 50 * row;
    const edge = !col || col === 6 || !row || row === 4;
    if (!blocks.has(i)) {
      box(cx - 22, cy - 20, 44, 44, 8, 'rgba(92,112,70,.24)');
      box(cx - 22, cy - 22, 44, 44, 8, (col + row) % 2 ? '#F6F0E3' : '#EFE7D6', 'rgba(130,114,86,.34)', 1);
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(cx - 15, cy - 20.5, 30, 1.5);
      if ((i * 13) % 5 === 0) { c.fillStyle = 'rgba(148,132,104,.22)'; c.fillRect(cx - 12, cy + 9, 5, 2.5); c.fillRect(cx + 8, cy - 11, 4, 2); }
    } else if (edge && (i * 7 + 3) % 3 === 0) {
      box(cx - 22, cy - 22, 44, 44, 10, '#4CA4B8', 'rgba(255,255,255,.52)', 1.4);
      c.beginPath(); c.arc(cx, cy, 13 + Math.sin(t * 2.5 + i) * 1.4, 0, T);
      c.strokeStyle = 'rgba(218,248,252,.45)'; c.lineWidth = 1.2; c.stroke();
      ell(cx - 6, cy + 3, 9, 6.5, -.2, '#7C8D94'); ell(cx - 7.5, cy + 1, 5.5, 3.5, -.2, '#AAB8BE');
      ell(cx + 8, cy - 5, 6.5, 5, .3, '#6D7E85'); ell(cx + 7, cy - 6.5, 3.5, 2.4, .3, '#9EADB3');
    } else if ((i * 5 + 1) % 4 === 0) {
      box(cx - 22, cy - 22, 44, 44, 8, '#84B476', 'rgba(54,96,52,.38)', 1);
      box(cx - 15, cy - 10, 30, 26, 4, 'rgba(32,58,34,.22)'); box(cx - 15, cy - 12, 28, 24, 3, '#FBF4E7');
      c.fillStyle = '#D96B4B'; c.beginPath(); c.moveTo(cx - 17, cy - 2); c.lineTo(cx - 1, cy - 16); c.lineTo(cx + 15, cy - 2); c.closePath(); c.fill();
      c.fillStyle = '#BE5337'; c.fillRect(cx - 15, cy - 3, 28, 5); c.fillStyle = '#734B3A'; c.fillRect(cx - 4, cy + 4, 6, 8);
      circ(cx + 13, cy + 9, 6, '#4B8E5B'); circ(cx + 12, cy + 7.5, 3.2, '#82BC6F');
    } else {
      const sw = Math.sin(t * 1.9 + i) * .8;
      box(cx - 22, cy - 22, 44, 44, 8, '#7EAF72', 'rgba(48,92,48,.38)', 1);
      ell(cx + 1, cy + 7, 16, 11, 0, 'rgba(28,58,34,.22)');
      for (const [ox, oy, rad, dk, lt] of [[-9, 3, 10, '#2F6C4C', '#569A61'], [9, 4, 9, '#357451', '#65AA69'], [0, -7, 11.5, '#3C7E55', '#88C26E']]) {
        circ(cx + ox + sw, cy + oy, rad, dk); circ(cx + ox - 2 + sw, cy + oy - 2.4, rad * .64, lt);
      }
      circ(cx - 6 + sw, cy - 8, 1.8, '#F9D366'); circ(cx + 7 + sw, cy + 1, 1.6, '#F9D366');
    }
  }
  // Active target beacon: depot before pickup, goal after pickup
  const [tx, ty] = pos(s.loaded ? s.goal : s.depot), pulse = (t * .85) % 1;
  const col = s.loaded ? '236,96,68' : '240,164,42';
  box(tx - 22, ty - 22, 44, 44, 8, `rgba(${col},${.15 + .07 * Math.sin(t * 4)})`, `rgba(${col},.88)`, 2);
  c.beginPath(); c.arc(tx, ty, 16 + pulse * 13, 0, T);
  c.strokeStyle = `rgba(${col},${(1 - pulse) * .85})`; c.lineWidth = 2.2; c.stroke();
  // Depot (coastal post office)
  const [dx, dy] = pos(s.depot);
  box(dx - 16, dy - 10, 32, 24, 4, 'rgba(28,50,62,.2)'); box(dx - 15, dy - 12, 30, 22, 4, '#FFF9EE');
  box(dx - 17, dy - 16, 34, 15, 5, '#2A6B8F'); box(dx - 15, dy - 15, 30, 7, 3, '#3E88AF');
  c.fillStyle = '#FFFDF7'; c.fillRect(dx - 7, dy - 13, 14, 9);
  c.strokeStyle = '#D94E3B'; c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(dx - 7, dy - 13); c.lineTo(dx, dy - 8); c.lineTo(dx + 7, dy - 13); c.stroke();
  box(dx + 11, dy + 1, 5.5, 9, 2, '#D94E3B');
  // Goal (waiting coastal recipient)
  const [gx, gy] = pos(s.goal);
  box(gx - 15, gy - 15, 30, 9, 3, '#E56950');
  c.fillStyle = '#FFF7EA'; for (let k = -10; k <= 10; k += 10) c.fillRect(gx + k - 2.5, gy - 15, 5, 9);
  ell(gx, gy + 11, 10, 4.5, 0, 'rgba(32,48,42,.18)'); box(gx - 7, gy + 1, 14, 10, 5, '#3E8E7E');
  circ(gx, gy - 2, 6, '#F6CBA5'); c.fillStyle = '#4A3631'; c.beginPath(); c.arc(gx, gy - 4, 6, Math.PI, T); c.fill();
  if (s.loaded) {
    c.strokeStyle = '#F6CBA5'; c.lineWidth = 2.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(gx + 6, gy + 4); c.lineTo(gx + 12, gy - 2 + Math.sin(t * 8) * 2.5); c.stroke();
  }
  const by = Math.max(8, ty - 20) - Math.abs(Math.sin(t * 4.2)) * 3;
  c.fillStyle = s.loaded ? '#E85A40' : '#EE9E24';
  c.beginPath(); c.moveTo(tx, by + 6); c.lineTo(tx - 5.5, by - 2); c.lineTo(tx + 5.5, by - 2); c.closePath(); c.fill();
  // Player (bicycle courier)
  let [px, py] = pos(s.player), bob = Math.sin(t * 6.5) * .9;
  py += 1.5;
  if (s.player === s.depot || s.player === s.goal) { px += 5; py += 5; }
  ell(px, py + 11, 15, 5.5, 0, 'rgba(26,42,38,.24)');
  for (const wx of [-9, 9]) {
    c.strokeStyle = '#253137'; c.lineWidth = 2.6; c.beginPath(); c.arc(px + wx, py + 6 + bob * .4, 5.2, 0, T); c.stroke();
    circ(px + wx, py + 6 + bob * .4, 1.5, '#DCE6E9');
  }
  c.strokeStyle = '#DF4F3E'; c.lineWidth = 2.2; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(px - 9, py + 6); c.lineTo(px - 1, py + 5); c.lineTo(px + 6, py - 2); c.lineTo(px + 9, py + 6);
  c.moveTo(px - 2, py - 2); c.lineTo(px + 6, py - 2); c.stroke();
  box(px + 6, py - 6 + bob * .5, 8, 6.5, 2, '#D5984C');
  if (s.loaded) {
    box(px + 6.5, py - 10 + bob * .5, 8.5, 6, 1.5, '#FFFDF7', '#DF4F3E', 1.2);
    c.beginPath(); c.moveTo(px + 7, py - 10 + bob * .5); c.lineTo(px + 10.7, py - 6.8 + bob * .5); c.lineTo(px + 14.5, py - 10 + bob * .5); c.stroke();
  }
  box(px - 6, py - 6 + bob, 11, 10, 4, '#285A6A'); ell(px - .5, py - 9 + bob, 7.5, 4.5, -.1, '#FAF0D6');
  c.fillStyle = '#DF4F3E'; c.fillRect(px - 4.5, py - 10.5 + bob, 8, 2);
  c.restore();
}
