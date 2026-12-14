stickerPage([[2,68,155,53,-.3],[5,170,138,91,.12],[4,274,94,78,.2],[7,93,64,68,-.25],[1,226,206,47,-.2]]
  .map(([kind,x,y,size,turn])=>({kind,x,y,size,turn})),
  t('橙子 星球 猫爪 邮票 向日葵 白鲸 蝴蝶结 纸飞机','Orange Planet Paw Stamp Sunflower Whale Bow Plane').split(' '));

// Canvas scene
function paint(c, s) {
  s = s || {};
  const pieces = s.pieces || [], sel = s.selected ?? -1, paper = ((s.paper | 0) % 3 + 3) % 3;
  const W = 360, H = 260, PI = Math.PI, TAU = PI * 2;
  const gL = (x0, y0, x1, y1, st) => { const g = c.createLinearGradient(x0, y0, x1, y1); st.forEach(([p, col]) => g.addColorStop(p, col)); return g; };
  const gR = (x0, y0, r0, x1, y1, r1, st) => { const g = c.createRadialGradient(x0, y0, r0, x1, y1, r1); st.forEach(([p, col]) => g.addColorStop(p, col)); return g; };
  const ell = (x, y, rx, ry, col, rot = 0) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); c.fill(); };
  c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
  if (paper === 0) {
    c.fillStyle = gL(0, 0, W, H, [[0, '#fcf7ec'], [1, '#f2e8d5']]); c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(164,142,116,0.34)';
    for (let y = 18; y < H; y += 18) for (let x = 18; x < W; x += 18) { c.beginPath(); c.arc(x, y, 0.9, 0, TAU); c.fill(); }
    c.strokeStyle = 'rgba(182,158,132,0.45)'; c.lineWidth = 1.2; c.setLineDash([4, 4]); c.beginPath(); c.roundRect(10, 10, W - 20, H - 20, 10); c.stroke(); c.setLineDash([]);
    [[26, 18, 'rgba(168,205,180,0.68)'], [W - 26, H - 18, 'rgba(246,184,162,0.68)']].forEach(([x, y, col]) => { c.save(); c.translate(x, y); c.rotate(-0.58); c.fillStyle = col; c.fillRect(-26, -7, 52, 14); c.restore(); });
  } else if (paper === 1) {
    c.fillStyle = '#f2faf5'; c.fillRect(0, 0, W, H); c.fillStyle = 'rgba(176,216,196,0.3)';
    for (let x = 0; x < W; x += 24) c.fillRect(x, 0, 12, H); for (let y = 0; y < H; y += 24) c.fillRect(0, y, W, 12);
    c.fillStyle = 'rgba(255,253,247,0.88)'; c.strokeStyle = 'rgba(148,192,170,0.55)'; c.lineWidth = 1.5; c.beginPath(); c.roundRect(14, 14, W - 28, H - 28, 14); c.fill(); c.stroke();
    [[26, 26], [W - 26, 26], [26, H - 26], [W - 26, H - 26]].forEach(([sx, sy]) => {
      c.fillStyle = '#e8c468'; c.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * PI / 4, rd = i % 2 ? 2.2 : 5.5; c[i ? 'lineTo' : 'moveTo'](sx + Math.cos(a) * rd, sy + Math.sin(a) * rd); } c.closePath(); c.fill();
    });
  } else {
    c.fillStyle = gL(0, 0, W, H, [[0, '#dbb992'], [0.55, '#cfa97e'], [1, '#be9568']]); c.fillRect(0, 0, W, H);
    for (let i = 0; i < 110; i++) { c.fillStyle = i % 2 ? 'rgba(92,60,34,0.12)' : 'rgba(255,244,224,0.16)'; c.fillRect((i * 67.3 + 13) % W, (i * 41.9 + 7) % H, 1.8, 1.2); }
    c.strokeStyle = 'rgba(255,246,232,0.55)'; c.lineWidth = 1.4; c.strokeRect(12, 12, W - 24, H - 24);
    [[12, 12, 1, 1], [W - 12, 12, -1, 1], [12, H - 12, 1, -1], [W - 12, H - 12, -1, -1]].forEach(([cx, cy, dx, dy]) => { c.fillStyle = '#6c4932'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + dx * 20, cy); c.lineTo(cx, cy + dy * 20); c.closePath(); c.fill(); });
  }
  const dieCut = (shapes) => {
    c.save(); c.shadowColor = 'rgba(54,38,24,0.22)'; c.shadowBlur = 5; c.shadowOffsetX = 1.2; c.shadowOffsetY = 2.4; c.fillStyle = c.strokeStyle = '#fffdf8'; c.lineWidth = 4.6; c.lineJoin = 'round';
    shapes.forEach(fn => { c.beginPath(); fn(); c.fill(); c.stroke(); }); c.restore();
  };
  const drawSel = (rx, ry, rect) => {
    c.save(); c.setLineDash([4, 3]); c.lineWidth = 1.5; [['rgba(255,255,255,0.85)', 0], ['rgba(78,60,74,0.62)', 2]].forEach(([col, off]) => { c.strokeStyle = col; c.lineDashOffset = off; c.beginPath(); rect ? c.roundRect(-rx, -ry, rx * 2, ry * 2, 7) : c.arc(0, 0, rx, 0, TAU); c.stroke(); }); c.restore();
  };
  pieces.forEach((p, idx) => {
    const sz = p.size || 40, r = sz * 0.5, k = p.kind | 0;
    c.save(); c.translate(p.x, p.y); c.rotate(p.turn || 0);
    if (p.text) {
      const txt = String(p.text), fs = Math.max(10, sz * 0.54);
      c.font = `700 ${fs}px "Hiragino Maru Gothic ProN","PingFang SC","SF Pro Rounded",ui-rounded,system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      const mw = Math.max(1, c.measureText(txt).width), sc = Math.min(1, (sz * 3) / mw);
      c.save(); c.scale(sc, sc); c.shadowColor = 'rgba(52,38,26,0.2)'; c.shadowBlur = 4; c.shadowOffsetY = 2;
      c.lineJoin = 'round'; c.lineWidth = Math.max(3, fs * 0.28); c.strokeStyle = '#fffdf8'; c.strokeText(txt, 0, 0);
      c.shadowColor = 'transparent'; c.fillStyle = '#3e2f3c'; c.fillText(txt, 0, 0); c.restore();
      if (idx === sel) drawSel(mw * sc * 0.5 + 7, fs * sc * 0.62 + 4, true); c.restore(); return;
    }
    if (idx === sel) drawSel(r * 1.18, r * 1.18, false);
    if (k === 0) {
      dieCut([() => c.arc(0, r * 0.1, r * 0.78, 0, TAU), () => c.ellipse(r * 0.3, -r * 0.68, r * 0.34, r * 0.16, -0.45, 0, TAU), () => c.ellipse(-r * 0.22, -r * 0.62, r * 0.22, r * 0.11, 0.4, 0, TAU)]);
      ell(0, r * 0.1, r * 0.78, r * 0.75, gR(-r * 0.26, -r * 0.18, r * 0.08, 0, r * 0.12, r * 0.85, [[0, '#ffd464'], [0.45, '#ff8e26'], [1, '#d95314']]));
      ell(-r * 0.28, -r * 0.15, r * 0.2, r * 0.11, 'rgba(255,255,255,0.52)', -0.5);
      [[-0.36, 0.28], [-0.14, 0.44], [0.24, 0.36], [0.42, 0.12], [0.14, 0.1]].forEach(([dx, dy]) => ell(dx * r, dy * r, r * 0.04, r * 0.04, 'rgba(176,56,8,0.34)'));
      c.strokeStyle = '#6c4223'; c.lineWidth = Math.max(1.6, r * 0.1); c.lineCap = 'round'; c.beginPath(); c.moveTo(0, -r * 0.58); c.quadraticCurveTo(-r * 0.06, -r * 0.82, -r * 0.16, -r * 0.88); c.stroke();
      ell(r * 0.3, -r * 0.68, r * 0.34, r * 0.16, '#43a065', -0.45); ell(-r * 0.22, -r * 0.62, r * 0.22, r * 0.11, '#5ec27e', 0.4);
    } else if (k === 1) {
      dieCut([() => c.arc(0, 0, r * 0.64, 0, TAU), () => c.ellipse(0, 0, r * 0.95, r * 0.27, -0.34, 0, TAU)]);
      const ring = (a0, a1) => { c.strokeStyle = '#f8d27a'; c.lineWidth = Math.max(2.6, r * 0.17); c.beginPath(); c.ellipse(0, 0, r * 0.94, r * 0.27, -0.34, a0, a1); c.stroke(); };
      ring(PI, TAU); c.save(); c.beginPath(); c.arc(0, 0, r * 0.63, 0, TAU); c.clip();
      c.fillStyle = gL(-r * 0.6, -r * 0.6, r * 0.6, r * 0.6, [[0, '#8d82ee'], [0.5, '#ef8fa9'], [1, '#ffd088']]); c.fillRect(-r, -r, r * 2, r * 2);
      c.strokeStyle = 'rgba(255,255,255,0.38)'; c.lineWidth = r * 0.13; c.beginPath(); c.moveTo(-r, -r * 0.18); c.quadraticCurveTo(0, -r * 0.38, r, -r * 0.08); c.moveTo(-r, r * 0.26); c.quadraticCurveTo(0, r * 0.08, r, r * 0.36); c.stroke(); c.restore();
      ring(0, PI); ell(-r * 0.68, -r * 0.56, r * 0.07, r * 0.07, '#ffd972'); ell(r * 0.72, r * 0.44, r * 0.06, r * 0.06, '#fff3b8');
    } else if (k === 2) {
      const toes = [[-0.56, -0.14, -0.35], [-0.22, -0.46, -0.12], [0.22, -0.46, 0.12], [0.56, -0.14, 0.35]];
      dieCut([() => c.ellipse(0, r * 0.22, r * 0.66, r * 0.54, 0, 0, TAU), ...toes.map(([tx, ty, a]) => () => c.ellipse(tx * r, ty * r, r * 0.24, r * 0.3, a, 0, TAU))]);
      ell(0, r * 0.22, r * 0.65, r * 0.52, gL(0, -r * 0.3, 0, r * 0.75, [[0, '#fff7eb'], [1, '#ead4bc']]));
      toes.forEach(([tx, ty, a]) => ell(tx * r, ty * r, r * 0.23, r * 0.29, '#fff4e5', a));
      ell(0, r * 0.28, r * 0.38, r * 0.28, '#ff98ae'); ell(-r * 0.15, r * 0.16, r * 0.16, r * 0.14, '#ff98ae'); ell(r * 0.15, r * 0.16, r * 0.16, r * 0.14, '#ff98ae'); ell(-r * 0.12, r * 0.18, r * 0.09, r * 0.06, 'rgba(255,255,255,0.5)');
      toes.forEach(([tx, ty, a]) => { ell(tx * r, ty * r + r * 0.02, r * 0.13, r * 0.18, '#ff98ae', a); ell(tx * r - r * 0.03, ty * r - r * 0.04, r * 0.04, r * 0.05, 'rgba(255,255,255,0.55)'); });
    } else if (k === 3) {
      const sw = r * 1.44, sh = r * 1.72, ix = -sw * 0.37, iy = -sh * 0.38, iw = sw * 0.74, ih = sh * 0.76;
      dieCut([() => c.roundRect(-sw * 0.52, -sh * 0.52, sw * 1.04, sh * 1.04, r * 0.08)]); c.fillStyle = '#f8efd9'; c.fillRect(-sw / 2, -sh / 2, sw, sh);
      for (let i = -2; i <= 2; i++) { ell(i * sw * 0.22, -sh / 2, r * 0.075, r * 0.075, '#fffdf8'); ell(i * sw * 0.22, sh / 2, r * 0.075, r * 0.075, '#fffdf8'); }
      for (let i = -3; i <= 3; i++) { ell(-sw / 2, i * sh * 0.16, r * 0.075, r * 0.075, '#fffdf8'); ell(sw / 2, i * sh * 0.16, r * 0.075, r * 0.075, '#fffdf8'); }
      c.save(); c.beginPath(); c.rect(ix, iy, iw, ih); c.clip();
      c.fillStyle = gL(0, iy, 0, iy + ih, [[0, '#6aa9e2'], [0.55, '#ffd094'], [1, '#f4997d']]); c.fillRect(ix, iy, iw, ih); ell(ix + iw * 0.72, iy + ih * 0.28, r * 0.18, r * 0.18, '#fff2b0');
      c.fillStyle = '#4c8e74'; c.beginPath(); c.moveTo(ix, iy + ih); c.quadraticCurveTo(ix + iw * 0.35, iy + ih * 0.48, ix + iw * 0.75, iy + ih * 0.78); c.lineTo(ix + iw, iy + ih); c.fill();
      c.fillStyle = '#2d6864'; c.beginPath(); c.moveTo(ix + iw * 0.28, iy + ih); c.quadraticCurveTo(ix + iw * 0.76, iy + ih * 0.56, ix + iw, iy + ih * 0.76); c.lineTo(ix + iw, iy + ih); c.fill();
      c.strokeStyle = 'rgba(72,56,48,0.34)'; c.lineWidth = 1; c.beginPath(); c.arc(ix + iw * 0.85, iy + ih * 0.2, r * 0.32, 0, TAU); c.stroke(); c.restore();
    } else if (k === 4) {
      dieCut([() => c.arc(0, 0, r * 0.88, 0, TAU)]);
      for (let i = 0; i < 12; i++) { c.save(); c.rotate(i * TAU / 12 + PI / 12); ell(0, -r * 0.58, r * 0.19, r * 0.35, '#f29c1f'); c.restore(); }
      for (let i = 0; i < 12; i++) { c.save(); c.rotate(i * TAU / 12); ell(0, -r * 0.58, r * 0.17, r * 0.36, '#ffd73b'); c.restore(); }
      ell(0, 0, r * 0.42, r * 0.42, gR(-r * 0.1, -r * 0.1, r * 0.05, 0, 0, r * 0.44, [[0, '#724628'], [0.65, '#4b2a16'], [1, '#2f180b']]));
      for (let i = 0; i < 10; i++) { const a = i * TAU / 10; ell(Math.cos(a) * r * 0.24, Math.sin(a) * r * 0.24, r * 0.045, r * 0.045, '#cfa062'); } ell(0, 0, r * 0.08, r * 0.08, '#9b6b3e');
    } else if (k === 5) {
      const whale = () => {
        c.moveTo(-r * 0.74, r * 0.22); c.bezierCurveTo(-r * 0.82, -r * 0.36, -r * 0.28, -r * 0.64, r * 0.26, -r * 0.38); c.bezierCurveTo(r * 0.58, -r * 0.22, r * 0.66, r * 0.1, r * 0.84, -r * 0.14);
        c.quadraticCurveTo(r * 0.94, r * 0.16, r * 0.68, r * 0.26); c.quadraticCurveTo(r * 0.92, r * 0.38, r * 0.74, r * 0.52); c.bezierCurveTo(r * 0.44, r * 0.48, r * 0.18, r * 0.52, -r * 0.36, r * 0.46); c.quadraticCurveTo(-r * 0.68, r * 0.44, -r * 0.74, r * 0.22); c.closePath();
      };
      dieCut([whale]); c.beginPath(); whale(); c.fillStyle = gL(-r * 0.6, -r * 0.5, r * 0.4, r * 0.5, [[0, '#ffffff'], [0.6, '#eaf4fc'], [1, '#c8e1f5']]); c.fill();
      c.strokeStyle = '#9dbbd4'; c.lineWidth = Math.max(1, r * 0.06); c.stroke();
      ell(-r * 0.1, r * 0.38, r * 0.22, r * 0.11, '#d7eaf8', 0.38); ell(-r * 0.44, -r * 0.02, r * 0.08, r * 0.09, '#2b3952'); ell(-r * 0.46, -r * 0.05, r * 0.028, r * 0.028, '#ffffff');
      ell(-r * 0.3, r * 0.12, r * 0.1, r * 0.06, 'rgba(255,152,172,0.55)'); c.strokeStyle = '#536c88'; c.lineWidth = Math.max(1.1, r * 0.06); c.lineCap = 'round'; c.beginPath(); c.arc(-r * 0.58, r * 0.14, r * 0.14, 0.2, 1.35); c.stroke();
      ell(-r * 0.34, -r * 0.72, r * 0.07, r * 0.11, '#84c9f4', -0.3); ell(-r * 0.16, -r * 0.74, r * 0.06, r * 0.1, '#84c9f4', 0.3);
    } else if (k === 6) {
      const bow = () => {
        c.moveTo(0, -r * 0.1); c.bezierCurveTo(-r * 0.34, -r * 0.72, -r * 0.94, -r * 0.56, -r * 0.88, -r * 0.06); c.bezierCurveTo(-r * 0.84, r * 0.34, -r * 0.34, r * 0.26, 0, r * 0.1);
        c.bezierCurveTo(r * 0.34, r * 0.26, r * 0.84, r * 0.34, r * 0.88, -r * 0.06); c.bezierCurveTo(r * 0.94, -r * 0.56, r * 0.34, -r * 0.72, 0, -r * 0.1);
        c.moveTo(-r * 0.18, r * 0.12); c.lineTo(-r * 0.58, r * 0.82); c.lineTo(-r * 0.34, r * 0.68); c.lineTo(-r * 0.22, r * 0.86); c.lineTo(0, r * 0.18); c.lineTo(r * 0.22, r * 0.86); c.lineTo(r * 0.34, r * 0.68); c.lineTo(r * 0.58, r * 0.82); c.lineTo(r * 0.18, r * 0.12);
      };
      dieCut([bow]); c.beginPath(); bow(); c.fillStyle = gL(0, -r * 0.6, 0, r * 0.85, [[0, '#ff9cb5'], [0.48, '#e84c74'], [1, '#b82850']]); c.fill();
      ell(-r * 0.44, -r * 0.1, r * 0.26, r * 0.11, 'rgba(130,18,52,0.28)', -0.2); ell(r * 0.44, -r * 0.1, r * 0.26, r * 0.11, 'rgba(130,18,52,0.28)', 0.2);
      ell(-r * 0.48, -r * 0.26, r * 0.18, r * 0.07, 'rgba(255,240,245,0.52)', -0.35); ell(r * 0.48, -r * 0.26, r * 0.18, r * 0.07, 'rgba(255,240,245,0.52)', 0.35);
      ell(0, 0, r * 0.22, r * 0.24, '#f35f84'); ell(-r * 0.05, -r * 0.07, r * 0.08, r * 0.06, 'rgba(255,240,245,0.52)');
    } else {
      c.strokeStyle = 'rgba(106,136,174,0.6)'; c.lineWidth = Math.max(1.3, r * 0.07); c.setLineDash([3, 3]); c.beginPath(); c.moveTo(-r * 0.4, r * 0.38); c.quadraticCurveTo(-r * 0.82, r * 0.72, -r * 0.96, r * 0.46); c.stroke(); c.setLineDash([]);
      const plane = () => { c.moveTo(r * 0.88, -r * 0.62); c.lineTo(-r * 0.86, -r * 0.06); c.lineTo(-r * 0.24, r * 0.24); c.lineTo(-r * 0.16, r * 0.64); c.lineTo(r * 0.12, r * 0.36); c.lineTo(r * 0.42, r * 0.54); c.closePath(); };
      dieCut([plane]);
      const tri = (pts, col) => { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * r, y * r)); c.closePath(); c.fill(); };
      tri([[0.88, -0.62], [-0.86, -0.06], [-0.24, 0.24]], '#ffffff'); tri([[0.88, -0.62], [-0.24, 0.24], [-0.16, 0.64]], '#9bb5d6');
      tri([[0.88, -0.62], [-0.16, 0.64], [0.12, 0.36]], '#6b88ae'); tri([[0.88, -0.62], [-0.24, 0.24], [0.42, 0.54]], '#e4effc');
      c.beginPath(); plane(); c.strokeStyle = 'rgba(84,108,142,0.45)'; c.lineWidth = Math.max(1, r * 0.05); c.stroke();
    }
    c.restore();
  });
  c.restore();
}
