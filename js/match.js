'use strict';
/*
 * 시합 — 진행(례·존거·시작·중지·두판째·승부·승·연장), 타격 판정, 장외·반칙·상쇄, 헤어져, 연출, 화면 표시
 * 시간 규칙: 경기 시간은 '시작/계속/두판째/승부' 뒤 싸우는 동안에만 흐르고, '중지'·득점 뒤에는 멈춥니다.
 * 선택(o): draw — 단체전 개인 시합(시간이 끝나 판 수가 같으면 비김), sudden — 대표전(처음부터 시간 제한 없이 한 판 승부),
 *          label — 기록판 가운데·소개 글에 쓸 이름 (없으면 회전 이름)
 *          home — 플레이어가 없는 시합(단체전 팀 동료의 시합)에서 우리 편 'L'|'R' — 이기고 진 가락을 그쪽 편에서 울림
 *          drawExtra(ctx, match) — 기록판 아래에 더 그릴 것 (단체전 팀 성적·건너뛰기 단추)
 *          time — 경기 시간(초). 없으면 CONFIG.MATCH_TIME (단체전은 TEAM_MATCH_TIME)
 */

class Match {
  constructor(o) {
    this.o = o;
    this.round = o.round || 0;
    this.left = new Fighter(o.left);
    this.right = new Fighter(o.right);
    this.left.aff = o.left.aff || '';
    this.right.aff = o.right.aff || '';
    this.left.facing = 1;
    this.right.facing = -1;
    this.fighters = [this.left, this.right];
    this.left.seq = this.right.seq = { n: 0 };   // 공격 번호를 시합마다 1부터 (fighter.nextAttackId)
    this.player = this.fighters.find((f) => f.isPlayer) || null;
    this.ai = new Map();
    for (const [f, spec] of [[this.left, o.left], [this.right, o.right]]) {
      if (o.net) continue;   // 온라인 — 두 선수 모두 사람. 입력은 online.js가 칸마다 넣어 줌 (f.netIn)
      if (!f.isPlayer || o.auto) this.ai.set(f, new AIController(f, spec.level == null ? 2 : spec.level, spec.style));
    }
    this.cam = new Camera();
    this.refs = new Referees();
    this.time = 0;        // 실제 흐른 시간 (진행 일정용)
    this.gtime = 0;       // 경기 속 시간 (느린 화면·멈춤 반영)
    this.clock = o.time || CONFIG.MATCH_TIME;
    this.timeTotal = this.clock;
    this.encho = !!o.sudden;   // 대표전은 처음부터 한 판 승부
    this.enchoTime = 0;
    this.label = o.label || ROUND_NAMES[this.round] || '';
    this.phase = 'intro'; // intro | fight | point | stop | end
    this.events = [];
    this.walks = [];
    this.callShow = null;
    this.texts = [];
    this.inks = [];
    this.slashes = [];
    this.flash = 0;
    this.hitstop = 0;
    this.slow = 0;
    this.pending = null;
    this.outPending = null;
    this.paused = false;
    this.done = false;
    this.winner = null;
    this.lastJudge = null;
    this.markerT = 0;
    this.introCard = 0;
    this.held = { kote: false, men: false, do: false, tsuki: false };
    this.order = 1;          // 백(왼쪽 선수)이 화면 왼쪽에 있으면 1, 빠져나가서 서로 자리가 바뀌었으면 −1
    this.tsubaOn = false;    // 코등이 싸움 중
    this.bindT = 0;          // 헤어져 시계 — 코등이 싸움이 시작된 뒤 붙어 있던 시간
    this.tsubaHint = false;
    // 판정의 흔들림·심판 깃발 고르기에 쓰는 난수 — 온라인은 두 기기가 같은 씨앗으로 같은 값을 뽑음
    this.rng = o.rng || Math.random;
    if (o.net) {
      this.refs.rng = this.rng;
      this.netSkip = false;
      Object.assign(this.left, { breath: 1.3, ribbon: 2.2 });    // 숨 쉬는 모양도 두 화면이 같게
      Object.assign(this.right, { breath: 4.1, ribbon: 0.7 });
    }
    this.startIntro();
  }

  other(f) { return f === this.left ? this.right : this.left; }
  sideOf(f) { return f === this.left ? 'L' : 'R'; }
  totalPoints() { return this.left.points.length + this.right.points.length; }

  // ── 진행 도구 ──
  after(t, fn) { this.events.push({ at: this.time + t, fn }); }
  seq(list) {
    let acc = 0;
    for (const [dt, fn] of list) { acc += dt; this.after(acc, fn); }
  }
  clearEvents() { this.events.length = 0; }
  runEvents() {
    for (let n = 0; n < 16; n++) {
      let idx = -1;
      for (let i = 0; i < this.events.length; i++) {
        const e = this.events[i];
        if (e.at <= this.time && (idx < 0 || e.at < this.events[idx].at)) idx = i;
      }
      if (idx < 0) return;
      this.events.splice(idx, 1)[0].fn();
    }
  }
  say(text, o = {}) { this.callShow = { text, t: 0, dur: o.dur || 1.4, side: o.side || null, big: !!o.big }; }
  posture(name) { for (const f of this.fighters) f.setScripted(true, name); }
  motion(name) { for (const f of this.fighters) f.playMotion(name); }                        // 발도·납도처럼 정해진 순서로 이어지는 동작
  motionTime(name) { return Math.max(...this.fighters.map((f) => f.motionTime(name))); }   // 두 선수 모두 마치는 데 걸리는 초 (이도류가 더 김)
  walkTo(xAbs, z, dur) {
    // 서로 자리가 바뀌어 있으면(빠져나간 뒤) 옆으로 비켜 돌아서 제자리로 — 지금 앞뒤(z) 순서를 지키며 돎
    const L = this.left, R = this.right, arc = this.order < 0 ? 0.7 * (R.z >= L.z ? 1 : -1) : 0;
    this.walks = this.fighters.map((f) => ({ f, x0: f.x, z0: f.z, x1: (f === L ? -1 : 1) * xAbs, z1: z, t: 0, dur, arc: f === L ? -arc : arc }));
  }
  walkApart(mid, half, dur) {
    this.walks = this.fighters.map((f) => ({ f, x0: f.x, z0: f.z, x1: mid + (f === this.left ? -half : half) * this.order, z1: f.z, t: 0, dur }));
  }
  updateWalks(dt) {
    if (!this.walks.length) return;
    for (const w of this.walks) {
      w.t += dt;
      const k = easeInOut(clamp(w.t / w.dur, 0, 1));
      const nx = lerp(w.x0, w.x1, k), nz = lerp(w.z0, w.z1, k) + (w.arc || 0) * Math.sin(Math.PI * k);
      w.f.vx = (nx - w.f.x) / dt;
      w.f.vz = (nz - w.f.z) / dt;
      w.f.x = nx;
      w.f.z = nz;
    }
    this.walks = this.walks.filter((w) => {
      if (w.t < w.dur) return true;
      w.f.vx = 0;
      w.f.vz = 0;
      return false;
    });
  }
  backToLines(dur, then) {
    if (this.order < 0) dur *= 1.6;   // 자리가 바뀌어 있으면 비켜 돌아가니 더 걸림
    this.posture('chudan');
    this.walkTo(CONFIG.START_X, 0, dur);
    this.after(dur + 0.35, then);
  }

  // ── 시합 순서 ──
  startIntro() {
    const bowX = CONFIG.START_X + 1.9;   // 개시선에서 세 걸음 뒤 례 하는 자리
    this.left.place(-bowX, 0, 1);
    this.right.place(bowX, 0, -1);
    for (const f of this.fighters) {
      f.setScripted(true, 'sageto');
      f.pose = mkPose(f.P('sageto'));
    }
    this.phase = 'intro';
    this.introCard = 3.4;
    this.cam.follow(0, this.left, this.right, true);
    this.refs.follow(this, true);
    this.refs.lower();
    Sound.play('match');
    // 제도로 서로 례 → 대도 → 세 걸음 나아가 개시선에서 발도하며 존거 → 시작
    this.seq([
      [1.1, () => this.posture('bow')],
      [1.0, () => this.posture('sageto')],
      [0.6, () => this.posture('taito')],
      [0.5, () => this.walkTo(CONFIG.START_X, 0, 1.5)],
      [1.45, () => this.motion('batto')],
      [this.motionTime('batto') + 0.6, () => this.begin(CALLS.start)],
    ]);
  }

  skipIntro() {
    this.clearEvents();
    this.walks.length = 0;
    this.left.place(-CONFIG.START_X, 0, 1);
    this.right.place(CONFIG.START_X, 0, -1);
    this.order = 1;
    for (const f of this.fighters) f.pose = mkPose(f.P('chudan'));
    this.introCard = 0;
    this.begin(CALLS.start);
  }

  begin(text) {
    this.clearEvents();
    this.walks.length = 0;
    for (const f of this.fighters) {
      f.setScripted(false);
      f.closeT = 0;
      f.guard = null;
      f.pushT = f.brokenT = 0;
    }
    this.bindT = 0;
    for (const ai of this.ai.values()) ai.reset();
    this.refs.lower();
    this.phase = 'fight';
    this.say(text, { dur: 1.1 });
    if (text === CALLS.start) {
      Sound.fx.hyoshigi();
      this.markerT = 3.5;
    } else Sound.fx.ka(undefined, 0.8);
  }

  halt(text = CALLS.stop) {
    this.phase = 'stop';
    this.clearEvents();
    this.pending = null;
    this.outPending = null;
    this.walks.length = 0;
    for (const f of this.fighters) {
      f.setScripted(true, 'chudan');
      f.closeT = 0;
      f.buffer = null;
    }
    this.bindT = 0;
    this.refs.stop();
    this.say(text, { dur: 1.2 });
    Sound.fx.ka(undefined, 0.9);
  }

  // ── 타격 판정 ──
  judge(att, def) {
    const a = att.attack, type = a.type, A = a.spec, ST = STANCES[def.stance];
    const dist = (def.x - att.x) * att.facing;
    const err = dist - a.ideal;
    const dz = Math.abs(def.z - att.z);
    const key = def.openKey();
    const behind = def.facing === att.facing;   // 등 뒤 (빠져나간 뒤 아직 돌아서지 않음) — 타격 부위가 없음
    let open = (OPENNESS[key] || OPENNESS.idle)[type];
    // 막기 자세라도 칼이 아직 그 부위로 옮겨 가지 못했으면 막지 못함 (찌름은 막기로 막지 못하고 손이 올라가 목이 열림 — 표대로)
    if (key === 'guard' && type !== 'do' && type !== 'tsuki' && !def.guardCovers(type)) open = OPENNESS.idle[type] + 0.15;
    if (STANCE_KEYS.has(key)) open = Math.min(1, open * ST.open[type]);   // 자세마다 열린 부위가 다름 (상단은 손목·허리, 이도류는 허리)
    // 손목머리 — 허수 손목에 칼이 끌려 내려간 상대는 겨눔·막기·받아허리 어느 쪽이든 머리가 열리고, 칼끝에 걸리지도 않음
    const fooled = !!a.kotemen && def.fooledT > 0 && (STANCE_KEYS.has(key) || key === 'guard' || key === 'kaeshi');
    if (fooled) open = OPENNESS.fooled[type];
    if (def.kamae) open *= def.kamae;   // 신중한 NPC끼리(단체전 동료 시합) — 자세가 단단해 깨끗이 맞기 어려움 (TEAM_CALM)
    let contact = contactOf(A, err, dz);
    const ds = distScore(A, err);
    const at = A.alignTol || 0.12;   // 이만큼 옆으로 어긋나도 괜찮음 (허리는 옆으로 베므로 넉넉함)
    const al = dz <= at ? 1 : dz <= at + 0.2 ? lerp(1, 0.35, (dz - at) / 0.2) : lerp(0.35, 0.15, clamp((dz - at - 0.2) / 0.08, 0, 1));
    let blocked = open === 0 && contact !== 'whiff', parried = false;
    if (blocked) contact = 'deflect';   // 막혔다 (막기·받아허리)
    else if (contact === 'hit' && type !== 'do' && !fooled && ST.parry && ST.parry.keys.includes(key) && ds * al < (ST.parry[type] || 0)) {
      contact = 'deflect';              // 겨눈 칼끝에 걸림. 이도류는 짧은 칼이 걸어 막음 — 막아 낸 것으로 침
      if (ST.parry.block) blocked = parried = true;
    }
    const perfect = blocked && key === 'guard' && def.guard.t <= CONFIG.GUARD.perfect && def.guard.canPerfect !== false; // 튕겨내기
    let q = 0;
    if (contact === 'hit' || contact === 'graze' || contact === 'jam') q = ds * al * open * (A.power || 1);   // 한 손 타격은 조금 약함
    q = behind ? 0 : clamp(q + (this.rng() - 0.5) * 0.06, 0, 1);   // 심판마다 조금씩 다른 눈
    const F = CONFIG.FLAG;
    const scored = contact === 'hit' || contact === 'graze';
    const flags = scored ? (q >= F.three ? 3 : q >= F.two ? 2 : q >= F.one ? 1 : 0) : 0;
    return { type, contact, q, flags, dist, err, dz, ds, al, open, key, back: a.back, kaeshi: a.kaeshi, kotemen: !!a.kotemen, fooled, blocked, parried, perfect, behind };
  }

  onImpact(att, def) {
    const J = this.judge(att, def);
    const a = att.attack;
    a.result = J;
    this.lastJudge = J;
    this.kiai(att, (a.kotemen ? '손목머리' : TARGETS[J.type].name) + '!');
    // 타격 게이지 — 칼이 닿은 공격 시도(헛친 것은 빼고, 찌름 자신도 빼고)와 막아 낸 것마다 한 칸
    if (J.contact !== 'whiff' && J.type !== 'tsuki') this.gain(att);
    if (J.contact === 'deflect') this.gain(def);
    if (!a.back) Sound.fx.stomp(undefined, 0.8);
    const hp = def.targetPoint(J.type);
    if (J.contact === 'hit') {
      Sound.fx.hit(undefined, 0.55 + J.q * 0.6);
      this.splash(hp, J.flags >= 2 ? 4 : 7, false);
    } else if (J.contact === 'graze' || J.contact === 'jam') {
      Sound.fx.tap();
    } else if (J.contact === 'whiff') {
      a.extra = 0.1;   // 헛친 칼 — 몸이 앞으로 쏠려 자세를 되찾는 데 오래 걸림
    } else if (J.contact === 'deflect') {
      Sound.fx.clash();
      a.deflected = true;
      a.extra = J.perfect ? CONFIG.GUARD.stagger : J.blocked ? 0.2 : 0.14;
      if (J.blocked) {
        def.blockJolt = 1;
        const kaeshi = def.receiving;
        if (kaeshi) def.beginKaeshiCut();   // 받아허리 — 받았으니 바로 손목을 돌려 벰
        else def.counterT = CONFIG.GUARD.counter;   // 막아 냈으니 바로 치면 받아치기
        if (J.perfect) Sound.fx.ka(undefined, 0.7);
        if (def === this.player) this.note(def, J.perfect ? '튕겨냈다!' : kaeshi ? '받았다' : (J.parried ? '짧은 칼로 막았다 — ' : '막았다 — ') + (Touch.on ? '허리!' : 'L!'), true);
      }
      this.splash(hp, J.perfect ? 10 : 5, false, true);
    }
    if (att === this.player || DEBUG) this.feedback(att, J);
    if (this.phase !== 'fight') return;
    if (J.flags >= 2) this.queuePoint(att, def, J);
    else if (J.flags === 1) this.refs.one(this.sideOf(att));
  }

  gain(f) {
    const was = f.tsukiReady;
    f.addGauge(1);
    if (!was && f.tsukiReady && f === this.player) this.note(f, Touch.on ? '찌름 준비!' : '찌름 준비 — I!', true);
  }

  /* 손목머리의 허수 손목이 닿음 — 득점은 없음. 손목을 막으려고 칼을 움직인 상대만 속아, 칼이 손목 쪽으로 끌려 내려감 (KOTEMEN):
   *  막고 있던 상대, 받아허리로 받으려던 상대. 가만히 겨누던 NPC는 움찔하면 속음. 허수를 알아본 NPC는 속지 않음 */
  onFeint(att, def) {
    Sound.fx.tap();
    const g = def.guard, ai = this.ai.get(def);
    if (ai && ai.readId === att.attack.id) return;
    const bite = !!g || (def.attack && def.attack.kaeshi) || (ai && def.actionable && chance(ai.flinch()));
    if (!bite) return;
    def.fooledT = KOTEMEN.fool;
    if (g) { g.type = 'kote'; g.typeT = 0; }
    if (def === this.player) this.note(def, '손목은 허수 — 머리가 온다!', false);
  }

  queuePoint(att, def, J) {
    const p = this.pending;
    if (p) {
      // 상대도 거의 같은 순간 유효타 → 동시 타격, 둘 다 무효
      if (p.att === def && this.gtime - p.at <= CONFIG.AIUCHI_WINDOW) {
        this.pending = null;
        this.refs.invalid();
        Sound.fx.clash();
        for (const f of this.fighters) this.note(f, '동시 타격 — 무효', false);
      }
      return;
    }
    this.pending = { att, def, J, at: this.gtime };
  }

  updatePending() {
    if (!this.pending || this.gtime - this.pending.at <= CONFIG.AIUCHI_WINDOW) return;
    const p = this.pending;
    this.pending = null;
    if (this.phase === 'fight') this.awardPoint(p.att, p.def, p.J);
  }

  awardPoint(att, def, J) {
    this.phase = 'point';
    this.clearEvents();
    this.outPending = null;   // 장외와 같은 순간의 유효타는 인정 (제11조 2호)
    att.points.push(J.type);
    for (const f of this.fighters) f.buffer = null;
    def.stun(J.type);
    this.hitstop = 0.12;
    this.slow = 0.75;
    this.flash = 0.16;
    this.cam.punch(1.2);
    this.slashAt(def.targetPoint(J.type), att.facing);
    Sound.duck(0.2, 2.2);
    Sound.fx.taiko(undefined, 0.9, 1);
    Sound.fx.applause(undefined, 0.32, 2.2);
    this.refs.raise(this.sideOf(att), J.flags);
    this.say(TARGETS[J.type].name, { dur: 1.9, side: att, big: true });
    this.afterPoint(att, 1.9);
  }

  afterPoint(scorer, wait) {
    const won = scorer.points.length >= CONFIG.POINTS_TO_WIN || this.encho;
    this.after(wait, () => {
      this.refs.lower();
      this.backToLines(1.1, () => {
        if (won) this.finish(scorer);
        else this.begin(this.totalPoints() === 1 ? CALLS.second : CALLS.decider);
      });
    });
  }

  // ── 장외·반칙 ──
  isOut(f) {
    const C = CONFIG.COURT_HALF;
    for (const off of [f.pose.front, f.pose.back]) {
      const x = f.x + off * f.facing;
      if (x - 0.12 > C || x + 0.12 < -C) return true;   // 한 발이 선 밖으로 완전히 나감
    }
    return Math.abs(f.z) - 0.06 > C;
  }

  checkOut(dt) {
    const outs = this.fighters.filter((f) => this.isOut(f));
    const op = this.outPending;
    if (op) {
      for (const f of outs) if (!op.who.includes(f) && op.t > 0.1) op.who.push(f);   // 거의 동시에 나감
      op.t -= dt;
      if (op.t <= 0) {
        this.outPending = null;
        this.foul(op.who);
      }
      return;
    }
    if (outs.length) this.outPending = { who: outs.slice(), t: 0.15 };
  }

  foul(offenders) {
    this.halt();
    const limit = CONFIG.HANSOKU_LIMIT;
    let delay = 1.1;
    for (const f of offenders) {
      this.after(delay, () => {
        f.hansoku++;
        this.refs.point(this.sideOf(f));
        this.say(CALLS.hansoku(f.hansoku), { dur: 1.3, side: f });
        Sound.fx.ka();
        if (f === this.player) this.note(f, '장외 — 반칙', false);
      });
      delay += 1.4;
    }
    this.after(delay, () => {
      this.refs.lower();
      const over = offenders.filter((f) => f.hansoku >= limit);
      if (over.length === 2) {            // 둘이 동시에 두 번째 반칙 — 상쇄
        for (const f of over) f.hansoku -= limit;
        this.refs.invalid();
        this.say(CALLS.cancel, { dur: 1.3 });
        this.after(1.4, () => this.backToLines(0.9, () => this.begin(CALLS.resume)));
      } else if (over.length === 1) {     // 반칙 두 번 — 상대에게 한 판
        const f = over[0];
        f.hansoku -= limit;
        const g = this.other(f);
        this.phase = 'point';
        g.points.push('hansoku');
        this.refs.raise(this.sideOf(g), 1, true);
        Sound.fx.taiko(undefined, 0.8, 1);
        this.afterPoint(g, 1.5);
      } else {
        this.backToLines(0.9, () => this.begin(CALLS.resume));
      }
    });
  }

  // ── 헤어져 (코등이 싸움이 길어짐) ──
  // 코등이 싸움이 시작되면 시계가 감. 치더라도 떨어지지 않고 붙어 있으면 이어서 셈 (예전엔 칠 때마다 처음부터 세서 붙은 채로 수십 초가 가기도 했음).
  // 서로 WAKARE_APART보다 멀리 떨어지거나 옆으로 비켜 줄이 어긋나면 처음부터. 치는 중이거나 판정을 기다리는 중이면 끝난 뒤에 선고
  checkWakare(dt) {
    const L = this.left, R = this.right;
    const gap = Math.abs(R.x - L.x), inLine = Math.abs(R.z - L.z) < CONFIG.BODY_DEPTH;
    const busy = L.state === 'attack' || R.state === 'attack';
    // 가까이 서 있던 시간 — 빈틈 'close'에 씀
    for (const f of this.fighters) f.closeT = gap < 1.05 && inLine && !busy ? f.closeT + dt : 0;
    this.bindT = this.tsubaOn || (this.bindT > 0 && inLine && gap < CONFIG.WAKARE_APART) ? this.bindT + dt : 0;
    if (this.bindT >= CONFIG.WAKARE_TIME && !busy && !this.pending) this.wakare();
  }

  wakare() {
    this.halt(CALLS.wakare);
    this.refs.wakare();
    const C = CONFIG.COURT_HALF;
    const mid = clamp((this.left.x + this.right.x) / 2, -C + 1.8, C - 1.8);
    // 그 자리에서 곧바로 서로 물러나 칼끝이 떨어질 만큼 거리를 두고 중단으로 겨눔 → '계속'
    this.after(0.3, () => this.walkApart(mid, 1.3, 0.9));
    this.after(1.75, () => this.begin(CALLS.resume));
  }

  // ── 시간 ──
  updateClock(dt) {
    if (this.encho) { this.enchoTime += dt; return; }
    this.clock -= dt;
    if (this.clock <= 0) {
      this.clock = 0;
      if (!this.pending) this.timeUp();   // 마지막 순간의 유효타는 먼저 판정
    }
  }

  timeUp() {
    this.halt();
    Sound.fx.bell(undefined, 392, 1.6, 0.28);
    const a = this.left.points.length, b = this.right.points.length;
    this.after(1.3, () => {
      this.refs.lower();
      if (a !== b) {
        const w = a > b ? this.left : this.right;
        this.backToLines(1.0, () => this.finish(w));
      } else if (this.o.draw) {
        this.backToLines(1.0, () => this.finish(null));   // 단체전 — 비김
      } else {
        this.backToLines(1.0, () => {   // 비기면 연장 — 시간 제한 없이 먼저 한 판 (제7조)
          this.encho = true;
          this.begin(CALLS.encho);
        });
      }
    });
  }

  finish(winner) {
    this.phase = 'end';
    this.endAt = this.time;
    this.winner = winner;
    this.clearEvents();
    if (winner) {
      this.refs.win(this.sideOf(winner));
      this.say(CALLS.win, { dur: 2.0, side: winner, big: true });
    } else {
      this.refs.hikiwake();   // 비김 — 주심이 두 깃발을 앞 위에서 엇갈림
      this.say(CALLS.draw, { dur: 2.0, big: true });
    }
    Sound.fx.hyoshigi();
    const home = this.player || (this.o.home === 'L' ? this.left : this.o.home === 'R' ? this.right : null);
    if (home && winner) Sound.jingle(winner === home ? 'win' : 'lose');
    // 개시선에서 존거해 납도 → 대도한 채 천천히 일어나 작게 다섯 걸음 물러남 → 제도로 서로 례
    this.seq([
      [1.6, () => { this.refs.lower(); this.posture('sonkyo'); }],
      [0.7, () => this.motion('noto')],
      [this.motionTime('noto') + 0.15, () => this.motion('rise')],
      [this.motionTime('rise') + 0.2, () => this.walkTo(CONFIG.START_X + 1.9, 0, 1.6)],
      [1.75, () => this.posture('sageto')],
      [0.5, () => this.posture('bow')],
      [1.1, () => this.end()],
    ]);
  }

  end() {
    if (this.done) return;
    this.done = true;
    this.clearEvents();
    if (this.o.onEnd) this.o.onEnd(this.summary());
  }

  forfeit() {
    if (this.done) return;
    this.winner = this.player ? this.other(this.player) : this.right;
    this.forfeited = true;
    this.end();
  }

  /* 온라인 기권 — 기권한 선수 f가 짐. 두 기기가 같은 칸에서 부름 */
  netForfeit(f) {
    if (this.done) return;
    this.winner = this.other(f);
    this.forfeited = true;
    this.end();
  }

  summary() {
    const p = this.player || this.left, o = this.other(p);
    return {
      winner: this.winner,
      draw: !this.winner && !this.forfeited,
      leftPoints: this.left.points.slice(),
      rightPoints: this.right.points.slice(),
      playerWon: this.winner === p,
      forfeited: !!this.forfeited,
      playerPoints: p.points.slice(),
      oppPoints: o.points.slice(),
      encho: this.encho,
    };
  }

  // ── 한 프레임 ──
  update(dt) {
    if (this.paused) return;
    this.forfeitArmed = false;   // 누르는 기권(터치·마우스)은 일시정지 화면에서 두 번 눌러야 함
    this.time += dt;
    // 례·발도와 끝난 뒤 인사 건너뛰기 — 온라인은 두 사람이 모두 눌렀을 때 (online.js가 netSkip을 켬)
    const skip = this.o.net ? this.netSkip : Input.any('Enter', 'Space', 'KeyJ', 'KeyK', 'KeyL') || this.tapped;
    this.tapped = false;
    if (skip && this.phase === 'intro' && this.time > 0.3) {
      if (!this.o.net) for (const k of ['Enter', 'Space', 'KeyJ', 'KeyK', 'KeyL']) Input.consume(k);
      this.skipIntro();
    } else if (skip && this.phase === 'end' && this.time - this.endAt > 1.2) {
      this.end();
      return;
    }
    this.runEvents();
    if (this.done) return;

    let sdt = dt;
    if (this.hitstop > 0) { this.hitstop -= dt; sdt = 0; }
    else if (this.slow > 0) { this.slow -= dt; sdt = dt * 0.35; }
    this.gtime += sdt;

    const fight = this.phase === 'fight';
    if (this.o.net) this.netInputs(fight, sdt);
    else if (this.player && !this.ai.has(this.player)) {
      const pin = Input.player();
      if (sdt === 0) {
        for (const k of ['kote', 'men', 'do', 'tsuki']) if (pin[k]) this.held[k] = true;
        this.player.input = emptyInput();
      } else {
        for (const k of ['kote', 'men', 'do', 'tsuki']) { pin[k] = pin[k] || this.held[k]; this.held[k] = false; }
        this.player.input = fight ? pin : emptyInput();
      }
    }
    for (const [f, ai] of this.ai) {
      if (fight && sdt > 0) ai.update(sdt, this.other(f), this);
      else if (!fight) f.input = emptyInput();
    }

    if (sdt > 0) {
      this.updateWalks(sdt);
      this.left.update(sdt, this.right, this);
      this.right.update(sdt, this.left, this);
      const P = this.player;
      if (P && P.denied) {
        const left = TSUKI.max - P.gauge;
        this.note(P, P.denied === 'stance' ? '찌름은 중단 자세만' : P.denied === 'close' ? '붙어서는 찌를 수 없다' : `찌름 게이지 — ${left}칸 더`, false);
        P.denied = null;
      }
      this.resolveBodies();
      this.updateFacing();
      this.updateTsuba(sdt);
      if (this.phase === 'fight') this.updateClock(sdt);
      if (this.phase === 'fight') this.checkOut(sdt);
      if (this.phase === 'fight') this.checkWakare(sdt);
      this.updatePending();
    }
    this.cam.follow(dt, this.left, this.right, false);
    this.refs.follow(this, false);
    this.refs.update(dt);
    this.updateFx(dt);
  }

  /* 온라인 — 두 선수의 이번 칸 입력(f.netIn). 멈칫하는 동안(hitstop) 누른 치기는 모아 두었다가 다음 칸에 씀 (플레이어와 같게) */
  netInputs(fight, sdt) {
    for (const f of this.fighters) {
      const pin = f.netIn || emptyInput(), held = f.netHeld || (f.netHeld = {});
      if (sdt === 0) {
        for (const k of ['kote', 'men', 'do', 'tsuki']) if (pin[k]) held[k] = true;
        f.input = emptyInput();
      } else {
        for (const k of ['kote', 'men', 'do', 'tsuki']) { pin[k] = pin[k] || held[k]; held[k] = false; }
        f.input = fight ? pin : emptyInput();
      }
      f.netIn = null;
    }
  }

  /* 몸끼리 겹치지 않게 — 옆으로 비켜서 있을수록 덜 부딪히고, 충분히 비켜서 있으면 서로 옆을 지나감(빠져나가기) */
  resolveBodies() {
    const L = this.left, R = this.right, [p0, p1] = CONFIG.BODY_PASS;
    // 친 뒤 빠져나가는 중이면 앞을 막지 않음 — 몸이 겹치면 맞은 쪽을 옆으로 밀어 비키게 함
    const passer = this.fighters.find((f) => f.state === 'attack' && f.attack.pass && f.attack.resolved);
    if (passer) {
      const o = this.other(passer), dzp = Math.abs(passer.z - o.z);
      if (Math.abs(passer.x - o.x) < CONFIG.BODY_MIN_DIST && dzp < p1) o.z -= (Math.sign(passer.z - o.z) || passer.attack.passSide) * (p1 - dzp) * 0.5;
    }
    const dz = Math.abs(R.z - L.z);
    const minD = passer ? 0 : CONFIG.BODY_MIN_DIST * (1 - clamp((dz - p0) / (p1 - p0), 0, 1));
    let gap = (R.x - L.x) * this.order;
    if (gap < 0 && minD <= 0) {   // 지나감 — 서로 자리가 바뀜
      this.order = -this.order;
      gap = -gap;
    }
    if (gap < minD) {
      const push = ((minD - gap) / 2) * this.order;
      L.x -= push;
      R.x += push;
    }
    const lim = CONFIG.COURT_HALF + 1.5;
    for (const f of this.fighters) {
      f.x = clamp(f.x, -lim, lim);
      f.z = clamp(f.z, -lim + 0.5, lim - 0.5);
    }
  }

  /* 상대가 등 뒤로 가면 돌아섬 — 빠져나간 쪽은 다 빠져나간 뒤, 지나쳐진 쪽은 곧바로. 예법 동작 중이나 맞은 직후에는 기다림 */
  updateFacing() {
    for (const f of this.fighters) {
      if (f.turn || f.motion || f.state === 'attack' || f.state === 'stun') continue;
      if ((this.other(f).x - f.x) * f.facing < -0.05) f.startTurn();
    }
  }

  /*
   * 코등이 싸움 — 몸이 붙고(같은 줄에서 TSUBA.enter보다 가까움) 둘 다 마주 보고 겨누고 있으면 저절로 코등이를 맞댐.
   * 둘 다 가만히 있으면 TSUBA.dist까지 다가붙음. 누가 치거나(빼면서 치기) 물러나 멀어지면 풀림
   */
  updateTsuba(dt) {
    const L = this.left, R = this.right, T = CONFIG.TSUBA;
    const gap = Math.abs(R.x - L.x), dz = Math.abs(R.z - L.z);
    const faced = (R.x - L.x) * L.facing > 0 && (L.x - R.x) * R.facing > 0;
    // 막기 중이어도 몸이 붙으면 들어감. 들어갈 때 막기를 내리고, 코등이 싸움 중에 Space를 새로 누르면 막음
    const ready = (f) => (f.state === 'idle' || f.state === 'move') && !f.turn;
    const on = this.phase === 'fight' && faced && dz < CONFIG.BODY_DEPTH && gap < (this.tsubaOn ? T.exit : T.enter) && ready(L) && ready(R);
    if (on && !this.tsubaOn) {
      for (const f of this.fighters) {
        f.guard = null;
        f.counterT = 0;
        f.guardLatch = !!(f.input && f.input.guard);
      }
    }
    if (on && !this.tsubaOn && this.player && !this.ai.has(this.player) && !this.tsubaHint) {
      this.tsubaHint = true;
      this.note(this.player, Touch.on ? '코등이 싸움 — 막대를 뒤로 당기며 치기' : '코등이 싸움 — 뒤로 누르며 치기 · 앞은 밀기', true);
    }
    this.tsubaOn = on;
    for (const f of this.fighters) {
      f.tsuba = on;
      f.tsubaGap = gap;
    }
    if (on && gap > T.dist && Math.abs(L.vx) < 0.2 && Math.abs(R.vx) < 0.2) {
      const m = (Math.min(gap - T.dist, 0.5 * dt) / 2) * this.order;
      L.x += m;
      R.x -= m;
    }
  }

  // ── 연출 ──
  kiai(f, text) {
    this.texts.push({ kind: 'kiai', text, x: f.x + f.facing * 0.1, y: 2.0, z: f.z, t: 0, dur: 0.75 });
  }
  note(f, text, good) {
    this.texts = this.texts.filter((t) => !(t.kind === 'note' && t.f === f));
    this.texts.push({ kind: 'note', f, text, good, x: f.x, y: 2.42, z: f.z, t: 0, dur: 1.4 });
  }
  feedback(f, J) {
    if (J.behind && J.contact !== 'whiff') { this.note(f, '등 뒤 — 칠 곳이 없다', false); return; }
    let text, good = false;
    switch (J.contact) {
      case 'whiff': text = J.dz > 0.4 ? '옆으로 빗나감' : '거리가 멀다'; break;
      case 'jam': text = '너무 가깝다'; break;
      case 'graze': text = '칼끝만 스침'; break;
      case 'deflect': text = J.perfect ? '튕겨났다' : J.parried ? '짧은 칼에 걸림' : J.blocked ? (J.key === 'kaeshi' ? '받혔다' : '막혔다') : '겨눈 칼에 걸림'; break;
      default:
        if (J.flags >= 2 && J.kaeshi) { text = '받아허리!'; good = true; }
        // 손목머리·찌름은 기합(손목머리!·찌름!)과 글자가 겹치지 않게 '— 완벽!/유효'를 붙임
        else if (J.flags >= 2 && J.kotemen) { text = J.flags >= 3 ? '손목머리 — 완벽!' : '손목머리 — 유효'; good = true; }
        else if (J.flags >= 2 && J.type === 'tsuki') { text = J.flags >= 3 ? '찌름 — 완벽!' : '찌름 — 유효'; good = true; }
        else if (J.flags >= 3) { text = '완벽!'; good = true; }
        else if (J.flags === 2) { text = '유효'; good = true; }
        else if (J.al < 0.8) text = '옆으로 어긋남';
        else if (J.ds < 0.9) text = J.err > 0 ? '조금 멀다' : '조금 가깝다';
        else text = '빈틈이 없었다';
    }
    this.note(f, text, good);
  }
  splash(p, n, red, spark) {
    for (let i = 0; i < n; i++) {
      this.inks.push({
        x: p.x, y: p.y, z: p.z + 0.05, vx: rand(-1.6, 1.6), vy: rand(-0.3, 2.2),
        r: rand(0.012, spark ? 0.02 : 0.045), t: 0, dur: rand(0.35, 0.75), red: red || chance(0.2), spark,
      });
    }
  }
  slashAt(p, facing) {
    this.slashes.push({ x: p.x, y: p.y, z: p.z + 0.1, t: 0, dur: 0.95, ang: facing > 0 ? -0.42 : 0.42, seed: randInt(1, 9999) });
    this.splash(p, 18, false);
  }
  updateFx(dt) {
    if (this.callShow) {
      this.callShow.t += dt;
      if (this.callShow.t >= this.callShow.dur) this.callShow = null;
    }
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < t.dur);
    for (const p of this.inks) {
      p.t += dt;
      p.vy -= 7 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.01, p.y + p.vy * dt);
    }
    this.inks = this.inks.filter((p) => p.t < p.dur);
    for (const s of this.slashes) s.t += dt;
    this.slashes = this.slashes.filter((s) => s.t < s.dur);
    this.flash = Math.max(0, this.flash - dt);
    this.markerT = Math.max(0, this.markerT - dt);
    this.introCard = Math.max(0, this.introCard - dt);
  }

  // ── 그리기 ──
  draw(ctx) {
    const cam = this.cam;
    Stage.draw(ctx, cam);
    const items = [];
    this.refs.draw(ctx, cam, this.left.color, this.right.color, items);
    // 허리는 내 왼쪽(상대 오른쪽 허리)으로 베므로, 칼이 왼쪽으로 가 있는 동안에는
    // 오른쪽을 보는 선수(왼쪽이 화면 안쪽)는 상대 몸 뒤로, 왼쪽을 보는 선수(왼쪽이 화면 앞쪽)는 상대 몸 앞으로 그림.
    // 허리 궤적도 칼과 같이 상대 몸 앞뒤로 지나가게 선수와 함께 그림
    for (const f of this.fighters) {
      const o = this.other(f);
      let z = f.z;
      if (f.cutsLeft) z = f.facing > 0 ? Math.min(z, o.z - 0.001) : Math.max(z, o.z + 0.001);
      items.push({ z, draw: () => { drawFighter(ctx, cam, f); if (f.trailDo) drawTrail(ctx, cam, f); } });
    }
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.draw();
    for (const f of this.fighters) if (!f.trailDo) drawTrail(ctx, cam, f);
    this.drawInks(ctx);
    this.drawTexts(ctx);
    this.drawMarker(ctx);
    Stage.vignette(ctx);
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,252,240,${this.flash * 2.2})`;
      ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
    }
    this.drawScoreboard(ctx);
    if (this.o.drawExtra) this.o.drawExtra(ctx, this);
    this.drawGauge(ctx);
    this.drawHelp(ctx);
    Touch.draw(ctx, this);
    this.drawIntroCard(ctx);
    this.drawCall(ctx);
    if (DEBUG) this.drawDebug(ctx);
    if (this.paused) this.drawPause(ctx);
  }

  drawInks(ctx) {
    for (const s of this.slashes) {
      const p = this.cam.project(s.x, s.y, s.z);
      const k = s.t / s.dur;
      const grow = easeOut(clamp(s.t / 0.09, 0, 1));
      const alpha = k < 0.5 ? 0.85 : 0.85 * (1 - (k - 0.5) / 0.5);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(s.ang);
      ctx.scale(Math.max(0.02, grow), 1);
      inkSwipe(ctx, 0, 0, Math.round(2.3 * p.s), Math.round(0.2 * p.s), '#15100c', s.seed, alpha);
      ctx.restore();
    }
    for (const d of this.inks) {
      const p = this.cam.project(d.x, d.y, d.z);
      const a = 1 - d.t / d.dur;
      ctx.fillStyle = d.spark ? `rgba(255,246,220,${a})` : d.red ? `rgba(150,24,16,${a})` : `rgba(20,14,10,${a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1, d.r * p.s), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawTexts(ctx) {
    for (const t of this.texts) {
      const p = this.cam.project(t.x, t.y + t.t * 0.35, t.z);
      const a = t.t < 0.08 ? t.t / 0.08 : 1 - clamp((t.t - t.dur * 0.6) / (t.dur * 0.4), 0, 1);
      const y = Math.max(132, p.y);
      if (t.kind === 'kiai') {
        brushText(ctx, t.text, p.x, y, clamp(32 * p.s / 160, 22, 44), { color: '#fffaf0', stroke: '#1a1410', strokeWidth: 6, alpha: a });
      } else {
        brushText(ctx, t.text, p.x, Math.max(158, p.y), Touch.on ? 27 : 21, { color: '#fffaf0', stroke: t.good ? '#245c2a' : '#7a2418', strokeWidth: 6, alpha: a });
      }
    }
  }

  drawMarker(ctx) {
    const p = this.player;
    if (!p || (this.phase !== 'intro' && this.markerT <= 0)) return;
    const a = this.phase === 'intro' ? 1 : clamp(this.markerT / 0.6, 0, 1);
    const q = this.cam.project(p.x, 2.12, p.z);
    const y = Math.max(150, q.y);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = COLORS.red;
    ctx.beginPath();
    ctx.moveTo(q.x - 9, y - 12);
    ctx.lineTo(q.x + 9, y - 12);
    ctx.lineTo(q.x, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    brushText(ctx, '나', q.x, y - 28, 22, { color: COLORS.red, stroke: '#fffaf0', strokeWidth: 4, alpha: a });
  }

  drawScoreboard(ctx) {
    const cx = CONFIG.W / 2, top = 12, w = 780, h = 94, x0 = cx - w / 2;
    ctx.save();
    const wood = ctx.createLinearGradient(0, top, 0, top + h);
    wood.addColorStop(0, '#6e4527');
    wood.addColorStop(1, '#3f2615');
    ctx.fillStyle = wood;
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    roundRect(ctx, x0, top, w, h, 10);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save();
    roundRect(ctx, x0 + 7, top + 7, w - 14, h - 14, 6);
    ctx.clip();
    paperFill(ctx, x0 + 7, top + 7, w - 14, h - 14);
    ctx.restore();
    ctx.strokeStyle = 'rgba(70,45,22,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 80, top + 15); ctx.lineTo(cx - 80, top + h - 15);
    ctx.moveTo(cx + 80, top + 15); ctx.lineTo(cx + 80, top + h - 15);
    ctx.stroke();
    const t = this.encho ? this.enchoTime : this.clock;
    const sec = this.encho ? Math.floor(t) : Math.ceil(t);
    const str = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const low = !this.encho && this.clock <= 30;
    brushText(ctx, str, cx, top + 40, 38, { color: low ? COLORS.red : COLORS.ink });
    brushText(ctx, this.encho ? (this.o.sudden ? CALLS.daihyo : '연장') : this.label, cx, top + 74, 18, { color: '#5a4630', weight: 'normal' });
    this.drawSide(ctx, this.left, -1, x0, top, w);
    this.drawSide(ctx, this.right, 1, x0, top, w);
    ctx.restore();
  }

  drawSide(ctx, f, dir, x0, top, w) {
    const cx = CONFIG.W / 2;
    const edge = dir < 0 ? x0 + 18 : x0 + w - 18;
    const inward = -dir;
    const C = COLORS[f.color];
    const chipX = dir < 0 ? edge : edge - 14;
    ctx.fillStyle = C.ribbon;
    ctx.fillRect(chipX, top + 17, 14, 60);
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(chipX + 0.5, top + 17.5, 13, 59);
    const nameX = edge + inward * 26;
    const align = dir < 0 ? 'left' : 'right';
    const size = Math.min(28, 176 / Math.max(1, [...f.name].length));
    brushText(ctx, f.name, nameX, top + 38, size, { align });
    const sub = `${C.name}${f.isPlayer ? ' · 나' : ''}${f.aff ? ' · ' + f.aff : ''}`;
    brushText(ctx, sub, nameX, top + 70, 14, { align, weight: 'normal', color: '#5a4630' });
    // 득점 표시 (㉤ 머리 ㉦ 손목 ㉭ 허리 ㉥ 반칙)
    for (let i = 0; i < CONFIG.POINTS_TO_WIN; i++) {
      const px = cx + dir * (112 + i * 44), py = top + 40;
      const m = f.points[i];
      ctx.lineWidth = 2;
      ctx.strokeStyle = m ? COLORS.red : 'rgba(90,70,48,0.25)';
      ctx.beginPath();
      ctx.arc(px, py, 17, 0, Math.PI * 2);
      ctx.stroke();
      if (m) brushText(ctx, TARGETS[m].mark, px, py + 1, 20, { color: COLORS.red });
    }
    // 반칙 ▲
    for (let i = 0; i < f.hansoku; i++) {
      const px = cx + dir * (112 + i * 22), py = top + 74;
      ctx.fillStyle = COLORS.red;
      ctx.beginPath();
      ctx.moveTo(px, py - 8);
      ctx.lineTo(px + 8, py + 6);
      ctx.lineTo(px - 8, py + 6);
      ctx.closePath();
      ctx.fill();
    }
  }

  /* 거리 막대 — 원간·일족일도·근간, 기술마다 완벽한 거리 */
  drawGauge(ctx) {
    if (!this.player || (this.phase !== 'fight' && this.phase !== 'point')) return;
    const p = this.player, o = this.other(p);
    const d = (o.x - p.x) * p.facing, dz = Math.abs(o.z - p.z);
    const x0 = 470, x1 = 850, y = 652, lo = 0.6, hi = 3.4;
    const X = (m) => lerp(x0, x1, (clamp(m, lo, hi) - lo) / (hi - lo));
    ctx.save();
    ctx.fillStyle = 'rgba(22,14,9,0.62)';
    roundRect(ctx, x0 - 90, y - 38, x1 - x0 + 130, 100, 10);
    ctx.fill();
    // 내 자세의 기술 수치 — 상대 자세 때문에 부위가 옮겨 갔으면 그만큼 맞는 거리도 옮김 (상단은 더 멀리서 침)
    const sp = (t) => Object.assign({}, p.spec(t), { ideal: p.spec(t).ideal + o.targetShift(t) });
    const [mlo, mhi] = perfectWindow(sp('men'), false);
    const far = Math.max(2.61, mhi + 0.15);
    const zones = [[lo, mlo, '#3b2f27'], [mlo, mhi, '#a8332a'], [mhi, far, '#6e3b2f'], [far, hi, '#5d554c']];
    for (const [a, b, c] of zones) {
      ctx.fillStyle = c;
      ctx.fillRect(X(a), y - 4, X(b) - X(a), 9);
    }
    // 기술마다 완벽한 거리 — 손목머리는 허수 손목이 닿는 거리(머리만 칠 때보다 멀리서 시작), 찌름은 중단만
    const keys = Touch.on ? { kote: '', men: '', do: '', km: '', tsuki: '' } : { kote: ' J', men: ' K', do: ' L', km: ' J→K', tsuki: ' I' };
    const kmSpec = Object.assign({}, p.kotemenSpec(), { ideal: p.kotemenSpec().ideal + o.targetShift('kote') });
    const rows = [['kote', '손목', sp('kote')], ['men', '머리', sp('men')], ['do', '허리', sp('do')], ['km', '손목머리', kmSpec]];
    if (p.canTsuki) rows.push(['tsuki', '찌름', sp('tsuki')]);
    const rs = 10.5;   // 줄 간격 — 글자 10px가 겹치지 않게
    rows.forEach(([k, name, spec], i) => {
      const yy = y + 13 + i * rs;
      const dimRow = k === 'tsuki' && !p.tsukiReady;
      for (const back of k === 'km' ? [false] : [true, false]) {
        const [a, b] = perfectWindow(spec, back);
        ctx.fillStyle = back ? 'rgba(240,225,190,0.32)' : k === 'tsuki' ? (dimRow ? 'rgba(240,225,190,0.25)' : '#ffb347') : 'rgba(240,225,190,0.85)';
        ctx.fillRect(X(a), yy - 1.5, X(b) - X(a), 3);
      }
      brushText(ctx, name + keys[k], x0 - 10, yy, 10, { align: 'right', color: dimRow ? 'rgba(233,220,192,0.45)' : '#e9dcc0', weight: 'normal' });
    });
    const mx = X(d);
    const off = dz > 0.15;
    ctx.fillStyle = off ? '#e3a23b' : '#fff6e4';
    ctx.beginPath();
    ctx.moveTo(mx, y - 6);
    ctx.lineTo(mx - 7, y - 17);
    ctx.lineTo(mx + 7, y - 17);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(mx - 1, y - 6, 2, 13 + rows.length * rs);
    let label = d < mlo ? '근간 — 빼면서 치기 거리' : d <= mhi ? '일족일도 — 칠 거리' : '원간 — 먼 거리';
    if (off) label = '옆으로 어긋남 — 같은 줄로 맞추기';
    if (p.tsuba) label = '코등이 싸움 — 빼면서 치기 · 밀기';
    brushText(ctx, label, clamp(mx, x0 + 90, x1 - 90), y - 28, Touch.on ? 21 : 14, { color: off ? '#f0b85a' : '#f6ecd8', weight: 'normal' });
    brushText(ctx, '거리', x0 - 62, y + 1, 15, { color: '#cdb994', weight: 'normal' });
    ctx.restore();
    if (p.canTsuki) this.drawTsukiGauge(ctx, p, x0 - 90, y - 38);
  }

  /* 타격 게이지(찌름) — 거리 막대 위 왼쪽. 칸이 다 차면 붉게 빛나며 '찌름 I' */
  drawTsukiGauge(ctx, p, x, yb) {
    const n = TSUKI.max, w = 196, h = 30, y = yb - h - 6, ready = p.tsukiReady;
    ctx.save();
    ctx.fillStyle = ready ? 'rgba(120,24,16,0.78)' : 'rgba(22,14,9,0.62)';
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    if (ready) {
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(this.time * 9);
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 2.5;
      roundRect(ctx, x, y, w, h, 8);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    brushText(ctx, Touch.on ? '찌름' : '찌름 I', x + 12, y + h / 2 + 1, 14, { align: 'left', color: ready ? '#fff1d6' : '#cdb994', weight: 'normal' });
    for (let i = 0; i < n; i++) {
      const cx = x + 86 + i * 22, cy = y + h / 2;
      ctx.fillStyle = i < p.gauge ? (ready ? '#ffcf6e' : '#e9dcc0') : 'rgba(233,220,192,0.18)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx, cy + 7); ctx.lineTo(cx - 7, cy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /* 조작 안내는 일시정지 메뉴의 조작 설명으로 옮김 — 키보드면 오른쪽 아래에 한 줄만 (터치는 오른쪽 위 ‖ 버튼) */
  drawHelp(ctx) {
    if (!this.player || this.ai.has(this.player) || Touch.on) return;
    brushText(ctx, 'Esc 일시정지 · 조작 설명', CONFIG.W - 18, 700, 14, { align: 'right', color: '#e9dcc0', weight: 'normal', alpha: 0.75 });
  }

  drawIntroCard(ctx) {
    if (this.introCard <= 0) return;
    const t = 3.4 - this.introCard;
    const a = Math.min(clamp(t / 0.3, 0, 1), clamp(this.introCard / 0.5, 0, 1));
    const cx = CONFIG.W / 2, cy = 310;
    inkSwipe(ctx, cx, cy, 760, 160, '#15100c', 77, 0.96 * a);   // 뒤쪽 대회 현수막 글씨가 비치지 않게 진하게
    brushText(ctx, this.o.sudden ? CALLS.daihyo : this.label, cx, cy - 30, this.label.length > 6 ? 44 : 56, { color: '#f4ead6', alpha: a });
    const L = this.left, R = this.right;
    const tag = (f) => COLORS[f.color].name + (f.stance !== 'chudan' ? ' · ' + STANCES[f.stance].name : '');
    brushText(ctx, `${L.name} (${tag(L)})   對   ${R.name} (${tag(R)})`, cx, cy + 34, 26, { color: '#f4ead6', alpha: a, weight: 'normal' });
  }

  drawCall(ctx) {
    const c = this.callShow;
    if (!c) return;
    const appear = clamp(c.t / 0.12, 0, 1), fade = clamp((c.dur - c.t) / 0.3, 0, 1);
    const a = Math.min(appear, fade);
    const size = c.big ? 80 : 60;
    const sc = 1 + (1 - easeOut(appear)) * 0.35;
    ctx.save();
    ctx.translate(CONFIG.W / 2, 205);
    ctx.scale(sc, sc);
    ctx.font = font(size, 'bold');
    const tw = ctx.measureText(c.text).width;
    inkSwipe(ctx, 0, 0, Math.round(tw + size * 1.7), Math.round(size * 1.3), '#15100c', [...c.text].length * 31 + 7, 0.9 * a);
    brushText(ctx, c.text, 0, 4, size, { color: '#f6eddb', alpha: a });
    if (c.side) {
      const S = SIDE[c.side.color], sx = tw / 2 + size * 0.95, r = size * 0.32;
      ctx.globalAlpha = a;
      ctx.fillStyle = S.flag;
      ctx.strokeStyle = S.flagEdge;
      ctx.lineWidth = 2;
      roundRect(ctx, sx - r, -r, r * 2, r * 2, 6);
      ctx.fill();
      ctx.stroke();
      brushText(ctx, S.flagName, sx, 3, size * 0.4, { color: c.side.color === 'white' ? COLORS.ink : '#ffffff', alpha: a });
    }
    ctx.restore();
  }

  drawDebug(ctx) {
    const L = this.left, R = this.right, J = this.lastJudge;
    const lines = [
      `phase ${this.phase}  clock ${this.clock.toFixed(1)}  encho ${this.encho}  gtime ${this.gtime.toFixed(1)}`,
      `dist ${(R.x - L.x).toFixed(2)}  dz ${(R.z - L.z).toFixed(2)}`,
      `L ${L.state} ${L.openKey()} x${L.x.toFixed(2)} z${L.z.toFixed(2)} pts ${L.points.join(',')} 반칙${L.hansoku}`,
      `R ${R.state} ${R.openKey()} x${R.x.toFixed(2)} z${R.z.toFixed(2)} pts ${R.points.join(',')} 반칙${R.hansoku}`,
    ];
    for (const [f, ai] of this.ai) lines.push(`${f === L ? 'L' : 'R'} AI ${ai.mode} lv${+ai.lv.toFixed(2)} ${ai.styleName}`);
    if (J) lines.push(`judge ${J.type} ${J.contact} q${J.q.toFixed(2)} flags${J.flags} err${J.err.toFixed(2)} dz${J.dz.toFixed(2)} open${J.open} (${J.key})`);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(8, 116, 600, lines.length * 18 + 10);
    ctx.fillStyle = '#e8ffe8';
    ctx.font = '13px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    lines.forEach((l, i) => ctx.fillText(l, 16, 134 + i * 18));
    ctx.restore();
  }

  /* 일시정지 메뉴 버튼 (그리기와 누르기가 같이 씀). 키보드면 단축키를 함께 적음. 누르는 기권은 두 번 눌러야 함 */
  pauseButtons() {
    const cx = CONFIG.W / 2, cy = CONFIG.H / 2, k = (key) => (Touch.on ? '' : ` (${key})`);
    return [
      { id: 'resume', x: cx - 160, y: cy - 92, w: 320, h: 58, label: '계속하기' + k('Esc'), primary: true, size: 28 },
      { id: 'manual', x: cx - 160, y: cy - 22, w: 320, h: 50, label: '조작 설명' + k('H'), size: 22 },
      { id: 'forfeit', x: cx - 160, y: cy + 38, w: 320, h: 48, label: (this.forfeitArmed ? '한 번 더 누르면 기권' : '기권하고 처음으로') + k('Q'), size: 21, active: true },
      { id: 'sound', x: cx - 160, y: cy + 96, w: 320, h: 44, label: (Sound.muted ? '소리 켜기' : '소리 끄기') + k('M'), size: 20 },
    ];
  }

  drawPause(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(14,9,5,0.62)';
    ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
    const cx = CONFIG.W / 2, cy = CONFIG.H / 2;
    ctx.save();
    roundRect(ctx, cx - 260, cy - 190, 520, 360, 14);
    ctx.clip();
    paperFill(ctx, cx - 260, cy - 190, 520, 360);
    ctx.restore();
    brushText(ctx, '일시정지', cx, cy - 136, 52);
    for (const b of this.pauseButtons()) drawButton(ctx, b, hitBtn(b, Game.mouse.x, Game.mouse.y));
    ctx.restore();
  }
}
