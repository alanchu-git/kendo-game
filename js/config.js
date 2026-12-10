'use strict';
/*
 * 전국 사회인 검도 대회 — 게임 설정
 * 숫자만 바꿔도 룰·난이도·속도를 조정할 수 있습니다. (시간 = 초, 거리 = m)
 */

const CONFIG = {
  W: 1280,
  H: 720,
  STEP: 1 / 60,

  // ── 시합 규칙 (대한검도회 '검도 경기·심판 규칙' 2023 기준) ──
  MATCH_TIME: 300,        // 시합 시간 5분 (제6조). 연장은 시간 제한 없이 먼저 한 판 (제7조)
  POINTS_TO_WIN: 2,       // 삼판승부 — 두 판을 먼저 따면 승리 (제7조)
  HANSOKU_LIMIT: 2,       // 반칙 두 번이면 상대에게 한 판, 한 경기 동안 누적 (제20조)
  COURT_HALF: 5.5,        // 경기장 11m × 11m — 중심에서 경계선까지 5.5m (제2조)
  START_LINE: 1.4,        // 개시선 — 중심에서 1.4m, 길이 50cm (세칙 제1조 제1도)
  START_X: 1.75,          // 개시선에 섰을 때 몸 중심 위치
  // 코등이 싸움(몸이 붙은 채)이 이만큼 이어지면 주심이 '헤어져'. 규칙에는 정해진 초가 없고 주심이 '膠着(교착)'으로 보면 선언함.
  // 일본 고교의 옛 지침(2008~2010 무렵, '10초 안에 기술이 없으면 서로 헤어진다', 10초는 어림)을 따름. 2020년부터는 초를 정하지 않음.
  // 게임에서는 붙어 있는 시간을 셈 — 치더라도 떨어지지 않으면 이어서 세고, WAKARE_APART(m)보다 멀리 떨어지면 처음부터
  WAKARE_TIME: 10,
  WAKARE_APART: 1.5,
  AIUCHI_WINDOW: 0.12,    // 이 시간 안에 둘 다 유효타면 동시 타격(무효)

  // ── 몸 ──
  BODY_MIN_DIST: 0.62,    // 몸끼리 이보다 가까워질 수 없음
  BODY_DEPTH: 0.42,       // 옆으로 이만큼 안쪽이면 같은 줄 — 몸이 붙었다고 봄 (코등이 싸움·헤어져)
  BODY_PASS: [0.25, 0.5], // 옆으로 앞의 값보다 비켜서면 덜 부딪히기 시작해, 뒤의 값이면 서로 옆을 지나갈 수 있음
  TURN_TIME: 0.3,         // 상대가 등 뒤로 가면 돌아서는 데 걸리는 시간

  // ── 친 뒤 빠져나가기 (잔심) ──
  //  머리·허리가 맞으면 상대 옆을 지나 쭉 빠져나간 뒤 돌아섬 (허리는 벤 쪽인 내 왼쪽, 머리는 내 오른쪽 옆. W·S로 바꿀 수 있음)
  //  beyond: 상대를 지나 더 가는 거리, dz: 지나갈 때 옆으로 비키는 거리, time: 빠져나가는 시간, room: 상대 뒤에 이만큼 자리가 없으면 빠져나가지 않음
  //  hiki·hikiTime: 빼면서 치기는 친 뒤 이만큼 크게 물러나며 칼끝으로 상대를 겨눔
  //  crash: 막히거나 너무 붙어 쳤으면 그대로 들어가 몸으로 부딪힘(코등이 싸움) — 앞으로 가는 최대 거리
  NUKE: { beyond: 2.0, dz: 0.52, time: 0.95, room: 1.0, hiki: 1.1, hikiTime: 0.5, crash: 1.0, press: 0.5 },

  // ── 코등이 싸움 (몸이 붙어 서로 코등이를 맞댐) ──
  //  enter·exit: 몸 중심 거리가 enter보다 가까우면 들어가고 exit보다 멀어지면 풀림, dist: 붙어 있을 때 거리
  //  앞으로 누르면 밀기 — push초 동안 상대를 shove(m)만큼 밀고 손이 올라가 허리가 열림(뒤 recover초까지),
  //  밀린 상대는 broken초 동안 자세가 무너져 머리·손목이 열림. 다시 밀려면 cool초
  //  뒤로 누르며 치면 빼면서 치기(퇴격 기술), 뒤로만 누르면 스스로 물러나 헤어짐
  TSUBA: { enter: 1.0, exit: 1.15, dist: 0.8, push: 0.35, recover: 0.25, shove: 0.16, broken: 0.5, cool: 0.9 },

  // ── 발놀림 (m/s, m/s²) ──
  MOVE: { fwd: 2.1, back: 2.0, side: 1.75, accel: 16, decel: 22 },

  // ── 판정: 타격 점수(0~1) → 깃발을 드는 심판 수 ──
  FLAG: { three: 0.80, two: 0.52, one: 0.30 },

  // ── 막기 (Space를 누르고 있는 동안) ──
  //  ready   : 칼을 들어 막는 자세가 되기까지
  //  switch  : 상대가 치는 부위(머리·손목)로 칼이 자동으로 옮겨 가는 시간
  //  perfect : 누른 지 이 시간 안에 막으면 튕겨내기 — 상대가 stagger초 더 무너짐
  //  moveMul : 막는 동안 발놀림 속도 배수
  //  counter : 막아 낸 뒤 이 시간 안에 치면 받아치기 — 발구름 거리가 counterAdj(m)만큼 더 넉넉하게 저절로 맞춰짐
  //            이때 L이면 받아허리 (이미 상대 칼을 받았으니 바로 허리를 벰)
  GUARD:{ ready: 0.06, switch: 0.06, perfect: 0.22, stagger: 0.34, moveMul: 0.55, counter: 0.5, counterAdj: 0.55 },
};

/*
 * 심판 구호 — 대한검도회 규칙 제37조 별표의 선고 용어
 * 유효 타격은 부위 이름만 부릅니다 (예: '머리'). 무효 타격은 구호 없이 깃발을 앞 아래에서 좌우로 흔듭니다.
 */
const CALLS = {
  start: '시작',
  resume: '계속',
  stop: '중지',
  second: '두판째',       // 첫 한 판이 나온 뒤
  decider: '승부',        // 서로 한 판씩일 때
  win: '승',              // 승패가 정해졌을 때
  encho: '연장 시작',
  wakare: '헤어져',
  hansoku: (n) => `반칙 ${n}번`,
  cancel: '상쇄',         // 동시 반칙
  draw: '비김',           // 단체전 개인 시합 — 시간이 끝나 판 수가 같음 (주심은 두 깃발을 앞 위에서 엇갈림)
  daihyo: '대표전',
};

/*
 * 심판기 색 — 대한검도회 규칙은 홍기·백기(주심은 오른손 홍기, 왼손 백기 / 부심은 반대)입니다.
 * 이 게임은 도복 색에 맞춰 청기·백기를 씁니다. 홍·백으로 바꾸려면 blue의 flag를 '#c8262a', flagName을 '홍'으로.
 */
const SIDE = {
  white: { flag: '#f7f6f0', flagEdge: '#bdb9ad', flagName: '백' },
  blue:  { flag: '#2b63cc', flagEdge: '#173f8a', flagName: '청' },
};

const GAME_NAME = '전국 사회인 검도 대회';
const TOURNAMENT_NAME = '제27회 전국 사회인 검도 대회';
const ROUND_NAMES = ['32강', '16강', '8강', '4강', '결승'];

/* 단체전 — 3인조(선봉·중견·주장) 16팀, 16강부터 결승까지 네 경기 (대한검도회 규칙 제8조 승자수법)
 *  이긴 사람 수 → 같으면 딴 판 수 → 같으면 대표전(시간 제한 없이 한 판 승부, 플레이어가 나감)
 *  단체전 개인 시합은 시간이 끝나 판 수가 같으면 비김 (연장 없음) */
const TEAM_POS = ['선봉', '중견', '주장'];
const TEAM_ROUND_NAMES = ['16강', '8강', '4강', '결승'];
const TEAM_ROUND_SKILL = [0.5, 1.5, 2.25, 3];   // 회전마다 상대 팀 실력 (자리마다 조금씩 다름 — team.js)
const TEAM_MATCH_TIME = 180;   // 단체전 개인 시합 3분 — 규칙 제6조는 5분을 '기준'으로 하고 대회가 정함 (대표전은 시간 제한 없음)
/* NPC끼리의 단체전 시합(팀 동료 대 상대)은 서로 신중하게 — 공격·데바나·받아치기를 줄이고 거리를 더 둠.
 * 그대로 두면 NPC끼리는 1분도 안 돼 두 판이 나서 비김·대표전이 거의 생기지 않음. c는 실력에 따라 0(약함)~1(셈)
 *  kamae: 자세가 단단함 — 맞는 쪽의 빈틈에 곱함. 겨누기만 오래 하지 않고(AI_QUIET) 자주 치되, 깨끗한 한 판은 드묾 */
const TEAM_CALM = (c) => ({
  aggression: lerp(0.45, 0.3, c), debana: lerp(0.45, 0.25, c), punish: lerp(0.55, 0.35, c),
  precision: lerp(0.06, 0.14, c), hover: lerp(0.2, 0.3, c), aggr: lerp(0.6, 0.5, c), kamae: lerp(0.66, 0.6, c),
});

/* 아무도 치지 않고 겨누기만 하는 시간 — 길어지면 NPC가 거리를 좁혀 먼저 들어가고, 상대가 밀고 와도 물러나지 않음.
 * 규칙: 고의로 경기 시간을 낭비하는 행위는 반칙 (세칙 제16조 6호) — 실제 시합에서는 몇십 초씩 겨누기만 하지 않음.
 * start초부터 들어갈 마음이 커져 full초에는 생각할 때마다 press만큼의 확률로 들어감 */
const AI_QUIET = { start: 6, full: 16, press: 0.2 };

/* 타격 부위 — mark는 득점 기록판 표시 (규칙 운영요령 표시 방법: ㉤ 머리, ㉦ 손목, ㉭ 허리, ㅉ 찌름, ㉥ 반칙) */
const TARGETS = {
  kote: { name: '손목', mark: 'ㅅ', key: 'J' },
  men:  { name: '머리', mark: 'ㅁ', key: 'K' },
  do:   { name: '허리', mark: 'ㅎ', key: 'L' },
  tsuki: { name: '찌름', mark: 'ㅉ', key: 'I' },
  hansoku: { name: '반칙', mark: 'ㅂ', key: '' },
};

/*
 * 타격 기술 (시간 = 공격 시작부터 초)
 *  startup  : 칼을 들어 올리는 시간 (이때 내 빈틈이 생김)
 *  impact   : 칼이 닿는 순간
 *  total    : 자세를 되찾기까지
 *  lunge    : 기본 발구름 거리, adj: 거리를 자동으로 맞춰 주는 폭(±)
 *  hiki     : 뒤로 빼면서 칠 때 이동 거리
 *  ideal    : 맞는 순간 두 사람 몸 중심 사이 거리 — 죽도 앞쪽 1/3(타격부)이 정확히 닿는 거리
 *  perfectTol / validTol : ideal에서 벗어나도 되는 범위
 */
const ATTACKS = {
  kote: { startup: 0.10, impact: 0.18, total: 0.52, lungeStart: 0.05, lunge: 0.45, adj: 0.18, hiki: -0.40, ideal: 1.76, perfectTol: 0.09, validTol: 0.24, follow: 0.22 },
  men:  { startup: 0.14, impact: 0.24, total: 0.62, lungeStart: 0.07, lunge: 0.75, adj: 0.22, hiki: -0.45, ideal: 1.40, perfectTol: 0.09, validTol: 0.24, follow: 0.38 },
  do:   { startup: 0.17, impact: 0.29, total: 0.72, lungeStart: 0.09, lunge: 0.62, adj: 0.18, hiki: -0.40, ideal: 1.36, perfectTol: 0.09, validTol: 0.24, follow: 0.42, alignTol: 0.22 },
  // 찌름 — 겨눈 칼끝을 그대로 상대 목(찌름막이)으로 곧게 뻗음. 가장 빠르지만 맞는 거리·줄이 좁음. 친 뒤 빠져나가지 않고 칼끝을 겨눈 채 물러남
  tsuki: { startup: 0.07, impact: 0.15, total: 0.60, lungeStart: 0.04, lunge: 0.50, adj: 0.16, hiki: -0.35, ideal: 1.58, perfectTol: 0.07, validTol: 0.18, follow: 0, alignTol: 0.08 },
};
// alignTol: 옆으로 이만큼 어긋나도 제대로 맞음 (없으면 0.12). 허리는 옆으로 베므로 넉넉함. 여기에 0.28을 더한 것보다 어긋나면 헛침

/*
 * 받아허리 — 상대 머리·손목을 받아 막고, 손목을 돌려 허리를 옆으로 벤 뒤 빠져나감. 두 가지로 나감
 *  1) 막아 낸 직후(GUARD.counter초 안에) L — Space로 막고 '딱' 소리가 나면 L. 바로 cut초 뒤에 허리를 벰
 *  2) 상대가 머리·손목을 치는 중에 L — 받는 동안(최대 recvMax초) 머리·손목은 막혀 있고, 상대 칼을 받은 순간 cut초 뒤에 벰
 *  허리를 치는 기술이라 막기로는 막을 수 없음
 */
/*
 * 찌름 — 중단만 씀 (상단·이도류는 찌르지 않음). 타격 게이지가 가득(max) 차야 I로 나감, 쓰면 비워짐
 *  게이지는 공격 시도(헛친 것 말고 칼이 닿은 것)와 막아 낸 것마다 한 칸. 한 시합 동안 남고 다음 시합에서 비워짐
 */
const TSUKI = { max: 5 };

/*
 * 손목머리 — J를 누르고 그 손목이 닿기 전에 K (함께 눌러도 됨): 이미 나간 손목이 허수로 바뀌어 그대로 이어 감 (fighter.toKotemen)
 *  window: K를 먼저 눌렀을 때 J를 함께 누른 것으로 치는 틈. 손목이 먼저면 닿기 전까지 받음 — 휴대폰에서 차례로 눌러도 나가게
 *  손목은 허수(득점 없음): 빠르게 손목을 쳐 상대 칼·막기를 손목 쪽으로 끌어내리고(fool초 동안 머리로 못 돌아옴),
 *  한 걸음 더 들어가며 머리를 침. 두 번 들어가니 머리만 칠 때보다 먼 거리에서 시작함
 *  속는 것은 손목을 막으려고 칼을 움직인 상대뿐 — 막고 있었거나(Space·NPC 막기) 받아허리로 받으려던 상대.
 *  가만히 겨누고 있던 상대는 속지 않아, 이어 오는 머리는 보통 머리처럼 막히거나 받힘
 *  flinch: 가만히 겨누던 NPC가 움찔해 속는 정도 [가장 약함, 가장 셈]
 *  read  : NPC가 허수를 알아보고 손목은 두고 머리를 받는 정도 (받아허리 또는 머리 막기) [가장 약함, 가장 셈]
 *  feint: 허수 손목 (자세별 손목 수치에서 바뀌는 값, idealAdd는 손목 맞는 거리에 더함)
 *  men  : 이어 치는 머리 (자세별 머리 수치에서 바뀌는 값)
 */
const KOTEMEN = {
  window: 0.12, fool: 0.28, flinch: [0.45, 0.08], read: [0.1, 0.5],
  feint: { startup: 0.08, impact: 0.15, lungeStart: 0.03, lunge: 0.40, adj: 0.20, idealAdd: 0.14 },
  men: { startup: 0.06, impact: 0.19, lungeStart: 0, lunge: 0.70, adj: 0.25, total: 0.58 },
};

const KAESHI = { recvMax: 0.30, cut: 0.12, after: 0.50, lunge: 0.15, adj: 0.35, hiki: -0.30, ideal: 1.20, perfectTol: 0.12, validTol: 0.30, follow: 0.55, alignTol: 0.30 };

/*
 * 빈틈 — 맞는 사람이 무엇을 하고 있었는지에 따라 각 부위가 얼마나 열려 있는지 (0~1)
 *  idle: 중단 자세로 가만히 / fwd: 앞으로 들어오는 중 / back: 물러나는 중 / side: 옆걸음
 *  su_*: 공격하려고 칼을 드는 중 / act_*: 치는 중 / recover: 친 뒤 회복 중
 *  찌름(tsuki): 가만히 겨눈 칼끝은 중심을 지켜 잘 안 들어감. 다가오는 순간(데바나)·칼을 드는 순간·막기(손을 들어 목이 열림)에 잘 들어감
 */
const OPENNESS = {
  idle:     { kote: 0.55, men: 0.53, do: 0.36, tsuki: 0.45 },
  close:    { kote: 0.50, men: 0.50, do: 0.50, tsuki: 0.25 },
  fwd:      { kote: 0.86, men: 0.84, do: 0.60, tsuki: 0.95 },
  back:     { kote: 0.60, men: 0.62, do: 0.45, tsuki: 0.55 },
  side:     { kote: 0.58, men: 0.60, do: 0.60, tsuki: 0.55 },
  su_kote:  { kote: 0.60, men: 1.00, do: 0.75, tsuki: 0.90 },
  su_men:   { kote: 1.00, men: 0.72, do: 1.00, tsuki: 1.00 },
  su_do:    { kote: 0.92, men: 1.00, do: 0.50, tsuki: 1.00 },
  act_kote: { kote: 0.60, men: 0.95, do: 0.75, tsuki: 0.70 },
  act_men:  { kote: 0.85, men: 0.75, do: 0.95, tsuki: 0.90 },
  act_do:   { kote: 0.85, men: 0.95, do: 0.55, tsuki: 0.95 },
  su_tsuki: { kote: 0.80, men: 0.85, do: 0.85, tsuki: 0.60 },
  act_tsuki: { kote: 0.75, men: 0.80, do: 0.85, tsuki: 0.60 },
  recover:  { kote: 0.88, men: 0.92, do: 0.88, tsuki: 0.80 },
  stun:     { kote: 0.90, men: 0.95, do: 0.90, tsuki: 0.85 },
  // 막기: 손목·머리는 칼이 자동으로 옮겨 가 막음(0). 손을 들어 막는 동안 허리는 활짝 열림 — 허리는 막을 수 없음. 손이 올라가 목(찌름)도 열림
  guard:    { kote: 0.00, men: 0.00, do: 1.00, tsuki: 0.95 },
  // 받아허리로 상대 칼을 받는 중
  kaeshi:   { kote: 0.00, men: 0.00, do: 0.90, tsuki: 0.90 },
  // 코등이 싸움 — 손이 붙어 있어 빈틈이 적음 / 밀어붙이는 중: 손이 올라가 허리가 열림 / 밀려서 무너짐: 손이 들려 머리·손목이 열림
  tsuba:    { kote: 0.45, men: 0.50, do: 0.45, tsuki: 0.00 },
  push:     { kote: 0.55, men: 0.55, do: 0.95, tsuki: 0.30 },
  broken:   { kote: 0.82, men: 0.92, do: 0.60, tsuki: 0.80 },
  // 손목머리의 허수 손목에 칼이 끌려 내려감 (겨눔·막기·받아허리로 받는 중이었어도) — 머리가 열림
  fooled:   { kote: 0.40, men: 0.78, do: 0.70, tsuki: 0.60 },
  // 빠져나간 뒤 돌아서는 중
  turn:     { kote: 0.85, men: 0.90, do: 0.85, tsuki: 0.85 },
};

/* 타격 부위가 있는 곳 — 몸 중심에서 상대 쪽으로 x, 높이 y (m). 자세에 따라 STANCES의 target이 대신함 */
const TARGET_AT = { men: { x: 0.05, y: 1.72 }, kote: { x: 0.47, y: 1.10 }, do: { x: 0.08, y: 1.13 }, tsuki: { x: 0.10, y: 1.47 } };

/*
 * 자세(카마에) — 플레이어는 제목 화면에서 고르고, NPC는 대회마다 정해짐
 *  attacks : 이 자세에서 치는 기술 — ATTACKS에서 바뀌는 값만 적음. power는 판정 점수에 곱함(한 손 타격은 조금 약함)
 *  open    : 이 자세로 서 있거나 움직이는 동안(STANCE_KEYS) 각 부위가 열린 정도에 곱하는 값
 *  parry   : 서 있거나 움직이는 동안 칼끝(이도류는 짧은 칼)에 걸려 막히는 타격 — 거리·옆 맞춤 점수가 이 값보다 낮으면 걸림
 *            block이면 막아 낸 것으로 침: 막은 쪽이 바로 받아치기·받아허리를 할 수 있음
 *  target  : 타격 부위가 옮겨 간 곳 (상단은 왼손을 머리 위로 들고 있어 손목이 높고 몸 가까이에 있음)
 *  guardBoth: 막기(Space)로 머리와 손목을 한꺼번에 막음 (칼이 두 자루라 옮겨 갈 필요가 없음)
 *  tsuki   : 찌름을 씀 (중단만 — 상단·이도류는 실제로도 거의 찌르지 않음)
 *  kotemenMorote: 손목머리의 허수 손목을 두 손으로 침 — 상단은 보통 손목·머리를 한 손으로 치지만,
 *            손목머리는 두 손으로 손목을 치고 칼을 들며 오른손을 놓아 한 손으로 머리 (걸리는 시간·거리는 그대로)
 *  kotemenReach: 손목머리의 허수 손목을 손목에 닿는 자세까지 보여 주고 머리로 이어 감 — 칼을 머리 위에서 내리는
 *            상단·이도류는 그러지 않으면 반쯤 내리다 만 것처럼 보임 (모습만, 시간은 그대로)
 */
const STANCES = {
  chudan: {
    name: '중단', short: '중단',
    desc: '칼끝으로 중심을 지키는 기본 자세 — 어설픈 머리·손목은 칼끝에 걸림',
    open: { kote: 1, men: 1, do: 1, tsuki: 1 },
    parry: { keys: ['idle'], kote: 0.72, men: 0.72, tsuki: 0.85 },
    attacks: {},
    tsuki: true,
  },
  jodan: {
    name: '상단', short: '상단',
    desc: '칼을 머리 위로 들고 먼 거리에서 한 손으로 빠르게 침 — 대신 손목·허리가 열림',
    open: { kote: 1.30, men: 0.90, do: 1.25, tsuki: 1.60 },   // 손을 머리 위로 들어 목·가슴이 활짝 열림
    parry: null,
    target: { kote: { x: 0.20, y: 1.92 } },
    kotemenMorote: true,
    kotemenReach: true,
    attacks: {
      men:  { startup: 0.07, impact: 0.19, total: 0.68, lungeStart: 0.04, lunge: 0.85, ideal: 1.70, power: 0.95 },   // 한 손 머리
      kote: { startup: 0.06, impact: 0.16, total: 0.60, lungeStart: 0.04, lunge: 0.50, ideal: 2.00, power: 0.92 },   // 한 손 손목
      do:   { startup: 0.12, impact: 0.25 },                                                                        // 이미 든 칼로 허리
    },
  },
  nito: {
    name: '이도류', short: '이도',
    desc: '짧은 칼은 막기만 하고 득점은 긴 칼로만 — 머리·손목은 짧은 칼이 걸어 막지만 허리가 활짝 열림',
    open: { kote: 0.90, men: 0.85, do: 1.40, tsuki: 1.30 },
    parry: { keys: ['idle', 'close', 'fwd', 'back', 'side'], kote: 0.92, men: 0.85, tsuki: 0.6, block: true },
    guardBoth: true,
    kotemenReach: true,
    attacks: {
      men:  { startup: 0.08, impact: 0.21, total: 0.70, lungeStart: 0.05, lunge: 0.75, ideal: 1.62, power: 0.90, follow: 0.30 },
      kote: { startup: 0.07, impact: 0.18, total: 0.62, lungeStart: 0.05, lunge: 0.45, ideal: 1.92, power: 0.90 },
      do:   { startup: 0.15, impact: 0.28, total: 0.78, lunge: 0.55, ideal: 1.40, power: 0.90 },
    },
  },
};
const STANCE_KEYS = new Set(['idle', 'close', 'fwd', 'back', 'side']);
/* 자세별 기술 수치 — STANCE_ATTACKS.jodan.men 처럼 씀 */
const STANCE_ATTACKS = {};
for (const s in STANCES) {
  STANCE_ATTACKS[s] = {};
  for (const t in ATTACKS) STANCE_ATTACKS[s][t] = Object.assign({}, ATTACKS[t], STANCES[s].attacks[t] || {});
}
/* NPC 자세 비율 — 대회마다 이 비율대로 인원을 맞춤 (NPC 31명이면 중단 19 · 상단 6 · 이도류 6, tournament.js stanceCounts)
 *  실제 대회에는 상단·이도류가 많아야 한두 명이지만 게임이라 늘림 */
const STANCE_ODDS = { chudan: 0.6, jodan: 0.2, nito: 0.2 };

/* NPC 실력 기준 네 단계 — 0이 가장 약하고 3이 가장 셈. 시합에서 쓰는 실력은 아래 ROUND_SKILL (사이 값이면 두 줄을 섞어 씀) */
const AI_LEVELS = [
  { reaction: 0.42, aggression: 0.50, precision: 0.32, dodge: 0.10, punish: 0.30, debana: 0.10, feint: 0.00, hiki: 0.05, speed: 0.90, hover: 2.80 },
  { reaction: 0.32, aggression: 0.65, precision: 0.20, dodge: 0.22, punish: 0.50, debana: 0.25, feint: 0.15, hiki: 0.15, speed: 0.96, hover: 2.75 },
  { reaction: 0.25, aggression: 0.80, precision: 0.12, dodge: 0.35, punish: 0.70, debana: 0.45, feint: 0.30, hiki: 0.30, speed: 1.00, hover: 2.72 },
  { reaction: 0.19, aggression: 0.95, precision: 0.06, dodge: 0.45, punish: 0.85, debana: 0.65, feint: 0.45, hiki: 0.45, speed: 1.04, hover: 2.70 },
];
/* 회전마다 NPC 실력 (AI_LEVELS 단계) — 32강, 16강, 8강, 4강, 결승. 위로 올라갈수록 셈.
 *  3보다 센 단계는 지금 AI로는 만들기 어려움 — 반응·거리 감각을 더 올린 다섯째 단계를 여러 가지로 넣어 봤지만 3보다 세지지 않았음 (2026-12-10 시험) */
const ROUND_SKILL = [0, 0.75, 1.5, 2.25, 3];

/* NPC 특기 — kaeshi: 받아허리를 쓰는 정도, kotemen: 손목머리를 쓰는 정도 (1이 보통) */
const AI_STYLES = {
  '머리':     { waza: { men: 0.62, kote: 0.28, do: 0.10 }, aggr: 1.10, debana: 1.00, punish: 1.00, dodge: 1.00, kaeshi: 0.7 },
  '손목':     { waza: { men: 0.30, kote: 0.60, do: 0.10 }, aggr: 1.00, debana: 1.20, punish: 1.00, dodge: 1.00, kaeshi: 0.7, kotemen: 1.8 },
  '허리':     { waza: { men: 0.45, kote: 0.30, do: 0.25 }, aggr: 0.90, debana: 1.10, punish: 1.10, dodge: 1.00, kaeshi: 2.2 },
  '받아치기': { waza: { men: 0.45, kote: 0.35, do: 0.20 }, aggr: 0.70, debana: 1.35, punish: 1.30, dodge: 1.25, kaeshi: 1.5, kotemen: 0.6 },
};

/* 색 */
const COLORS = {
  white: { name: '백', dogi: '#f3f0e8', shade: '#d6d0c3', dark: '#b8b0a1', pleat: '#bdb4a4', ribbon: '#fbfbf6', ribbonShade: '#d3d3cb', chip: '#f6f4ee' },
  blue:  { name: '청', dogi: '#2f58a6', shade: '#25488c', dark: '#1b3772', pleat: '#1a3670', ribbon: '#2a6be0', ribbonShade: '#1c4fae', chip: '#2a62c9' },
  bogu: '#1b2236', boguDark: '#121828', boguLight: '#2c3757', stitch: '#56648f',
  leather: '#6e3f27', leatherLight: '#8d5838',
  skin: '#e2b896', skinShade: '#b98d6c',
  metal: '#d3d7de', metalDark: '#7c828e',
  bamboo: '#e6d39a', bambooShade: '#c4ad6f', tsuka: '#f1ece0', tsuba: '#201a16',
  ink: '#1a1410', red: '#b3261e', paper: '#efe6d2',
};

/* 호구 모양 (몸통 옻칠 색·면끈 색) */
const LOOKS = {
  player: { doTop: '#2b2b2e', doMid: '#0d0d0f', himo: '#6a4fa3' },
  options: [
    { doTop: '#5a241c', doMid: '#2b0e0a', himo: '#6a4fa3' },
    { doTop: '#2b2b2e', doMid: '#0d0d0f', himo: '#b23a3a' },
    { doTop: '#24382c', doMid: '#0e1a13', himo: '#e8e4da' },
    { doTop: '#3c2a1a', doMid: '#1a1009', himo: '#2c3f8f' },
    { doTop: '#2b2b2e', doMid: '#0d0d0f', himo: '#e8e4da' },
    { doTop: '#4a1f30', doMid: '#220b15', himo: '#6a4fa3' },
  ],
};
