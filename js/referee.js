'use strict';
/*
 * 심판 — 주심 1명, 부심 2명 (규칙 제5조). 카메라를 보고 선 정면 모습.
 * 화면 왼쪽 손에는 왼쪽 선수의 색 깃발, 오른쪽 손에는 오른쪽 선수의 색 깃발을 듭니다.
 * 팔 각도: 0 = 옆으로 수평, +π/2 = 위, -π/2 = 아래, 그보다 작으면 몸 앞으로 교차
 */

const ARM = { idle: -1.32, raise: 0.72, up: 1.5, point: -0.55, forward: -0.25, cross: 2.05 };   // cross: 위로 넘겨 머리 위에서 엇갈림

class Referee {
  constructor(chief, x, z) {
    this.chief = chief;
    this.x = x; this.z = z; this.tx = x;
    this.arm = { L: ARM.idle, R: ARM.idle };
    this.target = { L: ARM.idle, R: ARM.idle };
    this.len = { L: 1, R: 1 };
    this.tlen = { L: 1, R: 1 };
    this.wave = 0;
    this.waveT = 0;
    this.hold = 0;
  }
  set(L, R, lenL = 1, lenR = 1, hold = 0) {
    this.target.L = L; this.target.R = R;
    this.tlen.L = lenL; this.tlen.R = lenR;
    this.wave = 0;
    this.hold = hold;
  }
  idle() { this.set(ARM.idle, ARM.idle); }
  raise(side, hold = 0) { this.set(side === 'L' ? ARM.raise : ARM.idle, side === 'R' ? ARM.raise : ARM.idle, 1, 1, hold); }
  waveFlags(t = 1.0) { this.wave = t; this.waveT = 0; this.hold = 0; }

  update(dt) {
    if (this.wave > 0) {      // 무효: 깃발을 앞 아래에서 좌우로 흔듦
      this.wave -= dt;
      this.waveT += dt;
      const sw = Math.sin(this.waveT * 13) * 0.42;
      this.target.L = -2.05 + sw;
      this.target.R = -2.05 - sw;
      this.tlen.L = this.tlen.R = 0.85;
      if (this.wave <= 0) this.idle();
    } else if (this.hold > 0) {
      this.hold -= dt;
      if (this.hold <= 0) this.idle();
    }
    const k = 1 - Math.pow(0.0004, dt);
    for (const s of ['L', 'R']) {
      this.arm[s] = lerp(this.arm[s], this.target[s], k);
      this.len[s] = lerp(this.len[s], this.tlen[s], k);
    }
    this.x = approach(this.x, this.tx, 2.8 * dt);
  }

  draw(ctx, cam, leftColor, rightColor) {
    const g = cam.project(this.x, 0, this.z), s = g.s;
    if (g.x < -0.8 * s || g.x > CONFIG.W + 0.8 * s) return;
    ctx.fillStyle = 'rgba(52,30,12,0.22)';
    ctx.beginPath();
    ctx.ellipse(g.x, g.y, 0.36 * s, 0.07 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.scale(s, -s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // 다리·구두
    ctx.fillStyle = '#5d6068';
    ctx.fillRect(-0.15, 0.05, 0.13, 0.86);
    ctx.fillRect(0.02, 0.05, 0.13, 0.86);
    ctx.fillStyle = '#141414';
    for (const x of [-0.085, 0.085]) {
      ctx.beginPath();
      ctx.ellipse(x, 0.035, 0.08, 0.04, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 상의
    ctx.fillStyle = '#1e2740';
    ctx.beginPath();
    ctx.moveTo(-0.22, 1.43); ctx.lineTo(0.22, 1.43); ctx.lineTo(0.2, 0.8); ctx.lineTo(-0.2, 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f1efe9';
    ctx.beginPath();
    ctx.moveTo(-0.065, 1.43); ctx.lineTo(0.065, 1.43); ctx.lineTo(0, 1.22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#7d1a22';
    ctx.beginPath();
    ctx.moveTo(-0.018, 1.41); ctx.lineTo(0.018, 1.41); ctx.lineTo(0.026, 1.25); ctx.lineTo(0, 1.21); ctx.lineTo(-0.026, 1.25);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#121828';
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(-0.065, 1.43); ctx.lineTo(0, 1.16); ctx.lineTo(0.065, 1.43);
    ctx.moveTo(0, 1.16); ctx.lineTo(0, 0.82);
    ctx.stroke();
    // 머리
    ctx.fillStyle = COLORS.skin;
    ctx.fillRect(-0.04, 1.42, 0.08, 0.08);
    ctx.beginPath();
    ctx.ellipse(0, 1.585, 0.092, 0.112, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c1612';
    ctx.beginPath();
    ctx.ellipse(0, 1.615, 0.096, 0.092, 0, 0.15, Math.PI - 0.15);
    ctx.fill();
    ctx.fillRect(-0.03, 1.575, 0.018, 0.012);
    ctx.fillRect(0.012, 1.575, 0.018, 0.012);
    // 팔과 깃발
    this.drawArm(ctx, 'L', SIDE[leftColor]);
    this.drawArm(ctx, 'R', SIDE[rightColor]);
    ctx.restore();
  }

  drawArm(ctx, side, flag) {
    const out = side === 'L' ? -1 : 1;
    const a = this.arm[side], len = this.len[side];
    const sh = { x: 0.2 * out, y: 1.4 };
    const dir = { x: Math.cos(a) * out, y: Math.sin(a) };
    const hand = { x: sh.x + dir.x * 0.6 * len, y: sh.y + dir.y * 0.6 * len };
    const end = { x: hand.x + dir.x * 0.44 * len, y: hand.y + dir.y * 0.44 * len };
    let n = { x: -dir.y, y: dir.x };
    if (Math.abs(dir.y) > 0.92) n = { x: out, y: 0 };
    else if (n.y > 0) n = { x: -n.x, y: -n.y };
    const c0 = { x: lerp(hand.x, end.x, 0.18), y: lerp(hand.y, end.y, 0.18) };
    const flutter = Math.sin(this.waveT * 9 + out) * 0.02;
    ctx.fillStyle = flag.flag;
    ctx.strokeStyle = flag.flagEdge;
    ctx.lineWidth = 0.01;
    ctx.beginPath();
    ctx.moveTo(c0.x, c0.y);
    ctx.lineTo(end.x, end.y);
    ctx.lineTo(end.x + n.x * 0.27 + flutter, end.y + n.y * 0.27);
    ctx.lineTo(c0.x + n.x * 0.27, c0.y + n.y * 0.27 + flutter);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#b8935a';
    ctx.lineWidth = 0.016;
    ctx.beginPath(); ctx.moveTo(hand.x, hand.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    ctx.strokeStyle = '#1e2740';
    ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(hand.x, hand.y); ctx.stroke();
    ctx.fillStyle = COLORS.skin;
    ctx.beginPath(); ctx.arc(hand.x, hand.y, 0.04, 0, Math.PI * 2); ctx.fill();
  }
}

class Referees {
  constructor() {
    this.chief = new Referee(true, 0, -4.7);
    this.sides = [new Referee(false, -3.4, -3.9), new Referee(false, 3.4, -3.9)];
    this.list = [this.chief, ...this.sides];
  }
  /* 선수들을 따라 자리를 옮김 (주심은 가운데 뒤, 부심은 양옆) */
  follow(match, snap) {
    const L = match.left, R = match.right, cam = match.cam, Cz = CONFIG.COURT_HALF;
    const mid = (L.x + R.x) / 2, span = Math.abs(R.x - L.x);
    this.chief.tx = clamp(mid, -Cz + 1, Cz - 1);
    const half = (CONFIG.W / 2) / cam.scale(this.sides[0].z) - 0.55;
    const off = clamp(span / 2 + 1.6, 2.4, Math.max(2.4, half));
    this.sides[0].tx = clamp(mid - off, -Cz + 0.3, Cz - 0.3);
    this.sides[1].tx = clamp(mid + off, -Cz + 0.3, Cz - 0.3);
    if (snap) for (const r of this.list) r.x = r.tx;
  }
  update(dt) { for (const r of this.list) r.update(dt); }
  lower() { for (const r of this.list) r.idle(); }
  /* 유효 격자 — n명이 득점한 쪽 깃발을 사선 위로, 나머지는 무효 표시 */
  raise(side, n, chiefOnly = false) {
    if (chiefOnly) { this.chief.raise(side); return; }
    const order = shuffle(this.list.slice(), this.rng || Math.random);   // 온라인은 두 화면에서 같은 심판이 들게 시합의 난수
    order.forEach((r, i) => { if (i < n) r.raise(side); else r.waveFlags(0.9); });
  }
  /* 한 명만 인정 — 잠깐 들었다 내림 (득점 아님) */
  one(side) {
    const R = this.rng || Math.random, r = this.list[Math.floor(R() * this.list.length)];
    r.raise(side, 0.9);
  }
  stop() { this.chief.set(ARM.up, ARM.up); for (const r of this.sides) r.idle(); }
  /* 반칙 — 반칙한 선수 쪽 깃발로 사선 아래를 가리킴 */
  point(side) { this.chief.set(side === 'L' ? ARM.point : ARM.idle, side === 'R' ? ARM.point : ARM.idle); }
  win(side) { this.chief.raise(side); for (const r of this.sides) r.idle(); }
  /* 비김 — 주심이 두 깃발을 앞 위에서 엇갈려 멈춤 */
  hikiwake() { this.chief.set(ARM.cross, ARM.cross); for (const r of this.sides) r.idle(); }
  wakare() { this.chief.set(ARM.forward, ARM.forward, 0.55, 0.55); }
  invalid() { for (const r of this.list) r.waveFlags(1.1); }
  draw(ctx, cam, leftColor, rightColor, drawables) {
    for (const r of this.list) drawables.push({ z: r.z, draw: () => r.draw(ctx, cam, leftColor, rightColor) });
  }
}
