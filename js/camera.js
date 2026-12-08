'use strict';
/* 카메라 — 옆에서 비스듬히 내려다보는 원근 투영. 두 선수를 따라가며 확대·축소 */

class Camera {
  constructor() {
    this.x = 0;           // 화면 가운데가 보는 x (m)
    this.ppm = 150;       // z = 0 에서 1m가 몇 픽셀인지
    this.zMid = 0;
    this.focusY = 0.8;    // 선수 발이 화면 높이의 몇 %에 오는지
    this.horizon = 0;
    this.punchT = 0;
    this.shakeT = 0;
    this.sx = 0;
    this.sy = 0;
    this.update();
  }
  scale(z) { return this.ppm * Camera.DIST / (Camera.DIST - z); }
  project(x, y, z) {
    const s = this.scale(z);
    return {
      x: CONFIG.W / 2 + (x - this.x) * s + this.sx,
      y: this.horizon + (Camera.HEIGHT - y) * s + this.sy,
      s,
    };
  }
  update() { this.horizon = CONFIG.H * this.focusY - Camera.HEIGHT * this.scale(this.zMid); }
  follow(dt, a, b, snap) {
    const mid = (a.x + b.x) / 2;
    const span = Math.abs(a.x - b.x);
    const punch = Math.sin(clamp(this.punchT / 0.7, 0, 1) * Math.PI) * 0.12;
    const width = clamp(span + 4.4, 6.4, 12.5) * (1 - punch);
    const k = snap ? 1 : 1 - Math.pow(0.03, dt);
    this.x = lerp(this.x, clamp(mid, -3.6, 3.6), k);
    this.ppm = lerp(this.ppm, CONFIG.W / width, k);
    this.zMid = lerp(this.zMid, clamp((a.z + b.z) / 2, -3, 3), k);
    this.punchT = Math.max(0, this.punchT - dt);
    this.shakeT = Math.max(0, this.shakeT - dt);
    const amp = this.shakeT * 40;
    this.sx = (Math.random() - 0.5) * amp;
    this.sy = (Math.random() - 0.5) * amp;
    this.update();
  }
  punch(strength = 1) {
    this.punchT = 0.7;
    this.shakeT = 0.16 * strength;
  }
}
Camera.DIST = 22;     // 카메라와 경기장 중심 사이 거리
Camera.HEIGHT = 3.0;  // 카메라 높이

/* 메뉴 화면용 고정 카메라 */
function fixedCamera(x, ppm, floorY) {
  const c = new Camera();
  c.x = x;
  c.ppm = ppm;
  c.focusY = floorY / CONFIG.H;
  c.update();
  return c;
}
