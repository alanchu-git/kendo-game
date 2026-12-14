'use strict';
/*
 * 온라인 대전 — 친구와 방 코드(4자리)로 1대1. 작은 중계 서버(server/)를 거쳐 두 기기를 이음
 *
 *  맞춰 가기(lockstep) — 두 기기가 같은 시합을 똑같이 계산하고, 주고받는 것은 칸(1/60초)마다 누른 키뿐.
 *    내가 누른 키는 D칸 뒤에 쓰이도록 미리 보내고, 상대 키가 아직 안 온 칸에서는 기다림.
 *    키가 그대로면 두 칸씩 모아 보냄 (바뀌면 바로) — 중계 서버로 가는 메시지 수를 줄임.
 *    D는 시작할 때 잰 왕복 시간으로 정함 (가까우면 3칸 = 0.05초).
 *  같은 계산 — 판정 난수는 두 기기가 같은 씨앗을 씀. sin·cos·pow 같은 함수는 브라우저마다 끝자리가
 *    다를 수 있어, 시합을 한 칸 계산하는 동안만 사칙연산으로 만든 함수(DetMath)로 바꿔 씀.
 *    1초마다 시합 상태를 줄인 값(해시)을 주고받아 어긋나면 알림.
 *  연결(RelayLink) — 중계 서버에 WebSocket으로 붙음. 잠깐 끊겨도 다시 붙어 이어 감. 연결 부분만 바꿔 끼울 수 있게
 *    같은 모양(send · onMessage · onClose · close)으로 두어, 시합·화면은 연결 방식과 상관없이 그대로 씀.
 */

// ── 어느 브라우저에서나 똑같이 나오는 수학 함수 (덧셈·뺄셈·곱셈·나눗셈·제곱근·내림만 씀) ──
const DetMath = (() => {
  const PI = 3.141592653589793, HALF_PI = 1.5707963267948966;
  const HP_HI = 1.5707963267341256, HP_LO = 6.077100506506192e-11;     // π/2를 둘로 나눠 빼서 어긋남을 줄임
  const LN2 = 0.6931471805599453, LN2_HI = 0.6931471803691238, LN2_LO = 1.9082149292705877e-10;
  const SQRT2 = 1.4142135623730951, SQRT3 = 1.7320508075688772, TAN_PI_12 = 0.2679491924311227;
  const S = [-1 / 6, 1 / 120, -1 / 5040, 1 / 362880, -1 / 39916800, 1 / 6227020800, -1 / 1307674368000];
  const C = [-1 / 2, 1 / 24, -1 / 720, 1 / 40320, -1 / 3628800, 1 / 479001600, -1 / 87178291200];
  const A = [-1 / 3, 1 / 5, -1 / 7, 1 / 9, -1 / 11, 1 / 13, -1 / 15, 1 / 17, -1 / 19, 1 / 21, -1 / 23];
  const L = [1 / 3, 1 / 5, 1 / 7, 1 / 9, 1 / 11, 1 / 13, 1 / 15, 1 / 17, 1 / 19, 1 / 21];
  const E = [1, 1 / 2, 1 / 6, 1 / 24, 1 / 120, 1 / 720, 1 / 5040, 1 / 40320, 1 / 362880, 1 / 3628800, 1 / 39916800, 1 / 479001600, 1 / 6227020800];
  const poly = (c, z) => { let p = 0; for (let i = c.length - 1; i >= 0; i--) p = c[i] + z * p; return p; };
  const sinK = (r) => { const z = r * r; return r + r * z * poly(S, z); };   // |r| ≤ π/4
  const cosK = (r) => 1 + r * r * poly(C, r * r);
  let q = 0, r = 0;
  function reduce(x) {   // x = k·π/2 + r → 사분면 q와 나머지 r
    const k = Math.floor(x / HALF_PI + 0.5);
    q = k - 4 * Math.floor(k / 4);
    r = (x - k * HP_HI) - k * HP_LO;
  }
  function sin(x) { reduce(+x); return q === 0 ? sinK(r) : q === 1 ? cosK(r) : q === 2 ? -sinK(r) : -cosK(r); }
  function cos(x) { reduce(+x); return q === 0 ? cosK(r) : q === 1 ? -sinK(r) : q === 2 ? -cosK(r) : sinK(r); }
  function tan(x) { reduce(+x); const s = sinK(r), c = cosK(r); return q === 1 || q === 3 ? -c / s : s / c; }
  function atan(x) {
    x = +x;
    if (x !== x) return NaN;
    const neg = x < 0;
    if (neg) x = -x;
    let inv = false, off = 0;
    if (x > 1) { x = 1 / x; inv = true; }
    if (x > TAN_PI_12) { x = (x * SQRT3 - 1) / (x + SQRT3); off = PI / 6; }
    const z = x * x;
    let a = off + (x + x * z * poly(A, z));
    if (inv) a = HALF_PI - a;
    return neg ? -a : a;
  }
  function atan2(y, x) {
    y = +y; x = +x;
    if (x !== x || y !== y) return NaN;
    if (x > 0) return atan(y / x);
    if (x < 0) return y < 0 || (y === 0 && 1 / y < 0) ? atan(y / x) - PI : atan(y / x) + PI;
    if (y > 0) return HALF_PI;
    if (y < 0) return -HALF_PI;
    return 1 / x < 0 ? (1 / y < 0 ? -PI : PI) : y;
  }
  const asin = (x) => atan2(x, Math.sqrt((1 - x) * (1 + x)));
  const acos = (x) => atan2(Math.sqrt((1 - x) * (1 + x)), x);
  function log(x) {
    x = +x;
    if (!(x > 0)) return x === 0 ? -Infinity : NaN;
    if (x === Infinity) return x;
    let e = 0;
    while (x >= 2) { x *= 0.5; e++; }        // 2로 나누고 곱하는 것은 정확 — 몇 번 했는지(e)만 셈
    while (x < 1) { x *= 2; e--; }
    if (x > SQRT2) { x *= 0.5; e++; }
    const s = (x - 1) / (x + 1), z = s * s;
    return 2 * s * (1 + z * poly(L, z)) + e * LN2;
  }
  function exp(x) {
    x = +x;
    if (x !== x) return NaN;
    if (x > 709.782712893384) return Infinity;
    if (x < -745.1332191019411) return 0;
    let k = Math.floor(x / LN2 + 0.5);
    const rr = (x - k * LN2_HI) - k * LN2_LO;    // |rr| ≤ ln2/2
    let p = 1 + rr * poly(E, rr);
    while (k > 30) { p *= 1073741824; k -= 30; }
    while (k < -30) { p /= 1073741824; k += 30; }
    return k >= 0 ? p * (1 << k) : p / (1 << -k);
  }
  function pow(x, y) {
    x = +x; y = +y;
    if (y === 0) return 1;
    if (x !== x || y !== y) return NaN;
    if (y === Math.floor(y) && y >= -64 && y <= 64) {    // 정수 지수는 곱셈으로
      let n = y < 0 ? -y : y, b = x, p = 1;
      while (n > 0) { if (n % 2 === 1) p *= b; b *= b; n = Math.floor(n / 2); }
      return y < 0 ? 1 / p : p;
    }
    if (x > 0) return x === Infinity ? (y > 0 ? Infinity : 0) : exp(y * log(x));
    if (x === 0) return y > 0 ? 0 : Infinity;
    if (y !== Math.floor(y)) return NaN;
    const p = exp(y * log(-x));
    return y % 2 === 0 ? p : -p;
  }
  function hypot() {
    let s = 0;
    for (let i = 0; i < arguments.length; i++) {
      const v = +arguments[i];
      if (v === Infinity || v === -Infinity) return Infinity;
      s += v * v;
    }
    return Math.sqrt(s);
  }
  return { sin, cos, tan, atan, atan2, asin, acos, exp, log, pow, hypot };
})();

const DET_KEYS = Object.keys(DetMath);
/* fn을 부르는 동안만 Math의 sin·cos·pow… 를 DetMath로 바꿔 둠 (그리기는 원래 함수 그대로) */
function detStep(fn) {
  const saved = DET_KEYS.map((k) => Math[k]);
  for (const k of DET_KEYS) Math[k] = DetMath[k];
  try { fn(); } finally { DET_KEYS.forEach((k, i) => { Math[k] = saved[i]; }); }
}

// ── 한 칸의 키 — 숫자 하나에 담아 보냄 ──
const NET_KEYS = ['left', 'right', 'up', 'down', 'kote', 'men', 'do', 'tsuki', 'guard'];
const NET_SKIP = 1 << 9, NET_QUIT = 1 << 10;
const NET_PRESS = (1 << 4) | (1 << 5) | (1 << 6) | (1 << 7) | NET_SKIP | NET_QUIT;   // 누른 순간만 있는 키 — 기다리는 동안 눌러도 모아 둠
const NET_ALL = ((1 << NET_KEYS.length) - 1) | NET_SKIP | NET_QUIT;                    // 키 값이 쓸 수 있는 비트 전부
function packInput(inp) {
  let b = 0;
  for (let i = 0; i < NET_KEYS.length; i++) if (inp[NET_KEYS[i]]) b |= 1 << i;
  return b;
}
function unpackInput(b) {
  const o = emptyInput();
  for (let i = 0; i < NET_KEYS.length; i++) o[NET_KEYS[i]] = (b & (1 << i)) !== 0;
  return o;
}

/* 맞춰 가기 — 시합 하나. side는 내 자리('L' 방 만든 쪽 · 'R' 들어온 쪽), send는 상대에게 보내기 */
class Lockstep {
  constructor(o) {
    this.m = o.match;
    this.side = o.side;
    this.other = o.side === 'L' ? 'R' : 'L';
    this.D = o.delay;
    this.g = o.g || 0;                // 몇 번째 시합인지 — 지난 시합의 늦게 온 키를 버림
    this.send = o.send;
    this.frame = 0;                   // 다음에 계산할 칸
    this.inp = { L: new Map(), R: new Map() };
    for (let f = 0; f < this.D; f++) { this.inp.L.set(f, 0); this.inp.R.set(f, 0); }
    this.nextLocal = this.D;          // 내 키를 다음에 채울 칸
    this.press = 0;
    this.held = 0;
    this.latch = { L: false, R: false };
    this.latchPhase = '';
    this.lastRemote = this.D - 1;     // 상대 키를 받은 마지막 칸
    this.lag = 0;                     // 한쪽으로 가는 데 걸리는 칸 수 (왕복 시간의 반)
    this.rest = 0;
    this.waitT = 0;                   // 상대 키를 기다린 시간(초)
    this.waits = 0;                   // 기다린 칸 수 · 일부러 쉰 칸 수 (시험용)
    this.rests = 0;
    this.mine = new Map();
    this.theirs = new Map();
    this.desync = -1;                 // 어긋난 칸 (없으면 -1)
    this.outB = [];                   // 아직 안 보낸 내 키 (outF까지)
    this.outF = 0;
    this.lastB = -1;
  }
  /* 이번 화면 칸에 누른 키 — 움직임·막기는 지금 것, 치기·건너뛰기·기권은 보낼 때까지 모아 둠 */
  sample(bits) {
    this.press |= bits & NET_PRESS;
    this.held = bits & ~NET_PRESS;
  }
  receive(msg) {
    if (msg.g !== this.g) return;
    if (msg.t === 'in') {
      const bs = Array.isArray(msg.b) ? msg.b : [msg.b], f = msg.f;
      // 묶음은 1~8칸, 칸 번호는 정수이고 지금 칸 근처만 — 이상한 메시지가 '받은 칸'(속도 조절)을 앞당기거나 표를 부풀리지 않게
      //  (두 기기는 서로의 키 없이는 못 나아가서 2D칸 넘게 벌어지지 않음 — 넉넉히 잡음)
      if (!bs.length || bs.length > 8 || !Number.isSafeInteger(f) || f < this.frame - 120 || f > this.frame + 600) return;
      for (const v of bs) if (!Number.isInteger(v) || v < 0 || v > NET_ALL) return;   // 키 값이 하나라도 이상하면 묶음 전체를 버림 (반만 넣지 않게)
      for (let i = 0; i < bs.length; i++) this.inp[this.other].set(f - bs.length + 1 + i, bs[i]);
      if (f > this.lastRemote) this.lastRemote = f;
    } else if (msg.t === 'h') {
      this.theirs.set(msg.f, msg.h);
      this.checkHash(msg.f);
    }
  }
  /* 상대가 지금 몇 칸째쯤인지에 견줘 내가 앞선 칸 수 */
  advantage() { return this.frame - (this.lastRemote - this.D + 1 + this.lag); }
  /* 화면 한 칸마다 — 상대 키가 와 있으면 시합을 한 칸 계산. 계산했으면 true */
  tick() {
    if (this.m.done || this.desync >= 0) { this.flush(); return false; }
    // 상대보다 2칸 넘게 앞서 있으면 가끔 한 칸 쉼 — 둘이 비슷한 칸에 있어야 늦게 온 키 때문에 멈추는 일이 적음
    if (this.rest > 0) this.rest--;
    else if (this.advantage() >= 2) { this.rest = 8; this.rests++; this.flush(); return false; }
    if (!this.inp[this.other].has(this.frame)) { this.waitT += CONFIG.STEP; this.waits++; this.flush(); return false; }
    this.waitT = 0;
    if (this.nextLocal <= this.frame + this.D) this.commit();
    this.step();
    if (this.m.done) this.flush();   // 끝난 칸의 키도 상대에게 가야 상대도 끝남
    return true;
  }
  commit() {
    const b = this.held | this.press, f = this.nextLocal++;
    this.press = 0;
    this.inp[this.side].set(f, b);
    // 보내는 횟수를 줄임 — 키가 바뀌면 바로, 그대로면 두 칸씩 모아 보냄 (중계 서버 요금이 메시지 수로 매겨짐)
    //  모아 둔 채 이 칸을 못 넘기면(상대를 기다림·쉼·끝) tick이 바로 보냄 — 서로 상대의 남은 키를 기다리며 멈추지 않게
    this.outB.push(b);
    this.outF = f;
    if (this.outB.length >= 2 || b !== this.lastB) this.flush();
    this.lastB = b;
  }
  flush() {
    if (!this.outB.length) return;
    this.send({ t: 'in', g: this.g, f: this.outF, b: this.outB });
    this.outB = [];
  }
  step() {
    const m = this.m, F = this.frame;
    const bL = this.inp.L.get(F), bR = this.inp.R.get(F);
    this.inp.L.delete(F);
    this.inp.R.delete(F);
    // 례·발도·끝 인사 건너뛰기는 두 사람이 모두 눌렀을 때 (한 사람만 누르면 그대로 봄)
    if (m.phase !== this.latchPhase) { this.latchPhase = m.phase; this.latch.L = this.latch.R = false; m.netSkip = false; }
    if (m.phase === 'intro' || m.phase === 'end') {
      if (bL & NET_SKIP) this.latch.L = true;
      if (bR & NET_SKIP) this.latch.R = true;
      if (this.latch.L && this.latch.R) m.netSkip = true;
    }
    m.left.netIn = unpackInput(bL);
    m.right.netIn = unpackInput(bR);
    detStep(() => {
      if (bL & NET_QUIT) m.netForfeit(m.left);
      if (bR & NET_QUIT) m.netForfeit(m.right);
      if (!m.done) m.update(CONFIG.STEP);
    });
    this.frame = F + 1;
    if (this.frame % 60 === 0) {
      const h = this.hash();
      this.mine.set(this.frame, h);
      this.send({ t: 'h', g: this.g, f: this.frame, h });
      this.checkHash(this.frame);
    }
  }
  checkHash(f) {
    if (!this.mine.has(f) || !this.theirs.has(f)) return;
    if (this.mine.get(f) !== this.theirs.get(f) && this.desync < 0) this.desync = f;
    this.mine.delete(f);
    this.theirs.delete(f);
  }
  /* 시합 상태를 줄인 값 — 두 기기가 같은 칸에서 같은 값이어야 함 */
  hash() {
    const m = this.m, parts = [this.frame, m.phase, m.clock, m.gtime, m.hitstop, m.rng.n];
    for (const f of m.fighters) {
      const a = f.attack, g = f.guard;   // 치는 중·막는 중인 정도도 넣음 — 다음 판정을 가르는 값
      parts.push(f.x, f.z, f.vx, f.vz, f.state, f.points.join('/'), f.gauge, f.facing, f.attackId,
        a ? `${a.type}:${a.t}` : '-', g ? `${g.type}:${g.t}:${g.dur}` : '-');
    }
    const s = parts.join('|');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
}

/* 두 기기가 같은 순서로 뽑는 판정 난수 — 몇 번 뽑았는지(n)도 해시에 넣음 */
function netRng(seed) {
  const base = seeded(seed);
  const rng = () => { rng.n++; return base(); };
  rng.n = 0;
  return rng;
}

// ── 연결 — 중계 서버(server/)를 거쳐 두 기기를 이음 ──
//  두 사람이 서버의 같은 방에 붙고, 서버가 메시지를 서로에게 건넴. 휴대폰이 잠깐 다른 앱에 다녀오거나
//  와이파이↔데이터가 바뀌어 끊겨도 다시 붙어 이어 감: 보낸 메시지에 번호를 붙여 서버가 받았다고 할 때까지 보관하고,
//  다시 붙으면 서버가 받은 번호 다음부터 다시 보냄 (서버도 상대가 못 받은 것을 보관했다가 다시 보냄)
const RELAY_PROTO = 1;
const RELAY_PROD = 'wss://kendo-relay.kendo-relay.workers.dev';   // 올린 중계 서버(Cloudflare) 주소 — 바꾸려면 README '중계 서버 올리기'
const RELAY_GIVEUP = 190000;    // 이만큼 다시 붙지 못하면 끝 (서버는 이어진 뒤 3분까지 자리를 남겨 둠)
const RELAY_ERR = { taken: 'unavailable-id', none: 'peer-unavailable', full: 'full', bad: 'version', server: 'server', gone: 'gone', lost: 'lost' };

/* 중계 서버 주소 — 내 컴퓨터(localhost)에서는 tools/serve.js가 같이 맡고, ?relay=주소로 바꿔 시험할 수 있음 */
function relayUrl() {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname || '');
  const q = local && new URLSearchParams(location.search).get('relay');
  if (q) return q.replace(/\/+$/, '');
  if (local) return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  return RELAY_PROD;
}
/* 다시 붙을 때 같은 사람인지 알아보는 표 — 방마다 새로 만듦 */
function netToken() {
  const A = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', a = new Uint8Array(20);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => A[x % A.length]).join('');
}
const pageHidden = () => typeof document !== 'undefined' && !!document.hidden;
const relaySeq = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);

/* 이어진 연결 하나 — send(obj) · close() · onMessage(obj) · onClose() · onPeer(자리 비움 여부) · onStatus('ok'|'reconnecting') */
class RelayLink {
  constructor(code, role, o = {}) {
    this.early = [];         // 받는 곳(onMessage)을 붙이기 전에 온 메시지
    Object.assign(this, {
      code, role, o, token: netToken(),
      open: true,            // 이 방이 아직 살아 있음
      opened: false,         // 상대와 이어졌음
      openFired: false,      // 이어졌다는 알림(o.onOpen)을 냈음 — 'open'으로 알든 다시 붙은 'hi'로 알든 한 번만
      everHi: false,         // 서버에 한 번이라도 붙었음
      connected: false, ws: null,
      seq: 0, outbox: [],    // 내가 보낸 메시지 — 서버가 받았다고 할 때까지 보관 (다시 붙으면 다시 보냄)
      recv: 0,               // 상대 메시지를 받은 마지막 번호
      retry: 0, lostAt: 0, reT: 0, hiT: 0,
      firstTries: 0,         // 서버 인사(hi)를 한 번도 못 받고 끊긴 횟수 — 같은 표로 다시 시도 (서버가 이미 자리를 만들었을 수 있음)
      peerAway: false,       // 상대가 자리를 비웠는지 (서버가 알려 줌)
      hbAt: 0, askAt: 0, rxAt: 0,   // 살아 있음(hb)을 마지막으로 보낸 때 · 답을 기다리기 시작한 때 · 서버에서 무엇이든 받은 때
      hbN: 0, askN: 0, ackN: 0,     // 보낸 hb 번호 · 답을 기다리는 hb 번호 · 서버가 답한 hb 번호 (상대 메시지가 와도 서버가 내 hb에 답해야 살아 있음)
      onMessage: null, onClose: null, onPeer: null, onStatus: o.onStatus || null,
    });
    this.hbT = setInterval(() => this.beat(), 1000);
    this.onVis = () => {
      this.hb();
      if (!pageHidden() && this.open && this.everHi && !this.ws) { clearTimeout(this.reT); this.connect(true); }   // 돌아오면 바로 다시 붙음
    };
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', this.onVis);
  }
  url(resume) {
    return `${relayUrl()}/room/${this.code}?role=${this.role}&token=${this.token}&v=${RELAY_PROTO}&resume=${resume ? 1 : 0}&r=${this.recv}&h=${pageHidden() ? 1 : 0}`;
  }
  connect(resume) {
    let ws;
    try { ws = new WebSocket(this.url(resume)); } catch (e) { this.dropped(); return; }
    this.ws = ws;
    // 다시 붙는 중에 서버 인사(hi)도 끊김 알림도 오지 않으면(연결 시도가 멈춤) 10초 뒤 그 시도를 버리고 다시 함
    clearTimeout(this.hiT);
    if (this.everHi) this.hiT = setTimeout(() => { if (this.ws === ws && !this.connected) { this.ws = null; try { ws.close(); } catch (e) { /* */ } this.dropped(); } }, 10000);
    ws.onmessage = (e) => { if (this.ws === ws && typeof e.data === 'string') { this.rxAt = Date.now(); this.frame(e.data); } };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.dropped(); } };
  }
  frame(text) {
    let x;
    try { x = JSON.parse(text); } catch (e) { return; }
    if (!x || typeof x !== 'object') return;
    if (x.$ !== undefined) { this.control(x); return; }
    if (x.s !== this.recv + 1) return;          // 이미 받은 것은 버림
    this.recv = x.s;
    if (this.recv % 30 === 0) this.raw({ $: 'a', r: this.recv });   // 받았다고 알려 서버 보관함을 비움
    if (!this.open) return;
    if (this.onMessage) this.onMessage(x.m); else this.early.push(x.m);
  }
  get onMessage() { return this._onMessage; }
  set onMessage(f) {
    this._onMessage = f;
    while (f && this.early.length && this.open && this._onMessage === f) f(this.early.shift());
  }
  control(x) {
    switch (x.$) {
      case 'hi': {
        const got = relaySeq(x.got);
        while (this.outbox.length && this.outbox[0].s <= got) this.outbox.shift();
        if (this.outbox.length && this.outbox[0].s !== got + 1) { this.end('lost'); return; }   // 서버가 못 받은 것을 여기서도 이미 버림
        clearTimeout(this.hiT);
        Object.assign(this, { connected: true, everHi: true, retry: 0, lostAt: 0, askN: this.hbN, ackN: this.hbN });   // 지난 연결의 hb 답은 오지 않음
        for (const e of this.outbox) this.raw(e);
        this.hb();
        this.status('ok');
        if (this.o.onHi) this.o.onHi(this);
        if (x.opened) {
          this.markOpen();                 // 'open'을 받기 전에 끊겼다가 다시 붙음 — 이미 이어진 방
          this.setPeer(!!x.away);          // 끊긴 사이 놓친 away·back 대신 지금 상태
        }
        break;
      }
      case 'open': this.markOpen(); break;
      case 'wait': if (this.o.onWait) this.o.onWait(x.away !== false); break;   // 아직 못 이어짐 — away: 방장이 자리를 비움 (false면 내가 화면을 내린 채 붙어서, 돌아오면 이어짐)
      case 'away': case 'back': this.setPeer(x.$ === 'away'); break;
      case 'hb': { const n = relaySeq(x.n); if (n > this.ackN) this.ackN = n; break; }   // 서버가 내 hb를 받았다는 답
      case 'a': { const r = relaySeq(x.r); while (this.outbox.length && this.outbox[0].s <= r) this.outbox.shift(); break; }
      default: if (RELAY_ERR[x.$]) this.end(x.$);    // gone · none · full · taken · bad
    }
  }
  setPeer(away) {
    this.peerAway = away;
    if (this.onPeer) this.onPeer(away);
  }
  markOpen() {
    this.opened = true;
    if (this.openFired || !this.open) return;
    this.openFired = true;
    if (this.o.onOpen) this.o.onOpen(this);
  }
  send(m) {
    if (!this.open) return;
    const e = { s: ++this.seq, m };
    this.outbox.push(e);
    if (this.outbox.length > 8000) { this.end('lost'); return; }   // 너무 오래 보내지 못함
    if (this.connected) this.raw(e);
  }
  raw(x) {
    const ws = this.ws;
    if (ws && ws.readyState === 1) try { ws.send(JSON.stringify(x)); } catch (e) { /* 끊어지는 중 — 다시 붙으면 다시 보냄 */ }
  }
  hb() {
    if (!this.connected) return;
    const now = Date.now();
    this.hbN++;
    if (this.ackN >= this.askN) { this.askAt = now; this.askN = this.hbN; }   // 이미 답을 기다리는 중이면 그 시작 때를 그대로 둠
    this.hbAt = now;
    this.raw({ $: 'hb', v: pageHidden() ? 0 : 1, n: this.hbN });
  }
  /* 1초마다 — 2초마다 살아 있음(hb)을 보내고, 보낸 뒤 4.5초가 지나도록 서버가 그 hb에 답하지 않으면 연결이 죽은 것으로 보고 다시 붙음
   *  (와이파이↔데이터가 바뀌면 끊김 알림 없이 몇 분씩 그대로 있는 일이 있음. 한쪽만 끊겨 상대 메시지는 계속 오는 일도 있어 서버 답으로만 봄) */
  beat() {
    if (!this.connected) return;
    const now = Date.now();
    if (this.askN > this.ackN && now - this.askAt > 4500) {
      const ws = this.ws;
      this.ws = null;
      if (ws) try { ws.close(); } catch (e) { /* 이미 닫힘 */ }
      this.dropped();
      return;
    }
    if (now - this.hbAt >= 2000) this.hb();
  }
  status(s) { if (this.onStatus) this.onStatus(s); }
  /* 끊김 — 서버에 붙은 적이 있으면 조금씩 간격을 늘리며 다시 붙음 */
  dropped() {
    this.connected = false;
    if (!this.open) return;
    if (!this.everHi) {
      // 서버 인사를 받기 전에 끊김 — 같은 표로 몇 번 더 (서버가 자리를 이미 만들었으면 그 자리로 이어짐), 그래도 안 되면 서버에 닿지 못함
      if (++this.firstTries > 3) { this.end('server'); return; }
      clearTimeout(this.reT);
      this.reT = setTimeout(() => { if (this.open && !this.ws) this.connect(false); }, 400 * this.firstTries);
      return;
    }
    this.status('reconnecting');
    const now = Date.now();
    if (!this.lostAt) this.lostAt = now;
    if (now - this.lostAt > RELAY_GIVEUP) { this.end('lost'); return; }
    clearTimeout(this.reT);
    this.reT = setTimeout(() => { if (this.open && !this.ws) this.connect(true); }, Math.min(5000, 400 * 2 ** this.retry++));
  }
  /* 방이 끝남(서버가 닫음·다시 붙지 못함) — 이어지기 전이면 실패로, 이어진 뒤면 onClose */
  end(why) {
    if (!this.open) return;
    this.open = false;
    this.cleanup();
    if (!this.opened) { if (this.o.onFail) this.o.onFail({ type: why === 'lost' ? 'server' : RELAY_ERR[why] || 'server' }); }
    else if (this.onClose) this.onClose();
  }
  /* 내가 나감 — 서버에 알리고 닫음 */
  close() {
    if (!this.open) return;
    this.open = false;
    const ws = this.ws, unsent = this.connected ? [] : this.outbox.slice();
    this.ws = null;                          // 정리(cleanup)에서 닫지 않고 아래에서 나감 답을 기다림
    this.cleanup();
    if (!ws || ws.readyState !== 1) {        // 연결이 없음(다시 잇는 중) — 잠깐 다시 붙어 알림
      if (ws) try { ws.close(); } catch (e) { /* */ }
      this.farewell();
      return;
    }
    // 서버 인사(hi)를 받기 전이라도 열려 있으면 이 연결로 알림 — 서버는 연결을 받는 순간 자리를 만듦.
    //  인사를 기다리던 중이면 못 보낸 메시지(나감 인사 bye 포함)부터 (서버는 이미 받은 번호는 버림).
    //  서버가 나감을 받았다는 답(left)이 1.5초 안에 없으면(소식이 끊긴 소켓 — 와이파이↔데이터가 바뀐 직후 등) 다시 붙어 한 번 더 알림
    let settled = false, t = 0;
    const settle = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      try { ws.close(1000); } catch (e) { /* */ }
      if (!ok) this.farewell();
    };
    t = setTimeout(() => settle(false), 1500);
    ws.onmessage = (e) => {                  // 서버의 답만 봄 — 상대 메시지({s, m})는 맨 위에 $가 없음 (m 안에 무엇이 있든)
      let x = null;
      try { x = JSON.parse(e.data); } catch (er) { return; }
      if (x && (x.$ === 'left' || x.$ === 'gone')) settle(true);
    };
    ws.onclose = () => settle(false);
    try { for (const e of unsent) ws.send(JSON.stringify(e)); ws.send(JSON.stringify({ $: 'leave' })); } catch (e) { settle(false); }
  }
  /* 나감을 서버에 못 알렸음 — 화면은 이미 닫혔고, 연결만 15초 안에 몇 번 '나가려고 붙음(bye=1)'으로 다시 붙어
   *  서버가 못 받은 메시지(나감 인사 포함)를 보내고 나감을 알림. 서버는 이 연결을 돌아온 것으로 치지 않음(이어지지 않은 방을 열지 않음).
   *  서버가 나감을 받았다(left)거나 방이 이미 없다고 하면 끝, 끝내 못 붙으면 그만 (상대 쪽은 서버가 자리 비움을 알리고 3분 뒤 방을 닫음) */
  farewell() {
    const out = this.outbox.slice(), url = this.url(true) + '&bye=1', until = Date.now() + 15000;
    const go = (n) => {
      let ws, sent = false, done = false;
      try { ws = new WebSocket(url); } catch (e) { return; }
      const t = setTimeout(() => { try { ws.close(); } catch (e) { /* */ } }, Math.max(1, until - Date.now()));
      ws.onmessage = (e) => {
        let x = null;
        try { x = JSON.parse(e.data); } catch (er) { return; }
        if (!x || done) return;
        try {
          if (x.$ === 'hi' && !sent) {          // 자리가 아직 있음 — 서버가 받은 다음 것부터 보내고 나감
            sent = true;
            const got = relaySeq(x.got);
            for (const m of out) if (m.s > got) ws.send(JSON.stringify(m));
            ws.send(JSON.stringify({ $: 'leave' }));
          } else if (x.$ === 'left' || RELAY_ERR[x.$]) {   // 나감을 받음 · 방이나 자리가 이미 없음
            done = true;
            clearTimeout(t);
            ws.close(1000);
          }
        } catch (er) { /* 끊어지는 중 */ }
      };
      ws.onclose = () => {
        clearTimeout(t);
        if (!done && n < 3 && Date.now() + 1000 * n < until) setTimeout(() => go(n + 1), 1000 * n);
      };
    };
    go(1);
  }
  destroy() { this.close(); }
  cleanup() {
    clearInterval(this.hbT);
    clearTimeout(this.reT);
    clearTimeout(this.hiT);
    if (typeof document !== 'undefined' && document.removeEventListener) document.removeEventListener('visibilitychange', this.onVis);
    const ws = this.ws;
    this.ws = null;
    this.connected = false;
    if (ws) try { ws.close(1000); } catch (e) { /* 이미 닫힘 */ }
  }

  /* 방 열기 — 서버에 방이 생기면 연결을 돌려주고(Net은 peer로 들고 있음), 상대가 들어오면 o.onJoin(link)
   *  host·join이 돌려주는 약속의 .link는 만든 연결 — 끝나기 전에 취소하면 그것을 닫음 */
  static host(code, o = {}) {
    let link = null;
    const p = new Promise((res, rej) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; link.close(); rej({ type: 'server' }); } }, o.timeout || 20000);
      link = new RelayLink(code, 'host', {
        onStatus: o.onStatus,
        onHi: () => { if (!done) { done = true; clearTimeout(timer); res(link); } },
        onOpen: () => { if (o.onJoin) o.onJoin(link); },
        onFail: (e) => { if (!done) { done = true; clearTimeout(timer); rej(e); } else if (o.onError) o.onError(e); },
      });
      link.connect(false);
    });
    p.link = link;
    return p;
  }
  /* 방 코드로 들어가기 — 상대와 이어지면 연결을 돌려줌. 바로 못 이어지면 o.onWait(방장이 자리를 비웠는지) 뒤 이어질 때까지 기다림 */
  static join(code, o = {}) {
    let link = null;
    const p = new Promise((res, rej) => {
      let done = false;
      // 서버에 닿아 자리를 받기(hi)까지만 20초 — 그 뒤로는 wait·open을 놓쳤더라도 다시 잇기 한도(약 3분)나 서버의 방 닫힘 알림을 따름
      const timer = setTimeout(() => { if (!done) { done = true; link.close(); rej({ type: 'timeout' }); } }, o.timeout || 20000);
      link = new RelayLink(code, 'guest', {
        onStatus: o.onStatus,
        onHi: () => clearTimeout(timer),
        onWait: (away) => { if (o.onWait) o.onWait(away); },
        onOpen: () => { if (!done) { done = true; clearTimeout(timer); res(link); } },
        onFail: (e) => { if (!done) { done = true; clearTimeout(timer); rej(e); } },
      });
      link.connect(false);
    });
    p.link = link;
    return p;
  }
}

// ── 온라인 진행 — 방 열기·들어가기, 인사(이름·자세·버전), 준비, 시작 신호, 왕복 시간 ──
const NET_PROTO = 1;
const ROOM_CHARS = 'ACDEFHJKLMNPQRTUVWXY34679';   // 헷갈리는 글자(0·O·1·I·B·8·S·5·G·2·Z)는 뺌
/* 상대가 보낸 자세 — STANCES에 직접 있는 이름만 받고 그 밖은 중단 */
function netStance(s) { return typeof s === 'string' && Object.prototype.hasOwnProperty.call(STANCES, s) ? s : 'chudan'; }

function netErrorText(e) {
  switch (e && e.type) {
    case 'peer-unavailable': return '그 코드의 방이 없습니다 — 코드를 다시 확인해 주세요';
    case 'full': return '이미 두 사람이 겨루고 있는 방입니다';
    case 'version': return '두 사람의 게임 버전이 다릅니다 — 둘 다 새로고침한 뒤 다시 해 주세요';
    case 'gone': return '방이 닫혔습니다 — 너무 오래 기다렸거나 방장이 방을 닫았습니다';
    case 'timeout': case 'closed': return '연결하지 못했습니다 — 인터넷 연결을 확인하고 다시 해 주세요';
    case 'bye': return '상대가 나갔습니다';
    case 'lost': return '상대와 연결이 끊어졌습니다';
    default: return '중계 서버에 닿지 못했습니다 — 인터넷 연결을 확인하고 잠시 뒤 다시 해 주세요';
  }
}

const Net = {
  state: 'idle',        // idle | opening(방 여는 중) | waiting(상대 기다림) | joining | hello(인사 주고받는 중) | ready(이어짐) | error
  role: '',             // 'host' 방 만든 쪽(백·왼쪽) | 'guest' 들어온 쪽(청·오른쪽)
  side: 'L',
  code: '',
  link: null,
  peer: null,           // 방장: 방을 연 연결 (상대가 들어오면 link와 같은 것)
  pending: null,        // 참가자: 아직 이어지지 않은 연결 (방장이 자리를 비워 기다리는 중 등)
  opp: null,            // 상대 { name, dojo, stance }
  meReady: false,
  oppReady: false,
  oppAway: false,
  error: '',
  rtt: 0,               // 왕복 시간(ms)
  rtts: [],
  g: 0,                 // 지금(또는 다음) 시합 번호
  game: null,           // 진행 중인 Lockstep
  queue: [],            // 시합 화면이 뜨기 전에 온 키
  start: null,          // 받은 시작 신호 — 화면이 다음 칸에 보고 시합으로 넘어감
  serial: 0,
  pingT: null,

  me() { return { name: Game.name || '나', dojo: Game.dojo || '', stance: Game.stance }; },
  get connected() { return this.state === 'hello' || this.state === 'ready'; },
  makeCode() {
    let s = '';
    for (let i = 0; i < 4; i++) s += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    return s;
  },
  cleanCode(s) { return String(s || '').toUpperCase().split('').filter((c) => ROOM_CHARS.includes(c)).join('').slice(0, 4); },

  host(tries = 0) {
    this.reset();
    const my = this.serial;
    Object.assign(this, { role: 'host', side: 'L', code: this.makeCode(), state: 'opening' });
    const p = RelayLink.host(this.code, {
      onJoin: (link) => { if (my === this.serial) this.attach(link); else link.close(); },
      onError: (e) => { if (my === this.serial) this.fail(e); },
      onStatus: (s) => { if (my === this.serial) this.reconnecting = s === 'reconnecting'; },
    });
    this.peer = p.link;   // 방이 열리기 전에 취소해도 바로 닫히게
    p
      .then((peer) => {
        if (my !== this.serial) { peer.destroy(); return; }
        this.peer = peer;
        if (this.state === 'opening') this.state = 'waiting';
      })
      .catch((e) => {
        if (my !== this.serial) return;
        if (e && e.type === 'unavailable-id' && tries < 4) this.host(tries + 1);   // 같은 코드가 이미 쓰이는 중 — 새 코드로
        else this.fail(e);
      });
  },
  join(code) {
    this.reset();
    const my = this.serial;
    Object.assign(this, { role: 'guest', side: 'R', code, state: 'joining' });
    const p = RelayLink.join(code, {
      onWait: (away) => { if (my === this.serial) this.hostAway = away; },     // 방장이 잠깐 다른 화면에 있음(away) — 돌아오면 이어짐
      onStatus: (s) => { if (my === this.serial) this.reconnecting = s === 'reconnecting'; },
    });
    this.pending = p.link;   // 기다리다 취소하면 바로 닫아 자리를 비움
    p
      .then((link) => { if (my === this.serial) { this.pending = null; this.hostAway = false; this.attach(link); } else link.close(); })
      .catch((e) => { if (my === this.serial) this.fail(e); });
  },
  attach(link) {
    this.link = link;
    this.state = 'hello';
    link.onMessage = (m) => this.onMessage(m);
    link.onClose = () => this.lose({ type: 'lost' });
    this.oppAway = !!link.peerAway;
    link.onPeer = (away) => { this.oppAway = away; };   // 중계 서버가 알려 주는 상대 자리 비움
    this.send(Object.assign({ t: 'hello', proto: NET_PROTO, build: BUILD }, this.me()));
    this.ping();
    this.pingT = setInterval(() => this.ping(), 1000);
    // 이어졌는데 상대 인사(이름·자세·버전)가 15초 안에 오지 않으면 그만둠 — 어느 쪽이든 다시 잇는 중이면 기다렸다가 이어진 뒤 5초 더
    //  (15초: 상대 연결이 조용히 죽었을 때 서버가 자리 비움(away)을 알리는 데 10초쯤 걸림. 오래 끊긴 것은 연결 쪽 한도가 따로 끝냄)
    let netWait = false;
    const arm = (ms) => {
      clearTimeout(this.helloT);
      this.helloT = setTimeout(() => {
        if (this.link !== link || this.state !== 'hello') return;
        if (this.reconnecting || this.oppAway) { netWait = true; arm(1000); }
        else if (netWait) { netWait = false; arm(5000); }
        else this.fail({ type: 'timeout' });
      }, ms);
    };
    arm(15000);
  },
  send(m) { if (this.link) this.link.send(m); },
  ping() { if (!this.reconnecting) this.send({ t: 'ping', at: performance.now() }); },   // 끊긴 동안 쌓아 두면 다시 이을 때 엉뚱한 값이 됨
  profile(m) {
    return {
      name: [...String(m.name || '상대')].slice(0, 8).join(''),
      dojo: [...String(m.dojo || '')].slice(0, 10).join(''),
      stance: netStance(m.stance),
    };
  },
  onMessage(m) {
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'hello':
        if (m.proto !== NET_PROTO || m.build !== BUILD) { this.send({ t: 'bye' }); this.fail({ type: 'version' }); return; }
        this.opp = this.profile(m);
        clearTimeout(this.helloT);
        if (this.state === 'hello') this.state = 'ready';
        break;
      case 'prof': this.opp = this.profile(m); break;
      case 'ready': this.oppReady = !!m.on; this.tryStart(); break;
      case 'start': if (this.role === 'guest' && this.state === 'ready') this.begin(m); break;
      case 'ping': this.send({ t: 'pong', at: m.at }); break;
      case 'pong': {
        const d = performance.now() - m.at;
        if (!(d >= 0 && d < 5000)) break;      // 끊겼다 이어지며 늦게 온 답은 왕복 시간이 아님
        this.rtts.push(d);
        if (this.rtts.length > 7) this.rtts.shift();
        const sorted = this.rtts.slice().sort((a, b) => a - b);
        this.rtt = sorted[Math.floor(sorted.length / 2)];
        if (this.game) this.game.lag = Math.round(this.rtt / 2 / (1000 / 60));
        break;
      }
      case 'bye': this.lose({ type: 'bye' }); break;
      case 'in': case 'h':
        if (this.game && m.g === this.game.g) this.game.receive(m);
        else if (m.g === this.g) this.queue.push(m);
        break;
    }
  },
  setReady(on) {
    this.meReady = on;
    this.send({ t: 'ready', on });
    this.tryStart();
  },
  sendProfile() { this.send(Object.assign({ t: 'prof' }, this.me())); },
  /* 방 만든 쪽이 둘 다 준비된 것을 보면 씨앗·기다림 칸 수를 정해 시작 신호를 보냄 */
  tryStart() {
    if (this.role !== 'host' || this.state !== 'ready' || !this.meReady || !this.oppReady) return;
    const D = clamp(Math.ceil(this.rtt / 2 / (1000 / 60)) + 2, 3, 12);
    // st: [백(방장), 청] 자세 — 준비 취소·자세 바꾸기와 엇갈려도 두 기기가 이 값으로 같은 선수를 만듦
    const m = { t: 'start', g: this.g + 1, seed: 1 + Math.floor(Math.random() * 2147483646), D, st: [Game.stance, this.opp ? this.opp.stance : 'chudan'] };
    this.send(m);
    this.begin(m);
  },
  begin(m) {
    this.g = m.g;
    this.queue = this.queue.filter((q) => q.g === m.g);
    this.meReady = this.oppReady = false;
    this.start = { g: m.g | 0, seed: m.seed >>> 0, D: clamp(m.D | 0, 1, 20), st: Array.isArray(m.st) ? [netStance(m.st[0]), netStance(m.st[1])] : null };
  },
  attachGame(ls) {
    this.game = ls;
    this.start = null;
    ls.lag = Math.round(this.rtt / 2 / (1000 / 60));
    for (const m of this.queue) ls.receive(m);
    this.queue = [];
  },
  detachGame() { this.game = null; },
  /* 이어져 있던 연결이 끊김 — 화면마다 Net.state === 'error'를 보고 알림 */
  lose(e) {
    if (this.state === 'error') return;
    this.fail(e);
  },
  fail(e) {
    this.close();
    this.state = 'error';
    this.error = netErrorText(e);
  },
  close() {
    if (this.pingT) { clearInterval(this.pingT); this.pingT = null; }
    clearTimeout(this.helloT);
    if (this.link) { const l = this.link; this.link = null; l.onClose = null; l.close(); }
    if (this.peer) { try { this.peer.destroy(); } catch (e) { /* */ } this.peer = null; }
    if (this.pending) { this.pending.close(); this.pending = null; }
  },
  /* 나가기 — 상대에게 알리고 닫음 */
  leave() {
    if (this.link) {
      this.send({ t: 'bye' });   // 중계 서버는 보낸 차례대로 건네므로 바로 닫아도 인사가 먼저 감
      const l = this.link, p = this.peer;
      this.link = null;
      this.peer = null;
      l.onClose = null;
      l.onMessage = null;
      l.close();
      if (p) p.close();
    }
    this.reset();
  },
  reset() {
    this.serial++;
    this.close();
    Object.assign(this, {
      state: 'idle', role: '', code: '', opp: null, meReady: false, oppReady: false, oppAway: false,
      error: '', rtt: 0, rtts: [], game: null, queue: [], start: null, reconnecting: false, hostAway: false,
    });
  },
};
// 페이지를 정말 떠날 때만 나감을 알림 — 뒤로 가기 저장(bfcache)이면 돌아올 수 있으니 그대로 (서버가 잠시 기다려 줌)
addEventListener('pagehide', (e) => {
  if (e && e.persisted) return;
  if (Net.link) Net.send({ t: 'bye' });
  for (const l of [Net.link, Net.peer, Net.pending]) if (l) l.close();
});

/* 온라인 전적 — 이 기기에서 친구와 겨룬 승·패 */
const NetRecord = {
  rec: (() => { const r = store.get('online', null); return r && typeof r === 'object' ? { w: r.w | 0, l: r.l | 0 } : { w: 0, l: 0 }; })(),
  add(r) {
    if (r.draw) return;
    if (r.playerWon) this.rec.w++; else this.rec.l++;
    store.set('online', this.rec);
  },
  text() { return this.rec.w + this.rec.l ? `${this.rec.w}승 ${this.rec.l}패` : '아직 없음'; },
};

const CodeBox = new TextBox('code-input');
CodeBox.onEnter = () => { if (Game.scene === OnlineScene) OnlineScene.join(); };
TEXT_BOXES.push(CodeBox);

function shareRoom(code) {
  const url = `${location.origin}${location.pathname}?room=${code}`;
  if (Touch.on && navigator.share) {
    return navigator.share({ title: '검도 온라인 대전', text: `방 코드 ${code} — 같이 겨뤄요!`, url }).then(() => '', () => '');
  }
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(url).then(() => '링크를 복사했습니다', () => '복사하지 못했습니다');
  return Promise.resolve('복사하지 못했습니다');
}

function netDots(t) { return '.'.repeat(1 + (Math.floor(t * 2) % 3)); }

function netPanel(ctx, x, y, w, h) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 14);
  ctx.clip();
  paperFill(ctx, x, y, w, h);
  ctx.restore();
}

// ── 온라인 대전 — 이름·자세, 방 만들기 / 코드로 들어가기, 상대를 기다림, 서로 준비 ──
const OnlineScene = {
  enter(arg) {
    Sound.play('title');
    this.view = 'menu';
    this.toast = '';
    this.toastT = 0;
    if (arg && arg.join) { Net.reset(); this.view = 'join'; CodeBox.value = Net.cleanCode(arg.join); } else if (arg !== 'again') Net.reset();
    this.cam = fixedCamera(0, 118, 690);
    this.vsCam = fixedCamera(0, 138, 560);
    this.shown = '';
    this.makeFighters();
    this.layout();
  },
  /* 왼쪽(백·방 만든 쪽)과 오른쪽(청) 선수의 자세 — 아직 모르는 상대는 중단 */
  stances() {
    const L = Net.side === 'L' ? Net.me() : Net.opp, R = Net.side === 'L' ? Net.opp : Net.me();
    return [(L && L.stance) || Game.stance, (R && R.stance) || 'chudan'];
  },
  exit() { for (const b of TEXT_BOXES) b.hide(); },
  makeFighters() {
    const [sl, sr] = this.stances();
    this.fL = displayFighter('white', 1, undefined, sl);
    this.fR = displayFighter('blue', -1, LOOKS.options[1], sr);
    this.stanceKey = sl + '/' + sr;
  },
  /* 지금 보일 화면 — 이어지기 전에는 고르기(menu·join), 그 뒤로는 Net.state */
  get mode() { return Net.state === 'idle' ? this.view : Net.state; },
  layout() {
    const mode = this.mode;
    if (mode === this.shown) return;
    if (this.shown === 'menu' || this.shown === 'join') this.saveProfile();
    this.shown = mode;
    for (const b of TEXT_BOXES) b.hide();
    const B = [{ id: 'sound', x: 14, y: 12, w: 150, h: 40, label: '' }];
    if (mode === 'menu' || mode === 'join') {
      NameBox.value = Game.name;
      DojoBox.value = Game.dojo;
      NameBox.show({ x: 380, y: 276, w: 250, h: 42 });
      DojoBox.show({ x: 650, y: 276, w: 250, h: 42 });
      Object.keys(STANCES).forEach((s, i) => B.push({ id: 'stance', stance: s, x: 433 + i * 142, y: 334, w: 130, h: 40, label: STANCES[s].name }));
      B.push({ id: 'back', x: 14, y: Touch.on ? 62 : 52, w: 150, h: 38, label: '← 종목' });
      if (mode === 'menu') {
        B.push({ id: 'host', x: 355, y: 430, w: 270, h: 62, label: '방 만들기', primary: true, size: 30 });
        B.push({ id: 'toJoin', x: 655, y: 430, w: 270, h: 62, label: '코드로 들어가기', size: 26 });
        B.push({ id: 'manual', x: 530, y: 646, w: 220, h: 42, label: '조작키 보기' });
      } else {
        CodeBox.show({ x: 400, y: 430, w: 210, h: 62 });
        B.push({ id: 'join', x: 630, y: 430, w: 210, h: 62, label: '들어가기', primary: true, size: 30 });
        B.push({ id: 'toMenu', x: 860, y: 438, w: 110, h: 46, label: '취소', size: 20 });
      }
      if (mode === 'join' && !Touch.on && !Game.auto) setTimeout(() => { if (Game.scene === OnlineScene && CodeBox.el) CodeBox.el.focus(); }, 60);
    } else if (mode === 'waiting') {
      B.push({ id: 'copyCode', x: 395, y: 486, w: 230, h: 50, label: '코드 복사', size: 22 });
      B.push({ id: 'share', x: 655, y: 486, w: 230, h: 50, label: Touch.on && navigator.share ? '링크 보내기' : '링크 복사', size: 22 });
      B.push({ id: 'cancel', x: 540, y: 600, w: 200, h: 46, label: '취소', size: 22 });
    } else if (mode === 'ready') {
      Object.keys(STANCES).forEach((s, i) => B.push({ id: 'stance', stance: s, x: 433 + i * 142, y: 580, w: 130, h: 40, label: STANCES[s].name }));
      B.push({ id: 'ready', x: 515, y: 634, w: 250, h: 58, label: '', primary: true, size: 28 });
      B.push({ id: 'leave', x: 14, y: Touch.on ? 62 : 52, w: 150, h: 38, label: '← 나가기' });
    } else if (mode === 'error') {
      B.push({ id: 'retry', x: 515, y: 470, w: 250, h: 58, label: '다시 하기', primary: true, size: 28 });
      B.push({ id: 'toMode', x: 540, y: 552, w: 200, h: 46, label: '처음으로', size: 22 });
    } else {
      B.push({ id: 'cancel', x: 540, y: 520, w: 200, h: 46, label: '취소', size: 22 });
    }
    this.buttons = B;
  },
  /* 이름·도장 칸을 저장 — 방을 열거나 들어갈 때(final)는 이름이 비어 있으면 '나' */
  saveProfile(final) {
    const name = NameBox.value || Game.name || (final ? '나' : '');
    Game.name = [...name].slice(0, 8).join('');
    Game.dojo = [...(DojoBox.value || '')].slice(0, 10).join('');
    store.set('name', Game.name);
    store.set('dojo', Game.dojo);
  },
  setStance(s) {
    Game.stance = s;
    store.set('stance', s);
    if (Net.connected) Net.sendProfile();
  },
  cycleStance(d) {
    const list = Object.keys(STANCES);
    this.setStance(list[(list.indexOf(Game.stance) + d + list.length) % list.length]);
  },
  host() {
    this.saveProfile(true);
    Sound.unlock();
    Net.host();
  },
  join() {
    this.saveProfile(true);
    const code = Net.cleanCode(CodeBox.value);
    if (code.length !== 4) { this.say('방 코드 4자리를 넣어 주세요'); return; }
    Sound.unlock();
    URL_PARAMS.delete('room');
    try { const u = new URL(location.href); u.searchParams.delete('room'); history.replaceState(null, '', u.toString()); } catch (e) { /* */ }
    Net.join(code);
  },
  say(text) { this.toast = text; this.toastT = 2.4; },
  toMode() { Net.leave(); Game.go(ModeScene); },
  update(dt) {
    this.t += dt;
    if (this.toastT > 0) this.toastT -= dt;
    if (Net.start) { Game.go(OnlineMatchScene, Net.start); return; }
    this.layout();
    if (this.stances().join('/') !== this.stanceKey) this.makeFighters();
    this.fL.update(dt, this.fR, null);
    this.fR.update(dt, this.fL, null);
    const mode = this.mode;
    if (Input.wasPressed('Escape')) {
      if (mode === 'menu') { Game.go(ModeScene); return; }
      if (mode === 'join') this.view = 'menu';
      else if (mode === 'error') Net.reset();
      else { Net.leave(); this.view = 'menu'; }
      return;
    }
    if (mode === 'menu' || mode === 'ready') {
      if (!(mode === 'ready' && Net.meReady)) {
        if (Input.wasPressed('ArrowUp') || Input.wasPressed('KeyW')) this.cycleStance(-1);
        if (Input.wasPressed('ArrowDown') || Input.wasPressed('KeyS')) this.cycleStance(1);
      }
    }
    if (mode === 'menu' && Input.wasPressed('KeyH')) { Manual.open(); return; }
    if (confirmPressed() && this.t > 0.2) {
      if (mode === 'menu') this.host();
      else if (mode === 'join') this.join();
      else if (mode === 'ready') Net.setReady(!Net.meReady);
      else if (mode === 'error') Net.reset();
    }
    if (Game.auto && mode === 'ready' && !Net.meReady && this.t > 1) Net.setReady(true);
  },
  click(x, y) {
    for (const b of this.buttons) {
      if (!hitBtn(b, x, y)) continue;
      switch (b.id) {
        case 'sound': Sound.toggleMute(); break;
        case 'back': this.saveProfile(); Game.go(ModeScene); break;
        case 'manual': Manual.open(); break;
        case 'stance': if (!Net.meReady) this.setStance(b.stance); break;
        case 'host': this.host(); break;
        case 'toJoin': this.view = 'join'; break;
        case 'toMenu': this.view = 'menu'; break;
        case 'join': this.join(); break;
        case 'cancel': Net.reset(); break;
        case 'copyCode':
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(Net.code).then(() => this.say('코드를 복사했습니다'), () => this.say('복사하지 못했습니다'));
          break;
        case 'share': shareRoom(Net.code).then((t) => { if (t) this.say(t); }); break;
        case 'ready': Net.setReady(!Net.meReady); break;
        case 'leave': Net.leave(); this.view = 'menu'; break;
        case 'retry': Net.reset(); break;
        case 'toMode': this.toMode(); break;
      }
      return;
    }
  },
  draw(ctx) {
    const mode = this.mode, vs = mode === 'ready';
    this.fL.x = vs ? -2.3 : -4.75;
    this.fR.x = vs ? 2.3 : 4.75;
    drawPaperBG(ctx);
    if (vs) this.drawVersus(ctx);
    else {
      drawLogo(ctx, 640, 118, 0.6);
      brushText(ctx, '온라인 대전 — 방 코드로 친구와 1대1', 640, 222, 22, { weight: 'normal', color: '#4a3826', stroke: 'rgba(239,230,210,0.9)', strokeWidth: 6 });
      inkSwipe(ctx, 640, 700, 1320, 20, '#2a1d14', 9, 0.3);
      drawFighter(ctx, this.cam, this.fL);
      drawFighter(ctx, this.cam, this.fR);
      if (mode === 'menu' || mode === 'join') this.drawMenu(ctx, mode);
      else this.drawStatus(ctx, mode);
    }
    const touch = Touch.on;
    for (const b of this.buttons) {
      if (b.id === 'sound') continue;
      let label = b.label, active = false;
      if (b.id === 'stance') active = b.stance === Game.stance;
      if (b.id === 'ready') label = Net.meReady ? '준비 취소' : '준비 완료';
      if (!touch && b.id === 'back') label = '← 종목 (Esc)';
      if (!touch && b.id === 'manual') label = '조작키 보기 (H)';
      const dim = b.id === 'stance' && mode === 'ready' && Net.meReady;
      if (dim) { ctx.save(); ctx.globalAlpha = 0.45; }
      drawButton(ctx, Object.assign({ active, size: b.id === 'back' || b.id === 'leave' ? 17 : 21 }, b, { label }), hitBtn(b, Game.mouse.x, Game.mouse.y));
      if (dim) ctx.restore();
    }
    if (this.toastT > 0) brushText(ctx, this.toast, 640, mode === 'waiting' ? 568 : 404, 19, { color: COLORS.red, alpha: clamp(this.toastT / 0.4, 0, 1) });
    drawCornerInfo(ctx, this.buttons.find((b) => b.id === 'sound'), mode === 'menu' || mode === 'join' ? `온라인 전적 — ${NetRecord.text()}` : '');
  },
  drawMenu(ctx, mode) {
    const touch = Touch.on;
    brushText(ctx, '선수 이름', 505, 262, 16, { weight: 'normal', color: '#5a4630' });
    brushText(ctx, '도장 이름', 775, 262, 16, { weight: 'normal', color: '#5a4630' });
    brushText(ctx, STANCES[Game.stance].desc, 640, 396, touch ? 18 : 15, { weight: 'normal', color: '#4a3826' });
    const lines = mode === 'menu'
      ? ['방을 만들면 4자리 코드가 나옵니다 — 친구에게 알려 주면 바로 겨룰 수 있어요', '방을 만든 사람은 백 도복(왼쪽), 들어온 사람은 청 도복(오른쪽)입니다']
      : ['친구가 방 만들기를 누르면 나오는 4자리 코드를 넣으세요', '같은 와이파이가 아니어도, 휴대폰과 컴퓨터끼리도 겨룰 수 있습니다'];
    lines.forEach((l, i) => brushText(ctx, l, 640, 532 + i * 30, touch ? 18 : 16, { weight: 'normal', color: '#4a3826' }));
  },
  drawStatus(ctx, mode) {
    const cx = 640;
    if (mode === 'waiting') {
      brushText(ctx, '방 코드', cx, 268, 22, { weight: 'normal', color: '#5a4630' });
      ctx.save();
      ctx.fillStyle = 'rgba(255,250,238,0.66)';
      roundRect(ctx, cx - 210, 292, 420, 112, 12);
      ctx.fill();
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
      [...Net.code].forEach((c, i) => brushText(ctx, c, cx + (i - 1.5) * 92, 350, 86, { color: COLORS.ink }));
      brushText(ctx, '친구에게 이 코드를 알려 주세요 — 들어오면 바로 준비 화면이 됩니다', cx, 434, 19, { weight: 'normal', color: '#4a3826' });
      brushText(ctx, (Net.reconnecting ? '중계 서버에 다시 붙는 중' : '상대를 기다리는 중') + netDots(this.t), cx, 466, 19, { weight: 'normal', color: '#7a5a3a' });
    } else if (mode === 'error') {
      enso(ctx, cx, 330, 70, 0.22);
      textLines(ctx, Net.error, 760, 24).forEach((l, i, a) => brushText(ctx, l, cx, 330 - (a.length - 1) * 17 + i * 34, 24, { weight: 'normal' }));
    } else {
      const away = mode === 'joining' && Net.hostAway;
      const text = mode === 'opening' ? '방을 여는 중' : mode === 'joining' && Net.reconnecting ? '중계 서버에 다시 붙는 중'
        : away ? '방장이 잠깐 다른 화면에 있습니다' : mode === 'joining' ? `방 ${Net.code}에 들어가는 중` : '이어졌습니다 — 상대 정보를 받는 중';
      brushText(ctx, text + netDots(this.t), cx, 360, 28, { weight: 'normal' });
      if (away) brushText(ctx, '방장이 게임 화면으로 돌아오면 바로 이어집니다 — 이 화면을 켜 두세요', cx, 410, 18, { weight: 'normal', color: '#7a5a3a' });
    }
  },
  drawVersus(ctx) {
    const me = Net.me(), op = Net.opp || { name: '상대', dojo: '', stance: 'chudan' };
    const L = Net.side === 'L' ? me : op, R = Net.side === 'L' ? op : me;
    const readyL = Net.side === 'L' ? Net.meReady : Net.oppReady, readyR = Net.side === 'L' ? Net.oppReady : Net.meReady;
    inkSwipe(ctx, 320, 176, 520, 190, 'rgba(120,110,95,0.18)', 21, 1);
    inkSwipe(ctx, 960, 176, 520, 190, 'rgba(40,80,170,0.22)', 22, 1);
    brushText(ctx, '온라인 대전', 640, 54, 46);
    [[L, 320, 'white', readyL, Net.side === 'L'], [R, 960, 'blue', readyR, Net.side === 'R']].forEach(([p, x, c, ready, mine]) => {
      brushText(ctx, mine ? '나' : '상대', x, 100, 18, { weight: 'normal', color: mine ? COLORS.red : '#5a4630' });
      brushText(ctx, p.name, x, 150, 48);
      brushText(ctx, `${COLORS[c].name} 도복${p.dojo ? ' · ' + p.dojo : ''}`, x, 200, 20, { weight: 'normal', color: '#4a3826' });
      brushText(ctx, `${STANCES[p.stance].name} 자세`, x, 230, 20, { weight: 'normal', color: '#4a3826' });
      // 준비 표시는 가운데 쪽에 — 상단·이도류가 머리 위로 든 칼과 겹치지 않게
      const rx = x < 640 ? 492 : 788;
      if (ready) sealStamp(ctx, rx, 268, 46, '準', { rot: mine ? -0.06 : 0.06 });
      brushText(ctx, ready ? '준비 완료' : '준비 중' + netDots(this.t), rx, ready ? 310 : 272, 18, { weight: ready ? 'bold' : 'normal', color: ready ? COLORS.red : '#7a6448' });
    });
    sealStamp(ctx, 640, 300, 96, '對', { rot: 0.04 });
    inkSwipe(ctx, 640, 562, 1100, 16, '#2a1d14', 9, 0.3);
    drawFighter(ctx, this.vsCam, this.fL);
    drawFighter(ctx, this.vsCam, this.fR);
    const hint = Net.meReady ? (Net.oppReady ? '곧 시작합니다' : '상대가 준비하기를 기다리는 중' + netDots(this.t)) : Net.oppReady ? '상대는 준비됐습니다 — 준비 완료를 누르면 시작' : '자세를 고르고 준비 완료를 누르세요';
    brushText(ctx, hint, 640, 526, 19, { weight: 'normal', color: '#4a3826', stroke: 'rgba(239,230,210,0.9)', strokeWidth: 5 });
    if (Net.reconnecting || Net.oppAway) brushText(ctx, Net.reconnecting ? '중계 서버에 다시 붙는 중' + netDots(this.t) : '상대가 잠깐 다른 화면에 있습니다', CONFIG.W - 24, 700, 15, { align: 'right', weight: 'normal', color: COLORS.red });
    else if (Net.rtt) brushText(ctx, `연결 ${Math.round(Net.rtt)}ms`, CONFIG.W - 24, 700, 15, { align: 'right', weight: 'normal', color: '#7a6448' });
  },
};

// ── 온라인 시합 ──
const OnlineMatchScene = {
  enter(st) {
    const side = Net.side, me = Net.me(), op = Net.opp || { name: '상대', dojo: '', stance: 'chudan' };
    const L = side === 'L' ? me : op, R = side === 'L' ? op : me;
    const sl = st.st ? st.st[0] : L.stance, sr = st.st ? st.st[1] : R.stance;   // 방장이 시작 신호에 정해 보낸 자세
    this.result = null;
    this.menu = false;
    this.armed = false;
    this.quit = false;
    this.quitSent = false;
    this.tapped = false;
    this.match = new Match({
      net: true,
      rng: netRng(st.seed),
      label: '온라인 대전',
      left: { name: L.name, color: 'white', isPlayer: side === 'L', look: LOOKS.player, aff: L.dojo, stance: sl },
      right: { name: R.name, color: 'blue', isPlayer: side === 'R', look: LOOKS.options[1], aff: R.dojo, stance: sr },
      onEnd: (r) => { this.result = r; },
    });
    this.ls = new Lockstep({ match: this.match, side, delay: st.D, g: st.g, send: (m) => Net.send(m) });
    Net.attachGame(this.ls);
    Touch.releaseAll();
  },
  exit() { Net.detachGame(); },
  /* 상대가 오래 응답이 없으면 기권(두 기기가 같은 칸에서 처리해야 함)도 할 수 없으니 그냥 나감 */
  get stuck() { return this.ls.waitT > 4; },
  menuButtons() {
    const cx = CONFIG.W / 2, cy = CONFIG.H / 2, k = (key) => (Touch.on ? '' : ` (${key})`);
    return [
      { id: 'resume', x: cx - 160, y: cy - 70, w: 320, h: 58, label: '돌아가기' + k('Esc'), primary: true, size: 28 },
      this.stuck ? { id: 'leave', x: cx - 160, y: cy + 4, w: 320, h: 50, label: '나가기 — 상대 응답 없음' + k('Q'), size: 21, active: true }
        : { id: 'forfeit', x: cx - 160, y: cy + 4, w: 320, h: 50, label: (this.armed ? '한 번 더 누르면 기권' : '기권하기') + k('Q'), size: 21, active: true },
      { id: 'sound', x: cx - 160, y: cy + 66, w: 320, h: 44, label: (Sound.muted ? '소리 켜기' : '소리 끄기') + k('M'), size: 20 },
    ];
  },
  endButtons() {
    const cx = CONFIG.W / 2;
    return [{ id: 'out', x: cx - 125, y: 420, w: 250, h: 56, label: '처음으로', primary: true, size: 26 }];
  },
  get broken() { return Net.state === 'error' || this.ls.desync >= 0; },
  waitButton: { id: 'leave', x: 832, y: 155, w: 122, h: 40, label: '나가기', primary: true, size: 20 },
  update(dt) {
    this.t += dt;
    if (this.result) {
      NetRecord.add(this.result);
      Game.go(OnlineResultScene, this.result);
      return;
    }
    if (this.broken) {
      if (confirmPressed() || Input.wasPressed('Escape')) this.out();
      return;
    }
    if (Input.wasPressed('Escape')) { this.menu = !this.menu; this.armed = false; }
    if (this.menu && Input.wasPressed('KeyQ')) { if (this.stuck) { this.out(); return; } this.quit = true; }
    let bits = 0;
    if (!this.menu) {
      bits = packInput(Input.player());
      if (Input.any('Enter', 'Space', 'KeyJ', 'KeyK', 'KeyL') || this.tapped) bits |= NET_SKIP;
    }
    this.tapped = false;
    if (this.quit && !this.quitSent) { bits |= NET_QUIT; this.quitSent = true; this.menu = false; }
    this.ls.sample(bits);
    this.ls.tick();
  },
  out() { Net.leave(); Game.go(ModeScene); },
  pause() {},   // 온라인은 멈추지 않음 — 다른 화면으로 가면 중계 서버가 상대에게 알림 (상대 자리 비움은 서버 알림만 따름)
  click(x, y) {
    if (this.broken) { if (this.endButtons().some((b) => hitBtn(b, x, y))) this.out(); return; }
    if (this.menu) {
      const b = this.menuButtons().find((b) => hitBtn(b, x, y));
      if (!b) return;
      if (b.id === 'resume') this.menu = false;
      else if (b.id === 'leave') this.out();
      else if (b.id === 'forfeit' && !this.armed) this.armed = true;
      else if (b.id === 'forfeit') this.quit = true;
      else Sound.toggleMute();
      return;
    }
    if (this.stuck && hitBtn(this.waitButton, x, y)) { this.out(); return; }
    if (Touch.hitPause(x, y)) { this.menu = true; this.armed = false; return; }
    this.tapped = true;
  },
  draw(ctx) {
    this.match.draw(ctx);
    const cx = CONFIG.W / 2, ls = this.ls;
    if (Net.rtt) brushText(ctx, `${Math.round(Net.rtt)}ms`, CONFIG.W - 14, CONFIG.H - 14, 13, { align: 'right', weight: 'normal', color: 'rgba(255,248,232,0.7)' });
    if (this.broken) {
      ctx.save();
      ctx.fillStyle = 'rgba(14,9,5,0.62)';
      ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
      ctx.restore();
      netPanel(ctx, cx - 300, 200, 600, 310);
      const msg = ls.desync >= 0 ? '두 화면의 시합이 서로 어긋났습니다 — 이번 시합은 여기서 멈춥니다' : Net.error;
      brushText(ctx, '시합 중단', cx, 260, 44);
      textLines(ctx, msg, 520, 21).forEach((l, i) => brushText(ctx, l, cx, 330 + i * 30, 21, { weight: 'normal' }));
      for (const b of this.endButtons()) drawButton(ctx, b, hitBtn(b, Game.mouse.x, Game.mouse.y));
      return;
    }
    if (ls.waitT > 0.3) {
      // 상대 키가 오지 않음 — 오래 걸리면 오른쪽에 나가기 버튼
      const text = Net.reconnecting ? '인터넷이 끊겨 다시 잇는 중' : Net.oppAway ? '상대가 다른 화면으로 갔습니다 — 기다리는 중' : '상대를 기다리는 중';
      const stuck = this.stuck && !this.menu, w = stuck ? 660 : 500;
      ctx.save();
      ctx.fillStyle = 'rgba(14,9,5,0.62)';
      roundRect(ctx, cx - w / 2, 150, w, 50, 10);
      ctx.fill();
      ctx.restore();
      brushText(ctx, text + netDots(this.t), stuck ? cx - 70 : cx, 176, 20, { color: '#fff6e0', weight: 'normal' });
      if (stuck) drawButton(ctx, this.waitButton, hitBtn(this.waitButton, Game.mouse.x, Game.mouse.y));
    }
    if (this.menu) {
      ctx.save();
      ctx.fillStyle = 'rgba(14,9,5,0.5)';
      ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
      ctx.restore();
      netPanel(ctx, cx - 260, CONFIG.H / 2 - 170, 520, 310);
      brushText(ctx, '시합은 계속됩니다', cx, CONFIG.H / 2 - 118, 34);
      for (const b of this.menuButtons()) drawButton(ctx, b, hitBtn(b, Game.mouse.x, Game.mouse.y));
    }
  },
};

// ── 온라인 결과 — 한 판 더 / 나가기 ──
const OnlineResultScene = {
  enter(r) {
    this.r = r;
    Sound.play(null);
  },
  /* 상대와 이어져 있으면 한 판 더 · 나가기, 끊겼으면 나가기만 */
  get lost() { return Net.state !== 'ready'; },
  get buttons() {
    return this.lost ? [{ id: 'out', x: 515, y: 596, w: 250, h: 58, label: '나가기', primary: true, size: 28 }]
      : [{ id: 'again', x: 375, y: 596, w: 250, h: 58, label: '한 판 더', primary: true, size: 28 },
        { id: 'out', x: 655, y: 596, w: 250, h: 58, label: '나가기', size: 24 }];
  },
  update(dt) {
    this.t += dt;
    if (this.t < 0.6) return;
    if (confirmPressed()) { if (this.lost) this.out(); else this.again(); }
    else if (Input.wasPressed('Escape')) this.out();
    else if (Game.auto && this.t > 2) this.again();
  },
  again() {
    if (Net.state !== 'ready') return;
    Game.go(OnlineScene, 'again');
  },
  out() { Net.leave(); Game.go(ModeScene); },
  click(x, y) {
    if (this.t < 0.4) return;
    const b = this.buttons.find((b) => hitBtn(b, x, y));
    if (!b) return;
    if (b.id === 'again') this.again(); else this.out();
  },
  draw(ctx) {
    const r = this.r, me = Net.me(), op = Net.opp || { name: '상대' };
    drawPaperBG(ctx, r.playerWon ? null : 'rgba(40,30,20,0.12)');
    if (r.draw) {
      enso(ctx, 640, 205, 120, 0.4);
      brushText(ctx, '무승부', 640, 360, 50);
    } else if (r.playerWon) {
      sealStamp(ctx, 640, 210, 170, '勝', { rot: -0.06 });
      brushText(ctx, r.forfeited ? '상대가 기권했습니다 — 승리!' : '승리!', 640, 360, 50);
    } else {
      enso(ctx, 640, 205, 120, 0.25);
      brushText(ctx, '敗', 640, 205, 150, { color: '#2a201a' });
      brushText(ctx, r.forfeited ? '기권했습니다' : '졌습니다', 640, 360, 44);
    }
    brushText(ctx, `${me.name}  ${r.playerPoints.length} : ${r.oppPoints.length}  ${op.name}`, 640, 432, 28, { weight: 'normal' });
    ResultScene.marks(ctx, r.playerPoints, 640 - 150, 486, -1);
    ResultScene.marks(ctx, r.oppPoints, 640 + 150, 486, 1);
    if (r.encho) brushText(ctx, '연장 승부', 640, 486, 18, { weight: 'normal', color: '#5a4630' });
    const lost = this.lost;
    brushText(ctx, lost ? Net.error || '상대와 연결이 끊어졌습니다' : `온라인 전적 — ${NetRecord.text()}`, 640, 556, 19, { weight: 'normal', color: lost ? COLORS.red : '#5a4630' });
    for (const b of this.buttons) drawButton(ctx, b, hitBtn(b, Game.mouse.x, Game.mouse.y));
    if (!Touch.on) brushText(ctx, lost ? 'Enter 나가기' : 'Enter 한 판 더 · Esc 나가기', 640, 690, 15, { weight: 'normal', color: '#7a6448' });
  },
};
