'use strict';
/* NPC — 반응 시간만큼 늦게 보는 눈, 거리 싸움, 공격 계획, 막기·피하기·받아치기, 빼면서 치기 */

/* 몸 중심 거리 D에서 공격을 시작하면, 맞는 순간 이상적인 거리에서 얼마나 벗어나는가 (발구름 자동 보정 포함) */
function strikeErr(type, back, D) {
  const A = ATTACKS[type];
  const base = back ? A.hiki : A.lunge;
  const L = clamp(D - A.ideal, base - A.adj, base + A.adj);
  return D - L - A.ideal;
}

/* 거리 오차 → 거리 점수 (판정과 NPC가 같은 식을 씀) */
function distScore(type, err) {
  const A = ATTACKS[type], ae = Math.abs(err);
  if (err > A.validTol + 0.2) return 0;                                       // 닿지 않음
  if (err > A.validTol) return lerp(0.55, 0.12, (err - A.validTol) / 0.2);    // 칼끝만 스침
  if (ae <= A.perfectTol) return 1;                                           // 완벽한 거리
  if (err >= -A.validTol) return lerp(1, 0.6, (ae - A.perfectTol) / (A.validTol - A.perfectTol));
  return err >= -A.validTol - 0.15 ? 0.25 : 0.1;                              // 너무 붙어서 칼 밑동으로 침
}

function contactOf(type, err, dz) {
  const A = ATTACKS[type];
  if (dz > 0.4 || err > A.validTol + 0.2) return 'whiff';
  if (err > A.validTol) return 'graze';
  if (err < -A.validTol) return 'jam';
  return 'hit';
}

const strikeScore = (type, back, D) => distScore(type, strikeErr(type, back, D));

/* 완벽한 거리가 나오는 출발 거리 범위 */
function perfectWindow(type, back) {
  const A = ATTACKS[type], base = back ? A.hiki : A.lunge;
  return [A.ideal + base - A.adj - A.perfectTol, A.ideal + base + A.adj + A.perfectTol];
}

const COMBO_NEXT = { kote: 'men', men: 'do', do: 'men' };

/*
 * 상대가 v(m/s)로 다가오는 중에 지금 type을 시작하면, 실제로 맞는 순간의 거리는 v × leadTime 만큼 줄어듦
 * (거리 눈대중 지연 0.1초 + 발구름 거리를 정하기까지 + 그 뒤 상대 움직임의 65%는 따라가지 못함)
 */
function leadTime(type) {
  const A = ATTACKS[type];
  return 0.1 + A.lungeStart + 0.65 * (A.impact - A.lungeStart);
}

class AIController {
  constructor(me, level, style) {
    this.me = me;
    this.lv = clamp(level | 0, 0, AI_LEVELS.length - 1);
    this.L = AI_LEVELS[this.lv];
    this.styleName = AI_STYLES[style] ? style : '머리';
    this.S = AI_STYLES[this.styleName];
    me.speedMul = this.L.speed;
    this.hist = [];
    this.clock = 0;
    this.seenWaza = { men: 1, kote: 1, do: 1 };   // 상대가 쓴 기술 (막을 부위를 짐작할 때)
    this.lastOppAttack = 0;
    this.reset();
  }

  reset() {
    this.mode = 'hover';
    this.modeT = 0;
    this.want = this.L.hover;
    this.plan = null;
    this.thinkT = rand(0.35, 0.8);
    this.sideT = 0;
    this.sideDir = 0;
    this.evadeT = 0;
    this.evadeBack = false;
    this.reacted = 0;
    this.punished = 0;
    this.debanaCool = 0.6;
    this.closeT = 0;
    this.combo = null;
    this.hold = false;
    this.hist.length = 0;
    this.me.guard = null;
  }

  snap(o) {
    const a = o.attack;
    return {
      t: this.clock, x: o.x, z: o.z, vx: o.vx, vz: o.vz, st: o.state, key: o.openKey(),
      atk: a ? { id: a.id, type: a.type, t: a.t, back: a.back, res: a.resolved, contact: a.result ? a.result.contact : null } : null,
    };
  }

  /* delay초 전의 상대 모습 */
  view(delay) {
    const t = this.clock - delay;
    let s = this.hist[0];
    for (let i = 0; i < this.hist.length; i++) {
      if (this.hist[i].t <= t) s = this.hist[i];
      else break;
    }
    return s;
  }

  makePlan() {
    const type = weighted(this.S.waza);
    const [lo, hi] = perfectWindow(type, false);
    return {
      type,
      launch: lerp(lo, hi, rand(0.3, 0.8)),
      noise: (Math.random() + Math.random() - 1) * this.L.precision * 1.6,   // 거리 눈대중 오차
    };
  }

  /* 지금 거리에서 가장 좋은 기술 */
  best(d, key, hikiOnly = false, v = 0) {
    const open = OPENNESS[key] || OPENNESS.idle;
    let out = null;
    for (const type of ['men', 'kote', 'do']) {
      const D = d - v * leadTime(type);
      for (const back of hikiOnly ? [true] : [false, true]) {
        const sc = strikeScore(type, back, D);
        if (sc < 0.55) continue;
        const v = sc * open[type] * (0.4 + this.S.waza[type]);
        if (!out || v > out.v) out = { type, back, score: sc, v };
      }
    }
    return out;
  }

  /* 상대가 칼을 드는 모습을 보고 어디를 막을지 짐작 */
  guess(actual) {
    if (actual === 'kote') return chance(0.7 + this.lv * 0.06) ? 'kote' : 'men';
    if (chance(0.42 + this.lv * 0.12)) return actual;      // 머리·허리는 칼을 드는 모습이 비슷함
    return weighted({ men: this.seenWaza.men, do: this.seenWaza.do, kote: this.seenWaza.kote * 0.4 });
  }

  update(dt, opp, match) {
    const me = this.me, L = this.L, S = this.S, f = me.facing;
    this.clock += dt;
    this.hist.push(this.snap(opp));
    while (this.hist.length > 2 && this.hist[1].t <= this.clock - 1.0) this.hist.shift();
    const inp = emptyInput();
    me.input = inp;
    if (match.phase !== 'fight') return;
    if (opp.attack && opp.attack.id !== this.lastOppAttack) {
      this.lastOppAttack = opp.attack.id;
      this.seenWaza[opp.attack.type] += 1;
    }

    const P = this.view(L.reaction);          // 상대의 동작 판단 (반응 지연)
    const R = this.view(L.reaction * 0.5);    // 반사적으로 막을 때
    const Q = this.view(0.1);                 // 거리 눈대중은 거의 실시간
    const Q2 = this.view(0.2);
    const approachV = Q.t > Q2.t ? ((Q2.x - Q.x) * f) / (Q.t - Q2.t) : 0;   // 상대가 나에게 다가오는 속도
    const d = (Q.x - me.x) * f;
    const dz = Q.z - me.z;
    const C = CONFIG.COURT_HALF;
    const backRoom = C - me.x * -f;           // 등 뒤 경계선까지 남은 거리
    this.modeT += dt;
    this.debanaCool -= dt;

    const go = (ax, az) => {
      if (ax < 0 && backRoom < 0.95) ax = 0;
      if (az !== 0 && Math.sign(az) === Math.sign(me.z) && Math.abs(me.z) > C - 1.1) az = 0;
      inp.right = ax * f > 0;
      inp.left = ax * f < 0;
      inp.down = az > 0;
      inp.up = az < 0;
    };
    const strike = (type, back = false, side = 0, why = 'press', chain = true) => {
      me.aiWhy = why;
      inp.right = inp.left = inp.up = inp.down = false;
      if (back) { if (f > 0) inp.left = true; else inp.right = true; }
      if (side > 0) inp.down = true; else if (side < 0) inp.up = true;
      inp[type] = true;
      this.mode = 'hover';
      this.modeT = 0;
      this.plan = null;
      this.combo = chain && chance(L.feint * 0.7) ? { type: COMBO_NEXT[type] } : null;
      me.guard = null;
    };
    const leadSide = () => (Math.abs(P.vz) > 0.8 ? Math.sign(P.vz) : 0);

    // 1) 공격 중 — 이어 치기(연속 기술)만 생각
    if (me.state === 'attack') {
      const a = me.attack, A = ATTACKS[a.type];
      if (this.combo && a.resolved && a.t >= A.total + a.extra - 0.13) {
        const c = this.combo;
        this.combo = null;
        const D = d - approachV * leadTime(c.type);
        if (strikeScore(c.type, false, D) >= 0.75) strike(c.type, false, 0, 'combo', false);
        else if (strikeScore(c.type, true, D) >= 0.75) strike(c.type, true, 0, 'combo', false);
      }
      return;
    }
    if (!me.actionable) return;

    // 2) 막기·피하기 — 상대가 칼을 드는 것을 (반사 지연 뒤에) 봄
    if (R.atk && !R.atk.res && R.atk.id !== this.reacted) {
      this.reacted = R.atk.id;
      if ((R.x - me.x) * f < 3.0) {
        if (chance(L.dodge * S.dodge)) {
          me.guard = { type: this.guess(R.atk.type), t: 0, dur: 0.45 };
        } else if (chance(L.dodge * 0.5)) {
          this.evadeT = 0.3;
          this.evadeBack = backRoom > 1.3 && chance(0.6);
          this.sideDir = me.z > 1.5 ? -1 : me.z < -1.5 ? 1 : (chance(0.5) ? 1 : -1);
        }
      }
    }

    // 3) 받아치기 — 상대 공격이 끝나 자세가 무너졌을 때
    if (R.atk && R.atk.res && R.atk.id !== this.punished) {
      this.punished = R.atk.id;
      const blocked = R.atk.contact === 'deflect' || R.atk.contact === 'whiff';
      if (chance(L.punish * S.punish * (blocked ? 0.9 : 0.55))) {
        const o = this.best(d + rand(-1, 1) * L.precision * 0.5, 'recover', false, approachV);
        if (o) { strike(o.type, o.back, 0, 'punish'); return; }
      }
    }
    if (me.guard) { go(0, 0); return; }
    if (this.evadeT > 0) {
      this.evadeT -= dt;
      if (this.evadeBack) go(-1, 0); else go(0, this.sideDir);
      return;
    }

    // 4) 데바나 — 상대가 거리 안으로 들어오는 순간
    if (approachV > 0.5 && P.st !== 'attack' && this.debanaCool <= 0 && d < 3.3) {
      this.debanaCool = 0.45;
      if (chance(L.debana * S.debana * 0.4)) {
        const o = this.best(d + rand(-1, 1) * L.precision * 0.6, 'fwd', false, approachV);
        if (o && o.score >= 0.8) { strike(o.type, o.back, leadSide(), 'debana'); return; }
      }
    }

    // 5) 붙은 거리 — 빼면서 치기, 아니면 떨어지기
    if (d < 1.25 && Math.abs(dz) < CONFIG.BODY_DEPTH) {
      this.closeT += dt;
      if (this.closeT > 0.35 && chance(L.hiki * dt * 1.6)) {
        const o = this.best(d, P.key, true, approachV);
        if (o && o.score >= 0.6) { strike(o.type, true, 0, 'hiki'); this.closeT = 0; return; }
      }
    } else this.closeT = 0;

    // 6) 겨룸 — 거리 유지, 기회를 보고 들어감
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = rand(0.22, 0.45);
      if (this.mode === 'hover') {
        if (chance(0.25)) this.want = L.hover + rand(-0.18, 0.22);
        // 상대가 밀고 들어올 때 물러나지 않고 버티기 (실력이 좋을수록 자주) — 물러나는 몸은 빈틈이 많음
        this.hold = chance(0.15 + this.lv * 0.17);
        const cornered = backRoom < 1.1 ? 2.2 : 1;
        if (chance(L.aggression * S.aggr * 0.04 * cornered)) {
          this.plan = this.makePlan();
          this.mode = 'press';
          this.modeT = 0;
        } else if (chance(L.feint * 0.12)) {
          this.mode = 'feint';
          this.modeT = 0;
        } else if (chance(0.06 + L.dodge * 0.1)) {
          this.sideT = rand(0.2, 0.45);
          this.sideDir = chance(0.5) ? 1 : -1;
        }
      } else if (this.mode === 'press' && this.modeT > 2.6) {
        this.mode = 'hover';
      }
    }

    let ax = 0;
    if (this.mode === 'press' && this.plan) {
      const pl = this.plan;
      if (d - approachV * leadTime(pl.type) + pl.noise <= pl.launch) { strike(pl.type, false, leadSide(), 'press'); return; }
      if (d < 1.3) this.mode = 'hover';
      // 세메 — 멀면 다가가고, 거리 가까이에서는 조금씩 밀고 들어감
      ax = d > pl.launch + 0.45 || this.modeT % 0.36 < 0.16 ? 1 : 0;
    } else if (this.mode === 'feint') {
      ax = this.modeT < 0.2 ? 1 : -1;
      if (this.modeT > 0.42) this.mode = 'hover';
    } else {
      // 거리 유지는 반응 시간만큼 늦게 따라감 — 그래서 재빨리 들어가면 거리를 잡을 수 있음
      const dLate = (P.x - me.x) * f;
      ax = dLate > this.want + 0.14 ? 1 : dLate < this.want - 0.14 && !(this.hold && dLate > 1.5) ? -1 : 0;
    }
    const dzLate = P.z - me.z;
    let az = 0;
    if (this.sideT > 0) { this.sideT -= dt; az = this.sideDir; }
    else if (Math.abs(dzLate) > 0.16) az = Math.sign(dzLate);  // 상대와 같은 줄에 서기 (늦게 따라감)
    if (Math.abs(me.z) > C - 1.3) az = -Math.sign(me.z);        // 옆 경계선에서 돌아오기
    go(ax, az);
  }
}
