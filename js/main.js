'use strict';
/*
 * 시작 — 화면 크기 맞춤, 고정 간격(1/60초) 게임 루프, 마우스·터치, 시험용 주소 옵션
 *  ?touch=1  터치 조작을 늘 보임 (0이면 늘 숨김, 없으면 기기에 따라 저절로)
 *  ?auto=1   플레이어도 NPC가 조종 (전체 흐름 자동 시험)
 *  ?mode=solo / ?mode=team  처음 종목 고르기를 건너뜀 (개인전 / 단체전)
 *  ?speed=4  게임 속도 배수 (시험용)
 *  ?debug    판정 수치 표시
 */
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const holder = document.getElementById('stage');
  const speed = clamp(parseFloat(URL_PARAMS.get('speed')) || 1, 0.25, 8);

  function resize() {
    const s = Math.min(window.innerWidth / CONFIG.W, window.innerHeight / CONFIG.H);
    const cw = Math.max(320, Math.floor(CONFIG.W * s));
    const ch = Math.max(180, Math.floor(CONFIG.H * s));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    holder.style.width = cw + 'px';
    holder.style.height = ch + 'px';
    View.scale = cw / CONFIG.W;
    for (const b of TEXT_BOXES) b.layout();
    // 휴대폰을 세로로 들면 '가로로 돌려 주세요'가 덮으므로 시합은 멈춤
    if (Touch.portrait() && Game.scene && Game.scene.pause) Game.scene.pause();
  }
  addEventListener('resize', resize);
  resize();

  const toLogical = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * CONFIG.W, y: ((e.clientY - r.top) / r.height) * CONFIG.H };
  };
  Touch.init(canvas, toLogical);
  canvas.addEventListener('pointermove', (e) => {
    const p = toLogical(e);
    Game.mouse.x = p.x;
    Game.mouse.y = p.y;
  });
  canvas.addEventListener('pointerdown', (e) => {
    const p = toLogical(e);
    Game.mouse.x = p.x;
    Game.mouse.y = p.y;
    if (e.pointerType === 'mouse') Game.click(p.x, p.y);
  });
  // 손가락·펜은 뗄 때 누른 것으로 침 — 휴대폰 브라우저는 소리·전체 화면을 손을 뗄 때만 허락함
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') return;
    const p = toLogical(e);
    Game.mouse.x = Game.mouse.y = -1;
    Game.click(p.x, p.y);
  });
  canvas.addEventListener('pointercancel', () => { Game.mouse.x = Game.mouse.y = -1; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && Game.scene && Game.scene.pause) Game.scene.pause();
  });

  for (const b of TEXT_BOXES) b.init();
  Game.go(ModeScene);

  let last = performance.now(), acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const real = Math.min(0.25, (now - last) / 1000);
    last = now;
    acc += real * speed;
    const maxSteps = Math.ceil(8 * speed);
    let steps = 0;
    while (acc >= CONFIG.STEP && steps < maxSteps) {
      Game.update(CONFIG.STEP);
      Input.endStep();
      acc -= CONFIG.STEP;
      steps++;
    }
    if (steps >= maxSteps) acc = 0;
    ctx.setTransform(canvas.width / CONFIG.W, 0, 0, canvas.height / CONFIG.H, 0, 0);
    Game.draw(ctx);
  }
  requestAnimationFrame(frame);

  // 시험·디버그용
  window.KG = { Game, Input, Sound, Touch, get match() { return Game.scene && Game.scene.match; } };
})();
