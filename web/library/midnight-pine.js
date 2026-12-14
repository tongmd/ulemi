stickerPage([[0,180,36,40],[1,165,116,28],[2,208,146,32],[3,144,172,31],[4,241,216,48],[5,107,211,43]]
  .map(([kind,x,y,size])=>({kind,x,y,size,turn:0})),
  t('星星 红球 金铃 雪花 礼物 蜡烛','Star Bauble Bell Snowflake Gift Candle').split(' '),true);

// Canvas scene
function paint(c, s) {
  s = s || {};
  const pieces = s.pieces || [], sel = s.selected ?? -1, night = s.night !== false, t = s.time || 0;
  const W = 360, H = 260, PI = Math.PI, TAU = PI * 2;
  const gL = (x0, y0, x1, y1, st) => { const g = c.createLinearGradient(x0, y0, x1, y1); st.forEach(([p, col]) => g.addColorStop(p, col)); return g; };
  const gR = (x0, y0, r0, x1, y1, r1, st) => { const g = c.createRadialGradient(x0, y0, r0, x1, y1, r1); st.forEach(([p, col]) => g.addColorStop(p, col)); return g; };
  const ell = (x, y, rx, ry, col) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); };
  c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
  c.fillStyle = gL(0, 0, 0, H, night ? [[0, '#09142b'], [0.5, '#15294f'], [0.85, '#27446e'], [1, '#365882']] : [[0, '#7eb4e6'], [0.55, '#bddcf4'], [0.88, '#eef4f8'], [1, '#f9efe3']]);
  c.fillRect(0, 0, W, H);
  if (night) {
    c.fillStyle = gR(180, 95, 10, 180, 100, 175, [[0, 'rgba(92,208,196,0.16)'], [0.55, 'rgba(72,138,205,0.08)'], [1, 'rgba(15,32,64,0)']]); c.fillRect(0, 0, W, 200);
    for (let i = 0; i < 34; i++) {
      const tw = 0.45 + 0.55 * Math.sin(t * (1.4 + (i % 5) * 0.45) + i * 2.1), sr = i % 4 ? 0.9 : 1.5;
      ell((i * 73.7 + 19) % W, (i * 31.3 + 11) % 142, sr, sr, `rgba(255,248,224,${(0.32 + 0.68 * tw).toFixed(2)})`);
    }
    ell(58, 46, 36, 36, gR(58, 46, 4, 58, 46, 36, [[0, 'rgba(255,245,204,0.42)'], [1, 'rgba(255,245,204,0)']]));
    const mx = 58, my = 46, mr = 14.5, kx = 65, ky = 41, kr = 13;
    const md = Math.hypot(kx - mx, ky - my), ex = (kx - mx) / md, ey = (ky - my) / md;
    const ma = (mr * mr - kr * kr + md * md) / (2 * md), mh = Math.sqrt(Math.max(0, mr * mr - ma * ma));
    const p1x = mx + ma * ex - mh * ey, p1y = my + ma * ey + mh * ex;
    const p2x = mx + ma * ex + mh * ey, p2y = my + ma * ey - mh * ex;
    c.fillStyle = gL(mx - mr, my - mr, mx + mr, my + mr, [[0, '#fff9db'], [1, '#f7dd94']]);
    c.beginPath();
    c.arc(mx, my, mr, Math.atan2(p1y - my, p1x - mx), Math.atan2(p2y - my, p2x - mx), false);
    c.arc(kx, ky, kr, Math.atan2(p2y - ky, p2x - kx), Math.atan2(p1y - ky, p1x - kx), true);
    c.closePath(); c.fill();
  } else {
    ell(58, 46, 46, 46, gR(58, 46, 4, 58, 46, 46, [[0, 'rgba(255,250,224,0.92)'], [0.35, 'rgba(255,240,200,0.4)'], [1, 'rgba(255,240,200,0)']]));
    ell(58, 46, 14, 14, '#fffaf0');
  }
  const ridge = (pts, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, H); pts.forEach(([x, y]) => c.lineTo(x, y)); c.lineTo(W, H); c.closePath(); c.fill(); };
  ridge([[0, 178], [48, 136], [105, 168], [175, 145], [250, 166], [312, 130], [W, 170]], night ? '#1c345a' : '#a8cbe8');
  ridge([[0, 198], [62, 176], [136, 194], [228, 192], [300, 174], [W, 196]], night ? '#27446d' : '#cde2f3');
  [[20, 206, 56], [46, 202, 46], [70, 205, 36], [292, 204, 38], [316, 201, 48], [342, 207, 58]].forEach(([x, y, h]) => {
    c.fillStyle = night ? '#152c4a' : '#6c98b5';
    for (let k = 0; k < 3; k++) { const ty = y - h + k * h * 0.25, w = h * (0.24 + k * 0.11); c.beginPath(); c.moveTo(x, ty); c.lineTo(x - w, ty + h * 0.42); c.lineTo(x + w, ty + h * 0.42); c.closePath(); c.fill(); }
  });
  c.fillStyle = gL(0, 196, 0, H, night ? [[0, '#b9d4ee'], [0.45, '#d7e7f7'], [1, '#9ab8dc']] : [[0, '#ffffff'], [0.55, '#edf5fc'], [1, '#d3e5f5']]);
  c.beginPath(); c.moveTo(0, 208); c.quadraticCurveTo(90, 192, 180, 206); c.quadraticCurveTo(270, 218, W, 200); c.lineTo(W, H); c.lineTo(0, H); c.closePath(); c.fill();
  c.fillStyle = gL(0, 216, 0, H, night ? [[0, '#d8e9fa'], [1, '#adc7e6']] : [[0, '#ffffff'], [1, '#dfeefb']]);
  c.beginPath(); c.moveTo(0, 224); c.quadraticCurveTo(180, 208, W, 226); c.lineTo(W, H); c.lineTo(0, H); c.closePath(); c.fill();
  ell(180, 222, 82, 13, night ? 'rgba(13,26,52,0.42)' : 'rgba(92,132,174,0.24)');
  if (night) ell(180, 152, 118, 92, gR(180, 152, 8, 180, 152, 118, [[0, 'rgba(255,214,128,0.16)'], [1, 'rgba(255,214,128,0)']]));
  // Hero festive pine: (180,37) to (180,220), max width ~215px
  c.fillStyle = gL(164, 194, 196, 220, [[0, '#784b31'], [0.55, '#593420'], [1, '#3e2214']]);
  c.beginPath(); c.moveTo(168, 190); c.lineTo(192, 190); c.quadraticCurveTo(195, 212, 199, 220); c.quadraticCurveTo(180, 223, 161, 220); c.quadraticCurveTo(165, 212, 168, 190); c.fill();
  [[122, 199, 107.5, 6], [88, 162, 83, 5], [58, 124, 58, 4], [37, 88, 34, 3]].forEach(([top, bot, hw, sc], idx) => {
    const step = (hw * 2) / sc;
    const drawTier = (dy) => {
      c.beginPath(); c.moveTo(180, top + dy); c.quadraticCurveTo(180 - hw * 0.45, top + (bot - top) * 0.56 + dy, 180 - hw, bot - 6 + dy);
      for (let k = 0; k < sc; k++) { const lx = 180 - hw + k * step; c.quadraticCurveTo(lx + step * 0.5, bot + 7 + dy, lx + step, bot - 6 + dy); }
      c.quadraticCurveTo(180 + hw * 0.45, top + (bot - top) * 0.56 + dy, 180, top + dy); c.closePath();
    };
    if (idx > 0) { drawTier(5); c.fillStyle = night ? 'rgba(6,24,26,0.42)' : 'rgba(20,66,54,0.22)'; c.fill(); }
    drawTier(0); c.fillStyle = gL(180 - hw * 0.5, top, 180 + hw * 0.6, bot, night ? [[0, '#2c7e6c'], [0.45, '#1d5d51'], [1, '#103c39']] : [[0, '#44a07b'], [0.5, '#2b7c60'], [1, '#1d5a49']]); c.fill();
    c.strokeStyle = night ? 'rgba(218,236,252,0.72)' : 'rgba(255,255,255,0.88)'; c.lineWidth = 3.2; c.lineCap = 'round';
    for (let k = 0; k < sc; k++) { const lx = 180 - hw + k * step + 3, rx = lx + step - 6; c.beginPath(); c.moveTo(lx, bot - 5); c.quadraticCurveTo((lx + rx) * 0.5, bot + 4.5, rx, bot - 5); c.stroke(); }
  });
  [[146, 82, 214, 78, 92], [122, 118, 238, 112, 132], [97, 156, 263, 148, 172], [86, 190, 274, 184, 200]].forEach(([x0, y0, x1, y1, cy], gi) => {
    c.strokeStyle = night ? 'rgba(255,222,148,0.42)' : 'rgba(218,176,92,0.52)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(180, cy, x1, y1); c.stroke();
    for (let j = 1, n = 4 + gi; j < n; j++) {
      const u = j / n, bx = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * 180 + u * u * x1, by = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * cy + u * u * y1;
      const pulse = 0.55 + 0.45 * Math.sin(t * 2.8 + gi * 1.7 + j * 1.3);
      if (night) ell(bx, by, 6.5, 6.5, gR(bx, by, 0.5, bx, by, 6.5, [[0, `rgba(255,228,150,${(0.45 * pulse).toFixed(2)})`], [1, 'rgba(255,228,150,0)']]));
      ell(bx, by, 2.2, 2.2, (j + gi) % 2 ? '#ffe58f' : '#ffb899');
    }
  });
  for (let i = 0; i < 28; i++) {
    const fx = ((i * 53.1 + Math.sin(t * 0.9 + i) * 14 + t * (5 + (i % 4) * 2)) % (W + 20) + W + 20) % (W + 20) - 10;
    const fy = ((i * 37.9 + t * (16 + (i % 5) * 5)) % (H + 16)) - 8, fr = 1.1 + (i % 3) * 0.7;
    ell(fx, fy, fr, fr, `rgba(255,255,255,${night ? 0.72 : 0.85})`);
  }
  pieces.forEach((p, idx) => {
    const r = (p.size || 36) * 0.5, k = p.kind | 0;
    c.save(); c.translate(p.x, p.y); c.rotate(p.turn || 0);
    if (idx === sel) { c.save(); c.setLineDash([4, 3]); c.lineWidth = 1.6; c.strokeStyle = night ? 'rgba(255,245,204,0.88)' : 'rgba(38,72,112,0.72)'; c.beginPath(); c.arc(0, 0, r * 1.16, 0, TAU); c.stroke(); c.restore(); }
    c.shadowColor = 'rgba(10,18,34,0.34)'; c.shadowBlur = r * 0.25; c.shadowOffsetY = r * 0.08;
    if (k === 0) {
      c.fillStyle = gR(-r * 0.2, -r * 0.25, r * 0.1, 0, 0, r, [[0, '#fff7c4'], [0.45, '#ffd048'], [1, '#d98916']]); c.beginPath();
      for (let i = 0; i < 10; i++) { const a = -PI / 2 + i * PI / 5, rad = i % 2 ? r * 0.45 : r * 0.96; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad); }
      c.closePath(); c.fill(); c.shadowColor = 'transparent'; c.strokeStyle = '#a8620b'; c.lineWidth = Math.max(1.2, r * 0.08); c.lineJoin = 'round'; c.stroke();
      ell(-r * 0.14, -r * 0.18, r * 0.18, r * 0.12, 'rgba(255,255,255,0.62)');
    } else if (k === 1) {
      c.fillStyle = '#e8b948'; c.fillRect(-r * 0.2, -r * 0.84, r * 0.4, r * 0.24);
      c.strokeStyle = '#ffd978'; c.lineWidth = Math.max(1.3, r * 0.09); c.beginPath(); c.arc(0, -r * 0.88, r * 0.12, 0, TAU); c.stroke();
      c.fillStyle = gR(-r * 0.26, -r * 0.18, r * 0.08, 0, r * 0.1, r * 0.85, [[0, '#ff9c94'], [0.35, '#e22a3a'], [1, '#7c0f1f']]);
      c.beginPath(); c.arc(0, r * 0.1, r * 0.78, 0, TAU); c.fill(); c.shadowColor = 'transparent';
      c.strokeStyle = 'rgba(255,232,175,0.75)'; c.lineWidth = Math.max(1.2, r * 0.08); c.beginPath(); c.arc(0, r * 0.1, r * 0.76, 0.28, PI - 0.28); c.stroke();
      ell(-r * 0.26, -r * 0.16, r * 0.22, r * 0.13, 'rgba(255,255,255,0.68)');
    } else if (k === 2) {
      ell(0, r * 0.76, r * 0.18, r * 0.18, '#c88016');
      c.fillStyle = gL(-r * 0.7, -r * 0.6, r * 0.7, r * 0.7, [[0, '#fff3b0'], [0.45, '#f2b732'], [1, '#b06d10']]);
      c.beginPath(); c.moveTo(0, -r * 0.72); c.bezierCurveTo(-r * 0.56, -r * 0.7, -r * 0.56, r * 0.2, -r * 0.82, r * 0.62);
      c.quadraticCurveTo(0, r * 0.82, r * 0.82, r * 0.62); c.bezierCurveTo(r * 0.56, r * 0.2, r * 0.56, -r * 0.7, 0, -r * 0.72); c.fill();
      c.shadowColor = 'transparent'; c.strokeStyle = 'rgba(255,252,230,0.78)'; c.lineWidth = Math.max(1.4, r * 0.11); c.lineCap = 'round';
      c.beginPath(); c.moveTo(-r * 0.24, -r * 0.42); c.quadraticCurveTo(-r * 0.34, r * 0.08, -r * 0.48, r * 0.4); c.stroke();
      ell(-r * 0.22, -r * 0.72, r * 0.22, r * 0.13, '#dc3545'); ell(r * 0.22, -r * 0.72, r * 0.22, r * 0.13, '#dc3545'); ell(0, -r * 0.72, r * 0.12, r * 0.12, '#ff7b89');
    } else if (k === 3) {
      c.shadowColor = night ? 'rgba(10,18,34,0.34)' : 'rgba(54,96,142,0.48)'; c.strokeStyle = '#eef8ff'; c.lineWidth = Math.max(2, r * 0.16); c.lineCap = 'round';
      for (let i = 0; i < 6; i++) { c.save(); c.rotate(i * PI / 3); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -r * 0.9); c.moveTo(-r * 0.24, -r * 0.66); c.lineTo(0, -r * 0.44); c.lineTo(r * 0.24, -r * 0.66); c.stroke(); c.restore(); }
      c.shadowColor = 'transparent'; ell(0, 0, r * 0.24, r * 0.24, '#bfe9ff'); ell(0, 0, r * 0.12, r * 0.12, '#ffffff');
    } else if (k === 4) {
      const bw = r * 1.48, bh = r * 1.24, by = -r * 0.42;
      c.fillStyle = '#fff5e4'; c.beginPath(); c.roundRect(-bw / 2, by, bw, bh, r * 0.12); c.fill();
      c.fillStyle = '#f2dfc2'; c.beginPath(); c.roundRect(-bw * 0.54, by - r * 0.16, bw * 1.08, r * 0.34, r * 0.1); c.fill();
      c.shadowColor = 'transparent'; c.fillStyle = '#df3642'; c.fillRect(-r * 0.16, by - r * 0.16, r * 0.32, bh + r * 0.16); c.fillRect(-bw / 2, by + bh * 0.42, bw, r * 0.26);
      c.strokeStyle = '#df3642'; c.lineWidth = Math.max(1.8, r * 0.13);
      c.beginPath(); c.ellipse(-r * 0.26, by - r * 0.3, r * 0.24, r * 0.14, -0.35, 0, TAU); c.stroke();
      c.beginPath(); c.ellipse(r * 0.26, by - r * 0.3, r * 0.24, r * 0.14, 0.35, 0, TAU); c.stroke();
    } else {
      const sway = Math.sin(t * 6.5 + p.x) * r * 0.08;
      ell(0, -r * 0.46, r * 0.72, r * 0.72, gR(0, -r * 0.46, r * 0.06, 0, -r * 0.46, r * 0.72, [[0, 'rgba(255,214,102,0.62)'], [1, 'rgba(255,214,102,0)']]));
      c.fillStyle = gL(-r * 0.3, 0, r * 0.3, 0, [[0, '#fff7e6'], [0.65, '#f2dfb8'], [1, '#d6ba88']]); c.beginPath(); c.roundRect(-r * 0.32, -r * 0.16, r * 0.64, r * 0.92, r * 0.12); c.fill();
      c.shadowColor = 'transparent'; c.fillStyle = '#c88c2b'; c.beginPath(); c.roundRect(-r * 0.56, r * 0.66, r * 1.12, r * 0.22, r * 0.11); c.fill();
      ell(-r * 0.12, -r * 0.04, r * 0.1, r * 0.16, '#fff9ee'); ell(r * 0.14, r * 0.02, r * 0.08, r * 0.12, '#fff9ee');
      c.fillStyle = gL(0, -r * 0.92, 0, -r * 0.16, [[0, '#fff8c9'], [0.45, '#ffb732'], [1, '#e8521a']]);
      c.beginPath(); c.moveTo(sway, -r * 0.92); c.quadraticCurveTo(r * 0.32, -r * 0.42, 0, -r * 0.18); c.quadraticCurveTo(-r * 0.32, -r * 0.42, sway, -r * 0.92); c.fill();
      ell(sway * 0.4, -r * 0.4, r * 0.1, r * 0.16, '#fffbe0');
    }
    c.restore();
  });
  c.restore();
}
