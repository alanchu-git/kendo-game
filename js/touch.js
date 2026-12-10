'use strict';
/*
 * 터치 조작 — 휴대폰·태블릿 화면 위 조작. 키보드와 같은 키 입력으로 바꿔 넘기므로 판정·NPC는 그대로
 *  왼쪽 아무 데나: 이동 막대 (손가락이 닿은 자리에 생김) — 좌우 = 앞뒤, 위아래 = 옆걸음
 *  오른쪽: 머리·손목·허리 버튼, 막기는 누르는 동안. 막기에서 허리로 손가락을 밀어도 눌림 (받아허리)
 *         손목을 누르고 곧바로(손목이 닿기 전에) 머리를 누르거나, 손목에서 머리로 손가락을 밀거나, 둘을 함께 누르면 손목머리. 찌름 버튼은 중단일 때만 보이고 게이지가 차면 밝아짐
 *  오른쪽 위: 일시정지
 * 화면을 손가락으로 만지면 터치 조작으로, 게임 키를 누르면 키보드 조작으로 바뀜.
 * 처음에는 손가락이 주된 입력인 기기(휴대폰·태블릿)면 터치 조작.
 *  ?touch=1  늘 터치 조작   ?touch=0  늘 키보드 조작
 */
const Touch = (() => {
  const param = URL_PARAMS.get('touch');
  const force = param === null ? null : param !== '0';
  const STICK = { x: 160, y: 574, r: 80, knob: 34, zone: 560 };   // 쉴 때 자리·반지름, zone보다 왼쪽에 닿으면 이동 막대
  const BUTTONS = [
    { code: 'KeyK', label: '머리', x: 1190, y: 428, r: 48 },
    { code: 'KeyJ', label: '손목', x: 1094, y: 522, r: 48 },
    { code: 'KeyL', label: '허리', x: 1190, y: 616, r: 48 },
    { code: 'Space', label: '막기', x: 996, y: 620, r: 58, hold: true },
    { code: 'KeyI', label: '찌름', x: 996, y: 438, r: 44, tsuki: true },
  ];
  const DO_BTN = BUTTONS[2], TSUKI_BTN = BUTTONS[4];
  for (const b of BUTTONS) b.n = 0;            // 누르고 있는 손가락 수
  const PAUSE = { x: 1234, y: 46, r: 26 };
  const DIRS = ['KeyA', 'KeyD', 'KeyW', 'KeyS'];
  const KEYBOARD = new Set([...DIRS, 'KeyJ', 'KeyK', 'KeyL', 'KeyI', 'Space', 'Enter', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  const dirs = {};
  const stick = { id: null, ox: STICK.x, oy: STICK.y, x: STICK.x, y: STICK.y };
  const fingers = new Map();                   // 손가락(pointerId) → 누르고 있는 버튼
  let on = false;
  let toLogical = null;

  function setOn(v) {
    if (force !== null) v = force;
    if (on === v) return;
    on = v;
    if (typeof document !== 'undefined' && document.body) document.body.classList.toggle('touch', v);
    if (!v) releaseAll();
  }

  /* 플레이어가 직접 하는 시합이 멈추지 않고 진행 중일 때만 조작을 받음 */
  function live() {
    const m = Game.scene && Game.scene.match;
    return !!(m && !m.paused && !m.done && m.player && !m.ai.has(m.player));
  }

  /* 찌름 버튼은 중단 선수만 */
  function tsukiShown() {
    const m = Game.scene && Game.scene.match;
    return !!(m && m.player && m.player.canTsuki);
  }
  /* 닿은 자리에서 가장 가까운 버튼 — 버튼 반지름의 tol배 안쪽만 */
  function nearest(p, tol) {
    let best = null, bd = tol;
    for (const b of BUTTONS) {
      if (b.tsuki && !tsukiShown()) continue;
      const d = Math.hypot(p.x - b.x, p.y - b.y) / b.r;
      if (d < bd) { best = b; bd = d; }
    }
    return best;
  }
  function press(b) {
    b.n++;
    if (b.hold) Input.vhold(b.code, true);
    else Input.vpress(b.code);
  }
  function release(b) {
    b.n = Math.max(0, b.n - 1);
    if (b.hold && b.n === 0) Input.vhold(b.code, false);
  }

  /* 막대 방향 → 키. 가로에서 30° 안쪽은 앞뒤만, 60° 넘으면 옆걸음만, 그 사이는 둘 다 */
  function setDirs(nx, ny) {
    const len = Math.hypot(nx, ny);
    const ux = len > 0.25 ? nx / len : 0, uy = len > 0.25 ? ny / len : 0;
    const want = { KeyA: ux < -0.5, KeyD: ux > 0.5, KeyW: uy < -0.5, KeyS: uy > 0.5 };
    for (const c of DIRS) {
      if (!!dirs[c] === want[c]) continue;
      dirs[c] = want[c];
      Input.vhold(c, want[c]);
    }
  }
  function moveStick(p) {
    const R = STICK.r;
    let dx = p.x - stick.ox, dy = p.y - stick.oy;
    const len = Math.hypot(dx, dy);
    // 손가락이 막대 밖으로 멀리 나가면 받침이 따라옴 — 반대쪽으로 돌릴 때 바로 바뀜
    if (len > R * 1.5) {
      const k = (len - R * 1.5) / len;
      stick.ox += dx * k;
      stick.oy += dy * k;
      dx -= dx * k;
      dy -= dy * k;
    }
    stick.x = p.x;
    stick.y = p.y;
    setDirs(dx / R, dy / R);
  }
  function releaseAll() {
    for (const b of fingers.values()) release(b);
    fingers.clear();
    stick.id = null;
    setDirs(0, 0);
  }

  function onDown(e) {
    if (e.pointerType === 'mouse') return;
    setOn(true);
    if (!on || !live()) return;
    const p = toLogical(e);
    if (p.x < STICK.zone && stick.id === null) {
      stick.id = e.pointerId;
      stick.ox = clamp(p.x, STICK.r + 10, STICK.zone - STICK.r);
      stick.oy = clamp(p.y, STICK.r + 10, CONFIG.H - STICK.r - 10);
      moveStick(p);
      return;
    }
    const b = nearest(p, 1.45);
    if (b) {
      fingers.set(e.pointerId, b);
      press(b);
    }
  }
  function onMove(e) {
    if (e.pointerId === stick.id) { moveStick(toLogical(e)); return; }
    const cur = fingers.get(e.pointerId);
    if (!cur) return;
    // 손가락을 밀어 다른 버튼 위에 올리면 그 버튼을 누름 — 막기에서 허리로 밀면 받아허리
    const b = nearest(toLogical(e), 1.05);
    if (b && b !== cur) {
      release(cur);
      fingers.set(e.pointerId, b);
      press(b);
    }
  }
  function onUp(e) {
    if (e.pointerId === stick.id) { stick.id = null; setDirs(0, 0); return; }
    const b = fingers.get(e.pointerId);
    if (b) {
      fingers.delete(e.pointerId);
      release(b);
    }
  }

  function init(canvas, toLog) {
    toLogical = toLog;
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if (!Input.typing && KEYBOARD.has(e.code)) setOn(false); });
    addEventListener('blur', releaseAll);
    setOn(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
  }

  /* 전체 화면 + 가로 고정 — 안드로이드 크롬 등. 아이폰 사파리는 전체 화면이 없어 홈 화면에 추가해서 쓰면 됨 */
  function lockLandscape() {
    try {
      const o = screen.orientation;
      if (o && o.lock) o.lock('landscape').catch(() => {});
    } catch (e) { /* 안 되는 기기 */ }
  }
  function fullscreen() {
    if (typeof document === 'undefined') return;
    const d = document, el = d.documentElement;
    if (d.fullscreenElement || d.webkitFullscreenElement) { lockLandscape(); return; }
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    try {
      const p = req.call(el, { navigationUI: 'hide' });
      if (p && p.then) p.then(lockLandscape, () => {});
    } catch (e) { /* 안 되는 브라우저 */ }
  }

  // ── 그리기 ──
  function circle(ctx, x, y, r, fill, stroke, lw) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
  }
  function draw(ctx, m) {
    if (!on || !m.player || m.ai.has(m.player) || m.done) return;
    const dim = m.phase === 'intro' || m.phase === 'end' ? 0.35 : 1;
    ctx.save();
    ctx.globalAlpha = dim;
    // 이동 막대 — 받침, 방향 화살촉(누르는 쪽은 밝게), 손잡이
    const act = stick.id !== null, R = STICK.r;
    const bx = act ? stick.ox : STICK.x, by = act ? stick.oy : STICK.y;
    circle(ctx, bx, by, R, 'rgba(22,14,9,0.32)', 'rgba(246,236,216,0.42)', 2);
    for (const [c, ax, ay] of [['KeyA', -1, 0], ['KeyD', 1, 0], ['KeyW', 0, -1], ['KeyS', 0, 1]]) {
      const cx = bx + ax * (R - 15), cy = by + ay * (R - 15);
      ctx.fillStyle = dirs[c] ? 'rgba(255,246,228,0.95)' : 'rgba(246,236,216,0.4)';
      ctx.beginPath();
      ctx.moveTo(cx + ax * 9, cy + ay * 9);
      ctx.lineTo(cx - ax * 4 - ay * 8, cy - ay * 4 + ax * 8);
      ctx.lineTo(cx - ax * 4 + ay * 8, cy - ay * 4 - ax * 8);
      ctx.closePath();
      ctx.fill();
    }
    let kx = 0, ky = 0;
    if (act) {
      kx = stick.x - bx;
      ky = stick.y - by;
      const l = Math.hypot(kx, ky), max = R - 18;
      if (l > max) { kx *= max / l; ky *= max / l; }
    }
    circle(ctx, bx + kx, by + ky, STICK.knob, act ? 'rgba(246,236,216,0.62)' : 'rgba(246,236,216,0.3)', 'rgba(26,20,16,0.4)', 2);
    // 기술 버튼 — 누르는 동안 붉게
    const P = m.player;
    for (const b of BUTTONS) {
      if (b.tsuki) { drawTsuki(ctx, b, P, m, dim); continue; }
      const down = b.n > 0;
      const fill = down ? 'rgba(179,38,30,0.8)' : b.hold ? 'rgba(28,40,72,0.52)' : 'rgba(22,14,9,0.46)';
      circle(ctx, b.x, b.y, b.r * (down ? 0.94 : 1), fill, 'rgba(246,236,216,0.62)', 2.5);
      brushText(ctx, b.label, b.x, b.y + 2, b.hold ? 26 : 24, { color: '#f6ecd8' });
    }
    // 막아 낸 직후 — 허리 버튼 둘레가 깜박이며 받아허리를 알림
    if (m.player.counterT > 0) {
      ctx.globalAlpha = dim * (0.6 + 0.4 * Math.sin(m.time * 22));
      circle(ctx, DO_BTN.x, DO_BTN.y, DO_BTN.r + 9, null, COLORS.red, 5);
      ctx.globalAlpha = dim;
    }
    // 일시정지
    circle(ctx, PAUSE.x, PAUSE.y, PAUSE.r, 'rgba(22,14,9,0.5)', 'rgba(246,236,216,0.55)', 2);
    ctx.fillStyle = '#f6ecd8';
    ctx.fillRect(PAUSE.x - 9, PAUSE.y - 10, 6, 20);
    ctx.fillRect(PAUSE.x + 3, PAUSE.y - 10, 6, 20);
    ctx.restore();
  }

  /* 찌름 버튼 — 게이지만큼 둘레가 차오르고, 가득 차면 붉게 빛남 */
  function drawTsuki(ctx, b, P, m, dim) {
    if (!P.canTsuki) return;
    const ready = P.tsukiReady, down = b.n > 0;
    circle(ctx, b.x, b.y, b.r * (down ? 0.94 : 1), down ? 'rgba(179,38,30,0.85)' : ready ? 'rgba(150,30,22,0.62)' : 'rgba(22,14,9,0.3)', ready ? 'rgba(255,236,200,0.9)' : 'rgba(246,236,216,0.35)', 2.5);
    ctx.lineWidth = 5;
    ctx.strokeStyle = ready ? '#ffd27a' : 'rgba(246,236,216,0.75)';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r + 7, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * P.gauge) / TSUKI.max);
    ctx.stroke();
    if (ready) {
      ctx.globalAlpha = dim * (0.55 + 0.45 * Math.sin(m.time * 9));
      circle(ctx, b.x, b.y, b.r + 13, null, '#ffb347', 3);
      ctx.globalAlpha = dim;
    }
    brushText(ctx, b.label, b.x, b.y + 2, 22, { color: ready ? '#fff6e0' : 'rgba(246,236,216,0.55)' });
  }

  return {
    get on() { return on; },
    init,
    draw,
    fullscreen,
    releaseAll,
    hitPause: (x, y) => on && Math.hypot(x - PAUSE.x, y - PAUSE.y) < PAUSE.r * 1.7,
    /* 세로로 든 휴대폰 — 가로로 돌려 달라는 안내가 덮고 있음 */
    portrait: () => on && typeof innerHeight === 'number' && innerHeight > innerWidth,
  };
})();
