'use strict';
/*
 * 시상식과 기념사진 — 개인전·단체전 우승 ('시상식' 단추에서 옴)
 *  시상식(옆모습): 호면·호완을 벗은 우승자가 대회장에게 상장 → 트로피를 받고 메달을 겖
 *       단체전은 주장이 팀을 대표해 받고, 중견·선봉은 뒤에 섬. 메달은 셋 모두
 *  기념사진(앞모습): 트로피를 들고 메달을 건 채 '찰칵!' — 사진이 한 장 남으며 끝
 */

const CTAU = Math.PI * 2;

/* 꽃잎 — 시상식·사진에서 흩날림 */
class Petals {
  constructor(n) { this.list = Array.from({ length: n }, () => this.one(true)); }
  one(initial) {
    return { x: rand(0, CONFIG.W), y: initial ? rand(-CONFIG.H, CONFIG.H) : rand(-60, -10), vy: rand(30, 70), sway: rand(0, 6), r: rand(5, 9), rot: rand(0, 6), spin: rand(-2, 2), gold: Math.random() < 0.3 };
  }
  add(n) { for (let i = 0; i < n; i++) this.list.push(this.one(false)); }
  update(dt) {
    for (const p of this.list) {
      p.y += p.vy * dt;
      p.sway += dt;
      p.x += Math.sin(p.sway * 1.3) * 28 * dt;
      p.rot += p.spin * dt;
      if (p.y > CONFIG.H + 20) Object.assign(p, this.one(false));
    }
  }
  draw(ctx) {
    for (const p of this.list) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.gold ? 'rgba(244,206,110,0.92)' : 'rgba(246,196,206,0.9)';
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, CTAU);
      ctx.fill();
      ctx.restore();
    }
  }
}

/* 상장 — 개인전·단체전. k는 나타나는 정도(0~1) */
function drawCertificate(ctx, k = 1) {
  const T = Game.tour, team = !!(T && T.team), W = CONFIG.W, H = CONFIG.H;
  ctx.save();
  ctx.fillStyle = `rgba(20,12,6,${0.72 * k})`;
  ctx.fillRect(0, 0, W, H);
  const sc = 0.86 + 0.14 * easeOut(k);
  ctx.translate(640, 330);
  ctx.scale(sc, sc);
  ctx.translate(-640, -330);
  ctx.globalAlpha = k;
  const bt = (t, x, y, size, o = {}) => brushText(ctx, t, x, y, size, Object.assign({ alpha: k }, o));   // brushText는 alpha를 스스로 정함
  const x0 = 290, y0 = 30, w = 700, h = 600;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(x0, y0, w, h);
  ctx.restore();
  paperFill(ctx, x0, y0, w, h);
  ctx.strokeStyle = '#a8842c';
  ctx.lineWidth = 6;
  ctx.strokeRect(x0 + 18, y0 + 18, w - 36, h - 36);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x0 + 30, y0 + 30, w - 60, h - 60);
  bt('상    장', 640, y0 + 92, 62);
  bt(team ? '단체전 우승' : '개인전 우승', 640, y0 + 160, 28, { weight: 'normal' });
  const nums = ['한', '두', '세', '네', '다섯', '여섯', '일곱'];
  let body;
  if (team) {
    const M = T.player.members;
    bt(`팀  ${T.player.name}`, 640, y0 + 210, 30);
    bt(`선봉 ${M[0].name} · 중견 ${M[1].name} · 주장 ${M[2].name}`, 640, y0 + 252, 21, { weight: 'normal' });
    body = `위 팀은 ${TOURNAMENT_NAME} 단체전에서 ${TEAM_ROUND_NAMES[0]}부터 결승까지 ${nums[TEAM_ROUND_NAMES.length - 1]} 경기를 모두 이겨 우승하였으므로 이 상장을 수여합니다.`;
  } else {
    const dy = Game.dojo ? 18 : 0;
    if (Game.dojo) bt(`소속  ${Game.dojo}`, 640, y0 + 204, 24, { weight: 'normal' });
    bt(`성명  ${Game.name}`, 640, y0 + 218 + dy * 1.5, 34);
    body = `위 사람은 ${TOURNAMENT_NAME} 개인전에서 ${ROUND_NAMES[0]}부터 결승까지 ${nums[ROUND_NAMES.length - 1]} 경기를 모두 이겨 우승하였으므로 이 상장을 수여합니다.`;
  }
  wrapText(ctx, body, 640, y0 + 318, 520, 40, 23, { alpha: k });
  bt(koreanDate(), 640, y0 + 452, 22, { weight: 'normal' });
  bt('전국 사회인 검도 대회장', 640, y0 + 506, 26);
  sealStamp(ctx, 820, y0 + 506, 62, '大會之印', { rot: 0.05, alpha: 0.85 * k });
  ctx.restore();
}

/* 옆모습 트로피·상장·메달 — 대회장 손에 든 것 (손 자리가 원점, y 위) */
function drawHeldSide(ctx, item) {
  if (item === 'cert') {
    ctx.fillStyle = '#7a1d18';
    ctx.fillRect(-0.01, -0.13, 0.05, 0.3);
    ctx.fillStyle = '#f7f1e2';
    ctx.fillRect(0.005, -0.12, 0.03, 0.28);
  } else if (item === 'trophy') {
    const gold = ctx.createLinearGradient(-0.12, 0, 0.12, 0);
    gold.addColorStop(0, '#9c7314');
    gold.addColorStop(0.45, '#ffe48a');
    gold.addColorStop(1, '#a87c1a');
    ctx.fillStyle = '#3a2414';
    ctx.fillRect(-0.07, -0.05, 0.14, 0.09);
    ctx.fillStyle = gold;
    ctx.fillRect(-0.022, 0.04, 0.044, 0.1);
    ctx.beginPath();
    ctx.moveTo(-0.11, 0.32);
    ctx.quadraticCurveTo(-0.1, 0.16, 0.0, 0.14);
    ctx.quadraticCurveTo(0.1, 0.16, 0.11, 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#c99a2e';
    ctx.lineWidth = 0.016;
    ctx.beginPath();
    ctx.ellipse(-0.115, 0.25, 0.035, 0.05, 0, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0.115, 0.25, 0.035, 0.05, 0, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
  } else if (item === 'medal') {
    ctx.strokeStyle = '#b3261e';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.moveTo(-0.03, 0.0);
    ctx.quadraticCurveTo(0.0, -0.16, 0.03, 0.0);
    ctx.stroke();
    ctx.fillStyle = '#e3b53a';
    ctx.beginPath();
    ctx.arc(0.0, -0.17, 0.042, 0, CTAU);
    ctx.fill();
  }
}

/* 대회장 — 옆모습, 짙은 양복. arm 0(내림)~1(내밂), reach 0(가슴)~1(목 높이), bow 0~1, item 손에 든 것 */
function drawPresenter(ctx, cam, P) {
  const g = cam.project(P.x, 0, P.z), s = g.s;
  ctx.fillStyle = 'rgba(52,30,12,0.3)';
  ctx.beginPath();
  ctx.ellipse(g.x, g.y, 0.42 * s, 0.08 * s, 0, 0, CTAU);
  ctx.fill();
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(s * P.facing, -s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const suit = '#2b2f3a', suitDark = '#1d2029';
  // 다리 — 걸을 때 번갈아 내딛음
  const sw = Math.sin(P.walk) * 0.12 * P.moving;
  ctx.strokeStyle = suitDark;
  ctx.lineWidth = 0.13;
  for (const [k, sh] of [[-1, suitDark], [1, suit]]) {
    ctx.strokeStyle = sh;
    ctx.beginPath();
    ctx.moveTo(0.0, 0.9);
    ctx.lineTo(0.02 + k * sw, 0.08);
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.ellipse(0.06 + k * sw, 0.035, 0.1, 0.04, 0, 0, CTAU);
    ctx.fill();
  }
  // 몸 — 허리를 중심으로 숙임
  ctx.save();
  ctx.translate(0, 0.88);
  ctx.rotate(-P.bow * 0.4);
  ctx.translate(0, -0.88);
  ctx.fillStyle = suit;
  ctx.beginPath();
  ctx.moveTo(-0.14, 0.84);
  ctx.lineTo(0.15, 0.84);
  ctx.quadraticCurveTo(0.19, 1.15, 0.15, 1.42);
  ctx.lineTo(0.04, 1.49);
  ctx.quadraticCurveTo(-0.1, 1.48, -0.13, 1.4);
  ctx.quadraticCurveTo(-0.17, 1.1, -0.14, 0.84);
  ctx.closePath();
  ctx.fill();
  // 셔츠 깃·넥타이
  ctx.fillStyle = '#f4f2ec';
  ctx.beginPath();
  ctx.moveTo(0.06, 1.49);
  ctx.lineTo(0.155, 1.41);
  ctx.lineTo(0.13, 1.28);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#9e1f1a';
  ctx.lineWidth = 0.028;
  ctx.beginPath();
  ctx.moveTo(0.14, 1.42);
  ctx.lineTo(0.155, 1.24);
  ctx.stroke();
  // 머리 — 희끗한 머리, 안경
  ctx.fillStyle = COLORS.skinShade;
  ctx.fillRect(0.0, 1.47, 0.08, 0.07);
  ctx.fillStyle = COLORS.skin;
  ctx.beginPath();
  ctx.ellipse(0.04, 1.61, 0.095, 0.112, 0, 0, CTAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0.12, 1.63);
  ctx.lineTo(0.155, 1.6);
  ctx.lineTo(0.125, 1.585);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#a7a196';
  ctx.beginPath();
  ctx.moveTo(0.11, 1.69);
  ctx.quadraticCurveTo(0.06, 1.75, -0.03, 1.72);
  ctx.quadraticCurveTo(-0.07, 1.66, -0.055, 1.56);
  ctx.lineTo(-0.02, 1.6);
  ctx.quadraticCurveTo(0.0, 1.68, 0.11, 1.69);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = COLORS.skinShade;
  ctx.beginPath();
  ctx.ellipse(0.0, 1.61, 0.016, 0.026, 0, 0, CTAU);
  ctx.fill();
  ctx.strokeStyle = '#2a2a2a';
  ctx.lineWidth = 0.008;
  ctx.strokeRect(0.085, 1.615, 0.035, 0.022);
  ctx.beginPath();
  ctx.moveTo(0.085, 1.626);
  ctx.lineTo(0.01, 1.63);
  ctx.stroke();
  ctx.strokeStyle = '#8a4f3c';
  ctx.beginPath();
  ctx.moveTo(0.105, 1.545);
  ctx.lineTo(0.128, 1.548);
  ctx.stroke();
  // 팔 — 어깨에서 손까지 (내밀면 받는 사람 쪽으로)
  const sh = { x: 0.0, y: 1.38 };
  const hand = { x: lerp(0.07, 0.47, P.arm), y: lerp(0.93, 1.1 + 0.36 * P.reach, P.arm) };
  const el = { x: lerp(sh.x, hand.x, 0.45) - 0.05 * (1 - P.arm), y: lerp(sh.y, hand.y, 0.5) - 0.06 };
  ctx.strokeStyle = suit;
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.moveTo(sh.x, sh.y);
  ctx.lineTo(el.x, el.y);
  ctx.lineTo(hand.x, hand.y);
  ctx.stroke();
  ctx.strokeStyle = suitDark;
  ctx.lineWidth = 0.012;
  ctx.stroke();
  if (P.item) {
    ctx.save();
    ctx.translate(hand.x + 0.02, hand.y);
    drawHeldSide(ctx, P.item);
    ctx.restore();
  }
  ctx.fillStyle = COLORS.skin;
  ctx.beginPath();
  ctx.arc(hand.x, hand.y, 0.042, 0, CTAU);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

// ── 시상식 ──
const AwardScene = {
  enter() {
    const T = Game.tour;
    this.team = !!(T && T.team);
    Sound.play('champion');
    Sound.jingle('champion');
    this.tl = new Timeline();
    this.walk = new Walker();
    this.petals = new Petals(0);
    this.call = null;
    this.caption = '';
    this.certK = 0;
    this.certOn = false;
    this.gone = false;
    const col = Game.color;
    const mk = (m, x, z) => {
      const f = new Fighter({ name: m.name, color: col, look: m.isPlayer ? LOOKS.player : (m.look || LOOKS.player), stance: 'chudan', menOff: true, noSword: true });
      f.place(x, z, 1);
      f.setScripted(true, 'bare');
      f.pose = mkPose(f.P('bare'));
      return f;
    };
    if (this.team) {
      const M = T.player.members;
      this.cap = mk(M[2], -0.95, 0);                                   // 주장이 팀을 대표해 받음
      this.back = [mk(M[1], -1.75, -1.7), mk(M[0], -2.6, -1.7)];       // 중견·선봉은 뒤에 섬
    } else {
      this.cap = mk({ name: Game.name, isPlayer: true }, -0.95, 0);
      this.back = [];
    }
    this.all = [this.cap, ...this.back];
    this.sparks = [];
    this.pres = { x: 1.05, tx: 1.05, z: 0.05, facing: -1, arm: 0, armT: 0, reach: 0, reachT: 0, bow: 0, bowT: 0, item: 'cert', walk: 0, moving: 0 };
    this.cam = sceneCamera(this.team ? -0.8 : -0.05, this.team ? 6.8 : 6.2, 0.86);   // 개인전도 벽 현수막이 제목에 걸리지 않을 만큼
    const cap = this.cap, P = this.pres, tl = this.tl;
    const pose = (list, name) => list.forEach((f) => f.setScripted(true, name));
    tl.at(0.3, () => {
      this.call = { text: '시상식', t: 0, dur: 1.7 };
      this.caption = this.team ? `단체전 우승 — ${T.player.name} · 주장 ${cap.name}${josa(cap.name, '이', '가')} 팀을 대표해 받습니다` : `개인전 우승 — ${Game.name}${Game.dojo ? ' · ' + Game.dojo : ''}`;
    });
    tl.at(2.1, () => { pose(this.all, 'bareBow'); P.bowT = 1; });
    tl.at(3.1, () => { pose(this.all, 'bare'); P.bowT = 0; });
    tl.at(3.5, () => { this.caption = '상장 수여'; this.walk.to(cap, -0.3, 0, 0.8); P.tx = 0.62; P.armT = 1; });
    tl.at(4.3, () => cap.setScripted(true, 'receive'));
    tl.at(4.7, () => { P.item = null; cap.holding = 'cert'; P.armT = 0; Sound.fx.applause(undefined, 0.4, 2.2); });
    tl.at(5.1, () => { this.certOn = true; });
    tl.at(9.0, () => { this.certOn = false; this.walk.to(cap, -0.95, 0, 0.8); P.tx = 1.05; });
    tl.at(9.8, () => { cap.holding = null; cap.setScripted(true, 'bare'); this.caption = '우승 트로피'; P.item = 'trophy'; });
    tl.at(10.2, () => { this.walk.to(cap, -0.3, 0, 0.8); P.tx = 0.62; P.armT = 1; });
    tl.at(11.0, () => cap.setScripted(true, 'receive'));
    tl.at(11.4, () => { P.item = null; cap.holding = 'trophy'; P.armT = 0; Sound.fx.applause(undefined, 0.5, 2.6); });
    tl.at(11.9, () => { this.walk.to(cap, -0.95, 0, 0.8); P.tx = 1.05; });
    tl.at(12.7, () => {
      cap.setScripted(true, 'holdUp');   // 트로피를 높이 듦
      this.petals.add(40);
      Sound.fx.taiko(undefined, 1.0, 1);
      Sound.fx.applause(undefined, 0.6, 3.2);
    });
    tl.at(14.2, () => {
      cap.setScripted(true, 'receive');
      this.caption = this.team ? '메달 수여 — 세 선수 모두' : '메달 수여';
      P.item = 'medal';
      P.tx = -0.3;
    });
    tl.at(15.4, () => { P.armT = 1; P.reachT = 1; });
    tl.at(16.0, () => {
      this.giveMedal(cap);
      P.item = null;
      Sound.fx.applause(undefined, 0.5, 2.4);
      this.back.forEach((f, i) => this.tl.at(this.tl.t + 0.4 * (i + 1), () => this.giveMedal(f)));
    });
    tl.at(16.5, () => { P.armT = 0; P.reachT = 0; P.tx = 1.05; });
    tl.at(17.7, () => { this.caption = '기념 촬영'; pose(this.all, 'bareBow'); P.bowT = 1; });
    tl.at(18.5, () => { pose(this.all, 'bare'); P.bowT = 0; });
    tl.at(19.1, () => this.toPhoto());
  },
  /* 메달을 걺 — 가슴에 반짝임 */
  giveMedal(f) {
    f.medal = true;
    this.sparks.push({ f, t: 0 });
    Sound.fx.bell(undefined, 1320, 1.2, 0.12);   // 높고 짧은 '딩'
  },
  toPhoto() {
    if (this.gone) return;
    this.gone = true;
    Game.go(PhotoScene);
  },
  skip() {
    if (this.certOn) { this.tl.t = 8.99; this.tl.update(0.02); return; }   // 상장을 닫고 계속
    this.toPhoto();
  },
  update(dt) {
    this.t += dt;
    if (this.gone) return;
    if ((confirmPressed() || Input.wasPressed('Escape')) && this.t > 0.5) { this.skip(); return; }
    if (Game.auto && this.t > 2.5) { this.toPhoto(); return; }
    this.tl.update(dt);
    if (this.gone) return;
    this.walk.update(dt);
    for (const f of this.all) f.update(dt, this.cap, null);
    const P = this.pres;
    P.arm = approach(P.arm, P.armT, dt * 2.4);
    P.reach = approach(P.reach, P.reachT, dt * 2.4);
    P.bow = approach(P.bow, P.bowT, dt * 2.8);
    const was = P.x;
    P.x = approach(P.x, P.tx, dt * 1.1);
    P.moving = approach(P.moving, Math.abs(P.x - was) > 1e-4 ? 1 : 0, dt * 6);
    P.walk += dt * 9;
    this.certK = approach(this.certK, this.certOn ? 1 : 0, dt * 4);
    this.petals.update(dt);
    for (const sp of this.sparks) sp.t += dt;
    this.sparks = this.sparks.filter((sp) => sp.t < 0.7);
    if (this.call) { this.call.t += dt; if (this.call.t > this.call.dur) this.call = null; }
  },
  click() { if (this.t > 0.5) this.skip(); },
  draw(ctx) {
    const cam = this.cam;
    Stage.draw(ctx, cam);
    const items = this.all.map((f) => ({ z: f.z, draw: () => drawFighter(ctx, cam, f) }));
    items.push({ z: this.pres.z, draw: () => drawPresenter(ctx, cam, this.pres) });
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.draw();
    for (const sp of this.sparks) {   // 메달 반짝임 — 네 갈래 빛
      const q = cam.project(sp.f.x + 0.1 * sp.f.facing, 1.3, sp.f.z), k = sp.t / 0.7, r = (0.06 + 0.16 * easeOut(k)) * q.s;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = '#fff3b0';
      ctx.lineWidth = Math.max(1.5, 0.012 * q.s);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + 0.4;
        ctx.moveTo(q.x + Math.cos(a) * r * 0.3, q.y + Math.sin(a) * r * 0.3);
        ctx.lineTo(q.x + Math.cos(a) * r, q.y + Math.sin(a) * r);
      }
      ctx.stroke();
      ctx.restore();
    }
    Stage.vignette(ctx);
    this.petals.draw(ctx);
    brushText(ctx, `${TOURNAMENT_NAME} — ${this.team ? '단체전' : '개인전'} 시상식`, 640, 40, 26, { color: '#fffaf0', stroke: '#1a1410', strokeWidth: 5 });
    drawCallBox(ctx, this.call, 200);
    drawCaption(ctx, this.caption);
    if (this.certK > 0.01) drawCertificate(ctx, this.certK);
    if (!Touch.on) brushText(ctx, this.certOn ? 'Enter 닫기' : 'Enter 넘기기', CONFIG.W - 18, 700, 14, { align: 'right', color: '#e9dcc0', weight: 'normal', alpha: 0.75 });
  },
};

// ── 앞모습 선수 (기념사진) ──
/* (x, y) 발 가운데, h 키(픽셀). o: color, look, name, aff, hold('trophyUp' 머리 위|'trophy' 가슴 앞|'cert'|'fist'|'side'), fist(-1 왼쪽·1 오른쪽 팔을 듦), medal */
function drawKendokaFront(ctx, x, y, h, o) {
  const u = h / 1.75, C = COLORS[o.color || 'white'], look = o.look || LOOKS.player;
  const txt = (text, tx, ty, size, opt) => {   // 글자는 픽셀 크기로 (아주 작은 글꼴 크기를 피함)
    ctx.save();
    ctx.scale(1 / u, 1 / u);
    brushText(ctx, text, tx * u, ty * u, size * u, opt);
    ctx.restore();
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(u, u);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // 그림자·발
  ctx.fillStyle = 'rgba(40,24,10,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 0.0, 0.5, 0.06, 0, 0, CTAU);
  ctx.fill();
  ctx.fillStyle = COLORS.skin;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 0.13, -0.018, 0.075, 0.03, 0, 0, CTAU); ctx.fill(); }
  // 하카마 — 다리 사이 갈라짐, 주름
  ctx.fillStyle = C.dogi;
  ctx.beginPath();
  ctx.moveTo(-0.205, -1.0);
  ctx.lineTo(0.205, -1.0);
  ctx.quadraticCurveTo(0.31, -0.5, 0.37, -0.035);
  ctx.lineTo(0.035, -0.035);
  ctx.lineTo(0.0, -0.36);
  ctx.lineTo(-0.035, -0.035);
  ctx.lineTo(-0.37, -0.035);
  ctx.quadraticCurveTo(-0.31, -0.5, -0.205, -1.0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.pleat;
  ctx.lineWidth = 0.009;
  ctx.stroke();
  for (const px of [-0.16, -0.08, 0.08, 0.16]) {
    ctx.beginPath();
    ctx.moveTo(px, -0.95);
    ctx.lineTo(px * 1.9, -0.06);
    ctx.stroke();
  }
  // 팔 자리 — 자세마다 (어깨, 팔꿈치, 손)
  const arms = [-1, 1].map((s) => {
    const sh = { x: s * 0.215, y: -1.43 };
    let el, hand;
    if (o.hold === 'trophy') { el = { x: s * 0.28, y: -1.16 }; hand = { x: s * 0.105, y: -1.04 }; }
    else if (o.hold === 'trophyUp') { el = { x: s * 0.36, y: -1.69 }; hand = { x: s * 0.125, y: -1.96 }; }
    else if (o.hold === 'cert') { el = { x: s * 0.29, y: -1.17 }; hand = { x: s * 0.2, y: -1.08 }; }
    else if (o.hold === 'fist' && s === (o.fist || 1)) { el = { x: s * 0.4, y: -1.56 }; hand = { x: s * 0.36, y: -1.86 }; }
    else { el = { x: s * 0.29, y: -1.17 }; hand = { x: s * 0.3, y: -0.95 }; }
    return { s, sh, el, hand };
  });
  const sleeve = (a) => {
    const end = { x: lerp(a.el.x, a.hand.x, 0.3), y: lerp(a.el.y, a.hand.y, 0.3) };
    ctx.strokeStyle = C.shade;
    ctx.lineWidth = 0.15;
    ctx.beginPath();
    ctx.moveTo(a.sh.x, a.sh.y);
    ctx.lineTo(a.el.x, a.el.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.strokeStyle = C.dogi;
    ctx.lineWidth = 0.125;
    ctx.stroke();
    return end;
  };
  const forearm = (a, end) => {
    ctx.strokeStyle = COLORS.skin;
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(a.hand.x, a.hand.y);
    ctx.stroke();
    ctx.fillStyle = COLORS.skin;
    ctx.beginPath();
    ctx.arc(a.hand.x, a.hand.y, 0.047, 0, CTAU);
    ctx.fill();
    ctx.strokeStyle = COLORS.skinShade;
    ctx.lineWidth = 0.006;
    ctx.stroke();
  };
  const ends = arms.map(sleeve);
  // 도복 윗몸 — 깃은 왼쪽 앞섶이 위로 (목에서 갑 위까지 보임)
  ctx.fillStyle = C.dogi;
  ctx.beginPath();
  ctx.moveTo(-0.235, -1.45);
  ctx.quadraticCurveTo(0, -1.5, 0.235, -1.45);
  ctx.lineTo(0.2, -1.0);
  ctx.lineTo(-0.2, -1.0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = COLORS.skin;
  ctx.beginPath();
  ctx.moveTo(-0.06, -1.5);
  ctx.lineTo(0.06, -1.5);
  ctx.lineTo(0.0, -1.38);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.shade;
  ctx.lineWidth = 0.022;
  ctx.beginPath();
  ctx.moveTo(-0.075, -1.5);
  ctx.lineTo(0.03, -1.36);
  ctx.moveTo(0.075, -1.5);
  ctx.lineTo(0.0, -1.4);
  ctx.stroke();
  // 갑 — 가슴 부분(가죽·바느질)과 옻칠한 몸통, 갑 끈
  ctx.fillStyle = look.doTop;
  ctx.beginPath();
  ctx.moveTo(-0.2, -1.31);
  ctx.quadraticCurveTo(-0.21, -1.4, -0.16, -1.43);
  ctx.quadraticCurveTo(0, -1.45, 0.16, -1.43);
  ctx.quadraticCurveTo(0.21, -1.4, 0.2, -1.31);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = COLORS.stitch;
  ctx.lineWidth = 0.006;
  for (const k of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.moveTo(-0.19, lerp(-1.32, -1.42, k));
    ctx.quadraticCurveTo(0, lerp(-1.33, -1.46, k), 0.19, lerp(-1.32, -1.42, k));
    ctx.stroke();
  }
  const dg = ctx.createLinearGradient(-0.23, 0, 0.23, 0);
  dg.addColorStop(0, look.doMid);
  dg.addColorStop(0.35, look.doTop);
  dg.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  dg.addColorStop(0.62, look.doTop);
  dg.addColorStop(1, look.doMid);
  ctx.fillStyle = look.doMid;
  ctx.beginPath();
  ctx.moveTo(-0.215, -1.31);
  ctx.quadraticCurveTo(0, -1.34, 0.215, -1.31);
  ctx.quadraticCurveTo(0.245, -1.14, 0.205, -1.0);
  ctx.quadraticCurveTo(0, -0.965, -0.205, -1.0);
  ctx.quadraticCurveTo(-0.245, -1.14, -0.215, -1.31);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = dg;
  ctx.globalAlpha = 0.55;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = look.himo;
  ctx.lineWidth = 0.014;
  ctx.beginPath();
  ctx.moveTo(-0.17, -1.42);
  ctx.lineTo(-0.13, -1.49);
  ctx.moveTo(0.17, -1.42);
  ctx.lineTo(0.13, -1.49);
  ctx.stroke();
  // 갑상 — 띠, 앞 세 자락, 가운데 이름표
  ctx.fillStyle = COLORS.boguDark;
  ctx.fillRect(-0.215, -1.0, 0.43, 0.06);
  for (const [x0, w, y1] of [[-0.225, 0.13, -0.67], [0.095, 0.13, -0.67], [-0.095, 0.19, -0.63]]) {
    ctx.fillStyle = COLORS.bogu;
    ctx.fillRect(x0, -0.95, w, y1 + 0.95);
    ctx.strokeStyle = COLORS.stitch;
    ctx.lineWidth = 0.005;
    for (let yy = -0.92; yy < y1 - 0.02; yy += 0.035) { ctx.beginPath(); ctx.moveTo(x0 + 0.01, yy); ctx.lineTo(x0 + w - 0.01, yy); ctx.stroke(); }
    ctx.fillStyle = COLORS.leather;
    ctx.fillRect(x0, y1 - 0.025, w, 0.025);
  }
  // 이름표(제켄) — 위에 소속, 아래로 이름
  ctx.fillStyle = '#f6f3ea';
  ctx.fillRect(-0.082, -0.935, 0.164, 0.28);
  ctx.strokeStyle = '#1b2236';
  ctx.lineWidth = 0.006;
  ctx.strokeRect(-0.082, -0.935, 0.164, 0.28);
  const aff = [...(o.aff || '')].slice(0, 7).join('');
  if (aff) txt(aff, 0, -0.905, Math.min(0.03, 0.15 / Math.max(1, [...aff].length)), { color: '#1b2236', weight: 'bold' });
  const chars = [...(o.name || '')].slice(0, 4);
  const step = Math.min(0.068, 0.21 / Math.max(1, chars.length));
  chars.forEach((c, i) => txt(c, 0, -0.85 + step * (i + 0.5), step * 0.95, { color: '#1b2236', weight: 'bold' }));
  // 메달 — 목에 건 끈과 가슴 앞 금메달
  if (o.medal) {
    for (const s of [-1, 1]) {
      ctx.strokeStyle = '#b3261e';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(s * 0.06, -1.53);
      ctx.lineTo(s * 0.012, -1.36);
      ctx.stroke();
      ctx.strokeStyle = '#2a4f9e';
      ctx.lineWidth = 0.01;
      ctx.stroke();
    }
    const mg = ctx.createRadialGradient(-0.015, -1.345, 0.005, 0, -1.33, 0.055);
    mg.addColorStop(0, '#fff6c4');
    mg.addColorStop(0.5, '#e8bb3c');
    mg.addColorStop(1, '#9a7012');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(0, -1.325, 0.05, 0, CTAU);
    ctx.fill();
    ctx.strokeStyle = '#7a5a10';
    ctx.lineWidth = 0.006;
    ctx.stroke();
    txt('1', 0, -1.322, 0.05, { color: '#7a5a10' });
  }
  // 팔 앞부분과 손에 든 것
  arms.forEach((a, i) => { if (!(o.hold === 'trophy' || o.hold === 'trophyUp' || o.hold === 'cert')) forearm(a, ends[i]); });
  if (o.hold === 'cert') {
    ctx.fillStyle = '#8a1d16';
    ctx.fillRect(-0.215, -1.25, 0.43, 0.3);
    ctx.fillStyle = '#f7f1e2';
    ctx.fillRect(-0.195, -1.232, 0.39, 0.264);
    ctx.strokeStyle = '#b8902e';
    ctx.lineWidth = 0.008;
    ctx.strokeRect(-0.18, -1.218, 0.36, 0.236);
    txt('상  장', 0, -1.18, 0.05, { color: '#1a1410' });
    ctx.strokeStyle = 'rgba(26,20,16,0.45)';
    ctx.lineWidth = 0.006;
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(-0.13, -1.13 + k * 0.04); ctx.lineTo(0.13, -1.13 + k * 0.04); ctx.stroke(); }
    arms.forEach((a, i) => forearm(a, ends[i]));
  }
  if (o.hold === 'trophy') {   // 가슴 앞에 두 손으로
    arms.forEach((a, i) => forearm(a, ends[i]));
    trophyFront(ctx, 0, -0.97, 1);
    ctx.fillStyle = COLORS.skin;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 0.11, -1.03, 0.047, 0, CTAU); ctx.fill(); }   // 손은 받침을 쥠
  }
  if (o.hold === 'trophyUp') {   // 두 손으로 머리 위에 — 얼굴·메달·이름표가 다 보임
    arms.forEach((a, i) => forearm(a, ends[i]));
    trophyFront(ctx, 0, -1.93, 0.92);
    ctx.fillStyle = COLORS.skin;
    for (const a of arms) { ctx.beginPath(); ctx.arc(a.hand.x, a.hand.y, 0.047, 0, CTAU); ctx.fill(); }
  }
  // 목·얼굴 — 웃는 눈, 머리카락
  ctx.fillStyle = COLORS.skinShade;
  ctx.fillRect(-0.045, -1.56, 0.09, 0.07);
  ctx.fillStyle = '#1d1712';
  ctx.beginPath();
  ctx.ellipse(0, -1.69, 0.104, 0.1, 0, 0, CTAU);
  ctx.fill();
  ctx.fillStyle = COLORS.skin;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 0.094, -1.648, 0.02, 0.032, 0, 0, CTAU); ctx.fill(); }
  ctx.beginPath();
  ctx.ellipse(0, -1.645, 0.09, 0.106, 0, 0, CTAU);
  ctx.fill();
  ctx.fillStyle = '#1d1712';
  ctx.beginPath();
  ctx.moveTo(-0.096, -1.66);
  ctx.quadraticCurveTo(-0.1, -1.79, 0, -1.79);
  ctx.quadraticCurveTo(0.1, -1.79, 0.096, -1.66);
  ctx.quadraticCurveTo(0.07, -1.715, 0.02, -1.705);
  ctx.quadraticCurveTo(-0.05, -1.73, -0.096, -1.66);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#1d1712';
  ctx.lineWidth = 0.009;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * 0.035, -1.64, 0.017, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.02, -1.676);
    ctx.lineTo(s * 0.056, -1.682);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(214,110,96,0.28)';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 0.056, -1.612, 0.018, 0.01, 0, 0, CTAU); ctx.fill(); }
  ctx.fillStyle = '#7a3328';
  ctx.beginPath();
  ctx.arc(0, -1.6, 0.028, Math.PI * 0.1, Math.PI * 0.9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/* 앞모습 트로피 — 받침 밑 가운데가 (x, y), k 크기 (y 위가 -) */
function trophyFront(ctx, x, y, k) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  const gold = ctx.createLinearGradient(-0.18, 0, 0.18, 0);
  gold.addColorStop(0, '#93690f');
  gold.addColorStop(0.42, '#ffe590');
  gold.addColorStop(0.58, '#f7d066');
  gold.addColorStop(1, '#a37616');
  ctx.fillStyle = '#3a2414';
  ctx.fillRect(-0.12, -0.1, 0.24, 0.1);
  ctx.fillStyle = '#c9a94a';
  ctx.fillRect(-0.06, -0.075, 0.12, 0.04);
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.moveTo(-0.07, -0.1);
  ctx.lineTo(0.07, -0.1);
  ctx.lineTo(0.03, -0.15);
  ctx.lineTo(0.025, -0.23);
  ctx.lineTo(-0.025, -0.23);
  ctx.lineTo(-0.03, -0.15);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-0.16, -0.53);
  ctx.lineTo(0.16, -0.53);
  ctx.quadraticCurveTo(0.15, -0.28, 0.0, -0.23);
  ctx.quadraticCurveTo(-0.15, -0.28, -0.16, -0.53);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#c99a2e';
  ctx.lineWidth = 0.022;
  ctx.beginPath();
  ctx.ellipse(-0.165, -0.43, 0.05, 0.065, 0, Math.PI * 0.45, Math.PI * 1.55);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0.165, -0.43, 0.05, 0.065, 0, -Math.PI * 0.55, Math.PI * 0.55);
  ctx.stroke();
  ctx.fillStyle = '#fff2b8';
  ctx.beginPath();
  ctx.ellipse(0, -0.53, 0.16, 0.022, 0, 0, CTAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,252,230,0.85)';
  ctx.lineWidth = 0.012;
  ctx.beginPath();
  ctx.moveTo(-0.09, -0.48);
  ctx.quadraticCurveTo(-0.085, -0.36, -0.04, -0.3);
  ctx.stroke();
  ctx.restore();
}

/* 기념사진 배경 — 체육관 벽, 대회 현수막, 우승 팻말, 화환, 마루 */
function drawPhotoBG(ctx, team) {
  const W = CONFIG.W, H = CONFIG.H;
  const g = ctx.createLinearGradient(0, 0, 0, 470);
  g.addColorStop(0, '#e6d7b8');
  g.addColorStop(1, '#cdb68f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 470);
  // 현수막 — 대회 이름과 우승 종목을 한 줄에 (머리 위로 든 트로피가 가리지 않게 위쪽에 얇게)
  ctx.fillStyle = '#f7f2e6';
  ctx.fillRect(130, 10, 1020, 70);
  ctx.fillStyle = COLORS.red;
  ctx.fillRect(130, 10, 1020, 7);
  ctx.fillRect(130, 73, 1020, 7);
  const ta = TOURNAMENT_NAME + '  ·  ', tb = team ? '단체전 우승' : '개인전 우승';
  ctx.font = font(36, 'bold');
  const wa = ctx.measureText(ta).width, wb = ctx.measureText(tb).width, tx = 640 - (wa + wb) / 2;   // 두 글자 묶음을 함께 가운데로
  brushText(ctx, ta, tx, 46, 36, { color: '#1b1511', align: 'left' });
  brushText(ctx, tb, tx + wa, 46, 36, { color: '#9c1f18', align: 'left' });
  // 화환 — 양옆
  for (const [cx, seed] of [[112, 3], [1168, 9]]) {
    const r = seeded(seed);
    ctx.strokeStyle = '#6b4a2a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx, 330); ctx.lineTo(cx - 46, 520);
    ctx.moveTo(cx, 330); ctx.lineTo(cx + 46, 520);
    ctx.moveTo(cx, 330); ctx.lineTo(cx, 525);
    ctx.stroke();
    const cols = ['#e2475a', '#f6f1e6', '#f2b8c6', '#f5d04f', '#e7748a'];
    for (let i = 0; i < 90; i++) {
      const a = r() * CTAU, rr = 58 + r() * 26;
      ctx.fillStyle = cols[(r() * cols.length) | 0];
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * rr, 300 + Math.sin(a) * rr, 9 + r() * 6, 0, CTAU);
      ctx.fill();
    }
    ctx.fillStyle = '#f9f6ee';
    ctx.fillRect(cx - 17, 228, 34, 210);
    ['축', '우', '승'].forEach((c, i) => brushText(ctx, c, cx, 266 + i * 52, 30, { color: '#1b1511' }));
  }
  // 징두리·마루
  ctx.fillStyle = '#5a3820';
  ctx.fillRect(0, 470, W, 56);
  ctx.fillStyle = '#3a2414';
  ctx.fillRect(0, 466, W, 6);
  const fg = ctx.createLinearGradient(0, 526, 0, H);
  fg.addColorStop(0, '#c99a62');
  fg.addColorStop(1, '#dcb27a');
  ctx.fillStyle = fg;
  ctx.fillRect(0, 526, W, H - 526);
  ctx.strokeStyle = 'rgba(95,58,26,0.28)';
  ctx.lineWidth = 1;
  for (let k = 0, y = 534; y < H; k++, y += 8 + k * 3) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
}

// ── 기념사진 — 하나, 둘, 셋 '찰칵!' 그리고 한 장 ──
const PhotoScene = {
  enter() {
    const T = Game.tour;
    this.team = !!(T && T.team);
    this.shot = false;
    this.flash = 0;
    this.k = 0;
    this.petals = new Petals(36);
    this.btn = { x: 520, y: 660, w: 240, h: 48, label: '처음으로', primary: true, size: 24 };
    const col = Game.color;
    if (this.team) {
      const M = T.player.members, aff = T.player.name;
      const lk = (m) => (m.isPlayer ? LOOKS.player : m.look);
      this.people = [
        { x: 640, y: 694, h: 428, o: { color: col, look: lk(M[2]), name: M[2].name, aff, hold: 'trophyUp', medal: true } },
        { x: 372, y: 684, h: 418, o: { color: col, look: lk(M[1]), name: M[1].name, aff, hold: 'cert', medal: true } },
        { x: 908, y: 684, h: 418, o: { color: col, look: lk(M[0]), name: M[0].name, aff, hold: 'fist', fist: 1, medal: true } },
      ];
      this.names = `선봉 ${M[0].name} · 중견 ${M[1].name} · 주장 ${M[2].name}`;
      this.title = `${T.player.name} — 단체전 우승`;
    } else {
      this.people = [{ x: 640, y: 696, h: 438, o: { color: col, look: LOOKS.player, name: Game.name, aff: Game.dojo || '도전자', hold: 'trophyUp', medal: true } }];
      this.names = Game.dojo ? `${Game.name} · ${Game.dojo}` : Game.name;
      this.title = `${Game.name} — 개인전 우승`;
    }
  },
  shoot() {
    if (this.shot) return;
    this.shot = true;
    this.t = Math.max(this.t, 2.1);
    this.flash = 1;
    Sound.fx.shutter();
  },
  update(dt) {
    this.t += dt;
    if (!this.shot && this.t >= 2.1) this.shoot();
    this.flash = Math.max(0, this.flash - dt * 1.7);
    if (this.shot && this.t > 2.55) {
      const was = this.k;
      this.k = Math.min(1, this.k + dt / 1.1);
      if (was < 1 && this.k >= 1) Sound.fx.applause(undefined, 0.35, 2.0);
    }
    if (this.k > 0.6) this.petals.update(dt);
    if (confirmPressed() || Input.wasPressed('Escape')) {
      if (!this.shot) this.shoot();
      else if (this.k < 1) this.k = 1;
      else this.next();
    }
    if (Game.auto && this.t > 5) this.next();
  },
  click(x, y) {
    if (!this.shot) this.shoot();
    else if (this.k < 1) this.k = 1;
    else if (hitBtn(this.btn, x, y)) this.next();
  },
  next() { Game.quitTour(); Game.go(Account.result ? RecordScene : ModeScene); },   // 랭킹전이면 우승 기록·승단 화면을 거쳐
  drawPhoto(ctx) {
    drawPhotoBG(ctx, this.team);
    const order = this.people.slice().sort((a, b) => a.y - b.y);
    for (const p of order) drawKendokaFront(ctx, p.x, p.y, p.h, p.o);
  },
  draw(ctx) {
    const W = CONFIG.W, H = CONFIG.H, e = easeInOut(this.k);
    if (e <= 0) {
      this.drawPhoto(ctx);
      // 사진기 창 — 모서리 표시, 초점, 하나·둘·셋
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 4;
      for (const [x, y, dx, dy] of [[40, 40, 1, 1], [W - 40, 40, -1, 1], [40, H - 40, 1, -1], [W - 40, H - 40, -1, -1]]) {
        ctx.beginPath();
        ctx.moveTo(x, y + dy * 46); ctx.lineTo(x, y); ctx.lineTo(x + dx * 46, y);
        ctx.stroke();
      }
      ctx.lineWidth = 2;
      const c = this.people[0], fy = c.y - 1.65 * c.h / 1.75;   // 초점 — 가운데 사람 얼굴
      ctx.strokeRect(W / 2 - 34, fy - 26, 68, 52);
      ctx.restore();
      if (!this.shot) {
        const n = Math.min(2, Math.floor(this.t / 0.7));
        brushText(ctx, '자, 웃으세요!', W / 2, 572, 32, { color: '#fffaf0', stroke: '#1a1410', strokeWidth: 6 });
        brushText(ctx, ['하나', '둘', '셋!'][n], W / 2, 640, 68, { color: '#fffaf0', stroke: COLORS.red, strokeWidth: 9 });
      }
    } else {
      // 탁자 위에 남은 사진 한 장
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#3a2414');
      g.addColorStop(1, '#1e120a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      this.petals.draw(ctx);
      const sc = lerp(1, 0.52, e), rot = lerp(0, -0.045, e), cy = lerp(360, 338, e);
      ctx.save();
      ctx.translate(640, cy);
      ctx.rotate(rot);
      ctx.scale(sc, sc);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 10;
      ctx.fillStyle = '#fbfaf6';
      ctx.fillRect(-640 - 44, -360 - 44, W + 88, H + 44 + 190);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(-640, -360, W, H);
      ctx.clip();
      ctx.translate(-640, -360);
      this.drawPhoto(ctx);
      ctx.restore();
      brushText(ctx, `${TOURNAMENT_NAME} · ${this.title}`, 0, 360 + 70, 46, { color: '#262320', weight: 'normal' });
      brushText(ctx, `${koreanDate()} · ${this.names}`, 0, 360 + 134, 34, { color: '#4a4540', weight: 'normal' });
      ctx.restore();
      if (this.k >= 1) {
        brushText(ctx, '우승을 축하합니다!', W / 2, 46, 40, { color: '#fbe7a6', stroke: '#1a1410', strokeWidth: 6 });
        brushText(ctx, '— 끝 —', 1150, 640, 24, { color: '#e9dcc0', weight: 'normal' });
        drawButton(ctx, this.btn, hitBtn(this.btn, Game.mouse.x, Game.mouse.y));
      }
    }
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${Math.min(1, this.flash * 1.3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.shot && this.flash > 0.25) brushText(ctx, '찰칵!', W / 2, H / 2, 96, { color: COLORS.red, alpha: Math.min(1, this.flash * 1.6) });
  },
};
