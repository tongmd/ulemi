const car={};
const scene=canvasScene(car);
function obstacle(z) {
  const lanes=shuffle([-1,0,1]);
  car.items.push({kind:'rock',lane:lanes[0],z},{kind:'gem',lane:lanes[1],z});
  if(car.time>20 && Math.random()<.45) car.items.push({kind:'rock',lane:lanes[2],z});
}
function reset() {
  Object.assign(car,{time:0,x:0,lane:0,lean:0,items:[],score:0,lives:3,flash:0,extra:t('耐久 3','Shield 3')});
  obstacle(.6);obstacle(.15);
}
function step(dt) {
  car.time+=dt;
  car.flash=Math.max(0,car.flash-dt);
  car.lean=clamp((car.lane-car.x)*2,-1,1);
  car.x+=clamp(car.lane-car.x,-dt*5,dt*5);
  for(const item of car.items) {
    const z=item.z;
    item.z+=dt*(.32+Math.min(.46,car.time*.011));
    if(z>=1 || item.z<1 || Math.abs(car.x-item.lane)>.48) continue;
    if(item.kind==='gem') car.score+=10;
    else {car.lives--;car.flash=.38;}
  }
  if(car.items.at(-1).z>=.42) obstacle(0);
  car.items=car.items.filter(item=>item.z<1.2);
  car.extra=t('耐久 ','Shield ')+car.lives;
  if(car.lives<=0) return t('耐久耗尽。得分 ','Out of shields. Score ')+car.score;
}
const race=round(car,scene,step,reset);
function steer(lane) { if(race.active()) car.lane=clamp(lane,-1,1); }
scene.canvas.onpointerdown=e=>steer(Math.floor(scene.coords(e).x/120)-1);
hotkeys({ArrowLeft:()=>steer(car.lane-1),ArrowRight:()=>steer(car.lane+1),Space:race.toggle});
root.append(score,scene.canvas,keys(
  btn(t('左','Left'),()=>steer(-1)),btn(t('中','Center'),()=>steer(0)),btn(t('右','Right'),()=>steer(1))),
  race.control,race.status,h('p',null,t('点选车道，收集水晶，绕开落石。三次碰撞后结算。','Tap a lane to catch crystals and dodge rocks. Three hits end the run.')));

// Canvas scene
function paint(c, s) {
  c.save();
  const W = 360, H = 260, HY = 104, CY = 216, TAU = 6.2832;
  const t = Number(s && s.time) || 0, px = Math.max(-1, Math.min(1, Number(s && s.x) || 0));
  const lean = Math.max(-1, Math.min(1, Number(s && s.lean) || 0)), flash = Math.max(0, Number(s && s.flash) || 0);
  const items = (s && s.items) || [], curve = Math.sin(t * 0.55) * 34 - lean * 24;
  const grad = (y0, y1, st) => { const g = c.createLinearGradient(0, y0, 0, y1); st.forEach(([k, v]) => g.addColorStop(k, v)); return g; };
  const poly = (pts, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fill(); };
  const oval = (x, y, rx, ry, col) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); };
  const proj = z => { const f = z * (0.32 + 0.68 * z); return { f, y: HY + f * (CY - HY), hw: 14 + f * 124, cx: 180 - px * 14 * f + curve * (1 - f) * (1 - f) }; };

  // Twilight canyon sky, stars, sun & mesas
  c.fillStyle = grad(0, HY, [[0, '#1B1A3B'], [0.42, '#6A2C59'], [0.78, '#D15743'], [1, '#F6B162']]); c.fillRect(0, 0, W, HY + 2);
  c.fillStyle = 'rgba(255,244,218,0.55)';
  for (const [sx, sy] of [[34, 14], [92, 22], [148, 12], [238, 18], [312, 14], [336, 30]]) c.fillRect(sx, sy, 1.6, 1.6);
  const sunX = 180 + curve * 0.55, halo = c.createRadialGradient(sunX, 76, 6, sunX, 76, 74);
  halo.addColorStop(0, 'rgba(255,232,164,0.88)'); halo.addColorStop(0.45, 'rgba(247,138,78,0.34)'); halo.addColorStop(1, 'rgba(247,138,78,0)');
  c.fillStyle = halo; c.fillRect(0, 0, W, HY + 4); oval(sunX, 76, 21, 21, '#FFE7AA');
  c.fillStyle = 'rgba(255,198,136,0.36)'; c.fillRect(sunX - 58, 56, 44, 3); c.fillRect(sunX + 18, 66, 52, 3); c.fillRect(sunX - 30, 81, 66, 2.5);
  poly([0, HY + 2, 0, 88, 36, 86, 52, 68, 92, 68, 108, 86, 152, 92, 218, 92, 248, 72, 294, 72, 312, 86, 360, 82, 360, HY + 2], '#5E233F');
  poly([0, HY + 2, 0, 74, 24, 74, 42, 94, 84, 96, 110, 82, 134, 82, 148, 100, 224, 100, 240, 84, 266, 84, 286, 97, 326, 76, 360, 76, 360, HY + 2], '#8C312C');
  c.fillStyle = '#DC6F48'; c.fillRect(24, 74, 3, 20); c.fillRect(133, 82, 3, 18); c.fillRect(240, 84, 3, 16); c.fillRect(326, 76, 3, 21);

  // Desert floor & pseudo-3D highway
  c.fillStyle = grad(HY, H, [[0, '#B5472E'], [0.5, '#7E2A20'], [1, '#471616']]); c.fillRect(0, HY, W, H - HY);
  const N = 26, phase = t * 5.4;
  for (let i = 0; i < N; i++) {
    const z0 = (i / N) * 1.24, z1 = ((i + 1) / N) * 1.24, p0 = proj(z0), p1 = proj(z1);
    const band = Math.floor(phase - z0 * 9.5) & 1, y1 = p1.y + 0.7;
    const strip = (a, b, d, e, col) => poly([a, p0.y, b, p0.y, e, y1, d, y1], col);
    if (band) { c.fillStyle = 'rgba(42,10,12,0.14)'; c.fillRect(0, p0.y, W, y1 - p0.y); }
    strip(p0.cx - p0.hw * 1.13, p0.cx + p0.hw * 1.13, p1.cx - p1.hw * 1.13, p1.cx + p1.hw * 1.13, band ? '#E05B3C' : '#F4D8B6');
    strip(p0.cx - p0.hw, p0.cx + p0.hw, p1.cx - p1.hw, p1.cx + p1.hw, band ? '#2A212C' : '#332835');
    strip(p0.cx - p0.hw * 0.94, p0.cx - p0.hw * 0.9, p1.cx - p1.hw * 0.94, p1.cx - p1.hw * 0.9, 'rgba(255,212,164,0.45)');
    strip(p0.cx + p0.hw * 0.9, p0.cx + p0.hw * 0.94, p1.cx + p1.hw * 0.9, p1.cx + p1.hw * 0.94, 'rgba(255,212,164,0.45)');
    if (band) for (const sgn of [-0.31, 0.31]) {
      const w0 = 0.026 * p0.hw, w1 = 0.026 * p1.hw;
      strip(p0.cx + sgn * p0.hw - w0, p0.cx + sgn * p0.hw + w0, p1.cx + sgn * p1.hw - w1, p1.cx + sgn * p1.hw + w1, '#F7BE6D');
    }
    if ((Math.floor(phase - z0 * 9.5) & 3) === 0 && p0.f > 0.05) {
      const sc = 0.2 + p0.f * 0.9;
      for (const side of [-1, 1]) {
        const bx = p0.cx + side * p0.hw * 1.48;
        oval(bx, p0.y, 12 * sc, 5 * sc, '#531A1A'); oval(bx - 2 * sc, p0.y - 2 * sc, 7 * sc, 3 * sc, '#B84A2F');
      }
    }
  }

  // Depth-sorted crystals, boulders & electric off-road racer
  const sorted = items.filter(it => it && it.z > 0.01 && it.z < 1.26).slice().sort((a, b) => a.z - b.z);
  const drawItem = it => {
    const p = proj(it.z), ix = p.cx + it.lane * p.hw * 0.62, iy = p.y, sc = 0.16 + p.f * 0.84;
    if (it.kind === 'gem') {
      const bob = Math.sin(t * 7 + it.lane * 2) * 3.5 * sc, h = 20 * sc, w = 12 * sc, gy = iy - 10 * sc + bob;
      oval(ix, iy + 2 * sc, 13 * sc, 4.5 * sc, 'rgba(24,232,216,0.28)');
      poly([ix, gy - h, ix + w, gy, ix, gy + h * 0.72, ix - w, gy], '#0C8994');
      poly([ix, gy - h, ix + w * 0.45, gy, ix, gy + h * 0.72, ix - w, gy], '#25F0DE');
      poly([ix, gy - h, ix - w * 0.2, gy - h * 0.05, ix - w, gy], '#C9FFF8');
    } else {
      const r = 18 * sc;
      oval(ix, iy + 3 * sc, r * 1.15, r * 0.38, 'rgba(24,8,12,0.48)');
      poly([ix - r, iy + 2 * sc, ix - r * 0.78, iy - r * 0.72, ix - r * 0.12, iy - r * 1.05, ix + r * 0.68, iy - r * 0.76, ix + r, iy + 2 * sc], '#57201E');
      poly([ix - r * 0.78, iy - r * 0.72, ix - r * 0.12, iy - r * 1.05, ix + r * 0.22, iy - r * 0.25, ix - r * 0.65, iy + sc], '#A8422E');
      poly([ix - r * 0.78, iy - r * 0.72, ix - r * 0.12, iy - r * 1.05, ix + r * 0.06, iy - r * 0.65], '#E68A57');
    }
  };
  let drewCar = false;
  const drawCar = () => {
    const p = proj(1), cx = p.cx + px * p.hw * 0.62, jolt = flash > 0 ? Math.sin(flash * 90) * 3 : 0;
    c.save(); c.translate(cx + jolt, CY + Math.sin(t * 28) * 0.7); c.rotate(lean * 0.1);
    oval(0, 12, 34, 9, 'rgba(18,7,12,0.56)'); oval(0, 10, 22, 4.5, 'rgba(42,242,228,0.22)');
    for (const sgn of [-1, 1]) {
      const dust = (t * 9 + (sgn > 0 ? 0.5 : 0)) % 1;
      oval(sgn * (23 + dust * 7), 10 + dust * 5, 4 + dust * 6, 4 + dust * 6, `rgba(218,116,74,${(0.32 * (1 - dust)).toFixed(2)})`);
      c.fillStyle = '#181822'; c.fillRect(sgn * 24 - 6, -3, 12, 16);
      c.fillStyle = '#383B4A'; c.fillRect(sgn * 24 - 4, -1, 8, 4);
    }
    c.fillStyle = '#202633'; c.fillRect(-24, -1, 48, 10);
    poly([-26, 2, -20, -14, -12, -23, 12, -23, 20, -14, 26, 2], '#E8ECE8');
    c.fillStyle = '#EA583A'; c.fillRect(-6, -23, 12, 23);
    poly([-13, -12, -9, -20, 9, -20, 13, -12], '#1E3042');
    c.fillStyle = 'rgba(255,190,118,0.45)'; c.fillRect(-7, -19, 14, 3); c.fillStyle = '#242B38'; c.fillRect(-22, -16, 44, 3);
    c.fillStyle = '#FF4230'; c.fillRect(-21, -7, 42, 4); c.fillStyle = '#FFE3BF'; c.fillRect(-17, -6, 34, 2);
    c.fillStyle = '#3AF5E8'; c.fillRect(-13, 3, 7, 3); c.fillRect(6, 3, 7, 3);
    c.restore();
  };
  for (const it of sorted) { if (!drewCar && it.z > 1) { drawCar(); drewCar = true; } drawItem(it); }
  if (!drewCar) drawCar();
  if (flash > 0) {
    const vig = c.createRadialGradient(W / 2, H / 2, 70, W / 2, H / 2, 220);
    vig.addColorStop(0, 'rgba(255,90,48,0)'); vig.addColorStop(1, `rgba(255,74,42,${Math.min(0.42, flash * 1.15).toFixed(3)})`);
    c.fillStyle = vig; c.fillRect(0, 0, W, H);
  }
  c.restore();
}
