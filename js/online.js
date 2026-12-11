'use strict';
/*
 * 온라인 대전 — 친구와 방 코드(4자리)로 1대1. 서버 없이 두 브라우저를 바로 이음 (WebRTC · PeerJS)
 *
 *  맞춰 가기(lockstep) — 두 기기가 같은 시합을 똑같이 계산하고, 주고받는 것은 칸(1/60초)마다 누른 키뿐.
 *    내가 누른 키는 D칸 뒤에 쓰이도록 미리 보내고, 상대 키가 아직 안 온 칸에서는 기다림.
 *    D는 시작할 때 잰 왕복 시간으로 정함 (가까우면 3칸 = 0.05초).
 *  같은 계산 — 판정 난수는 두 기기가 같은 씨앗을 씀. sin·cos·pow 같은 함수는 브라우저마다 끝자리가
 *    다를 수 있어, 시합을 한 칸 계산하는 동안만 사칙연산으로 만든 함수(DetMath)로 바꿔 씀.
 *    1초마다 시합 상태를 줄인 값(해시)을 주고받아 어긋나면 알림.
 *  연결(PeerLink) — 지금은 PeerJS 공개 중계로 서로를 찾음. 나중에 서버를 두면 같은 모양
 *    (send · onMessage · onClose · close)의 연결을 새로 만들어 바꿔 끼우면 되고, 시합·화면은 그대로 씀.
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
  }
  /* 이번 화면 칸에 누른 키 — 움직임·막기는 지금 것, 치기·건너뛰기·기권은 보낼 때까지 모아 둠 */
  sample(bits) {
    this.press |= bits & NET_PRESS;
    this.held = bits & ~NET_PRESS;
  }
  receive(msg) {
    if (msg.g !== this.g) return;
    if (msg.t === 'in') {
      this.inp[this.other].set(msg.f, msg.b | 0);
      if (msg.f > this.lastRemote) this.lastRemote = msg.f;
    } else if (msg.t === 'h') {
      this.theirs.set(msg.f, msg.h);
      this.checkHash(msg.f);
    }
  }
  /* 상대가 지금 몇 칸째쯤인지에 견줘 내가 앞선 칸 수 */
  advantage() { return this.frame - (this.lastRemote - this.D + 1 + this.lag); }
  /* 화면 한 칸마다 — 상대 키가 와 있으면 시합을 한 칸 계산. 계산했으면 true */
  tick() {
    if (this.m.done || this.desync >= 0) return false;
    // 상대보다 2칸 넘게 앞서 있으면 가끔 한 칸 쉼 — 둘이 비슷한 칸에 있어야 늦게 온 키 때문에 멈추는 일이 적음
    if (this.rest > 0) this.rest--;
    else if (this.advantage() >= 2) { this.rest = 8; this.rests++; return false; }
    if (!this.inp[this.other].has(this.frame)) { this.waitT += CONFIG.STEP; this.waits++; return false; }
    this.waitT = 0;
    if (this.nextLocal <= this.frame + this.D) this.commit();
    this.step();
    return true;
  }
  commit() {
    const b = this.held | this.press, f = this.nextLocal++;
    this.press = 0;
    this.inp[this.side].set(f, b);
    this.send({ t: 'in', g: this.g, f, b });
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
    for (const f of m.fighters) parts.push(f.x, f.z, f.vx, f.vz, f.state, f.points.join('/'), f.gauge, f.facing, f.attackId);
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

// ── 연결 — PeerJS (브라우저끼리 WebRTC, 공개 중계 서버로 서로를 찾음) ──
const PEERJS_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const PEER_PREFIX = 'kendo-kg27-';

function loadPeerJS() {
  if (window.Peer) return Promise.resolve();
  if (!loadPeerJS.p) {
    loadPeerJS.p = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = PEERJS_URL;
      s.onload = () => (window.Peer ? res() : rej({ type: 'load' }));
      s.onerror = () => { loadPeerJS.p = null; rej({ type: 'load' }); };
      document.head.appendChild(s);
    });
  }
  return loadPeerJS.p;
}

/* 이어진 연결 하나 — send(obj) · close() · onMessage(obj) · onClose() */
class PeerLink {
  constructor(peer, conn) {
    this.peer = peer;
    this.conn = conn;
    this.open = true;
    this.onMessage = null;
    this.onClose = null;
    conn.on('data', (d) => { if (this.open && this.onMessage) this.onMessage(d); });
    const closed = () => {
      if (!this.open) return;
      this.open = false;
      if (this.onClose) this.onClose();
    };
    conn.on('close', closed);
    conn.on('error', closed);
  }
  send(obj) {
    if (!this.open) return;
    try { this.conn.send(obj); } catch (e) { /* 끊어지는 중 */ }
  }
  close() {
    this.open = false;
    try { this.conn.close(); } catch (e) { /* 이미 닫힘 */ }
    try { this.peer.destroy(); } catch (e) { /* 이미 닫힘 */ }
  }
  /* 방 열기 — 열리면 peer를 돌려주고, 상대가 들어오면 onJoin(link). 두 번째 사람은 'full'을 받고 끊김 */
  static host(code, onJoin, onError) {
    return loadPeerJS().then(() => new Promise((res, rej) => {
      const peer = new window.Peer(PEER_PREFIX + code, { debug: 0 });
      let opened = false, taken = null;
      peer.on('open', () => { opened = true; res(peer); });
      peer.on('error', (e) => {
        if (!opened) { try { peer.destroy(); } catch (x) { /* */ } rej(e); } else if (!taken) onError(e);
      });
      // 중계 서버와 잠깐 끊기면 다시 붙음 (닫는 중이면 그대로) — 이미 이어진 상대와는 상관없음
      peer.on('disconnected', () => setTimeout(() => {
        if (!taken && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch (e) { /* */ }
      }, 1000));
      peer.on('connection', (conn) => {
        if (taken) {
          conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 600); });
          return;
        }
        taken = conn;
        const drop = () => { if (taken === conn) taken = null; };   // 열리기 전에 끊기면 다음 사람을 받음
        conn.on('error', drop);
        conn.on('close', drop);
        conn.on('open', () => {
          conn.off('error', drop);
          conn.off('close', drop);
          onJoin(new PeerLink(peer, conn));
        });
      });
    }));
  }
  /* 방 코드로 들어가기 */
  static join(code, timeout = 20000) {
    return loadPeerJS().then(() => new Promise((res, rej) => {
      const peer = new window.Peer({ debug: 0 });
      let done = false;
      const fail = (e) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { peer.destroy(); } catch (x) { /* */ }
        rej(e);
      };
      const timer = setTimeout(() => fail({ type: 'timeout' }), timeout);
      peer.on('error', fail);
      peer.on('open', () => {
        const conn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
        conn.on('error', fail);
        conn.on('close', () => fail({ type: 'closed' }));
        conn.on('open', () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          res(new PeerLink(peer, conn));
        });
      });
    }));
  }
}

// ── 온라인 진행 — 방 열기·들어가기, 인사(이름·자세·버전), 준비, 시작 신호, 왕복 시간 ──
const NET_PROTO = 1;
const ROOM_CHARS = 'ACDEFHJKLMNPQRTUVWXY34679';   // 헷갈리는 글자(0·O·1·I·B·8·S·5·G·2·Z)는 뺌

function netErrorText(e) {
  switch (e && e.type) {
    case 'load': return '온라인 연결 도구를 불러오지 못했습니다 — 인터넷 연결을 확인해 주세요';
    case 'peer-unavailable': return '그 코드의 방이 없습니다 — 코드를 다시 확인해 주세요';
    case 'full': return '이미 두 사람이 겨루고 있는 방입니다';
    case 'version': return '두 사람의 게임 버전이 다릅니다 — 둘 다 새로고침한 뒤 다시 해 주세요';
    case 'browser-incompatible': return '이 브라우저에서는 온라인 대전을 할 수 없습니다';
    case 'timeout': case 'webrtc': case 'closed': return '상대와 연결하지 못했습니다 — 잠시 뒤 다시 하거나 다른 인터넷(와이파이 ↔ 데이터)으로 해 보세요';
    case 'bye': return '상대가 나갔습니다';
    case 'lost': return '상대와 연결이 끊어졌습니다';
    default: return '연결 중계 서버에 닿지 못했습니다 — 잠시 뒤 다시 해 주세요';
  }
}

const Net = {
  state: 'idle',        // idle | opening(방 여는 중) | waiting(상대 기다림) | joining | hello(인사 주고받는 중) | ready(이어짐) | error
  role: '',             // 'host' 방 만든 쪽(백·왼쪽) | 'guest' 들어온 쪽(청·오른쪽)
  side: 'L',
  code: '',
  link: null,
  peer: null,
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
    PeerLink.host(this.code, (link) => { if (my === this.serial) this.attach(link); else link.close(); },
      (e) => { if (my === this.serial) this.fail(e); })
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
    PeerLink.join(code)
      .then((link) => { if (my === this.serial) this.attach(link); else link.close(); })
      .catch((e) => { if (my === this.serial) this.fail(e); });
  },
  attach(link) {
    this.link = link;
    this.state = 'hello';
    link.onMessage = (m) => this.onMessage(m);
    link.onClose = () => this.lose({ type: 'lost' });
    this.send(Object.assign({ t: 'hello', proto: NET_PROTO, build: BUILD }, this.me()));
    this.ping();
    this.pingT = setInterval(() => this.ping(), 1000);
  },
  send(m) { if (this.link) this.link.send(m); },
  ping() { this.send({ t: 'ping', at: performance.now() }); },
  profile(m) {
    return {
      name: [...String(m.name || '상대')].slice(0, 8).join(''),
      dojo: [...String(m.dojo || '')].slice(0, 10).join(''),
      stance: STANCES[m.stance] ? m.stance : 'chudan',
    };
  },
  onMessage(m) {
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'hello':
        if (m.proto !== NET_PROTO || m.build !== BUILD) { this.send({ t: 'bye' }); this.fail({ type: 'version' }); return; }
        this.opp = this.profile(m);
        if (this.state === 'hello') this.state = 'ready';
        break;
      case 'prof': this.opp = this.profile(m); break;
      case 'ready': this.oppReady = !!m.on; this.tryStart(); break;
      case 'start': if (this.role === 'guest' && this.state === 'ready') this.begin(m); break;
      case 'ping': this.send({ t: 'pong', at: m.at }); break;
      case 'pong': {
        this.rtts.push(Math.max(0, performance.now() - m.at));
        if (this.rtts.length > 7) this.rtts.shift();
        const sorted = this.rtts.slice().sort((a, b) => a - b);
        this.rtt = sorted[Math.floor(sorted.length / 2)];
        if (this.game) this.game.lag = Math.round(this.rtt / 2 / (1000 / 60));
        break;
      }
      case 'away': this.oppAway = true; break;
      case 'full': this.fail({ type: 'full' }); break;
      case 'bye': this.lose({ type: 'bye' }); break;
      case 'in': case 'h':
        if (m.t === 'in') this.oppAway = false;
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
    const m = { t: 'start', g: this.g + 1, seed: 1 + Math.floor(Math.random() * 2147483646), D };
    this.send(m);
    this.begin(m);
  },
  begin(m) {
    this.g = m.g;
    this.queue = this.queue.filter((q) => q.g === m.g);
    this.meReady = this.oppReady = false;
    this.oppAway = false;
    this.start = { g: m.g | 0, seed: m.seed >>> 0, D: clamp(m.D | 0, 1, 20) };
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
    if (this.link) { const l = this.link; this.link = null; l.onClose = null; l.close(); }
    if (this.peer) { try { this.peer.destroy(); } catch (e) { /* */ } this.peer = null; }
  },
  /* 나가기 — 상대에게 알리고 닫음 */
  leave() {
    if (this.link) {
      this.send({ t: 'bye' });
      const l = this.link, p = this.peer;   // 인사가 상대에게 닿도록 조금 뒤에 닫음
      this.link = null;
      this.peer = null;
      l.onClose = null;
      setTimeout(() => {
        l.close();
        if (p) try { p.destroy(); } catch (e) { /* 이미 닫힘 */ }
      }, 400);
    }
    this.reset();
  },
  reset() {
    this.serial++;
    this.close();
    Object.assign(this, {
      state: 'idle', role: '', code: '', opp: null, meReady: false, oppReady: false, oppAway: false,
      error: '', rtt: 0, rtts: [], game: null, queue: [], start: null,
    });
  },
};
addEventListener('pagehide', () => { if (Net.link) Net.send({ t: 'bye' }); });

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
      brushText(ctx, '상대를 기다리는 중' + netDots(this.t), cx, 466, 19, { weight: 'normal', color: '#7a5a3a' });
    } else if (mode === 'error') {
      enso(ctx, cx, 330, 70, 0.22);
      textLines(ctx, Net.error, 760, 24).forEach((l, i, a) => brushText(ctx, l, cx, 330 - (a.length - 1) * 17 + i * 34, 24, { weight: 'normal' }));
    } else {
      const text = mode === 'opening' ? '방을 여는 중' : mode === 'joining' ? `방 ${Net.code}에 들어가는 중` : '이어졌습니다 — 상대 정보를 받는 중';
      brushText(ctx, text + netDots(this.t), cx, 360, 28, { weight: 'normal' });
      if (mode === 'joining') brushText(ctx, '처음 잇는 데는 몇 초 걸릴 수 있습니다', cx, 410, 18, { weight: 'normal', color: '#7a5a3a' });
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
    if (Net.rtt) brushText(ctx, `연결 ${Math.round(Net.rtt)}ms`, CONFIG.W - 24, 700, 15, { align: 'right', weight: 'normal', color: '#7a6448' });
  },
};

// ── 온라인 시합 ──
const OnlineMatchScene = {
  enter(st) {
    const side = Net.side, me = Net.me(), op = Net.opp || { name: '상대', dojo: '', stance: 'chudan' };
    const L = side === 'L' ? me : op, R = side === 'L' ? op : me;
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
      left: { name: L.name, color: 'white', isPlayer: side === 'L', look: LOOKS.player, aff: L.dojo, stance: L.stance },
      right: { name: R.name, color: 'blue', isPlayer: side === 'R', look: LOOKS.options[1], aff: R.dojo, stance: R.stance },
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
  pause() { if (Net.link) Net.send({ t: 'away' }); },   // 온라인은 멈추지 않음 — 다른 화면으로 가면 상대에게 알림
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
      const text = Net.oppAway ? '상대가 다른 화면으로 갔습니다 — 기다리는 중' : '상대를 기다리는 중';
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
