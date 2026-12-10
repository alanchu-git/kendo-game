/*
 * 헤드리스 시험 — 게임 스크립트를 가짜 캔버스와 함께 불러와 브라우저 없이 돌림 (Node.js 필요, 게임 실행에는 필요 없음)
 *   node tools/sim.js matches 8   난이도별 NPC 대 NPC 시합 8번씩: 승률, 시합 시간, 타격 결과 통계
 *   node tools/sim.js flow 10     자동 모드로 화면 흐름 10분 (제목 → 대진표 → 시합 → 결과 …), 오류가 나면 멈춤
 *   node tools/sim.js guard 6     플레이어가 가만히 / Space로 막기만 / 막고 받아치기 / 막고 받아허리 / 받아허리 할 때 NPC가 어떻게 뚫는지
 *   node tools/sim.js stances 10  같은 실력 NPC끼리 자세(중단·상단·이도류)만 바꿔 시합 10번씩: 자세 사이 균형
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
const mode = process.argv[2] || 'matches';
const N = parseInt(process.argv[3] || '12', 10);

global.window = global;
global.location = { search: mode === 'flow' ? '?auto=1' : '' };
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

const files = ['config', 'util', 'input', 'touch', 'audio', 'camera', 'stage', 'fighter', 'fighter-draw', 'referee', 'ai', 'match', 'tournament', 'screens', 'manual'];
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
} else if (mode === 'flow') {
  // 전체 화면 흐름: 제목 → 대진표 → 소개 → 시합 → 결과 → … 를 자동으로
  vm.runInThisContext(`
    Game.go(TitleScene);
    const seen = {}; let last = null, tours = 0, champs = 0, reached = [];
    for (let i = 0; i < 60 * 60 * ${N}; i++) {
      Game.update(1 / 60); Input.endStep();
      if (i % 15 === 0) Game.draw(fakeCtx);
      const name = Object.keys({ TitleScene, BracketScene, VersusScene, MatchScene, ResultScene, ChampionScene }).find((k) => eval(k) === Game.scene);
      if (name !== last) {
        seen[name] = (seen[name] || 0) + 1;
        if (name === 'ResultScene') reached.push((Game.scene.r.playerWon ? 'W' : 'L') + Game.scene.r.roundPlayed);
        if (name === 'ChampionScene') champs++;
        last = name;
      }
    }
    console.log('scenes', JSON.stringify(seen));
    console.log('results', reached.join(' '), 'champions', champs, 'best', Game.best);
  `);
}
