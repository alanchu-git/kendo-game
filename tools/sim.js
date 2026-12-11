/*
 * 헤드리스 시험 — 게임 스크립트를 가짜 캔버스와 함께 불러와 브라우저 없이 돌림 (Node.js 필요, 게임 실행에는 필요 없음)
 *   node tools/sim.js matches 8   난이도별 NPC 대 NPC 시합 8번씩: 승률, 시합 시간, 타격 결과 통계
 *   node tools/sim.js flow 10     자동 모드로 개인전 화면 흐름 10분 (종목 → 준비 → 대진표 → 시합 → 결과 → 시상식 …), 오류가 나면 멈춤
 *   node tools/sim.js teamflow 10 자동 모드로 단체전 화면 흐름 10분 (대진표 → 정렬·파이팅 → 선봉·중견·주장전 → 정렬 → 결과 …)
 *   node tools/sim.js skills 8    중단 대 중단·상단·이도류, 실력별로 시합 8번씩: 찌름·손목머리를 얼마나 쓰고 맞히는지
 *   node tools/sim.js guard 6     플레이어가 가만히 / Space로 막기만 / 막고 받아치기 / 막고 받아허리 / 받아허리 할 때 NPC가 어떻게 뚫는지
 *   node tools/sim.js stances 10  같은 실력 NPC끼리 자세(중단·상단·이도류)만 바꿔 시합 10번씩: 자세 사이 균형
 *   node tools/sim.js online 20 4 3 온라인 맞춰 가기 — 두 기기를 4칸 늦고 3칸 흔들리는 가짜 연결로 이어 20시합: 칸마다 같은지, 기다린 칸, 어긋남 알아채기
 *   node tools/sim.js activity 30 단체전 NPC끼리 시합(3분) 회전마다 30번씩: 1분에 몇 번 치는지, 안 치고 겨누기만 한 가장 긴 시간, 비김, 대표전(세 시합씩 묶어)
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
const mode = process.argv[2] || 'matches';
const N = parseInt(process.argv[3] || '12', 10);

global.window = global;
global.location = { search: mode === 'flow' ? '?auto=1&mode=solo' : mode === 'teamflow' ? '?auto=1&mode=team' : '' };
const mem = {};
global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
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

const files = ['config', 'util', 'input', 'touch', 'audio', 'camera', 'stage', 'fighter', 'fighter-draw', 'referee', 'ai', 'match', 'tournament', 'screens', 'team', 'ceremony', 'manual', 'online'];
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
  // 시합 계산이 그런 데 기대지 않는지 봄. 칸마다 두 기기의 상태 해시가 같아야 함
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
      const c = { side, result: null, hashes: [], stalls: 0, ticks: 0, bot: { t: 0, plan: 'wait', km: 0 }, skipAt: 0.5 + T() * 6, quitAt: -1, quitSent: false };
      c.match = new Match({
        net: true, rng: netRng(seed), label: '시험',
        left: { name: 'A', color: 'white', isPlayer: side === 'L', look: LOOKS.player, aff: 'a', stance: sl },
        right: { name: 'B', color: 'blue', isPlayer: side === 'R', look: LOOKS.options[1], aff: 'b', stance: sr },
        onEnd: (r) => { c.result = r; },
      });
      c.me = side === 'L' ? c.match.left : c.match.right;
      c.ls = new Lockstep({ match: c.match, side, delay: D, g: 1, send: (m) => {
        const at = Math.max(lastAt[side], now + lat + jit * T());
        lastAt[side] = at;
        wire[side].push({ at, m });
      } });
      return c;
    }

    let now = 0;
    function run(k, broken) {
      const stances = Object.keys(STANCES), sl = stances[k % 3], sr = stances[Math.floor(k / 3) % 3];
      const D = clamp(Math.ceil(lat + jit / 2) + 2, 3, 12);   // 실제처럼 — 한쪽 가는 시간(칸) + 2
      wire = { L: [], R: [] };
      lastAt = { L: 0, R: 0 };
      now = 0;
      const A = client(k, 'L', D, sl, sr, 1000 + k), B = client(k, 'R', D, sl, sr, broken ? 5000 + k : 1000 + k);
      if (k % 5 === 4) B.quitAt = 20 + T() * 60;
      let hiccup = 0, injected = false;
      A.ls.lag = B.ls.lag = Math.round(lat + jit / 2);
      while ((!A.result || !B.result) && now < 60 * 60 * 15 && A.ls.desync < 0 && B.ls.desync < 0) {
        now++;
        for (const [from, to] of [['L', B], ['R', A]]) {
          const q = wire[from];
          while (q.length && q[0].at <= now) to.ls.receive(q.shift().m);
        }
        // 어긋남 알아채기 시험 — B만 A의 키 한 칸을 다르게 받은 것처럼 (앞으로 + 머리)
        if (broken && !injected && B.match.phase === 'fight' && B.match.gtime > 2 && B.ls.inp.L.has(B.ls.frame)) {
          B.ls.inp.L.set(B.ls.frame, B.ls.inp.L.get(B.ls.frame) | 2 | 32);
          injected = B.ls.frame;
        }
        for (const c of [A, B]) {
          if (c.result) continue;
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
          c.ticks++;
          if (stepped) c.hashes.push(c.ls.hash()); else c.stalls++;
        }
      }
      const n = Math.min(A.hashes.length, B.hashes.length);
      let diff = -1;
      for (let i = 0; i < n; i++) if (A.hashes[i] !== B.hashes[i]) { diff = i; break; }
      const same = diff < 0 && A.result && B.result && A.result.leftPoints.join() === B.result.leftPoints.join()
        && A.result.rightPoints.join() === B.result.rightPoints.join() && A.result.forfeited === B.result.forfeited
        && A.result.playerWon !== B.result.playerWon;
      return { A, B, D, diff, same, frames: A.ls.frame, injected };
    }

    let ok = 0, frames = 0, stallA = 0, stallB = 0, ticksA = 0, ticksB = 0, ff = 0, pts = {}, enc = 0, wins = { L: 0, R: 0 }, waits = 0, rests = 0, Ds = {};
    const bad = [];
    for (let k = 0; k < N; k++) {
      const r = run(k, false);
      if (r.same && r.A.ls.desync < 0 && r.B.ls.desync < 0) ok++; else bad.push(k + ':' + r.diff + (r.A.ls.desync >= 0 ? ' 해시어긋남@' + r.A.ls.desync : ''));
      frames += r.frames; stallA += r.A.stalls; stallB += r.B.stalls; ticksA += r.A.ticks; ticksB += r.B.ticks;
      waits += r.A.ls.waits + r.B.ls.waits; rests += r.A.ls.rests + r.B.ls.rests; Ds[r.D] = (Ds[r.D] || 0) + 1;
      if (r.A.result) {
        if (r.A.result.forfeited) ff++;
        if (r.A.result.encho) enc++;
        wins[r.A.result.playerWon ? 'L' : 'R']++;
        for (const p of r.A.result.leftPoints.concat(r.A.result.rightPoints)) pts[p] = (pts[p] || 0) + 1;
      }
    }
    console.log('시합', N, '· 두 기기 결과·칸마다 해시 같음', ok + '/' + N, bad.length ? '어긋남 ' + bad.join(', ') : '');
    console.log('평균 시합 길이', (frames / N / 60).toFixed(1) + '초', '· 멈춘 칸 A', (100 * stallA / ticksA).toFixed(1) + '%', 'B', (100 * stallB / ticksB).toFixed(1) + '%',
      '(상대 키 기다림', waits, '· 맞추려 쉼', rests + ')', '· 지연', lat, '칸 + 흔들림 0~' + jit, '칸 · D', JSON.stringify(Ds));
    console.log('승 L', wins.L, 'R', wins.R, '· 기권', ff, '· 연장', enc, '· 득점', JSON.stringify(pts));
    const br = run(1, true);
    console.log('B만 키 한 칸을 다르게 받게 — 어긋남을 알아채는지:', br.A.ls.desync >= 0 || br.B.ls.desync >= 0 ? '알아챔 (' + Math.max(br.A.ls.desync, br.B.ls.desync) + '칸 해시)' : '못 알아챔', '· 바꾼 칸', br.injected, '· 상태가 처음 다른 칸', br.diff);
  `);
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
