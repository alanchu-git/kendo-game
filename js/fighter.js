'use strict';
/* 선수 — 자세(포즈), 발놀림, 공격(머리·손목·허리) */

/*
 * 자세: 선수 기준 미터 좌표 (x: 앞쪽 +, y: 위쪽 +, 발 사이 바닥이 원점)
 *  hipY 엉덩이 높이, lean 상체 숙임(앞 +), head 고개, front/back 앞발·뒷발 x, heel 뒤꿈치 들림
 *  lhx·lhy 왼손(칼자루 끝을 쥔 손) 위치, sword 죽도 각도(라디안, 앞 수평 0, 위 +)
 *  grip 칼자루 끝에서 왼손까지, free 오른손을 칼에서 뗀 정도, rhx·rhy 뗀 오른손 위치
 */
const BASE_POSE = {
  hipX: 0, hipY: 0.93, lean: 0.03, head: 0, front: 0.21, back: -0.17, heel: 0.55, heelF: 0,
  lhx: 0.30, lhy: 1.05, sword: 0.30, grip: 0.04, free: 0, rhx: 0.06, rhy: 0.97,
};
const POSE_KEYS = Object.keys(BASE_POSE);
const mkPose = (o) => Object.assign({}, BASE_POSE, o);

const POSES = {
  chudan:  mkPose({}),                                                                                      // 중단 겨눔
  koteUp:  mkPose({ lean: 0.01, front: 0.25, lhx: 0.24, lhy: 1.34, sword: 1.05 }),
  koteHit: mkPose({ hipY: 0.90, lean: 0.12, head: 0.04, front: 0.42, back: -0.12, heel: 0.9, lhx: 0.40, lhy: 1.24, sword: -0.12 }),
  menUp:   mkPose({ hipY: 0.94, lean: -0.02, head: -0.04, front: 0.26, back: -0.15, heel: 0.6, lhx: 0.11, lhy: 1.76, sword: 1.85 }),
  menHit:  mkPose({ hipY: 0.90, lean: 0.14, head: 0.05, front: 0.48, back: -0.12, heel: 0.95, lhx: 0.46, lhy: 1.46, sword: 0.28 }),
  doUp:    mkPose({ hipY: 0.94, lean: -0.02, front: 0.26, back: -0.15, heel: 0.6, lhx: 0.14, lhy: 1.78, sword: 2.05 }),
  doHit:   mkPose({ hipY: 0.88, lean: 0.16, head: 0.05, front: 0.45, back: -0.14, heel: 0.9, lhx: 0.34, lhy: 1.17, sword: -0.08 }),
  sageto:  mkPose({ hipY: 0.95, lean: 0, front: 0.07, back: -0.07, heel: 0, lhx: 0.02, lhy: 0.98, sword: -0.75, grip: 0.27, free: 1, rhx: 0.06, rhy: 0.95 }), // 칼을 내려 든 자세
  bow:     mkPose({ hipY: 0.95, lean: 0.36, head: 0.14, front: 0.07, back: -0.07, heel: 0, lhx: 0.12, lhy: 0.99, sword: -0.75, grip: 0.27, free: 1, rhx: 0.16, rhy: 0.96 }), // 례
  sonkyo:  mkPose({ hipY: 0.52, lean: 0.03, front: 0.14, back: -0.02, heel: 1, heelF: 1, lhx: 0.30, lhy: 0.80, sword: 0.32 }), // 존거
  hitMen:  mkPose({ lean: -0.10, head: -0.30, lhx: 0.26, lhy: 1.14, sword: 0.50 }),
  hitBody: mkPose({ lean: 0.14, head: 0.12, lhx: 0.26, lhy: 1.02, sword: 0.12 }),
  hitKote: mkPose({ lean: 0.02, head: 0.02, lhx: 0.20, lhy: 0.98, sword: 0.05 }),
  guardMen:  mkPose({ lean: -0.03, head: -0.04, lhx: 0.20, lhy: 1.58, sword: 0.42 }),   // 칼을 들어 머리를 막음
  guardKote: mkPose({ lean: 0.0, lhx: 0.17, lhy: 1.0, sword: 0.62 }),                    // 손을 당기고 칼끝을 세움
  guardDo:   mkPose({ lean: 0.04, lhx: 0.30, lhy: 1.02, sword: -0.62 }),                 // 칼끝을 내려 허리를 막음
};
const GUARD_POSE = { men: 'guardMen', kote: 'guardKote', do: 'guardDo' };

function lerpPose(a, b, t, out = {}) {
  for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

let ATTACK_SEQ = 0;

class Fighter {
  constructor(o) {
    this.name = o.name;
    this.color = o.color;              // 'white' | 'blue'
    this.isPlayer = !!o.isPlayer;
    this.look = o.look || LOOKS.player;
    this.speedMul = o.speedMul || 1;
    this.x = 0; this.z = 0; this.vx = 0; this.vz = 0;
    this.facing = 1;
    this.state = 'idle';               // idle | move | attack | stun | scripted
    this.attack = null;
    this.attackId = 0;
    this.buffer = null;
    this.input = emptyInput();
    this.pose = mkPose({});
    this.scriptPose = null;
    this.walkPhase = 0;
    this.breath = Math.random() * 6;
    this.ribbon = Math.random() * 6;
    this.trail = [];
    this.points = [];
    this.hansoku = 0;
    this.stunT = 0;
    this.stunPose = null;
    this.closeT = 0;
    this.guard = null;                 // NPC의 막기 { type, t, dur }
  }

  get actionable() { return this.state === 'idle' || this.state === 'move'; }

  place(x, z, facing) {
    this.x = x; this.z = z; this.vx = 0; this.vz = 0;
    if (facing) this.facing = facing;
    this.attack = null;
    this.buffer = null;
    this.trail.length = 0;
    this.stunT = 0;
    if (this.state !== 'scripted') this.state = 'idle';
  }

  setScripted(on, pose) {
    this.state = on ? 'scripted' : 'idle';
    this.scriptPose = on ? (pose || 'chudan') : null;
    this.attack = null;
    this.buffer = null;
    this.vx = 0; this.vz = 0;
  }

  stun(type) {
    this.state = 'stun';
    this.stunT = 0.45;
    this.stunPose = POSES[type === 'men' ? 'hitMen' : type === 'kote' ? 'hitKote' : 'hitBody'];
    this.attack = null;
    this.buffer = null;
  }

  /* 맞는 쪽 입장에서 지금 무엇을 하고 있었나 → OPENNESS 표의 열쇠 */
  openKey() {
    if (this.state === 'attack') {
      const a = this.attack, A = ATTACKS[a.type];
      if (a.t < A.startup) return 'su_' + a.type;
      if (a.t <= A.impact + 0.03) return 'act_' + a.type;
      return 'recover';
    }
    if (this.state === 'stun') return 'stun';
    if (this.state === 'scripted') return 'idle';
    if (this.guard && this.guard.t >= 0.05) return 'guard_' + this.guard.type;
    const sp = Math.hypot(this.vx, this.vz);
    if (sp < 0.4) return this.closeT > 0.2 ? 'close' : 'idle';
    if (Math.abs(this.vz) > Math.abs(this.vx) * 1.2) return 'side';
    return this.vx * this.facing > 0 ? 'fwd' : 'back';
  }

  /* 이 선수의 타격 부위가 있는 곳 (세계 좌표) */
  targetPoint(type) {
    const f = this.facing;
    if (type === 'men') return { x: this.x + f * 0.05, y: 1.72, z: this.z };
    if (type === 'kote') return { x: this.x + f * 0.47, y: 1.10, z: this.z };
    return { x: this.x + f * 0.08, y: 1.13, z: this.z };
  }

  update(dt, opp, match) {
    this.breath += dt;
    this.ribbon += dt * (1.5 + Math.abs(this.vx) * 2);
    const inp = this.input;
    if (this.guard) {
      this.guard.t += dt;
      if (this.guard.t >= this.guard.dur || !this.actionable) this.guard = null;
    }
    switch (this.state) {
      case 'attack':
        this.updateAttack(dt, opp, match);
        break;
      case 'stun':
        this.stunT -= dt;
        this.vx *= 0.88; this.vz *= 0.88;
        this.x += this.vx * dt; this.z += this.vz * dt;
        if (this.stunT <= 0) this.state = 'idle';
        break;
      case 'scripted':
        break;
      default:
        this.updateMove(dt, inp);
        this.x += this.vx * dt;
        this.z += this.vz * dt;
    }
    if (this.state !== 'scripted' && this.state !== 'stun') {
      const type = inp.kote ? 'kote' : inp.men ? 'men' : inp.do ? 'do' : null;
      if (type) {
        if (this.actionable) this.startAttack(type, opp, inp);
        else this.buffer = { type, t: 0.15 };
      } else if (this.buffer) {
        this.buffer.t -= dt;
        if (this.buffer.t <= 0) this.buffer = null;
        else if (this.actionable) {
          const b = this.buffer.type;
          this.buffer = null;
          this.startAttack(b, opp, inp);
        }
      }
    }
    this.updatePose(dt, opp);
    this.updateTrail(dt);
  }

  updateMove(dt, inp) {
    const M = CONFIG.MOVE;
    const ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    const az = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    const both = ax !== 0 && az !== 0 ? 0.85 : 1;
    const tvx = ax * (ax * this.facing > 0 ? M.fwd : M.back) * this.speedMul * both;
    const tvz = az * M.side * this.speedMul * both;
    this.vx = approach(this.vx, tvx, (Math.abs(tvx) > Math.abs(this.vx) ? M.accel : M.decel) * dt);
    this.vz = approach(this.vz, tvz, (Math.abs(tvz) > Math.abs(this.vz) ? M.accel : M.decel) * dt);
    this.state = Math.abs(this.vx) + Math.abs(this.vz) > 0.05 ? 'move' : 'idle';
  }

  startAttack(type, opp, inp) {
    const f = this.facing;
    const back = f > 0 ? inp.left && !inp.right : inp.right && !inp.left;   // 뒤로 누르고 치면 빼면서 치기
    const side = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    this.attack = {
      type, t: 0, id: ++ATTACK_SEQ, back, side,
      locked: false, L: 0, x0: this.x, z0: this.z, ox0: opp.x, lz: 0,
      resolved: false, result: null, extra: 0, deflected: false,
      from: Object.assign({}, this.pose), swung: false, xi: this.x, zi: this.z, aim: null,
    };
    this.attackId = this.attack.id;
    this.state = 'attack';
    this.vx = 0; this.vz = 0;
    this.buffer = null;
  }

  updateAttack(dt, opp, match) {
    const a = this.attack, A = ATTACKS[a.type], f = this.facing;
    a.t += dt;
    if (!a.swung && a.t >= A.startup * 0.6) { a.swung = true; Sound.fx.swing(); }
    // 발구름 거리 결정 — 상대와의 거리에 맞춰 adj 범위 안에서 자동 보정
    if (!a.locked && a.t >= A.lungeStart) {
      a.locked = true;
      const need = (opp.x - this.x) * f - A.ideal;
      const base = a.back ? A.hiki : A.lunge;
      a.L = clamp(need, base - A.adj, base + A.adj);
      a.x0 = this.x; a.z0 = this.z; a.ox0 = opp.x;
      a.lz = a.side * (a.type === 'do' ? 0.32 : 0.24);
    }
    if (a.locked && !a.resolved) {
      const p = clamp((a.t - A.lungeStart) / (A.impact - A.lungeStart), 0, 1);
      const base = a.back ? A.hiki : A.lunge;
      const track = (opp.x - a.ox0) * f * 0.35;   // 상대가 움직이면 조금만 따라감
      const L = clamp(a.L + track, base - A.adj - 0.1, base + A.adj + 0.1);
      const e = easeOut(p);
      this.x = a.x0 + f * L * e;
      this.z = a.z0 + a.lz * e;
    }
    if (!a.resolved && a.t >= A.impact) {
      a.resolved = true;
      a.xi = this.x; a.zi = this.z;
      match.onImpact(this, opp);
    }
    // 잔심 — 친 뒤 앞으로(빼면서 치기는 뒤로) 빠져나감
    if (a.resolved) {
      const span = Math.max(0.05, (A.total - A.impact) * 0.75);
      const q = easeOut(clamp((a.t - A.impact) / span, 0, 1));
      let follow = a.back ? -0.5 : A.follow;
      if (a.deflected || (a.result && a.result.contact === 'jam')) follow *= 0.25;
      const passZ = a.type === 'do' && !a.back ? (a.side || -f) * 0.45 : 0;
      this.x = a.xi + f * follow * q;
      this.z = a.zi + passZ * q;
    }
    if (a.t >= A.total + a.extra) {
      this.state = 'idle';
      this.attack = null;
    }
  }

  updatePose(dt, opp) {
    if (this.state === 'attack') { this.pose = this.attackPose(opp); return; }
    let target, k = 0.3;
    if (this.state === 'stun') { target = this.stunPose; k = 0.4; }
    else if (this.scriptPose) { target = POSES[this.scriptPose]; k = 0.1; }
    else if (this.guard) { target = POSES[GUARD_POSE[this.guard.type]]; k = 0.5; }
    else target = POSES.chudan;
    const P = Object.assign({}, target);
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 0.06 && this.state !== 'stun') {
      this.walkPhase += dt * (5 + sp * 3.5);
      const amt = clamp(sp / 1.6, 0.3, 1);
      const s1 = Math.sin(this.walkPhase), s2 = Math.sin(this.walkPhase - 1.3);
      const lateral = Math.abs(this.vz) > Math.abs(this.vx);
      P.front += (lateral ? 0.015 : 0.055) * s1 * amt;
      P.back += (lateral ? 0.015 : 0.055) * s2 * amt;
      P.hipY -= 0.012 * Math.abs(s1) * amt;
      P.heel = clamp(P.heel + 0.25 * s2 * amt, 0, 1);
    }
    if (target === POSES.chudan) {   // 칼끝이 살아 있게 — 미세한 움직임
      P.sword += 0.022 * Math.sin(this.breath * 2.2);
      P.lhy += 0.005 * Math.sin(this.breath * 2.2 + 0.6);
    }
    lerpPose(this.pose, P, 1 - Math.pow(1 - k, dt * 60), this.pose);
  }

  attackPose(opp) {
    const a = this.attack, A = ATTACKS[a.type];
    const up = POSES[a.type + 'Up'];
    const hit = this.aimHit(a, opp);
    let P;
    if (a.t < A.startup) P = lerpPose(a.from, up, easeOut(a.t / A.startup));
    else if (a.t < A.impact) P = lerpPose(up, hit, easeIn((a.t - A.startup) / (A.impact - A.startup)));
    else if (a.t < A.impact + 0.08) P = Object.assign({}, hit);
    else {
      const span = Math.max(0.05, A.total + a.extra - A.impact - 0.08);
      P = lerpPose(hit, POSES.chudan, easeInOut(clamp((a.t - A.impact - 0.08) / span, 0, 1)));
    }
    if (a.deflected && a.t > A.impact) {   // 막혀서 칼이 튕김
      const q = Math.sin(clamp((a.t - A.impact) / 0.3, 0, 1) * Math.PI);
      P.sword += q * 0.55;
      P.lhy += q * 0.06;
    }
    if (a.back) { P.lean -= 0.1; P.front -= 0.12; P.back -= 0.08; }
    return P;
  }

  /* 치는 순간 죽도가 실제 부위에 닿아 보이도록 각도를 맞춤 */
  aimHit(a, opp) {
    if (a.resolved && a.aim) return a.aim;
    const base = POSES[a.type + 'Hit'];
    const d = (opp.x - this.x) * this.facing;
    let tx, ty;
    if (a.type === 'men') { tx = d - 0.05; ty = 1.74; }
    else if (a.type === 'kote') { tx = d - 0.47; ty = 1.10; }
    else { tx = d - 0.07; ty = 1.13; }
    const px = base.lhx - Math.cos(base.sword) * base.grip;
    const py = base.lhy - Math.sin(base.sword) * base.grip;
    const ang = clamp(Math.atan2(ty - py, tx - px), base.sword - 0.4, base.sword + 0.4);
    a.aim = Object.assign({}, base, { sword: ang });
    return a.aim;
  }

  updateTrail(dt) {
    for (const p of this.trail) p.age += dt;
    while (this.trail.length && this.trail[0].age > 0.1) this.trail.shift();
    if (this.state !== 'attack') return;
    const a = this.attack, A = ATTACKS[a.type];
    if (a.t < A.startup * 0.7 || a.t > A.impact + 0.05) return;
    const J = solvePose(this.pose), f = this.facing;
    this.trail.push({
      age: 0,
      tx: this.x + J.tip.x * f, ty: J.tip.y,
      mx: this.x + (J.pommel.x + J.dir.x * 0.6) * f, my: J.pommel.y + J.dir.y * 0.6,
      z: this.z,
    });
  }
}
