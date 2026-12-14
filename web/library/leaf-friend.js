const pet=read('friend',{name:t('小叶','Leaf'),food:72,mood:65,sleep:83,updated:Date.now(),hat:0});
const buddy={hat:pet.hat,progress:0,time:0,act:'idle',mood:pet.mood};
const scene=canvasScene(buddy);
const nameBox=h('input',{value:pet.name,maxLength:20});
const description=h('p',{'aria-live':'polite'});
let actionAt=0;
function refresh() {
  const hours=clamp((Date.now()-pet.updated)/3600000,0,48);
  pet.food=Math.max(0,pet.food-hours*4);
  pet.sleep=Math.max(0,pet.sleep-hours*3);
  pet.mood=Math.max(0,pet.mood-hours*2);
  pet.updated=Date.now();
  buddy.mood=pet.mood;buddy.hat=pet.hat;
  tally(t('饱腹 ','Food ')+Math.round(pet.food),t('心情 ','Mood ')+Math.round(pet.mood),t('精力 ','Energy ')+Math.round(pet.sleep));
  description.textContent=pet.name+(pet.food<30?t(' 想吃水果。',' would like a snack.'):pet.sleep<30?t(' 在打哈欠。',' is getting sleepy.'):pet.mood<40?t(' 想和你玩。',' wants to play.'):t(' 在等你摸摸头。',' would like a pat.'));
  scene.draw();
}
function care(act,food=0,mood=0,sleep=0) {
  refresh();
  if(act==='play' && (pet.sleep<10 || pet.food<10)) return notify(t('吃点东西或睡一觉再玩吧。','Eat or rest before playing.'));
  buddy.act=act;actionAt=performance.now();
  pet.food=clamp(pet.food+food,0,100);
  pet.mood=clamp(pet.mood+mood,0,100);
  pet.sleep=clamp(pet.sleep+sleep,0,100);
  refresh();write('friend',pet);
}
scene.canvas.onclick=()=>care('pat',0,5);
const hats=h('select',null,...t('原样 果子帽 花冠 毛线帽','Bare Berry Garland Beanie').split(' ').map((s,i)=>new Option(s,i)));
hats.value=pet.hat;
hats.onchange=()=>{pet.hat=Number(hats.value);care('pat');};
const photo=h('input',{type:'file',accept:'image/png,image/jpeg,image/webp'});
const avatar=new Image();
avatar.onload=()=>{buddy.avatar=avatar;scene.draw();};
const saved=read('appearance','');
if(saved.startsWith('data:image/')) avatar.src=saved;
photo.onchange=async()=>{
  const file=photo.files[0];
  if(!file) return;
  try {
    if(file.size>5000000) throw Error();
    const img=await createImageBitmap(file);
    const size=Math.min(img.width,img.height),canvas=h('canvas',{width:192,height:192});
    canvas.getContext('2d').drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,192,192);
    img.close();
    const uri=canvas.toDataURL('image/png');
    write('appearance',uri);
    avatar.src=uri;
  } catch {notify(t('请使用 5 MB 以内的图片。','Choose an image under 5 MB.'));}
  finally {photo.value='';}
};
root.append(score,scene.canvas,description,keys(btn(t('喂食','Feed'),()=>care('eat',18,3)),btn(t('玩耍','Play'),()=>care('play',-6,18,-9)),btn(t('小憩','Nap'),()=>care('sleep',-3,2,24))),
  h('details',null,h('summary',null,t('名字和外观','Name and appearance')),
    group('row',nameBox,btn(t('改名','Rename'),()=>{pet.name=nameBox.value.trim()||pet.name;nameBox.value=pet.name;care('pat');})),
    field(t('帽子','Hat'),hats),field(t('自定义形象','Custom image'),photo),btn(t('恢复原样','Original pet'),()=>{
      write('appearance','');delete buddy.avatar;scene.draw();
    })));
refresh();
let last=0;
function animate(now) {
  const moving=buddy.act!=='idle';
  if(now-last>(moving?32:90)) {
    last=now;buddy.time=now/1000;
    buddy.progress=Math.min(1,(now-actionAt)/(buddy.act==='sleep'?4000:1500));
    if(buddy.progress>=1)buddy.act='idle';
    if(Date.now()-pet.updated>=60000) refresh();
    else scene.draw();
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

// Canvas scene
function paint(c, s) {
  s = s || {};
  const t = s.time || 0, mood = Math.max(0, Math.min(100, s.mood ?? 75)), act = s.act || 'idle', prog = Math.max(0, Math.min(1, s.progress || 0)), hat = s.hat | 0;
  const W = 360, H = 260, PI = Math.PI, TAU = PI * 2, isSleep = act === 'sleep', isPlay = act === 'play', isEat = act === 'eat', isPat = act === 'pat';
  const gL = (x0, y0, x1, y1, st) => { const g = c.createLinearGradient(x0, y0, x1, y1); st.forEach(([p, col]) => g.addColorStop(p, col)); return g; };
  const gR = (x0, y0, r0, x1, y1, r1, st) => { const g = c.createRadialGradient(x0, y0, r0, x1, y1, r1); st.forEach(([p, col]) => g.addColorStop(p, col)); return g; };
  const ell = (x, y, rx, ry, col, rot = 0) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); c.fill(); };
  c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
  c.fillStyle = gL(0, 0, 0, 194, isSleep ? [[0, '#d8ccb8'], [1, '#c4b39c']] : [[0, '#fbf3e4'], [1, '#efe0c6']]); c.fillRect(0, 0, W, 194);
  c.fillStyle = isSleep ? '#b59472' : '#d8b690'; c.fillRect(0, 148, W, 46);
  c.strokeStyle = isSleep ? 'rgba(92,66,44,0.22)' : 'rgba(138,100,66,0.2)'; c.lineWidth = 1;
  for (let x = 20; x < W; x += 28) { c.beginPath(); c.moveTo(x, 148); c.lineTo(x, 194); c.stroke(); }
  c.fillStyle = isSleep ? '#cdb496' : '#f2dfc4'; c.fillRect(0, 145, W, 5);
  c.save(); c.beginPath(); c.arc(78, 74, 30, PI, 0); c.lineTo(108, 122); c.lineTo(48, 122); c.closePath(); c.clip();
  c.fillStyle = gL(0, 44, 0, 122, isSleep ? [[0, '#18284a'], [1, '#394f78']] : [[0, '#8ec6f2'], [0.65, '#d5ecfa'], [1, '#fdf2d4']]); c.fillRect(46, 42, 64, 82);
  if (isSleep) {
    ell(67, 66, 9, 9, '#fff2b8'); ell(71, 63, 7.5, 7.5, '#20335a');
    [[90, 62], [84, 78], [60, 84]].forEach(([sx, sy]) => ell(sx, sy, 1.3, 1.3, 'rgba(255,248,220,0.85)'));
  } else { const cx = 66 + Math.sin(t * 0.25) * 8; ell(cx, 72, 14, 7, 'rgba(255,255,255,0.85)'); ell(cx + 8, 69, 10, 6, 'rgba(255,255,255,0.85)'); }
  ell(78, 122, 42, 20, isSleep ? '#2d4f48' : '#8bc48a'); c.restore();
  c.strokeStyle = isSleep ? '#8b6a4e' : '#a8815b'; c.lineWidth = 4; c.beginPath(); c.arc(78, 74, 30, PI, 0); c.lineTo(108, 122); c.lineTo(48, 122); c.closePath(); c.stroke();
  c.lineWidth = 2; c.beginPath(); c.moveTo(78, 44); c.lineTo(78, 122); c.moveTo(48, 86); c.lineTo(108, 86); c.stroke();
  c.fillStyle = isSleep ? '#987556' : '#be946b'; c.beginPath(); c.roundRect(42, 120, 72, 7, 3); c.fill();
  c.fillStyle = '#c87352'; c.beginPath(); c.moveTo(52, 120); c.lineTo(68, 120); c.lineTo(65, 106); c.lineTo(55, 106); c.closePath(); c.fill();
  [[-6, -5, -0.5], [0, -9, 0], [6, -5, 0.5], [9, 3, 0.9]].forEach(([dx, dy, a]) => ell(60 + dx, 106 + dy, 5.5, 3, isSleep ? '#4f825d' : '#6cb374', a));
  c.strokeStyle = isSleep ? '#927252' : '#b28c64'; c.lineWidth = 2; c.strokeRect(256, 56, 40, 48);
  c.fillStyle = isSleep ? '#e2d7c5' : '#fffaf0'; c.fillRect(258, 58, 36, 44); ell(276, 80, 7, 13, isSleep ? '#6c9c74' : '#7ec285', 0.25);
  c.fillStyle = gL(0, 194, 0, H, isSleep ? [[0, '#a6825c'], [1, '#7e5c3e']] : [[0, '#d8b082'], [1, '#be9264']]); c.fillRect(0, 194, W, H - 194);
  c.strokeStyle = 'rgba(92,58,32,0.16)'; c.lineWidth = 1; [214, 236].forEach(y => { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); });
  c.fillStyle = isSleep ? '#846042' : '#a87c54'; c.fillRect(298, 186, 5, 22); c.fillRect(325, 186, 5, 22); ell(314, 186, 22, 6, isSleep ? '#9e7552' : '#c6996b');
  c.fillStyle = '#fff5e4'; c.beginPath(); c.roundRect(306, 171, 14, 13, 3); c.fill(); c.strokeStyle = '#fff5e4'; c.lineWidth = 2; c.beginPath(); c.arc(321, 177, 4, -PI / 2, PI / 2); c.stroke();
  c.strokeStyle = '#6f543e'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(312, 0); c.lineTo(312, 34); c.stroke();
  c.fillStyle = isSleep ? '#6b513b' : '#8c694b'; c.beginPath(); c.roundRect(306, 33, 12, 4.5, 2); c.fill();
  ell(312, 46, 10, 12, isSleep ? '#ffdc8a' : '#f8e6be'); ell(309, 43, 3.2, 5.2, isSleep ? 'rgba(255,252,226,0.68)' : 'rgba(255,255,255,0.52)', -0.2);
  if (isSleep) ell(312, 48, 72, 72, gR(312, 48, 6, 312, 48, 72, [[0, 'rgba(255,212,118,0.44)'], [1, 'rgba(255,212,118,0)']]));
  else { c.fillStyle = gL(60, 60, 220, 220, [[0, 'rgba(255,248,214,0.24)'], [1, 'rgba(255,248,214,0)']]); c.beginPath(); c.moveTo(52, 120); c.lineTo(106, 70); c.lineTo(245, 215); c.lineTo(132, 232); c.closePath(); c.fill(); }
  ell(180, 212, 102, 26, isSleep ? '#7a9278' : '#a4c49c'); ell(180, 212, 88, 21, isSleep ? '#9ab094' : '#c7dcb8'); ell(180, 212, 72, 16, isSleep ? '#d5ccb8' : '#f4ebd8');
  c.strokeStyle = isSleep ? 'rgba(94,116,92,0.28)' : 'rgba(132,164,124,0.34)'; c.lineWidth = 1.2; c.setLineDash([4, 4]);
  c.beginPath(); c.ellipse(180, 212, 80, 18.5, 0, 0, TAU); c.stroke(); c.setLineDash([]);
  const moodN = mood / 100, breath = Math.sin(t * (isSleep ? 1.4 : 2.7)), jump = isPlay ? Math.abs(Math.sin(prog * PI * 3)) * 26 : 0;
  const patSq = isPat ? Math.sin(prog * PI) * 0.12 : 0, chew = isEat ? Math.sin(prog * PI * 10) * 0.045 : 0;
  const sx = 1 + breath * 0.025 + patSq - jump * 0.004 + (isSleep ? 0.08 : 0) + chew, sy = 1 - breath * 0.028 - patSq + jump * 0.005 - (isSleep ? 0.1 : 0) - chew;
  const cx = 180 + (isPlay ? Math.sin(prog * PI * 2) * 14 : 0), baseY = 207 - jump + (isSleep ? 4 : 0), tilt = isPat ? Math.sin(prog * PI * 2) * 0.08 : isPlay ? Math.cos(prog * PI * 3) * 0.09 : Math.sin(t * 1.1) * 0.02;
  ell(cx, 211, 46 * (1 - jump * 0.012), 11 * (1 - jump * 0.012), 'rgba(72,58,42,0.22)');
  c.save(); c.translate(cx, baseY); c.rotate(tilt); c.scale(sx, sy);
  const av = s.avatar, hasAvatar = !!(av && (typeof HTMLImageElement === 'undefined' || av instanceof HTMLImageElement) && av.complete && av.naturalWidth > 0 && av.naturalHeight > 0);
  c.save(); c.translate(34, -22); c.rotate(Math.sin(t * (isPat ? 11 : 3.2 + moodN * 3.5)) * (isSleep ? 0.05 : isPat ? 0.36 : 0.18));
  c.strokeStyle = '#6ea86e'; c.lineWidth = 3.2; c.lineCap = 'round'; c.beginPath(); c.moveTo(-4, 4); c.quadraticCurveTo(14, -4, 22, -16); c.stroke();
  ell(25, -20, 12, 6.5, '#7dc27d', -0.65); ell(17, -10, 9, 5, '#9ed694', 0.25); c.restore();
  ell(-18, -3, 11, 6.5, '#e8d4bc'); ell(18, -3, 11, 6.5, '#e8d4bc');
  if (hasAvatar) {
    // Optional user photo pet medallion keeping squash-and-stretch kinematics, lighting, props & hats
    const acy = -52, ar = 44, ir = 40;
    c.save();
    c.shadowColor = 'rgba(72,54,38,0.18)'; c.shadowBlur = 7; c.shadowOffsetY = 2;
    ell(0, acy, ar, ar + 1.5, '#fffaf0');
    c.restore();
    c.save();
    c.beginPath(); c.ellipse(0, acy, ir, ir + 1, 0, 0, TAU); c.clip();
    const nw = av.naturalWidth, nh = av.naturalHeight, side = Math.min(nw, nh), ox = (nw - side) * 0.5, oy = (nh - side) * 0.5;
    c.drawImage(av, ox, oy, side, side, -ir, acy - ir - 1, ir * 2, (ir + 1) * 2);
    if (isSleep) { c.fillStyle = 'rgba(24,42,74,0.22)'; c.fillRect(-ir, acy - ir - 2, ir * 2, (ir + 2) * 2); }
    else if (isPat) {
      c.fillStyle = gR(0, acy, ir * 0.45, 0, acy, ir + 2, [[0, 'rgba(255,154,148,0)'], [1, 'rgba(255,142,138,0.34)']]);
      c.fillRect(-ir, acy - ir - 2, ir * 2, (ir + 2) * 2);
    }
    c.fillStyle = gL(-ir, acy - ir, ir * 0.4, acy + ir * 0.3, [[0, 'rgba(255,255,255,0.22)'], [0.42, 'rgba(255,255,255,0)']]);
    c.fillRect(-ir, acy - ir - 2, ir * 2, (ir + 2) * 2);
    c.restore();
    c.strokeStyle = isPat ? 'rgba(232,126,122,0.58)' : 'rgba(138,108,82,0.36)'; c.lineWidth = 2;
    c.beginPath(); c.ellipse(0, acy, ar, ar + 1.5, 0, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 1.4;
    c.beginPath(); c.ellipse(0, acy, ir + 0.5, ir + 1.5, 0, 0, TAU); c.stroke();
    const pawY = isPlay ? -42 : isEat ? -21 : -20, pawX = isEat ? 16 : 36;
    ell(-pawX, pawY, 8.5, 6, '#f6e7d2', isPlay ? -0.65 : 0.35); ell(pawX, pawY, 8.5, 6, '#f6e7d2', isPlay ? 0.65 : -0.35);
    c.strokeStyle = 'rgba(138,108,82,0.26)'; c.lineWidth = 1.1;
    [-1, 1].forEach(d => { c.beginPath(); c.ellipse(d * pawX, pawY, 8.5, 6, d * (isPlay ? 0.65 : -0.35), 0, TAU); c.stroke(); });
    if (isEat) {
      const bSc = Math.max(0.22, 1 - prog * 0.78); c.save(); c.translate(0, -19); c.scale(bSc, bSc);
      ell(0, 2, 9.5, 11, '#eb4c5c'); ell(-3, -2, 2.4, 3.6, 'rgba(255,255,255,0.45)', -0.3); ell(0, -8, 7.5, 3.2, '#5ca864'); c.restore();
    }
    if (isSleep) {
      c.fillStyle = gL(-46, -28, 46, 4, [[0, '#c6d6df'], [1, '#9fb6c8']]);
      c.beginPath(); c.moveTo(-46, -22); c.quadraticCurveTo(0, -30, 46, -22); c.quadraticCurveTo(45, 4, 0, 4); c.quadraticCurveTo(-45, 4, -46, -22); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(-42, -20); c.quadraticCurveTo(0, -27, 42, -20); c.stroke();
    }
  } else {
    c.fillStyle = gR(-14, -68, 8, 0, -48, 62, [[0, '#fffdf7'], [0.55, '#faf0de'], [1, '#e6cfb2']]);
    c.beginPath(); c.moveTo(0, -102); c.bezierCurveTo(40, -102, 50, -56, 46, -24); c.bezierCurveTo(44, -2, 22, 2, 0, 2); c.bezierCurveTo(-22, 2, -44, -2, -46, -24); c.bezierCurveTo(-50, -56, -40, -102, 0, -102); c.fill();
    c.strokeStyle = 'rgba(138,108,82,0.28)'; c.lineWidth = 1.6; c.stroke(); ell(0, -30, 26, 22, 'rgba(255,250,240,0.82)');
    const earDroop = (1 - moodN) * 0.34 + (isPat ? 0.26 : 0) + (isSleep ? 0.24 : 0) - jump * 0.008;
    [-1, 1].forEach(dir => {
      c.save(); c.translate(dir * 26, -88); c.rotate(dir * (0.42 + earDroop + Math.sin(t * 2.4 + dir) * 0.05));
      ell(dir * 12, -12, 18, 9.5, '#7cbc7a', dir * -0.58); ell(dir * 11, -11, 12, 5, '#b6e2aa', dir * -0.58);
      c.strokeStyle = 'rgba(72,126,74,0.45)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0, 0); c.lineTo(dir * 20, -19); c.stroke(); c.restore();
    });
    const blink = !isSleep && !isPat && !isEat && (t % 4.2 > 4.05), happyEyes = isPat || isEat || (isPlay && jump > 8), blushA = (isPat ? 0.62 : 0.28 + moodN * 0.28).toFixed(2);
    ell(-22, -56, 8.5, 5, `rgba(248,142,132,${blushA})`); ell(22, -56, 8.5, 5, `rgba(248,142,132,${blushA})`);
    c.strokeStyle = '#4a3529'; c.lineWidth = 2.2; c.lineCap = 'round';
    [-15, 15].forEach(ex => {
      if (isSleep) { c.beginPath(); c.arc(ex, -64, 5.2, 0.2, PI - 0.2); c.stroke(); }
      else if (happyEyes) { c.beginPath(); c.arc(ex, -62, 5.4, PI + 0.25, TAU - 0.25); c.stroke(); }
      else if (blink) { c.beginPath(); c.moveTo(ex - 5, -64); c.lineTo(ex + 5, -64); c.stroke(); }
      else {
        ell(ex, -64, 5.1, 5.8, '#3b2820'); ell(ex - 1.8, -66, 1.9, 2.1, '#ffffff'); ell(ex + 1.8, -62.5, 1, 1, 'rgba(255,255,255,0.75)');
        if (mood < 35) { c.beginPath(); c.moveTo(ex - 5, -73 - (ex < 0 ? -2 : 2)); c.lineTo(ex + 5, -73 + (ex < 0 ? -2 : 2)); c.stroke(); }
      }
    });
    ell(0, -58, 3.2, 2.2, '#8c5a46'); c.lineWidth = 1.8;
    if (isEat && Math.sin(prog * PI * 10) > 0) ell(0, -51, 3.6, 4.2, '#c86862');
    else if (mood < 35 && !isPat && !isPlay) { c.beginPath(); c.arc(0, -49, 4, PI + 0.5, TAU - 0.5); c.stroke(); }
    else {
      c.beginPath(); c.arc(-3.6, -54, 3.8, 0.15, PI - 0.15); c.stroke();
      c.beginPath(); c.arc(3.6, -54, 3.8, 0.15, PI - 0.15); c.stroke();
    }
    const pawY = isPlay ? -48 : isEat ? -40 : -34, pawX = isEat ? 14 : 23;
    ell(-pawX, pawY, 8, 6, '#f6e7d2', isPlay ? -0.6 : 0.35); ell(pawX, pawY, 8, 6, '#f6e7d2', isPlay ? 0.6 : -0.35);
    if (isEat) {
      const bSc = Math.max(0.22, 1 - prog * 0.78); c.save(); c.translate(0, -39); c.scale(bSc, bSc);
      ell(0, 2, 9.5, 11, '#eb4c5c'); ell(-3, -2, 2.4, 3.6, 'rgba(255,255,255,0.45)', -0.3); ell(0, -8, 7.5, 3.2, '#5ca864'); c.restore();
    }
    if (isSleep) {
      c.fillStyle = gL(-46, -34, 46, 4, [[0, '#c6d6df'], [1, '#9fb6c8']]);
      c.beginPath(); c.moveTo(-47, -26); c.quadraticCurveTo(0, -36, 47, -26); c.quadraticCurveTo(46, 4, 0, 4); c.quadraticCurveTo(-46, 4, -47, -26); c.fill();
    }
  }
  if (hat >= 1 && hat <= 3) ell(0, -92, 23, 4.5, 'rgba(62,40,26,0.16)');
  if (hat === 1) {
    c.fillStyle = gL(0, -118, 0, -90, [[0, '#9c623c'], [1, '#6c3e22']]); c.beginPath(); c.arc(0, -94, 24, PI, 0); c.closePath(); c.fill();
    c.fillStyle = '#583119'; c.beginPath(); c.roundRect(-26, -97, 52, 7, 3.5); c.fill();
    c.strokeStyle = '#583119'; c.lineWidth = 3.2; c.beginPath(); c.moveTo(0, -116); c.quadraticCurveTo(4, -125, 10, -123); c.stroke();
    ell(14, -95, 4.2, 4.2, '#e2464e'); ell(20, -93, 3.6, 3.6, '#f26a68');
  } else if (hat === 2) {
    c.strokeStyle = '#62a464'; c.lineWidth = 3.6; c.beginPath(); c.ellipse(0, -94, 25, 6.5, 0, 0, TAU); c.stroke();
    [[-18, -94, '#fff8d6'], [-6, -98, '#ffadc0'], [8, -98, '#ffd45c'], [19, -93, '#b8dcff']].forEach(([fx, fy, col]) => {
      for (let i = 0; i < 5; i++) { const a = i * TAU / 5; ell(fx + Math.cos(a) * 4.5, fy + Math.sin(a) * 4.5, 3.2, 3.2, col); } ell(fx, fy, 2.5, 2.5, '#f29e2e');
    });
  } else if (hat === 3) {
    c.save(); c.beginPath(); c.arc(0, -94, 25, PI, 0); c.closePath(); c.fillStyle = gL(0, -124, 0, -90, [[0, '#ef7b72'], [1, '#c84f4c']]); c.fill();
    c.clip(); c.fillStyle = '#fff5e4'; c.fillRect(-26, -104, 52, 4.5); c.restore();
    c.fillStyle = '#d95d57'; c.beginPath(); c.roundRect(-27, -98, 54, 9, 4.5); c.fill();
    c.strokeStyle = 'rgba(255,240,230,0.45)'; c.lineWidth = 1.3; for (let x = -20; x <= 20; x += 8) { c.beginPath(); c.moveTo(x, -97); c.lineTo(x, -90); c.stroke(); }
    ell(0, -121, 7.5, 7.5, '#fff6e8');
  }
  c.restore();
  if (isPat) {
    for (let i = 0; i < 3; i++) {
      const u = (prog + i * 0.24) % 1, hx = cx + (i - 1) * 26 + Math.sin(u * 5 + i) * 5, hy = 104 - u * 44, a = Math.sin(u * PI);
      c.save(); c.translate(hx, hy); c.scale(0.75 + a * 0.35, 0.75 + a * 0.35); c.fillStyle = `rgba(244,116,138,${a.toFixed(2)})`;
      c.beginPath(); c.moveTo(0, 4); c.bezierCurveTo(-9, -3, -9, -11, 0, -6); c.bezierCurveTo(9, -11, 9, -3, 0, 4); c.fill(); c.restore();
    }
  } else if (isPlay) {
    const bx = cx - 64 + prog * 128, by = 205 - Math.abs(Math.sin(prog * PI * 2.5)) * 42;
    ell(bx, by, 10, 10, '#f29572'); c.strokeStyle = '#fff3d6'; c.lineWidth = 1.6; c.beginPath(); c.arc(bx, by, 7, 0.4, 2.5); c.stroke();
    [[cx - 48, 118], [cx + 52, 110]].forEach(([sx, sy], i) => ell(sx, sy + Math.sin(t * 4 + i * 2) * 6, 4.5, 4.5, 'rgba(255,222,118,0.85)'));
  } else if (isSleep) {
    for (let i = 0; i < 3; i++) {
      const u = (t * 0.28 + i * 0.33) % 1, bx = cx + 28 + i * 10 + Math.sin(u * 4) * 5, by = 132 - u * 54;
      ell(bx, by, 3.2 + i * 1.4, 3.2 + i * 1.4, `rgba(218,232,250,${(Math.sin(u * PI) * 0.65).toFixed(2)})`);
    }
  }
  c.restore();
}
