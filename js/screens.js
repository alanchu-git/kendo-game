'use strict';
/* 화면 — 종목 고르기(개인전·단체전), 준비(이름·도복·자세·단체전 자리), 대진표, 선수 소개, 시합, 결과
 *  단체전 화면은 team.js, 시상식·기념사진은 ceremony.js */

/* 올린 버전 — index.html이 붙인 ?v=(tools/stamp.js). 휴대폰이 예전 파일을 쓰고 있지 않은지 제목 화면에서 확인 */
const BUILD = (() => {
  try {
    const v = new URL(document.currentScript.src).searchParams.get('v') || '';
    const m = v.match(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)$/);
    return m ? `${m[1]}.${m[2]}.${m[3]} ${m[4]}:${m[5]}` : v;
  } catch (e) { return ''; }
})();

/* 요령 — 키 이름이 들어간 것은 [키보드, 터치] 두 가지로 씀 */
const TIPS = [
  ['상대가 칼을 드는 순간이 빈틈 — 그때 손목(J)!', '상대가 칼을 드는 순간이 빈틈 — 그때 손목!'],
  '아래 거리 막대의 표시가 밝은 칸에 들어왔을 때 치면 완벽한 거리입니다.',
  ['몸이 붙으면 코등이 싸움 — 뒤로(A/D) 누른 채 치면 빼면서 치기, 앞으로 누르면 밀기.', '몸이 붙으면 코등이 싸움 — 이동 막대를 뒤로 당긴 채 치면 빼면서 치기, 앞으로 밀면 밀기.'],
  '코등이 싸움에서 상대가 밀어붙이면 손이 올라가 허리가 열립니다. 내가 밀어 무너뜨리면 머리·손목이 열립니다.',
  '머리·손목이 막히면 그대로 밀고 들어가 코등이 싸움이 됩니다. 막은 쪽이라면 들어오기 전에 받아치세요.',
  ['머리·허리가 맞으면 상대 옆을 지나 쭉 빠져나간 뒤 돌아섭니다. W·S를 누르고 치면 빠져나갈 쪽을 고릅니다.', '머리·허리가 맞으면 상대 옆을 지나 쭉 빠져나간 뒤 돌아섭니다. 막대를 위아래로 밀고 치면 빠져나갈 쪽을 고릅니다.'],
  ['W·S 옆걸음으로 상대 칼끝을 비켜 세우고, 같은 줄로 돌아와 치세요.', '이동 막대를 위아래로 밀면 옆걸음 — 상대 칼끝을 비켜 세우고, 같은 줄로 돌아와 치세요.'],
  '선 밖으로 한 발이 완전히 나가면 반칙. 반칙 두 번이면 상대에게 한 판.',
  '코등이 싸움이 10초 넘게 이어지면 주심이 \'헤어져\'를 선언합니다. 그 전에 치거나 스스로 물러나세요.',
  '막혔다면 바로 다른 부위로 이어 치세요. 머리를 막으면 허리가 열립니다.',
  '앞으로 들어오는 상대는 머리·손목이 크게 열립니다. 기다렸다 치는 것도 기술.',
  ['막기(Space)로는 허리를 못 막습니다. 칼을 들고 버티는 상대에게는 허리(L)!', '막기로는 허리를 못 막습니다. 칼을 들고 버티는 상대에게는 허리!'],
  ['Space로 막아 낸 직후 L — 받아서 허리를 베는 받아허리. 상대가 칠 때 바로 L을 눌러도 됩니다.', '막기로 막아 낸 직후 허리 — 받아서 허리를 베는 받아허리. 막기에서 허리로 손가락을 밀어도 됩니다.'],
  '막아 낸 직후 바로 치면 받아치기 — 발구름 거리가 저절로 맞습니다.',
  ['상대 칼이 닿기 직전에 Space를 누르면 튕겨내기. 상대가 크게 무너집니다.', '상대 칼이 닿기 직전에 막기를 누르면 튕겨내기. 상대가 크게 무너집니다.'],
  '막기만 하면 NPC가 알아채고 허리를 노립니다. 막기와 공격을 섞으세요.',
  '가만히 겨누고 있는 상대는 빈틈이 적습니다. 완벽한 거리로만 뚫을 수 있어요.',
  '상단 상대는 손을 머리 위로 들고 있어 손목·허리가 열립니다. 대신 먼 거리에서 한 손으로 치니 거리를 넉넉히.',
  '이도류 상대는 짧은 칼로 머리·손목을 걸어 막습니다. 허리를 노리세요.',
  '상단은 먼 거리에서 한 손으로 빠르게 칩니다. 상대가 들어오는 순간을 노리세요.',
  ['이도류는 짧은 칼이 저절로 막아 줍니다. 막은 직후 L이면 긴 칼로 받아허리.', '이도류는 짧은 칼이 저절로 막아 줍니다. 막은 직후 허리를 누르면 긴 칼로 받아허리.'],
  ['찌름(I)은 중단 자세만 — 칼이 닿은 공격과 막아 낸 것마다 타격 게이지가 한 칸, 다섯 칸이 차면 한 번 찌를 수 있습니다.', '찌름은 중단 자세만 — 칼이 닿은 공격과 막아 낸 것마다 타격 게이지가 한 칸, 다섯 칸이 차면 찌름 버튼이 빛납니다.'],
  '찌름은 막기로 막을 수 없습니다. 칼을 들고 버티는 상대나 상단·이도류 상대의 목이 열려 있어요.',
  ["손목머리는 J·K를 '따-닥!' — 손목을 허수로 쳐 상대 칼을 끌어내리고 바로 머리. 머리만 칠 때보다 반 걸음 먼 거리에서.", "손목머리는 손목·머리를 '따-닥!' — 손목을 허수로 쳐 상대 칼을 끌어내리고 바로 머리. 머리만 칠 때보다 반 걸음 먼 거리에서."],
  '손목을 막으려고 칼을 내린 상대는 머리가 열립니다 — 손목머리는 막는 상대에게 특히 잘 들어갑니다.',
];
const tipText = (tip) => (Array.isArray(tip) ? tip[Touch.on ? 1 : 0] : tip);

const View = { scale: 1 };

// 랭킹전(계정)을 들이며 이 기기에 쌓인 옛 기록 — 이름·도장·최고 기록·우승 수·온라인 전적 — 을 한 번 지우고 새로 시작.
//  소리·도복 색·자세·종목 같은 설정은 남김 ('bracket'은 예전 16강→32강 기록 옮기기 표시)
if (store.get('league', 0) < 1) {
  for (const k of ['name', 'dojo', 'best', 'bracket', 'titles', 'teamBest', 'teamTitles', 'online']) store.del(k);
  store.set('league', 1);
}

const Game = {
  scene: null,
  tour: null,
  auto: URL_PARAMS.has('auto'),
  name: store.get('name', ''),
  dojo: store.get('dojo', ''),          // 플레이어 소속 도장 — 비우면 '도전자'
  color: store.get('color', 'white') === 'blue' ? 'blue' : 'white',
  stance: STANCES[store.get('stance', 'chudan')] ? store.get('stance', 'chudan') : 'chudan',
  best: store.get('best', -1),        // 가장 많이 이긴 라운드 수 (5 = 우승)
  titles: store.get('titles', 0),
  mode: store.get('mode', 'solo') === 'team' ? 'team' : 'solo',   // 종목 — 'solo' 개인전 · 'team' 단체전
  pos: [0, 1, 2].includes(store.get('pos', 0)) ? store.get('pos', 0) : 0,   // 단체전 내 자리 0 선봉 · 1 중견 · 2 주장
  teamBest: store.get('teamBest', -1),  // 단체전에서 가장 많이 이긴 회전 수 (4 = 우승)
  teamTitles: store.get('teamTitles', 0),
  mouse: { x: -1, y: -1 },
  go(scene, arg) {
    if (this.scene && this.scene.exit) this.scene.exit();
    this.scene = scene;
    scene.t = 0;
    if (scene.enter) scene.enter(arg);
  },
  update(dt) {
    if (Input.wasPressed('KeyM')) Sound.toggleMute();
    if (Manual.on) { Manual.update(dt); return; }   // 조작 설명서가 열려 있는 동안은 뒤 화면이 멈춤
    if (this.scene) this.scene.update(dt);
  },
  draw(ctx) {
    if (this.scene) this.scene.draw(ctx);
    if (Manual.on) Manual.draw(ctx);
  },
  click(x, y) {
    if (Manual.on) { Manual.click(x, y); return; }
    if (this.scene && this.scene.click) this.scene.click(x, y);
  },
  record(roundsWon) {
    if (roundsWon > this.best) { this.best = roundsWon; store.set('best', roundsWon); }
  },
  recordTeam(roundsWon) {
    if (roundsWon > this.teamBest) { this.teamBest = roundsWon; store.set('teamBest', roundsWon); }
  },
  /* 대회를 끝냄 — 우승하지 못하고 끝났으면(탈락·기권·그만두기) 랭킹전 서버의 대회 표도 닫음 */
  quitTour() {
    const T = this.tour;
    this.tour = null;
    if (T && !T.champion) Account.endTour(T);
  },
  /* 종목마다 최고 기록 한 줄 */
  bestText(mode) {
    const names = mode === 'team' ? TEAM_ROUND_NAMES : ROUND_NAMES;
    const best = mode === 'team' ? this.teamBest : this.best, titles = mode === 'team' ? this.teamTitles : this.titles;
    return best >= names.length ? `우승 ${titles}회` : best >= 1 ? `${names[best]} 진출` : '아직 없음';
  },
};

/* 글자 입력칸 — 선수 이름, 도장 이름, 아이디·비밀번호 등 (한글 입력을 위해 HTML input 사용) */
class TextBox {
  constructor(id, next, o = {}) {
    this.id = id;
    this.next = next;      // 휴대폰 자판에서 '다음'을 누르면 넘어갈 칸
    this.secret = !!o.secret;   // 비밀번호 — 앞뒤 빈칸을 자르지 않고, 숨기면 지움
    this.el = null;
    this.rect = null;
    this.enter = null;     // 이번에 보이는 동안만 — Enter를 누르면 할 일 (show의 onEnter)
    this.nextBox = null;   // 이번에 보이는 동안만 — Enter를 누르면 넘어갈 칸 (show의 next)
  }
  init() {
    this.el = document.getElementById(this.id);
    if (!this.el) return;
    this.ph = this.el.placeholder;
    this.ac = this.el.getAttribute('autocomplete');
    this.el.addEventListener('focus', () => Input.setTyping(true));
    this.el.addEventListener('blur', () => {
      Input.setTyping(false);
      if (Touch.on) window.scrollTo(0, 0);   // 자판이 밀어 올린 화면을 되돌림
    });
    this.el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        const nb = this.nextBox && this.nextBox();
        if (nb && nb.el && nb.rect) { nb.el.focus(); return; }
        const fn = this.enter || this.onEnter;
        if (fn) { this.el.blur(); fn(); return; }
        // 휴대폰은 다음 칸으로 넘어가거나 자판만 닫음 (자세를 고르기 전에 시작되지 않게), 컴퓨터는 바로 시작
        const next = Touch.on && this.next ? this.next() : null;
        if (next && next.el) { next.el.focus(); return; }
        this.el.blur();
        if (Game.scene === TitleScene && !Touch.on) TitleScene.start();
      } else if (e.key === 'Escape') this.el.blur();
    });
  }
  /* o: onEnter(Enter를 누르면) · next(Enter로 넘어갈 칸을 돌려주는 함수) · placeholder · auto(autocomplete 값) — 숨기면 처음 값으로 */
  show(rect, o = {}) {
    this.rect = rect;
    this.enter = o.onEnter || null;
    this.nextBox = o.next || null;
    if (!this.el) return;
    this.el.placeholder = o.placeholder !== undefined ? o.placeholder : this.ph;
    if (o.auto || this.ac) this.el.setAttribute('autocomplete', o.auto || this.ac);
    this.el.style.display = 'block';
    this.layout();
  }
  hide() {
    this.rect = null;
    this.enter = this.nextBox = null;
    if (!this.el) return;
    this.el.style.display = 'none';
    this.el.blur();
    if (this.secret) this.el.value = '';
  }
  focus() { if (this.el && this.rect) this.el.focus(); }
  layout() {
    if (!this.el || !this.rect) return;
    const k = View.scale, r = this.rect;
    Object.assign(this.el.style, {
      left: r.x * k + 'px', top: r.y * k + 'px', width: r.w * k + 'px', height: r.h * k + 'px',
      fontSize: Math.round(r.h * 0.55 * k) + 'px',
    });
  }
  get value() { return this.el ? (this.secret ? this.el.value : this.el.value.trim()) : ''; }
  set value(v) { if (this.el) this.el.value = v; }
}
const NameBox = new TextBox('name-input', () => DojoBox);
const DojoBox = new TextBox('dojo-input');
const TEXT_BOXES = [NameBox, DojoBox];
const hideTextBoxes = () => { for (const b of TEXT_BOXES) b.hide(); };

// ── 그리기 도구 ──
function drawPaperBG(ctx, tint) {
  paperFill(ctx, 0, 0, CONFIG.W, CONFIG.H, tint);
  const g = ctx.createRadialGradient(CONFIG.W / 2, CONFIG.H / 2, CONFIG.H * 0.3, CONFIG.W / 2, CONFIG.H / 2, CONFIG.W * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(90,60,30,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
}

/* 엔소(원상) — 붓으로 한 번에 그은 원 */
const _ensoDots = [];
function enso(ctx, x, y, r, alpha = 1) {
  if (!_ensoDots.length) {
    const rnd = seeded(5);
    const n = 170;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const w = (t < 0.06 ? 0.5 + t / 0.12 : 1) * (1 - t * 0.78) * 0.105 + 0.01;
      _ensoDots.push({ ang: -1.15 + t * Math.PI * 1.85, w, j: (rnd() - 0.5) * 0.016 });
    }
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  for (const p of _ensoDots) {
    const rr = r * (1 + p.j);
    const cx = x + Math.cos(p.ang) * rr, cy = y + Math.sin(p.ang) * rr;
    ctx.moveTo(cx + p.w * r, cy);
    ctx.arc(cx, cy, p.w * r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

const hitBtn = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

function drawButton(ctx, b, hover) {
  const { x, y, w, h, label } = b;
  if (b.primary) {
    inkSwipe(ctx, x + w / 2, y + h / 2, w, h, hover ? '#6e1712' : '#15100c', b.seed || 3, 0.93);
    brushText(ctx, label, x + w / 2, y + h / 2 + 2, b.size || 26, { color: '#f6eddb' });
    return;
  }
  ctx.save();
  ctx.fillStyle = b.active ? 'rgba(179,38,30,0.12)' : hover ? 'rgba(26,20,16,0.07)' : 'rgba(255,255,255,0.3)';
  roundRect(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = b.active ? COLORS.red : 'rgba(26,20,16,0.55)';
  ctx.lineWidth = b.active ? 3 : 1.5;
  ctx.stroke();
  ctx.restore();
  brushText(ctx, label, x + w / 2, y + h / 2 + 2, b.size || 22, { color: b.active ? COLORS.red : COLORS.ink, weight: b.active ? 'bold' : 'normal' });
}

function displayFighter(color, facing, look, stance) {
  const f = new Fighter({ name: '', color, look: look || LOOKS.player, stance });
  f.facing = facing;
  f.pose = mkPose(f.P('idle'));
  return f;
}

function textLines(ctx, text, maxW, size, weight = 'normal') {
  ctx.font = font(size, weight);
  const lines = [];
  let line = '';
  for (const w of text.split(' ')) {
    const test = line ? line + ' ' + w : w;
    if (line && ctx.measureText(test).width > maxW) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function wrapText(ctx, text, x, y, maxW, lineH, size, o = {}) {
  const lines = textLines(ctx, text, maxW, size, o.weight || 'normal');
  lines.forEach((l, i) => brushText(ctx, l, x, y + i * lineH, size, o));
  return lines.length;
}

const confirmPressed = () => Input.wasPressed('Enter') || Input.wasPressed('Space');

/* 게임 이름 — 엔소 안에 '전국 사회인 / 검도 대회', k는 크기 배율 */
function drawLogo(ctx, cx, cy, k = 1) {
  enso(ctx, cx, cy + 4 * k, 134 * k, 0.88);
  brushText(ctx, '전국 사회인', cx, cy - 52 * k, 44 * k, { color: '#3a2a1c' });
  brushText(ctx, '검도 대회', cx, cy + 26 * k, 96 * k);
  sealStamp(ctx, cx + 224 * k, cy + 72 * k, 56 * k, '劍道', { rot: -0.08 });
}

/* 왼쪽 위 소리 켜고 끄기, 오른쪽 위 버전 — 종목·준비 화면이 같이 씀 */
function drawCornerInfo(ctx, snd, right) {
  const W = CONFIG.W;
  if (right) brushText(ctx, right, W - 24, 32, 18, { align: 'right', weight: 'normal', color: '#5a4630' });
  if (BUILD) brushText(ctx, `버전 ${BUILD}`, W - 24, right ? 60 : 32, Touch.on ? 18 : 13, { align: 'right', weight: 'normal', color: Touch.on ? '#5a4630' : '#7a6448' });
  if (Touch.on) drawButton(ctx, Object.assign({}, snd, { label: Sound.muted ? '소리 꺼짐' : '소리 켜짐', size: 18 }), false);
  else brushText(ctx, Sound.muted ? 'M — 소리 꺼짐' : 'M — 소리 켜짐', 24, 32, 16, { align: 'left', weight: 'normal', color: '#5a4630' });
}

// ── 종목 고르기 — 개인전 / 단체전 / 온라인 대전 (주소에 ?mode=solo 나 ?mode=team 이 있으면 바로 넘어감) ──
const MODE_IDS = ['solo', 'team', 'online'];
const ModeScene = {
  enter() {
    // 처음 열면 로그인 화면 — 손님으로 하기를 골랐거나, 자동 시험(?auto)이거나, 내려받은 파일로 열었으면 그대로
    if (!Account.on && !Account.guest && !Game.auto && !LG_FILE) { Game.go(LoginScene); return; }
    Account.refreshOnce();
    Account.retryPending();
    Sound.play('title');
    this.fL = displayFighter('white', 1, undefined, 'chudan');
    this.fR = displayFighter('blue', -1, LOOKS.options[1]);
    this.fL.x = -4.75;
    this.fR.x = 4.75;
    this.cam = fixedCamera(0, 118, 690);
    this.sel = Game.mode === 'team' ? 1 : 0;
    this.buttons = [
      { id: 'solo', x: 214, y: 392, w: 272, h: 176, label: '개인전' },
      { id: 'team', x: 504, y: 392, w: 272, h: 176, label: '단체전' },
      { id: 'online', x: 794, y: 392, w: 272, h: 176, label: '온라인 대전' },
      { id: 'rank', x: 290, y: 630, w: 220, h: 44, label: '주간 랭킹' },
      { id: 'manual', x: 530, y: 630, w: 220, h: 44, label: '조작키 보기' },
      { id: 'account', x: 770, y: 630, w: 220, h: 44, label: '' },
      { id: 'sound', x: 14, y: 12, w: 150, h: 40, label: '' },
    ];
    if (Game.auto || LG_FILE) this.buttons = this.buttons.filter((b) => b.id !== 'rank' && b.id !== 'account');   // 랭킹전을 쓰지 않는 곳
    const want = URL_PARAMS.get('mode');
    if (!ModeScene.paramUsed && (want === 'solo' || want === 'team')) { ModeScene.paramUsed = true; this.choose(want); return; }
    // 친구가 보낸 방 링크(?room=코드)로 들어오면 바로 온라인 대전 — 이름·자세를 고르고 '들어가기'
    const room = URL_PARAMS.get('room');
    if (room && !ModeScene.roomUsed) { ModeScene.roomUsed = true; Game.go(OnlineScene, { join: room }); }
  },
  choose(mode) {
    if (mode === 'online') {   // 온라인은 종목 기록(Game.mode)을 바꾸지 않음
      Sound.unlock();
      Sound.fx.ka(undefined, 0.7);
      Game.go(OnlineScene);
      return;
    }
    Game.mode = mode;
    store.set('mode', mode);
    Sound.unlock();
    Sound.fx.ka(undefined, 0.7);
    Game.go(TitleScene);
  },
  update(dt) {
    this.t += dt;
    if (Account.noticeT > 0) Account.noticeT -= dt;
    this.fL.update(dt, this.fR, null);
    this.fR.update(dt, this.fL, null);
    if (Input.wasPressed('Digit1')) { this.choose('solo'); return; }
    if (Input.wasPressed('Digit2')) { this.choose('team'); return; }
    if (Input.wasPressed('Digit3')) { this.choose('online'); return; }
    if (Input.wasPressed('ArrowLeft') || Input.wasPressed('KeyA')) this.sel = Math.max(0, this.sel - 1);
    if (Input.wasPressed('ArrowRight') || Input.wasPressed('KeyD')) this.sel = Math.min(2, this.sel + 1);
    if (Input.wasPressed('KeyH')) { Manual.open(); return; }
    if (Input.wasPressed('KeyR') && this.buttons.some((b) => b.id === 'rank')) { Game.go(RankScene); return; }
    if (confirmPressed() && this.t > 0.15) { this.choose(MODE_IDS[this.sel]); return; }
    if (Game.auto && this.t > 0.6) this.choose(Game.mode);
  },
  click(x, y) {
    for (const b of this.buttons) {
      if (!hitBtn(b, x, y)) continue;
      if (b.id === 'sound') Sound.toggleMute();
      else if (b.id === 'manual') Manual.open();
      else if (b.id === 'rank') Game.go(RankScene);
      else if (b.id === 'account') Game.go(Account.on ? ProfileScene : LoginScene, { from: true });
      else this.choose(b.id);
      return;
    }
  },
  drawCard(ctx, b, mode, hover) {
    const on = this.sel === MODE_IDS.indexOf(mode) || hover;
    ctx.save();
    ctx.fillStyle = on ? 'rgba(179,38,30,0.1)' : 'rgba(255,255,255,0.32)';
    roundRect(ctx, b.x, b.y, b.w, b.h, 12);
    ctx.fill();
    ctx.strokeStyle = on ? COLORS.red : 'rgba(26,20,16,0.5)';
    ctx.lineWidth = on ? 3.5 : 1.5;
    ctx.stroke();
    ctx.restore();
    const cx = b.x + b.w / 2, touch = Touch.on;
    brushText(ctx, b.label, cx, b.y + 46, 46, { color: on ? COLORS.red : COLORS.ink });
    const lines = mode === 'online' ? ['친구와 방 코드로 1대1', '휴대폰 · 컴퓨터 어디서나']
      : mode === 'team' ? ['3인 단체전 — 선봉·중견·주장', `16팀 · ${TEAM_ROUND_NAMES[0]}부터 결승까지`]
        : ['1대1 개인전 토너먼트', `32명 · ${ROUND_NAMES[0]}부터 결승까지`];
    lines.forEach((l, i) => brushText(ctx, l, cx, b.y + 96 + i * 26, touch ? 19 : 17, { weight: 'normal', color: '#3a2a1c' }));
    const u = Account.on ? Account.user : null;
    const nr = NetRecord.rec;
    const rec = mode === 'online' ? (!u ? `전적 — ${NetRecord.text()}` : nr.w + nr.l ? `${NetRecord.text()} · 이기면 +${LG_POINTS.net}점` : `이기면 랭킹 +${LG_POINTS.net}점`)
      : u && (mode === 'team' ? u.team : u.solo) ? `우승 ${mode === 'team' ? u.team : u.solo}회 · 우승하면 +${LG_POINTS[mode]}점`
        : u ? `우승하면 랭킹 +${LG_POINTS[mode]}점` : `최고 기록 — ${Game.bestText(mode)}`;
    brushText(ctx, rec, cx, b.y + 152, touch ? 17 : 15, { weight: 'normal', color: '#7a5a3a' });
    if (!touch) brushText(ctx, String(MODE_IDS.indexOf(mode) + 1), b.x + 22, b.y + 24, 18, { color: '#9a8466', weight: 'normal' });
  },
  draw(ctx) {
    drawPaperBG(ctx);
    drawLogo(ctx, 640, 190, 1);
    brushText(ctx, `${TOURNAMENT_NAME} — 출전할 종목을 고르세요`, 640, 352, 21, { weight: 'normal', color: '#4a3826', stroke: 'rgba(239,230,210,0.9)', strokeWidth: 6 });
    inkSwipe(ctx, 640, 700, 1320, 20, '#2a1d14', 9, 0.3);
    drawFighter(ctx, this.cam, this.fL);
    drawFighter(ctx, this.cam, this.fR);
    for (const b of this.buttons) {
      const hover = hitBtn(b, Game.mouse.x, Game.mouse.y);
      if (MODE_IDS.includes(b.id)) this.drawCard(ctx, b, b.id, hover);
      else if (b.id === 'manual') drawButton(ctx, Object.assign({ size: 21 }, b, { label: Touch.on ? b.label : '조작키 보기 (H)' }), hover);
      else if (b.id === 'rank') drawButton(ctx, Object.assign({ size: 21 }, b, { label: Touch.on ? b.label : '주간 랭킹 (R)' }), hover);
      else if (b.id === 'account') drawButton(ctx, Object.assign({ size: 21 }, b, { label: Account.on ? '내 정보' : '로그인 · 가입' }), hover);
    }
    if (!Touch.on) brushText(ctx, '← → 고르기 · Enter 들어가기', 640, 600, 15, { weight: 'normal', color: '#7a6448' });
    // 오른쪽 위 — 내 이름·도장·단 (손님이면 랭킹에 안 남는다는 것)
    const u = Account.on ? Account.user : null;
    drawCornerInfo(ctx, this.buttons.find((b) => b.id === 'sound'), u ? `${u.name} · ${u.dojo ? u.dojo.name : '무소속'} · ${danName(u.dan)}` : '손님 — 랭킹에 기록되지 않습니다');
    if (Account.noticeT > 0) brushText(ctx, Account.notice, CONFIG.W - 24, 92, 17, { align: 'right', color: COLORS.red, alpha: clamp(Account.noticeT / 0.5, 0, 1) });
  },
};

// ── 준비 — 이름·도장·도복·자세, 단체전이면 자리(선봉 1번 · 중견 2번 · 주장 3번) ──
const POS_DESC = ['선봉 — 첫 시합에 나서 팀의 흐름을 엽니다', '중견 — 가운데에서 앞뒤 시합을 잇습니다', '주장 — 마지막 시합, 팀을 책임지는 자리'];
const TitleScene = {
  enter() {
    Sound.play('title');
    const team = Game.mode === 'team';
    // 단체전은 자리 고르는 줄이 하나 더 있어 위로 당겨 그림 (개인전은 예전 화면 그대로)
    this.L = team
      ? { logo: 132, k: 0.62, sub: 246, label: 280, box: 292, boxH: 40, color: 342, stance: 388, desc: 444, pos: 462, posDesc: 520, start: 544, manual: 612, h: 38 }
      : { logo: 190, k: 1, sub: 352, label: 384, box: 398, boxH: 42, color: 452, stance: 502, desc: 562, start: 580, manual: 652, h: 40 };
    const L = this.L;
    this.fL = displayFighter(Game.color, 1, undefined, Game.stance);
    this.fR = displayFighter(Game.color === 'white' ? 'blue' : 'white', -1, LOOKS.options[1]);
    this.fL.x = -4.75;
    this.fR.x = 4.75;
    this.cam = fixedCamera(0, 118, 690);
    // 계정이 있으면 이름·도장은 계정 것 (내 정보에서 바꿈) — 손님은 예전처럼 적어 넣음
    if (!Account.on) {
      NameBox.value = Game.name;
      NameBox.show({ x: 380, y: L.box, w: 250, h: L.boxH });
      DojoBox.value = Game.dojo;
      DojoBox.show({ x: 650, y: L.box, w: 250, h: L.boxH });
      if (!Game.name && !Game.auto && !Touch.on) setTimeout(() => { if (Game.scene === TitleScene && NameBox.el) NameBox.el.focus(); }, 60);
    } else hideTextBoxes();
    this.buttons = [
      { id: 'white', x: 470, y: L.color, w: 160, h: L.h, label: '백 도복' },
      { id: 'blue', x: 650, y: L.color, w: 160, h: L.h, label: '청 도복' },
      { id: 'start', x: 515, y: L.start, w: 250, h: team ? 54 : 56, label: '시합 시작', primary: true, size: 30 },
      { id: 'manual', x: 530, y: L.manual, w: 220, h: team ? 42 : 44, label: '조작키 보기' },
      { id: 'sound', x: 14, y: 12, w: 150, h: 40, label: '' },
      { id: 'back', x: 14, y: Touch.on ? 62 : 52, w: 150, h: 38, label: '← 종목' },
    ];
    // 자세 고르기 — 중단·상단·이도류
    Object.keys(STANCES).forEach((s, i) => this.buttons.push({ id: 'stance', stance: s, x: 433 + i * 142, y: L.stance, w: 130, h: L.h, label: STANCES[s].name }));
    // 단체전 자리 — 1번 선봉 · 2번 중견 · 3번 주장
    if (team) TEAM_POS.forEach((p, i) => this.buttons.push({ id: 'pos', pos: i, x: 433 + i * 142, y: L.pos, w: 130, h: L.h, label: `${p} ${i + 1}번` }));
    // 계정 이름·도장 칸 — 누르면 내 정보
    if (Account.on) [380, 650].forEach((x) => this.buttons.push({ id: 'profile', x, y: L.box, w: 250, h: L.boxH, label: '' }));
  },
  exit() { for (const b of TEXT_BOXES) b.hide(); },
  setColor(c) {
    Game.color = c;
    store.set('color', c);
    this.fL.color = c;
    this.fR.color = c === 'white' ? 'blue' : 'white';
  },
  setStance(s) {
    Account.setStance(s);   // 계정이면 서버에도 (대회가 시작되면 못 바꿈)
    this.fL = Object.assign(displayFighter(Game.color, 1, undefined, s), { x: this.fL.x });
  },
  setPos(p) {
    Game.pos = p;
    store.set('pos', p);
  },
  cycleStance(d) {
    const list = Object.keys(STANCES);
    this.setStance(list[(list.indexOf(Game.stance) + d + list.length) % list.length]);
  },
  start() {
    if (!Account.on) {
      const name = NameBox.value || Game.name || '나';
      Game.name = [...name].slice(0, 8).join('');
      store.set('name', Game.name);
      Game.dojo = [...DojoBox.value].slice(0, 10).join('');   // 비워 두면 소속 없이 '도전자'
      store.set('dojo', Game.dojo);
    }
    Sound.unlock();
    if (Touch.on) Touch.fullscreen();
    Game.tour = Game.mode === 'team'
      ? new TeamTournament(Game.name, Game.color, Game.stance, Game.dojo, Game.pos)
      : new Tournament(Game.name, Game.color, Game.stance, Game.dojo);
    Account.startTour(Game.tour, Game.mode === 'team' ? 'team' : 'solo');   // 랭킹전 대회 표 받기 (손님은 그냥 넘어감)
    Game.go(BracketScene);
  },
  update(dt) {
    this.t += dt;
    this.fL.update(dt, this.fR, null);
    this.fR.update(dt, this.fL, null);
    if (confirmPressed()) { this.start(); return; }
    if (Input.wasPressed('Escape')) { Game.go(ModeScene); return; }
    if (Input.wasPressed('KeyH')) { Manual.open(); return; }
    if (Input.wasPressed('ArrowLeft') || Input.wasPressed('KeyA')) this.setColor('white');
    if (Input.wasPressed('ArrowRight') || Input.wasPressed('KeyD')) this.setColor('blue');
    if (Input.wasPressed('ArrowUp') || Input.wasPressed('KeyW')) this.cycleStance(-1);
    if (Input.wasPressed('ArrowDown') || Input.wasPressed('KeyS')) this.cycleStance(1);
    if (Game.mode === 'team') ['Digit1', 'Digit2', 'Digit3'].forEach((k, i) => { if (Input.wasPressed(k)) this.setPos(i); });
    if (Game.auto && this.t > 0.8) this.start();
  },
  click(x, y) {
    for (const b of this.buttons) {
      if (!hitBtn(b, x, y)) continue;
      if (b.id === 'start') this.start();
      else if (b.id === 'sound') Sound.toggleMute();
      else if (b.id === 'stance') this.setStance(b.stance);
      else if (b.id === 'pos') this.setPos(b.pos);
      else if (b.id === 'manual') Manual.open();
      else if (b.id === 'back') Game.go(ModeScene);
      else if (b.id === 'profile') Game.go(ProfileScene);
      else this.setColor(b.id);
      return;
    }
  },
  draw(ctx) {
    const L = this.L, team = Game.mode === 'team';
    drawPaperBG(ctx);
    drawLogo(ctx, 640, L.logo, L.k);
    const sub = team ? `3인 단체전 토너먼트 · ${TEAM_ROUND_NAMES[0]}부터 우승까지` : `1대1 개인전 토너먼트 · ${ROUND_NAMES[0]}부터 우승까지`;
    brushText(ctx, sub, 640, L.sub, 22, { weight: 'normal', color: '#4a3826', stroke: 'rgba(239,230,210,0.9)', strokeWidth: 6 });
    inkSwipe(ctx, 640, 700, 1320, 20, '#2a1d14', 9, 0.3);
    drawFighter(ctx, this.cam, this.fL);
    drawFighter(ctx, this.cam, this.fR);
    brushText(ctx, '선수 이름', 505, L.label, 16, { weight: 'normal', color: '#5a4630' });
    brushText(ctx, team ? '팀(도장) 이름' : '도장 이름', 775, L.label, 16, { weight: 'normal', color: '#5a4630' });
    const touch = Touch.on, u = Account.on ? Account.user : null;
    if (u) {   // 계정 이름·도장 — 입력칸 대신 글로
      [[380, `${u.name} · ${danName(u.dan)}`], [650, u.dojo ? u.dojo.name : '무소속']].forEach(([x, text]) => {
        const hover = hitBtn({ x, y: L.box, w: 250, h: L.boxH }, Game.mouse.x, Game.mouse.y);
        ctx.save();
        ctx.fillStyle = hover ? 'rgba(255,250,238,0.8)' : 'rgba(255,250,238,0.55)';
        roundRect(ctx, x, L.box, 250, L.boxH, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(26,20,16,0.25)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        brushText(ctx, text, x + 125, L.box + L.boxH / 2 + 1, [...text].length > 9 ? 19 : 22);
      });
    }
    for (const b of this.buttons) {
      if (b.id === 'sound' || b.id === 'profile') continue;
      const active = b.id === 'stance' ? b.stance === Game.stance : b.id === 'pos' ? b.pos === Game.pos : b.id === Game.color;
      let label = b.label;
      if (!touch && b.id === 'manual') label = '조작키 보기 (H)';
      if (!touch && b.id === 'back') label = '← 종목 (Esc)';
      drawButton(ctx, Object.assign({ active, size: b.id === 'back' ? 17 : 21 }, b, { label }), hitBtn(b, Game.mouse.x, Game.mouse.y));
    }
    brushText(ctx, STANCES[Game.stance].desc, 640, L.desc, touch ? 18 : 15, { weight: 'normal', color: '#4a3826' });
    if (team) brushText(ctx, POS_DESC[Game.pos] + (touch ? '' : '  (1·2·3)'), 640, L.posDesc, touch ? 18 : 15, { weight: 'normal', color: '#4a3826' });
    const w = u && u.week;
    const info = !u ? `${team ? '단체전' : '개인전'} 최고 기록 — ${Game.bestText(Game.mode)} · 손님이라 랭킹에 안 남음`
      : `우승하면 +${LG_POINTS[team ? 'team' : 'solo']}점 · ` + (w && w.pts ? `이번 주 ${w.pts}점 ${w.rank}위` : '이번 주 기록 없음');
    drawCornerInfo(ctx, this.buttons.find((b) => b.id === 'sound'), info);
  },
};

// ── 대진표 ──
const BracketScene = {
  enter() {
    Sound.play('title');
    this.btn = { x: 520, y: 648, w: 240, h: 54, label: '시합장으로', primary: true, size: 26 };
  },
  update(dt) {
    this.t += dt;
    if (confirmPressed() || (Game.auto && this.t > 1.2)) this.next();
    else if (Input.wasPressed('Escape') && !Game.auto) { Game.quitTour(); Game.go(TitleScene); }
  },
  next() { Game.go(Game.tour.team ? TeamBoardScene : VersusScene); },
  click(x, y) { if (hitBtn(this.btn, x, y)) this.next(); },
  slotY(r, k) {
    if (r === 0) return 104 + k * 476 / (Game.tour.size / 2 - 1);   // 한쪽에 16명 — 맨 위 104, 맨 아래 580
    return (this.slotY(r - 1, 2 * k) + this.slotY(r - 1, 2 * k + 1)) / 2;
  },
  draw(ctx) {
    const T = Game.tour, W = CONFIG.W, N = T.size, NAMES = T.roundNames || ROUND_NAMES, R = NAMES.length;
    drawPaperBG(ctx);
    brushText(ctx, TOURNAMENT_NAME, 640, 40, 34);
    brushText(ctx, T.team ? '단체전 대진표' : '개인전 대진표', 640, 74, 20, { weight: 'normal', color: '#5a4630' });
    const step = R >= 5 ? 50 : 68;
    const xs = NAMES.map((_, r) => 232 + r * step).concat(570);   // 회전마다 선이 시작하는 x, 끝은 가운데 결승
    const X = (x, right) => (right ? W - x : x);
    for (let r = 0; r < R; r++) {
      const list = T.rounds[r];                     // 아직 정해지지 않은 회전은 옅은 선으로만
      const res = T.results[r];
      const n = N >> r, half = n / 2;
      for (let k = 0; k < n; k++) {
        const right = k >= half, y = this.slotY(r, k % half);
        const e = list && list[k];
        const won = res && e && res[k >> 1].winner === e;
        const mine = e && e === T.player;
        ctx.strokeStyle = !list ? 'rgba(60,45,30,0.22)' : won ? COLORS.red : res ? 'rgba(60,45,30,0.35)' : 'rgba(30,22,16,0.8)';
        ctx.lineWidth = won ? 4 : mine && !res ? 3 : 1.6;
        ctx.beginPath();
        ctx.moveTo(X(xs[r], right), y);
        ctx.lineTo(X(xs[r + 1], right), y);
        ctx.stroke();
      }
      for (let m = 0; m < n / 2; m++) {
        if (r === R - 1) break;   // 결승은 가운데 도장에서 만남
        const right = 2 * m >= half;
        const k0 = (2 * m) % half;
        const y0 = this.slotY(r, k0), y1 = this.slotY(r, k0 + 1);
        ctx.strokeStyle = list ? 'rgba(30,22,16,0.8)' : 'rgba(60,45,30,0.22)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(X(xs[r + 1], right), y0);
        ctx.lineTo(X(xs[r + 1], right), y1);
        ctx.stroke();
        if (res) {
          const sc = res[m].score;
          brushText(ctx, `${sc[0]}-${sc[1]}${res[m].daihyo ? ' 대표' : ''}`, X(xs[r + 1] + 6, right), (y0 + y1) / 2 - 11, 13, { align: right ? 'right' : 'left', weight: 'normal', color: '#7a5a3a' });
        }
      }
    }
    // 1회전 이름
    const first = T.rounds[0], out = new Set();
    for (const res of T.results) if (res) for (const m of res) out.add(m.winner === m.a ? m.b : m.a);
    first.forEach((e, k) => {
      const right = k >= N / 2, y = this.slotY(0, k % (N / 2));
      const mine = e === T.player;
      const size = Math.min(20, 140 / Math.max(1, [...e.name].length + 3));
      const label = mine ? `${e.name} (${T.team ? '우리' : '나'})` : e.name;
      brushText(ctx, label, X(xs[0] - 8, right), y, size, {
        align: right ? 'left' : 'right', weight: mine ? 'bold' : 'normal',
        color: mine ? COLORS.red : out.has(e) ? 'rgba(60,45,30,0.4)' : COLORS.ink,
      });
    });
    // 결승
    const my = this.slotY(R - 1, 0);   // 결승 선 높이
    sealStamp(ctx, 640, my - 5, 74, '優勝', { rot: -0.05 });
    brushText(ctx, '결승', 640, my + 65, 20, { weight: 'normal', color: '#5a4630' });
    const fin = T.results[R - 1];
    if (fin) {
      const champ = fin[0].winner, sc = fin[0].score;
      const [w, l] = champ === fin[0].a ? sc : [sc[1], sc[0]];   // 우승자 점수를 앞에
      brushText(ctx, champ.name, 640, my + 105, 28, { color: champ === T.player ? COLORS.red : COLORS.ink });
      brushText(ctx, `${w} - ${l}`, 640, my + 137, 16, { weight: 'normal', color: '#7a5a3a' });
    }
    if (!T.lost && !T.champion) {
      const o = T.opponent();
      const line = T.team ? T.nextLine() : `다음 시합 — ${ROUND_NAMES[T.round]} : ${o.name}  (${o.aff} · ${o.dan}단 · ${STANCES[o.stance].name} · 특기 ${o.style})`;
      brushText(ctx, line, 640, 616, T.team ? 18 : 20, { weight: 'normal' });
      drawButton(ctx, this.btn, hitBtn(this.btn, Game.mouse.x, Game.mouse.y));
    }
    lgTourLine(ctx, T);   // 이번 대회가 랭킹에 기록되는지
  },
};

// ── 선수 소개 ──
const VersusScene = {
  enter() {
    const T = Game.tour;
    this.opp = T.opponent();
    this.tip = pick(TIPS);
    const pc = Game.color, oc = pc === 'white' ? 'blue' : 'white';
    this.fL = displayFighter(pc, 1, undefined, Game.stance);
    this.fR = displayFighter(oc, -1, this.opp.look, this.opp.stance);
    this.fL.x = -2.3;
    this.fR.x = 2.3;
    this.cam = fixedCamera(0, 138, 560);
    Sound.fx.taiko(undefined, 0.8, 1);
    this.btn = { x: 520, y: 652, w: 240, h: 54, label: '시합 시작', primary: true, size: 26 };
  },
  update(dt) {
    this.t += dt;
    this.fL.update(dt, this.fR, null);
    this.fR.update(dt, this.fL, null);
    if (Input.wasPressed('Escape')) { Game.go(BracketScene); return; }
    if ((confirmPressed() && this.t > 0.25) || (Game.auto && this.t > 1.2)) Game.go(MatchScene);
  },
  click(x, y) { if (hitBtn(this.btn, x, y)) Game.go(MatchScene); },
  draw(ctx) {
    const T = Game.tour, o = this.opp;
    drawPaperBG(ctx);
    const pc = COLORS[Game.color], oc = COLORS[Game.color === 'white' ? 'blue' : 'white'];
    inkSwipe(ctx, 320, 176, 520, 190, Game.color === 'white' ? 'rgba(120,110,95,0.18)' : 'rgba(40,80,170,0.22)', 21, 1);
    inkSwipe(ctx, 960, 176, 520, 190, Game.color === 'white' ? 'rgba(40,80,170,0.22)' : 'rgba(120,110,95,0.18)', 22, 1);
    brushText(ctx, ROUND_NAMES[T.round], 640, 54, 46);
    brushText(ctx, Game.name, 320, 150, 48);
    brushText(ctx, `${pc.name} 도복 · ${T.player.aff}`, 320, 200, 20, { weight: 'normal', color: '#4a3826' });
    brushText(ctx, o.name, 960, 150, 48);
    brushText(ctx, `${oc.name} 도복 · ${o.aff}`, 960, 200, 20, { weight: 'normal', color: '#4a3826' });
    brushText(ctx, `${o.dan}단 · ${STANCES[o.stance].name} · 특기 ${o.style}`, 960, 230, 20, { weight: 'normal', color: '#4a3826' });
    brushText(ctx, `${STANCES[Game.stance].name} 자세`, 320, 230, 20, { weight: 'normal', color: '#4a3826' });
    sealStamp(ctx, 640, 300, 96, '對', { rot: 0.04 });
    inkSwipe(ctx, 640, 562, 1100, 16, '#2a1d14', 9, 0.3);
    drawFighter(ctx, this.cam, this.fL);
    drawFighter(ctx, this.cam, this.fR);
    const size = Touch.on ? 21 : 18, lh = size + 6;
    const lines = textLines(ctx, '요령 — ' + tipText(this.tip), 740, size);
    const bh = 24 + lines.length * lh, top = Math.min(582, 646 - bh);
    ctx.save();
    ctx.fillStyle = 'rgba(255,250,238,0.6)';
    roundRect(ctx, 250, top, 780, bh, 8);
    ctx.fill();
    ctx.restore();
    lines.forEach((l, i) => brushText(ctx, l, 640, top + 12 + lh / 2 + i * lh, size, { weight: 'normal' }));
    drawButton(ctx, this.btn, hitBtn(this.btn, Game.mouse.x, Game.mouse.y));
  },
};

// ── 시합 ──
const MatchScene = {
  enter() {
    const T = Game.tour, opp = T.opponent();
    const pc = Game.color, oc = pc === 'white' ? 'blue' : 'white';
    this.opp = opp;
    this.roundPlayed = T.round;
    this.match = new Match({
      round: T.round,
      auto: Game.auto,
      left: { name: Game.name, color: pc, isPlayer: true, look: LOOKS.player, aff: T.player.aff, level: 2, style: '머리', stance: Game.stance },
      right: { name: opp.name, color: oc, isPlayer: false, look: opp.look, aff: opp.aff, level: ROUND_SKILL[T.round], style: opp.style, stance: opp.stance },
      onEnd: (r) => this.onEnd(r),
    });
    Touch.releaseAll();
  },
  update(dt) {
    this.t += dt;
    const m = this.match;
    if (Input.wasPressed('Escape') && !m.done) m.paused = !m.paused;
    if (m.paused && Input.wasPressed('KeyQ')) { m.paused = false; m.forfeit(); return; }
    if (m.paused && Input.wasPressed('KeyH')) { Manual.open(); return; }
    m.update(dt);
  },
  pause() { if (this.match && !this.match.done) this.match.paused = true; },
  click(x, y) {
    const m = this.match;
    if (!m || m.done) return;
    if (m.paused) {
      const b = m.pauseButtons().find((b) => hitBtn(b, x, y));
      if (!b) return;
      if (b.id === 'resume') m.paused = false;
      else if (b.id === 'manual') Manual.open();
      else if (b.id === 'forfeit' && !m.forfeitArmed) m.forfeitArmed = true;   // 잘못 눌러 토너먼트가 끝나지 않게 한 번 더 확인
      else if (b.id === 'forfeit') { m.paused = false; m.forfeit(); }
      else Sound.toggleMute();
      return;
    }
    if (Touch.hitPause(x, y)) { m.paused = true; return; }
    m.tapped = true;
  },
  draw(ctx) { this.match.draw(ctx); },
  onEnd(r) {
    const T = Game.tour;
    T.finishRound(r.playerWon, r.playerPoints.length, r.oppPoints.length);
    if (r.playerWon) Game.record(T.round);
    if (T.champion) { Game.titles++; store.set('titles', Game.titles); Account.winTour(T); }
    Game.go(ResultScene, Object.assign({ roundPlayed: this.roundPlayed, opp: this.opp }, r));
  },
};

// ── 결과 ──
const ResultScene = {
  enter(r) {
    this.r = r;
    Sound.play(null);
    this.btn = { x: 500, y: 600, w: 280, h: 58, label: '', primary: true, size: 26 };
    const T = Game.tour;
    this.btn.label = !r.playerWon ? '처음으로' : T.champion ? '시상식' : '대진표로';
  },
  update(dt) {
    this.t += dt;
    if ((confirmPressed() && this.t > 0.6) || (Game.auto && this.t > 2.0)) this.next();
  },
  click(x, y) { if (this.t > 0.4 && hitBtn(this.btn, x, y)) this.next(); },
  next() {
    const T = Game.tour;
    if (!this.r.playerWon) { Game.quitTour(); Game.go(TitleScene); }
    else if (T.champion) Game.go(AwardScene);
    else Game.go(BracketScene);
  },
  marks(ctx, pts, x, y, dir) {
    pts.forEach((m, i) => {
      const px = x + dir * i * 46;
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, y, 19, 0, Math.PI * 2);
      ctx.stroke();
      brushText(ctx, TARGETS[m].mark, px, y + 1, 22, { color: COLORS.red });
    });
  },
  draw(ctx) {
    const r = this.r, rn = ROUND_NAMES[r.roundPlayed];
    drawPaperBG(ctx, r.playerWon ? null : 'rgba(40,30,20,0.12)');
    if (r.playerWon) {
      sealStamp(ctx, 640, 210, 170, '勝', { rot: -0.06 });
      brushText(ctx, `${rn} 승리!`, 640, 360, 50);
    } else {
      enso(ctx, 640, 205, 120, 0.25);
      brushText(ctx, '敗', 640, 205, 150, { color: '#2a201a' });
      brushText(ctx, r.forfeited ? `${rn}에서 기권했습니다` : `${rn}에서 졌습니다`, 640, 360, 44);
    }
    const my = r.playerPoints.length, op = r.oppPoints.length;
    brushText(ctx, `${Game.name}  ${my} : ${op}  ${r.opp.name}`, 640, 432, 28, { weight: 'normal' });
    this.marks(ctx, r.playerPoints, 640 - 150, 486, -1);
    this.marks(ctx, r.oppPoints, 640 + 150, 486, 1);
    if (r.encho) brushText(ctx, '연장 승부', 640, 486, 18, { weight: 'normal', color: '#5a4630' });
    const msg = r.playerWon ? (Game.tour.champion ? '결승까지 모두 이겼습니다!' : `다음은 ${ROUND_NAMES[r.roundPlayed + 1]}입니다.`) : '지면 처음부터 — 새 대회에서 다시 도전하세요.';
    brushText(ctx, msg, 640, 548, 22, { weight: 'normal', color: '#4a3826' });
    drawButton(ctx, this.btn, hitBtn(this.btn, Game.mouse.x, Game.mouse.y));
  },
};
