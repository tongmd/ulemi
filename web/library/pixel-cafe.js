const saved=read('arcade',{best:[0,0,0]});
const game={mode:0,lit:[],lost:-1,time:0};
const scene=canvasScene(game);
const choose=h('select',null,...[t('闪光记忆','Recall'),t('反应挑战','Quick tap'),t('熄灯谜题','Lights off')].map((s,i)=>new Option(s,i)));
const info=h('p',{'aria-live':'polite'});
const startButton=btn(t('开始','Start'),start,'primary');
let playing=false,points=0,sequence,index,timeout,blinking,expires;
function update() {
  game.time=performance.now()/1000;
  tally(game.mode===2?t('步数 ','Moves ')+points:t('得分 ','Score ')+points,t('最佳 ','Best ')+(saved.best[game.mode]||'—'));
  scene.draw();
}
function toggle(i) {
  for(const n of [i,i+1,i-1,i+3,i-3]) {
    if(n>=0&&n<9&&Math.abs(n%3-i%3)<2)
      game.lit=game.lit.includes(n)?game.lit.filter(j=>j!==n):game.lit.concat(n);
  }
}
function preview() {
  clearTimeout(timeout);playing=false;points=0;
  game.lost=-1;game.lit=[[2,4,6],[2],[0,2,3,5,7]][game.mode];
  info.textContent=[
    t('看完闪灯，按相同顺序点击。','Watch the lights, then repeat the sequence.'),
    t('15 秒，连续点击亮起的方块。','Tap the bright squares for 15 seconds.'),
    t('点一下翻转自己和相邻的灯，全部熄灭即可。','Each tap switches that light and its neighbors. Turn off every light.')
  ][game.mode];
  startButton.textContent=t('开始','Start');
  update();
}
function finish(text,save=true) {
  clearTimeout(timeout);
  playing=false;
  if(save) {
    const i=game.mode;
    saved.best[i]=i===2?Math.min(saved.best[i]||Infinity,points):Math.max(saved.best[i],points);
    write('arcade',saved);
  }
  startButton.textContent=t('再来一次','Play again');
  info.textContent=text;
  update();
}
function recall() {
  blinking=true;index=0;
  info.textContent=t('记住顺序','Watch closely');
  sequence.push(Math.floor(Math.random()*9));
  game.lit=[];
  function flash() {
    if(index===sequence.length) {
      blinking=false;index=0;
      info.textContent=t('轮到你了','Your turn');return;
    }
    game.lit=[sequence[index++]];update();
    timeout=setTimeout(()=>{game.lit=[];update();timeout=setTimeout(flash,190);},460);
  }
  timeout=setTimeout(flash,380);
}
function countdown() {
  const left=Math.ceil((expires-performance.now())/1000);
  if(left<=0) return finish(t('时间到！','Time!'));
  info.textContent=left+t(' 秒',' s');
  timeout=setTimeout(countdown,100);
}
function start() {
  preview();playing=true;blinking=false;
  startButton.textContent=t('重开','Restart');
  if(game.mode===0) {sequence=[];recall();}
  if(game.mode===1) {game.lit=[Math.floor(Math.random()*9)];expires=performance.now()+15000;countdown();}
  if(game.mode===2) {
    game.lit=[];
    for(const n of shuffle([0,1,2,3,4,5,6,7,8]).slice(0,5))toggle(n);
  }
  update();
}
function tap(i) {
  if(!playing||blinking||i<0||i>8)return;
  if(game.mode===2) {
    toggle(i);points++;
    if(!game.lit.length)return finish(t('全部熄灭！','Lights out!'));
  } else if(game.mode===1) {
    if(performance.now()>=expires)return finish(t('时间到！','Time!'));
    if(game.lit[0]===i){points++;game.lit=[(i+1+Math.floor(Math.random()*8))%9];}
    else points=Math.max(0,points-1);
  } else {
    if(sequence[index++]!==i) {
      game.lost=i;game.lit=[sequence[index-1]];return finish(t('看亮起的正确位置','The lit square was next'));
    }
    game.lit=[i];blinking=true;
    timeout=setTimeout(()=>{
      game.lit=[];blinking=false;
      if(index===sequence.length){points++;recall();}
      update();
    },130);
  }
  update();
}
choose.onchange=()=>{game.mode=Number(choose.value);preview();};
scene.canvas.onpointerdown=e=>{
  const {x,y}=scene.coords(e);
  if(x>=60&&x<300&&y>=10&&y<250)tap(Math.floor((x-60)/80)+3*Math.floor((y-10)/80));
};
hotkeys(Object.fromEntries(Array.from({length:9},(_,i)=>['Digit'+(i+1),()=>tap(i)])));
root.append(choose,score,scene.canvas,info,startButton);
preview();

// Canvas scene
function paint(c, s) {
    const mode = s.mode === 1 || s.mode === 2 ? s.mode : 0, lit = new Set(s.lit || []);
  const lost = s.lost == null ? -1 : s.lost, t = s.time || 0, tick = Math.floor(t * 4);
  const pals = [
    ['#FFCA52', '#FFF1AE', '#D18224', '#6E3B10'],
    ['#48DC9C', '#C0FFE3', '#1E9B67', '#0E4E34'],
    ['#A88AFF', '#E4D8FF', '#6C4BC4', '#331F6B']
  ], pal = pals[mode];
  const px = (x, y, w, h, f) => { c.fillStyle = f; c.fillRect(x, y, w, h); };
  const spr = (ox, oy, u, rows, map) => {
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
      const col = map[rows[y][x]]; if (col) px(ox + x * u, oy + y * u, u, u, col);
    }
  };
  c.save();
  // Warm retro espresso-wood arcade cabinet
  px(0, 0, 360, 260, '#2B1F23');
  px(6, 12, 48, 236, '#38292E'); px(306, 12, 48, 236, '#38292E');
  px(6, 12, 48, 2, '#523C43'); px(306, 12, 48, 2, '#523C43');
  px(6, 246, 48, 2, '#1E1518'); px(306, 246, 48, 2, '#1E1518');
  for (let x = 0; x < 360; x += 12) { const f = (x / 12) % 2 ? '#C85B48' : '#F2DFC4'; px(x, 0, 12, 6, f); px(x, 254, 12, 6, f); }
  px(0, 6, 360, 2, '#7D5844'); px(0, 252, 360, 2, '#7D5844');
  // Central recessed 3x3 playfield tray & side cafe awnings
  px(58, 8, 244, 244, '#6A4D48'); px(60, 10, 242, 242, '#1B1316');
  px(60, 10, 240, 240, '#21171B'); px(62, 12, 236, 236, '#181114');
  for (const ax of [10, 310]) {
    for (let k = 0; k < 5; k++) { const f = k % 2 ? '#F6E7CF' : '#D95D48'; px(ax + k * 8, 20, 8, 14, f); px(ax + k * 8 + 2, 34, 4, 4, f); }
    px(ax, 18, 40, 2, '#8F3E32');
  }
  // Left side: 3 mode jewel LEDs + steaming pixel espresso cup
  px(18, 66, 24, 92, '#241A1E'); px(20, 68, 20, 88, '#2F2227');
  for (let m = 0; m < 3; m++) {
    const ly = 76 + m * 28, on = m === mode, p = pals[m];
    px(22, ly, 16, 16, '#140E11'); px(24, ly + 2, 12, 12, on ? p[0] : '#413238');
    px(26, ly + 4, 4, 4, on ? '#FFFFFF' : '#59464E');
    if (on) { px(16, ly + 6, 4, 4, p[1]); px(40, ly + 6, 4, 4, p[1]); }
  }
  const st = tick % 2;
  spr(18, 178, 2, [
    st ? '....s...s...' : '...s...s....', st ? '...s...s....' : '....s...s...', '............',
    '..cccccccc..', '..cwwwwwwc..', '..cwbbbbwcc.', '..cwbbbbw.c.', '..cwwwwwwcc.', '...cccccc...', '.dddddddddd.', '..dddddddd..'
  ], { s: '#E6D6C3', c: '#F5E7D3', w: '#FFF9F0', b: '#6E4229', d: '#A87C58' });
  // Right side: reactive arcade level meter, speaker grille & berry cake
  px(318, 66, 24, 92, '#241A1E'); px(320, 68, 20, 88, '#2F2227');
  const lvl = Math.min(5, Math.ceil((lit.size + st * .4) / 1.8));
  for (let b = 0; b < 5; b++) {
    const by = 110 - b * 8, on = b < lvl;
    px(324, by, 12, 6, on ? pal[0] : '#3F3136'); if (on) px(326, by, 4, 2, pal[1]);
  }
  for (let g = 0; g < 4; g++) px(324, 124 + g * 8, 12, 4, '#181114');
  spr(318, 178, 2, [
    '.........' + (tick % 4 === 0 ? 'y' : '.') + '..', '.....rr.....', '....rrrr....', '...cccccc...',
    '..cmmmmmmc..', '..cccccccc..', '..cmmmmmmc..', '..cccccccc..', '.dddddddddd.', '..dddddddd..'
  ], { r: '#E84E5A', c: '#FFF5E4', m: '#6AD198', d: '#A87C58', y: '#FFE588' });
  // 3x3 interactive arcade buttons
  const icons = [
    ['..w..w..', '.cccccc.', '.cwwwwc.', '.cwwwwcc', '.cccccc.', '..cccc..'],
    ['...ww...', '..wyyw..', 'wwyyyyww', 'wwyyyyww', '..wyyw..', '...ww...'],
    ['..wwww..', '.wyyyyw.', '.wyyyyw.', '..wwww..', '...dd...', '..dddd..']
  ];
  for (let i = 0; i < 9; i++) {
    const cx = 100 + 80 * (i % 3), cy = 50 + 80 * ((i / 3) | 0), x = cx - 34, y = cy - 34;
    px(x - 2, y - 2, 72, 72, '#100A0C');
    if (i === lost) {
      px(x, y, 68, 68, '#E64646'); px(x, y, 68, 4, '#FF9393'); px(x, y, 4, 68, '#FF9393');
      px(x, y + 64, 68, 4, '#921B24'); px(x + 64, y, 4, 68, '#921B24');
      if (!st) { px(x + 6, y + 6, 56, 2, '#FFF2E6'); px(x + 6, y + 60, 56, 2, '#FFF2E6'); }
      for (let d = -14; d <= 14; d += 4) {
        px(cx + d - 2, cy + d, 6, 6, '#78131B'); px(cx + d - 2, cy - d, 6, 6, '#78131B');
        px(cx + d - 2, cy + d - 2, 6, 6, '#FFF7EE'); px(cx + d - 2, cy - d - 2, 6, 6, '#FFF7EE');
      }
    } else if (lit.has(i)) {
      px(x - 2, y - 2, 6, 6, pal[1]); px(x + 64, y - 2, 6, 6, pal[1]);
      px(x - 2, y + 64, 6, 6, pal[1]); px(x + 64, y + 64, 6, 6, pal[1]);
      px(x, y, 68, 68, pal[0]); px(x, y, 68, 4, pal[1]); px(x, y, 4, 68, pal[1]);
      px(x, y + 64, 68, 4, pal[2]); px(x + 64, y, 4, 68, pal[2]);
      px(x + 8, y + 8, 6, 6, '#FFFFFF');
      spr(cx - 16, cy - 12, 4, icons[mode], { w: '#FFFDF7', c: pal[3], d: pal[3], y: pal[1] });
    } else {
      px(x, y, 68, 68, '#413339'); px(x, y, 68, 2, '#624E57'); px(x, y, 2, 68, '#624E57');
      px(x, y + 64, 68, 4, '#261D21'); px(x + 64, y, 4, 68, '#261D21');
      px(x + 6, y + 6, 56, 54, '#362A2F');
      px(x + 8, y + 8, 4, 4, '#56454C'); px(x + 56, y + 8, 4, 4, '#56454C');
      px(x + 8, y + 54, 4, 4, '#56454C'); px(x + 56, y + 54, 4, 4, '#56454C');
      px(cx - 4, cy - 4, 8, 8, '#4D3D44'); px(cx - 2, cy - 2, 4, 4, '#362A2F');
    }
  }
  c.restore();
}
