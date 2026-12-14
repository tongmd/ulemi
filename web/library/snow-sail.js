const rider={};
const scene=canvasScene(rider);
function reset() {
  Object.assign(rider,{distance:0,height:0,speed:0,angle:0,spin:0,flash:0,score:0,extra:'0 m',
    items:[{kind:'rock',x:298,y:9},{kind:'gem',x:298,y:90}]});
}
function step(dt) {
  const dx=Math.min(192,107+rider.distance*.015)*dt;
  rider.distance+=dx;
  rider.extra=Math.floor(rider.distance/18)+' m';
  rider.speed-=1040*dt;
  rider.height=Math.max(0,rider.height+rider.speed*dt);
  if(rider.spin>0) {
    rider.spin=Math.max(0,rider.spin-dt);
    rider.angle=2*Math.PI*(1-rider.spin/.55);
    if(rider.spin===0) {rider.angle=0;rider.score+=8;}
    else if(!rider.height) return t('旋转未完成，落地摔倒了','Missed the landing');
  }
  let crash=false;
  for (const item of rider.items) {
    item.x-=dx;
    if(item.kind==='rock') {
      if(Math.abs(item.x-75)<16 && rider.height<18) crash=true;
      if(item.x<55 && item.x+dx>=55) rider.score+=5;
    } else if(!item.taken && Math.hypot(item.x-75,item.y-rider.height-14)<23) {
      item.taken=true;rider.score+=12;
    }
  }
  const edge=rider.items.at(-1).x;
  if(edge<194) {
    const x=edge+214+Math.random()*77;
    rider.items.push({kind:'rock',x,y:9},{kind:'gem',x:x+15,y:99});
  }
  rider.items=rider.items.filter(item=>item.x>-15&&!item.taken);
  if(crash) return t('撞到雪堆，滑行结束','You hit a snow bank');
}
const ride=round(rider,scene,step,reset);
function jump() {
  if(!ride.active()) return;
  if(!rider.height) rider.speed=480;
  else if(!rider.spin && rider.speed>0) rider.spin=.55;
}
scene.canvas.onpointerdown=jump;
hotkeys({Space:()=>ride.active()?jump():ride.toggle(),ArrowUp:jump});
root.append(score,scene.canvas,keys(ride.control,btn(t('起跳或翻转','Jump or flip'),jump,'primary')),ride.status,
  h('p',null,t('点画面跳过雪堆，腾空后快速再点一次翻转。落地前要完成整圈。','Tap to jump. Tap again early in the climb to finish a full flip before landing.')));

// Canvas scene
function paint(c, s) {
  c.save();
  const W = 360, H = 260, GY = 212, PX = 75, TAU = 6.2832;
  const dist = Number(s && s.distance) || 0, h = Math.max(0, Number(s && s.height) || 0);
  const ang = Number(s && s.angle) || 0, flash = Math.max(0, Number(s && s.flash) || 0), items = (s && s.items) || [];
  const grad = (y0, y1, st) => { const g = c.createLinearGradient(0, y0, 0, y1); st.forEach(([k, v]) => g.addColorStop(k, v)); return g; };
  const poly = (pts, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fill(); };
  const oval = (x, y, rx, ry, col) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); };

  // Alpine sunrise sky, alpenglow sun & drifting cirrus
  c.fillStyle = grad(0, GY, [[0, '#184770'], [0.45, '#4684B5'], [0.82, '#A7D6E8'], [1, '#FCE2CC']]); c.fillRect(0, 0, W, GY + 2);
  const halo = c.createRadialGradient(292, 50, 6, 292, 50, 72);
  halo.addColorStop(0, 'rgba(255,246,214,0.92)'); halo.addColorStop(0.4, 'rgba(255,216,170,0.34)'); halo.addColorStop(1, 'rgba(255,216,170,0)');
  c.fillStyle = halo; c.fillRect(210, 0, 150, 130); oval(292, 50, 14, 14, '#FFF9E3');
  for (let i = 0; i < 3; i++) oval(((380 - ((dist * 0.04 + i * 135) % 440)) + 440) % 440 - 40, 34 + i * 18, 34 - i * 5, 4.5, 'rgba(255,250,242,0.38)');

  // Faceted parallax alpine mountain ranges & spruce foothills
  const ridge = (spd, span, defs, sh, lit) => {
    const off = ((dist * spd) % span + span) % span;
    for (let k = -1; k <= Math.ceil(W / span) + 1; k++) for (const [dx, topY, hw, skew] of defs) {
      const px = k * span - off + dx;
      poly([px - hw, GY, px, topY, px + skew, GY], sh);
      poly([px, topY, px + hw, GY, px + skew, GY], lit);
    }
  };
  ridge(0.07, 260, [[52, 68, 92, 16], [156, 86, 84, -12], [228, 60, 96, 18]], '#7BA4C4', '#F9E3D7');
  ridge(0.18, 220, [[34, 114, 78, 12], [116, 102, 82, 14], [192, 124, 70, -8]], '#467499', '#EBF6FC');
  const hillOff = ((dist * 0.36) % 180 + 180) % 180, treeOff = ((dist * 0.48) % 90 + 90) % 90;
  c.fillStyle = '#D3EAF6'; c.beginPath(); c.moveTo(0, GY);
  for (let x = 0; x <= W + 18; x += 18) c.lineTo(x, 186 + Math.sin((x + hillOff) * 0.0349) * 10);
  c.lineTo(W, GY); c.closePath(); c.fill();
  for (let k = -1; k <= 5; k++) {
    const tx = k * 90 - treeOff + 32, th = 22 + ((k & 1) ? 8 : 0), ty = 198 + ((k & 1) ? 4 : 0);
    poly([tx, ty - th, tx - 10, ty, tx + 10, ty], '#1E4A5A');
    poly([tx, ty - th, tx + 3, ty - th * 0.45, tx + 8, ty - th * 0.35], '#EBF7FC');
  }

  // Groomed snow piste & scrolling contours
  c.fillStyle = grad(GY, H, [[0, '#FFFFFF'], [0.28, '#DCF0F9'], [1, '#A5C8DE']]); c.fillRect(0, GY, W, H - GY);
  c.fillStyle = '#FFFFFF'; c.fillRect(0, GY - 1, W, 3);
  const gOff = ((dist) % 64 + 64) % 64;
  c.strokeStyle = 'rgba(120,168,198,0.34)'; c.lineWidth = 1.5;
  for (let x = -64; x < W + 64; x += 64) { c.beginPath(); c.moveTo(x - gOff, GY + 11); c.quadraticCurveTo(x - gOff + 22, GY + 24, x - gOff + 48, GY + 15); c.stroke(); }

  // Stars ('gem') & snow-capped frost boulders ('rock')
  for (const it of items) {
    if (!it || it.x < -22 || it.x > W + 22) continue;
    const ix = it.x, iy = GY - (Number(it.y) || 0);
    if (it.kind === 'gem') {
      const glow = c.createRadialGradient(ix, iy, 2, ix, iy, 16);
      glow.addColorStop(0, 'rgba(255,222,102,0.52)'); glow.addColorStop(1, 'rgba(255,222,102,0)'); oval(ix, iy, 16, 16, glow);
      c.save(); c.translate(ix, iy); c.rotate(dist * 0.03 + ix * 0.02);
      c.fillStyle = '#F7B733'; c.strokeStyle = '#C77A12'; c.lineWidth = 1.2; c.beginPath();
      for (let i = 0; i < 10; i++) { const r = (i & 1) ? 4.6 : 10.6, a = i * Math.PI / 5 - Math.PI / 2; if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r); else c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      c.closePath(); c.fill(); c.stroke(); oval(-1.5, -1.5, 3, 3, '#FFF8CC'); c.restore();
    } else {
      oval(ix, Math.min(GY + 2, iy + 10), 13, 3.5, 'rgba(42,76,104,0.22)');
      poly([ix - 11, iy + 9, ix - 8, iy - 4, ix - 1, iy - 11, ix + 8, iy - 5, ix + 11, iy + 9], '#334C63');
      poly([ix - 1, iy - 11, ix + 8, iy - 5, ix + 11, iy + 9, ix + 1, iy + 9], '#587896');
      poly([ix - 8, iy - 4, ix - 1, iy - 11, ix + 8, iy - 5, ix + 4, iy - 1, ix - 1, iy - 4, ix - 5, iy], '#F7FCFF');
    }
  }

  // Snowboarder shadow, powder spray & expressive rider with flowing scarf
  oval(PX, GY + 2, Math.max(7, 21 - h * 0.11), 3.4, `rgba(38,74,104,${Math.max(0.05, 0.25 - h * 0.0018).toFixed(3)})`);
  if (h < 7) for (let i = 0; i < 4; i++) {
    const sp = (dist * 0.12 + i * 0.27) % 1;
    oval(PX - 16 - sp * 20, GY - 1 - Math.sin(sp * Math.PI) * 9, 2.2 + sp * 2.5, 2.2 + sp * 2.5, `rgba(255,255,255,${(0.85 * (1 - sp)).toFixed(2)})`);
  }
  const tuck = Math.min(1, h / 46), bob = h < 1 ? Math.sin(dist * 0.09) * 1.1 : 0;
  c.save(); c.translate(PX, GY - h - 13.5 + bob); c.rotate(ang); c.lineCap = 'round'; c.lineJoin = 'round';
  const w1 = Math.sin(dist * 0.14) * 3.5 + h * 0.05, w2 = Math.cos(dist * 0.14) * 5 + h * 0.08;
  c.strokeStyle = '#F24E3E'; c.lineWidth = 4.2; c.beginPath(); c.moveTo(-2, -10); c.quadraticCurveTo(-15, -13 + w1, -29, -8 + w2); c.stroke();
  c.strokeStyle = '#FFF2D6'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-6, -10.5); c.quadraticCurveTo(-16, -13 + w1, -27, -8.2 + w2); c.stroke();
  c.strokeStyle = '#1E3145'; c.lineWidth = 4.5; c.beginPath(); c.moveTo(-3, 0); c.lineTo(-9, 6 - tuck * 2); c.lineTo(-7, 11); c.moveTo(3, 0); c.lineTo(10, 5 - tuck * 2); c.lineTo(8, 11); c.stroke();
  c.strokeStyle = '#1D5752'; c.lineWidth = 4; c.beginPath(); c.moveTo(-1, -8); c.lineTo(-12, -4 + tuck * 3); c.moveTo(3, -8); c.lineTo(13, -6 + tuck * 8); c.stroke();
  poly([-7, -11, 6, -11, 5, 2, -6, 2], '#236E67'); c.fillStyle = '#F2B84B'; c.fillRect(-6, -11, 12, 4.5);
  oval(1, -16.5, 5.2, 5.2, '#F7CAA8');
  c.fillStyle = '#D94436'; c.beginPath(); c.arc(0.5, -18, 5.5, Math.PI, 0); c.fill(); oval(-4.5, -22, 2.2, 2.2, '#D94436');
  c.fillStyle = '#FFB74D'; c.fillRect(1.5, -18.2, 5.2, 3.2); c.fillStyle = '#FFF8E1'; c.fillRect(2.5, -17.8, 2.2, 1.2);
  c.strokeStyle = '#1C2636'; c.lineWidth = 4.6; c.beginPath(); c.moveTo(-18, 10.5); c.quadraticCurveTo(-15, 12.6, -10, 12.6); c.lineTo(11, 12.6); c.quadraticCurveTo(16, 12.6, 19.5, 9.8); c.stroke();
  c.strokeStyle = '#E84A3C'; c.lineWidth = 2.6; c.stroke();
  c.restore();

  // Snowflakes & impact flash
  for (let i = 0; i < 10; i++) oval(((360 - ((dist * 0.72 + i * 53) % 370)) + 370) % 370, 18 + (i * 21 + Math.sin(dist * 0.03 + i) * 8) % 188, (i & 1) ? 1.5 : 1, (i & 1) ? 1.5 : 1, 'rgba(255,255,255,0.68)');
  if (flash > 0) {
    const vig = c.createRadialGradient(W / 2, H / 2, 70, W / 2, H / 2, 220);
    vig.addColorStop(0, 'rgba(235,76,58,0)'); vig.addColorStop(1, `rgba(235,76,58,${Math.min(0.42, flash * 1.15).toFixed(3)})`);
    c.fillStyle = vig; c.fillRect(0, 0, W, H);
  }
  c.restore();
}
