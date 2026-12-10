'use strict';
/* 키보드 입력 — 한글 입력 상태에서도 되도록 물리 키(code) 기준. 터치 조작(touch.js)도 같은 키로 바꿔 넣음 */

const Input = (() => {
  const down = new Set();
  const pressed = new Set();
  const vdown = new Set();   // 터치 조작이 누르고 있는 키
  const vfresh = new Set();  // 이번 논리 프레임에 막 누른 터치 키
  const vlate = new Set();   // 한 프레임도 지나기 전에 뗀 터치 키 — 한 번은 눌린 것으로 친 뒤 뗌
  const GAME_KEYS = new Set([
    'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyK', 'KeyL', 'KeyI', 'KeyP', 'KeyM', 'KeyQ',
    'Enter', 'Space', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  ]);
  let typing = false;

  addEventListener('keydown', (e) => {
    Sound.unlock();
    if (typing) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    down.add(e.code);
  });
  addEventListener('keyup', (e) => { down.delete(e.code); });
  addEventListener('blur', () => { down.clear(); vdown.clear(); });
  addEventListener('pointerdown', () => Sound.unlock());
  // 휴대폰 브라우저는 손가락을 뗄 때만 소리를 켜도록 허락함
  addEventListener('pointerup', () => Sound.unlock());
  addEventListener('touchend', () => Sound.unlock());
  const held = (code) => down.has(code) || vdown.has(code);

  return {
    isDown: held,
    wasPressed: (code) => pressed.has(code),
    any: (...codes) => codes.some((c) => pressed.has(c)),
    consume: (code) => pressed.delete(code),
    /* 논리 프레임 한 번이 끝날 때마다 호출 — 눌림 신호는 한 프레임만 유효 */
    endStep() {
      pressed.clear();
      for (const c of vlate) vdown.delete(c);
      vlate.clear();
      vfresh.clear();
    },
    /* 터치 조작용 — vpress 한 번 누름, vhold 누르고 있음/뗌 */
    vpress(code) { pressed.add(code); },
    vhold(code, on) {
      if (on) { vdown.add(code); vfresh.add(code); vlate.delete(code); }
      else if (vfresh.has(code)) vlate.add(code);
      else vdown.delete(code);
    },
    setTyping(v) { typing = v; if (v) { down.clear(); pressed.clear(); } },
    get typing() { return typing; },
    /* 플레이어 조작: A/D 앞뒤, W/S 옆걸음, J 손목, K 머리, L 허리, I 찌름(중단·게이지가 가득 찼을 때), J→K 손목머리(손목이 닿기 전에 K, 함께 눌러도 됨), Space 막기(누르는 동안) */
    player() {
      return {
        left: held('KeyA'),
        right: held('KeyD'),
        up: held('KeyW'),
        down: held('KeyS'),
        kote: pressed.has('KeyJ'),
        men: pressed.has('KeyK'),
        do: pressed.has('KeyL'),
        tsuki: pressed.has('KeyI'),
        guard: held('Space'),
      };
    },
  };
})();

function emptyInput() {
  return { left: false, right: false, up: false, down: false, kote: false, men: false, do: false, tsuki: false, guard: false };
}
