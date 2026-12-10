'use strict';
/* NPC — 반응 시간만큼 늦게 보는 눈, 거리 싸움, 공격 계획, 막기·받아허리·피하기·받아치기, 빼면서 치기, 코등이 싸움, 상대 자세에 맞춘 싸움,
 *       찌름(중단 NPC — 게이지가 차면 다가오는 상대·막는 상대·상단·이도류에게), 손목머리(막는 상대·칼끝이 단단한 상대에게),
 *       아무도 치지 않고 겨누기만 오래 하면 거리를 좁혀 먼저 들어감(AI_QUIET) */

/* 기술 이름('men' 등)이나 기술 수치(자세별 수치, 받아허리 KAESHI 등) → 기술 수치 */
const specOf = (t) => (typeof t === 'string' ? ATTACKS[t] : t);

/* 몸 중심 거리 D에서 공격을 시작하면, 맞는 순간 이상적인 거리에서 얼마나 벗어나는가 (발구름 자동 보정 포함) */
function strikeErr(type, back, D, bonus = 0) {
  const A = specOf(type);
  const base = back ? A.hiki : A.lunge;
  const L = clamp(D - A.ideal, base - A.adj - bonus, base + A.adj + bonus);
  return D - L - A.ideal;
}

/* 거리 오차 → 거리 점수 (판정과 NPC가 같은 식을 씀) */
function distScore(type, err) {
  const A = specOf(type), ae = Math.abs(err);
  if (err > A.validTol + 0.2) return 0;                                       // 닿지 않음
  if (err > A.validTol) return lerp(0.55, 0.12, (err - A.validTol) / 0.2);    // 칼끝만 스침
  if (ae <= A.perfectTol) return 1;                                           // 완벽한 거리
  if (err >= -A.validTol) return lerp(1, 0.6, (ae - A.perfectTol) / (A.validTol - A.perfectTol));
  return err >= -A.validTol - 0.15 ? 0.25 : 0.1;                              // 너무 붙어서 칼 밑동으로 침
}

function contactOf(type, err, dz) {
  const A = specOf(type);
  if (dz > (A.alignTol || 0.12) + 0.28 || err > A.validTol + 0.2) return 'whiff';
  if (err > A.validTol) return 'graze';
  if (err < -A.validTol) return 'jam';
  return 'hit';
}

const strikeScore = (type, back, D, bonus = 0) => distScore(type, strikeErr(type, back, D, bonus));

/* 완벽한 거리가 나오는 출발 거리 범위 */
function perfectWindow(type, back) {
  const A = specOf(type), base = back ? A.hiki : A.lunge;
  return [A.ideal + base - A.adj - A.perfectTol, A.ideal + base + A.adj + A.perfectTol];
}

const COMBO_NEXT = { kote: 'men', men: 'do', do: 'men' };

/*
 * 상대가 v(m/s)로 다가오는 중에 지금 type을 시작하면, 실제로 맞는 순간의 거리는 v × leadTime 만큼 줄어듦
 * (거리 눈대중 지연 0.1초 + 발구름 거리를 정하기까지 + 그 뒤 상대 움직임의 65%는 따라가지 못함)
 */
function leadTime(type) {
  const A = specOf(type);
  return 0.1 + A.lungeStart + 0.65 * (A.impact - A.lungeStart);
}

class AIController {
  constructor(me, level, style) {
    this.me = me;
    // 실력 — AI_LEVELS 단계(0~3). 1.5처럼 사이 값이면 두 단계를 섞어 씀
    this.lv = clamp(+level || 0, 0, AI_LEVELS.length - 1);
    const i = Math.min(Math.floor(this.lv), AI_LEVELS.length - 2), u = this.lv - i;
    const A = AI_LEVELS[i], B = AI_LEVELS[i + 1];
    this.L = {};
    for (const k in A) this.L[k] = A[k] + (B[k] - A[k]) * u;
    this.styleName = AI_STYLES[style] ? style : '머리';
    this.S = AI_STYLES[this.styleName];
    me.speedMul = this.L.speed;
    this.hist = [];
    this.clock = 0;
    this.guardHabit = 0;   // 한 시합 동안 상대가 칼을 들어 막는 것을 본 횟수 — 많을수록 허리를 더 씀
    this.sawUp = false;
    this.sp = null;        // 내 기술 수치 (첫 update에서 상대 자세를 보고 정함)
    this.hoverAdd = 0;
    this.reset();
  }

  /*
   * 상대 자세 읽기 — 내 기술 수치(상대 부위가 옮겨 간 만큼 맞는 거리도 옮김), 노리는 부위, 서는 거리
   *  상단 상대: 손목·허리를 더 노리고, 손이 길어 조금 더 떨어져 섬 / 이도류 상대: 짧은 칼에 걸리는 머리·손목보다 허리
   */
  initSpecs(opp) {
    const me = this.me;
    this.sp = {};
    for (const t of ['men', 'kote', 'do', 'tsuki']) this.sp[t] = Object.assign({}, me.spec(t), { ideal: me.spec(t).ideal + opp.targetShift(t) });
    const km = me.kotemenSpec();   // 손목머리 — 허수 손목이 닿는 거리로 셈 (머리는 그 뒤 발구름으로 저절로 맞춤)
    this.sp.kotemen = Object.assign({}, km, { ideal: km.ideal + opp.targetShift('kote') });
    this.kaeshiSp = Object.assign({}, KAESHI, { lungeStart: 0, impact: KAESHI.cut });   // 막아 낸 직후의 받아허리
    this.oppSt = STANCES[opp.stance];
    const pk = this.oppSt.parry && this.oppSt.parry.block ? this.oppSt.parry : null;
    this.aimW = {};
    for (const t of ['men', 'kote', 'do', 'tsuki']) this.aimW[t] = this.oppSt.open[t] * this.oppSt.open[t] * (pk && pk[t] ? 0.6 : 1);
    this.aimW.kotemen = this.oppSt.open.men * this.oppSt.open.men;   // 허수에 속으면 짧은 칼·칼끝에 걸리지 않음
    const reach = (A) => A.ideal + A.lunge + A.adj;
    this.hoverAdd = clamp((reach(opp.spec('men')) - reach(ATTACKS.men)) * 0.7, 0, 0.35);
  }

  /* 상대가 key 상태일 때 부위별 빈틈 — 서 있거나 움직이는 중이면 상대 자세에 따라 다름 */
  openOf(key) {
    const o = OPENNESS[key] || OPENNESS.idle;
    if (!STANCE_KEYS.has(key)) return o;
    const k = this.oppSt.open;
    return { men: Math.min(1, o.men * k.men), kote: Math.min(1, o.kote * k.kote), do: Math.min(1, o.do * k.do), tsuki: Math.min(1, o.tsuki * k.tsuki) };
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
    this.quietT = 0;       // 아무도 치지 않고 겨누기만 한 시간 (AI_QUIET)
    this.readId = 0;       // 알아본 손목머리 허수의 공격 번호 — 이 허수에는 속지 않음
    this.tsubaT = 0;       // 코등이 싸움이 이어진 시간
    this.tsubaThink = 0;
    this.sepT = 0;         // 스스로 물러나 헤어지는 중
    this.sawPush = 0;      // 이미 본 상대 밀기 번호
    this.pushPlan = 0;     // 내가 민 뒤 상대 자세가 무너지기를 기다리는 시간
    this.hist.length = 0;
    this.me.guard = null;
  }

  snap(o) {
    const a = o.attack;
    return {
      t: this.clock, x: o.x, z: o.z, vx: o.vx, vz: o.vz, st: o.state, key: o.openKey(), face: o.facing, push: o.pushT > 0 ? o.pushN : 0,
      atk: a ? { id: a.id, type: a.type, t: a.t, im: a.im, back: a.back, res: a.resolved, contact: a.result ? a.result.contact : null, press: !!a.press, feint: !!a.feint } : null,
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

  /* 공격 계획 — 상대가 막고 있으면 허리 (막기로는 허리를 막을 수 없음) */
  makePlan(key, sure = false) {
    // 상대가 자주 막으면 허리(막기로 못 막음)와 손목(빨라서 늦게 든 막기를 뚫음)을 더 씀
    const w = {}, h = Math.min(this.guardHabit, 8);
    for (const t in this.S.waza) w[t] = this.S.waza[t] * this.aimW[t];   // 상대 자세에 따라 노리는 부위가 달라짐
    w.do *= 1 + h * 0.6 * (0.3 + this.lv * 0.3);
    w.kote *= 1 + h * 0.1 * (this.lv / 3);
    let type;
    if (key === 'guard' && (sure || chance(this.readGuard()))) type = chance(this.kmGuard()) ? 'kotemen' : 'do';   // 막는 상대 — 허리, 또는 손목머리
    else if (chance(this.kmP())) type = 'kotemen';
    else type = weighted(w);
    // 찌름 — 게이지가 찼으면. 막는 상대(손이 올라가 목이 열림)나 상단·이도류 상대에게 (가만히 겨눈 중단 칼끝에는 잘 안 들어감)
    if (this.me.tsukiReady && (key === 'guard' || this.oppSt.open.tsuki > 1) && chance(key === 'guard' ? 0.7 : 0.6)) type = 'tsuki';
    const [lo, hi] = perfectWindow(this.sp[type], false);
    return {
      type,
      sawGuard: key === 'guard',   // 막기를 보고 세운 계획이면 다시 판단하지 않음
      launch: lerp(lo, hi, rand(0.3, 0.8)),
      noise: (Math.random() + Math.random() - 1) * this.L.precision * 1.6,   // 거리 눈대중 오차
    };
  }

  /* 상대가 막고 있는 것을 알아채고 허리로 바꾸는 정도 */
  readGuard() { return 0.25 + this.lv * 0.17; }
  /* 손목머리를 쓰는 정도 — 막는 상대에게(허리 대신), 그냥 들어갈 때. 손목 특기면 더 자주 */
  kmGuard() { return clamp((0.22 + this.lv * 0.07) * (this.S.kotemen || 1), 0, 0.6); }
  kmP() { return clamp((0.03 + this.lv * 0.025) * (this.S.kotemen || 1) * (this.oppSt.parry && this.oppSt.parry.block ? 1.6 : 1), 0, 0.35); }
  /* 상대 손목머리의 허수를 알아보는 정도 / 가만히 겨누다 허수에 움찔해 속는 정도 (KOTEMEN) */
  readFeint() { return lerp(KOTEMEN.read[0], KOTEMEN.read[1], this.lv / 3); }
  flinch() { return lerp(KOTEMEN.flinch[0], KOTEMEN.flinch[1], this.lv / 3); }

  /* 지금 거리에서 가장 좋은 기술 (bonus: 받아치기로 발구름 거리가 더 넉넉할 때, kaeshi: 막아 낸 직후라 허리는 받아허리로 나감) */
  best(d, key, hikiOnly = false, v = 0, bonus = 0, kaeshi = false) {
    const open = this.openOf(key);
    let out = null;
    const types = ['men', 'kote', 'do'];
    if (this.me.tsukiReady && !hikiOnly && !this.me.tsuba) types.push('tsuki');   // 찌름 — 게이지가 찼을 때만
    for (const type of types) {
      const kd = kaeshi && type === 'do';
      const A = kd ? this.kaeshiSp : this.sp[type];
      const D = d - v * leadTime(A);
      for (const back of hikiOnly ? [true] : kd || type === 'tsuki' ? [false] : [false, true]) {
        const sc = strikeScore(A, back, D, bonus);
        if (sc < 0.55 || open[type] <= 0) continue;   // 거리가 안 맞거나 막혀 있는 부위
        if (type === 'tsuki' && open.tsuki < 0.7) continue;   // 찌름은 확실히 열렸을 때만 (게이지를 아낌)
        const w = type === 'tsuki' ? 0.6 : this.S.waza[type];
        const val = sc * open[type] * (0.4 + w * this.aimW[type]) * (kd ? 0.6 + 0.6 * (this.S.kaeshi || 1) : 1);
        if (!out || val > out.v) out = { type, back, score: sc, v: val, kaeshi: kd };
      }
    }
    return out;
  }

  update(dt, opp, match) {
    const me = this.me, L = this.L, S = this.S, f = me.facing;
    this.clock += dt;
    this.hist.push(this.snap(opp));
    while (this.hist.length > 2 && this.hist[1].t <= this.clock - 1.0) this.hist.shift();
    const inp = emptyInput();
    me.input = inp;
    if (!this.sp) this.initSpecs(opp);
    if (match.phase !== 'fight') return;

    const P = this.view(L.reaction);          // 상대의 동작 판단 (반응 지연)
    if (P.key === 'guard' && !this.sawUp) this.guardHabit++;
    this.sawUp = P.key === 'guard';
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
    // 아무도 치지 않고 겨누기만 한 시간 — 길어지면 거리를 좁혀 먼저 들어가고 물러나지 않음 (AI_QUIET)
    if (me.state === 'attack' || opp.state === 'attack' || me.tsuba) this.quietT = 0;
    else this.quietT += dt;
    const urge = clamp((this.quietT - AI_QUIET.start) / (AI_QUIET.full - AI_QUIET.start), 0, 1);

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
      if (type === 'kotemen') inp.kote = inp.men = true;
      else inp[type] = true;
      this.mode = 'hover';
      this.modeT = 0;
      this.plan = null;
      this.combo = chain && COMBO_NEXT[type] && chance(L.feint * 0.7) ? { type: COMBO_NEXT[type] } : null;
      me.guard = null;
    };
    const leadSide = () => (Math.abs(P.vz) > 0.8 ? Math.sign(P.vz) : 0);
    // 옆으로 어긋나 있으면 치면서 그쪽으로 맞춤 (W·S를 함께 누름). 너무 어긋나면 닿지 않으니 치지 않음
    const aimSide = () => leadSide() || (Math.abs(dz) > 0.16 ? Math.sign(dz) : 0);
    const reach = Math.abs(dz) < 0.6;

    const evade = (back) => {
      this.evadeT = 0.3;
      this.evadeBack = back && backRoom > 1.3;
      this.sideDir = me.z > 1.5 ? -1 : me.z < -1.5 ? 1 : (chance(0.5) ? 1 : -1);
    };

    // 1) 공격 중 — 이어 치기(연속 기술)만 생각. 상대가 막고 있으면 허리로 이어 침
    if (me.state === 'attack') {
      const a = me.attack;
      if (a.press) this.combo = null;   // 막혀서 밀고 들어가는 중 — 이어 치지 않고 코등이 싸움으로
      if (this.combo && a.resolved && a.t >= a.tot + a.extra - 0.13) {
        const type = P.key === 'guard' && chance(this.readGuard() + 0.2) ? 'do' : this.combo.type;
        this.combo = null;
        const A = this.sp[type], D = d - approachV * leadTime(A);
        if (!reach) return;
        if (strikeScore(A, false, D) >= 0.75) strike(type, false, aimSide(), 'combo', false);
        else if (strikeScore(A, true, D) >= 0.75) strike(type, true, aimSide(), 'combo', false);
      }
      return;
    }
    if (!me.actionable) return;
    // 상대가 등을 보이고 있으면(빠져나간 뒤 아직 돌아서지 않음) 칠 곳이 없음 — 돌아설 때까지 거리만 잡고 기다림
    if (P.face === f) { go(d > 2.6 ? 1 : 0, 0); return; }

    // 2) 상대가 칼을 드는 것을 (반사 지연 뒤에) 봄 — 머리·손목은 막거나 받아허리, 허리는 막을 수 없으니 먼저 치거나 물러남
    if (R.atk && !R.atk.res && R.atk.id !== this.reacted) {
      this.reacted = R.atk.id;
      if ((R.x - me.x) * f < 3.0) {
        // 상대 칼이 닿기까지 남은 시간 (눈대중)
        const left = R.atk.im - (R.atk.t + this.clock - R.t) + rand(-1, 1) * L.precision * 0.15;
        if (R.atk.type === 'do') {
          me.guard = null;   // 막아 봐야 허리가 더 열릴 뿐
          if (chance(L.dodge * S.dodge * 1.2)) {
            const o = this.best(d, 'su_do');
            if (o && reach && !o.back && o.score >= 0.7 && this.sp[o.type].impact < left - 0.03) { strike(o.type, false, aimSide(), 'vsdo', false); return; }
            evade(chance(0.75));
          }
        } else if (R.atk.type === 'tsuki') {
          me.guard = null;   // 찌름은 막기로 못 막음 (손을 들면 목이 더 열림) — 물러나거나 비켜섬
          if (chance(L.dodge * S.dodge)) evade(chance(0.7));
        } else if (R.atk.feint && chance(this.readFeint())) {
          // 손목머리의 허수를 알아봄 — 손목으로 칼을 내리지 않고, 곧 올 머리를 받아허리로 받거나 막음 (실력이 좋을수록 잘 알아봄)
          this.readId = R.atk.id;
          if (chance(clamp(0.25 * (S.kaeshi || 1), 0, 0.6))) { strike('do', false, 0, 'kaeshi', false); return; }
          me.raiseGuard(0.7);
          me.guard.type = 'men';
          me.guard.typeT = CONFIG.GUARD.switch;
          me.guard.read = true;
          me.guard.canPerfect = chance(0.2 + this.lv * 0.15);
        } else if (chance(L.dodge * S.dodge)) {
          const kaeshi = clamp(0.12 * (S.kaeshi || 1) * (0.6 + this.lv * 0.25), 0, 0.75);
          const bite = () => { if (R.atk.feint) me.fooledT = Math.max(me.fooledT, KOTEMEN.fool); };   // 허수 손목을 막으려고 칼을 움직임 — 속음
          if (left > CONFIG.GUARD.ready + 0.02 && chance(kaeshi)) { bite(); strike('do', false, 0, 'kaeshi', false); return; }   // 받아허리
          me.raiseGuard(0.5);
          me.guard.type = R.atk.type;                            // 칼을 드는 모습을 보고 바로 그쪽으로 막음
          me.guard.typeT = me.fooledT > 0 && R.atk.type === 'men' ? -me.fooledT : CONFIG.GUARD.switch;   // 허수 손목에 속았으면 머리로 늦게 돌아옴
          me.guard.canPerfect = chance(0.2 + this.lv * 0.15);   // 튕겨내기는 실력이 좋을수록
          bite();
        } else if (chance(L.dodge * 0.5)) evade(chance(0.6));
      }
    }

    // 3) 받아치기 — 상대 공격이 끝나 자세가 무너졌을 때. 막아 낸 직후라면 허리는 받아허리로 나감
    if (R.atk && R.atk.res && R.atk.id !== this.punished) {
      this.punished = R.atk.id;
      const blocked = R.atk.contact === 'deflect' || R.atk.contact === 'whiff';
      if (chance(L.punish * S.punish * (blocked ? 0.9 : 0.55))) {
        const ctr = me.counterT > 0;
        const o = this.best(d + rand(-1, 1) * L.precision * 0.5, 'recover', false, approachV, ctr ? CONFIG.GUARD.counterAdj : 0, ctr);
        if (o && reach) { strike(o.type, o.back, o.kaeshi ? 0 : aimSide(), o.kaeshi ? 'kaeshi' : 'punish'); return; }
      }
    }
    if (me.guard) { go(0, 0); return; }
    // 막아 낸 상대가 그대로 밀고 들어옴 — 받아치지 않았으면 물러나지 않고 받아서 코등이 싸움으로
    if (P.atk && P.atk.press && d < 1.6) { this.evadeT = 0; go(0, 0); return; }
    if (this.evadeT > 0) {
      this.evadeT -= dt;
      if (this.evadeBack) go(-1, 0); else go(0, this.sideDir);
      return;
    }

    // 4) 데바나 — 상대가 거리 안으로 들어오는 순간
    if (approachV > 0.5 && P.st !== 'attack' && this.debanaCool <= 0 && d < 3.3) {
      this.debanaCool = 0.45;
      if (chance(L.debana * S.debana * 0.4)) {
        const o = this.best(d + rand(-1, 1) * L.precision * 0.6, P.key === 'guard' && chance(this.readGuard()) ? 'guard' : 'fwd', false, approachV);
        if (o && reach && o.score >= 0.8) { strike(o.type, o.back, aimSide(), 'debana'); return; }
      }
    }

    // 5) 코등이 싸움 — 상대가 밀면 손이 올라가 열린 허리를 빼면서 침. 나도 밀어서 상대 자세가 무너지면 빼면서 머리·손목.
    //    그냥 빼면서 치기도 하고, 오래 붙어 있으면 스스로 물러나 헤어짐 (빼면서 치기는 NPC 실력의 hiki만큼 자주)
    if (me.tsuba) {
      this.tsubaT += dt;
      if (this.sepT > 0) { this.sepT -= dt; go(-1, 0); return; }
      const hiki = () => {
        const o = this.best(d, P.key, true);
        if (!o || o.score < 0.55) return false;
        strike(o.type, true, 0, 'tsuba', false);
        this.pushPlan = 0;
        return true;
      };
      if (P.push && P.push !== this.sawPush) {   // 상대가 미는 것을 (반응 지연 뒤에) 봄
        this.sawPush = P.push;
        if (chance(0.2 + L.hiki + L.punish * 0.25) && hiki()) return;
      }
      if (this.pushPlan > 0) {                   // 내가 밀었음 — 상대 자세가 무너지는 것을 보면 빼면서 침
        this.pushPlan -= dt;
        if (P.key === 'broken' && hiki()) return;
        return;
      }
      this.tsubaThink -= dt;
      if (this.tsubaThink > 0) return;
      this.tsubaThink = rand(0.4, 0.8);
      const r = Math.random(), pushP = 0.08 + L.aggression * 0.06;
      if (me.pushCool <= 0 && r < pushP) {   // 밀기 (앞으로 한 번 누름)
        if (f > 0) inp.right = true; else inp.left = true;
        this.pushPlan = chance(0.3 + L.hiki) ? 1.0 : 0;
        return;
      }
      if (r < pushP + 0.04 + L.hiki * 0.12 && hiki()) return;
      if (this.tsubaT > 2.5 && chance(0.03 + this.tsubaT * 0.012)) { this.sepT = rand(0.45, 0.7); go(-1, 0); }   // 스스로 헤어짐
      return;
    }
    this.tsubaT = 0;
    this.sepT = 0;
    this.pushPlan = 0;

    // 붙은 거리 (코등이 싸움이 아님) — 빼면서 치기. 아니면 물러나지 않고 받아서 코등이 싸움으로 (실력이 좋을수록 자주), 그도 아니면 떨어지기
    if (d < 1.25 && Math.abs(dz) < CONFIG.BODY_DEPTH) {
      this.closeT += dt;
      if (this.closeT > 0.35 && chance(L.hiki * dt * 1.6)) {
        const o = this.best(d, P.key, true, approachV);
        if (o && o.score >= 0.6) { strike(o.type, true, aimSide(), 'hiki'); this.closeT = 0; return; }
      }
      if (this.accept == null) this.accept = chance(0.5 + this.lv * 0.12);
      if (this.accept && P.st !== 'attack') { go(d > CONFIG.TSUBA.enter - 0.08 ? 1 : 0, 0); return; }
    } else {
      this.closeT = 0;
      this.accept = null;
    }

    // 6) 겨룸 — 거리 유지, 기회를 보고 들어감
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = rand(0.22, 0.45);
      if (this.mode === 'hover') {
        if (chance(0.25)) this.want = L.hover + rand(-0.18, 0.22);
        // 상대가 밀고 들어올 때 물러나지 않고 버티기 (실력이 좋을수록 자주) — 물러나는 몸은 빈틈이 많음
        this.hold = chance(0.15 + this.lv * 0.17) || chance(urge);
        const cornered = backRoom < 1.1 ? 2.2 : 1;
        if (chance(Math.max(L.aggression * S.aggr * 0.04 * cornered, urge * AI_QUIET.press))) {
          this.plan = this.makePlan(P.key);
          this.mode = 'press';
          this.modeT = 0;
        } else if (d < 2.7 && chance(L.dodge * S.dodge * 0.15)) {
          me.raiseGuard(rand(0.4, 0.9));   // 상대가 칠 거리에 있으면 가끔 칼을 들어 기다림 — 대신 허리가 열림
          me.guard.canPerfect = false;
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
      let pl = this.plan;
      // 다가가는데 상대가 칼을 들어 막고 있으면 허리로 바꿈 (실력이 좋을수록 잘 알아챔)
      if (P.key === 'guard' && pl.type !== 'do' && !pl.sawGuard) {
        pl.sawGuard = true;
        if (chance(this.readGuard())) pl = this.plan = this.makePlan('guard', true);
      }
      if (reach && d - approachV * leadTime(this.sp[pl.type]) + pl.noise <= pl.launch) { strike(pl.type, false, aimSide(), 'press'); return; }
      if (d < 1.3) this.mode = 'hover';
      // 세메 — 멀면 다가가고, 거리 가까이에서는 조금씩 밀고 들어감
      ax = d > pl.launch + 0.45 || this.modeT % 0.36 < 0.16 ? 1 : 0;
    } else if (this.mode === 'feint') {
      ax = this.modeT < 0.2 ? 1 : -1;
      if (this.modeT > 0.42) this.mode = 'hover';
    } else {
      // 거리 유지는 반응 시간만큼 늦게 따라감 — 그래서 재빨리 들어가면 거리를 잡을 수 있음
      const dLate = (P.x - me.x) * f, want = this.want + this.hoverAdd - urge * 0.3;   // 손이 긴 상대에게서는 조금 더 떨어져 섬. 오래 겨누기만 했으면 좁혀 들어감
      ax = dLate > want + 0.14 ? 1 : dLate < want - 0.14 && !(this.hold && dLate > 1.5) ? -1 : 0;
    }
    const dzLate = P.z - me.z;
    let az = 0;
    if (this.sideT > 0) { this.sideT -= dt; az = this.sideDir; }
    else if (Math.abs(dzLate) > 0.16 && !(P.atk && P.atk.res)) az = Math.sign(dzLate);  // 상대와 같은 줄에 서기 (늦게 따라감). 친 뒤 빠져나가는 상대는 따라가지 않음
    if (Math.abs(me.z) > C - 1.3) az = -Math.sign(me.z);        // 옆 경계선에서 돌아오기
    go(ax, az);
  }
}
