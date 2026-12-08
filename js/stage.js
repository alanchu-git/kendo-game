'use strict';
/* 배경 — 체육관 벽, 현수막과 족자, 대기석 선수, 마루, 경기장 선 */

const Stage = (() => {
  const WALL_Z = -9.5;
  const PLANK = 0.14;
  const planks = [];
  const sitters = [];

  (function build() {
    const r = seeded(7);
    for (let z = WALL_Z; z < 14; z += PLANK) {
      const seams = [];
      let x = -40 + r() * 3;
      while (x < 40) { seams.push(x); x += 1.8 + r() * 2.6; }
      planks.push({ z0: z, z1: z + PLANK, tone: r(), seams });
    }
    for (let x = -15; x <= 15; x += 1.05) {
      sitters.push({
        x: x + (r() - 0.5) * 0.15,
        z: -7.4 + (r() - 0.5) * 0.25,
        dogi: r() < 0.3 ? '#e8e4d9' : r() < 0.5 ? '#2c4f94' : '#1f2a44',
        menOff: r() < 0.15,
      });
    }
  })();

  function plankColor(t) {
    return `rgb(${(194 + t * 24) | 0},${(148 + t * 20) | 0},${(96 + t * 16) | 0})`;
  }

  function floorQuad(ctx, cam, x0, z0, x1, z1) {
    const a = cam.project(x0, 0, z0), b = cam.project(x1, 0, z0), c = cam.project(x1, 0, z1), d = cam.project(x0, 0, z1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
  }

  function drawWall(ctx, cam) {
    const W = CONFIG.W;
    const base = cam.project(0, 0, WALL_Z);
    const s = base.s;
    const yAt = (y) => base.y - y * s;
    const xAt = (x) => CONFIG.W / 2 + (x - cam.x) * s + cam.sx;

    const g = ctx.createLinearGradient(0, yAt(7), 0, base.y);
    g.addColorStop(0, '#dccaa6');
    g.addColorStop(1, '#c9b189');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, base.y);

    // 높은 창
    for (let x = -18; x <= 18; x += 4.5) {
      const x0 = xAt(x - 1.4), x1 = xAt(x + 1.4);
      if (x1 < 0 || x0 > W) continue;
      const y0 = yAt(6.5), y1 = yAt(4.5);
      if (y1 < 0) continue;
      const wg = ctx.createLinearGradient(0, y0, 0, y1);
      wg.addColorStop(0, '#f7f3e8');
      wg.addColorStop(1, '#d9e2e3');
      ctx.fillStyle = wg;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = '#7a5a3a';
      ctx.lineWidth = Math.max(2, s * 0.06);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.lineWidth = Math.max(1, s * 0.03);
      ctx.beginPath();
      for (let k = 1; k < 4; k++) { const xx = lerp(x0, x1, k / 4); ctx.moveTo(xx, y0); ctx.lineTo(xx, y1); }
      ctx.moveTo(x0, (y0 + y1) / 2);
      ctx.lineTo(x1, (y0 + y1) / 2);
      ctx.stroke();
    }

    // 대회 현수막
    {
      const x0 = xAt(-5.4), x1 = xAt(5.4), y0 = yAt(2.62), y1 = yAt(1.92);
      ctx.strokeStyle = '#5b3a22';
      ctx.lineWidth = Math.max(1, s * 0.015);
      ctx.beginPath();
      ctx.moveTo(x0 + 6, y0); ctx.lineTo(x0 + (x1 - x0) * 0.1, yAt(3.3));
      ctx.moveTo(x1 - 6, y0); ctx.lineTo(x1 - (x1 - x0) * 0.1, yAt(3.3));
      ctx.stroke();
      ctx.fillStyle = '#f5f0e3';
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.fillStyle = COLORS.red;
      const band = (y1 - y0) * 0.09;
      ctx.fillRect(x0, y0, x1 - x0, band);
      ctx.fillRect(x0, y1 - band, x1 - x0, band);
      brushText(ctx, TOURNAMENT_NAME, (x0 + x1) / 2, (y0 + y1) / 2 + 1, Math.max(8, (y1 - y0) * 0.46), { color: '#1b1511' });
    }

    // 족자 (검도 글귀)
    const scrolls = [[-9, '克己'], [-13.5, '平常心'], [9, '交劍知愛'], [13.5, '不動心']];
    for (const [x, text] of scrolls) {
      const x0 = xAt(x - 0.5), x1 = xAt(x + 0.5);
      if (x1 < -10 || x0 > W + 10) continue;
      const y0 = yAt(3.05), y1 = yAt(1.35);
      ctx.fillStyle = '#5b3a22';
      ctx.fillRect(x0 - (x1 - x0) * 0.08, y0 - s * 0.05, (x1 - x0) * 1.16, s * 0.06);
      ctx.fillRect(x0 - (x1 - x0) * 0.04, y1, (x1 - x0) * 1.08, s * 0.05);
      ctx.fillStyle = '#c7b48d';
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.fillStyle = '#f1e9d6';
      ctx.fillRect(x0 + (x1 - x0) * 0.1, y0 + (y1 - y0) * 0.06, (x1 - x0) * 0.8, (y1 - y0) * 0.86);
      const chars = [...text];
      const step = ((y1 - y0) * 0.72) / chars.length;
      const fs = Math.max(6, Math.min((x1 - x0) * 0.6, step * 0.92));
      chars.forEach((c, i) => brushText(ctx, c, (x0 + x1) / 2, y0 + (y1 - y0) * 0.1 + step * (i + 0.5), fs, { color: '#1b1511' }));
      sealStamp(ctx, (x0 + x1) / 2, y1 - (y1 - y0) * 0.09, Math.max(4, (x1 - x0) * 0.2), '劍', { alpha: 0.85, rot: 0 });
    }

    // 징두리 나무판
    const wy = yAt(1.2);
    const g2 = ctx.createLinearGradient(0, wy, 0, base.y);
    g2.addColorStop(0, '#6a4428');
    g2.addColorStop(1, '#4a2e1a');
    ctx.fillStyle = g2;
    ctx.fillRect(0, wy, W, base.y - wy);
    ctx.strokeStyle = 'rgba(30,18,8,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -30; x <= 30; x += 0.6) {
      const sx = xAt(x);
      if (sx < 0 || sx > W) continue;
      ctx.moveTo(sx, wy);
      ctx.lineTo(sx, base.y);
    }
    ctx.stroke();
    ctx.fillStyle = '#3a2414';
    ctx.fillRect(0, wy - Math.max(2, s * 0.03), W, Math.max(3, s * 0.04));
  }

  function drawFloor(ctx, cam) {
    const W = CONFIG.W, H = CONFIG.H;
    ctx.lineWidth = 1;
    for (const p of planks) {
      const y0 = cam.project(0, 0, p.z0).y, y1 = cam.project(0, 0, p.z1).y;
      if (y1 < 0 || y0 > H) continue;
      ctx.fillStyle = plankColor(p.tone);
      ctx.fillRect(0, y0, W, y1 - y0 + 0.7);
      ctx.strokeStyle = 'rgba(95,58,26,0.30)';
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.lineTo(W, y0);
      for (const sx of p.seams) {
        const a = cam.project(sx, 0, p.z0);
        if (a.x < -5 || a.x > W + 5) continue;
        const b = cam.project(sx, 0, p.z1);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
    // 마루 윤기
    const wallY = cam.project(0, 0, WALL_Z).y;
    const gl = ctx.createRadialGradient(W / 2, wallY + 40, 10, W / 2, wallY + 40, W * 0.75);
    gl.addColorStop(0, 'rgba(255,242,214,0.22)');
    gl.addColorStop(1, 'rgba(255,242,214,0)');
    ctx.fillStyle = gl;
    ctx.fillRect(0, wallY, W, H - wallY);
  }

  function drawSitter(ctx, cam, p) {
    const g = cam.project(p.x, 0, p.z);
    if (g.x < -80 || g.x > CONFIG.W + 80) return;
    const s = g.s;
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.scale(s, s);
    ctx.fillStyle = p.dogi;
    ctx.beginPath();
    ctx.moveTo(-0.33, 0); ctx.lineTo(0.33, 0); ctx.lineTo(0.23, -0.42); ctx.lineTo(-0.23, -0.42);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = COLORS.bogu;
    ctx.fillRect(-0.21, -0.52, 0.42, 0.17);
    ctx.fillStyle = '#141414';
    ctx.beginPath(); ctx.ellipse(0, -0.69, 0.19, 0.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.dogi;
    ctx.fillRect(-0.29, -0.88, 0.1, 0.34);
    ctx.fillRect(0.19, -0.88, 0.1, 0.34);
    ctx.fillStyle = COLORS.bogu;
    ctx.beginPath(); ctx.arc(-0.21, -0.48, 0.065, 0, Math.PI * 2); ctx.arc(0.21, -0.48, 0.065, 0, Math.PI * 2); ctx.fill();
    if (!p.menOff) {
      ctx.fillStyle = COLORS.bogu;
      ctx.fillRect(-0.25, -0.97, 0.13, 0.19);
      ctx.fillRect(0.12, -0.97, 0.13, 0.19);
      ctx.beginPath(); ctx.ellipse(0, -1.02, 0.15, 0.16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3b2e26';
      ctx.beginPath(); ctx.ellipse(0, -1.01, 0.1, 0.12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = COLORS.metal;
      ctx.lineWidth = 0.014;
      ctx.beginPath();
      for (let i = -4; i <= 4; i++) {
        const y = -1.01 + i * 0.026;
        const hw = Math.sqrt(Math.max(0, 1 - Math.pow((i * 0.026) / 0.12, 2))) * 0.1;
        ctx.moveTo(-hw, y); ctx.lineTo(hw, y);
      }
      ctx.moveTo(0, -1.13); ctx.lineTo(0, -0.89);
      ctx.stroke();
    } else {
      ctx.fillStyle = COLORS.skin;
      ctx.beginPath(); ctx.arc(0, -1.0, 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f2efe6';
      ctx.fillRect(-0.105, -1.1, 0.21, 0.06);
      ctx.fillStyle = COLORS.bogu;
      ctx.beginPath(); ctx.ellipse(0.48, -0.12, 0.13, 0.12, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawCourt(ctx, cam) {
    const C = CONFIG.COURT_HALF, w = 0.07;
    ctx.fillStyle = 'rgba(250,248,240,0.93)';
    floorQuad(ctx, cam, -C, -C, C, -C + w);
    floorQuad(ctx, cam, -C, C - w, C, C);
    floorQuad(ctx, cam, -C, -C, -C + w, C);
    floorQuad(ctx, cam, C - w, -C, C, C);
    const L = CONFIG.START_LINE;
    floorQuad(ctx, cam, -L - 0.035, -0.25, -L + 0.035, 0.25);
    floorQuad(ctx, cam, L - 0.035, -0.25, L + 0.035, 0.25);
    const a = cam.project(-0.16, 0, -0.16), b = cam.project(0.16, 0, 0.16), c = cam.project(-0.16, 0, 0.16), d = cam.project(0.16, 0, -0.16);
    ctx.strokeStyle = 'rgba(250,248,240,0.93)';
    ctx.lineWidth = Math.max(2, a.s * 0.05);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y);
    ctx.stroke();
  }

  function draw(ctx, cam) {
    drawWall(ctx, cam);
    drawFloor(ctx, cam);
    for (const p of sitters) drawSitter(ctx, cam, p);
    // 뒤쪽을 살짝 어둡게 (선수에게 시선이 가도록)
    const wallY = cam.project(0, 0, WALL_Z).y;
    const sitterY = cam.project(0, 0, -6.6).y;
    const haze = ctx.createLinearGradient(0, 0, 0, sitterY);
    haze.addColorStop(0, 'rgba(40,26,14,0.30)');
    haze.addColorStop(1, 'rgba(40,26,14,0.10)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, CONFIG.W, Math.max(wallY, sitterY));
    drawCourt(ctx, cam);
  }

  function vignette(ctx) {
    const W = CONFIG.W, H = CONFIG.H;
    const g = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.35, W / 2, H * 0.55, W * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(20,10,4,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  return { draw, vignette };
})();
