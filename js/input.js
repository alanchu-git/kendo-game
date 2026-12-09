'use strict';
/* 키보드 입력 — 한글 입력 상태에서도 되도록 물리 키(code) 기준 */

const Input = (() => {
  const down = new Set();
  const pressed = new Set();
  const GAME_KEYS = new Set([
    'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyK', 'KeyL', 'KeyP', 'KeyM', 'KeyQ',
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
  addEventListener('blur', () => { down.clear(); });
  addEventListener('pointerdown', () => Sound.unlock());

  return {
    isDown: (code) => down.has(code),
    wasPressed: (code) => pressed.has(code),
    any: (...codes) => codes.some((c) => pressed.has(c)),
    consume: (code) => pressed.delete(code),
    /* 논리 프레임 한 번이 끝날 때마다 호출 — 눌림 신호는 한 프레임만 유효 */
    endStep() { pressed.clear(); },
    setTyping(v) { typing = v; if (v) { down.clear(); pressed.clear(); } },
    get typing() { return typing; },
    /* 플레이어 조작: A/D 앞뒤, W/S 옆걸음, J 손목, K 머리, L 허리, Space 막기(누르는 동안) */
    player() {
      return {
        left: down.has('KeyA'),
        right: down.has('KeyD'),
        up: down.has('KeyW'),
        down: down.has('KeyS'),
        kote: pressed.has('KeyJ'),
        men: pressed.has('KeyK'),
        do: pressed.has('KeyL'),
        guard: down.has('Space'),
      };
    },
  };
})();

function emptyInput() {
  return { left: false, right: false, up: false, down: false, kote: false, men: false, do: false, guard: false };
}
