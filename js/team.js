'use strict';
/*
 * 단체전 — 3인조(선봉·중견·주장) 16팀 토너먼트, 16강부터 결승까지 네 경기
 *  승자수법(대한검도회 규칙 제8조): 이긴 사람 수 → 같으면 딴 판 수 → 같으면 대표전(시간 제한 없이 한 판 승부, 플레이어가 나감)
 *  흐름: 대진표 → 두 팀 소개 → 정렬·례 → 우리 팀 파이팅 → 선봉전·중견전·주장전 (→ 대표전) → 정렬·례 → 결과
 *  재도전: 팀이 졌어도 내 시합을 지지 않았으면(이기거나 비김) 같은 상대와 그 경기를 처음부터 다시 함 — 탈락은 내가 졌을 때만
 *       (실제 대회에는 없음. 동료 시합은 반반쯤이라, 내가 다 이겨도 동료 둘이 져서 떨어지는 일이 한 경기에 10~25%였음)
 *  정렬(경기자 요령 『정렬』): 선봉·2위(3인조는 중견)는 호구를 갖추고 죽도를 들며, 나머지(주장)는 호면·호완을 벗고 섬.
 *       경기가 모두 끝난 뒤의 정렬에서는 마지막 경기자만 호구를 갖추고 죽도를 듦
 *  파이팅은 례를 마치고 첫 시합 전에 경기장 밖에서 — 시합 중 선수석에서 성원하는 것은 규칙에 어긋남
 *  우리 팀 동료의 시합은 NPC끼리 — 보거나, 건너뛰면 남은 시합을 순식간에 계산
 */

const TEAM_SUFFIX = ['검도관', '검우회', '검도회'];
const POS_LV = [0.1, -0.15, 0.25];          // 자리마다 실력 — 주장이 가장 세고, 다음이 선봉
const BOW_X = CONFIG.START_X + 1.9;         // 례 하는 자리 (개시선에서 세 걸음 뒤)
const TEAM_TIPS = [
  '단체전은 이긴 사람 수로 승부 — 같으면 딴 판 수, 그래도 같으면 대표전입니다.',
  '단체전 개인 시합은 시간이 끝나 판 수가 같으면 비김 — 연장이 없습니다.',
  '대표전은 시간 제한 없이 먼저 한 판을 따는 쪽이 이깁니다. 팀을 대표해 플레이어가 나갑니다.',
  '팀 동료의 시합은 지켜보거나 건너뛸 수 있습니다. 건너뛰면 결과만 계산합니다.',
  '팀이 져도 내 시합을 지지 않았으면 같은 상대와 다시 겨룹니다 — 탈락은 내가 졌을 때만입니다.',
];

class TeamTournament {
  constructor(playerName, playerColor, playerStance = 'chudan', playerDojo = '', pos = 0) {
    this.team = true;
    this.roundNames = TEAM_ROUND_NAMES;
    this.size = 1 << TEAM_ROUND_NAMES.length;   // 16팀
    this.playerColor = playerColor;
    this.pos = pos;                              // 플레이어 자리 0 선봉 · 1 중견 · 2 주장
    const usedNames = new Set([playerName]), usedTeams = new Set([playerDojo]);
    const counts = stanceCounts(this.size * 3 - 1);   // 모든 NPC 선수의 자세 — 중단 60 · 상단 20 · 이도류 20
    const stances = shuffle(Object.keys(counts).flatMap((k) => Array(counts[k]).fill(k)));
    const member = (p) => {
      let name;
      do name = pick(NAME_POOL.family) + pick(NAME_POOL.given); while (usedNames.has(name));
      usedNames.add(name);
      const dan = p === 2 ? randInt(5, 7) : randInt(3, 6);
      return {
        name, dan, pos: p,
        style: pick(Object.keys(AI_STYLES)),
        stance: stances.pop() || 'chudan',
        look: pick(LOOKS.options),
        rating: dan + rand(-0.8, 0.8),
        lv: POS_LV[p] + rand(-0.15, 0.15),
      };
    };
    const teamName = () => {
      let n;
      do n = `${pick(NAME_POOL.region)} ${pick(NAME_POOL.hall)}${pick(TEAM_SUFFIX)}`; while (usedTeams.has(n));
      usedTeams.add(n);
      return n;
    };
    this.player = { name: playerDojo || '도전자', isPlayer: true, members: [] };
    for (let p = 0; p < 3; p++) {
      this.player.members.push(p === pos
        ? { name: playerName, isPlayer: true, pos: p, dan: 0, style: '머리', stance: playerStance, look: LOOKS.player, rating: 4.5, lv: 0 }
        : member(p));
    }
    const teams = [];
    while (teams.length < this.size - 1) teams.push({ name: teamName(), members: [0, 1, 2].map(member) });
    for (const t of teams) t.rating = t.members.reduce((s, m) => s + m.rating, 0) / 3;
    this.entrants = shuffle(teams);
    this.entrants.splice(randInt(0, this.size - 1), 0, this.player);
    this.rounds = [this.entrants.slice()];
    this.results = [];   // 회전마다 [{a, b, winner, score:[a 이긴 사람, b 이긴 사람], daihyo}]
    this.round = 0;
    this.lost = false;
    this.champion = false;
    this.retries = 0;    // 이번 회전에서 다시 도전한 횟수 (팀은 졌지만 내 시합은 지지 않았을 때)
    this.cur = null;     // 지금 치르는 팀 시합
  }

  get list() { return this.rounds[this.round]; }
  get roundName() { return this.roundNames[this.round]; }
  opponent() {
    const L = this.list, i = L.indexOf(this.player);
    return L[i ^ 1];
  }

  /* 대진표의 다음 시합 한 줄 */
  nextLine() {
    const o = this.opponent();
    return `다음 시합 — ${this.roundName} : ${o.name}  (선봉 ${o.members[0].name} · 중견 ${o.members[1].name} · 주장 ${o.members[2].name})`;
  }

  /* 팀 시합 시작 — 자리마다 시합 결과 {winner:'L'|'R'|null, lp, rp}를 채워 감 */
  startMatch() {
    const opp = this.opponent();
    let best = 2;
    opp.members.forEach((m, i) => { if (m.lv > opp.members[best].lv + 0.05) best = i; });
    this.cur = { opp, bouts: [null, null, null], daihyo: null, daihyoOpp: best, opened: false };
    return this.cur;
  }

  /* NPC 선수 실력 — 회전 실력 + 자리마다 차이 (우리 팀 동료도 같은 식이라 동료 시합은 대개 엇비슷함) */
  level(m) { return clamp(TEAM_ROUND_SKILL[this.round] + (m.lv || 0), 0, 3); }

  /* 지금까지 — 이긴 사람 수 w, 딴 판 수 p ([우리, 상대]) */
  tally(cur = this.cur) {
    const w = [0, 0], p = [0, 0];
    for (const b of cur.bouts) {
      if (!b) continue;
      if (b.winner === 'L') w[0]++;
      else if (b.winner === 'R') w[1]++;
      p[0] += b.lp.length;
      p[1] += b.rp.length;
    }
    return { w, p };
  }

  /* 다음 시합 — 0·1·2 자리, 'daihyo' 대표전, 'done' 끝 */
  nextBout(cur = this.cur) {
    const i = cur.bouts.findIndex((b) => !b);
    if (i >= 0) return i;
    const t = this.tally(cur);
    if (!cur.daihyo && t.w[0] === t.w[1] && t.p[0] === t.p[1]) return 'daihyo';
    return 'done';
  }

  /* 우리 팀이 이겼나 (아직 모르면 null) */
  won(cur = this.cur) {
    const t = this.tally(cur);
    if (t.w[0] !== t.w[1]) return t.w[0] > t.w[1];
    if (t.p[0] !== t.p[1]) return t.p[0] > t.p[1];
    return cur.daihyo ? cur.daihyo.winner === 'L' : null;
  }

  /* 우리 팀 시합이 끝나면 이번 회전의 다른 팀 시합들도 결과를 정함 */
  finishRound(won) {
    const cur = this.cur, t = this.tally(cur), L = this.list, res = [];
    for (let i = 0; i < L.length; i += 2) {
      const a = L[i], b = L[i + 1];
      if (a === this.player || b === this.player) {
        const me = a === this.player;
        const winner = won ? this.player : cur.opp;
        res.push({ a, b, winner, score: me ? t.w.slice() : [t.w[1], t.w[0]], daihyo: !!cur.daihyo });
      } else res.push(this.simulate(a, b));
    }
    this.results[this.round] = res;
    if (!won) { this.lost = true; return; }
    this.rounds[this.round + 1] = res.map((r) => r.winner);
    this.round++;
    if (this.round >= this.roundNames.length) this.champion = true;
  }

  /* NPC끼리 개인 시합 하나 — 비김이 있음 */
  simBout(x, y, noDraw) {
    const p = clamp(0.5 + (x.rating - y.rating) * 0.13, 0.15, 0.85);
    if (!noDraw && Math.random() < 0.2) { const k = Math.random() < 0.6 ? 0 : 1; return { winner: null, pa: k, pb: k }; }
    const ws = noDraw ? 1 : Math.random() < 0.3 ? 1 : 2;
    const ls = ws === 2 && Math.random() < 0.4 ? 1 : 0;
    return Math.random() < p ? { winner: 'a', pa: ws, pb: ls } : { winner: 'b', pa: ls, pb: ws };
  }
  simulate(A, B) {
    const w = [0, 0], pt = [0, 0];
    for (let i = 0; i < 3; i++) {
      const r = this.simBout(A.members[i], B.members[i]);
      if (r.winner === 'a') w[0]++; else if (r.winner === 'b') w[1]++;
      pt[0] += r.pa; pt[1] += r.pb;
    }
    let winner, daihyo = false;
    if (w[0] !== w[1]) winner = w[0] > w[1] ? A : B;
    else if (pt[0] !== pt[1]) winner = pt[0] > pt[1] ? A : B;
    else { daihyo = true; winner = this.simBout(A.members[2], B.members[2], true).winner === 'a' ? A : B; }
    return { a: A, b: B, winner, score: w, daihyo };
  }

  /* 정렬·례에서 마지막 경기자 — 대표전을 했으면 대표, 아니면 주장 */
  lastIndex(side, cur = this.cur) {
    if (!cur.daihyo) return 2;
    return side === 0 ? this.pos : cur.daihyoOpp;
  }
}

/* NPC끼리의 단체전 시합 — 서로 신중하게 (TEAM_CALM) */
function calmAI(ai) {
  const k = TEAM_CALM(clamp((ai.lv - 0.5) / 2.5, 0, 1)), L = ai.L;
  ai.L = Object.assign({}, L, {
    aggression: L.aggression * k.aggression, debana: L.debana * k.debana, punish: L.punish * k.punish,
    precision: L.precision + k.precision, hover: L.hover + k.hover,
  });
  ai.S = Object.assign({}, ai.S, { aggr: ai.S.aggr * k.aggr });
  ai.me.kamae = k.kamae;
}

// ── 례·시상식 연출 도구 (ceremony.js도 씀) ──
/* 정해진 때에 할 일 */
class Timeline {
  constructor() { this.t = 0; this.ev = []; }
  at(t, fn) { this.ev.push({ t, fn }); this.ev.sort((a, b) => a.t - b.t); return this; }
  update(dt) {
    this.t += dt;
    while (this.ev.length && this.ev[0].t <= this.t) this.ev.shift().fn();
  }
  get empty() { return !this.ev.length; }
}

/* 정해진 자리로 걷기 — 여럿을 한꺼번에 (Match.walkTo와 같은 방식: 속도를 넣어 발놀림이 따라 움직임) */
class Walker {
  constructor() { this.list = []; }
  to(f, x, z, dur) {
    this.list = this.list.filter((w) => w.f !== f);
    this.list.push({ f, x0: f.x, z0: f.z, x1: x, z1: z, t: 0, dur });
  }
  update(dt) {
    for (const w of this.list) {
      w.t += dt;
      const k = easeInOut(clamp(w.t / w.dur, 0, 1));
      const nx = lerp(w.x0, w.x1, k), nz = lerp(w.z0, w.z1, k);
      w.f.vx = (nx - w.f.x) / dt;
      w.f.vz = (nz - w.f.z) / dt;
      w.f.x = nx;
      w.f.z = nz;
    }
    this.list = this.list.filter((w) => {
      if (w.t < w.dur) return true;
      w.f.vx = w.f.vz = 0;
      return false;
    });
  }
  get busy() { return this.list.length > 0; }
}

/* 카메라를 천천히 옮김 (x, 확대) */
function camGlide(cam, g, dt) {
  if (!g) return null;
  g.t += dt;
  const k = easeInOut(clamp(g.t / g.dur, 0, 1));
  cam.x = lerp(g.x0, g.x1, k);
  cam.ppm = lerp(g.p0, g.p1, k);
  if (g.f0 != null) cam.focusY = lerp(g.f0, g.f1, k);
  cam.update();
  return g.t < g.dur ? g : null;
}
const glideTo = (cam, x, ppm, dur, focusY) => ({ t: 0, dur, x0: cam.x, x1: x, p0: cam.ppm, p1: ppm, f0: focusY == null ? null : cam.focusY, f1: focusY });

function sceneCamera(x, width, focusY = 0.8) {
  const c = new Camera();
  c.x = x;
  c.ppm = CONFIG.W / width;
  c.zMid = 0;
  c.focusY = focusY;
  c.update();
  return c;
}

/* 심판 구호처럼 가운데 위에 크게 — Match.drawCall과 같은 모양 */
function drawCallBox(ctx, c, y = 205) {
  if (!c) return;
  const appear = clamp(c.t / 0.12, 0, 1), fade = clamp((c.dur - c.t) / 0.3, 0, 1);
  const a = Math.min(appear, fade);
  if (a <= 0) return;
  const size = c.size || 60;
  const sc = 1 + (1 - easeOut(appear)) * 0.35;
  ctx.save();
  ctx.translate(CONFIG.W / 2, y);
  ctx.scale(sc, sc);
  ctx.font = font(size, 'bold');
  const tw = ctx.measureText(c.text).width;
  inkSwipe(ctx, 0, 0, Math.round(tw + size * 1.7), Math.round(size * 1.3), '#15100c', [...c.text].length * 31 + 7, 0.9 * a);
  brushText(ctx, c.text, 0, 4, size, { color: '#f6eddb', alpha: a });
  if (c.color) {
    const S = SIDE[c.color], sx = tw / 2 + size * 0.95, r = size * 0.32;
    ctx.globalAlpha = a;
    ctx.fillStyle = S.flag;
    ctx.strokeStyle = S.flagEdge;
    ctx.lineWidth = 2;
    roundRect(ctx, sx - r, -r, r * 2, r * 2, 6);
    ctx.fill();
    ctx.stroke();
    brushText(ctx, S.flagName, sx, 3, size * 0.4, { color: c.color === 'white' ? COLORS.ink : '#ffffff', alpha: a });
  }
  ctx.restore();
}

/* 장면 아래쪽 설명 띠 */
function drawCaption(ctx, text, alpha = 1) {
  if (!text || alpha <= 0) return;
  const size = Touch.on ? 21 : 18;
  ctx.save();
  ctx.font = font(size, 'normal');
  const w = Math.min(1180, ctx.measureText(text).width + 48);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(18,11,6,0.66)';
  roundRect(ctx, CONFIG.W / 2 - w / 2, 650, w, 40, 10);
  ctx.fill();
  ctx.restore();
  brushText(ctx, text, CONFIG.W / 2, 671, size, { color: '#f3e9d4', weight: 'normal', alpha });
}

/* 선수 머리 위 '나' 표시 */
function drawMeMarker(ctx, cam, f, alpha = 1) {
  const q = cam.project(f.x, f.menOff ? 1.98 : 2.08, f.z);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = COLORS.red;
  ctx.beginPath();
  ctx.moveTo(q.x - 8, q.y - 11);
  ctx.lineTo(q.x + 8, q.y - 11);
  ctx.lineTo(q.x, q.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  brushText(ctx, '나', q.x, q.y - 26, 20, { color: COLORS.red, stroke: '#fffaf0', strokeWidth: 4, alpha });
}

/* 경기장 그리기 — 배경, 심판, 선수들(앞뒤 순서대로) */
function drawCeremonyStage(ctx, cam, refs, fighters, leftColor, rightColor) {
  Stage.draw(ctx, cam);
  const items = [];
  if (refs) refs.draw(ctx, cam, leftColor, rightColor, items);
  for (const f of fighters) items.push({ z: f.z, draw: () => drawFighter(ctx, cam, f) });
  items.sort((a, b) => a.z - b.z);
  for (const it of items) it.draw();
}

/* 선수 하나의 포즈를 그 선수만 바꿈 (공유 포즈 표는 건드리지 않음) */
function customPose(f, name, base, over) {
  if (!f.ownPoses) { f.poses = Object.assign({}, f.poses); f.ownPoses = true; }
  f.poses[name] = mkPose(Object.assign({}, POSES[base], over));
  return name;
}

// ── 단체전 표 ──
const sideColor = (s) => (s === 0 ? Game.color : Game.color === 'white' ? 'blue' : 'white');

function drawPointMarks(ctx, pts, x, y, dir, r = 14) {
  pts.forEach((m, i) => {
    const px = x + dir * i * (r * 2 + 6);
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, y, r, 0, Math.PI * 2);
    ctx.stroke();
    brushText(ctx, TARGETS[m] ? TARGETS[m].mark : '?', px, y + 1, r * 1.15, { color: COLORS.red });
  });
}

/* 자리마다 두 팀 선수와 결과 — 선봉·중견·주장(·대표전). next 줄은 붉게 칠함 */
function drawTeamTable(ctx, T, cur, y0, rowH, next) {
  const rows = [0, 1, 2];
  if (cur.daihyo || next === 'daihyo') rows.push('daihyo');
  const cx = CONFIG.W / 2;
  rows.forEach((k, r) => {
    const y = y0 + r * rowH, dh = k === 'daihyo';
    const lm = T.player.members[dh ? T.pos : k], rm = cur.opp.members[dh ? cur.daihyoOpp : k];
    const b = dh ? cur.daihyo : cur.bouts[k];
    if (next === k) {
      ctx.save();
      ctx.fillStyle = 'rgba(179,38,30,0.1)';
      roundRect(ctx, 190, y - rowH / 2 + 4, 900, rowH - 8, 10);
      ctx.fill();
      ctx.restore();
      brushText(ctx, '다음', 214, y, 16, { color: COLORS.red, weight: 'bold' });
    }
    // 가운데 자리 이름과 결과
    ctx.save();
    ctx.fillStyle = dh ? 'rgba(120,24,16,0.85)' : 'rgba(26,20,16,0.82)';
    roundRect(ctx, cx - 52, y - 22, 104, 44, 8);
    ctx.fill();
    ctx.restore();
    brushText(ctx, dh ? CALLS.daihyo : TEAM_POS[k], cx, y + 1, 22, { color: '#f6eddb' });
    const res = !b ? '' : b.winner === 'L' ? `${COLORS[sideColor(0)].name} 승` : b.winner === 'R' ? `${COLORS[sideColor(1)].name} 승` : '× 비김';
    if (res) brushText(ctx, res, cx, y + 34, 14, { color: b.winner ? COLORS.red : '#5a4630', weight: 'normal' });
    // 이름
    const nameColor = (side, m) => (!b ? (m.isPlayer ? COLORS.red : COLORS.ink) : b.winner === side ? COLORS.red : b.winner ? 'rgba(60,45,30,0.5)' : COLORS.ink);
    const sub = (m) => `${STANCES[m.stance].name}${m.dan ? ' · ' + m.dan + '단' : ''}${m.isPlayer ? '' : ' · ' + m.style}`;
    const lName = lm.isPlayer ? `${lm.name} (나)` : lm.name;
    brushText(ctx, lName, cx - 170, y - 6, 24, { align: 'right', color: nameColor('L', lm), weight: b && b.winner === 'L' ? 'bold' : 'normal' });
    brushText(ctx, sub(lm), cx - 170, y + 19, 13, { align: 'right', color: '#6a5640', weight: 'normal' });
    brushText(ctx, rm.name, cx + 170, y - 6, 24, { align: 'left', color: nameColor('R', rm), weight: b && b.winner === 'R' ? 'bold' : 'normal' });
    brushText(ctx, sub(rm), cx + 170, y + 19, 13, { align: 'left', color: '#6a5640', weight: 'normal' });
    if (b) {
      drawPointMarks(ctx, b.lp, cx - 76, y, -1);
      drawPointMarks(ctx, b.rp, cx + 76, y, 1);
    }
  });
}

/* 두 팀 이름과 지금까지 성적 */
function drawTeamHeader(ctx, T, cur, y) {
  const t = T.tally(cur), cx = CONFIG.W / 2;
  for (const s of [0, 1]) {
    const team = s ? cur.opp : T.player, x = s ? cx + 330 : cx - 330, col = sideColor(s);
    const size = Math.min(34, 300 / Math.max(1, [...team.name].length));
    brushText(ctx, team.name, x, y, size);
    ctx.save();
    ctx.fillStyle = COLORS[col].chip;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    ctx.fillRect(x - 64, y + 26, 18, 18);
    ctx.strokeRect(x - 63.5, y + 26.5, 17, 17);
    ctx.restore();
    brushText(ctx, `${COLORS[col].name}${s ? '' : ' · 우리 팀'} — ${t.w[s]}승 ${t.p[s]}판`, x - 40, y + 36, 17, { align: 'left', weight: 'normal', color: '#4a3826' });
  }
  brushText(ctx, `${t.w[0]} : ${t.w[1]}`, cx, y + 6, 46, { color: COLORS.ink });
  brushText(ctx, '이긴 사람 수', cx, y + 42, 13, { color: '#7a6448', weight: 'normal' });
}

// ── 팀 시합 표 — 시합 전(정렬 전), 시합 사이, 다 끝난 뒤 ──
const TeamBoardScene = {
  enter() {
    const T = Game.tour;
    if (!T.cur) T.startMatch();
    const cur = T.cur;
    this.pre = !cur.opened;
    this.next = this.pre ? 0 : T.nextBout(cur);
    this.tip = this.pre ? pick(TEAM_TIPS.concat(TIPS.map(tipText))) : null;
    Sound.play('title');
    if (this.pre) Sound.fx.taiko(undefined, 0.8, 1);
    const n = this.next;
    const mine = n === 'daihyo' || n === T.pos;
    this.btns = [];
    if (this.pre) this.btns.push({ id: 'open', x: 510, y: 642, w: 260, h: 56, label: '입장 · 정렬', primary: true, size: 26 });
    else if (n === 'done') this.btns.push({ id: 'close', x: 510, y: 642, w: 260, h: 56, label: '정렬 · 례', primary: true, size: 26 });
    else if (mine) this.btns.push({ id: 'play', x: 510, y: 642, w: 260, h: 56, label: n === 'daihyo' ? '대표전 시작' : '시합 시작', primary: true, size: 26 });
    else {
      this.btns.push({ id: 'watch', x: 372, y: 642, w: 260, h: 56, label: '시합 보기', primary: true, size: 26 });
      this.btns.push({ id: 'skip', x: 650, y: 645, w: 260, h: 50, label: '결과만 보기', size: 22 });
    }
  },
  act(id) {
    if (id === 'open') Game.go(LineupScene, 'open');
    else if (id === 'close') Game.go(LineupScene, 'close');
    else Game.go(TeamBoutScene, { index: this.next, skip: id === 'skip' });
  },
  update(dt) {
    this.t += dt;
    if (this.t < 0.3) return;
    if (this.pre && Input.wasPressed('Escape')) { Game.go(BracketScene); return; }
    if (Input.wasPressed('KeyH')) { Manual.open(); return; }
    if (confirmPressed()) this.act(this.btns[0].id);
    else if (this.btns[1] && (Input.wasPressed('KeyS') || Input.wasPressed('ArrowDown'))) this.act('skip');
    else if (Game.auto && this.t > 1.0) this.act(this.btns[this.btns.length - 1].id);
  },
  click(x, y) {
    if (this.t < 0.3) return;
    const b = this.btns.find((b) => hitBtn(b, x, y));
    if (b) this.act(b.id);
  },
  draw(ctx) {
    const T = Game.tour, cur = T.cur, n = this.next;
    drawPaperBG(ctx);
    brushText(ctx, `${T.roundName} · 단체전`, 640, 44, 38);
    drawTeamHeader(ctx, T, cur, 110);
    drawTeamTable(ctx, T, cur, this.pre ? 226 : 222, 78, this.pre ? null : n);
    let msg;
    if (this.pre) {
      msg = null;
      const size = Touch.on ? 20 : 17, lines = textLines(ctx, '요령 — ' + this.tip, 760, size);
      const lh = size + 6, bh = 20 + lines.length * lh, top = 618 - bh;
      ctx.save();
      ctx.fillStyle = 'rgba(255,250,238,0.6)';
      roundRect(ctx, 250, top, 780, bh, 8);
      ctx.fill();
      ctx.restore();
      lines.forEach((l, i) => brushText(ctx, l, 640, top + 10 + lh / 2 + i * lh, size, { weight: 'normal' }));
      brushText(ctx, `내 자리 — ${TEAM_POS[T.pos]} (${T.pos + 1}번)` + (T.retries ? ` · 재도전 ${T.retries}번째` : ''), 640, top - 22, 20, { color: COLORS.red, weight: 'normal' });
    } else if (n === 'done') {
      const w = T.won(cur), t = T.tally(cur);
      const how = cur.daihyo ? '대표전에서' : t.w[0] !== t.w[1] ? `${t.w[0]}승 ${t.w[1]}패로` : `판 수 ${t.p[0]} : ${t.p[1]}로`;
      msg = w ? `우리 팀 승리 — ${how} 이겼습니다` : `우리 팀 패배 — ${how} 졌습니다`;
    } else if (n === 'daihyo') {
      msg = '이긴 사람 수도 판 수도 같음 — 대표전으로 승부를 가립니다 (시간 제한 없이 한 판)';
    } else {
      const lm = T.player.members[n], rm = cur.opp.members[n];
      msg = `다음 — ${TEAM_POS[n]}전 : ${lm.isPlayer ? lm.name + ' (나)' : lm.name}  對  ${rm.name}`;
    }
    if (msg) brushText(ctx, msg, 640, 584, 22, { weight: 'normal', color: n === 'done' ? COLORS.red : '#3a2a1c' });
    for (const b of this.btns) {
      const label = Touch.on ? b.label : b.id === 'skip' ? b.label + ' (S)' : b.label;
      drawButton(ctx, Object.assign({}, b, { label }), hitBtn(b, Game.mouse.x, Game.mouse.y));
    }
  },
};

// ── 정렬·례 — 'open' 시합 전(그 뒤 우리 팀 파이팅), 'close' 다 끝난 뒤(주심이 이긴 팀을 알림) ──
const LineupScene = {
  enter(kind) {
    const T = Game.tour, cur = T.cur;
    this.kind = kind;
    this.done = false;
    this.tl = new Timeline();
    this.walk = new Walker();
    this.call = null;
    this.shout = null;
    this.glide = null;
    this.left = false;
    this.cam = sceneCamera(0, 12.8, 0.8);
    this.refs = new Referees();
    this.refs.chief.x = this.refs.chief.tx = 0;
    this.refs.chief.z = -3.2;
    const pc = sideColor(0), oc = sideColor(1);
    this.sides = [T.player, cur.opp].map((team, s) => team.members.map((m, i) => {
      // 정렬 — 시합 전: 선봉·중견은 호구와 죽도, 주장은 호면·호완을 벗음 / 끝난 뒤: 마지막 경기자만 호구와 죽도
      const bare = kind === 'open' ? i === 2 : i !== T.lastIndex(s, cur);
      const f = new Fighter({ name: m.name, color: s ? oc : pc, look: m.isPlayer ? LOOKS.player : m.look, stance: 'chudan', menOff: bare, noSword: bare });
      const dir = s ? 1 : -1;
      f.place(dir * (BOW_X + i * 0.8), -0.8 + i * 0.8, -dir);
      f.bare = bare;
      f.isMe = !!m.isPlayer;
      f.side = s;
      this.stand(f);
      f.pose = mkPose(f.P(f.scriptPose));
      return f;
    }));
    this.all = this.sides.flat();
    Sound.play('match');
    Touch.releaseAll();
    const tl = this.tl;
    if (kind === 'open') {
      this.caption = '정렬 — 선봉·중견은 호구를 갖추고 죽도를 들며, 주장은 호면을 벗고 섭니다';
      tl.at(1.0, () => this.say('례'));
      tl.at(1.25, () => this.all.forEach((f) => this.bow(f)));
      tl.at(2.4, () => this.all.forEach((f) => this.stand(f)));
      tl.at(3.0, () => this.leave());
      tl.at(3.5, () => { this.caption = ''; this.glide = glideTo(this.cam, this.hx, CONFIG.W / 5.6, 1.7, 0.84); });
      tl.at(5.5, () => this.huddle());
      tl.at(5.9, () => { this.shout = { text: '하나, 둘, 셋!', t: 0, dur: 1.0, size: 40 }; });
      tl.at(6.9, () => this.cheer());
      tl.at(8.9, () => this.finish());
    } else {
      const w = T.won(cur), s = w ? 0 : 1, team = s ? cur.opp : T.player;
      this.caption = '정렬 — 마지막 경기자만 호구를 갖추고 죽도를 듭니다';
      tl.at(0.8, () => {
        this.refs.chief.raise(s ? 'R' : 'L');   // 주심이 이긴 팀 쪽 깃발을 듦
        this.say(CALLS.win, sideColor(s), 2.0);
        this.caption = `${team.name} 승`;
        Sound.fx.hyoshigi();
        Sound.jingle(w ? 'win' : 'lose');
      });
      tl.at(2.8, () => { this.refs.lower(); this.say('례'); this.caption = '단체 간의 례'; });
      tl.at(3.05, () => this.all.forEach((f) => this.bow(f)));
      tl.at(4.2, () => this.all.forEach((f) => this.stand(f)));
      tl.at(4.8, () => this.leave());
      tl.at(6.6, () => this.finish());
    }
  },
  stand(f) { f.setScripted(true, f.bare ? 'bare' : 'sageto'); },
  bow(f) { f.setScripted(true, f.bare ? 'bareBow' : 'bow'); },
  say(text, color, dur = 1.1) { this.call = { text, t: 0, dur, color }; },
  /* 례를 마치고 물러남 — 시합 전에는 상대 팀은 자리로, 우리 팀은 경기장 밖 파이팅 자리로 */
  leave() {
    this.left = true;
    for (const f of this.all) f.startTurn();
    if (this.kind === 'open') {
      this.hx = -7.1;
      const hz = 0.9;
      for (const f of this.sides[1]) this.walk.to(f, f.x + 3.2, f.z, 2.4);
      const spots = [[this.hx - 0.5, hz], [this.hx + 0.5, hz], [this.hx - 0.05, hz - 0.75]];
      this.sides[0].forEach((f, i) => this.walk.to(f, spots[i][0], spots[i][1], 2.3));
      this.tl.at(this.tl.t + 2.45, () => {
        // 둥글게 모여 서로 마주 봄 — 선봉은 오른쪽, 중견은 왼쪽, 주장은 뒤에서 오른쪽을 봄
        const want = [1, -1, 1];
        this.sides[0].forEach((f, i) => { if (f.facing !== want[i] && !f.turn) f.startTurn(); });
      });
    } else {
      for (const f of this.all) this.walk.to(f, f.x + (f.side ? 3.4 : -3.4), f.z, 2.0);
    }
  },
  huddle() {
    this.sides[0].forEach((f, i) => {
      if (i === 2) f.setScripted(true, customPose(f, 'huddleBack', f.bare ? 'huddleBare' : 'huddle', { rhx: 0.14, rhy: 1.12, lean: 0.1 }));
      else f.setScripted(true, f.bare ? 'huddleBare' : 'huddle');
    });
    Sound.fx.taiko(undefined, 0.5, 1.1);
  },
  cheer() {
    this.sides[0].forEach((f, i) => {
      if (i === 2) f.setScripted(true, customPose(f, 'cheerBack', f.bare ? 'cheerBare' : 'cheer', { rhx: 0.1 }));
      else f.setScripted(true, f.bare ? 'cheerBare' : 'cheer');
    });
    this.shout = { text: '파이팅!', t: 0, dur: 1.9, size: 84 };
    Sound.fx.taiko(undefined, 1.2, 0.95);
    Sound.fx.ka(undefined, 0.9);
    Sound.fx.applause(undefined, 0.25, 1.6);
  },
  finish() {
    if (this.done) return;
    this.done = true;
    const T = Game.tour;
    if (this.kind === 'open') { T.cur.opened = true; Game.go(TeamBoardScene); }
    else Game.go(TeamResultScene);
  },
  update(dt) {
    this.t += dt;
    if (this.done) return;
    if ((confirmPressed() || Input.wasPressed('Escape')) && this.t > 0.4) { this.finish(); return; }
    if (Game.auto && this.t > 2.5) { this.finish(); return; }
    this.tl.update(dt);
    if (this.done) return;
    this.walk.update(dt);
    this.all.forEach((f) => f.update(dt, this.sides[1 - f.side][0], null));
    this.refs.update(dt);
    this.glide = camGlide(this.cam, this.glide, dt);
    if (this.call) { this.call.t += dt; if (this.call.t > this.call.dur) this.call = null; }
    if (this.shout) { this.shout.t += dt; if (this.shout.t > this.shout.dur) this.shout = null; }
  },
  click() { if (this.t > 0.4) this.finish(); },
  draw(ctx) {
    const T = Game.tour, cur = T.cur, cam = this.cam;
    drawCeremonyStage(ctx, cam, this.refs, this.all, sideColor(0), sideColor(1));
    // 팀 이름 — 줄 가운데(중견) 머리 위
    if (!this.left) {
      for (const s of [0, 1]) {
        const f = this.sides[s][1], q = cam.project(f.x, 2.55, f.z);
        brushText(ctx, (s ? cur.opp : T.player).name, q.x, q.y, 24, { color: '#fffaf0', stroke: '#1a1410', strokeWidth: 5 });
      }
    }
    const me = this.all.find((f) => f.isMe);
    if (me) drawMeMarker(ctx, cam, me, this.left && this.kind === 'close' ? 0 : 1);
    Stage.vignette(ctx);
    // 위 띠 — 무슨 장면인지
    brushText(ctx, `${T.roundName} · 단체전 — ${this.kind === 'open' ? '정렬' : '경기 끝 정렬'}`, 640, 40, 26, { color: '#fffaf0', stroke: '#1a1410', strokeWidth: 5 });
    drawCallBox(ctx, this.call);
    if (this.shout) {
      const s = this.shout, a = Math.min(clamp(s.t / 0.1, 0, 1), clamp((s.dur - s.t) / 0.35, 0, 1));
      const k = 1 + (1 - easeOut(clamp(s.t / 0.18, 0, 1))) * 0.4;
      ctx.save();
      ctx.translate(640, 190);
      ctx.scale(k, k);
      brushText(ctx, s.text, 0, 0, s.size, { color: '#fff6e0', stroke: COLORS.red, strokeWidth: s.size > 60 ? 10 : 6, alpha: a });
      ctx.restore();
    }
    drawCaption(ctx, this.caption);
    if (!Touch.on) brushText(ctx, 'Enter 넘기기', CONFIG.W - 18, 700, 14, { align: 'right', color: '#e9dcc0', weight: 'normal', alpha: 0.7 });
  },
};

// ── 팀 시합 하나 — 내 자리는 직접, 동료 자리는 NPC끼리(보거나 건너뜀) ──
const TeamBoutScene = {
  enter(o) {
    const T = Game.tour, cur = T.cur;
    this.index = o.index;
    const dh = o.index === 'daihyo';
    const me = T.player.members[dh ? T.pos : o.index], op = cur.opp.members[dh ? cur.daihyoOpp : o.index];
    this.mine = !!me.isPlayer;
    this.ff = !!o.skip;
    this.match = new Match({
      round: T.round,
      label: dh ? CALLS.daihyo : `${T.roundName} · ${TEAM_POS[o.index]}전`,
      auto: Game.auto,
      draw: !dh,        // 단체전 개인 시합은 시간이 끝나 판 수가 같으면 비김
      sudden: dh,       // 대표전은 시간 제한 없이 한 판
      home: 'L',
      left: this.mine
        ? { name: Game.name, color: sideColor(0), isPlayer: true, look: LOOKS.player, aff: T.player.name, level: 2, style: '머리', stance: Game.stance }
        : { name: me.name, color: sideColor(0), isPlayer: false, look: me.look, aff: T.player.name, level: T.level(me), style: me.style, stance: me.stance },
      right: { name: op.name, color: sideColor(1), isPlayer: false, look: op.look, aff: cur.opp.name, level: T.level(op), style: op.style, stance: op.stance },
      onEnd: (r) => this.onEnd(r),
      drawExtra: (ctx, m) => this.drawExtra(ctx, m),
      time: TEAM_MATCH_TIME,
    });
    if (!this.mine) for (const ai of this.match.ai.values()) calmAI(ai);   // NPC끼리는 신중하게 — 비김이 나옴
    this.skipBtn = { x: 1060, y: 114, w: 206, h: 44, label: '건너뛰기 ▶▶', size: 19 };
    Touch.releaseAll();
  },
  /* 남은 시합을 순식간에 계산 (한 프레임에 12ms까지, 소리 없이) */
  fastForward() {
    const m = this.match, t0 = performance.now();
    Sound.hush = true;
    try {
      for (let n = 0; n < 30000 && !m.done && performance.now() - t0 < 12; n++) m.update(CONFIG.STEP);
    } finally { Sound.hush = false; }
  },
  update(dt) {
    this.t += dt;
    const m = this.match;
    if (this.ff) { this.fastForward(); return; }
    if (!this.mine) {
      if (this.t > 0.2 && !m.done && (Input.wasPressed('Enter') || Input.wasPressed('Escape') || Input.wasPressed('KeyS'))) {
        for (const k of ['Enter', 'Escape', 'KeyS', 'Space']) Input.consume(k);
        this.ff = true;
        return;
      }
      m.update(dt);
      return;
    }
    if (Input.wasPressed('Escape') && !m.done) m.paused = !m.paused;
    if (m.paused && Input.wasPressed('KeyQ')) { m.paused = false; m.forfeit(); return; }
    if (m.paused && Input.wasPressed('KeyH')) { Manual.open(); return; }
    m.update(dt);
  },
  pause() { if (this.mine && this.match && !this.match.done) this.match.paused = true; },
  click(x, y) {
    const m = this.match;
    if (!m || m.done || this.ff) return;
    if (!this.mine) {
      if (hitBtn(this.skipBtn, x, y)) this.ff = true;
      else m.tapped = true;
      return;
    }
    if (m.paused) {
      const b = m.pauseButtons().find((b) => hitBtn(b, x, y));
      if (!b) return;
      if (b.id === 'resume') m.paused = false;
      else if (b.id === 'manual') Manual.open();
      else if (b.id === 'forfeit' && !m.forfeitArmed) m.forfeitArmed = true;
      else if (b.id === 'forfeit') { m.paused = false; m.forfeit(); }
      else Sound.toggleMute();
      return;
    }
    if (Touch.hitPause(x, y)) { m.paused = true; return; }
    m.tapped = true;
  },
  draw(ctx) { this.match.draw(ctx); },
  drawExtra(ctx, m) {
    // 팀 성적 — 왼쪽 위 작은 표 (가운데 대회 현수막을 가리지 않게, 오른쪽 건너뛰기 단추와 짝)
    const T = Game.tour, t = T.tally(T.cur), cx = CONFIG.W / 2, x = 14, y = 112, w = 262;
    ctx.save();
    ctx.fillStyle = 'rgba(22,14,9,0.66)';
    roundRect(ctx, x, y, w, 58, 8);
    ctx.fill();
    ctx.restore();
    const nm = (s) => { const n = s ? T.cur.opp.name : T.player.name; return [...n].length > 9 ? [...n].slice(0, 9).join('') + '…' : n; };
    for (const sd of [0, 1]) {
      const ry = y + 16 + sd * 26;
      ctx.fillStyle = COLORS[sideColor(sd)].chip;
      ctx.fillRect(x + 12, ry - 6, 12, 12);
      brushText(ctx, nm(sd) + (sd ? '' : ' (우리)'), x + 32, ry + 1, 15, { align: 'left', color: '#f3e9d4', weight: 'normal' });
      brushText(ctx, `${t.w[sd]}승 ${t.p[sd]}판`, x + w - 12, ry + 1, 15, { align: 'right', color: '#f3e9d4' });
    }
    if (!this.mine && !m.done && !this.ff) {
      const label = Touch.on ? this.skipBtn.label : this.skipBtn.label + ' Enter';
      drawButton(ctx, Object.assign({}, this.skipBtn, { label }), hitBtn(this.skipBtn, Game.mouse.x, Game.mouse.y));
    }
    if (this.ff) {
      ctx.save();
      ctx.fillStyle = 'rgba(14,9,5,0.55)';
      ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
      ctx.restore();
      brushText(ctx, '결과 계산 중…', cx, CONFIG.H / 2, 40, { color: '#f6eddb' });
    }
  },
  onEnd(r) {
    const T = Game.tour, cur = T.cur, m = this.match;
    if (r.forfeited) { Game.quitTour(); Game.go(TitleScene); return; }   // 기권 — 대회를 그만둠
    const rec = { winner: r.winner === m.left ? 'L' : r.winner === m.right ? 'R' : null, lp: r.leftPoints, rp: r.rightPoints, encho: r.encho };
    if (this.index === 'daihyo') cur.daihyo = rec;
    else cur.bouts[this.index] = rec;
    Game.go(TeamBoardScene);
  },
};

// ── 팀 시합 결과 ──
const TeamResultScene = {
  enter() {
    const T = Game.tour;
    this.cur = T.cur;
    this.rn = T.roundName;
    this.won = !!T.won(this.cur);
    // 재도전 — 팀이 졌어도 내 시합을 지지 않았으면(비김 포함) 같은 상대와 다시. 대표전까지 갔다 졌으면 내가 진 것
    const mine = this.cur.bouts[T.pos];
    this.retry = !this.won && !this.cur.daihyo && !!mine && mine.winner !== 'R';
    if (!this.retry) T.finishRound(this.won);
    if (this.won) { Game.recordTeam(T.round); T.retries = 0; }
    if (T.champion) { Game.teamTitles++; store.set('teamTitles', Game.teamTitles); Account.winTour(T); }
    Sound.play(null);
    this.btn = this.retry
      ? { x: 372, y: 640, w: 260, h: 58, primary: true, size: 26, label: '다시 도전' }
      : { x: 500, y: 640, w: 280, h: 58, primary: true, size: 26, label: !this.won ? '처음으로' : T.champion ? '시상식' : '대진표로' };
    this.quitBtn = this.retry ? { x: 650, y: 643, w: 260, h: 52, size: 22, label: '처음으로' } : null;
  },
  update(dt) {
    this.t += dt;
    if (this.quitBtn && Input.wasPressed('Escape') && this.t > 0.6) { this.quit(); return; }
    if ((confirmPressed() && this.t > 0.6) || (Game.auto && this.t > 2.0)) this.next();
  },
  click(x, y) {
    if (this.t <= 0.4) return;
    if (hitBtn(this.btn, x, y)) this.next();
    else if (this.quitBtn && hitBtn(this.quitBtn, x, y)) this.quit();
  },
  quit() { Game.quitTour(); Game.go(TitleScene); },
  next() {
    const T = Game.tour;
    T.cur = null;
    if (this.retry) { T.retries = (T.retries || 0) + 1; Game.go(TeamBoardScene); }   // 같은 상대와 입장·정렬부터 다시
    else if (!this.won) { Game.quitTour(); Game.go(TitleScene); }
    else if (T.champion) Game.go(AwardScene);
    else Game.go(BracketScene);
  },
  draw(ctx) {
    const T = Game.tour, cur = this.cur;
    drawPaperBG(ctx, this.won ? null : 'rgba(40,30,20,0.12)');
    if (this.won) {
      sealStamp(ctx, 640, 120, 120, '勝', { rot: -0.06 });
      brushText(ctx, `${this.rn} 승리!`, 640, 220, 44);
    } else if (this.retry) {
      enso(ctx, 640, 118, 86, 0.25);
      brushText(ctx, '再', 640, 118, 104, { color: '#2a201a' });
      brushText(ctx, `${this.rn} — 팀이 졌습니다`, 640, 220, 40);
    } else {
      enso(ctx, 640, 118, 86, 0.25);
      brushText(ctx, '敗', 640, 118, 104, { color: '#2a201a' });
      brushText(ctx, `${this.rn}에서 졌습니다`, 640, 220, 40);
    }
    drawTeamTable(ctx, T, cur, 300, 66, null);
    const t = T.tally(cur);
    brushText(ctx, `${T.player.name}  ${t.w[0]}승 ${t.p[0]}판  :  ${t.w[1]}승 ${t.p[1]}판  ${cur.opp.name}`, 640, 262, 22, { weight: 'normal' });
    const last = T.roundNames.length - 1;
    let msg = this.won ? (T.champion ? '결승까지 모두 이겼습니다 — 단체전 우승!' : `다음은 ${T.roundNames[Math.min(last, T.round)]}입니다.`)
      : this.retry ? '내 시합은 지지 않았으니 같은 상대와 다시 겨룹니다 — 탈락은 내가 졌을 때만입니다.' : '내가 졌으니 처음부터 — 새 대회에서 다시 도전하세요.';
    if (cur.daihyo && !T.champion) msg = `승수·판수가 같아 대표전에서 ${this.won ? '이겼습니다' : '졌습니다'} — ` + msg;   // 위 줄 성적이 같아 보이는 까닭
    brushText(ctx, msg, 640, 604, 22, { weight: 'normal', color: '#4a3826' });
    drawButton(ctx, this.btn, hitBtn(this.btn, Game.mouse.x, Game.mouse.y));
    if (this.quitBtn) drawButton(ctx, Object.assign({}, this.quitBtn, { label: Touch.on ? this.quitBtn.label : this.quitBtn.label + ' (Esc)' }), hitBtn(this.quitBtn, Game.mouse.x, Game.mouse.y));
  },
};
