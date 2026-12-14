const song={bpm:read('bpm',90)};
const scene=canvasScene(song);
const speeds=h('select',null,...[72,90,114,132].map(n=>new Option(n+' BPM',n)));
speeds.value=song.bpm;
speeds.onchange=()=>{song.bpm=Number(speeds.value);write('bpm',song.bpm);};
let sound;
function unlock() {
  if(!window.AudioContext) return;
  sound??=new AudioContext();
  if(sound.state==='suspended') sound.resume().catch(()=>{});
}
function tone(hz,length=.14) {
  if(!sound || sound.state!=='running') return;
  const o=sound.createOscillator(),v=sound.createGain(),start=sound.currentTime;
  o.frequency.value=hz;
  v.gain.setValueAtTime(.0001,start);
  v.gain.linearRampToValueAtTime(.16,start+.008);
  v.gain.exponentialRampToValueAtTime(.0001,start+length);
  o.connect(v).connect(sound.destination);
  o.start();o.stop(start+length);
}
const pattern=[0,1,0,2,1,2,1,0,2,1,0,0,1,1,2,0];
function reset() {
  Object.assign(song,{time:0,notes:[],score:0,streak:0,hits:0,glow:[0,0,0],perfect:false,beat:0,extra:t('连击 0','Combo 0')});
  for(let i=0;i<4;i++) song.notes.push({lane:pattern[i],y:130-i*64});
}
function start() {
  unlock();
  if(!song.time) {
    speeds.disabled=true;
    song.notes=Array.from({length:32},(_,i)=>({
      lane:i<16?pattern[i]:2-pattern[i%16],at:1.2+(i+1)*60/song.bpm,y:0}));
  }
}
function step(dt) {
  song.time+=dt;
  const interval=60/song.bpm;
  if(song.beat*interval+1.2<=song.time) {
    tone(song.beat%4?196:130.8,.08);song.beat++;
  }
  song.glow=song.glow.map(n=>Math.max(0,n-4*dt));
  song.notes=song.notes.filter(note=>{
    note.y=210-(note.at-song.time)*150;
    if(song.time-note.at<=.17) return true;
    song.streak=0;
    return false;
  });
  song.extra=t('连击 ','Combo ')+song.streak;
  if(!song.notes.length) {
    speeds.disabled=false;
    return t('命中 ','Hits ')+song.hits+' / 32';
  }
}
const beat=round(song,scene,step,reset,start);
function press(lane) {
  if(!beat.active() || !song.notes.length) return;
  song.glow[lane]=1;
  tone([293.66,369.99,440][lane],.25);
  const first=song.notes[0],error=Math.abs(song.time-first.at);
  song.perfect=error<.075 && lane===first.lane;
  if(error>.17 || first.lane!==lane) {song.streak=0;return;}
  song.notes.shift();
  song.streak++;song.hits++;
  song.score+=(song.perfect?100:60)+5*Math.min(10,song.streak-1);
}
scene.canvas.onpointerdown=e=>press(clamp(Math.floor(scene.coords(e).x/120),0,2));
hotkeys({KeyD:()=>press(0),KeyF:()=>press(1),KeyJ:()=>press(2),Space:beat.toggle});
root.append(score,scene.canvas,keys(...['D','F','J'].map((v,i)=>btn(v,()=>press(i)))),
  group('row',beat.control,speeds),beat.status,
  h('p',null,t('音符到达判定线时轻点对应轨道。每首 32 拍，越准得分越高。','Tap a lane as the note meets the line. Play 32 beats and time each tap for bonus points.')));

// Canvas scene
function paint(c, s) {
    const t = s.time || 0, notes = s.notes || [], glow = s.glow || [0, 0, 0], perf = !!s.perfect, T = Math.PI * 2;
  const lanes = [
    { x: 60, main: '#1EB889', soft: '#87F0CE', deep: '#0E7C5C', rgb: '30,184,137' },
    { x: 180, main: '#EE6458', soft: '#FFACA3', deep: '#B6372E', rgb: '238,100,88' },
    { x: 300, main: '#4C81F0', soft: '#A2C4FF', deep: '#2952B8', rgb: '76,129,240' }
  ];
  const rr = (x, y, w, h, r) => {
    const k = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + k, y); c.arcTo(x + w, y, x + w, y + h, k);
    c.arcTo(x + w, y + h, x, y + h, k); c.arcTo(x, y + h, x, y, k); c.arcTo(x, y, x + w, y, k); c.closePath();
  };
  const ln = (x1, y1, x2, y2, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const pulse = Math.pow(.5 + .5 * Math.cos(t * T * 2), 3);
  c.save();
  // Crystalline sunlit glass-garden backdrop
  const bg = c.createLinearGradient(0, 0, 0, 260);
  bg.addColorStop(0, '#F1FAF8'); bg.addColorStop(.55, '#E0F1EF'); bg.addColorStop(1, '#CEE5EA');
  c.fillStyle = bg; c.fillRect(0, 0, 360, 260);
  c.fillStyle = 'rgba(54,126,112,.075)';
  for (let k = 0; k < 4; k++) {
    c.beginPath(); c.ellipse(k * 115 + 10 + Math.sin(t * 1.3 + k * 1.7) * 7, 46 + (k % 2) * 145, 34, 12, .45 - (k % 2) * .9, 0, T); c.fill();
  }
  c.fillStyle = 'rgba(255,255,255,.58)';
  for (let k = 0; k < 9; k++) {
    const mx = (k * 47 + 19) % 344 + 8, my = 260 - (((t * 18 + k * 37) % 268 + 268) % 268);
    c.beginPath(); c.arc(mx + Math.sin(t + k) * 4, my, 1.6 + (k % 2), 0, T); c.fill();
  }
  // Three frosted glass synth lanes, tap beams & mini garden equalizer
  for (let i = 0; i < 3; i++) {
    const L = lanes[i], g = Math.max(0, Math.min(1, glow[i] || 0));
    rr(L.x - 48, 8, 96, 244, 16); c.fillStyle = 'rgba(255,255,255,.56)'; c.fill();
    c.strokeStyle = 'rgba(42,96,90,.11)'; c.lineWidth = 1; c.stroke();
    rr(L.x - 47, 9, 94, 242, 15); c.strokeStyle = 'rgba(255,255,255,.85)'; c.stroke();
    ln(L.x, 16, L.x, 200, `rgba(${L.rgb},${.15 + g * .35})`, 1.2);
    if (g > .01) {
      const bm = c.createLinearGradient(0, 18, 0, 210);
      bm.addColorStop(0, `rgba(${L.rgb},0)`); bm.addColorStop(1, `rgba(${L.rgb},${g * .34})`);
      rr(L.x - 45, 14, 90, 198, 12); c.fillStyle = bm; c.fill();
    }
    for (let b = -3; b <= 3; b++) {
      const bh = Math.min(18, 4 + (.35 + .35 * Math.sin(t * 7 + b * .9 + i * 2) + g * .9 + pulse * .25) * 8.5);
      rr(L.x + b * 10 - 2.5, 246 - bh, 5, bh, 2.5); c.fillStyle = `rgba(${L.rgb},${.24 + g * .55})`; c.fill();
    }
  }
  // Scrolling beat measure bars
  for (let k = 0; k < 4; k++) {
    const y = (((t * 112 + k * 51) % 204) + 204) % 204 + 6;
    ln(14, y, 346, y, `rgba(46,104,98,${Math.sin((y / 210) * Math.PI) * .22})`, 1);
  }
  // Hit judgment line (y = 210)
  c.lineCap = 'round';
  if (perf) ln(14, 210, 346, 210, 'rgba(246,184,48,.34)', 9);
  ln(14, 210, 346, 210, perf ? '#F2A922' : 'rgba(255,255,255,.85)', perf ? 3 : 4);
  ln(14, 210, 346, 210, perf ? '#FFF6D4' : 'rgba(46,102,96,.34)', 1.4);
  // Lane receptors & tap resonance rings
  for (let i = 0; i < 3; i++) {
    const L = lanes[i], g = Math.max(0, Math.min(1, glow[i] || 0));
    if (g > .02) {
      const ex = (1 - g) * 15;
      rr(L.x - 34 - ex, 198 - ex * .55, 68 + ex * 2, 24 + ex * 1.1, 12 + ex * .6);
      c.strokeStyle = `rgba(${L.rgb},${g * .75})`; c.lineWidth = 2.2; c.stroke();
    }
    rr(L.x - 34, 198, 68, 24, 12);
    c.fillStyle = g > .02 ? `rgba(${L.rgb},${.24 + g * .66})` : 'rgba(255,255,255,.8)'; c.fill();
    c.strokeStyle = perf && g > .1 ? '#F2A922' : `rgba(${L.rgb},${.52 + pulse * .2 + g * .35})`;
    c.lineWidth = 2; c.stroke();
    rr(L.x - 14, 207.5, 28, 5, 2.5);
    c.fillStyle = g > .15 ? '#FFFFFF' : `rgba(${L.rgb},${.32 + pulse * .2})`; c.fill();
    if (perf && (g > .15 || (i === 1 && !(glow[0] || glow[1] || glow[2])))) {
      c.fillStyle = '#F6B830';
      for (const sx of [-40, 40]) {
        c.beginPath(); c.moveTo(L.x + sx, 202); c.lineTo(L.x + sx + 2.5, 207.5); c.lineTo(L.x + sx + 8, 210);
        c.lineTo(L.x + sx + 2.5, 212.5); c.lineTo(L.x + sx, 218); c.lineTo(L.x + sx - 2.5, 212.5);
        c.lineTo(L.x + sx - 8, 210); c.lineTo(L.x + sx - 2.5, 207.5); c.closePath(); c.fill();
      }
    }
  }
  // Falling crystal synth notes (clipped cleanly inside each frosted lane track)
  for (const n of notes) {
    if (!n || n.lane < 0 || n.lane > 2 || n.y < -28 || n.y > 282) continue;
    const L = lanes[n.lane], y = n.y, prox = Math.max(0, 1 - Math.abs(y - 210) / 30);
    const edgeA = Math.min(1, Math.max(0, (y + 6) / 24)) * Math.min(1, Math.max(0, (254 - y) / 22));
    if (edgeA <= 0.01) continue;
    c.save();
    rr(L.x - 46, 9, 92, 242, 15); c.clip();
    c.globalAlpha = edgeA;
    const tr = c.createLinearGradient(0, y - 28, 0, y);
    tr.addColorStop(0, `rgba(${L.rgb},0)`); tr.addColorStop(1, `rgba(${L.rgb},.28)`);
    rr(L.x - 24, y - 28, 48, 28, 10); c.fillStyle = tr; c.fill();
    if (prox > 0) { rr(L.x - 37, y - 13, 74, 26, 13); c.fillStyle = `rgba(${L.rgb},${prox * .24})`; c.fill(); }
    rr(L.x - 32, y - 7.5, 64, 19, 9.5); c.fillStyle = `rgba(${L.rgb},.24)`; c.fill();
    const ng = c.createLinearGradient(0, y - 10, 0, y + 10);
    ng.addColorStop(0, L.soft); ng.addColorStop(.45, L.main); ng.addColorStop(1, L.deep);
    rr(L.x - 33, y - 10, 66, 20, 10); c.fillStyle = ng; c.fill();
    c.strokeStyle = 'rgba(255,255,255,.82)'; c.lineWidth = 1.4; c.stroke();
    rr(L.x - 25, y - 7.5, 50, 4.5, 2.5); c.fillStyle = 'rgba(255,255,255,.68)'; c.fill();
    rr(L.x - 10, y - 1.5, 20, 3, 1.5); c.fillStyle = '#FFFFFF'; c.fill();
    c.restore();
  }
  c.restore();
}
