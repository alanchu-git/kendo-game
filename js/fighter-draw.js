'use strict';
/* 선수 그리기 — 옆모습. 하카마·도복, 호구(면·갑·갑상·호완·갑상), 죽도, 표식 끈
 *  호면을 벗은 모습(menOff — 맨머리·맨손), 칼 없이(noSword), 메달(medal), 손에 든 상장·트로피(holding) — 단체전 례·시상식 */

const BODY = { upper: 0.30, fore: 0.30, thigh: 0.47, shin: 0.47 };
/* 죽도 — 길이·자루 끝·끝 가죽 시작·중간 끈·마디 위치 (칼자루 끝에서 m), 코등이 반지름, 굵기 배수
   SHORT는 이도류의 짧은 칼 (대한검도회 규정 62cm 이하) */
const SHINAI = { len: 1.18, tsuka: 0.268, saki: 1.125, naka: 0.86, nodes: [0.52, 0.78], tsuba: 0.046, w: 1 };
const SHORT = { len: 0.62, tsuka: 0.17, saki: 0.575, naka: 0.45, nodes: [0.33], tsuba: 0.036, w: 0.9 };

/* 두 마디 역운동학 — 팔꿈치·무릎 위치. bend +1 반시계(무릎 앞), -1 시계(팔꿈치 아래) */
function ik(a, b, l1, l2, bend) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const ang = Math.atan2(dy, dx) + bend * Math.acos(cos);
  return { x: a.x + Math.cos(ang) * l1, y: a.y + Math.sin(ang) * l1 };
}

/* 자세 → 관절 좌표 (선수 기준: 앞 +x, 위 +y, 단위 m) */
function solvePose(P, facing = 1) {
  const sl = Math.sin(P.lean), cl = Math.cos(P.lean);
  const hip = { x: P.hipX, y: P.hipY };
  const shoulder = { x: hip.x + sl * 0.47, y: hip.y + cl * 0.47 };
  const neck = { x: hip.x + sl * 0.55, y: hip.y + cl * 0.55 };
  const headAng = P.lean + P.head;
  const head = { x: neck.x + Math.sin(headAng) * 0.13, y: neck.y + Math.cos(headAng) * 0.13 };
  // 칼을 옆으로 돌리면(yaw) 옆모습에서는 그만큼 짧아 보이고, 카메라가 살짝 내려다보므로 카메라 쪽으로 올수록 조금 아래로 보임
  // yaw는 선수의 오른쪽이 + — 오른쪽을 보는 선수는 오른쪽이 카메라 쪽, 왼쪽을 보는 선수는 카메라 반대쪽
  const yaw = (P.yaw || 0) * facing, cs = Math.cos(P.sword);
  const dir = { x: cs * Math.cos(yaw), y: Math.sin(P.sword) - YAW_DROP * Math.sin(yaw) * cs };
  // lhx·lhy는 칼에서 손이 쥐는 자리. lfree면 그 손은 칼에서 떨어져 lfx·lfy로 감 (발도·납도 때 허리에 남는 왼손 등)
  const hold = { x: P.lhx, y: P.lhy };
  const pommel = { x: hold.x - dir.x * P.grip, y: hold.y - dir.y * P.grip };
  const lf = P.lfree || 0;
  const lh = lf ? { x: lerp(hold.x, P.lfx, lf), y: lerp(hold.y, P.lfy, lf) } : hold;
  const along = (t) => ({ x: pommel.x + dir.x * t, y: pommel.y + dir.y * t });
  const rhGrip = along(0.215);
  const rh = { x: lerp(rhGrip.x, P.rhx, P.free), y: lerp(rhGrip.y, P.rhy, P.free) };
  const hipF = { x: hip.x + 0.03, y: hip.y }, hipB = { x: hip.x - 0.03, y: hip.y };
  const fAnkle = { x: P.front, y: 0.075 + P.heelF * 0.08 };
  const bAnkle = { x: P.back, y: 0.075 + P.heel * 0.08 };
  // 이도류 짧은 칼 — 왼손(rh 자리)이 자루 끝에서 grip2만큼 떨어진 곳을 쥠 (겨눌 때는 자루 끝 가까이, 허리에 찰 때는 코등이 밑)
  const dir2 = { x: Math.cos(P.s2), y: Math.sin(P.s2) };
  const g2 = P.grip2 == null ? 0.05 : P.grip2;
  const pommel2 = { x: rh.x - dir2.x * g2, y: rh.y - dir2.y * g2 };
  return {
    hip, shoulder, neck, head, headAng, lean: P.lean, dir, pommel, lh, rh, dir2, pommel2,
    tsuba: along(SHINAI.tsuka), tip: along(SHINAI.len),
    lElbow: ik(shoulder, lh, BODY.upper, BODY.fore, -1),
    rElbow: ik(shoulder, rh, BODY.upper, BODY.fore, -1),
    hipF, hipB, fAnkle, bAnkle,
    fKnee: ik(hipF, fAnkle, BODY.thigh, BODY.shin, 1),
    bKnee: ik(hipB, bAnkle, BODY.thigh, BODY.shin, 1),
    heel: P.heel, heelF: P.heelF,
  };
}

const FighterArt = (() => {
  const TAU = Math.PI * 2;
  const unit = (dx, dy) => { const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
  function shape(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  }
  function seg(ctx, a, b) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }

  /* 맨발 — 뒤꿈치를 든 정도 h (0~1) */
  function foot(ctx, ankle, h, far) {
    const ax = ankle.x;
    ctx.fillStyle = far ? COLORS.skinShade : COLORS.skin;
    ctx.beginPath();
    ctx.moveTo(ax - 0.065, 0.02 + h * 0.085);
    ctx.quadraticCurveTo(ax - 0.075, 0.07 + h * 0.07, ax - 0.03, 0.09 + h * 0.06);
    ctx.lineTo(ax + 0.05, 0.075 + h * 0.04);
    ctx.quadraticCurveTo(ax + 0.15, 0.05, ax + 0.205, 0.022);
    ctx.quadraticCurveTo(ax + 0.218, 0.0, ax + 0.18, 0.0);
    ctx.lineTo(ax + 0.10, 0.0);
    ctx.quadraticCurveTo(ax + 0.02, 0.01 + h * 0.05, ax - 0.065, 0.02 + h * 0.085);
    ctx.closePath();
    ctx.fill();
  }

  /* 하카마 한쪽 다리 — 넉넉하게 퍼지는 바지 */
  function hakama(ctx, hip, knee, ankle, C, far) {
    const t = unit(knee.x - hip.x, knee.y - hip.y);
    const s = unit(ankle.x - knee.x, ankle.y - knee.y);
    const nt = { x: -t.y, y: t.x }, ns = { x: -s.y, y: s.x };
    const kn = unit(nt.x + ns.x, nt.y + ns.y);
    const hemY = Math.max(0.045, ankle.y - 0.035);
    const topF = { x: hip.x + 0.15, y: hip.y + 0.10 }, topB = { x: hip.x - 0.17, y: hip.y + 0.12 };
    const hemF = { x: ankle.x + ns.x * 0.19, y: hemY }, hemB = { x: ankle.x - ns.x * 0.21, y: hemY - 0.01 };
    ctx.fillStyle = far ? C.shade : C.dogi;
    ctx.beginPath();
    ctx.moveTo(topF.x, topF.y);
    ctx.quadraticCurveTo(knee.x + kn.x * 0.21, knee.y + kn.y * 0.21, hemF.x, hemF.y);
    ctx.lineTo(hemB.x, hemB.y);
    ctx.quadraticCurveTo(knee.x - kn.x * 0.2, knee.y - kn.y * 0.2, topB.x, topB.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = far ? C.dark : C.pleat;
    ctx.lineWidth = 0.008;
    ctx.stroke();
    // 주름
    ctx.globalAlpha = 0.6;
    for (const u of [0.3, 0.62]) {
      const a = { x: lerp(topF.x, topB.x, u), y: lerp(topF.y, topB.y, u) };
      const m = { x: knee.x + kn.x * lerp(0.17, -0.16, u), y: knee.y + kn.y * lerp(0.17, -0.16, u) };
      const b = { x: lerp(hemF.x, hemB.x, u), y: hemY - 0.004 };
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(m.x, m.y, b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function leg(ctx, hip, knee, ankle, heel, C, far) {
    foot(ctx, ankle, heel, far);
    hakama(ctx, hip, knee, ankle, C, far);
  }

  /* 도복 소매 (위팔) */
  function sleeve(ctx, shoulder, elbow, C, far) {
    ctx.strokeStyle = far ? C.shade : C.dogi;
    ctx.lineWidth = 0.118;
    seg(ctx, shoulder, elbow);
    ctx.strokeStyle = far ? C.dark : C.pleat;
    ctx.lineWidth = 0.008;
    const v = unit(elbow.x - shoulder.x, elbow.y - shoulder.y);
    const n = { x: -v.y, y: v.x };
    ctx.globalAlpha = 0.6;
    seg(ctx, { x: shoulder.x + n.x * 0.045, y: shoulder.y + n.y * 0.045 }, { x: elbow.x + n.x * 0.05 - v.x * 0.02, y: elbow.y + n.y * 0.05 - v.y * 0.02 });
    ctx.globalAlpha = 1;
  }

  /* 호완(고테) — 팔뚝 통과 주먹 */
  function kote(ctx, elbow, hand, far) {
    const bogu = far ? COLORS.boguDark : COLORS.bogu;
    const v = unit(hand.x - elbow.x, hand.y - elbow.y);
    const n = { x: -v.y, y: v.x };
    const e0 = { x: elbow.x - v.x * 0.03, y: elbow.y - v.y * 0.03 };
    const w0 = { x: hand.x - v.x * 0.05, y: hand.y - v.y * 0.05 };
    ctx.fillStyle = bogu;
    shape(ctx, [
      { x: e0.x + n.x * 0.07, y: e0.y + n.y * 0.07 }, { x: w0.x + n.x * 0.048, y: w0.y + n.y * 0.048 },
      { x: w0.x - n.x * 0.048, y: w0.y - n.y * 0.048 }, { x: e0.x - n.x * 0.07, y: e0.y - n.y * 0.07 },
    ]);
    ctx.fill();
    // 팔뚝 누빔 선
    ctx.strokeStyle = far ? 'rgba(86,100,143,0.35)' : COLORS.stitch;
    ctx.lineWidth = 0.005;
    for (const k of [0.3, 0.55]) {
      const p = { x: lerp(e0.x, w0.x, k), y: lerp(e0.y, w0.y, k) }, r = lerp(0.066, 0.05, k);
      seg(ctx, { x: p.x + n.x * r, y: p.y + n.y * r }, { x: p.x - n.x * r, y: p.y - n.y * r });
    }
    // 통 끝(팔꿈치 쪽) 테두리
    ctx.strokeStyle = far ? '#2a3350' : COLORS.boguLight;
    ctx.lineWidth = 0.02;
    seg(ctx, { x: e0.x + n.x * 0.07, y: e0.y + n.y * 0.07 }, { x: e0.x - n.x * 0.07, y: e0.y - n.y * 0.07 });
    // 주먹
    const ang = Math.atan2(v.y, v.x);
    ctx.fillStyle = bogu;
    ctx.beginPath();
    ctx.ellipse(hand.x + v.x * 0.01, hand.y + v.y * 0.01, 0.078, 0.064, ang, 0, TAU);
    ctx.fill();
    // 손바닥 가죽과 손목 이음
    ctx.fillStyle = far ? '#55301f' : COLORS.leather;
    ctx.beginPath();
    ctx.ellipse(hand.x + v.x * 0.012 - n.x * 0.03, hand.y + v.y * 0.012 - n.y * 0.03, 0.05, 0.026, ang, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = far ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 0.01;
    ctx.beginPath();
    ctx.ellipse(hand.x + v.x * 0.01, hand.y + v.y * 0.01, 0.06, 0.045, ang, Math.PI * 0.15, Math.PI * 0.75);
    ctx.stroke();
  }

  /* 갑상(타레) — 허리에서 늘어지는 덮개 */
  function tare(ctx, J) {
    ctx.save();
    ctx.rotate(J.lean * 0.6);   // 몸통 틀에서 일부 되돌려 아래로 늘어지게
    ctx.fillStyle = COLORS.bogu;
    shape(ctx, [{ x: -0.16, y: -0.015 }, { x: 0.155, y: -0.015 }, { x: 0.155, y: 0.075 }, { x: -0.16, y: 0.08 }]);
    ctx.fill();
    ctx.strokeStyle = COLORS.stitch;
    ctx.lineWidth = 0.005;
    ctx.setLineDash([0.012, 0.008]);
    seg(ctx, { x: -0.15, y: 0.015 }, { x: 0.15, y: 0.015 });
    seg(ctx, { x: -0.15, y: 0.048 }, { x: 0.15, y: 0.048 });
    ctx.setLineDash([]);
    const thigh = Math.atan2(J.fKnee.x - J.hip.x, J.hip.y - J.fKnee.y);
    const flap = (x0, x1, rot) => {
      ctx.save();
      ctx.translate(x0, -0.015);
      ctx.rotate(rot);
      const w = x1 - x0;
      ctx.fillStyle = COLORS.bogu;
      shape(ctx, [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w + 0.02, y: -0.29 }, { x: 0.005, y: -0.3 }]);
      ctx.fill();
      ctx.strokeStyle = COLORS.boguDark;
      ctx.lineWidth = 0.006;
      ctx.stroke();
      ctx.strokeStyle = COLORS.stitch;
      ctx.lineWidth = 0.004;
      ctx.globalAlpha = 0.7;
      for (let y = -0.04; y > -0.25; y -= 0.035) seg(ctx, { x: 0.012, y }, { x: w + 0.004 + (-y) * 0.06, y });
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.leather;
      shape(ctx, [{ x: 0.004, y: -0.28 }, { x: w + 0.019, y: -0.272 }, { x: w + 0.02, y: -0.29 }, { x: 0.005, y: -0.3 }]);
      ctx.fill();
      ctx.restore();
    };
    flap(-0.10, 0.06, 0);
    flap(0.055, 0.165, clamp(thigh * 0.6, -0.1, 0.55));
    ctx.restore();
  }

  /* 몸통 — 도복 상의, 하카마 허리판, 갑상, 갑, 갑의 가슴 부분 */
  function torso(ctx, J, C, look) {
    ctx.save();
    ctx.translate(J.hip.x, J.hip.y);
    ctx.rotate(-J.lean);
    // 도복 상의
    ctx.fillStyle = C.dogi;
    ctx.beginPath();
    ctx.moveTo(-0.15, 0.0);
    ctx.bezierCurveTo(-0.195, 0.18, -0.175, 0.36, -0.12, 0.47);
    ctx.quadraticCurveTo(-0.06, 0.535, 0.02, 0.53);
    ctx.quadraticCurveTo(0.1, 0.5, 0.12, 0.4);
    ctx.lineTo(0.12, 0.0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.shade;
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(-0.135, 0.08);
    ctx.quadraticCurveTo(-0.155, 0.25, -0.11, 0.4);
    ctx.stroke();
    // 하카마 허리판 (등 뒤)
    ctx.fillStyle = C.dogi;
    shape(ctx, [{ x: -0.205, y: -0.06 }, { x: -0.12, y: -0.06 }, { x: -0.11, y: 0.14 }, { x: -0.19, y: 0.13 }]);
    ctx.fill();
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 0.007;
    ctx.stroke();
    tare(ctx, J);
    // 갑(도) — 옻칠 광택
    const gd = ctx.createLinearGradient(-0.08, 0, 0.23, 0);
    gd.addColorStop(0, look.doMid);
    gd.addColorStop(0.6, look.doTop);
    gd.addColorStop(1, look.doMid);
    ctx.fillStyle = gd;
    ctx.beginPath();
    ctx.moveTo(-0.07, 0.07);
    ctx.lineTo(0.12, 0.06);
    ctx.bezierCurveTo(0.2, 0.1, 0.236, 0.24, 0.19, 0.42);
    ctx.lineTo(-0.06, 0.43);
    ctx.quadraticCurveTo(-0.09, 0.25, -0.07, 0.07);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(0.16, 0.12);
    ctx.bezierCurveTo(0.2, 0.18, 0.212, 0.3, 0.17, 0.39);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 0.008;
    ctx.beginPath();
    ctx.moveTo(-0.07, 0.07);
    ctx.lineTo(0.12, 0.06);
    ctx.bezierCurveTo(0.2, 0.1, 0.236, 0.24, 0.19, 0.42);
    ctx.stroke();
    // 갑의 가슴 부분(무네)
    ctx.fillStyle = COLORS.bogu;
    ctx.beginPath();
    ctx.moveTo(-0.06, 0.425);
    ctx.lineTo(0.19, 0.415);
    ctx.quadraticCurveTo(0.17, 0.52, 0.06, 0.545);
    ctx.lineTo(-0.05, 0.53);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = COLORS.stitch;
    ctx.lineWidth = 0.005;
    ctx.setLineDash([0.01, 0.007]);
    for (const k of [0.45, 0.48, 0.51]) {
      ctx.beginPath();
      ctx.moveTo(-0.045, k);
      ctx.quadraticCurveTo(0.12, k + 0.005, lerp(0.18, 0.08, (k - 0.43) / 0.1), k + 0.01);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = COLORS.leather;
    ctx.lineWidth = 0.014;
    seg(ctx, { x: -0.06, y: 0.425 }, { x: 0.19, y: 0.415 });
    ctx.restore();
  }

  /* 머리(면) — 면끈, 면 수건 덮개, 면금, 찌름막이 */
  function men(ctx, J, look, f) {
    ctx.save();
    ctx.translate(J.head.x, J.head.y);
    ctx.rotate(-J.headAng);
    const sway = Math.sin(f.ribbon * 2.3) * 0.025;
    // 면끈
    ctx.strokeStyle = look.himo;
    ctx.lineWidth = 0.016;
    ctx.beginPath();
    ctx.moveTo(-0.13, 0.03);
    ctx.bezierCurveTo(-0.22, 0.0 + sway, -0.27, -0.12, -0.3 + sway, -0.33);
    ctx.moveTo(-0.13, 0.03);
    ctx.bezierCurveTo(-0.2, -0.03, -0.24 + sway, -0.15, -0.25, -0.37 + sway * 0.5);
    ctx.stroke();
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.ellipse(-0.158, 0.052, 0.03, 0.017, 0.5, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-0.152, 0.004, 0.028, 0.016, -0.4, 0, TAU);
    ctx.stroke();
    // 면 날개(어깨 덮개)
    ctx.fillStyle = COLORS.bogu;
    ctx.beginPath();
    ctx.moveTo(0.05, -0.06);
    ctx.quadraticCurveTo(0.0, 0.05, -0.12, 0.04);
    ctx.quadraticCurveTo(-0.2, 0.0, -0.245, -0.19);
    ctx.quadraticCurveTo(-0.12, -0.265, 0.03, -0.24);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = COLORS.stitch;
    ctx.lineWidth = 0.004;
    ctx.globalAlpha = 0.8;
    for (const k of [0.25, 0.45, 0.65, 0.85]) {
      const a = { x: lerp(0.045, 0.03, k), y: lerp(-0.07, -0.235, k) };
      const b = { x: lerp(-0.12, -0.235, k), y: lerp(0.035, -0.18, k) };
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo((a.x + b.x) / 2 - 0.01, (a.y + b.y) / 2 - 0.035, b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = COLORS.leather;
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(-0.245, -0.19);
    ctx.quadraticCurveTo(-0.12, -0.265, 0.03, -0.24);
    ctx.stroke();
    // 면 몸체
    ctx.fillStyle = COLORS.bogu;
    ctx.beginPath();
    ctx.ellipse(-0.015, 0.015, 0.128, 0.142, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = COLORS.stitch;
    ctx.lineWidth = 0.004;
    ctx.globalAlpha = 0.85;
    for (const r of [0.112, 0.088, 0.064]) {
      ctx.beginPath();
      ctx.ellipse(-0.03, 0.015, r * 0.85, r, 0, 0.5, Math.PI - 0.15);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 얼굴 쪽 그늘과 얼굴
    ctx.fillStyle = '#211813';
    ctx.beginPath();
    ctx.ellipse(0.072, -0.005, 0.056, 0.106, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(226,184,150,0.38)';
    ctx.beginPath();
    ctx.ellipse(0.088, 0.0, 0.03, 0.055, 0, 0, TAU);
    ctx.fill();
    // 면 테두리 가죽
    ctx.strokeStyle = COLORS.leather;
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.ellipse(0.04, -0.005, 0.072, 0.12, 0, -Math.PI / 2 - 0.12, Math.PI / 2 + 0.05);
    ctx.stroke();
    // 면금 (철망)
    ctx.strokeStyle = COLORS.metal;
    ctx.lineWidth = 0.011;
    ctx.beginPath();
    ctx.ellipse(0.058, -0.005, 0.09, 0.122, 0, -Math.PI / 2 + 0.16, Math.PI / 2 - 0.1);
    ctx.stroke();
    ctx.lineWidth = 0.0065;
    for (let i = -5; i <= 5; i++) {
      const yy = -0.005 + i * 0.019;
      const k = (yy + 0.005) / 0.122;
      const xo = 0.058 + 0.09 * Math.sqrt(Math.max(0, 1 - k * k));
      seg(ctx, { x: xo, y: yy }, { x: xo - 0.05, y: yy + 0.002 });
    }
    ctx.strokeStyle = COLORS.metalDark;
    ctx.lineWidth = 0.004;
    ctx.beginPath();
    ctx.ellipse(0.052, -0.005, 0.09, 0.122, 0, -Math.PI / 2 + 0.2, Math.PI / 2 - 0.15);
    ctx.stroke();
    // 찌름막이
    ctx.fillStyle = COLORS.bogu;
    shape(ctx, [{ x: 0.0, y: -0.105 }, { x: 0.112, y: -0.115 }, { x: 0.122, y: -0.205 }, { x: 0.012, y: -0.218 }]);
    ctx.fill();
    ctx.fillStyle = COLORS.leatherLight;
    shape(ctx, [{ x: 0.098, y: -0.12 }, { x: 0.113, y: -0.12 }, { x: 0.123, y: -0.203 }, { x: 0.106, y: -0.205 }]);
    ctx.fill();
    ctx.strokeStyle = COLORS.stitch;
    ctx.lineWidth = 0.004;
    seg(ctx, { x: 0.012, y: -0.15 }, { x: 0.1, y: -0.155 });
    seg(ctx, { x: 0.014, y: -0.18 }, { x: 0.104, y: -0.185 });
    ctx.restore();
  }

  /* 호면을 벗은 맨머리 — 목, 짧은 머리카락, 귀·눈·코 (오른쪽을 보는 옆얼굴, 머리 틀에서 앞 +x) */
  function bareHead(ctx, J, C) {
    const nk = { x: lerp(J.shoulder.x, J.neck.x, 0.3), y: lerp(J.shoulder.y, J.neck.y, 0.3) };
    ctx.strokeStyle = COLORS.skinShade;
    ctx.lineWidth = 0.08;
    seg(ctx, nk, { x: lerp(J.neck.x, J.head.x, 0.6), y: lerp(J.neck.y, J.head.y, 0.6) });
    // 도복 깃
    ctx.save();
    ctx.translate(J.shoulder.x, J.shoulder.y);
    ctx.rotate(-J.lean);
    ctx.fillStyle = C.dogi;
    shape(ctx, [{ x: -0.07, y: 0.0 }, { x: 0.08, y: 0.0 }, { x: 0.04, y: 0.075 }, { x: -0.05, y: 0.07 }]);
    ctx.fill();
    ctx.strokeStyle = C.shade;
    ctx.lineWidth = 0.01;
    seg(ctx, { x: 0.075, y: 0.0 }, { x: 0.03, y: 0.07 });
    ctx.restore();
    ctx.save();
    ctx.translate(J.head.x, J.head.y);
    ctx.rotate(-J.headAng);
    ctx.fillStyle = COLORS.skin;
    ctx.beginPath();
    ctx.ellipse(0.008, -0.004, 0.09, 0.11, 0, 0, TAU);
    ctx.fill();
    // 턱과 코
    ctx.beginPath();
    ctx.moveTo(0.05, -0.1);
    ctx.quadraticCurveTo(0.1, -0.09, 0.098, -0.04);
    ctx.lineTo(0.093, 0.0);
    ctx.lineTo(0.122, -0.022);
    ctx.lineTo(0.097, -0.035);
    ctx.lineTo(0.02, -0.08);
    ctx.closePath();
    ctx.fill();
    // 머리카락 — 정수리와 뒤통수
    ctx.fillStyle = '#1d1712';
    ctx.beginPath();
    ctx.moveTo(0.085, 0.045);
    ctx.quadraticCurveTo(0.07, 0.118, -0.01, 0.116);
    ctx.quadraticCurveTo(-0.09, 0.11, -0.098, 0.02);
    ctx.quadraticCurveTo(-0.1, -0.05, -0.07, -0.072);
    ctx.lineTo(-0.035, -0.03);
    ctx.quadraticCurveTo(-0.02, 0.04, 0.03, 0.055);
    ctx.closePath();
    ctx.fill();
    // 귀·눈·눈썹·입
    ctx.fillStyle = COLORS.skinShade;
    ctx.beginPath();
    ctx.ellipse(-0.012, -0.012, 0.017, 0.026, 0.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#1d1712';
    ctx.beginPath();
    ctx.ellipse(0.064, 0.014, 0.008, 0.006, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#1d1712';
    ctx.lineWidth = 0.007;
    seg(ctx, { x: 0.05, y: 0.034 }, { x: 0.083, y: 0.031 });
    ctx.strokeStyle = '#8a4f3c';
    ctx.lineWidth = 0.006;
    seg(ctx, { x: 0.072, y: -0.058 }, { x: 0.093, y: -0.056 });
    ctx.restore();
  }

  /* 호완을 벗은 팔뚝과 주먹 — 도복 소매가 팔뚝 반쯤까지 덮음 */
  function bareArm(ctx, elbow, hand, C, far) {
    const v = unit(hand.x - elbow.x, hand.y - elbow.y);
    ctx.strokeStyle = far ? COLORS.skinShade : COLORS.skin;
    ctx.lineWidth = 0.068;
    seg(ctx, elbow, hand);
    ctx.strokeStyle = far ? C.shade : C.dogi;
    ctx.lineWidth = 0.104;
    seg(ctx, { x: elbow.x - v.x * 0.02, y: elbow.y - v.y * 0.02 }, { x: elbow.x + v.x * 0.11, y: elbow.y + v.y * 0.11 });
    ctx.fillStyle = far ? COLORS.skinShade : COLORS.skin;
    ctx.beginPath();
    ctx.ellipse(hand.x + v.x * 0.012, hand.y + v.y * 0.012, 0.046, 0.04, Math.atan2(v.y, v.x), 0, TAU);
    ctx.fill();
  }

  /* 메달 — 목에 건 끈과 가슴 앞 금메달 (몸통 틀) */
  function medal(ctx, J, C) {
    ctx.save();
    ctx.translate(J.hip.x, J.hip.y);
    ctx.rotate(-J.lean);
    ctx.strokeStyle = '#b3261e';
    ctx.lineWidth = 0.026;
    ctx.beginPath();
    ctx.moveTo(0.0, 0.56);
    ctx.quadraticCurveTo(0.13, 0.5, 0.165, 0.385);
    ctx.stroke();
    ctx.strokeStyle = '#2a4f9e';
    ctx.lineWidth = 0.01;
    ctx.beginPath();
    ctx.moveTo(0.0, 0.56);
    ctx.quadraticCurveTo(0.13, 0.5, 0.165, 0.385);
    ctx.stroke();
    const g = ctx.createRadialGradient(0.158, 0.36, 0.005, 0.168, 0.35, 0.045);
    g.addColorStop(0, '#fff3b0');
    g.addColorStop(0.55, '#e3b53a');
    g.addColorStop(1, '#9c7314');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0.168, 0.35, 0.04, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#7a5a10';
    ctx.lineWidth = 0.006;
    ctx.stroke();
    ctx.restore();
  }

  /* 손에 든 것 — 상장(펼친 종이)·트로피(금빛 잔). 두 손 사이 가운데에 */
  function held(ctx, J, what) {
    const hx = (J.lh.x + J.rh.x) / 2 + 0.03, hy = (J.lh.y + J.rh.y) / 2;
    ctx.save();
    ctx.translate(hx, hy);
    if (what === 'cert') {
      ctx.rotate(0.08);
      ctx.fillStyle = '#7a1d18';
      shape(ctx, [{ x: -0.02, y: -0.16 }, { x: 0.035, y: -0.16 }, { x: 0.035, y: 0.2 }, { x: -0.02, y: 0.2 }]);
      ctx.fill();
      ctx.fillStyle = '#f7f1e2';
      shape(ctx, [{ x: 0.0, y: -0.15 }, { x: 0.03, y: -0.15 }, { x: 0.03, y: 0.19 }, { x: 0.0, y: 0.19 }]);
      ctx.fill();
    } else if (what === 'trophy') {
      const gold = ctx.createLinearGradient(-0.12, 0, 0.12, 0);
      gold.addColorStop(0, '#9c7314');
      gold.addColorStop(0.45, '#ffe48a');
      gold.addColorStop(1, '#a87c1a');
      ctx.fillStyle = '#3a2414';
      shape(ctx, [{ x: -0.07, y: -0.04 }, { x: 0.07, y: -0.04 }, { x: 0.06, y: 0.05 }, { x: -0.06, y: 0.05 }]);
      ctx.fill();
      ctx.fillStyle = gold;
      shape(ctx, [{ x: -0.025, y: 0.05 }, { x: 0.025, y: 0.05 }, { x: 0.018, y: 0.15 }, { x: -0.018, y: 0.15 }]);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.11, 0.33);
      ctx.quadraticCurveTo(-0.1, 0.17, 0.0, 0.15);
      ctx.quadraticCurveTo(0.1, 0.17, 0.11, 0.33);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c99a2e';
      ctx.lineWidth = 0.016;
      ctx.beginPath();
      ctx.ellipse(-0.115, 0.26, 0.035, 0.05, 0, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0.115, 0.26, 0.035, 0.05, 0, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,250,220,0.8)';
      ctx.lineWidth = 0.01;
      seg(ctx, { x: -0.06, y: 0.3 }, { x: -0.045, y: 0.2 });
    }
    ctx.restore();
  }

  /* 죽도 — pommel 자루 끝, d 방향, S 치수(SHINAI 또는 이도류 짧은 칼 SHORT) */
  function shinai(ctx, pommel, d, S = SHINAI) {
    const dl = Math.hypot(d.x, d.y) || 1;
    const n = { x: -d.y / dl, y: d.x / dl };   // 굵기는 칼이 짧아 보여도 그대로
    const at = (t, w) => ({ x: pommel.x + d.x * t + n.x * w * S.w, y: pommel.y + d.y * t + n.y * w * S.w });
    const tk = S.tsuka, end = S.saki + 0.005, len = S.len;
    // 자루(쓰카)
    ctx.fillStyle = COLORS.tsuka;
    shape(ctx, [at(0, 0.016), at(tk, 0.0165), at(tk, -0.0165), at(0, -0.016)]);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    shape(ctx, [at(0, -0.004), at(tk, -0.004), at(tk, -0.0165), at(0, -0.016)]);
    ctx.fill();
    ctx.fillStyle = '#d6cfbf';
    shape(ctx, [at(-0.008, 0.015), at(0.012, 0.0165), at(0.012, -0.0165), at(-0.008, -0.015)]);
    ctx.fill();
    // 대나무
    ctx.fillStyle = COLORS.bamboo;
    shape(ctx, [at(tk + 0.002, 0.0145), at(end, 0.0108), at(end, -0.0108), at(tk + 0.002, -0.0145)]);
    ctx.fill();
    ctx.fillStyle = COLORS.bambooShade;
    shape(ctx, [at(tk + 0.002, -0.002), at(end, -0.0015), at(end, -0.0108), at(tk + 0.002, -0.0145)]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,40,0.55)';
    ctx.lineWidth = 0.004;
    for (const t of S.nodes) seg(ctx, at(t, 0.013), at(t, -0.013));
    // 중간 가죽 끈(나카유이)
    ctx.fillStyle = '#efe9da';
    shape(ctx, [at(S.naka, 0.0135), at(S.naka + 0.025, 0.0135), at(S.naka + 0.025, -0.0135), at(S.naka, -0.0135)]);
    ctx.fill();
    // 끝 가죽(사키가와)
    ctx.fillStyle = '#f3efe4';
    shape(ctx, [at(S.saki, 0.0118), at(len - 0.003, 0.0112), at(len, 0), at(len - 0.003, -0.0112), at(S.saki, -0.0118)]);
    ctx.fill();
    // 등줄(쓰루)
    ctx.strokeStyle = '#4a3020';
    ctx.lineWidth = 0.0045;
    seg(ctx, at(S.saki, 0.012), at(0.06, 0.0175));
    // 코등이(쓰바)와 멈추개
    ctx.fillStyle = COLORS.tsuba;
    shape(ctx, [at(tk - 0.006, S.tsuba), at(tk + 0.008, S.tsuba), at(tk + 0.008, -S.tsuba), at(tk - 0.006, -S.tsuba)]);
    ctx.fill();
    ctx.fillStyle = '#3a2a22';
    shape(ctx, [at(tk + 0.008, 0.02), at(tk + 0.022, 0.018), at(tk + 0.022, -0.018), at(tk + 0.008, -0.02)]);
    ctx.fill();
  }

  /* 등 뒤 표식 끈 (청·백) */
  function ribbon(ctx, J, C, f) {
    const sl = Math.sin(J.lean), cl = Math.cos(J.lean);
    const lx = -0.13, ly = 0.4;
    const ax = J.hip.x + lx * cl + ly * sl, ay = J.hip.y - lx * sl + ly * cl;
    const speed = clamp(Math.abs(f.vx) / 2, 0, 1);
    for (let k = 0; k < 2; k++) {
      const len = 0.52 - k * 0.06;
      const w1 = Math.sin(f.ribbon * 3.1 + k) * 0.05 * (0.4 + speed);
      const w2 = Math.sin(f.ribbon * 2.3 + k * 2) * 0.07 * (0.4 + speed);
      const ex = ax - 0.1 - speed * 0.25 - k * 0.04, ey = ay - len + speed * 0.22;
      ctx.strokeStyle = k ? C.ribbonShade : C.ribbon;
      ctx.lineWidth = 0.042;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.bezierCurveTo(ax - 0.06, ay - 0.12 + w1, ex + 0.05, ey + 0.2 + w2, ex + w1, ey);
      ctx.stroke();
    }
    ctx.fillStyle = C.ribbon;
    ctx.beginPath();
    ctx.ellipse(ax, ay, 0.036, 0.03, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 0.005;
    ctx.stroke();
  }

  function draw(ctx, cam, f) {
    const g = cam.project(f.x, 0, f.z);
    const s = g.s, F = f.facing;
    const J = solvePose(f.pose, F);
    const C = COLORS[f.color];
    const look = f.look || LOOKS.player;
    // 바닥 그림자
    const midFoot = (J.fAnkle.x + J.bAnkle.x) / 2;
    ctx.fillStyle = 'rgba(52,30,12,0.30)';
    ctx.beginPath();
    ctx.ellipse(g.x + midFoot * s * F, g.y, 0.62 * s, 0.1 * s, 0, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.scale(s * F * (f.turnScale || 1), -s);   // 돌아서는 동안 옆으로 좁아짐
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // 오른쪽을 보는 선수는 오른쪽 몸(앞발·오른손)이 카메라 쪽, 왼쪽을 보면 반대
    // 상단은 왼발이 앞 — 앞발이 반대쪽이 됨
    const nearRight = F > 0;
    const frontNear = nearRight !== (f.stance === 'jodan');
    const front = { hip: J.hipF, knee: J.fKnee, ankle: J.fAnkle, heel: J.heelF };
    const back = { hip: J.hipB, knee: J.bKnee, ankle: J.bAnkle, heel: J.heel };
    const farLeg = frontNear ? back : front, nearLeg = frontNear ? front : back;
    // 손 — 중단·상단은 오른손이 코등이 쪽(rh), 왼손이 칼자루 끝(lh)을 쥠.
    // 이도류는 오른손이 큰 칼(lh 자리), 왼손이 짧은 칼(rh 자리)을 쥠
    const nito = f.stance === 'nito';
    const mainArm = { elbow: J.lElbow, hand: J.lh }, otherArm = { elbow: J.rElbow, hand: J.rh };
    const rArm = nito ? mainArm : otherArm, lArm = nito ? otherArm : mainArm;
    const farArm = nearRight ? lArm : rArm, nearArm = nearRight ? rArm : lArm;
    // 이도류 짧은 칼은 왼손에 — 왼손이 카메라 쪽(왼쪽을 보는 선수)이면 몸 앞에, 아니면 몸 뒤에 그림
    // 큰 칼도 허리에 차거나 왼손에 내려 들어 칼끝이 뒤로 가 있으면(yaw가 크게 −) 몸 왼쪽에 있음 — 오른쪽을 보는 선수는 몸 뒤에 그림
    const swordBack = nearRight && (f.pose.yaw || 0) < -1.4;
    const sword = !f.noSword, bare = !!f.menOff;
    const arm = (a, far) => (bare ? bareArm(ctx, a.elbow, a.hand, C, far) : kote(ctx, a.elbow, a.hand, far));

    ribbon(ctx, J, C, f);
    if (sword && swordBack) shinai(ctx, J.pommel, J.dir);
    leg(ctx, farLeg.hip, farLeg.knee, farLeg.ankle, farLeg.heel, C, true);
    if (sword && nito && nearRight) shinai(ctx, J.pommel2, J.dir2, SHORT);
    sleeve(ctx, J.shoulder, farArm.elbow, C, true);
    arm(farArm, true);
    leg(ctx, nearLeg.hip, nearLeg.knee, nearLeg.ankle, nearLeg.heel, C, false);
    torso(ctx, J, C, look);
    if (bare) bareHead(ctx, J, C);
    else men(ctx, J, look, f);
    if (f.medal) medal(ctx, J, C);
    if (f.holding) held(ctx, J, f.holding);
    if (sword && !swordBack) shinai(ctx, J.pommel, J.dir);
    if (sword && nito && !nearRight) shinai(ctx, J.pommel2, J.dir2, SHORT);
    sleeve(ctx, J.shoulder, nearArm.elbow, C, false);
    arm(nearArm, false);
    ctx.restore();
  }

  /* 칼 궤적 */
  function trail(ctx, cam, f) {
    const T = f.trail;
    if (T.length < 2) return;
    for (let i = 1; i < T.length; i++) {
      const a = T[i - 1], b = T[i];
      const al = clamp(1 - b.age / (f.trailLife || 0.1), 0, 1) * 0.55 * (i / T.length);
      if (al <= 0.01) continue;
      const p1 = cam.project(a.tx, a.ty, a.z), p2 = cam.project(a.mx, a.my, a.z);
      const p3 = cam.project(b.mx, b.my, b.z), p4 = cam.project(b.tx, b.ty, b.z);
      ctx.fillStyle = `rgba(255,248,232,${al})`;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  return { draw, trail };
})();

function drawFighter(ctx, cam, f) { FighterArt.draw(ctx, cam, f); }
function drawTrail(ctx, cam, f) { FighterArt.trail(ctx, cam, f); }
