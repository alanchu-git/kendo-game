/*
 * 헤드리스 시험 — 게임 스크립트를 가짜 캔버스와 함께 불러와 브라우저 없이 돌림 (Node.js 필요, 게임 실행에는 필요 없음)
 *   node tools/sim.js matches 8   난이도별 NPC 대 NPC 시합 8번씩: 승률, 시합 시간, 타격 결과 통계
 *   node tools/sim.js flow 10     자동 모드로 개인전 화면 흐름 10분 (종목 → 준비 → 대진표 → 시합 → 결과 → 시상식 …), 오류가 나면 멈춤
 *   node tools/sim.js teamflow 10 자동 모드로 단체전 화면 흐름 10분 (대진표 → 정렬·파이팅 → 선봉·중견·주장전 → 정렬 → 결과 …)
 *   node tools/sim.js skills 8    중단 대 중단·상단·이도류, 실력별로 시합 8번씩: 찌름·손목머리를 얼마나 쓰고 맞히는지
 *   node tools/sim.js guard 6     플레이어가 가만히 / Space로 막기만 / 막고 받아치기 / 막고 받아허리 / 받아허리 할 때 NPC가 어떻게 뚫는지
 *   node tools/sim.js stances 10  같은 실력 NPC끼리 자세(중단·상단·이도류)만 바꿔 시합 10번씩: 자세 사이 균형
 *   node tools/sim.js online 20 4 3 온라인 맞춰 가기·되감기 — 두 기기를 4칸 늦고 3칸 흔들리는 가짜 연결로 이어 20시합: 되감은 뒤의 상태가 진짜 키로
 *                                 처음부터 다시 계산한 것과 칸마다 같은지, 두 기기 상태가 칸마다 같은지, 기다린 칸, 되감은 칸, 어긋남 알아채기
 *   node tools/sim.js relay 6       중계 서버를 거친 온라인 — 내 컴퓨터 중계를 띄워 진짜 연결로 6시합, 중간에 끊김·답 멈춤을 일으켜도 같은지 + 방 규칙
 *   node tools/sim.js activity 30 단체전 NPC끼리 시합(3분) 회전마다 30번씩: 1분에 몇 번 치는지, 안 치고 겨누기만 한 가장 긴 시간, 비김, 대표전(세 시합씩 묶어)
 *   node tools/sim.js league       랭킹전 — 서버 규칙(가입·로그인·잠금·대회 표·승단·순위·지우기·관리), HTTP·Cloudflare 쪽 연결, 게임 화면으로 가입부터 탈퇴까지
 *                                 (tools/league-test.js, Node 22.13 이상 — node:sqlite)
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
const mode = process.argv[2] || 'matches';
const N = parseInt(process.argv[3] || '12', 10);

global.window = global;
global.location = { search: mode === 'flow' ? '?auto=1&mode=solo' : mode === 'teamflow' ? '?auto=1&mode=team' : '' };
const mem = {};
global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
// 랭킹전 시험 — 예전 판에서 쌓인 기록이 있는 기기처럼 (첫 실행에 이름·기록은 지우고 설정은 남겨야 함)
if (mode === 'league') Object.assign(mem, { 'kendo.name': '"옛이름"', 'kendo.dojo': '"옛도장"', 'kendo.best': '5', 'kendo.titles': '3', 'kendo.online': '{"w":1,"l":0}', 'kendo.color': '"blue"' });
global.addEventListener = () => {};
const fakeCtx = new Proxy({}, {
  get(t, p) {
    if (p in t) return t[p];
    if (p === 'measureText') return () => ({ width: 40 });
    if (typeof p === 'string' && p.startsWith('create')) return () => ({ addColorStop() {} });
    return () => {};
  },
  set(t, p, v) { t[p] = v; return true; },
});
global.fakeCtx = fakeCtx;
global.document = { getElementById: () => null, createElement: () => ({ getContext: () => fakeCtx, width: 0, height: 0 }), addEventListener() {} };

const files = ['config', 'util', 'input', 'touch', 'audio', 'camera', 'stage', 'fighter', 'fighter-draw', 'referee', 'ai', 'match', 'tournament', 'screens', 'team', 'ceremony', 'manual', 'online', 'regions', 'league'];
for (const f of files) vm.runInThisContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });

vm.runInThisContext(`
function simMatch(level, style, playerLevel, pStance, nStance) {
  let ended = null;
  const m = new Match({ round: level, auto: true,
    left: { name: 'P', color: 'white', isPlayer: true, look: LOOKS.player, level: playerLevel, style: '머리', stance: pStance },
    right: { name: 'N', color: 'blue', isPlayer: false, look: LOOKS.options[0], level, style, stance: nStance },
    onEnd: (r) => { ended = r; } });
  const st = { contacts: {}, flags: [0, 0, 0, 0], by: { P: 0, N: 0 }, keys: {}, fouls: 0, wakare: 0, aiuchi: 0, guards: 0, blocks: 0, perfect: 0, kaeshi: 0, kaeshiPts: 0, why: {} };
  const orig = m.onImpact.bind(m);
  m.onImpact = (att, def) => {
    orig(att, def);
    const J = m.lastJudge;
    st.contacts[J.contact] = (st.contacts[J.contact] || 0) + 1;
    st.flags[J.flags]++;
    st.by[att === m.left ? 'P' : 'N']++;
    if (J.blocked) st.blocks++; if (J.perfect) st.perfect++; if (J.kaeshi) { st.kaeshi++; if (J.flags >= 2) st.kaeshiPts++; }
    if (J.flags >= 2) st.keys[J.key] = (st.keys[J.key] || 0) + 1;
    const w = (att === m.left ? 'P.' : 'N.') + (att.aiWhy || '?'); st.why[w] = st.why[w] || {}; st.why[w][J.contact] = (st.why[w][J.contact] || 0) + 1; if (J.flags >= 2) st.why[w].PT = (st.why[w].PT || 0) + 1;
  };
  const say = m.say.bind(m);
  m.say = (text, o) => { if (text === CALLS.wakare) st.wakare++; if (String(text).startsWith('반칙')) st.fouls++; say(text, o); };
  let t = 0, frame = 0; const seenG = new WeakSet();
  while (!ended && t < 1200) {
    m.update(1 / 60); t += 1 / 60; frame++;
    for (const f of m.fighters) if (f.guard && !seenG.has(f.guard)) { seenG.add(f.guard); st.guards++; }
    if (frame % 20 === 0) m.draw(fakeCtx);
  }
  st.pts = { P: m.left.points.length, N: m.right.points.length };
  return { ended, t, st, clockUsed: CONFIG.MATCH_TIME - m.clock, encho: m.encho, enchoTime: m.enchoTime };
}
function report(level, style, n, playerLevel, pStance = 'chudan', nStance = 'chudan') {
  let pw = 0, tsum = 0, encho = 0, timeups = 0, agg = { contacts: {}, flags: [0,0,0,0], keys: {}, fouls: 0, wakare: 0, guards: 0, blocks: 0, perfect: 0, kaeshi: 0, kaeshiPts: 0, att: 0, why: {} };
  for (let i = 0; i < n; i++) {
    const r = simMatch(level, style, playerLevel, pStance, nStance);
    if (!r.ended) { console.log('  !! match did not end, t=', r.t.toFixed(1)); continue; }
    if (r.ended.playerWon) pw++;
    tsum += r.clockUsed + r.enchoTime;
    if (r.encho) encho++;
    for (const k in r.st.contacts) agg.contacts[k] = (agg.contacts[k] || 0) + r.st.contacts[k];
    r.st.flags.forEach((v, i) => agg.flags[i] += v);
    for (const k in r.st.keys) agg.keys[k] = (agg.keys[k] || 0) + r.st.keys[k];
    for (const w in r.st.why) { agg.why[w] = agg.why[w] || {}; for (const c in r.st.why[w]) agg.why[w][c] = (agg.why[w][c] || 0) + r.st.why[w][c]; }
    agg.pp = (agg.pp || 0) + r.st.pts.P; agg.np = (agg.np || 0) + r.st.pts.N; agg.fouls += r.st.fouls; agg.wakare += r.st.wakare; agg.guards += r.st.guards; agg.att += r.st.by.P + r.st.by.N; for (const k of ['blocks', 'perfect', 'kaeshi', 'kaeshiPts']) agg[k] += r.st[k];
  }
  const st = pStance !== 'chudan' || nStance !== 'chudan' ? ' [' + STANCES[pStance].name + ' 대 ' + STANCES[nStance].name + ']' : '';
  console.log('NPC lv' + level + ' ' + style + ' vs player-AI lv' + playerLevel + st + ': player wins ' + pw + '/' + n +
    ', avg fight time ' + (tsum / n).toFixed(0) + 's, encho ' + encho + ', attacks/match ' + (agg.att / n).toFixed(1));
  console.log('   points P/N', agg.pp, agg.np); console.log('   contacts', JSON.stringify(agg.contacts), 'flags', JSON.stringify(agg.flags), 'fouls', agg.fouls, 'wakare', agg.wakare, 'guards', agg.guards);
  console.log('   blocks', agg.blocks, 'perfect', agg.perfect, 'kaeshi', agg.kaeshi, 'kaeshi points', agg.kaeshiPts);
  console.log('   scored vs', JSON.stringify(agg.keys));
  for (const w in agg.why) console.log('   why', w, JSON.stringify(agg.why[w]));
}
`);

// ── 온라인 시험 도구 (online·relay) — 칸마다 상태 지문(되감으면 덮어씀)과 확정된 키를 적어 두고, 시합이 끝나면
//    그 키로 처음부터 짐작 없이 다시 계산한 것과 칸마다 같은지 봄. 지문은 시합에서 닿는 객체 전부(설정 표는 이름으로)
if (mode === 'online' || mode === 'relay') vm.runInThisContext(`
  const NET_TABLES = { CONFIG, CALLS, SIDE, TARGETS, ATTACKS, TSUKI, KOTEMEN, KAESHI, OPENNESS, TARGET_AT, STANCES, STANCE_ATTACKS,
    COLORS, LOOKS, BASE_POSE, STAND, SONKYO, POSES, GUARD_POSE, NITO_HAND, NITO_EXTRA, MOTIONS };
  let FIXED_NAME = null;
  function fixedName(o) {
    if (!FIXED_NAME) {
      FIXED_NAME = new Map();
      const q = Object.keys(NET_TABLES).map((k) => [NET_TABLES[k], k]);
      while (q.length) {
        const [o2, path] = q.shift();
        if (!o2 || (typeof o2 !== 'object' && typeof o2 !== 'function') || FIXED_NAME.has(o2)) continue;
        FIXED_NAME.set(o2, path);
        for (const k of Object.keys(o2).sort()) q.push([o2[k], path + '.' + k]);
      }
    }
    return FIXED_NAME.get(o) || '?';
  }
  // 보기만 하는 무작위 값은 뺌 — 먹물 방울(개수·움직임 모두 Math.random), 화면 흔들림. 칼자국은 모양(seed)만 빼고 견줌
  const PRINT_SKIP = { inks: 1, sx: 1, sy: 1 };
  // 두 기기를 견줄 때만 빼는 값 — 기기마다 원래 다름: 내 선수 표시(isPlayer·player), 나에게만 띄우는 알림(denied·texts)
  const PRINT_LOCAL = { isPlayer: 1, player: 1, denied: 1, texts: 1 };
  function netPrintStr(ls, shared) {
    const fixed = netFixed(), ids = new Map(), out = [], slash = new Set(ls.m.slashes);
    const go = (v) => {
      const t = typeof v;
      if (v === null || t === 'undefined') { out.push(String(v)); return; }
      if (t === 'number' || t === 'boolean') { out.push(String(v)); return; }
      if (t === 'string') { out.push(JSON.stringify(v)); return; }
      if (t !== 'object' && t !== 'function') { out.push('?' + t); return; }
      if (fixed.has(v)) { out.push('#' + fixedName(v)); return; }
      if (ids.has(v)) { out.push('@' + ids.get(v)); return; }
      ids.set(v, ids.size);
      if (Array.isArray(v)) { out.push('['); for (const x of v) go(x); out.push(']'); return; }
      if (v instanceof Map) { out.push('M['); for (const [k, x] of v) { go(k); go(x); } out.push(']'); return; }
      if (v instanceof Set) { out.push('S['); for (const x of v) go(x); out.push(']'); return; }
      out.push((t === 'function' ? 'fn' : (v.constructor && v.constructor.name) || '') + '{');
      for (const k of Object.keys(v).sort()) { if (PRINT_SKIP[k] || (shared && PRINT_LOCAL[k]) || (k === 'seed' && slash.has(v))) continue; out.push(k + ':'); go(v[k]); }
      out.push('}');
    };
    go([ls.m, ls.latch, ls.latchPhase, ls.doneAt]);
    return out.join(' ');
  }
  function netPrint(ls, shared) {
    const s = netPrintStr(ls, shared);
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15; }
    return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
  }
  function netOpts(side, sl, sr, seed, onEnd) {
    return { net: true, rng: netRng(seed), label: '시험', onEnd,
      left: { name: 'A', color: 'white', isPlayer: side === 'L', look: LOOKS.player, aff: 'a', stance: sl },
      right: { name: 'B', color: 'blue', isPlayer: side === 'R', look: LOOKS.options[1], aff: 'b', stance: sr } };
  }
  /* c.ls에 기록을 붙임 — c.trace(칸 → 지문), c.keys(L·R 칸 → 확정된 키) */
  function netTrack(c) {
    const ls = c.ls, step0 = ls.step.bind(ls), commit0 = ls.commit.bind(ls), recv0 = ls.receive.bind(ls);
    c.trace = new Map();
    c.keys = { L: new Map(ls.inp.L), R: new Map(ls.inp.R) };
    ls.step = (F) => { step0(F); c.trace.set(F + 1, netPrint(ls)); };
    ls.commit = () => { commit0(); const F = ls.nextLocal - 1; c.keys[ls.side].set(F, ls.inp[ls.side].get(F)); };
    ls.receive = (msg) => {
      recv0(msg);
      if (msg && msg.t === 'in' && msg.g === ls.g && Array.isArray(msg.b)) {
        for (let i = 0; i < msg.b.length; i++) { const F = msg.f - msg.b.length + 1 + i; if (ls.inp[ls.other].has(F) && !c.keys[ls.other].has(F)) c.keys[ls.other].set(F, ls.inp[ls.other].get(F)); }
      }
    };
  }
  /* 확정된 키로 처음부터 짐작 없이 다시 계산해 c.trace와 칸마다 견줌 — 처음 다른 칸(없으면 -1).
   *  두 기기를 견줄 지문(기기마다 원래 다른 값은 뺌)도 칸마다 c.shared에 남김 — 이 계산이 c.trace와 같으니 실제 기기의 칸마다 상태와 같음 */
  function netReplay(c, D, sl, sr, seed) {
    const m = new Match(netOpts(c.side, sl, sr, seed, () => {}));
    const ls = new Lockstep({ match: m, side: c.side, delay: D, g: 1, send() {} });
    const end = c.ls.doneAt;
    c.shared = new Map();
    if (end < 0) return { diff: 0, why: '안 끝남' };
    for (let F = 0; F <= end; F++) {
      for (const sd of ['L', 'R']) { if (!c.keys[sd].has(F)) return { diff: F, why: sd + ' 키 없음' }; ls.inp[sd].set(F, c.keys[sd].get(F)); }
      ls.step(F);
      ls.snaps.clear(); ls.sounds.clear(); ls.used.clear();
      if (netPrint(ls) !== c.trace.get(F + 1)) return { diff: F + 1, why: '상태 다름' };
      c.shared.set(F + 1, netPrint(ls, true));
    }
    if (ls.doneAt !== end) return { diff: end, why: '끝난 칸 다름 ' + ls.doneAt + '/' + end };
    return { diff: -1 };
  }
  /* 두 기기가 확정한 키가 같은지 (끝난 칸까지) */
  function netSameKeys(A, B) {
    const end = Math.min(A.ls.doneAt, B.ls.doneAt);
    for (let F = 0; F <= end; F++) for (const sd of ['L', 'R']) if (A.keys[sd].get(F) !== B.keys[sd].get(F)) return F;
    return -1;
  }
  /* 두 기기의 확정된 상태가 칸마다 같은지 (netReplay 뒤에, 끝난 칸까지) — 처음 다른 칸(없으면 -1).
   *  60칸마다 보내는 해시는 상태 일부만 보니, 한쪽 기기에서만 달라지는 계산을 여기서 칸마다 통째로 견줌 */
  function netSameState(A, B) {
    if (!A.shared || !B.shared) return 0;
    const end = Math.min(A.ls.doneAt, B.ls.doneAt) + 1;
    for (let F = 1; F <= end; F++) if (A.shared.get(F) === undefined || A.shared.get(F) !== B.shared.get(F)) return F;
    return -1;
  }
  const NET_FIXED_PRINT0 = JSON.stringify(NET_TABLES, (k, v) => (typeof v === 'function' ? 'fn' : v));
  function netTablesSame() { return JSON.stringify(NET_TABLES, (k, v) => (typeof v === 'function' ? 'fn' : v)) === NET_FIXED_PRINT0; }
`);

if (mode === 'matches') {
  // 회전마다 NPC 실력 (ROUND_SKILL) — 32강부터 결승까지
  vm.runInThisContext(`ROUND_SKILL.forEach((s) => report(s, pick(Object.keys(AI_STYLES)), ${N}, 2))`);
  vm.runInThisContext(`report(3, '받아치기', ${N}, 3)`);
} else if (mode === 'guard') {
  // 플레이어 입력을 대본으로: idle = 가만히, wall = 칼이 닿을 거리에서 Space만 누름, counter = 막은 뒤 0.2초 뒤 머리,
  // blockdo = 막은 뒤 0.2초 뒤 허리(막고 받아허리), kaeshi = Space를 누르고 있다가 상대가 칼을 들고 0.15초 뒤 허리(받아허리),
  // timed = 상대가 칼을 들고 0.1초 뒤에야 Space(튕겨내기 노림), 막으면 0.2초 뒤 머리
  vm.runInThisContext(`
    function guardRun(script, level, style, n) {
      let nw = 0, tsum = 0; const pts = {}, st = { blocks: 0, perfect: 0, pp: 0 };
      for (let i = 0; i < n; i++) {
        let ended = null;
        const m = new Match({ round: level, auto: false,
          left: { name: 'P', color: 'white', isPlayer: true, look: LOOKS.player },
          right: { name: 'N', color: 'blue', isPlayer: false, look: LOOKS.options[0], level, style },
          onEnd: (r) => { ended = r; } });
        let punishAt = -1, t = 0, lastK = 0, guardUntil = 0;
        Input.player = () => {
          const p = m.left, o = m.right, inp = emptyInput();
          const d = (o.x - p.x) * p.facing;
          const oa = o.attack;
          if (script === 'timed') { if (oa && !oa.resolved && oa.t >= 0.1) guardUntil = t + 0.5; inp.guard = t < guardUntil; }
          else if (script !== 'idle') inp.guard = d < 3.3;
          if (script !== 'idle') { if (d < 2.2) { if (p.facing > 0) inp.left = true; else inp.right = true; } }
          if (Math.abs(o.z - p.z) > 0.15) { if (o.z > p.z) inp.down = true; else inp.up = true; }
          if ((script === 'counter' || script === 'timed') && punishAt > 0 && t >= punishAt) { punishAt = -1; guardUntil = 0; inp.men = true; inp.guard = false; }
          if (script === 'blockdo' && punishAt > 0 && t >= punishAt) { punishAt = -1; inp.do = true; }
          if (script === 'kaeshi' && oa && !oa.resolved && oa.type !== 'do' && oa.t >= 0.15 && oa.id !== lastK) { lastK = oa.id; inp.do = true; }
          return inp;
        };
        const orig = m.onImpact.bind(m);
        m.onImpact = (att, def) => {
          orig(att, def);
          const J = m.lastJudge;
          if (att === m.right && J.flags >= 2) pts[J.type + (J.kaeshi ? '(받아)' : '') + '/' + J.key] = (pts[J.type + (J.kaeshi ? '(받아)' : '') + '/' + J.key] || 0) + 1;
          if (att === m.left && J.flags >= 2) { st.pp++; st.ptype = st.ptype || {}; const k = J.type + (J.kaeshi ? '(받아)' : ''); st.ptype[k] = (st.ptype[k] || 0) + 1; }
          if (J.blocked && def === m.left) { st.blocks++; if (J.perfect) st.perfect++; punishAt = t + 0.2; }
        };
        while (!ended && t < 1200) { m.update(1 / 60); t += 1 / 60; }
        if (ended && !ended.playerWon) nw++;
        tsum += t;
      }
      console.log(script.padEnd(8), 'NPC lv' + level + ' ' + style + ': NPC wins ' + nw + '/' + n + ', avg match ' + (tsum / n).toFixed(0) + 's, player points ' + st.pp +
        ', blocks ' + st.blocks + ' (perfect ' + st.perfect + ')');
      console.log('         NPC scored with', JSON.stringify(pts), ' player scored with', JSON.stringify(st.ptype || {}));
    }
  `);
  for (const script of ['idle', 'wall', 'counter', 'blockdo', 'kaeshi', 'timed'])
    for (const lv of [0, 3]) vm.runInThisContext(`guardRun('${script}', ${lv}, '머리', ${N})`);
} else if (mode === 'stances') {
  // 같은 실력(lv2)·같은 특기(머리)의 NPC끼리 자세만 바꿔서 — 왼쪽(P)이 이긴 수
  for (const [a, b] of [['chudan', 'chudan'], ['jodan', 'chudan'], ['chudan', 'jodan'], ['nito', 'chudan'], ['chudan', 'nito'], ['jodan', 'nito']])
    vm.runInThisContext(`report(2, '머리', ${N}, 2, '${a}', '${b}')`);
} else if (mode === 'skills') {
  // 찌름(중단만 — 게이지가 차야 함)·손목머리를 NPC가 얼마나 쓰고 맞히는지
  vm.runInThisContext(`
    function skills(lv, a, b, n) {
      const st = { tsuki: 0, tsukiPts: 0, km: 0, kmPts: 0, kmFooled: 0, full: 0, pts: {}, wins: [0, 0], draws: 0 };
      for (let i = 0; i < n; i++) {
        let ended = null;
        const m = new Match({ round: 0, auto: true,
          left: { name: 'A', color: 'white', isPlayer: true, level: lv, style: pick(Object.keys(AI_STYLES)), stance: a },
          right: { name: 'B', color: 'blue', isPlayer: false, level: lv, style: pick(Object.keys(AI_STYLES)), stance: b },
          onEnd: (r) => { ended = r; } });
        const orig = m.onImpact.bind(m);
        m.onImpact = (att, def) => {
          const T = att.attack.type === 'tsuki', K = !!att.attack.kotemen;
          orig(att, def);
          const J = m.lastJudge;
          if (T) { st.tsuki++; if (J.flags >= 2) st.tsukiPts++; }
          if (K) { st.km++; if (J.fooled) st.kmFooled++; if (J.flags >= 2) st.kmPts++; }
          if (J.flags >= 2) st.pts[J.type] = (st.pts[J.type] || 0) + 1;
        };
        const full = new Set();
        for (let t = 0; !ended && t < 1200; t += 1 / 60) {
          m.update(1 / 60);
          for (const f of m.fighters) { if (f.tsukiReady && !full.has(f)) { full.add(f); st.full++; } else if (!f.tsukiReady) full.delete(f); }
        }
        if (ended) { if (ended.winner === m.left) st.wins[0]++; else if (ended.winner === m.right) st.wins[1]++; else st.draws++; }
      }
      console.log('lv' + lv + ' ' + STANCES[a].name + ' 대 ' + STANCES[b].name + ': 이김 ' + st.wins.join('/') + ' · 게이지 가득 ' + st.full + '번 · 찌름 ' + st.tsuki + '(득점 ' + st.tsukiPts + ') · 손목머리 ' + st.km + '(속음 ' + st.kmFooled + ', 득점 ' + st.kmPts + ') · 득점 부위 ' + JSON.stringify(st.pts));
    }
  `);
  for (const lv of [0.5, 2, 3]) for (const [a, b] of [['chudan', 'chudan'], ['chudan', 'jodan'], ['chudan', 'nito']]) vm.runInThisContext(`skills(${lv}, '${a}', '${b}', ${N})`);
} else if (mode === 'activity') {
  // 단체전 NPC끼리 시합(3분, 비김 있음) — 신중(calmAI, 실제 동료 시합)과 보통을 나란히
  vm.runInThisContext(`
    function activity(r, n, calm) {
      const st = { atk: 0, fight: 0, gaps: [], quiet: 0, draws: 0, pts: 0, hits: 0, blocked: 0, valid: 0, team: [], daihyo: 0 };
      const lv = () => clamp(TEAM_ROUND_SKILL[r] + pick(POS_LV) + rand(-0.15, 0.15), 0, 3);
      const stance = () => { const x = Math.random(); return x < STANCE_ODDS.chudan ? 'chudan' : x < STANCE_ODDS.chudan + STANCE_ODDS.jodan ? 'jodan' : 'nito'; };
      for (let i = 0; i < n; i++) {
        let ended = null;
        const m = new Match({ round: r, draw: true, time: TEAM_MATCH_TIME,
          left: { name: 'A', color: 'white', isPlayer: false, level: lv(), style: pick(Object.keys(AI_STYLES)), stance: stance() },
          right: { name: 'B', color: 'blue', isPlayer: false, level: lv(), style: pick(Object.keys(AI_STYLES)), stance: stance() },
          onEnd: (res) => { ended = res; } });
        if (calm) for (const ai of m.ai.values()) calmAI(ai);
        const orig = m.onImpact.bind(m);
        m.onImpact = (att, def) => { orig(att, def); const J = m.lastJudge; st.hits++; if (J.blocked) st.blocked++; if (J.flags >= 2) st.valid++; };
        const last = new Map();
        let gap = 0, gapMax = 0, prev = m.clock;
        const close = () => { if (gap > gapMax) gapMax = gap; if (gap >= 10) st.quiet += gap; gap = 0; };
        for (let t = 0; !ended && t < 900; t += 1 / 60) {
          m.update(1 / 60);
          if (m.clock < prev) { st.fight += 1 / 60; gap += 1 / 60; }
          prev = m.clock;
          for (const f of m.fighters) {
            const a = f.attack;
            if (a && last.get(f) !== a.id) { last.set(f, a.id); if (!a.chain) { st.atk++; close(); } }
          }
        }
        close();
        st.gaps.push(gapMax);
        if (ended && !ended.winner) st.draws++;
        st.pts += m.left.points.length + m.right.points.length;
        st.team.push({ w: ended && ended.winner ? (ended.winner === m.left ? 0 : 1) : -1, p: [m.left.points.length, m.right.points.length] });
        if (st.team.length === 3) {   // 세 시합을 한 단체전으로 — 이긴 수, 판 수가 같으면 대표전
          const w = [0, 0], p = [0, 0];
          for (const b of st.team) { if (b.w >= 0) w[b.w]++; p[0] += b.p[0]; p[1] += b.p[1]; }
          if (w[0] === w[1] && p[0] === p[1]) st.daihyo++;
          st.team.length = 0;
        }
      }
      st.gaps.sort((a, b) => a - b);
      console.log(TEAM_ROUND_NAMES[r] + (calm ? ' 신중' : ' 보통') + ': 1분에 ' + (st.atk / (st.fight / 60)).toFixed(1) + '번 침 · 안 치고 겨누기만 한 가장 긴 시간 가운데값 ' + st.gaps[st.gaps.length >> 1].toFixed(0) + '초(가장 김 ' + st.gaps[st.gaps.length - 1].toFixed(0) + '초) · 10초 넘게 조용한 시간 ' + (100 * st.quiet / Math.max(1, st.fight)).toFixed(0) + '% · 비김 ' + st.draws + '/' + n + ' · 한 시합 ' + (st.pts / n).toFixed(1) + '판 · 겨룬 시간 ' + (st.fight / n).toFixed(0) + '초 · 맞은 칼 가운데 막힘 ' + (100 * st.blocked / Math.max(1, st.hits)).toFixed(0) + '%·한 판 ' + (100 * st.valid / Math.max(1, st.hits)).toFixed(0) + '% · 대표전 ' + st.daihyo + '/' + Math.floor(n / 3));
    }
  `);
  const rounds = vm.runInThisContext('TEAM_ROUND_SKILL.length');
  for (let r = 0; r < rounds; r++) for (const calm of [true, false]) vm.runInThisContext(`activity(${r}, ${N}, ${calm})`);
} else if (mode === 'online') {
  // 온라인 맞춰 가기 — 두 기기(시합 둘)를 늦고 흔들리는 가짜 연결로 잇고, 간단한 봇이 각자 키를 누름.
  // B 기기는 Math.random과 정확하지 않은 Math 함수(sin·log2 …)를 일부러 끝자리만 틀리게 해서
  // 시합 계산이 그런 데 기대지 않는지 봄. 되감은 상태가 진짜 키로 다시 계산한 것과 칸마다 같아야 하고,
  // 두 기기의 확정된 상태도 칸마다 통째로 같아야 함 (기기마다 원래 다른 화면용 값만 빼고)
  const lat = parseFloat(process.argv[4] || '4'), jit = parseFloat(process.argv[5] || '3');
  vm.runInThisContext(`
    const N = ${N}, lat = ${lat}, jit = ${jit};
    const T = seeded(77);
    // DetMath가 원래 함수와 얼마나 가까운지
    const err = {};
    for (let i = 0; i < 20000; i++) {
      const x = (T() - 0.5) * 20, y = (T() - 0.5) * 20, p = T() * 3, u = T() * 2 - 1;
      const cases = { sin: [x], cos: [x], tan: [x * 0.07], atan: [x], atan2: [y, x], asin: [u], acos: [u], exp: [x], log: [p * 50], pow: [p, x * 0.5], hypot: [x, y] };
      for (const k in cases) {
        const a = DetMath[k](...cases[k]), b = Math[k](...cases[k]);
        const e = Math.abs(a - b) / Math.max(1e-300, Math.abs(b), 1e-3);
        err[k] = Math.max(err[k] || 0, e);
      }
    }
    console.log('DetMath 최대 오차', Object.entries(err).map(([k, v]) => k + ' ' + v.toExponential(1)).join(' · '));

    const NATIVE = {};
    for (const k of Object.getOwnPropertyNames(Math)) if (typeof Math[k] === 'function') NATIVE[k] = Math[k];
    const EXACT = ['sqrt', 'floor', 'ceil', 'round', 'abs', 'min', 'max', 'sign', 'trunc', 'fround', 'imul', 'clz32'];
    const otherRand = seeded(999);
    function skew() {
      for (const k in NATIVE) {
        if (EXACT.includes(k)) continue;
        if (k === 'random') { Math.random = otherRand; continue; }
        const f = NATIVE[k];
        Math[k] = function () { return f.apply(Math, arguments) * (1 + 3e-16); };
      }
    }
    function unskew() { for (const k in NATIVE) Math[k] = NATIVE[k]; }

    function bot(me, opp, st) {
      const inp = emptyInput();
      st.t -= 1 / 60;
      if (st.t <= 0) {
        const r = T();
        st.plan = r < 0.45 ? 'press' : r < 0.6 ? 'back' : r < 0.75 ? 'guard' : r < 0.85 ? 'side' : 'wait';
        st.t = 0.2 + T() * 0.9;
      }
      const dir = opp.x > me.x ? 1 : -1, d = Math.abs(opp.x - me.x);
      if (st.plan === 'press') { if (d > 1.6) inp[dir > 0 ? 'right' : 'left'] = true; }
      else if (st.plan === 'back') inp[dir > 0 ? 'left' : 'right'] = true;
      else if (st.plan === 'guard') inp.guard = true;
      else if (st.plan === 'side') inp[T() < 0.5 ? 'up' : 'down'] = true;
      if (d < 3.2 && T() < 0.06) {
        const r = T();
        if (r < 0.3) inp.men = true; else if (r < 0.5) inp.kote = true; else if (r < 0.7) inp.do = true; else if (r < 0.8) inp.tsuki = true;
        else { inp.kote = true; st.km = 5; }
      }
      if (st.km > 0 && --st.km === 0) inp.men = true;
      return inp;
    }

    let wire, lastAt;
    function client(k, side, D, sl, sr, seed) {
      const c = { side, result: null, final: null, stalls: 0, ticks: 0, bot: { t: 0, plan: 'wait', km: 0 }, skipAt: 0.5 + T() * 6, quitAt: -1, quitSent: false };
      c.match = new Match(netOpts(side, sl, sr, seed, (r) => { c.result = r; }));
      c.me = side === 'L' ? c.match.left : c.match.right;
      c.ls = new Lockstep({ match: c.match, side, delay: D, g: 1, send: (m) => {
        const at = Math.max(lastAt[side], now + lat + jit * T());
        lastAt[side] = at;
        wire[side].push({ at, m });
      } });
      netTrack(c);
      return c;
    }

    let now = 0;
    function run(k, broken) {
      const stances = Object.keys(STANCES), sl = stances[k % 3], sr = stances[Math.floor(k / 3) % 3];
      const D = netDelay(2 * (lat + jit) * (1000 / 60));   // 게임과 같은 식 (느린 편 왕복 시간으로) — 보통 2칸
      wire = { L: [], R: [] };
      lastAt = { L: 0, R: 0 };
      now = 0;
      const A = client(k, 'L', D, sl, sr, 1000 + k), B = client(k, 'R', D, sl, sr, 1000 + k);   // 어긋남 시험도 씨앗은 같게 — 키 한 칸만 다르게
      if (k % 5 === 4) B.quitAt = 20 + T() * 60;
      let hiccup = 0, injected = false, corrupt = 0;
      A.ls.lag = B.ls.lag = Math.round(lat + jit / 2);
      while ((!A.final || !B.final) && now < 60 * 60 * 15 && A.ls.desync < 0 && B.ls.desync < 0) {
        now++;
        for (const [from, to] of [['L', B], ['R', A]]) {
          const q = wire[from];
          while (q.length && q[0].at <= now) {
            let msg = q.shift().m;
            // 어긋남 알아채기 시험 — B만 A의 키를 30칸 동안 다르게 받은 것처럼 (뒤로·막기를 뒤집음 — 한 칸만 바꾸면 그 순간 키를 안 받는 동작 중일 수 있음)
            if (broken && corrupt < 30 && to === B && msg.t === 'in' && B.match.phase === 'fight' && B.match.gtime > 2) {
              msg = Object.assign({}, msg, { b: msg.b.map((x) => x ^ 1 ^ 256) });
              if (!injected) injected = msg.f - msg.b.length + 1;
              corrupt += msg.b.length;
            }
            to.ls.receive(msg);
          }
        }
        for (const c of [A, B]) {
          if (c.final) continue;
          if (c === B && now < lat) continue;
          if (c === B && hiccup > 0) { hiccup--; continue; }
          if (c === B && T() < 0.002) hiccup = 10 + Math.floor(T() * 50);
          const m = c.match, opp = m.other(c.me);
          let bits = m.phase === 'fight' ? packInput(bot(c.me, opp, c.bot)) : 0;
          const t = c.ls.frame / 60;
          if ((m.phase === 'intro' || m.phase === 'end') && t > c.skipAt && T() < 0.05) bits |= NET_SKIP;
          if (c.quitAt > 0 && t > c.quitAt && !c.quitSent) { bits |= NET_QUIT; c.quitSent = true; }
          if (c === B) skew();
          c.ls.sample(bits);
          const stepped = c.ls.tick();
          if (c === B) unskew();
          if (!c.match.done) { c.ticks++; if (!stepped) c.stalls++; }
          if (c.ls.final) c.final = c.result;
        }
      }
      // 되감은 뒤의 상태가 진짜 키로 처음부터 다시 계산한 것과 칸마다 같은지 (어긋남 시험은 키가 다르니 빼고)
      const rA = broken ? { diff: -1 } : netReplay(A, D, sl, sr, 1000 + k), rB = broken ? { diff: -1 } : netReplay(B, D, sl, sr, 1000 + k);
      const keyDiff = broken ? -1 : netSameKeys(A, B);
      const stDiff = broken || rA.diff >= 0 || rB.diff >= 0 || keyDiff >= 0 ? -1 : netSameState(A, B);
      const same = rA.diff < 0 && rB.diff < 0 && keyDiff < 0 && stDiff < 0 && A.final && B.final && A.ls.doneAt === B.ls.doneAt
        && A.final.leftPoints.join() === B.final.leftPoints.join() && A.final.rightPoints.join() === B.final.rightPoints.join()
        && A.final.forfeited === B.final.forfeited && A.final.playerWon !== B.final.playerWon;
      const diff = rA.diff >= 0 ? 'A ' + rA.diff + '칸 ' + rA.why : rB.diff >= 0 ? 'B ' + rB.diff + '칸 ' + rB.why : keyDiff >= 0 ? '키 ' + keyDiff + '칸' : stDiff >= 0 ? '두 기기 상태 ' + stDiff + '칸' : -1;
      return { A, B, D, diff, same, frames: A.ls.doneAt + 1, injected };
    }

    let ok = 0, frames = 0, stallA = 0, stallB = 0, ticksA = 0, ticksB = 0, ff = 0, pts = {}, enc = 0, wins = { L: 0, R: 0 }, waits = 0, rests = 0, Ds = {};
    let rolls = 0, rolled = 0, deepest = 0, last = null;
    const bad = [];
    for (let k = 0; k < N; k++) {
      const r = run(k, false);
      last = r;
      if (r.same && r.A.ls.desync < 0 && r.B.ls.desync < 0) ok++; else bad.push(k + ':' + r.diff + (r.A.ls.desync >= 0 ? ' 해시어긋남@' + r.A.ls.desync : ''));
      frames += r.frames; stallA += r.A.stalls; stallB += r.B.stalls; ticksA += r.A.ticks; ticksB += r.B.ticks;
      waits += r.A.ls.waits + r.B.ls.waits; rests += r.A.ls.rests + r.B.ls.rests; Ds[r.D] = (Ds[r.D] || 0) + 1;
      rolls += r.A.ls.rolls + r.B.ls.rolls; rolled += r.A.ls.rolled + r.B.ls.rolled; deepest = Math.max(deepest, r.A.ls.deepest, r.B.ls.deepest);
      if (r.A.final) {
        if (r.A.final.forfeited) ff++;
        if (r.A.final.encho) enc++;
        wins[r.A.final.playerWon ? 'L' : 'R']++;
        for (const p of r.A.final.leftPoints.concat(r.A.final.rightPoints)) pts[p] = (pts[p] || 0) + 1;
      }
    }
    console.log('시합', N, '· 두 기기 결과·칸마다 상태 같음 + 되감은 상태가 진짜 키로 다시 계산한 것과 칸마다 같음', ok + '/' + N, bad.length ? '어긋남 ' + bad.join(', ') : '');
    console.log('평균 시합 길이', (frames / N / 60).toFixed(1) + '초', '· 멈춘 칸 A', (100 * stallA / ticksA).toFixed(1) + '%', 'B', (100 * stallB / ticksB).toFixed(1) + '%',
      '(상대 키 기다림', waits, '· 맞추려 쉼', rests + ')', '· 지연', lat, '칸 + 흔들림 0~' + jit, '칸 · D', JSON.stringify(Ds));
    console.log('되감기', rolls, '번 · 다시 계산한 칸', rolled, '(시합 칸의', (100 * rolled / Math.max(1, 2 * frames)).toFixed(0) + '%) · 가장 깊이', deepest, '칸 · 설정 표 그대로', netTablesSame() ? '좋음' : '바뀜!');
    console.log('승 L', wins.L, 'R', wins.R, '· 기권', ff, '· 연장', enc, '· 득점', JSON.stringify(pts));
    const br = run(1, true);
    console.log('B만 키를 30칸 다르게 받게 — 어긋남을 알아채는지:', br.A.ls.desync >= 0 || br.B.ls.desync >= 0 ? '알아챔 (' + Math.max(br.A.ls.desync, br.B.ls.desync) + '칸 해시)' : '못 알아챔', '· 바꾼 칸', br.injected);
    const caught = br.A.ls.desync >= 0 || br.B.ls.desync >= 0;
    // 이상한 키 묶음(빈 묶음·9칸 넘음·엉뚱한 칸 번호·숫자 아닌 칸)은 받은 칸(속도 조절)을 앞당기지도, 표에 넣지도 않음
    const odd = client(0, 'L', 3, 'chudan', 'chudan', 7).ls, before = odd.lastRemote, size0 = odd.inp.R.size;
    for (const msg of [{ b: [] }, { b: new Array(9).fill(0) }, { f: 1e9 }, { f: -500 }, { f: '40' }, { f: 2.5 },
      { b: [1, { toString: 1, valueOf: 1 }] }, { b: [1, 'x'] }, { b: [4096] }, { b: [-1] }, { b: [1.5] }])
      odd.receive(Object.assign({ t: 'in', g: 1, f: 40, b: [0] }, msg));
    const oddOk = odd.lastRemote === before && odd.inp.R.size === size0;
    odd.receive({ t: 'in', g: 1, f: 4, b: [1, 2] });                     // 바른 묶음은 그대로 받음
    const goodOk = odd.lastRemote === 4 && odd.inp.R.get(3) === 1 && odd.inp.R.get(4) === 2;
    console.log('이상한 키 묶음 거르기:', oddOk && goodOk ? '좋음' : '실패 (' + JSON.stringify({ lastRemote: odd.lastRemote, size: odd.inp.R.size, goodOk }) + ')');
    // 같은 칸을 여러 번 되감아도 이미 낸 소리를 또 내지 않는지 — 칸 10의 소리가 처음 계산에서 나고,
    // 첫 되감기에서 사라졌다가(상대가 막기를 누르고 있었다고 짐작), 다음 되감기에서 다시 생기는 경우. 소리는 한 번만 나야 함
    const snd = (() => {
      const G = 1 << NET_KEYS.indexOf('guard');
      const fake = { done: false, phase: 'fight', t: 0, left: {}, right: {}, fighters: [], rng: netRng(1), clock: 0, gtime: 0, hitstop: 0,
        update() { if (this.t === 10 && !this.right.netIn.guard) Sound.fx.swing(); this.t++; }, netForfeit() {} };
      const ls = new Lockstep({ match: fake, side: 'L', delay: 2, g: 1, send() {} });
      const H = netSndHooks(), real = H.off.fx.swing;
      let plays = 0;
      H.off.fx.swing = () => { plays++; };
      try {
        const run = (to) => { for (let i = 0; i < 300 && ls.frame < to; i++) { ls.sample(0); ls.tick(); } };
        run(13);                                                   // 짐작(막기 안 함)으로 칸 12까지 — 칸 10에서 소리
        const first = plays;
        ls.receive({ t: 'in', g: 1, f: 6, b: [0, 0, 0, G, G] });  // 칸 2~6, 5·6칸은 막기 → 되감고 칸 10도 막기로 짐작 — 소리 없음
        run(ls.frame + 1);
        ls.receive({ t: 'in', g: 1, f: 10, b: [0, 0, 0, 0] });    // 칸 7~10은 막기 안 함 → 다시 되감아 칸 10에서 소리가 또 생김
        run(ls.frame + 1);
        return { ok: first === 1 && plays === 1 && ls.rolls === 2, first, plays, rolls: ls.rolls };
      } finally { H.off.fx.swing = real; }
    })();
    console.log('같은 칸을 두 번 되감아도 소리는 한 번:', snd.ok ? '좋음' : '실패 (' + JSON.stringify(snd) + ')');
    // 해시가 어긋난 시합은 끝나고 키가 다 왔어도 결과로 치지 않음 (승패 화면·기록으로 안 넘어감)
    const finOk = (() => { const ls = last.A.ls, was = ls.final, d0 = ls.desync; ls.desync = Math.max(0, ls.doneAt); const now = ls.final; ls.desync = d0; return was && !now; })();
    console.log('해시가 어긋난 시합은 결과로 안 침:', finOk ? '좋음' : '실패');
    // 짐작으로 끝난 시합에 마지막 상대 키가 짐작대로 와서(되감기 없음) 확정되면, 시합 화면은 tick을 거치지 않고 결과로 넘어감
    //  — 그 전에 확정된 칸(60칸)의 해시를 보내고, 받아 둔 상대 해시와 견줘야 함. 같으면 기록, 다르면 기록하지 않음
    const endHash = (theirsOf, when = 'before') => {
      const fake = { done: false, phase: 'fight', t: 0, left: {}, right: {}, fighters: [], rng: netRng(3), clock: 0, gtime: 0, hitstop: 0,
        update() { this.t++; if (this.t >= 62) this.done = true; }, netForfeit() {} };
      const sent = [];
      const ls = new Lockstep({ match: fake, side: 'L', delay: 2, g: 1, send(m) { sent.push(m); } });
      const feed = (to) => {   // 상대 키(늘 0 — 짐작과 같음)를 칸 to까지
        while (ls.lastRemote < to) { const f = Math.min(to, ls.lastRemote + 8); ls.receive({ t: 'in', g: 1, f, b: new Array(f - ls.lastRemote).fill(0), a: 36 }); }
      };
      for (let i = 0; i < 400 && !fake.done; i++) { ls.sample(0); ls.tick(); feed(ls.frame - 8); }   // 상대 키는 늘 8칸쯤 늦게
      const pre = ls.tent.has(60) && !ls.final && !sent.some((m) => m.t === 'h' && m.f === 60);
      const h60 = ls.tent.get(60);
      if (when === 'before') ls.receive({ t: 'h', g: 1, f: 60, h: theirsOf(h60) });
      feed(ls.doneAt);                                                 // 끝난 칸까지 키가 옴 — 짐작과 같아 되감지 않음
      const ready = ls.final && ls.rollTo < 0;
      const sc = Object.create(OnlineMatchScene), realAdd = NetRecord.add, realGo = Game.go, log = [];
      Object.assign(sc, { t: 0, ls, hashWait: 0, result: { playerWon: true, leftPoints: [], rightPoints: [] } });
      NetRecord.add = () => { log.push('기록:' + sent.filter((m) => m.t === 'h' && m.f === 60).length); };
      Game.go = () => { log.push('결과'); };
      let waited = '';
      try {
        sc.update(CONFIG.STEP);
        if (when === 'after') {                                         // 상대 해시가 키보다 늦게 옴 — 오기 전에는 결과로 안 넘어감
          waited = log.join(',');
          sc.update(CONFIG.STEP);
          ls.receive({ t: 'h', g: 1, f: 60, h: theirsOf(h60) });
          sc.update(CONFIG.STEP);
        } else if (when === 'never') {                                  // 끝내 안 옴 — 2초 기다린 뒤 그대로 결과로
          for (let i = 0; i < 6 && !log.length; i++) { waited += log.length; sc.update(0.5); }
        }
      } finally { NetRecord.add = realAdd; Game.go = realGo; }
      return { pre, ready, log: log.join(','), desync: ls.desync, waited };
    };
    const eqH = endHash((h) => h), neH = endHash((h) => (h ^ 1) >>> 0);
    const laH = endHash((h) => h, 'after'), lnH = endHash((h) => (h ^ 1) >>> 0, 'after'), nvH = endHash((h) => h, 'never');
    const endOk = eqH.pre && eqH.ready && eqH.log === '기록:1,결과' && eqH.desync < 0 && neH.pre && neH.ready && neH.log === '' && neH.desync === 60
      && laH.ready && laH.waited === '' && laH.log === '기록:1,결과' && laH.desync < 0
      && lnH.ready && lnH.waited === '' && lnH.log === '' && lnH.desync === 60
      && nvH.ready && nvH.waited === '0000' && nvH.log === '기록:1,결과';
    console.log('짐작대로 끝난 시합도 끝 칸 해시를 보내고 견줌 (상대 해시가 먼저·나중·안 옴):', endOk ? '좋음' : '실패 (' + JSON.stringify({ eqH, neH, laH, lnH, nvH }) + ')');
    const tablesOk = netTablesSame();
    if (ok !== N || !caught || !oddOk || !goodOk || !tablesOk || !snd.ok || !finOk || !endOk) { console.log('실패 — ' + (ok !== N ? '두 기기가 어긋난 시합이 있음' : !caught ? '어긋남을 못 알아챔' : !tablesOk ? '시합 중에 설정 표가 바뀜' : !snd.ok ? '되감을 때 소리가 또 남' : !finOk ? '어긋난 시합을 결과로 침' : !endOk ? '끝 칸 해시를 보내지 않고 결과로 넘어감' : '이상한 키 묶음을 걸러 내지 못함')); process.exitCode = 1; }
  `);
} else if (mode === 'relay') {
  // 중계 서버를 거친 온라인 — 내 컴퓨터 중계(tools/relay-dev.js)를 띄우고, 게임의 RelayLink 두 개를 진짜 WebSocket으로 이어 시합 N번.
  // 시합마다 한 번씩 연결을 갑자기 끊거나(인터넷이 끊긴 것처럼) 서버 답을 멈춰(끊김 알림 없이 연결이 죽은 것처럼) 다시 붙게 하고,
  // 그래도 두 기기가 칸마다 같은지 봄. 없는 방·찬 방·이미 쓰는 코드·방장 자리 비움(기다렸다 이어짐)·나감 알림도 확인
  const http = require('http');
  const server = http.createServer((q, s) => { if (!(global.__relay && global.__relay.handle(q, s))) { s.writeHead(404); s.end(); } });
  require('./relay-dev').attachRelay(server, { rateMax: 1e9 }).then((relay) => {
    global.__relay = relay;
    server.listen(0, '127.0.0.1', () => {
      global.__port = server.address().port;
      vm.runInThisContext(`(async () => {
        const N = ${N};
        location.hostname = 'localhost'; location.host = '127.0.0.1:' + __port; location.protocol = 'http:';
        const T = seeded(55), fails = [];
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (f, ms, what) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('시간 넘김 — ' + what); await sleep(5); } };
        const expectFail = async (p, type, what) => {
          try { const l = await p; l.close(); fails.push(what + ': 막혀야 하는데 이어짐'); }
          catch (e) { if (!e || e.type !== type) fails.push(what + ': ' + JSON.stringify(e) + ' (기대 ' + type + ')'); }
        };
        const slot = (code, role) => { const r = __relay.rooms.get(code); return r && r.slots[role]; };

        // 1) 방 규칙
        await expectFail(RelayLink.join('CCCC'), 'peer-unavailable', '없는 방');
        let hostSide = null, guestLink = null, waited = false, waitAway = null, hostHidden = true;
        const hostLink = await RelayLink.host('WAVE', { onJoin: (l) => { hostSide = l; } });
        hostLink.hb = function () { if (this.connected) { this.hbAt = Date.now(); this.raw({ $: 'hb', v: hostHidden ? 0 : 1 }); } };
        hostLink.hb();                       // 방장이 친구에게 코드를 보내러 다른 앱으로 간 것처럼
        await sleep(100);
        RelayLink.join('WAVE', { onWait: (a) => { waited = true; waitAway = a; } }).then((l) => { guestLink = l; }, (e) => fails.push('기다리던 참가자 실패 ' + JSON.stringify(e)));
        await until(() => waited, 3000, '방장 자리 비움 알림');
        if (waitAway !== true) fails.push('방장이 자리를 비운 wait의 away: ' + waitAway + ' (기대 true)');
        await sleep(400);
        if (guestLink || hostSide) fails.push('방장이 자리를 비웠는데 이어짐');
        hostHidden = false;
        hostLink.hb();
        await until(() => guestLink && hostSide, 3000, '방장이 돌아온 뒤 이어짐');
        await expectFail(RelayLink.join('WAVE'), 'full', '찬 방');
        await expectFail(RelayLink.host('WAVE'), 'unavailable-id', '이미 쓰는 코드');
        let told = false;
        guestLink.onClose = () => { told = true; };
        hostLink.close();
        await until(() => told, 3000, '방장이 나간 것을 참가자가 앎');
        // 방장이 자리를 비운 방 — 아래 시험들이 같이 씀 (hb를 바꿔 방장이 화면을 내렸다 올린 것처럼)
        async function awayRoom(code) {
          const r = { back: false, joined: null };
          r.host = await RelayLink.host(code, { onJoin: (l) => { r.joined = l; } });
          r.host.hb = function () { if (this.connected) { this.hbAt = Date.now(); this.raw({ $: 'hb', v: r.back ? 1 : 0 }); } };
          r.host.hb();
          await sleep(50);
          r.comeBack = () => { r.back = true; r.host.hb(); };
          return r;
        }
        function joinTry(code) {
          const t = { waited: false, link: null, err: null };
          const p = RelayLink.join(code, { onWait: () => { t.waited = true; } });
          t.raw = p.link;
          p.then((l) => { t.link = l; }, (e) => { t.err = e; });
          return t;
        }
        // 이어지기 전에 창이 꺼진 참가자 자리는 새 참가자에게 넘어가고, 옛 참가자가 다시 붙으려 해도 새 자리를 지우지 않음
        {
          const R = await awayRoom('HALT');
          const g1 = joinTry('HALT');
          await until(() => g1.waited, 3000, '첫 참가자 기다림');
          slot('HALT', 'guest').ws.kill();                 // 첫 참가자 창이 꺼짐 (0.4초 뒤 저절로 다시 붙으려 함)
          await sleep(100);
          const g2 = joinTry('HALT');
          await until(() => g2.waited, 3000, '새 참가자가 자리를 받음');
          slot('HALT', 'guest').ws.kill();                 // 새 참가자도 잠깐 끊김 — 옛 참가자가 먼저 다시 붙으려 함
          await until(() => g1.err && slot('HALT', 'guest') && slot('HALT', 'guest').present, 3000, '옛 참가자 거절·새 참가자 다시 붙음');
          if (g1.err.type !== 'full') fails.push('옛 참가자 다시 붙기: ' + JSON.stringify(g1.err) + ' (기대 full)');
          if (slot('HALT', 'guest').token !== g2.raw.token) fails.push('새 참가자 자리가 지워짐');
          R.comeBack();
          await until(() => g2.link && R.joined, 3000, '새 참가자와 이어짐');
          g2.link.close(); R.host.close();
        }
        // 방장을 기다리던 참가자가 화면만 내린 채(메신저에 잠깐 감, 연결은 살아 응답함) 있으면 같은 코드로 온 다른 사람에게 자리를 넘기지 않음
        {
          const R = await awayRoom('KEEP');
          let hidden = false;
          const g1 = joinTry('KEEP');
          const raw0 = g1.raw.raw.bind(g1.raw);
          g1.raw.raw = (x) => raw0(x && x.$ === 'hb' ? Object.assign({}, x, { v: hidden ? 0 : 1 }) : x);
          await until(() => g1.waited, 3000, '첫 참가자 기다림');
          hidden = true;
          g1.raw.hb();
          await until(() => slot('KEEP', 'guest') && !slot('KEEP', 'guest').visible, 3000, '첫 참가자 화면 내림');
          const g2 = joinTry('KEEP');
          await until(() => g2.err || g2.waited, 3000, '두 번째 사람 응답');
          if (!g2.err || g2.err.type !== 'full') fails.push('화면만 내린 참가자 자리를 넘김 ' + JSON.stringify(g2.err) + (g2.waited ? ' (두 번째 사람이 자리를 받음)' : ''));
          hidden = false;
          g1.raw.hb();
          R.comeBack();
          await until(() => g1.link && R.joined, 3000, '화면 내렸던 참가자와 이어짐');
          g1.link.close(); R.host.close();
          if (g2.link) g2.link.close(); else if (g2.raw) g2.raw.close();
        }
        // 자리를 넘겨준 옛 참가자가 같은 표로 '새로 들어오기'(첫 인사를 못 받아 다시 시도하는 것과 같음)를 해도, 잠깐 끊긴 새 참가자 자리를 못 지움
        {
          const rawJoin = (token, resume) => {
            const c = { msgs: [], closed: false };
            c.ws = new WebSocket('ws://127.0.0.1:' + __port + '/room/LEAK?role=guest&token=' + token + '&v=1&resume=' + resume + '&r=0&h=0');
            c.ws.onmessage = (e) => { try { c.msgs.push(JSON.parse(e.data).$); } catch (er) { /* */ } };
            c.ws.onclose = () => { c.closed = true; };
            return c;
          };
          const R = await awayRoom('LEAK');
          const g1 = rawJoin('leakguestone1', 0);
          await until(() => g1.msgs.includes('wait'), 3000, '옛 참가자 기다림');
          g1.ws.close();
          await until(() => slot('LEAK', 'guest') && !slot('LEAK', 'guest').present, 3000, '옛 참가자 자리 비움');
          const g2 = rawJoin('leakguesttwo2', 0);
          await until(() => g2.msgs.includes('wait'), 3000, '새 참가자가 자리를 받음');
          g2.ws.close();                                     // 새 참가자가 잠깐 끊긴 사이에
          await until(() => slot('LEAK', 'guest') && !slot('LEAK', 'guest').present, 3000, '새 참가자 잠깐 끊김');
          const g1b = rawJoin('leakguestone1', 0);           // 옛 참가자가 같은 표로 다시 들어오려 함
          await until(() => g1b.msgs.length || g1b.closed, 3000, '옛 참가자 다시 들어오기 답');
          if (g1b.msgs[0] !== 'full') fails.push('자리를 넘겨준 옛 참가자가 다시 들어옴: ' + g1b.msgs[0]);
          if (!slot('LEAK', 'guest') || slot('LEAK', 'guest').token !== 'leakguesttwo2') fails.push('옛 참가자가 새 참가자 자리를 지움');
          const g2b = rawJoin('leakguesttwo2', 1);           // 새 참가자는 제자리로 다시 이어짐
          await until(() => g2b.msgs.length || g2b.closed, 3000, '새 참가자 다시 잇기 답');
          if (g2b.msgs[0] !== 'hi') fails.push('새 참가자가 제자리로 다시 잇지 못함: ' + g2b.msgs[0]);
          g2b.ws.close();
          R.host.close();
        }
        // 방장을 기다리다 끊긴 참가자가 다시 붙기 전에 취소해도(그사이 방장은 돌아옴), 나감 알림 연결이 방을 열지 않고 참가자 자리만 비움 — 방장은 계속 기다림
        {
          const R = await awayRoom('CALM');
          const g = joinTry('CALM');
          await until(() => g.waited, 3000, '취소 시험 기다림');
          slot('CALM', 'guest').ws.kill();                   // 참가자 인터넷이 끊김
          await until(() => !g.raw.connected, 3000, '취소 시험 끊김');
          clearTimeout(g.raw.reT);                           // 아직 인터넷이 안 돌아옴 (저절로 다시 붙지 않게)
          R.comeBack();                                      // 그사이 방장이 돌아옴
          await until(() => slot('CALM', 'host').present, 3000, '방장 돌아옴');
          g.raw.close();                                     // 참가자가 다시 붙기 전에 취소
          await until(() => !slot('CALM', 'guest'), 4000, '취소한 참가자 자리 비움');
          await sleep(200);
          if (R.joined) fails.push('입장 취소 알림 연결이 방을 엶');
          if (!slot('CALM', 'host')) fails.push('입장 취소로 방이 닫힘');
          const g2 = joinTry('CALM');                        // 방장은 다음 친구와 이어짐
          await until(() => g2.link || g2.err, 3000, '취소 뒤 다음 참가자');
          if (!g2.link || !R.joined) fails.push('취소 뒤 다음 참가자와 이어지지 못함 ' + JSON.stringify(g2.err));
          if (g2.link) g2.link.close();
          R.host.close();
        }
        // 같은 상황인데 참가자 연결이 '조용히' 죽어 서버는 아직 참가자가 있다고 볼 때 — 나가려고 붙은 연결의 hi와 leave 사이에 방장이 돌아와도 방이 열리지 않음
        {
          const R = await awayRoom('MEEK');
          const g = joinTry('MEEK');
          await until(() => g.waited, 3000, '조용히 끊긴 취소 시험 기다림');
          const room = __relay.rooms.get('MEEK');
          slot('MEEK', 'guest').ws.freeze();                 // 참가자 연결이 조용히 죽음 — 서버는 아직 참가자가 있다고 봄
          const conn0 = room.connect;
          room.connect = function (ws, p) {                  // 나가려고 붙은 연결(bye=1)의 hi 바로 뒤에 방장이 돌아오는 것처럼
            conn0.call(this, ws, p);
            if (p.bye === '1') { R.back = true; this.slots.host.visible = true; this.setPresent('host', true); }
          };
          g.raw.close();                                     // 참가자가 취소 (나감 답이 없어 1.5초 뒤 다시 붙어 알림)
          await until(() => !slot('MEEK', 'guest'), 6000, '조용히 끊긴 채 취소한 참가자 자리 비움');
          room.connect = conn0;
          await sleep(200);
          if (R.joined) fails.push('조용히 끊긴 채 취소 — 방이 열림');
          if (!slot('MEEK', 'host')) fails.push('조용히 끊긴 채 취소 — 방이 닫힘');
          R.host.close();
        }
        // 기다리다 취소한 참가자의 자리는 바로 비워져, 다른 사람이 들어올 수 있음
        {
          const R = await awayRoom('FLAT');
          const g1 = joinTry('FLAT');
          await until(() => g1.waited, 3000, '취소 전 기다림');
          g1.raw.close();                                    // Net.reset이 기다리던 연결을 닫음
          await until(() => !slot('FLAT', 'guest'), 3000, '취소한 참가자 자리 비움');
          const g2 = joinTry('FLAT');
          await until(() => g2.waited || g2.err, 3000, '다음 참가자');
          if (g2.err) fails.push('취소 뒤 다음 참가자: ' + JSON.stringify(g2.err));
          R.comeBack();
          await until(() => g2.link || g2.err, 3000, '다음 참가자와 이어짐');
          if (g2.link) g2.link.close();
          R.host.close();
        }
        // 이어졌다는 알림(open)을 받기 전에 연결이 조용히 죽어도, 다시 붙으면(hi에 opened) 입장이 끝남
        {
          const R = await awayRoom('TEAM');
          const g = joinTry('TEAM');
          await until(() => g.waited, 3000, '알림 시험 기다림');
          slot('TEAM', 'guest').ws.freeze();                 // 참가자 쪽으로 가는 것이 모두 사라짐
          R.comeBack();                                      // 이때 서버가 open을 보내지만 참가자는 못 받음
          await until(() => R.joined, 3000, '방장 쪽 이어짐');
          await until(() => g.link || g.err, 15000, '참가자가 다시 붙어 이어짐');
          if (!g.link) fails.push('open을 놓친 참가자가 이어지지 못함 ' + JSON.stringify(g.err));
          else g.link.close();
          R.host.close();
        }
        // 화면을 내린 채 처음 붙은 방장도 자리를 바로 잃지 않음 (자리를 만든 때부터 셈)
        {
          document.hidden = true;
          let gone = null;
          const h = await RelayLink.host('HUNT', { onError: (e) => { gone = e; } });
          await sleep(2600);                                 // 서버 정리(2초마다)를 한 번 넘김
          if (gone || !slot('HUNT', 'host')) fails.push('화면을 내린 채 연 방이 바로 닫힘 ' + JSON.stringify(gone));
          document.hidden = false;
          h.close();
        }
        // 서버가 자리를 만든 뒤 첫 인사(hi)를 받기 전에 끊겨도, 같은 표로 다시 붙어 그 자리로 이어짐
        {
          let joined = null, g = null, gerr = null;
          const h = await RelayLink.host('MELT', { onJoin: (l) => { joined = l; } });
          __relay.muteNext = { code: 'MELT', role: 'guest' };
          RelayLink.join('MELT').then((l) => { g = l; }, (e) => { gerr = e; });
          await until(() => g || gerr, 8000, '인사 전에 끊긴 참가자');
          if (!g) fails.push('서버 인사 전에 끊긴 참가자가 같은 자리로 다시 붙지 못함 ' + JSON.stringify(gerr));
          if (!joined) fails.push('인사 전에 끊긴 시험 — 방장 쪽 이어짐 알림 없음');
          if (g) g.close();
          h.close();
        }
        // 내 연결이 끊긴 사이 상대가 돌아오면(back을 놓침), 다시 붙을 때 hi로 상대 상태를 바로잡음
        {
          let hl = null, back = false;
          const h = await RelayLink.host('PACK', { onJoin: (l) => { hl = l; } });
          const g = await RelayLink.join('PACK');
          await until(() => hl, 3000, '되돌아옴 시험 이어짐');
          h.hb = function () { if (this.connected) { this.hbAt = Date.now(); this.raw({ $: 'hb', v: back ? 1 : 0 }); } };
          h.hb();                                            // 방장이 다른 앱으로
          await until(() => g.peerAway, 3000, '참가자가 방장 자리 비움을 앎');
          slot('PACK', 'guest').ws.kill();                   // 참가자 연결이 끊긴 사이에
          back = true;
          h.hb();                                            // 방장이 돌아옴 — 이 back 알림은 참가자에게 못 감
          await until(() => g.connected && !g.peerAway, 5000, '다시 붙은 참가자가 방장이 돌아온 것을 앎');
          await sleep(100);
          slot('PACK', 'guest').ws.kill();                   // 반대로 — 끊긴 사이 방장이 다시 다른 앱으로 (away를 놓침)
          await until(() => !g.connected, 3000, '참가자가 끊김을 앎');
          back = false;
          h.hb();
          await until(() => g.connected, 5000, '참가자가 다시 붙음');
          if (!g.peerAway) fails.push('끊긴 사이 상대가 자리를 비운 것을 다시 붙은 뒤에도 모름');
          g.close();
          h.close();
        }
        // 다시 잇는 중에 나가도 상대가 바로 앎 — 잠깐 다시 붙어 나감 인사(bye)와 나감을 알림
        {
          let hl = null, bye = false, hostClosed = false;
          const h = await RelayLink.host('FARE', { onJoin: (l) => { hl = l; } });
          const g = await RelayLink.join('FARE');
          await until(() => hl, 3000, '나감 시험 이어짐');
          hl.onMessage = (m) => { if (m && m.t === 'bye') bye = true; };
          hl.onClose = () => { hostClosed = true; };
          slot('FARE', 'guest').ws.kill();                   // 참가자 인터넷이 끊김
          await until(() => !g.connected, 3000, '나감 시험 끊김');
          g.send({ t: 'bye' });                              // Net.leave와 같음 — 이때는 보관함에만 들어감
          g.close();
          await until(() => bye && hostClosed, 4000, '다시 잇는 중에 나간 것을 상대가 앎');
          if (slot('FARE', 'host') || slot('FARE', 'guest')) fails.push('다시 잇는 중에 나간 방이 남음');
          h.close();
        }
        // 응답이 끊긴(조용히 죽은) 소켓으로 나가도 — 마지막 답이 막 왔더라도 — 나감 답(left)이 없으면 잠깐 다시 붙어 한 번 더 알림 — 상대가 바로 앎
        {
          let hl = null, bye = false, hostClosed = false;
          const h = await RelayLink.host('MUTE', { onJoin: (l) => { hl = l; } });
          const g = await RelayLink.join('MUTE');
          await until(() => hl, 3000, '죽은 소켓 시험 이어짐');
          hl.onMessage = (m) => { if (m && m.t === 'bye') bye = true; };
          hl.onClose = () => { hostClosed = true; };
          await until(() => Date.now() - g.rxAt < 300, 3000, '방금 서버 답을 받음');
          slot('MUTE', 'guest').ws.freeze();                 // 서버가 참가자 소켓을 못 듣고 못 보냄 — 참가자 쪽에서는 아직 열려 있고 마지막 답도 방금 옴
          if (!g.connected || !g.ws || g.ws.readyState !== 1) fails.push('죽은 소켓 시험 — 나가기 전에 이미 끊김');
          g.send({ t: 'bye' });
          g.close();
          await until(() => bye && hostClosed, 5000, '죽은 소켓으로 나간 것을 상대가 앎');
          h.close();
        }
        // 서버가 자리를 준(hi) 참가자는 입장 제한 시간에 걸려 끊기지 않음 — wait를 놓쳐도 방장이 돌아오면 이어짐
        {
          const R = await awayRoom('JUMP');
          let got = null, err = null;
          const p = RelayLink.join('JUMP', { timeout: 1200 });
          const L = p.link, frame0 = L.frame.bind(L);
          L.frame = (t) => { if (t.includes('"$":"wait"')) return; frame0(t); };   // wait를 놓친 것처럼
          p.then((l) => { got = l; }, (e) => { err = e; });
          await sleep(1800);                                 // 입장 제한 시간(시험용 1.2초)을 넘김
          if (err) fails.push('자리를 받은 참가자가 입장 제한 시간에 끊김 ' + JSON.stringify(err));
          R.comeBack();
          await until(() => got || err, 3000, '자리를 받은 참가자가 방장이 돌아온 뒤 이어짐');
          if (!got) fails.push('자리를 받은 참가자가 이어지지 못함 ' + JSON.stringify(err));
          else got.close();
          R.host.close();
        }
        // 내 기기→서버 쪽만 끊겨도(상대 메시지는 계속 옴) 서버가 내 hb에 답하지 않으면 죽은 연결로 보고 다시 붙음
        {
          let hl = null;
          const h = await RelayLink.host('DEAF', { onJoin: (l) => { hl = l; } });
          const g = await RelayLink.join('DEAF');
          await until(() => hl, 3000, '한쪽 끊김 시험 이어짐');
          g.onMessage = () => {};
          const pinger = setInterval(() => hl.send({ t: 'ping' }), 300);   // 상대는 계속 보냄
          const before = slot('DEAF', 'guest').ws;
          before.deaf();                                     // 서버가 참가자 쪽 것만 못 들음
          await until(() => slot('DEAF', 'guest') && slot('DEAF', 'guest').ws && slot('DEAF', 'guest').ws !== before && g.connected, 9000, '한쪽만 끊긴 참가자가 다시 붙음');
          clearInterval(pinger);
          g.close(); h.close();
        }
        // 참가자가 화면을 내린 채 들어오면(방장은 자리에 있음) wait에 '방장이 자리를 비움 아님'이 실려 옴 — 참가자가 돌아오면 바로 이어짐
        {
          let hl = null, waitAway = null, got = null, back = false;
          const h = await RelayLink.host('PEEK', { onJoin: (l) => { hl = l; } });
          const url0 = RelayLink.prototype.url;
          RelayLink.prototype.url = function (resume) { return url0.call(this, resume).replace(/&h=0$/, '&h=1'); };   // 화면을 내린 채 붙음
          const p = RelayLink.join('PEEK', { onWait: (a) => { waitAway = a; } });
          RelayLink.prototype.url = url0;
          const raw0 = p.link.raw.bind(p.link);
          p.link.raw = (x) => raw0(x && x.$ === 'hb' ? Object.assign({}, x, { v: back ? 1 : 0 }) : x);   // 돌아오기 전까지 hb도 '화면 내림'
          p.then((l) => { got = l; }, (e) => fails.push('화면 내린 참가자 실패 ' + JSON.stringify(e)));
          await until(() => waitAway !== null, 3000, '화면 내린 참가자 기다림');
          if (waitAway !== false) fails.push('화면 내린 참가자 wait의 away: ' + waitAway + ' (기대 false — 방장은 자리에 있음)');
          await sleep(300);
          if (hl || got) fails.push('화면을 내린 참가자와 이어짐');
          back = true;
          p.link.hb();
          await until(() => got && hl, 3000, '화면 내렸던 참가자가 돌아온 뒤 이어짐');
          got.close(); h.close();
        }
        // 나가는 순간 온 상대 메시지 안에 "$":"left"가 들어 있어도 서버의 나감 답으로 착각하지 않음 — 서버가 나감을 못 들었으면 다시 붙어 알림
        {
          let hl = null, hostClosed = false;
          const h = await RelayLink.host('TRAP', { onJoin: (l) => { hl = l; } });
          const g = await RelayLink.join('TRAP');
          await until(() => hl, 3000, '나감 답 착각 시험 이어짐');
          g.onMessage = () => {};
          hl.onClose = () => { hostClosed = true; };
          slot('TRAP', 'guest').ws.deaf();                   // 서버가 참가자 쪽 것(나감 포함)을 못 들음 — 상대 메시지는 계속 옴
          g.close();
          hl.send({ t: 'x', $: 'left' });                    // 그 순간 상대가 보낸 메시지 안에 "$":"left"
          await until(() => hostClosed, 5000, '나감 답을 착각하지 않고 다시 붙어 나감을 알림');
          h.close();
        }
        // 이상한 받음 번호(숫자로 못 바꾸는 값)를 보내도 서버가 멈추지 않고 방은 그대로
        {
          let hl = null, got = null;
          const h = await RelayLink.host('NUKE', { onJoin: (l) => { hl = l; } });
          const g = await RelayLink.join('NUKE');
          await until(() => hl, 3000, '이상한 번호 시험 이어짐');
          hl.onMessage = (m) => { got = m; };
          g.raw({ $: 'a', r: { toString: 1, valueOf: 1 } });
          g.raw({ $: 'a', r: 1e300 });
          g.send({ t: 'after' });
          await until(() => got, 3000, '이상한 번호 뒤에도 전달');
          if (!got || got.t !== 'after') fails.push('이상한 받음 번호 뒤 전달 안 됨');
          g.close(); h.close();
        }
        // 시험용 주소는 머리글 없이는 거절, 다른 사이트(Origin)에서 온 중계 연결도 거절
        {
          const base = 'http://127.0.0.1:' + __port + '/__relay/state?room=NUKE';
          const a = await fetch(base), b = await fetch(base, { headers: { 'x-relay-test': '1' } });
          if (a.status !== 403 || b.status !== 200) fails.push('시험용 주소 머리글 검사 ' + a.status + '/' + b.status);
          const tryOrigin = (origin) => new Promise((res) => {
            let r = 'none';
            const w = new WebSocket('ws://127.0.0.1:' + __port + '/room/EVAL?role=host&token=originorigin1&v=1&resume=0&r=0&h=0', { headers: { origin } });
            w.onmessage = () => { r = 'hi'; try { w.close(); } catch (e) { /* */ } };
            w.onerror = () => { if (r === 'none') r = 'refused'; };
            w.onclose = () => res(r);
            setTimeout(() => { try { w.close(); } catch (e) { /* */ } res(r); }, 2000);
          });
          const good = await tryOrigin('http://localhost:5317');
          await sleep(50);
          const evil = await tryOrigin('https://evil.example');
          if (good !== 'hi') fails.push('이 컴퓨터 페이지의 중계 연결: ' + good);
          if (evil !== 'refused') fails.push('다른 사이트 중계 연결: ' + evil);
        }
        console.log('방 규칙', fails.length ? '실패 ' + fails.join(' / ') : '좋음 (없는 방·방장 자리 비움 뒤 이어짐·찬 방·같은 코드·나감 알림·꺼진 참가자 자리 넘김·옛 참가자가 새 자리 못 지움·기다리다 취소·open 놓친 뒤 다시 붙어 이어짐·화면 내린 채 연 방·첫 인사 전 끊김·놓친 back·away·이상한 받음 번호·시험 주소 머리글·다른 사이트 연결 거절·넘겨준 자리 되찾기 막음·다시 잇는 중 나감 알림·죽은 소켓으로 나감·자리 받은 참가자 제한 시간·끊긴 채 입장 취소·조용히 끊긴 채 취소·한쪽만 끊김·화면 내린 채 들어온 참가자·나감 답 착각 안 함·화면만 내린 참가자 자리 지킴)');

        // 2) 시합 — 중간에 연결 문제를 일으킴
        function bot(me, opp, st) {
          const inp = emptyInput();
          st.t -= 1 / 60;
          if (st.t <= 0) { const r = T(); st.plan = r < 0.45 ? 'press' : r < 0.6 ? 'back' : r < 0.75 ? 'guard' : r < 0.85 ? 'side' : 'wait'; st.t = 0.2 + T() * 0.9; }
          const dir = opp.x > me.x ? 1 : -1, d = Math.abs(opp.x - me.x);
          if (st.plan === 'press') { if (d > 1.6) inp[dir > 0 ? 'right' : 'left'] = true; }
          else if (st.plan === 'back') inp[dir > 0 ? 'left' : 'right'] = true;
          else if (st.plan === 'guard') inp.guard = true;
          else if (st.plan === 'side') inp[T() < 0.5 ? 'up' : 'down'] = true;
          if (d < 3.2 && T() < 0.06) { const r = T(); if (r < 0.35) inp.men = true; else if (r < 0.6) inp.kote = true; else if (r < 0.85) inp.do = true; else inp.tsuki = true; }
          return inp;
        }
        function rclient(link, side, D, sl, sr, seed) {
          const c = { side, link, result: null, final: null, stalls: 0, bot: { t: 0, plan: 'wait' }, skipAt: 0.5 + T() * 4 };
          c.match = new Match(netOpts(side, sl, sr, seed, (r) => { c.result = r; }));
          c.me = side === 'L' ? c.match.left : c.match.right;
          c.ls = new Lockstep({ match: c.match, side, delay: D, g: 1, send: (m) => link.send(m) });
          c.ls.lag = 1;
          netTrack(c);
          link.onMessage = (m) => { if (m && (m.t === 'in' || m.t === 'h') && m.g === 1) c.ls.receive(m); };
          return c;
        }
        const troubles = ['kill', 'freeze', 'killHost'];
        let ok = 0, frames = 0, msgs = 0, resumed = 0, rolls = 0, deepest = 0;
        const bad = [];
        for (let k = 0; k < N; k++) {
          const code = ROOM_CHARS[k % 25] + ROOM_CHARS[(k * 7 + 3) % 25] + ROOM_CHARS[(k * 11 + 5) % 25] + 'Q';
          const st = { L: [], R: [] };
          let hl = null;
          await RelayLink.host(code, { onJoin: (l) => { hl = l; }, onStatus: (s) => st.L.push(s) });
          const gl = await RelayLink.join(code, { onStatus: (s) => st.R.push(s) });
          await until(() => hl, 3000, '시합 ' + k + ' 이어짐');
          const stances = Object.keys(STANCES), sl = stances[k % 3], sr = stances[Math.floor(k / 3) % 3];
          const D = 2 + (k % 3), trouble = troubles[k % 3];
          const A = rclient(hl, 'L', D, sl, sr, 3000 + k), B = rclient(gl, 'R', D, sl, sr, 3000 + k);
          const sent0 = hl.seq + gl.seq;
          let done = false, it = 0;
          const t0 = Date.now();
          while ((!A.final || !B.final) && A.ls.desync < 0 && B.ls.desync < 0 && Date.now() - t0 < 120000) {
            let moved = false;
            for (const c of [A, B]) {
              if (c.final) continue;
              const m = c.match, opp = m.other(c.me);
              let bits = m.phase === 'fight' ? packInput(bot(c.me, opp, c.bot)) : 0;
              if ((m.phase === 'intro' || m.phase === 'end') && c.ls.frame / 60 > c.skipAt && T() < 0.05) bits |= NET_SKIP;
              c.ls.sample(bits);
              if (c.ls.tick()) moved = true; else c.stalls++;
              if (c.ls.final) c.final = c.result;
            }
            if (!done && A.match.phase === 'fight' && A.match.gtime > 1 + (k % 4) * 0.7) {   // 첫 겨루기 몇 초 안에 — 일찍 끝나는 시합도 있어서
              done = true;
              const s = slot(code, trouble === 'killHost' ? 'host' : 'guest');
              if (trouble === 'freeze') s.ws.freeze(); else s.ws.kill();
            }
            if (!moved || ++it % 8 === 0) await new Promise((r) => setImmediate(r));
          }
          const rA = A.final ? netReplay(A, D, sl, sr, 3000 + k) : { diff: -1 }, rB = B.final ? netReplay(B, D, sl, sr, 3000 + k) : { diff: -1 };
          const keyDiff = A.final && B.final ? netSameKeys(A, B) : -1;
          const stDiff = A.final && B.final && rA.diff < 0 && rB.diff < 0 && keyDiff < 0 ? netSameState(A, B) : -1;
          const diff = rA.diff >= 0 ? 'A ' + rA.diff + '칸 ' + rA.why : rB.diff >= 0 ? 'B ' + rB.diff + '칸 ' + rB.why : keyDiff >= 0 ? '키 ' + keyDiff + '칸' : stDiff >= 0 ? '두 기기 상태 ' + stDiff + '칸' : '';
          const re = st.L.concat(st.R).filter((s) => s === 'reconnecting').length;
          const same = !diff && A.final && B.final && A.ls.doneAt === B.ls.doneAt && A.final.leftPoints.join() === B.final.leftPoints.join()
            && A.final.rightPoints.join() === B.final.rightPoints.join() && A.final.playerWon !== B.final.playerWon;
          if (same && done && re > 0) ok++;
          else bad.push(k + '(' + trouble + '): ' + (!A.final || !B.final ? '안 끝남' : diff ? diff + '에서 어긋남' : !done ? '문제를 못 일으킴' : re === 0 ? '다시 붙지 않음' : '결과 다름') + (A.ls.desync >= 0 || B.ls.desync >= 0 ? ' 해시 어긋남' : ''));
          frames += A.ls.doneAt + 1; msgs += hl.seq + gl.seq - sent0; resumed += re; rolls += A.ls.rolls + B.ls.rolls; deepest = Math.max(deepest, A.ls.deepest, B.ls.deepest);
          hl.close(); gl.close();
          await sleep(30);
        }
        console.log('시합', N, '· 연결 문제(갑자기 끊김·답 멈춤·방장 끊김) 뒤에도 두 기기가 칸마다 같음 + 칸마다 진짜 키로 다시 계산한 것과 같음', ok + '/' + N, bad.length ? '— ' + bad.join(', ') : '');
        console.log('다시 붙은 횟수', resumed, '· 시합 1초에 보낸 메시지(두 사람 합)', (msgs / (frames / 60)).toFixed(1), '· 평균 시합 길이', (frames / N / 60).toFixed(1) + '초', '· 되감기', rolls, '번 (가장 깊이', deepest + '칸)');
        return fails.length === 0 && ok === N;
      })()`).then((good) => {
        if (!good) { console.log('실패'); process.exitCode = 1; }
      }, (e) => { console.log('실패 —', e && (e.message || (e.constructor && e.constructor.name) + ' ' + JSON.stringify(e))); process.exitCode = 1; }).finally(() => { relay.close(); server.close(); setTimeout(() => process.exit(), 50); });
    });
  });
} else if (mode === 'league') {
  require('./league-test')().then((good) => { if (!good) process.exitCode = 1; }, (e) => { console.log('실패 —', e); process.exitCode = 1; })
    .finally(() => setTimeout(() => process.exit(), 50));
} else if (mode === 'flow' || mode === 'teamflow') {
  // 전체 화면 흐름을 자동으로 — 개인전: 종목 → 준비 → 대진표 → 소개 → 시합 → 결과 … / 단체전: 대진표 → 팀 표 → 정렬·파이팅 → 시합들 → 정렬 → 결과 …
  vm.runInThisContext(`
    Game.go(ModeScene);
    const names = { ModeScene, TitleScene, BracketScene, VersusScene, MatchScene, ResultScene, TeamBoardScene, LineupScene, TeamBoutScene, TeamResultScene, AwardScene, PhotoScene };
    const seen = {}; let last = null, champs = 0, reached = [];
    for (let i = 0; i < 60 * 60 * ${N}; i++) {
      Game.update(1 / 60); Input.endStep();
      if (i % 15 === 0) Game.draw(fakeCtx);
      const name = Object.keys(names).find((k) => names[k] === Game.scene) || '?';
      if (name !== last) {
        seen[name] = (seen[name] || 0) + 1;
        if (name === 'ResultScene') reached.push((Game.scene.r.playerWon ? 'W' : 'L') + Game.scene.r.roundPlayed);
        if (name === 'TeamResultScene') reached.push((Game.scene.won ? 'W' : Game.scene.retry ? 'R' : 'L') + Game.scene.rn);   // R: 팀은 졌지만 내가 지지 않아 다시 도전
        if (name === 'AwardScene') champs++;
        last = name;
      }
    }
    console.log('scenes', JSON.stringify(seen));
    console.log('results', reached.join(' '), 'champions', champs, 'best', Game.best, 'teamBest', Game.teamBest);
  `);
}
