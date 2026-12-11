'use strict';
/* 선수 — 자세(포즈, 중단·상단·이도류), 발놀림, 막기, 공격(머리·손목·허리·찌름, 받아허리, 손목머리), 타격 게이지 */

/*
 * 자세: 선수 기준 미터 좌표 (x: 앞쪽 +, y: 위쪽 +, 발 사이 바닥이 원점)
 *  hipY 엉덩이 높이, lean 상체 숙임(앞 +), head 고개, front/back 앞발·뒷발 x, heel 뒤꿈치 들림
 *  lhx·lhy 칼자루 끝을 쥔 손 위치 (중단·상단은 왼손, 이도류는 큰 칼을 쥔 오른손), sword 죽도 각도(라디안, 앞 수평 0, 위 +)
 *  yaw 죽도를 옆으로 돌린 정도(라디안, 0이면 옆모습 평면 안, + 선수의 오른쪽) — 허리처럼 칼이 옆으로 누울 때.
 *      오른쪽을 보는 선수는 오른쪽이 카메라 쪽, 왼쪽을 보는 선수는 오른쪽이 카메라 반대쪽
 *  grip 칼자루 끝에서 그 손까지, free 다른 손을 칼에서 뗀 정도, rhx·rhy 뗀 손 위치
 *      (중단·상단은 오른손 — free 0이면 코등이 쪽을 쥠. 이도류는 짧은 칼을 쥔 왼손)
 *  s2 이도류의 짧은 칼 각도 (왼손에 쥠 — 이도류 선수만 그림), grip2 짧은 칼 자루 끝에서 그 손까지
 *  lfree 칼자루 끝 손(lh)도 칼에서 뗀 정도, lfx·lfy 뗀 손 위치 — 그동안 lhx·lhy는 칼에서 손이 쥐던 자리를 뜻함
 *      (발도 때 왼손은 허리에 남고 오른손이 칼을 뽑음. 이도류 예법에서는 큰 칼을 쥐지 않은 오른손)
 */
const YAW_DROP = 0.22;   // 칼이 카메라 쪽(옆)을 향할 때 아래로 보이는 정도

const BASE_POSE = {
  hipX: 0, hipY: 0.93, lean: 0.03, head: 0, front: 0.21, back: -0.17, heel: 0.55, heelF: 0,
  lhx: 0.30, lhy: 1.05, sword: 0.30, yaw: 0, grip: 0.04, free: 0, rhx: 0.06, rhy: 0.97, s2: 0.30,
  grip2: 0.05, lfree: 0, lfx: 0.04, lfy: 0.86,
};

/*
 * 시합 앞뒤 예법 (검도 시합·심판 규칙)
 *  시작: 제도로 서로 례 → 대도 → 세 걸음 나아가 개시선에서 발도하며 존거 → '시작'
 *  끝: 개시선에서 존거해 납도 → 일어나 대도로 작게 다섯 걸음 물러남 → 제도로 서로 례
 *  제도는 왼손에 코등이 바로 밑을 쥐고 팔을 내린 자세, 대도는 그 왼손을 허리뼈에 댄 자세. 둘 다 칼자루가 앞, 칼끝이 뒤.
 *  칼끝이 뒤를 향한 것을 yaw SHEATH(뒤에서 조금 왼쪽 바깥)로 나타내서, 뽑고 꽂을 때 칼끝이 몸 왼쪽으로 돌아 나오고 들어감
 */
const SHEATH = -2.8;
const TG = 0.29;     // 칼집에 든 듯 쥘 때 칼자루 끝에서 왼손까지 — 코등이 바로 밑 (자루 길이 0.268)
const TG2 = 0.19;    // 짧은 칼도 같은 식 (자루 길이 0.17)
const STAND = { hipY: 0.95, lean: 0, front: 0.07, back: -0.07, heel: 0, heelF: 0 };
const SONKYO = { hipY: 0.52, lean: 0.03, front: 0.14, back: -0.02, heel: 1, heelF: 1 };   // 존거 — 오른발을 조금 앞에, 발끝으로 앉음
const POSE_KEYS = Object.keys(BASE_POSE);
const mkPose = (o) => Object.assign({}, BASE_POSE, o);

const POSES = {
  chudan:  mkPose({}),                                                                                      // 중단 겨눔
  koteUp:  mkPose({ lean: 0.01, front: 0.25, lhx: 0.24, lhy: 1.34, sword: 1.05 }),
  koteHit: mkPose({ hipY: 0.90, lean: 0.12, head: 0.04, front: 0.42, back: -0.12, heel: 0.9, lhx: 0.40, lhy: 1.24, sword: -0.12 }),
  menUp:   mkPose({ hipY: 0.94, lean: -0.02, head: -0.04, front: 0.26, back: -0.15, heel: 0.6, lhx: 0.11, lhy: 1.76, sword: 1.85 }),
  menHit:  mkPose({ hipY: 0.90, lean: 0.14, head: 0.05, front: 0.48, back: -0.12, heel: 0.95, lhx: 0.46, lhy: 1.46, sword: 0.28 }),
  // 허리(오른허리) — 칼을 오른쪽 어깨 위로 들었다가(doUp), 오른쪽 위에서 왼쪽 아래로 비스듬히 내려 베며(doMid),
  // 손목을 돌려 칼끝이 내 왼쪽 앞을 향한 채 상대 오른쪽 허리를 벰(doHit).
  // 칼끝이 내 오른쪽(yaw +)으로 오면 상대 왼쪽 허리를 치는 역허리가 되므로 끝은 yaw −.
  // 맞는 순간 손은 가슴 높이, 칼은 비스듬히 내려가 상대 허리 옆을 지나 칼끝이 상대 등 뒤로 나옴
  //  — 옆에서 보면 오른쪽을 보는 선수의 칼은 상대 몸 뒤로, 왼쪽을 보는 선수의 칼은 상대 몸 앞으로 지나감
  doUp:    mkPose({ hipY: 0.94, lean: -0.02, front: 0.26, back: -0.15, heel: 0.6, lhx: 0.12, lhy: 1.66, sword: 2.05, yaw: 0.75 }),
  doMid:   mkPose({ hipY: 0.91, lean: 0.07, head: 0.02, front: 0.36, back: -0.14, heel: 0.8, lhx: 0.26, lhy: 1.42, sword: 0.80, yaw: -0.25 }),
  doHit:   mkPose({ hipY: 0.88, lean: 0.16, head: 0.05, front: 0.46, back: -0.14, heel: 0.9, lhx: 0.55, lhy: 1.30, sword: -0.22, yaw: -0.18 }),
  // 친 뒤 빠져나가기 — 머리: 팔을 뻗은 채 칼끝을 조금 세우고 상대 옆을 지나감 / 허리: 벤 칼을 내 왼쪽 아래로 끝까지 그어 뺌
  menNuke: mkPose({ hipY: 0.92, lean: 0.10, head: 0.03, front: 0.30, back: -0.16, heel: 0.8, lhx: 0.40, lhy: 1.34, sword: 0.72 }),
  doNuke:  mkPose({ hipY: 0.90, lean: 0.10, head: 0.02, front: 0.30, back: -0.16, heel: 0.8, lhx: 0.34, lhy: 1.16, sword: -0.10, yaw: -0.95 }),
  // 찌름 — 겨눈 칼끝을 살짝 낮추며 들어가(tsukiUp) 두 팔을 곧게 뻗어 상대 목을 찌르고(tsukiHit), 칼끝을 겨눈 채 물러남(tsukiZan)
  tsukiUp:  mkPose({ hipY: 0.93, lean: 0.02, front: 0.25, back: -0.16, heel: 0.6, lhx: 0.25, lhy: 1.0, sword: 0.18 }),
  tsukiHit: mkPose({ hipY: 0.90, lean: 0.10, head: 0.03, front: 0.46, back: -0.12, heel: 0.9, lhx: 0.52, lhy: 1.20, sword: 0.14 }),
  tsukiZan: mkPose({ hipY: 0.93, lean: -0.01, front: 0.20, back: -0.18, heel: 0.55, lhx: 0.34, lhy: 1.08, sword: 0.24 }),
  // 빼면서 친 뒤 크게 물러나며 칼을 세워 상대를 겨눔
  hikiZan: mkPose({ hipY: 0.93, lean: -0.04, head: -0.02, front: 0.18, back: -0.20, heel: 0.6, lhx: 0.30, lhy: 1.30, sword: 0.80 }),
  // 코등이 싸움 — 손을 배꼽 앞으로 낮추고 칼을 거의 세워 오른쪽으로 조금 눕힘. 두 사람 코등이가 가운데에서 맞닿음
  //  밀기: 몸을 숙여 손을 앞위로 밀어붙임(허리가 열림) / 밀려서 무너짐: 상체가 젖혀지고 손이 들림(머리·손목이 열림)
  tsuba:       mkPose({ hipY: 0.90, lean: 0.08, head: 0.02, front: 0.18, back: -0.20, heel: 0.6, lhx: 0.32, lhy: 0.98, sword: 1.20, yaw: 0.25 }),
  tsubaPush:   mkPose({ hipY: 0.89, lean: 0.17, head: 0.04, front: 0.27, back: -0.17, heel: 0.8, lhx: 0.38, lhy: 1.10, sword: 1.28, yaw: 0.22 }),
  tsubaBroken: mkPose({ hipY: 0.92, lean: -0.07, head: -0.08, front: 0.15, back: -0.24, heel: 0.5, lhx: 0.26, lhy: 1.14, sword: 1.38, yaw: 0.30 }),
  // 받아허리 — 칼을 비스듬히 들어 상대 칼을 받음
  kaeshiRecv: mkPose({ hipY: 0.92, lean: -0.03, head: -0.05, front: 0.24, back: -0.16, heel: 0.6, lhx: 0.20, lhy: 1.56, sword: 0.62, yaw: 0.3 }),
  // ── 예법 (위 설명) ──
  sageto:  mkPose({ ...STAND, lhx: 0.0, lhy: 0.84, sword: -0.99, yaw: SHEATH, grip: TG, free: 1, rhx: 0.04, rhy: 0.84 }),     // 제도
  bow:     mkPose({ ...STAND, lean: 0.26, head: 0.12, lhx: 0.08, lhy: 0.85, sword: -0.99, yaw: SHEATH, grip: TG, free: 1, rhx: 0.12, rhy: 0.85 }), // 서서 하는 례 (15°)
  taito:   mkPose({ ...STAND, lhx: 0.03, lhy: 0.97, sword: -0.38, yaw: SHEATH, grip: TG, free: 1, rhx: 0.04, rhy: 0.84, lfx: 0.03, lfy: 0.97 }), // 대도 — 오른손은 허벅지 옆
  // 발도 — 왼발을 끌어 붙이며 오른손으로 코등이 밑을 아래에서 쥐고(battoGrip), 왼손(칼집 자리)에서 칼을 비스듬히 위로
  // 뽑아내며 앉기 시작해(battoPull), 칼끝이 빠지면 몸 왼쪽으로 돌려 앞으로 가져오고(battoSwing), 왼손이 칼자루 끝을 쥐며 존거(sonkyo)
  battoGrip:  mkPose({ hipY: 0.93, lean: 0.02, front: 0.12, back: 0.0, heel: 0.3, lhx: 0.03, lhy: 0.97, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.03, lfy: 0.97 }),
  battoPull:  mkPose({ hipY: 0.85, lean: 0.03, front: 0.13, back: -0.005, heel: 0.55, heelF: 0.35, lhx: 0.31, lhy: 0.94, sword: -0.18, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.03, lfy: 0.89 }),
  battoSwing: mkPose({ hipY: 0.68, lean: 0.03, front: 0.14, back: -0.015, heel: 0.85, heelF: 0.75, lhx: 0.40, lhy: 0.92, sword: 0.12, yaw: -1.35, grip: TG, lfree: 1, lfx: 0.03, lfy: 0.74 }),
  sonkyo:  mkPose({ ...SONKYO, lhx: 0.30, lhy: 0.80, sword: 0.32 }),                                                                // 존거
  // 납도 — 존거한 채 왼손을 떼어 왼허리로 가져가고(notoFree), 오른손이 칼끝을 몸 왼쪽으로 돌려 뒤로 보내(notoSwing),
  // 칼끝을 왼손(칼집 자리)에 넣어(notoInsert) 코등이가 닿을 때까지 밀어 넣으면 왼손이 받아 쥠(notoHip). 오른손은 무릎 위로(sonkyoTaito)
  notoFree:   mkPose({ ...SONKYO, lhx: 0.466, lhy: 0.855, sword: 0.30, grip: 0.215, lfree: 1, lfx: 0.04, lfy: 0.58 }),
  notoSwing:  mkPose({ ...SONKYO, lhx: 0.36, lhy: 0.74, sword: 0.02, yaw: -1.6, grip: 0.215, lfree: 1, lfx: 0.04, lfy: 0.58 }),
  notoInsert: mkPose({ ...SONKYO, lhx: 0.24, lhy: 0.63, sword: -0.22, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.04, lfy: 0.58 }),
  notoHip:    mkPose({ ...SONKYO, lhx: 0.04, lhy: 0.58, sword: -0.30, yaw: SHEATH, grip: TG, lfx: 0.04, lfy: 0.58 }),
  sonkyoTaito: mkPose({ ...SONKYO, lhx: 0.04, lhy: 0.58, sword: -0.30, yaw: SHEATH, grip: TG, free: 1, rhx: 0.16, rhy: 0.60, lfx: 0.04, lfy: 0.58 }),
  hitMen:  mkPose({ lean: -0.10, head: -0.30, lhx: 0.26, lhy: 1.14, sword: 0.50 }),
  hitTsuki: mkPose({ lean: -0.16, head: -0.34, front: 0.16, back: -0.22, lhx: 0.24, lhy: 1.12, sword: 0.45 }),
  hitBody: mkPose({ lean: 0.14, head: 0.12, lhx: 0.26, lhy: 1.02, sword: 0.12 }),
  hitKote: mkPose({ lean: 0.02, head: 0.02, lhx: 0.20, lhy: 0.98, sword: 0.05 }),
  // 막기 — 칼이 상대가 치는 부위로 자동으로 옮겨 감 (허리는 막지 못함)
  guardMen:  mkPose({ lean: -0.04, head: -0.06, lhx: 0.22, lhy: 1.60, sword: 0.30, yaw: 0.35 }),  // 칼을 머리 위로 비스듬히 들어 머리를 막음
  guardKote: mkPose({ lean: 0.0, lhx: 0.14, lhy: 1.02, sword: 0.95, yaw: -0.25 }),              // 손을 당기고 칼끝을 세워 손목을 가림
  // 상단 — 왼손을 이마 앞 위로 들고 칼끝을 뒤로 비스듬히 세움. 이미 칼을 들고 있으니 조금만 더 젖혔다가(jodanUp) 침
  jodan:   mkPose({ hipY: 0.93, lean: 0.0, front: 0.22, back: -0.18, heel: 0.6, lhx: 0.26, lhy: 1.80, sword: 2.25, yaw: 0.12 }),
  jodanUp: mkPose({ hipY: 0.94, lean: -0.02, front: 0.24, back: -0.17, heel: 0.65, lhx: 0.22, lhy: 1.84, sword: 2.45, yaw: 0.10 }),
  // 한 손 머리·손목 — 왼팔을 쭉 뻗어 멀리까지 닿게 하고, 오른손은 허리로 당김
  jodanMenHit:  mkPose({ hipY: 0.88, lean: 0.16, head: 0.05, front: 0.52, back: -0.12, heel: 0.95, lhx: 0.60, lhy: 1.56, sword: 0.20, free: 1, rhx: -0.02, rhy: 1.00 }),
  jodanKoteHit: mkPose({ hipY: 0.89, lean: 0.12, head: 0.04, front: 0.45, back: -0.12, heel: 0.9, lhx: 0.56, lhy: 1.32, sword: -0.08, free: 1, rhx: -0.02, rhy: 1.00 }),
  // 이도류 — 오른손 긴 칼은 상단, 왼손 짧은 칼(s2)은 칼끝을 상대 목에 겨눔
  nito:    mkPose({ hipY: 0.93, lean: 0.02, front: 0.21, back: -0.17, heel: 0.55, lhx: 0.24, lhy: 1.80, sword: 2.25, yaw: 0.12, free: 1, rhx: 0.32, rhy: 1.12, s2: 0.30 }),
  nitoUp:  mkPose({ hipY: 0.94, lean: -0.01, front: 0.24, back: -0.17, heel: 0.65, lhx: 0.20, lhy: 1.84, sword: 2.45, yaw: 0.10, free: 1, rhx: 0.30, rhy: 1.14, s2: 0.35 }),
  nitoMenHit:  mkPose({ hipY: 0.88, lean: 0.16, head: 0.05, front: 0.52, back: -0.12, heel: 0.95, lhx: 0.60, lhy: 1.56, sword: 0.20, free: 1, rhx: 0.36, rhy: 1.14, s2: 0.15 }),
  nitoKoteHit: mkPose({ hipY: 0.89, lean: 0.12, head: 0.04, front: 0.45, back: -0.12, heel: 0.9, lhx: 0.56, lhy: 1.32, sword: -0.08, free: 1, rhx: 0.34, rhy: 1.08, s2: 0.05 }),
  // 이도류 막기 — 짧은 칼을 머리 위로 들어 머리를, 긴 칼을 세워 손목을 함께 막음
  nitoGuard: mkPose({ lean: -0.02, head: -0.04, lhx: 0.16, lhy: 1.08, sword: 1.05, yaw: -0.2, free: 1, rhx: 0.24, rhy: 1.70, s2: 0.25 }),
  // 이도류 받아허리 — 짧은 칼로 받고 긴 칼은 허리를 벨 준비
  nitoRecv:  mkPose({ hipY: 0.92, lean: -0.03, head: -0.05, front: 0.24, back: -0.16, heel: 0.6, lhx: 0.12, lhy: 1.56, sword: 1.90, yaw: 0.9, free: 1, rhx: 0.22, rhy: 1.66, s2: 0.35 }),
  // ── 칼 없이 (단체전 례에서 호면을 벗은 주장, 시상식) — 두 손을 칼에서 뗌. 칼은 그리지 않음(noSword) ──
  bare:     mkPose({ ...STAND, lhx: 0.03, lhy: 0.84, sword: -0.99, yaw: SHEATH, lfree: 1, lfx: 0.03, lfy: 0.84, free: 1, rhx: 0.04, rhy: 0.84 }),
  bareBow:  mkPose({ ...STAND, lean: 0.26, head: 0.12, lhx: 0.12, lhy: 0.86, sword: -0.99, yaw: SHEATH, lfree: 1, lfx: 0.12, lfy: 0.86, free: 1, rhx: 0.13, rhy: 0.86 }),
  // 파이팅 — 칼은 왼손에 내려 든 채(제도) 오른손을 가운데로 모았다가(huddle) 함께 높이 듦(cheer)
  huddle:   mkPose({ ...STAND, lean: 0.16, head: 0.06, lhx: 0.0, lhy: 0.84, sword: -0.99, yaw: SHEATH, grip: TG, free: 1, rhx: 0.44, rhy: 1.10 }),
  cheer:    mkPose({ ...STAND, lean: -0.04, head: -0.10, lhx: 0.0, lhy: 0.84, sword: -0.99, yaw: SHEATH, grip: TG, free: 1, rhx: 0.20, rhy: 1.98 }),
  huddleBare: mkPose({ ...STAND, lean: 0.16, head: 0.06, lhx: 0.03, lhy: 0.84, sword: -0.99, yaw: SHEATH, lfree: 1, lfx: 0.03, lfy: 0.84, free: 1, rhx: 0.44, rhy: 1.10 }),
  cheerBare:  mkPose({ ...STAND, lean: -0.04, head: -0.10, lhx: 0.03, lhy: 0.84, sword: -0.99, yaw: SHEATH, lfree: 1, lfx: 0.03, lfy: 0.84, free: 1, rhx: 0.20, rhy: 1.98 }),
  // 시상식 — 두 손으로 상장·트로피를 받아 가슴 앞에 듦
  receive:  mkPose({ ...STAND, lean: 0.06, head: 0.04, lhx: 0.32, lhy: 1.10, sword: -0.99, yaw: SHEATH, lfree: 1, lfx: 0.32, lfy: 1.10, free: 1, rhx: 0.33, rhy: 1.12 }),
  holdUp:   mkPose({ ...STAND, lean: -0.03, head: -0.06, lhx: 0.22, lhy: 1.62, sword: -0.99, yaw: SHEATH, lfree: 1, lfx: 0.22, lfy: 1.62, free: 1, rhx: 0.24, rhy: 1.66 }),
};
// 손목머리에서 머리 치기 전에 드는 자세 — 머리 위로 들었다가 내리며 침. 상단도 두 손으로 들어 내리면서 오른손을 놓고, 이도류는 긴 칼만(NITO_HAND)
POSES.kmUp = POSES.menUp;
const GUARD_POSE = { men: 'guardMen', kote: 'guardKote' };

/*
 * 자세별 포즈 — STANCE_POSES[자세][이름]. idle은 시합 중 겨누는 자세
 *  상단: 겨눔·치기만 다름 (시합 전후 걸어 다닐 때는 중단)
 *  이도류: 모든 포즈에서 오른손이 긴 칼, 왼손이 짧은 칼을 쥠 (포즈의 lh 자리를 오른손, rh 자리를 왼손으로 그림)
 */
const NITO_HAND = { free: 1, rhx: 0.32, rhy: 1.12, s2: 0.30 };
const NITO_EXTRA = {
  sonkyo: { free: 1, rhx: 0.22, rhy: 0.90, s2: 0.55 },
  hitMen: { free: 1, rhx: 0.24, rhy: 1.10, s2: 0.60 },
  doUp:   { free: 1, rhx: 0.30, rhy: 1.18, s2: 0.40 },
  doMid:  { free: 1, rhx: 0.28, rhy: 1.22, s2: 0.55 },
  doHit:  { free: 1, rhx: 0.30, rhy: 1.24, s2: 0.45 },
  menNuke: { free: 1, rhx: 0.30, rhy: 1.12, s2: 0.45 },
  doNuke:  { free: 1, rhx: 0.28, rhy: 1.18, s2: 0.50 },
  hikiZan: { free: 1, rhx: 0.30, rhy: 1.10, s2: 0.40 },
  // 이도류 코등이 싸움 — 짧은 칼을 아래, 긴 칼을 위로 두 칼을 엇갈려 상대 칼을 그 사이에 받음 (전일본검도연맹 이도 지도 요령)
  tsuba:       { lhx: 0.30, lhy: 1.06, sword: 1.15, free: 1, rhx: 0.30, rhy: 0.95, s2: 0.85 },
  tsubaPush:   { lhx: 0.36, lhy: 1.16, sword: 1.22, free: 1, rhx: 0.36, rhy: 1.04, s2: 0.90 },
  tsubaBroken: { lhx: 0.24, lhy: 1.20, sword: 1.32, free: 1, rhx: 0.24, rhy: 1.08, s2: 1.00 },
};
/*
 * 이도류 예법 — 두 칼을 함께 왼손에 들고(제도) 함께 왼허리에 참(대도).
 *  발도: 오른손이 짧은 칼을 뽑아 왼손에 건네고(nbGripShort·nbShort), 왼손 곁의 긴 칼 자루를 쥐어(nbGripLong)
 *        비스듬히 위로 뽑아내며(nbPull) 몸 왼쪽으로 돌려 앞으로 가져와(nbSwing) 존거
 *  납도: 긴 칼을 먼저 몸 왼쪽으로 돌려(nnSwing) 칼끝을 왼손에 넣어 밀어 넣고(nnInsert·nnHip),
 *        짧은 칼을 오른손으로 받아(nnTakeShort) 아래로 돌려(nnShortMid) 왼허리에 꽂음(nnShortHip)
 *  포즈의 lh 자리가 오른손·긴 칼, rh 자리가 왼손·짧은 칼. 오른손이 긴 칼을 놓은 동안(lfree) lhx·lhy는 왼손이 긴 칼을 쥔 자리
 */
const NITO_CEREMONY = {
  sageto: { ...STAND, lhx: 0.0, lhy: 0.84, sword: -0.99, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.04, lfy: 0.84, free: 1, rhx: 0.0, rhy: 0.84, s2: -2.2, grip2: TG2 },
  bow: { ...STAND, lean: 0.26, head: 0.12, lhx: 0.08, lhy: 0.85, sword: -0.99, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.12, lfy: 0.85, free: 1, rhx: 0.08, rhy: 0.85, s2: -2.2, grip2: TG2 },
  taito: { ...STAND, lhx: 0.03, lhy: 0.97, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.04, lfy: 0.84, free: 1, rhx: 0.03, rhy: 0.97, s2: -2.75, grip2: TG2 },
  nbGripShort: { hipY: 0.93, lean: 0.02, front: 0.12, back: 0.0, heel: 0.3, lhx: 0.03, lhy: 0.97, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.095, lfy: 1.0, free: 1, rhx: 0.03, rhy: 0.97, s2: -2.75, grip2: TG2 },
  nbShort: { hipY: 0.86, lean: 0.03, front: 0.13, back: -0.005, heel: 0.5, heelF: 0.3, lhx: 0.10, lhy: 0.90, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.17, lfy: 0.93, free: 1, rhx: 0.10, rhy: 0.90, s2: 0.4 },
  nbGripLong: { hipY: 0.80, lean: 0.03, front: 0.14, back: -0.01, heel: 0.65, heelF: 0.45, lhx: 0.32, lhy: 0.93, sword: -0.38, yaw: SHEATH, lfx: 0.32, lfy: 0.93, free: 1, rhx: 0.10, rhy: 0.84, s2: 0.45 },
  nbPull: { hipY: 0.74, lean: 0.03, front: 0.14, back: -0.015, heel: 0.75, heelF: 0.6, lhx: 0.50, lhy: 0.88, sword: -0.18, yaw: SHEATH, free: 1, rhx: 0.10, rhy: 0.80, s2: 0.5 },
  nbSwing: { hipY: 0.62, lean: 0.03, front: 0.14, back: -0.02, heel: 0.9, heelF: 0.8, lhx: 0.42, lhy: 0.90, sword: 0.12, yaw: -1.35, free: 1, rhx: 0.18, rhy: 0.86, s2: 0.55 },
  nnSwing: { ...SONKYO, lhx: 0.36, lhy: 0.72, sword: 0.0, yaw: -1.6, free: 1, rhx: 0.08, rhy: 0.64, s2: 0.1 },
  nnInsert: { ...SONKYO, lhx: 0.44, lhy: 0.69, sword: -0.22, yaw: SHEATH, free: 1, rhx: 0.04, rhy: 0.60, s2: -0.3 },
  nnHip: { ...SONKYO, lhx: 0.26, lhy: 0.69, sword: -0.38, yaw: SHEATH, lfx: 0.26, lfy: 0.69, free: 1, rhx: 0.04, rhy: 0.60, s2: -0.5 },
  nnTakeShort: { ...SONKYO, lhx: 0.04, lhy: 0.60, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.09, lfy: 0.57, free: 1, rhx: 0.04, rhy: 0.60, s2: -0.5 },
  nnShortMid: { ...SONKYO, lhx: 0.04, lhy: 0.60, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.05, lfy: 0.68, free: 1, rhx: 0.05, rhy: 0.61, s2: -1.6, grip2: 0.12 },
  nnShortHip: { ...SONKYO, lhx: 0.04, lhy: 0.60, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.14, lfy: 0.64, free: 1, rhx: 0.04, rhy: 0.60, s2: -2.75, grip2: TG2 },
  sonkyoTaito: { ...SONKYO, lhx: 0.04, lhy: 0.60, sword: -0.38, yaw: SHEATH, grip: TG, lfree: 1, lfx: 0.16, lfy: 0.60, free: 1, rhx: 0.04, rhy: 0.60, s2: -2.75, grip2: TG2 },
};
/*
 * 정해진 순서로 이어지는 동작 — [포즈 이름, 걸리는 초, 빠르기]
 *  빠르기: 'in' 점점 빠르게, 'out' 점점 느리게, 'lin' 같은 빠르기, 없으면 천천히 시작해 천천히 멈춤
 *  batto 발도하며 존거, noto 존거한 채 납도, rise 대도한 채 천천히 일어섬
 */
const MOTIONS = {
  batto: [['battoGrip', 0.3], ['battoPull', 0.35, 'in'], ['battoSwing', 0.35, 'lin'], ['sonkyo', 0.45, 'out']],
  noto: [['notoFree', 0.3], ['notoSwing', 0.35, 'in'], ['notoInsert', 0.25, 'lin'], ['notoHip', 0.25, 'out'], ['sonkyoTaito', 0.25]],
  rise: [['taito', 0.7]],
};
const NITO_MOTIONS = {
  batto: [['nbGripShort', 0.3], ['nbShort', 0.45], ['nbGripLong', 0.3], ['nbPull', 0.3, 'in'], ['nbSwing', 0.3, 'lin'], ['sonkyo', 0.45, 'out']],
  noto: [['nnSwing', 0.35, 'in'], ['nnInsert', 0.25, 'lin'], ['nnHip', 0.25, 'out'], ['nnTakeShort', 0.3], ['nnShortMid', 0.25, 'in'], ['nnShortHip', 0.25, 'out'], ['sonkyoTaito', 0.25]],
  rise: [['taito', 0.7]],
};
const STANCE_POSES = (() => {
  const J = { idle: 'jodan', menUp: 'jodanUp', koteUp: 'jodanUp', menHit: 'jodanMenHit', koteHit: 'jodanKoteHit' };
  const N = { idle: 'nito', chudan: 'nito', menUp: 'nitoUp', koteUp: 'nitoUp', menHit: 'nitoMenHit', koteHit: 'nitoKoteHit',
    guardMen: 'nitoGuard', guardKote: 'nitoGuard', kaeshiRecv: 'nitoRecv' };
  const chudan = Object.assign({ idle: POSES.chudan }, POSES);
  const jodan = Object.assign({}, POSES);
  for (const k in J) jodan[k] = POSES[J[k]];
  const nito = {};
  for (const k in POSES) nito[k] = mkPose(Object.assign({}, POSES[k], NITO_EXTRA[k] || NITO_HAND));
  for (const k in N) nito[k] = POSES[N[k]];
  for (const k in NITO_CEREMONY) nito[k] = mkPose(NITO_CEREMONY[k]);
  return { chudan, jodan, nito };
})();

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
    this.stance = STANCES[o.stance] ? o.stance : 'chudan';   // 'chudan' | 'jodan' | 'nito'
    this.poses = STANCE_POSES[this.stance];
    this.x = 0; this.z = 0; this.vx = 0; this.vz = 0;
    this.facing = 1;
    this.state = 'idle';               // idle | move | attack | stun | scripted
    this.attack = null;
    this.attackId = 0;
    this.buffer = null;
    this.input = emptyInput();
    this.pose = mkPose({});
    this.scriptPose = null;
    this.motion = null;                // 정해진 순서로 이어지는 동작 (발도·납도) { keys, i, t, from }
    this.walkPhase = 0;
    this.breath = Math.random() * 6;
    this.ribbon = Math.random() * 6;
    this.trail = [];
    this.trailLife = 0.1;
    this.trailDo = false;
    this.points = [];
    this.hansoku = 0;
    this.stunT = 0;
    this.stunPose = null;
    this.closeT = 0;
    this.guard = null;                 // 막기 { t, dur, held, type: 'men'|'kote', typeT }
    this.blockJolt = 0;                // 막아 낸 순간 칼이 흔들리는 정도 (1 → 0)
    this.counterT = 0;                 // 막아 낸 직후 남은 받아치기 시간
    this.guardLatch = false;           // 코등이 싸움에 들어가며 막기를 내림 — 누르고 있던 Space는 상대가 칠 때만 칼을 듦
    this.turn = null;                  // 돌아서는 중 { t, dur, flipped } — 상대가 등 뒤로 감
    this.tsuba = false;                // 코등이 싸움 중 (시합이 정함)
    this.tsubaGap = CONFIG.TSUBA.dist; // 그때 두 사람 몸 중심 거리 — 손이 가운데에서 만나게 맞춤
    this.tsubaMem = 0;                 // 코등이 싸움이 풀린 직후 — 칼이 아직 겨눔 자리에 없음
    this.pushT = 0;                    // 밀기 남은 시간 (미는 동안 + 손이 올라가 있는 동안)
    this.pushN = 0;                    // 밀기 번호 — NPC가 새 밀기를 알아봄
    this.pushCool = 0;
    this.brokenT = 0;                  // 밀려서 자세가 무너진 남은 시간
    this.fwdHeld = false;
    this.gauge = 0;                    // 타격 게이지 (찌름) — TSUKI.max면 가득
    this.fooledT = 0;                  // 손목머리의 허수 손목에 칼이 끌려 내려가 머리를 막지 못하는 남은 시간
    this.denied = null;                // 막 누른 기술을 쓸 수 없었던 까닭 (시합이 알려 줌) — 'gauge' | 'stance' | 'close'
    // 겉모습 — 호면을 벗음(호완도 벗음), 칼을 들지 않음, 메달, 손에 든 것('cert' 상장 · 'trophy' 트로피)
    this.menOff = !!o.menOff;
    this.noSword = !!o.noSword;
    this.medal = false;
    this.holding = null;
  }

  /* 찌름 — 중단만 씀. 게이지가 가득 차야 나감 */
  get canTsuki() { return !!STANCES[this.stance].tsuki; }
  get tsukiReady() { return this.canTsuki && this.gauge >= TSUKI.max; }
  addGauge(n = 1) { if (this.canTsuki) this.gauge = Math.min(TSUKI.max, this.gauge + n); }

  get actionable() { return (this.state === 'idle' || this.state === 'move') && !this.turn; }

  /* 이 선수의 자세에 맞는 포즈 */
  P(name) { return this.poses[name] || POSES[name]; }

  /* 이 선수의 자세로 치는 기술 수치 */
  spec(type) { return STANCE_ATTACKS[this.stance][type]; }

  /* 자세 때문에 타격 부위가 몸 중심 쪽으로 옮겨 간 거리 — 치는 쪽은 그만큼 더 다가가야 맞음 (상단의 손목) */
  targetShift(type) {
    const t = STANCES[this.stance].target;
    return t && t[type] ? t[type].x - TARGET_AT[type].x : 0;
  }

  /* 받아허리로 상대 칼을 받는 중 */
  get receiving() {
    const a = this.attack;
    return !!a && a.kaeshi && a.t < a.su;
  }

  place(x, z, facing) {
    this.x = x; this.z = z; this.vx = 0; this.vz = 0;
    if (facing) this.facing = facing;
    this.attack = null;
    this.buffer = null;
    this.guard = null;
    this.counterT = 0;
    this.guardLatch = false;
    this.trail.length = 0;
    this.stunT = 0;
    this.turn = null;
    this.tsuba = false;
    this.tsubaMem = this.pushT = this.pushCool = this.brokenT = 0;
    if (this.state !== 'scripted') this.state = 'idle';
  }

  /* 돌아섬 — 반쯤 돌았을 때 보는 방향이 바뀜. 그리는 동안 몸이 옆으로 좁아졌다 넓어져 몸을 돌리는 것처럼 보임 */
  startTurn() {
    this.turn = { t: 0, dur: CONFIG.TURN_TIME, flipped: false };
    this.guard = null;
  }
  updateTurn(dt) {
    const tr = this.turn;
    if (!tr) return;
    tr.t += dt;
    if (!tr.flipped && tr.t >= tr.dur / 2) { tr.flipped = true; this.facing = -this.facing; }
    if (tr.t >= tr.dur) this.turn = null;
  }
  get turnScale() {
    if (!this.turn) return 1;
    return Math.max(0.55, Math.abs(Math.cos(Math.PI * clamp(this.turn.t / this.turn.dur, 0, 1))));
  }

  /* 코등이 싸움에서 밀기 — 상대를 조금 밀어내고(push초), 다 밀면 상대 자세가 무너짐. 미는 동안과 그 뒤 recover초는 손이 올라가 허리가 열림 */
  startPush() {
    const T = CONFIG.TSUBA;
    this.pushT = T.push + T.recover;
    this.pushCool = T.cool;
    this.pushN++;
  }
  updatePush(dt, opp) {
    const T = CONFIG.TSUBA;
    this.pushCool = Math.max(0, this.pushCool - dt);
    this.brokenT = Math.max(0, this.brokenT - dt);
    this.tsubaMem = this.tsuba ? 0.35 : Math.max(0, this.tsubaMem - dt);
    if (this.pushT <= 0) return;
    const was = this.pushT;
    this.pushT = Math.max(0, this.pushT - dt);
    if (was <= T.recover) return;
    if (!this.tsuba || !opp.tsuba) { this.pushT = Math.min(this.pushT, T.recover); return; }   // 상대가 빠짐 — 밀기 끝
    // 미는 중 — 상대와 함께 조금 앞으로 (상대 뒤 경계선까지 자리가 있을 때만)
    if (CONFIG.COURT_HALF - 0.6 - opp.x * this.facing > 0) {
      const v = (T.shove / T.push) * dt * this.facing;
      opp.x += v;
      this.x += v;
    }
    if (this.pushT <= T.recover) opp.brokenT = T.broken;   // 다 밀었음 — 상대 자세가 무너짐
  }

  setScripted(on, pose) {
    this.motion = null;
    this.state = on ? 'scripted' : 'idle';
    this.scriptPose = on ? (pose || 'chudan') : null;
    this.attack = null;
    this.buffer = null;
    this.guard = null;
    this.vx = 0; this.vz = 0;
  }

  /* 정해진 순서로 이어지는 동작 (MOTIONS) — 시작하고, 다 하는 데 걸리는 초를 돌려줌. 끝나면 마지막 포즈에 머묾 */
  motionKeys(name) { return (this.stance === 'nito' ? NITO_MOTIONS : MOTIONS)[name]; }
  motionTime(name) { return this.motionKeys(name).reduce((s, k) => s + k[1], 0); }
  playMotion(name) {
    const keys = this.motionKeys(name);
    this.setScripted(true, keys[keys.length - 1][0]);
    this.motion = { keys, i: 0, t: 0, from: Object.assign({}, this.pose) };
    return this.motionTime(name);
  }
  motionPose(dt) {
    const m = this.motion;
    m.t += dt;
    while (m.i < m.keys.length && m.t >= m.keys[m.i][1]) {
      m.t -= m.keys[m.i][1];
      m.from = this.P(m.keys[m.i][0]);
      m.i++;
    }
    if (m.i >= m.keys.length) { this.motion = null; return this.P(this.scriptPose); }
    const [name, dur, ease] = m.keys[m.i];
    const e = ease === 'in' ? easeIn : ease === 'out' ? easeOut : ease === 'lin' ? (x) => x : easeInOut;
    return lerpPose(m.from, this.P(name), e(clamp(m.t / dur, 0, 1)));
  }

  stun(type) {
    this.state = 'stun';
    this.stunT = 0.45;
    this.stunPose = this.P(type === 'men' ? 'hitMen' : type === 'tsuki' ? 'hitTsuki' : type === 'kote' ? 'hitKote' : 'hitBody');
    this.attack = null;
    this.buffer = null;
    this.guard = null;
  }

  /* 막기 시작 — 플레이어는 Space를 누르는 동안(held), NPC는 dur초 동안 */
  raiseGuard(dur = Infinity, held = false) {
    if (this.guard) { this.guard.dur = Math.max(this.guard.dur, this.guard.t + dur); return; }
    // 손목머리의 허수 손목에 속은 직후라면 칼이 손목 쪽에 끌려 내려가 있음 — 머리로 돌아오는 데 그만큼 더 걸림
    const fooled = this.fooledT > 0;
    this.guard = { t: 0, dur, held, type: fooled ? 'kote' : 'men', typeT: fooled ? -this.fooledT : CONFIG.GUARD.switch };
  }

  /* 지금 막기로 type 부위를 막아 내는가 — 칼을 들었고, 그 부위로 칼이 옮겨 가 있어야 함. 허리는 막을 수 없음
     이도류는 두 칼로 머리와 손목을 한꺼번에 막으니 옮겨 갈 필요가 없음 */
  guardCovers(type) {
    const g = this.guard, G = CONFIG.GUARD;
    if (!g || type === 'do' || type === 'tsuki' || g.t < G.ready) return false;   // 허리·찌름은 막지 못함
    return STANCES[this.stance].guardBoth || (g.type === type && g.typeT >= G.switch);
  }

  /* 맞는 쪽 입장에서 지금 무엇을 하고 있었나 → OPENNESS 표의 열쇠 */
  openKey() {
    if (this.state === 'attack') {
      const a = this.attack;
      if (a.kaeshi && a.t < a.su) return a.t >= CONFIG.GUARD.ready ? 'kaeshi' : 'su_do';
      if (a.t < a.su) return 'su_' + a.type;
      if (a.t <= a.im + 0.03) return 'act_' + a.type;
      return 'recover';
    }
    if (this.state === 'stun') return 'stun';
    if (this.state === 'scripted') return 'idle';
    if (this.turn) return 'turn';
    if (this.guard && this.guard.t >= CONFIG.GUARD.ready) return 'guard';
    if (this.pushT > 0) return 'push';
    if (this.brokenT > 0) return 'broken';
    if (this.tsuba || this.tsubaMem > 0) return 'tsuba';   // 칼이 코등이 싸움 자리에 있음 — 겨눈 칼끝으로 막지 못함
    const sp = Math.hypot(this.vx, this.vz);
    if (sp < 0.4) return this.closeT > 0.2 ? 'close' : 'idle';
    if (Math.abs(this.vz) > Math.abs(this.vx) * 1.2) return 'side';
    return this.vx * this.facing > 0 ? 'fwd' : 'back';
  }

  /* 이 선수의 타격 부위가 있는 곳 (세계 좌표) */
  targetPoint(type) {
    const t = STANCES[this.stance].target, T = (t && t[type]) || TARGET_AT[type];
    return { x: this.x + this.facing * T.x, y: T.y, z: this.z };
  }

  update(dt, opp, match) {
    this.breath += dt;
    this.ribbon += dt * (1.5 + Math.abs(this.vx) * 2);
    this.blockJolt = Math.max(0, this.blockJolt - dt * 5);
    this.counterT = Math.max(0, this.counterT - dt);
    this.fooledT = Math.max(0, this.fooledT - dt);
    this.updateTurn(dt);
    const inp = this.input;
    // 코등이 싸움에서 앞으로 누르면 밀기 (누르는 순간마다 한 번)
    const fwd = this.facing > 0 ? inp.right && !inp.left : inp.left && !inp.right;
    if (fwd && !this.fwdHeld && this.tsuba && this.actionable && this.pushCool <= 0 && this.pushT <= 0) this.startPush();
    this.fwdHeld = fwd;
    this.updatePush(dt, opp);
    this.updateGuard(dt, inp, opp);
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
      let type = inp.kote && inp.men ? 'kotemen' : inp.kote ? 'kote' : inp.men ? 'men' : inp.do ? 'do' : inp.tsuki ? 'tsuki' : null;
      if (type === 'tsuki') {   // 찌름 — 중단만, 게이지가 가득 차야, 몸이 붙어서는 못 찌름
        const why = !this.canTsuki ? 'stance' : this.gauge < TSUKI.max ? 'gauge' : this.tsuba ? 'close' : null;
        if (why) { this.denied = why; type = null; }
      }
      // 손목머리 — 손목을 누르고 그 손목이 닿기 전에 머리 (머리를 먼저 눌렀으면 window초 안에 손목)
      //  이미 나간 기술이면 손목머리로 바꾸고, 기다리던 기술이면 합침. 휴대폰에서 손목·머리를 차례로 빠르게 눌러도 나가게
      const pair = (a, b) => (a === 'kote' && b === 'men') || (a === 'men' && b === 'kote');
      if (type && this.state === 'attack' && this.attack && this.canKotemen(type)) { this.toKotemen(opp); type = null; }
      else if (type && this.buffer && pair(this.buffer.type, type) && (this.buffer.type === 'kote' || this.buffer.t > 0.15 - KOTEMEN.window)) type = 'kotemen';
      if (type) {
        if (this.actionable) this.startAttack(type, opp, inp);
        else this.buffer = { type, t: 0.15 };
      } else if (this.buffer) {
        if (!this.turn) this.buffer.t -= dt;   // 돌아서는 동안 누른 공격은 다 돈 뒤에 나감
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

  /* 막기 — Space를 누르는 동안 칼을 들고, 상대가 치는 부위(머리·손목)로 칼이 자동으로 옮겨 감 */
  updateGuard(dt, inp, opp) {
    // 코등이 싸움에 들어갈 때부터 누르고 있던 Space는 상대가 칠 때만 칼을 듦 (튕겨내기는 안 됨). 한 번 떼면 다시 보통 막기
    const latched = this.guardLatch && !(opp.attack && !opp.attack.resolved);
    if (inp.guard && this.actionable) {
      if (!this.guard && !latched) { this.raiseGuard(Infinity, true); if (this.guardLatch) this.guard.canPerfect = false; }
    }
    else if (this.guard && this.guard.held) this.guard = null;
    if (!inp.guard) this.guardLatch = false;
    const g = this.guard;
    if (!g) return;
    const oa = opp.attack;
    // 칼을 막 드는 중이면 처음부터 그 부위로, 이미 들고 있었으면 switch초 걸려 옮겨 감
    if (oa && !oa.resolved && oa.type !== 'do' && oa.type !== 'tsuki' && oa.type !== g.type && !(g.read && oa.feint)) {   // 허수를 알아보고 든 칼은 손목으로 내리지 않음
      g.type = oa.type;
      g.typeT = this.fooledT > 0 ? -this.fooledT : g.t === 0 ? CONFIG.GUARD.switch : 0;   // 허수 손목에 끌려 내려간 칼은 머리로 늦게 돌아옴
    }
    g.t += dt;
    g.typeT += dt;
    if (g.t >= g.dur || !this.actionable) this.guard = null;
  }

  updateMove(dt, inp) {
    const M = CONFIG.MOVE;
    const ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    const az = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    const both = (ax !== 0 && az !== 0 ? 0.85 : 1) * (this.guard ? CONFIG.GUARD.moveMul : 1);
    // 코등이 싸움 — 앞으로는 걷지 않고 밀기만, 옆걸음은 천천히, 뒤로는 물러나 헤어짐
    const fwdMul = this.tsuba ? 0 : 1, sideMul = this.tsuba ? 0.5 : 1;
    const tvx = ax * (ax * this.facing > 0 ? M.fwd * fwdMul : M.back) * this.speedMul * both;
    const tvz = az * M.side * sideMul * this.speedMul * both;
    this.vx = approach(this.vx, tvx, (Math.abs(tvx) > Math.abs(this.vx) ? M.accel : M.decel) * dt);
    this.vz = approach(this.vz, tvz, (Math.abs(tvz) > Math.abs(this.vz) ? M.accel : M.decel) * dt);
    this.state = Math.abs(this.vx) + Math.abs(this.vz) > 0.05 ? 'move' : 'idle';
  }

  /*
   * 공격 시작. 시간은 공격마다 따로 가짐: su 칼을 다 든 때, im 닿는 때, tot 자세를 되찾는 때, ls 발구름 시작
   * 받아허리(허리 L)는 두 가지:
   *  막아 낸 직후(counterT) — 이미 상대 칼을 받았으니 받는 동작 없이 바로 손목을 돌려 벰
   *  상대가 머리·손목을 치는 중 — 받는 동안은 su·im을 정하지 않고 기다림. 막기 자세(Space)였으면 이미 칼을 들고 있으니 바로 받음
   * 막아 낸 직후에 머리·손목을 치면 받아치기 — 발구름 거리가 더 넉넉하게 맞춰짐
   */
  startAttack(type, opp, inp) {
    const f = this.facing;
    const oa = opp.attack;
    const counter = this.counterT > 0;
    if (type === 'kotemen') { this.startKotemen(opp, inp); return; }
    if (type === 'tsuki') this.gauge = 0;   // 찌름은 게이지를 다 씀
    const receive = type === 'do' && !!oa && !oa.resolved && oa.type !== 'do' && oa.type !== 'tsuki';   // 찌름은 받아허리로 받지 못함
    const afterBlock = type === 'do' && !receive && counter;
    const kaeshi = receive || afterBlock;
    const guarded = !!this.guard && this.guard.t >= CONFIG.GUARD.ready;
    this.counterT = 0;
    const back = !kaeshi && (f > 0 ? inp.left && !inp.right : inp.right && !inp.left);   // 뒤로 누르고 치면 빼면서 치기
    const side = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    const A = kaeshi ? KAESHI : this.spec(type);
    this.attack = {
      type, t: receive && guarded ? CONFIG.GUARD.ready : 0, id: this.nextAttackId(), back, side, kaeshi, counter, spec: A,
      ideal: A.ideal + opp.targetShift(type),     // 상대 자세 때문에 부위가 옮겨 갔으면 그만큼 맞는 거리가 달라짐
      su: kaeshi ? Infinity : A.startup, im: kaeshi ? Infinity : A.impact,
      tot: kaeshi ? Infinity : A.total, ls: kaeshi ? Infinity : A.lungeStart,
      locked: false, L: 0, x0: this.x, z0: this.z, ox0: opp.x, lz: 0,
      rz: receive ? (side || -f) * 0.08 : 0,      // 받아허리는 받으면서 살짝 옆으로 비켜섬
      resolved: false, result: null, extra: 0, deflected: false,
      from: Object.assign({}, this.pose), cutFrom: null, swung: false, xi: this.x, zi: this.z, aim: null,
    };
    this.attackId = this.attack.id;
    this.state = 'attack';
    this.vx = 0; this.vz = 0;
    this.buffer = null;
    this.guard = null;
    if (afterBlock) this.beginKaeshiCut();
  }

  /*
   * 손목머리 — 허수 손목(feint, 득점 없음)을 빠르게 치고, 그 순간(chainMen) 한 걸음 더 들어가며 머리를 침
   *  허수 손목은 자세별 손목 수치에 KOTEMEN.feint를 덮어씀 — 조금 먼 거리(idealAdd)에서 짧게 들어감
   */
  startKotemen(opp, inp) {
    const f = this.facing;
    const back = f > 0 ? inp.left && !inp.right : inp.right && !inp.left;
    const side = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    this.counterT = 0;
    const A = this.kotemenSpec();
    this.attack = {
      type: 'kote', feint: true, kotemen: true, morote: !!STANCES[this.stance].kotemenMorote, t: 0, id: this.nextAttackId(), back, side, kaeshi: false, counter: false, spec: A,
      ideal: A.ideal + opp.targetShift('kote'),
      su: A.startup, im: A.impact, tot: A.total, ls: A.lungeStart,
      locked: false, L: 0, x0: this.x, z0: this.z, ox0: opp.x, lz: 0, rz: 0,
      resolved: false, result: null, extra: 0, deflected: false,
      from: Object.assign({}, this.pose), cutFrom: null, swung: false, xi: this.x, zi: this.z, aim: null,
    };
    this.attackId = this.attack.id;
    this.state = 'attack';
    this.vx = 0; this.vz = 0;
    this.buffer = null;
    this.guard = null;
  }
  /* 허수 손목 수치 (거리 막대·NPC도 씀) */
  kotemenSpec() {
    const K = this.spec('kote'), F = KOTEMEN.feint;
    return Object.assign({}, K, F, { ideal: K.ideal + F.idealAdd });
  }
  /* 지금 나간 손목(머리)을 손목머리로 바꿀 수 있나
   *  손목 → 머리: 손목이 닿기 전이면 언제든 (중단 0.18초·상단 0.16초) — 휴대폰에서 손목·머리를 차례로 눌러도 되게
   *  머리 → 손목: 거의 함께 누른 것만 (window초 안) */
  canKotemen(type) {
    const a = this.attack;
    if (!a || a.kotemen || a.kaeshi || a.resolved) return false;
    if (a.type === 'kote' && type === 'men') return a.t < a.im;
    return a.type === 'men' && type === 'kote' && a.t <= KOTEMEN.window;
  }
  toKotemen(opp) {
    const prev = this.attack;
    const inp = { left: false, right: false, up: prev.side < 0, down: prev.side > 0 };
    if (prev.back) { if (this.facing > 0) inp.left = true; else inp.right = true; }
    this.startKotemen(opp, inp);
    if (prev.type !== 'kote') return;   // 머리로 시작했으면 처음부터 손목머리
    // 손목으로 시작했으면 그 손목을 그대로 허수로 — 칼 든 모습과 닿는 때를 이어 가고, 발구름을 이미 정했으면 그 거리도 그대로
    // (예전엔 발구름을 새로 정해 한 칸에 20cm쯤 튀고 더 들어갔음)
    const a = this.attack, keep = ['t', 'from', 'swung', 'su', 'ls', 'im'];
    if (prev.locked) keep.push('locked', 'L', 'adj', 'Lmin', 'x0', 'z0', 'ox0', 'lz');
    for (const k of keep) a[k] = prev[k];
    if (!prev.locked) return;
    // 손목은 허수보다 가까운 거리를 노리고 들어가므로, 그만큼 이어지는 머리의 발구름을 줄임 (안 그러면 머리가 너무 붙어 맞음)
    const A = a.spec, base = a.back ? A.hiki : A.lunge;
    a.closer = prev.L - clamp((prev.ox0 - prev.x0) * this.facing - a.ideal, base - A.adj, base + A.adj);
  }
  /* 허수 손목이 닿는 순간 — 맞히지 않고 상대 칼을 끌어내린 뒤 바로 머리 (발구름을 다시 정함)
     상단·이도류(kotemenReach)는 손목에 닿은 자세에서 이어 감 — 칼을 머리 위에서 내리니, 그러지 않으면 반쯤 내리다 만 것처럼 보임 */
  chainMen(opp, match) {
    const prev = this.attack;
    if (match && match.onFeint) match.onFeint(this, opp);
    const A = Object.assign({}, this.spec('men'), KOTEMEN.men);
    if (prev.closer) { A.lunge -= prev.closer; A.hiki -= prev.closer; }   // 손목에서 바꾼 손목머리 — 손목이 더 들어간 만큼 덜 들어감 (toKotemen)
    this.attack = {
      type: 'men', kotemen: true, chain: true, t: 0, id: this.nextAttackId(), back: prev.back, side: prev.side, kaeshi: false, counter: false, spec: A,
      ideal: A.ideal + opp.targetShift('men'),
      su: A.startup, im: A.impact, tot: A.total, ls: A.lungeStart,
      locked: false, L: 0, x0: this.x, z0: this.z, ox0: opp.x, lz: 0, rz: 0,
      resolved: false, result: null, extra: 0, deflected: false,
      from: Object.assign({}, STANCES[this.stance].kotemenReach ? this.aimHit(prev, opp) : this.pose), cutFrom: null, swung: false, xi: this.x, zi: this.z, aim: null,
    };
    this.attackId = this.attack.id;
  }

  /* 받아허리 — 상대 칼을 받았으니(또는 기다릴 만큼 기다렸으니) 손목을 돌려 허리를 벰 */
  beginKaeshiCut() {
    const a = this.attack;
    if (!a || !a.kaeshi || a.t >= a.su) return;
    a.su = a.t;
    a.ls = a.t;
    a.im = a.t + KAESHI.cut;
    a.tot = a.im + KAESHI.after;
    a.cutFrom = Object.assign({}, this.pose);
  }

  updateAttack(dt, opp, match) {
    const a = this.attack, A = a.spec, f = this.facing;
    const px = this.x, pz = this.z;
    a.t += dt;
    if (a.kaeshi && a.t < a.su) {
      if (a.t >= KAESHI.recvMax || !opp.attack || opp.attack.resolved) this.beginKaeshiCut();
      else {
        this.z = a.z0 + a.rz * easeOut(clamp(a.t / 0.15, 0, 1));
        return;
      }
    }
    if (!a.swung && a.t >= (a.kaeshi ? a.su : a.su * 0.6)) { a.swung = true; Sound.fx.swing(); }
    // 발구름 거리 결정 — 상대와의 거리에 맞춰 adj 범위 안에서 자동 보정
    if (!a.locked && a.t >= a.ls) {
      a.locked = true;
      const need = (opp.x - this.x) * f - a.ideal;
      const base = a.back ? A.hiki : A.lunge;
      a.adj = A.adj + (a.counter ? CONFIG.GUARD.counterAdj : 0);
      a.L = clamp(need, base - a.adj, base + a.adj);
      // 빼면서 치기는 뒤쪽 경계선을 넘지 않을 만큼만 물러남
      a.Lmin = a.back ? -Math.max(0, CONFIG.COURT_HALF - 0.45 + this.x * f) : -Infinity;
      a.L = Math.max(a.L, a.Lmin);
      a.x0 = this.x; a.z0 = this.z; a.ox0 = opp.x;
      // 옆걸음(W·S)을 함께 누르면 치면서 옆으로 맞춤. 받아허리는 상대 쪽으로 저절로 맞춤
      a.lz = a.kaeshi ? clamp(opp.z - this.z, -0.3, 0.3) : a.side * (a.type === 'do' ? 0.32 : 0.24);
    }
    if (a.locked && !a.resolved) {
      const p = clamp((a.t - a.ls) / Math.max(0.03, a.im - a.ls), 0, 1);
      const base = a.back ? A.hiki : A.lunge;
      const track = (opp.x - a.ox0) * f * 0.35;   // 상대가 움직이면 조금만 따라감
      const L = Math.max(a.Lmin, clamp(a.L + track, base - a.adj - 0.1, base + a.adj + 0.1));
      const e = easeOut(p);
      this.x = a.x0 + f * L * e;
      this.z = a.z0 + a.lz * e;
    }
    if (!a.resolved && a.t >= a.im && a.feint) {   // 손목머리의 허수 손목 — 맞히지 않고 머리로
      this.vx = (this.x - px) / dt;
      this.vz = (this.z - pz) / dt;
      this.chainMen(opp, match);
      return;
    }
    if (!a.resolved && a.t >= a.im) {
      a.resolved = true;
      a.xi = this.x; a.zi = this.z;
      match.onImpact(this, opp);
      this.planFollow(opp);
    }
    // 잔심 — planFollow에서 정한 대로 빠져나가거나, 물러나거나, 몸으로 부딪힘
    if (a.resolved) {
      if (a.press && opp.state === 'attack') {   // 막은 쪽이 받아쳤으면 그 자리에서 멈춤
        a.press = false;
        a.fx = (this.x - a.xi) * f;
        a.fdur = Math.max(1e-3, a.t - a.im);
      }
      const q = clamp((a.t - a.im) / a.fdur, 0, 1);
      const e = a.pass ? 1 - Math.pow(1 - q, 1.7) : a.press ? q * q * q : easeOut(q);   // 막혀서 밀고 들어갈 때는 머뭇거리다 마지막에 몸으로 부딪힘
      this.x = a.xi + f * a.fx * e;
      this.z = a.zi + a.fz * (a.pass ? easeOut(clamp(q / 0.28, 0, 1)) : e);   // 옆으로는 먼저 비켜 상대 몸을 피함
    }
    this.vx = (this.x - px) / dt;
    this.vz = (this.z - pz) / dt;
    if (a.t >= a.tot + a.extra) {
      this.state = 'idle';
      this.attack = null;
      this.vx = this.vz = 0;
    }
  }

  /*
   * 친 뒤 어떻게 빠지나 (잔심)
   *  빼면서 치기: 몇 걸음 크게 물러나며 칼을 세워 상대를 겨눔
   *  머리·허리가 맞음(스침 포함): 상대 옆을 지나 쭉 빠져나감 — 허리는 벤 쪽인 내 왼쪽, 머리는 내 오른쪽 옆. W·S를 누르고 쳤으면 그쪽
   *  막기·짧은 칼에 막힘: 그대로 밀고 들어가 코등이 싸움. 처음엔 천천히 들어가 막은 쪽이 받아칠 틈이 있고, 받아치면 그 자리에서 멈춤
   *  튕겨났거나 받아허리에 받힘: 그 자리에서 멈춤
   *  손목, 겨눈 칼끝에 걸림, 너무 붙어서 침: 그대로 들어가 몸으로 부딪힘(몸받음) → 코등이 싸움
   *  찌름: 칼끝을 겨눈 채 조금 물러남
   *  경계선이 가까우면 선을 넘지 않을 만큼만 감 (상대 뒤에 자리가 없으면 빠져나가지 않음)
   */
  planFollow(opp) {
    const a = this.attack, A = a.spec, f = this.facing, N = CONFIG.NUKE;
    const J = a.result || {}, c = J.contact;
    const lim = CONFIG.COURT_HALF - 0.45;            // 발이 선 밖으로 나가지 않는 몸 중심 위치
    const ahead = (opp.x - a.xi) * f;                // 상대까지 남은 거리
    const room = Math.max(0, lim - a.xi * f), roomBack = Math.max(0, lim + a.xi * f);
    a.fx = Math.min(A.follow, room);
    a.fz = 0;
    a.fdur = Math.max(0.05, (a.tot - a.im) * 0.75);
    a.pass = false;
    a.nuke = null;
    if (a.back) {
      a.fx = -Math.min(N.hiki, roomBack);
      a.fdur = N.hikiTime;
      a.nuke = a.type === 'tsuki' ? 'tsukiZan' : 'hikiZan';
    } else if (a.type === 'tsuki') {   // 찌름 — 빠져나가지도 몸으로 부딪히지도 않고, 칼끝을 겨눈 채 조금 물러남
      a.fx = -Math.min(0.3, roomBack);
      a.fdur = 0.32;
      a.nuke = 'tsukiZan';
    } else if ((c === 'hit' || c === 'graze') && a.type !== 'kote' && room >= ahead + N.room) {
      const side = a.side || (a.type === 'do' ? -f : f);
      const zl = CONFIG.COURT_HALF - 0.3;
      a.pass = true;
      a.passSide = side;
      a.fx = Math.min(ahead + N.beyond, room);
      a.fz = clamp(opp.z + side * N.dz, -zl, zl) - a.zi;
      a.fdur = N.time * (0.55 + 0.45 * a.fx / (ahead + N.beyond));
      a.nuke = a.type === 'do' ? 'doNuke' : 'menNuke';
    } else if (c === 'deflect' && J.blocked) {
      if (J.perfect || opp.state === 'attack') a.fx *= 0.25;   // 튕겨났거나 상대가 받아 베는 중
      else {
        a.fx = Math.min(clamp(ahead - CONFIG.TSUBA.dist, 0, N.crash), room);
        a.fdur = N.press;
        a.press = true;
      }
    } else if (c !== 'whiff') {
      // 손목, 겨눈 칼끝에 걸림, 너무 붙어서 침, 상대 뒤에 자리가 없음 — 그대로 들어가 몸으로 부딪힘
      a.fx = Math.min(clamp(ahead - CONFIG.TSUBA.dist, 0, N.crash), room);
    }
    a.extra = Math.max(a.extra, a.im + a.fdur + 0.12 - a.tot);   // 다 빠져나갈 때까지 공격이 이어짐
  }

  updatePose(dt, opp) {
    if (this.state === 'attack') {
      this.pose = this.attackPose(opp);
      const sp = Math.hypot(this.vx, this.vz);
      if (this.attack.resolved && sp > 0.3) this.gait(this.pose, dt, sp);   // 빠져나가거나 물러나는 발놀림
      return;
    }
    let target, k = 0.3;
    if (this.state === 'stun') { target = this.stunPose; k = 0.4; }
    else if (this.motion) { target = this.motionPose(dt); k = 1; }
    else if (this.scriptPose) { target = this.P(this.scriptPose); k = 0.1; }
    else if (this.guard) { target = this.P(GUARD_POSE[this.guard.type] || 'guardMen'); k = 0.5; }
    else if (this.tsuba) { target = this.P(this.pushT > 0 ? 'tsubaPush' : this.brokenT > 0 ? 'tsubaBroken' : 'tsuba'); k = 0.25; }
    else target = this.poses.idle;
    const P = Object.assign({}, target);
    if (this.tsuba && this.state !== 'stun') P.lhx += (this.tsubaGap - CONFIG.TSUBA.dist) / 2;   // 두 사람 코등이가 가운데에서 만나게
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 0.06 && this.state !== 'stun') this.gait(P, dt, sp);
    if (target === this.poses.idle) {   // 칼끝이 살아 있게 — 미세한 움직임
      P.sword += 0.022 * Math.sin(this.breath * 2.2);
      P.lhy += 0.005 * Math.sin(this.breath * 2.2 + 0.6);
    }
    if (this.turn) {   // 돌아서는 동안 칼끝을 조금 세움
      const q = Math.sin(Math.PI * clamp(this.turn.t / this.turn.dur, 0, 1));
      P.sword += 0.4 * q;
      P.lhy += 0.05 * q;
      P.hipY -= 0.015 * q;
    }
    this.jolt(P);
    lerpPose(this.pose, P, 1 - Math.pow(1 - k, dt * 60), this.pose);
  }

  /* 발놀림 — 걷거나 빠져나가는 속도(sp)만큼 발을 번갈아 내딛음 (보내걸음이라 발이 엇갈리지 않음) */
  gait(P, dt, sp) {
    this.walkPhase += dt * (5 + sp * 3.5);
    const amt = clamp(sp / 1.6, 0.3, 1);
    const s1 = Math.sin(this.walkPhase), s2 = Math.sin(this.walkPhase - 1.3);
    const lateral = Math.abs(this.vz) > Math.abs(this.vx);
    P.front += (lateral ? 0.015 : 0.055) * s1 * amt;
    P.back += (lateral ? 0.015 : 0.055) * s2 * amt;
    P.hipY -= 0.012 * Math.abs(s1) * amt;
    P.heel = clamp(P.heel + 0.25 * s2 * amt, 0, 1);
  }

  /* 상대 칼을 막아 낸 순간 칼과 손이 눌렸다 돌아옴 */
  jolt(P) {
    if (this.blockJolt <= 0) return;
    const j = this.blockJolt;
    P.sword -= 0.3 * j;
    P.lhy -= 0.05 * j;
    P.lean -= 0.03 * j;
  }

  attackPose(opp) {
    const a = this.attack;
    const hit = this.aimHit(a, opp);
    let P;
    if (a.kaeshi && a.t < a.su) P = lerpPose(a.from, this.P('kaeshiRecv'), easeOut(clamp(a.t / 0.08, 0, 1)));
    else if (a.t < a.im) P = this.swingPose(a, hit);
    else if (a.t < a.im + 0.08) P = Object.assign({}, hit);
    else if (a.nuke) {
      // 빠져나가기·물러나기 — 친 자세에서 잔심 자세로 바꿔 이어 가다가, 끝나기 전에 겨눔으로 돌아옴
      const end = a.tot + a.extra, t1 = a.im + 0.08, nk = this.P(a.nuke);
      const ret = Math.min(0.35, (end - t1) * 0.4);
      if (a.t < end - ret) P = lerpPose(hit, nk, easeOut(clamp((a.t - t1) / 0.18, 0, 1)));
      else P = lerpPose(nk, this.poses.idle, easeInOut(clamp((a.t - end + ret) / ret, 0, 1)));
    } else {
      const span = Math.max(0.05, a.tot + a.extra - a.im - 0.08);
      P = lerpPose(hit, this.poses.idle, easeInOut(clamp((a.t - a.im - 0.08) / span, 0, 1)));
    }
    if (a.deflected && a.t > a.im) {   // 막혀서 칼이 튕김
      const q = Math.sin(clamp((a.t - a.im) / 0.3, 0, 1) * Math.PI);
      P.sword += q * 0.55;
      P.lhy += q * 0.06;
    }
    if (a.back) { P.lean -= 0.1; P.front -= 0.12; P.back -= 0.08; }
    this.jolt(P);
    return P;
  }

  /* 칼을 들었다가(su) 치는(im) 자세 */
  swingPose(a, hit) {
    if (a.type === 'do') {
      // 허리: 오른쪽 어깨 위로 들기 → 오른쪽 위에서 왼쪽 아래로 비스듬히 벰. 받아허리는 받은(막은) 자세에서 바로 손목을 돌려 벰
      const doUp = this.P('doUp'), doMid = this.P('doMid');
      if (!a.kaeshi && a.t < a.su) return lerpPose(a.from, doUp, easeOut(a.t / a.su));
      const start = a.kaeshi ? a.cutFrom : doUp;
      const mid = a.su + (a.im - a.su) * 0.35;
      if (a.t < mid) return lerpPose(start, doMid, easeInOut((a.t - a.su) / (mid - a.su)));
      return lerpPose(doMid, hit, (a.t - mid) / (a.im - mid));   // 끝까지 빠르게
    }
    // 손목머리의 머리는 허수 손목에서 kmUp으로 들었다가 침 (상단은 두 손으로 들었다가 내리며 오른손을 놓아 한 손으로)
    const up = this.P(a.chain ? 'kmUp' : a.type + 'Up');
    if (a.t < a.su) return lerpPose(a.from, up, easeOut(a.t / a.su));
    return lerpPose(up, hit, easeIn((a.t - a.su) / (a.im - a.su)));
  }

  /* 치는 순간 죽도가 실제 부위에 닿아 보이도록 각도를 맞춤 (칼을 옆으로 돌린 만큼 짧아 보이는 것까지 계산)
     상단 상대의 손목은 머리 위에 있으니 머리 치듯 위로 침 */
  aimHit(a, opp) {
    if (a.resolved && a.aim) return a.aim;
    const tp = opp.targetPoint(a.type);
    const tx = (tp.x - this.x) * this.facing, ty = tp.y + (a.type === 'men' ? 0.02 : 0);
    const name = a.type === 'kote' && ty > 1.5 ? 'menHit' : a.type + 'Hit';
    const base = a.feint && a.morote ? POSES[name] : this.P(name);   // 두 손 허수 손목은 두 손 그림(중단의 손목·머리)
    const yw = base.yaw * this.facing;   // 화면 기준 (카메라 쪽 +)
    const cy = Math.cos(yw), sy = Math.sin(yw) * YAW_DROP;
    const px = base.lhx - Math.cos(base.sword) * cy * base.grip;
    const py = base.lhy - (Math.sin(base.sword) - sy * Math.cos(base.sword)) * base.grip;
    const ang = clamp(Math.atan2((ty - py) * cy + sy * (tx - px), tx - px), base.sword - 0.4, base.sword + 0.4);
    a.aim = Object.assign({}, base, { sword: ang });
    return a.aim;
  }

  /* 허리를 베어 칼이 내 왼쪽(상대 오른쪽 허리)으로 가 있음 — 그리는 순서를 정할 때 씀 */
  get cutsLeft() {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.type !== 'do' || this.pose.yaw >= -0.1) return false;
    return !a.pass || a.passSide === -this.facing || a.t <= a.im + 0.1;   // 내 오른쪽 옆으로 빠져나가면 벨 때만
  }

  /* 공격 번호 — 시합마다 1부터 셈 (온라인은 두 기기가 같은 번호를 써야 함). 시합 밖에서 보여 주기만 하는 선수는 전체 번호 */
  nextAttackId() { return this.seq ? ++this.seq.n : ++ATTACK_SEQ; }

  /* 칼끝 궤적 — 허리는 비스듬히 베고 지나간 자리가 잘 보이도록 더 넓고 오래 남김 */
  updateTrail(dt) {
    for (const p of this.trail) p.age += dt;
    while (this.trail.length && this.trail[0].age > this.trailLife) this.trail.shift();
    if (this.state !== 'attack') return;
    const a = this.attack;
    if (a.t < (a.kaeshi ? a.su : a.su * 0.7) || a.t > a.im + 0.05) return;
    const f = this.facing, J = solvePose(this.pose, f);
    const k = a.type === 'do' ? 0.2 : 0.6;
    this.trailLife = a.type === 'do' ? 0.22 : 0.1;
    this.trailDo = a.type === 'do';
    this.trail.push({
      age: 0,
      tx: this.x + J.tip.x * f, ty: J.tip.y,
      mx: this.x + (J.pommel.x + J.dir.x * k) * f, my: J.pommel.y + J.dir.y * k,
      z: this.z,
    });
  }
}
