'use strict';
/*
 * 랭킹전 — 계정(가입·로그인·비밀번호 찾기), 도장 고르기, 내 정보, 주간 랭킹, 우승 기록·승단
 *  서버 규칙은 server/league.js (Cloudflare). 내 컴퓨터(localhost)에서는 tools/serve.js가 같은 규칙으로 맡음
 *  - 계정이 없으면 처음에 로그인 화면. '손님으로 하기'를 고르면 예전처럼 이 기기에서만 (랭킹에 안 남음)
 *  - 대회를 시작하면 서버에서 대회 표를 받고, 우승하면 그 표로 기록. 서버는 표마다 한 번만 세고, 너무 빨리 끝난 대회는 받지 않음
 *  - 온라인 대전은 두 사람 모두 로그인했으면 두 기기가 결과를 알리고, 서로 맞으면 서버가 이긴 사람에게 1점 (Account.duel)
 *  - 비밀번호는 이 기기에서 PBKDF2(20만 번)로 섞어 보냄 — 서버도 원래 비밀번호를 모름
 *  - 아래 LG_ 상수는 server/league.js와 같아야 함 (node tools/sim.js league가 확인)
 */
const LEAGUE_PROD = 'https://kendo-relay.kendo-relay.workers.dev';   // 중계 서버와 같은 주소 (/api/…)
const LG_DAN_NEED = [0, 1, 4, 8, 16, 32, 64, 128];   // [n] = n단에서 다음 단까지 필요한 우승 수
const LG_POINTS = { solo: 10, team: 5, net: 1 };   // 개인전 우승 · 단체전 우승 · 온라인 대전 승리
const LG_DUEL_DAY = 10;    // 온라인 대전 점수는 하루 10점까지
const LG_DUEL_PAIR = 5;    // 같은 상대에게 이긴 것은 하루 5번까지
const LG_PW_ITER = 200000;
const LG_KST = 9 * 3600e3;
const LG_LOGIN_RE = /^[a-z0-9_]{4,16}$/;
const LG_TEXT_RE = /^[가-힣A-Za-z0-9 ]+$/;
const LG_TOKEN_RE = /^[A-Za-z0-9]{32}$/;
const LG_FILE = location.protocol === 'file:';   // 내려받은 index.html로 연 게임 — 서버가 받지 않으니 손님으로만
const danName = (d) => (d <= 1 ? '초단' : `${d}단`);
const PRIVACY = [
  '모으는 것 — 아이디, 비밀번호(서버도 알아볼 수 없게 섞어서 저장), 선수 이름, 도장, 자세, 단, 우승 기록, 온라인 대전 승패. 이메일·전화번호는 받지 않습니다.',
  '쓰는 곳 — 로그인과 랭킹. 랭킹에는 이름·도장·단·우승 수·온라인 승리 수가 누구에게나 보입니다. 기록은 Cloudflare(해외) 서버에 계정을 지울 때까지 둡니다 (온라인 대전 상대는 이틀 뒤 지움).',
  '계정을 지우면 바로 지웁니다 (지난 랭킹의 점수만 \'탈퇴한 선수\'로 남음). 접속 주소(IP)는 무리한 시도를 막는 데만 잠깐 쓰고 저장하지 않습니다.',
];

/* 랭킹전 서버 주소 — 내 컴퓨터(localhost)에서는 tools/serve.js.
 *  시험할 때 ?api=로 올린 서버나 다른 내 컴퓨터 서버만 고를 수 있음 (그 밖의 주소는 무시 — 로그인 표가 엉뚱한 곳에 가지 않게) */
function leagueUrl() {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname || '');
  if (!local) return LEAGUE_PROD;
  const q = (URL_PARAMS.get('api') || '').replace(/\/+$/, '');
  if (q === LEAGUE_PROD || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(q)) return q;
  return location.origin;
}
let lgSeq = 0;   // 화면들의 요청 번호 — 화면을 다시 열어도 이어서 셈 (늦게 온 옛 답을 버리려고)
/* 서버에 묻기 — 실패하면 { type: 'net'|'http', status, code, msg(화면에 보일 말) }를 던짐.
 *  본문을 text/plain으로 보내 다른 주소(Cloudflare)라도 미리 묻는 요청 없이 한 번에 감 */
function lgApi(action, body, ms = 15000) {
  if (LG_FILE) return Promise.reject({ type: 'file', msg: '내려받은 파일로 연 게임은 손님으로만 할 수 있습니다 — 웹 주소(alanchu-git.github.io/kendo-game)에서 열어 주세요' });
  if (Game.auto) return Promise.reject({ type: 'auto', msg: '자동 시험에서는 랭킹전을 쓰지 않습니다' });
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms);
  return fetch(`${leagueUrl()}/api/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body || {}), signal: ctrl ? ctrl.signal : undefined,
  }).then(async (res) => {
    let data = null;
    try { data = await res.json(); } catch (e) { /* 아래에서 */ }
    if (res.ok && data) return data;
    throw { type: 'http', status: res.status, code: (data && data.error) || 'http', msg: (data && data.msg) || `서버가 답하지 못했습니다 (${res.status})` };
  }, () => {
    throw { type: 'net', msg: '서버에 연결하지 못했습니다 — 인터넷 연결을 확인해 주세요' };
  }).finally(() => clearTimeout(timer));
}
/* 비밀번호를 이 기기에서 섞음 — 아이디를 소금으로 (같은 비밀번호라도 사람마다 다른 값) */
async function pwHash(login, pw) {
  const subtle = typeof crypto !== 'undefined' && crypto.subtle;
  if (!subtle) throw { type: 'crypto', msg: '이 주소에서는 로그인할 수 없습니다 — https 주소로 열어 주세요' };
  const enc = new TextEncoder();
  const key = await subtle.importKey('raw', enc.encode(String(pw).normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('kendo-league/' + login.trim().toLowerCase()), iterations: LG_PW_ITER }, key, 256);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}
/* 화면에서 먼저 보는 글자 규칙 (서버가 다시 봄) — 맞으면 '' */
function lgNameError(v) {
  const s = v.trim().replace(/\s+/g, ' ');
  if (s.length < 2 || s.length > 8 || !LG_TEXT_RE.test(s)) return '선수 이름은 한글·영어·숫자로 2~8자입니다 (ㄱ·ㅏ 같은 낱자는 안 됨)';
  return '';
}
function lgDojoError(v) {
  const s = v.trim().replace(/\s+/g, ' ');
  if (s.length < 2 || s.length > 10 || !LG_TEXT_RE.test(s)) return '도장 이름은 한글·영어·숫자로 2~10자입니다';
  return '';
}
function lgPwError(pw, pw2) {
  if (pw.length < 6) return '비밀번호는 6자 이상으로 해 주세요';
  if (pw !== pw2) return '두 비밀번호가 다릅니다';
  return '';
}
/* 한국 시간 날짜 — 12월 14일 */
function kDate(ms) {
  const d = new Date(ms + LG_KST);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

// ── 계정 ──
const LG_PENDING_LIFE = 2 * 864e5;   // 못 보낸 우승을 남겨 두는 시간 (서버는 대회 표를 하루만 받음)
const LG_WIN_REJECT = ['ticket', 'ticket-old', 'too-fast', 'banned', 'bad'];   // 서버가 우승을 분명히 거절한 것 — 못 보낸 우승을 버림
const Account = {
  token: '',
  user: null,          // 마지막으로 받은 내 정보 (서버에 못 붙어도 이것으로 보여 줌)
  guest: false,
  result: null,        // 마지막 우승 기록 결과 — RecordScene이 보여 줌 { state: 'sending'|'ok'|'later'|'fail', mode, win, promoted, user, msg }
  notice: '',          // 종목·로그인 화면에 잠깐 띄울 말
  noticeT: 0,
  stanceSaving: 0,     // 지금 로그인으로 자세를 저장하는 중인 요청 수 — 그동안 받은 옛 정보로 자세를 되돌리지 않음
  stanceLater: false,  // 바꾼 자세를 서버에 아직 못 넣음 (못 보낸 우승이 있거나 인터넷이 끊김) — 다음 대회 시작 때 같이 넣음
  /* 서버의 내 정보·대회 표를 바꾸는 요청(자세·이름·도장 저장, 대회 시작, 우승 보내기, 온라인 대전 결과 알리기)은 이 줄에 세워 하나씩 보냄.
   *  순서가 뒤집히면 새 대회 시작이 앞 대회의 표(못 보낸 우승 포함)를 버리거나, 옛 답이 새 값을 덮음
   *  — 서버는 자세가 바뀌거나 새 대회를 시작하면 열린 표를 버림 */
  q: Promise.resolve(),
  rev: 0,              // 바꾸는 요청을 보낼 때와 답이 올 때마다 +1 — 그사이에 걸친 '내 정보 묻기'(me)의 답은 옛 것일 수 있어 버림
  retryWait: 2500,     // 대회 표를 못 받았을 때 다시 해 보기까지 (ms)
  duelWaits: [1000, 2000, 3000, 5000, 8000, 12000],   // 온라인 대전에서 이긴 쪽이 상대 기기의 결과를 기다리며 다시 묻는 간격 (모두 31초)
  refreshed: false,
  retrying: false,
  init() {
    if (Game.auto) return;   // 자동 시험(?auto)은 랭킹전을 쓰지 않음 — 저장된 로그인도 건드리지 않음
    // 로그인 표는 받은 서버에서만 씀 (내 컴퓨터에서 ?api=로 서버를 바꿔 시험할 때 섞이지 않게)
    const t = store.get('session', ''), u = store.get('user', null);
    if (store.get('sessionApi', '') === leagueUrl() && typeof t === 'string' && LG_TOKEN_RE.test(t) && u && typeof u === 'object' && typeof u.name === 'string') {
      this.token = t;
      this.user = u;
      this.toGame();
    }
    this.guest = !this.token && store.get('guest', false) === true;
  },
  get on() { return !!(this.token && this.user); },
  /* 저장소(같은 브라우저의 다른 탭과 같이 씀)의 로그인이 이 탭의 것인지 — 다른 탭에서 다른 계정으로 로그인했으면
   *  이 탭의 늦은 답이 그 계정의 저장된 정보를 덮거나 지우지 않게 (이 탭은 새로 열 때까지 제 로그인을 그대로 씀) */
  owns() { return !!this.token && store.get('session', '') === this.token; },
  saveUser() { if (this.owns()) store.set('user', this.user); },
  say(text) { this.notice = text; this.noticeT = 4; },
  toGame() {
    const u = this.user;
    Game.name = u.name;
    Game.dojo = u.dojo ? u.dojo.name : '';
    if (!this.stanceSaving && !this.stanceLater && STANCES[u.stance]) { Game.stance = u.stance; store.set('stance', u.stance); }
  },
  /* 서버가 준 내 정보로 — token: 물을 때의 로그인 (그사이 로그아웃하거나 다른 계정으로 바꿨으면 버림) */
  apply(user, token = this.token) {
    if (!user || !this.token || token !== this.token) return;
    this.user = user;
    this.saveUser();
    this.toGame();
  },
  line(fn) {
    const p = this.q.then(fn).catch((e) => { console.error('랭킹전', e); });
    this.q = p;
    return p;
  },
  /* 바꾸는 요청 보내기 (줄 안에서 부름) */
  send(action, body) {
    this.rev++;
    const p = lgApi(action, body), bump = () => { this.rev++; };
    p.then(bump, bump);
    return p;
  },
  /* 내 정보 묻기 — 앱을 열 때·내 정보 화면. 묻는 사이 무엇을 바꿨으면 그 답은 버림 */
  fetchMe() {
    if (!this.on) return;
    const token = this.token, rev = this.rev;
    lgApi('me', { token }).then((r) => { if (rev === this.rev) this.apply(r.user, token); }, (e) => { if (e.status === 401 && token === this.token) this.expired(); });
  },
  login(token, user) {
    this.token = token;
    this.stanceSaving = 0;   // 앞 로그인의 자세 저장은 이제 상관없음 (그 답은 로그인 표가 달라 버림)
    this.stanceLater = false;
    this.rev++;
    store.set('session', token);
    store.set('sessionApi', leagueUrl());
    this.guest = false;
    store.set('guest', false);
    this.apply(user);
  },
  logout(remote = true) {
    if (remote && this.token) lgApi('logout', { token: this.token }).catch(() => {});
    const mine = this.owns();
    this.token = '';
    this.user = null;
    this.result = null;
    this.stanceSaving = 0;
    this.stanceLater = false;
    if (mine) for (const k of ['session', 'sessionApi', 'user']) store.del(k);   // 못 보낸 우승(pendingWins)은 남김 — 같은 아이디로 다시 로그인하면 보냄
    Game.name = store.get('name', '');    // 손님일 때 쓰던 이름·도장으로
    Game.dojo = store.get('dojo', '');
  },
  beGuest() {
    this.guest = true;
    store.set('guest', true);
    Game.name = store.get('name', '');
    Game.dojo = store.get('dojo', '');
  },
  /* 로그인이 풀림(다른 기기에서 비밀번호를 바꿈 등) */
  expired() {
    this.logout(false);
    this.say('로그인이 풀렸습니다 — 다시 로그인해 주세요');
    if (Game.scene === ModeScene || Game.scene === ProfileScene || Game.scene === TitleScene) Game.go(LoginScene);
    else if (typeof OnlineScene !== 'undefined' && Game.scene === OnlineScene) { OnlineScene.shown = ''; OnlineScene.layout(); }
  },
  /* 앱을 열고 한 번 — 서버의 최신 정보로 (서버에 못 붙으면 저장해 둔 것으로 그냥 함) */
  refreshOnce() {
    if (!this.on || this.refreshed) return;
    this.refreshed = true;
    this.fetchMe();
  },
  /* 자세 — 손님은 이 기기에만, 계정은 서버에도 (대회 중에는 바꾸는 화면이 없음. 서버는 자세가 바뀌면 열린 대회 표를 버림) */
  setStance(s) {
    if (!STANCES[s]) return;
    Game.stance = s;
    store.set('stance', s);
    if (!this.on || (this.user.stance === s && !this.stanceSaving)) return;
    this.user.stance = s;
    this.saveUser();
    this.stanceSaving++;
    const token = this.token;
    const done = () => { if (token === this.token) this.stanceSaving--; };
    this.line(async () => {
      if (token !== this.token) return;   // 그사이 로그아웃함
      // 못 보낸 우승부터 — 서버는 자세가 바뀌면 열린 대회 표(못 보낸 우승의 표도)를 버림
      if (this.pending()) await this.flushPending();
      if (token !== this.token) return;
      if (this.pending()) { this.stanceLater = true; done(); return; }   // 그래도 못 보냈으면 자세는 다음 대회 시작 때 같이 넣음
      return this.send('profile', { token, stance: s }).then((r) => { done(); this.apply(r.user, token); }, (e) => {
        if (token === this.token && e.status !== 401) this.stanceLater = true;   // 못 넣었음(끊김·서버 탈) — 옛 정보로 되돌리지 않고 다음 대회 때
        done();
        if (e.status === 401 && token === this.token) this.expired();
      });
    });
  },
  /* 대회 시작 — 서버에서 대회 표를 받아 둠 (못 받으면 이번 대회는 기록 안 됨. 인터넷이 잠깐 끊긴 것이면 두 번 더 해 봄)
   *  자동 시험(?auto)은 컴퓨터가 대신 두는 것이라 기록하지 않음 */
  startTour(T, mode) {
    if (!this.on || Game.auto) return;
    const token = this.token, stance = Game.stance;
    const L = T.league = { mode, state: 'starting', ticket: '', msg: '', token, quit: false };
    const attempt = (n) => {
      // 그만둔 대회이거나 로그인이 바뀌었으면 표를 받지 않음 (받으면 서버가 다음 대회의 표를 버림)
      if (L.quit || token !== this.token) { L.state = 'fail'; L.msg = '이번 대회는 랭킹에 기록되지 않습니다'; return null; }
      return this.send('start', { token, mode, stance }).then((r) => {
        L.ticket = r.ticket;
        L.state = 'open';
        if (token === this.token && STANCES[r.stance]) {   // 대회 시작 때 자세도 서버에 들어감
          this.stanceLater = false;
          if (this.user.stance !== r.stance) { this.user.stance = r.stance; this.saveUser(); }
        }
      }, (e) => {
        if (e.type === 'net' && n < 2) return new Promise((ok) => setTimeout(ok, this.retryWait)).then(() => attempt(n + 1));
        L.state = 'fail';
        L.msg = e.type === 'net' ? '서버에 연결하지 못해 이번 대회는 랭킹에 기록되지 않습니다' : e.msg;
        if (e.status === 401 && token === this.token) this.expired();
      });
    };
    L.p = this.line(async () => {
      // 못 보낸 우승부터 — 새 대회 표를 받으면 서버가 앞 대회의 표를 버림
      if (this.pending()) await this.flushPending();
      if (this.pending()) { L.state = 'fail'; L.msg = '앞 대회 우승을 아직 못 보내 이번 대회는 랭킹에 기록되지 않습니다 — 인터넷 연결을 확인해 주세요'; return null; }
      return attempt(0);
    });
  },
  /* 우승 — 대회 표로 기록. 인터넷이 끊겼으면 이 기기에 남겨 두고 다음에 다시 보냄 */
  winTour(T) {
    const L = T.league;
    if (!L || L.won || L.quit || !this.on || L.token !== this.token) return;
    L.won = true;
    const res = this.result = { state: 'sending', mode: L.mode };
    L.p.then(() => {
      if (L.state !== 'open') { res.state = 'fail'; res.msg = L.msg || '이번 대회는 기록되지 않습니다'; return; }
      if (L.token !== this.token) { res.state = 'fail'; res.msg = '로그인이 바뀌어 이번 우승은 기록되지 않습니다'; return; }
      L.state = 'won';
      this.setPending({ ticket: L.ticket, mode: L.mode, at: Date.now() });
      return this.line(() => this.sendWin(L.ticket, res));
    });
  },
  /* 우승 보내기 — 서버가 분명히 거절한 것(표가 틀림·막힌 계정·잘못된 요청)만 버리고,
   *  인터넷이 끊김·서버 탈(5xx)·답을 다 못 받음·로그인 풀림은 이 기기에 남겨 두었다가 다시 보냄 (같은 표는 서버가 한 번만 셈) */
  sendWin(ticket, res) {
    if (!this.on) { res.state = 'later'; res.msg = '로그인하면 우승 기록을 보냅니다'; return Promise.resolve(); }
    const token = this.token, login = this.user.login;
    const drop = () => this.dropPending(login, ticket);
    return this.send('win', { token, ticket }).then((r) => {
      drop();
      Object.assign(res, { state: 'ok', win: r.win, promoted: r.promoted, user: r.user });
      this.apply(r.user, token);
    }, (e) => {
      if (e.type === 'http' && LG_WIN_REJECT.includes(e.code)) { drop(); res.state = 'fail'; res.msg = e.msg; return; }
      res.state = 'later';
      res.msg = e.status === 401 ? '로그인이 풀려 우승 기록을 아직 못 보냈습니다 — 같은 아이디로 다시 로그인하면 보냅니다'
        : e.type === 'net' ? '인터넷이 끊겨 우승 기록을 아직 못 보냈습니다 — 다음에 게임을 열면 다시 보냅니다'
          : '서버가 답하지 못해 우승 기록을 아직 못 보냈습니다 — 다음에 게임을 열면 다시 보냅니다';
      if (e.status === 401 && token === this.token) this.expired();
    });
  },
  /* 못 보낸 우승 — [{ login, ticket, mode, at }], 아이디마다 하나. 다른 아이디로 로그인해도 지우지 않고,
   *  이틀이 지난 것만 버림 (서버가 어차피 안 받음). 아이디를 객체 열쇠로 쓰지 않음 (constructor·__proto__ 같은 아이디도 됨) */
  pendingAll() {
    const all = store.get('pendingWins', null), list = Array.isArray(all) ? all : [];
    const out = list.filter((p) => p && typeof p === 'object' && typeof p.login === 'string' && typeof p.ticket === 'string' && Date.now() - (p.at || 0) < LG_PENDING_LIFE);
    if (out.length !== list.length || (all !== null && !Array.isArray(all))) store.set('pendingWins', out);
    return out;
  },
  pending() {
    if (!this.on) return null;
    const login = this.user.login;
    return this.pendingAll().find((p) => p.login === login) || null;
  },
  setPending(p) {
    const login = this.user.login;
    store.set('pendingWins', this.pendingAll().filter((x) => x.login !== login).concat([Object.assign({ login }, p)]));
  },
  dropPending(login, ticket) {
    const all = this.pendingAll(), out = all.filter((p) => !(p.login === login && p.ticket === ticket));
    if (out.length !== all.length) store.set('pendingWins', out);
  },
  async flushPending() {
    const p = this.pending();
    if (!p) return;
    const res = { state: 'sending', mode: p.mode };
    await this.sendWin(p.ticket, res);
    if (res.state === 'ok' && res.win) this.say(`지난 우승을 기록했습니다 — +${res.win.pts}점` + (res.promoted ? ` · ${danName(res.promoted.to)} 승단!` : ''));
  },
  /* 종목 화면에 올 때 — 못 보낸 우승이 있으면 다시 */
  retryPending() {
    if (!this.on || this.retrying || !this.pending()) return;
    this.retrying = true;
    this.line(() => this.flushPending()).then(() => { this.retrying = false; });
  },
  /* 탈락·기권 — 대회 표를 닫음 (못 닫아도 다음 대회를 시작하면 서버가 버림) */
  endTour(T) {
    const L = T && T.league;
    if (!L || L.won || L.quit) return;
    L.quit = true;   // 바로 표시 — 아직 표를 받는 중이면 더 해 보지 않음
    L.p.then(() => {
      if (L.state !== 'open') return;
      L.state = 'ended';
      lgApi('end', { token: L.token, ticket: L.ticket }).catch(() => {});
    });
  },
  /* 온라인 대전 결과 알리기 — 두 사람 모두 로그인했을 때 online.js(netLeague)가 부름. key는 방장이 시합마다 정해 보낸 값.
   *  서버는 두 기기가 알린 결과가 서로 맞으면 이긴 사람에게 1점 (하루 LG_DUEL_DAY점, 같은 상대에게는 하루 LG_DUEL_PAIR번까지).
   *  먼저 알린 쪽은 'wait' — 이긴 쪽만 조금씩 기다렸다 다시 물어 결과를 보여 줌 (진 쪽은 알리기만). 같은 알림은 서버가 한 번만 셈.
   *  돌려주는 상태 { state: 'sending'|'wait'|'later'|'ok'|'no'|'unknown'|'fail', won, pts, msg } — 결과 화면이 이것을 보고 그림.
   *  'unknown': 답을 못 받음 — 서버가 받았는지 모르고, 상대 기기의 알림으로 점수가 들어갔을 수도 있음 */
  duel(key, won) {
    const st = { state: 'sending', won, pts: 0, msg: '' };
    if (!this.on) { st.state = 'fail'; return st; }
    const token = this.token, waits = this.duelWaits;
    let polls = 0, netFails = 0;
    // 다시 묻기도 줄에 세움 — 그사이 자세 저장 같은 요청과 겹치면 늦게 온 옛 내 정보가 새 값을 덮을 수 있음
    const again = (ms) => setTimeout(() => this.line(ask), ms);
    const ask = () => {
      if (token !== this.token) { st.state = 'fail'; st.msg = '로그인이 바뀌어 이번 시합은 기록되지 않습니다'; return null; }
      return this.send('duel', { token, key, won }).then((r) => {
        if (r.state === 'wait') {
          st.state = 'wait';
          if (!won) return;
          if (polls < waits.length) again(waits[polls++]);
          else { st.state = 'later'; st.msg = '상대 기기의 결과가 아직 오지 않았습니다 — 오면 점수가 들어갑니다'; }
          return;
        }
        st.state = r.state === 'ok' ? 'ok' : 'no';
        st.pts = r.pts || 0;
        st.msg = r.msg || '';
        if (r.user) this.apply(r.user, token);
      }, (e) => {
        const lost = e.type === 'net' || e.status >= 500;   // 답을 못 받음 — 같은 알림은 서버가 한 번만 세니 다시 보내도 됨
        if (lost && netFails < 2) { netFails++; again(this.retryWait); return; }
        st.state = lost ? 'unknown' : 'fail';
        st.msg = lost ? '연결이 끊겨 랭킹 기록을 확인하지 못했습니다 — 내 정보에서 확인해 주세요' : e.msg;
        if (e.status === 401 && token === this.token) this.expired();
      });
    };
    this.line(ask);
    return st;
  },
};

/* 대진표 오른쪽 위 — 이번 대회가 랭킹에 기록되는지 */
function lgTourLine(ctx, T) {
  const L = T.league;
  let text = '', color = '#5a4630';
  if (L) {
    if (L.state === 'starting') text = '랭킹전 대회 표를 받는 중…';
    else if (L.state === 'open' || L.state === 'won') text = `랭킹전 — 우승하면 +${LG_POINTS[L.mode]}점`;
    else if (L.state === 'fail') { text = L.msg || '이번 대회는 랭킹에 기록되지 않습니다'; color = COLORS.red; }
  } else if (!Account.on && !Game.auto) text = '손님 — 랭킹에 기록되지 않습니다';
  if (text) brushText(ctx, text, CONFIG.W - 24, 74, 15, { align: 'right', weight: 'normal', color });
}

// ── 입력칸 ──
const LoginBox = new TextBox('login-input');
const PwBox = new TextBox('pw-input', null, { secret: true });
const Pw2Box = new TextBox('pw2-input', null, { secret: true });
const Pw3Box = new TextBox('pw3-input', null, { secret: true });
const RcBox = new TextBox('rc-input');
TEXT_BOXES.push(LoginBox, PwBox, Pw2Box, Pw3Box, RcBox);

// ── 화면 공통 ──
const lgBack = (label) => ({ id: 'back', x: 14, y: Touch.on ? 62 : 52, w: 150, h: 38, label, size: 17 });
const lgSound = () => ({ id: 'sound', x: 14, y: 12, w: 150, h: 40, label: '' });
function lgFighters(s) {
  s.cam = fixedCamera(0, 118, 690);
  s.fL = displayFighter('white', 1, undefined, Game.stance);
  s.fR = displayFighter('blue', -1, LOOKS.options[1]);
  s.fL.x = -4.75;
  s.fR.x = 4.75;
}
function lgTick(s, dt) {
  s.t += dt;
  if (s.fL) { s.fL.update(dt, s.fR, null); s.fR.update(dt, s.fL, null); }
}
function lgDrawFighters(ctx, s) { drawFighter(ctx, s.cam, s.fL); drawFighter(ctx, s.cam, s.fR); }
/* 버튼들 — b.off면 흐리게, b.active면 고른 것 */
function lgButtons(ctx, list) {
  for (const b of list) {
    if (b.id === 'sound') continue;
    if (b.off) { ctx.save(); ctx.globalAlpha = 0.4; }
    drawButton(ctx, Object.assign({ size: 21 }, b), !b.off && hitBtn(b, Game.mouse.x, Game.mouse.y));
    if (b.off) ctx.restore();
  }
}
const lgHit = (list, x, y) => list.find((b) => !b.off && hitBtn(b, x, y)) || null;
/* 입력칸 왼쪽의 이름표 */
const lgLabel = (ctx, text, box) => brushText(ctx, text, box.x - 16, box.y + box.h / 2 + 1, 18, { align: 'right', weight: 'normal', color: '#4a3826' });
/* 아래쪽 알림 줄 — 잘못이면 빨강 */
function lgMsg(ctx, s, y) {
  if (!s.msg) return;
  const lines = textLines(ctx, s.msg, 900, 19);
  lines.forEach((l, i) => brushText(ctx, l, 640, y + i * 26, 19, { weight: 'normal', color: s.msgOk ? '#3a5a2a' : COLORS.red, stroke: 'rgba(239,230,210,0.9)', strokeWidth: 5 }));
}
/* 반투명 덮개 위 종이 판 */
function lgPanel(ctx, x, y, w, h) {
  ctx.save();
  ctx.fillStyle = 'rgba(20,14,10,0.45)';
  ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
  roundRect(ctx, x, y, w, h, 14);
  ctx.clip();
  paperFill(ctx, x, y, w, h);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(26,20,16,0.6)';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 14);
  ctx.stroke();
  ctx.restore();
}
function lgPrivacy(ctx, x, y, w, size) {
  let yy = y;
  for (const p of PRIVACY) {
    const lines = textLines(ctx, p, w, size);
    lines.forEach((l) => { brushText(ctx, l, x, yy, size, { align: 'left', weight: 'normal', color: '#4a3826' }); yy += size + 7; });
    yy += 4;
  }
  return yy;
}

// ── 로그인 ──
const LoginScene = {
  enter(arg) {
    Sound.play('title');
    this.from = !!(arg && arg.from);   // 종목 화면에서 왔으면 돌아갈 수 있음
    this.msg = (arg && arg.msg) || (Account.noticeT > 0 ? Account.notice : '');
    this.msgOk = !!(arg && arg.ok);
    Account.noticeT = 0;
    this.busy = false;
    this.req = ++lgSeq;
    lgFighters(this);
    this.boxId = { x: 520, y: 268, w: 280, h: 46 };
    this.boxPw = { x: 520, y: 326, w: 280, h: 46 };
    hideTextBoxes();
    LoginBox.value = (arg && arg.login) || store.get('lastLogin', '');
    LoginBox.show(this.boxId, { next: () => PwBox });
    PwBox.show(this.boxPw, { onEnter: () => this.submit(), auto: 'current-password' });
    this.buttons = [
      lgSound(),
      { id: 'login', x: 515, y: 392, w: 250, h: 56, label: '로그인', primary: true, size: 28 },
      { id: 'signup', x: 355, y: 512, w: 270, h: 50, label: '계정 만들기', size: 23 },
      { id: 'recover', x: 655, y: 512, w: 270, h: 50, label: '비밀번호를 잊었어요', size: 20 },
      { id: 'guest', x: 455, y: 582, w: 370, h: 44, label: '손님으로 하기 — 랭킹에 안 남음', size: 18 },
    ];
    if (this.from) this.buttons.push(lgBack('← 종목'));
    if (!Touch.on && !Game.auto) setTimeout(() => { if (Game.scene === LoginScene) (LoginBox.value ? PwBox : LoginBox).focus(); }, 60);
  },
  exit() { hideTextBoxes(); },
  async submit() {
    if (this.busy) return;
    const login = LoginBox.value.toLowerCase(), pw = PwBox.value;
    if (!login || !pw) { this.msg = '아이디와 비밀번호를 넣어 주세요'; this.msgOk = false; return; }
    this.busy = true;
    this.msg = '';
    Sound.unlock();
    const req = this.req;
    try {
      const r = await lgApi('login', { login, pw: await pwHash(login, pw) });
      if (req !== this.req || Game.scene !== this) return;   // 그사이 화면을 나감 — 옛 답으로 로그인하지 않음
      store.set('lastLogin', login);
      Account.login(r.token, r.user);
      Game.go(ModeScene);
    } catch (e) {
      this.msg = e.msg || '로그인하지 못했습니다';
      this.msgOk = false;
    } finally { if (req === this.req) this.busy = false; }
  },
  update(dt) {
    lgTick(this, dt);
    if (Input.wasPressed('Escape') && this.from && !this.busy) { Game.go(ModeScene); return; }
    if (confirmPressed() && this.t > 0.2) this.submit();
  },
  click(x, y) {
    const b = lgHit(this.buttons, x, y);
    if (!b || (this.busy && b.id !== 'sound')) return;
    if (b.id === 'sound') Sound.toggleMute();
    else if (b.id === 'login') this.submit();
    else if (b.id === 'signup') Game.go(SignupScene, { from: this.from });
    else if (b.id === 'recover') Game.go(RecoverScene, { login: LoginBox.value, from: this.from });
    else if (b.id === 'guest') { Account.beGuest(); Game.go(ModeScene); }
    else if (b.id === 'back') Game.go(ModeScene);
  },
  draw(ctx) {
    drawPaperBG(ctx);
    drawLogo(ctx, 640, 118, 0.6);
    brushText(ctx, '랭킹전 — 우승하면 단이 오르고, 매주 전국 순위를 겨룹니다', 640, 222, 21, { weight: 'normal', color: '#4a3826', stroke: 'rgba(239,230,210,0.9)', strokeWidth: 6 });
    inkSwipe(ctx, 640, 700, 1320, 20, '#2a1d14', 9, 0.3);
    lgDrawFighters(ctx, this);
    lgLabel(ctx, '아이디', this.boxId);
    lgLabel(ctx, '비밀번호', this.boxPw);
    lgButtons(ctx, this.buttons.map((b) => (b.id === 'login' && this.busy ? Object.assign({}, b, { label: '확인하는 중…', off: true }) : b)));
    lgMsg(ctx, this, 476);
    brushText(ctx, '아이디·비밀번호는 이 게임에만 씁니다 — 다른 곳에 쓰는 비밀번호는 피해 주세요', 640, 650, Touch.on ? 17 : 15, { weight: 'normal', color: '#5a4630' });
    drawCornerInfo(ctx, this.buttons[0], '');
  },
};

// ── 도장 고르기 (가입·내 정보가 같이 씀) — 시·도 → 시·군·구 → 도장 (목록에 없으면 새로 넣기, 또는 무소속) ──
class DojoPicker {
  /* onPick(d) — d: { none: true } · { id, name, sido, sigungu } · { sido, sigungu, name, isNew: true } */
  constructor(onPick) { this.onPick = onPick; this.reset(); }
  reset() {
    this.step = 'sido';
    this.sido = '';
    this.sigungu = '';
    this.list = null;
    this.page = 0;
    this.err = '';
    this.req = 0;   // 지금 기다리는 목록 요청 번호 (0이면 없음 — 옛 답은 버림)
    DojoBox.hide();
  }
  /* 지금 단계의 버튼 (area: 그릴 자리) */
  buttons(a) {
    const B = [];
    const grid = (items, cols, w, h, gap, top) => {
      const x0 = a.x + (a.w - (cols * w + (cols - 1) * gap)) / 2;
      items.forEach((it, i) => B.push(Object.assign({ x: x0 + (i % cols) * (w + gap), y: top + Math.floor(i / cols) * (h + gap), w, h }, it)));
    };
    const bottom = a.y + a.h - 46;
    if (this.step === 'sido') {
      grid(REGIONS.map(([s]) => ({ id: 'sido', v: s, label: s, size: 22 })).concat([{ id: 'none', label: '무소속', size: 21 }]), 6, 150, 56, 14, a.y + 64);
    } else if (this.step === 'sigungu') {
      const list = REGIONS.find(([s]) => s === this.sido)[1];
      grid(list.map((g) => ({ id: 'sigungu', v: g, label: g, size: [...g].length > 5 ? 16 : 18 })), 6, 150, 44, 10, a.y + 56);
      B.push({ id: 'toSido', x: a.x + 20, y: bottom, w: 170, h: 40, label: '← 시·도', size: 18 });
    } else if (this.step === 'list') {
      const per = 15, list = this.list || [], pages = Math.max(1, Math.ceil(list.length / per));
      this.page = clamp(this.page, 0, pages - 1);
      grid(list.slice(this.page * per, this.page * per + per).map((d) => ({ id: 'dojo', v: d, label: d.n ? `${d.name} (${d.n}명)` : d.name, size: 19 })), 3, 310, 50, 12, a.y + 58);
      B.push({ id: 'toSigungu', x: a.x + 20, y: bottom, w: 170, h: 40, label: '← 시·군·구', size: 18 });
      if (this.list) B.push({ id: 'new', x: 640 - 120, y: bottom - 4, w: 240, h: 46, label: '+ 새 도장 넣기', size: 20 });
      if (pages > 1) {
        B.push({ id: 'prev', x: a.x + a.w - 190, y: bottom, w: 60, h: 40, label: '◀', size: 18, off: this.page === 0 });
        B.push({ id: 'next', x: a.x + a.w - 80, y: bottom, w: 60, h: 40, label: '▶', size: 18, off: this.page >= pages - 1 });
      }
      if (this.err) B.push({ id: 'reload', x: 640 - 90, y: a.y + 170, w: 180, h: 44, label: '다시 불러오기', size: 19 });
    } else if (this.step === 'new') {
      B.push({ id: 'add', x: 640 - 110, y: a.y + 196, w: 220, h: 52, label: '이 도장으로', primary: true, size: 24 });
      B.push({ id: 'toList', x: a.x + 20, y: bottom, w: 170, h: 40, label: '← 도장 목록', size: 18 });
    }
    return B;
  }
  newBox(a) { return { x: 640 - 160, y: a.y + 110, w: 320, h: 50 }; }
  load() {
    this.list = null;
    this.err = '';
    const req = this.req = ++lgSeq;
    lgApi('dojos', { sido: this.sido, sigungu: this.sigungu }).then((r) => { if (req === this.req) this.list = r.dojos; }, (e) => { if (req === this.req) this.err = e.msg; });
  }
  go(step, a) {
    this.step = step;
    DojoBox.hide();
    if (step === 'new') {
      DojoBox.value = '';
      DojoBox.show(this.newBox(a), { onEnter: () => this.addNew(), placeholder: '예: 충무검도관' });
      if (!Touch.on) setTimeout(() => DojoBox.focus(), 60);
    }
  }
  addNew() {
    const err = lgDojoError(DojoBox.value);
    if (err) { this.err = err; return; }
    const name = DojoBox.value.replace(/\s+/g, ' ');
    // 목록에 띄어쓰기만 다른 같은 이름이 있으면 그것을 고른 것으로 (서버도 같은 도장으로 침)
    const k = name.replace(/\s+/g, '').toLowerCase();
    const same = (this.list || []).find((d) => d.name.replace(/\s+/g, '').toLowerCase() === k);
    DojoBox.hide();
    this.onPick(same ? { id: same.id, name: same.name, sido: this.sido, sigungu: this.sigungu } : { sido: this.sido, sigungu: this.sigungu, name, isNew: true });
  }
  click(x, y, a) {
    const b = lgHit(this.buttons(a), x, y);
    if (!b) return false;
    this.err = '';
    switch (b.id) {
      case 'sido': this.sido = b.v; this.go('sigungu', a); break;
      case 'none': this.onPick({ none: true }); break;
      case 'sigungu': this.sigungu = b.v; this.page = 0; this.go('list', a); this.load(); break;
      case 'toSido': this.go('sido', a); break;
      case 'dojo': this.onPick({ id: b.v.id, name: b.v.name, sido: this.sido, sigungu: this.sigungu }); break;
      case 'toSigungu': this.go('sigungu', a); break;
      case 'new': this.go('new', a); break;
      case 'prev': this.page--; break;
      case 'next': this.page++; break;
      case 'reload': this.load(); break;
      case 'add': this.addNew(); break;
      case 'toList': this.go('list', a); break;
    }
    return true;
  }
  /* Esc — 한 단계 뒤로. 맨 앞이면 false */
  back(a) {
    if (this.step === 'sido') return false;
    this.err = '';
    this.go(this.step === 'new' ? 'list' : this.step === 'list' ? 'sigungu' : 'sido', a);
    return true;
  }
  draw(ctx, a) {
    const title = this.step === 'sido' ? '도장이 있는 시·도를 고르세요 — 도장이 없으면 무소속'
      : this.step === 'sigungu' ? `${this.sido} — 시·군·구를 고르세요`
        : this.step === 'list' ? `${this.sido} ${this.sigungu} — 도장을 고르세요`
          : `${this.sido} ${this.sigungu}에 새 도장 넣기`;
    brushText(ctx, title, 640, a.y + 24, 24, { color: '#2a1d14' });
    if (this.step === 'list') {
      if (!this.list && !this.err) brushText(ctx, '도장 목록을 불러오는 중' + '.'.repeat(1 + (Math.floor(Date.now() / 400) % 3)), 640, a.y + 140, 20, { weight: 'normal', color: '#5a4630' });
      else if (this.list && !this.list.length) {
        brushText(ctx, '아직 이 지역에 넣은 도장이 없습니다', 640, a.y + 130, 21, { weight: 'normal' });
        brushText(ctx, '\'새 도장 넣기\'로 처음 넣어 주세요 — 다음 사람부터 목록에서 고를 수 있습니다', 640, a.y + 166, 18, { weight: 'normal', color: '#5a4630' });
      }
    }
    if (this.step === 'new') {
      brushText(ctx, '목록에 없는 도장만 넣어 주세요 — 띄어쓰기만 다른 같은 이름은 같은 도장으로 칩니다', 640, a.y + 76, 17, { weight: 'normal', color: '#5a4630' });
      brushText(ctx, '한글·영어·숫자 2~10자 · 실제 도장 이름을 써 주세요 (장난스러운 이름은 지워질 수 있음)', 640, a.y + 270, 16, { weight: 'normal', color: '#7a5a3a' });
    }
    lgButtons(ctx, this.buttons(a));
    if (this.err) brushText(ctx, this.err, 640, this.step === 'list' ? a.y + 130 : a.y + 300, 19, { weight: 'normal', color: COLORS.red });
    if (this.step === 'list' && this.list && this.list.length > 15) {
      const pages = Math.ceil(this.list.length / 15);
      brushText(ctx, `${this.page + 1} / ${pages}`, a.x + a.w - 135, a.y + a.h - 26, 16, { align: 'center', weight: 'normal', color: '#5a4630' });
    }
  }
}
const dojoLabel = (d) => (!d || d.none ? '무소속' : `${d.name} (${d.sido} ${d.sigungu})`);
const dojoPayload = (d) => (!d || d.none ? { none: true } : d.isNew ? { sido: d.sido, sigungu: d.sigungu, name: d.name } : { id: d.id });

// ── 계정 만들기 — 1 아이디·비밀번호 · 2 선수 이름 · 3 도장 · 4 자세·안내 ──
const SIGNUP_STEPS = ['아이디', '이름', '도장', '자세'];
const SignupScene = {
  enter(arg) {
    Sound.play('title');
    this.from = !!(arg && arg.from);
    this.form = { login: '', pw: '', pw2: '', name: '', dojo: null };
    this.picker = new DojoPicker((d) => { this.form.dojo = d; this.go(4); });
    this.area = { x: 140, y: 136, w: 1000, h: 500 };
    this.busy = false;
    this.step = 0;
    this.go(1);
  },
  exit() { hideTextBoxes(); this.form.pw = ''; this.form.pw2 = ''; },   // 나가면 적어 둔 비밀번호를 지움
  /* 입력칸 값을 form에 옮겨 둠 (칸을 숨기면 비밀번호 칸은 지워짐) */
  keep() {
    if (this.step === 1) { this.form.login = LoginBox.value.toLowerCase(); this.form.pw = PwBox.value; this.form.pw2 = Pw2Box.value; }
    if (this.step === 2) this.form.name = NameBox.value.replace(/\s+/g, ' ');
  },
  go(step) {
    if (this.step) this.keep();
    this.step = step;
    this.msg = '';
    this.msgOk = false;
    this.armed = false;
    hideTextBoxes();
    const B = [lgSound(), lgBack(step === 1 ? '← 로그인' : '← 이전')];
    if (step === 1) {
      this.boxes = [{ x: 520, y: 190, w: 300, h: 46 }, { x: 520, y: 262, w: 300, h: 46 }, { x: 520, y: 334, w: 300, h: 46 }];
      LoginBox.value = this.form.login;
      LoginBox.show(this.boxes[0], { next: () => PwBox, placeholder: '영어 소문자·숫자 4~16자' });
      PwBox.value = this.form.pw;
      PwBox.show(this.boxes[1], { next: () => Pw2Box, auto: 'new-password', placeholder: '6자 이상' });
      Pw2Box.value = this.form.pw2;
      Pw2Box.show(this.boxes[2], { onEnter: () => this.next(), auto: 'new-password' });
      if (!Touch.on) setTimeout(() => { if (Game.scene === SignupScene && this.step === 1) LoginBox.focus(); }, 60);
    } else if (step === 2) {
      this.boxes = [{ x: 490, y: 230, w: 300, h: 52 }];
      NameBox.value = this.form.name;
      NameBox.show(this.boxes[0], { onEnter: () => this.next() });
      if (!Touch.on) setTimeout(() => { if (Game.scene === SignupScene && this.step === 2) NameBox.focus(); }, 60);
    } else if (step === 3) {
      this.picker.reset();
    } else if (step === 4) {
      Object.keys(STANCES).forEach((s, i) => B.push({ id: 'stance', stance: s, x: 433 + i * 142, y: 168, w: 130, h: 44, label: STANCES[s].name }));
    }
    if (step !== 3) B.push({ id: 'next', x: 515, y: step === 4 ? 586 : 540, w: 250, h: 56, label: step === 4 ? '계정 만들기' : '다음', primary: true, size: 28 });
    this.buttons = B;
  },
  next() {
    if (this.busy) return;
    this.keep();
    const f = this.form;
    if (this.step === 1) {
      if (!LG_LOGIN_RE.test(f.login)) { this.msg = '아이디는 영어 소문자·숫자·밑줄(_)로 4~16자입니다'; return; }
      const e = lgPwError(f.pw, f.pw2);
      if (e) { this.msg = e; return; }
      this.go(2);
    } else if (this.step === 2) {
      const e = lgNameError(f.name);
      if (e) { this.msg = e; return; }
      this.go(3);
    } else if (this.step === 4) this.create();
  },
  prev() {
    if (this.step === 1) { Game.go(LoginScene, { from: this.from }); return; }
    if (this.step === 3 && this.picker.back(this.area)) return;
    this.go(this.step - 1);
  },
  async create() {
    const f = this.form;
    this.busy = true;
    this.msg = '';
    Sound.unlock();
    try {
      const r = await lgApi('signup', { login: f.login, pw: await pwHash(f.login, f.pw), name: f.name, dojo: dojoPayload(f.dojo), stance: Game.stance });
      f.pw = f.pw2 = '';
      store.set('lastLogin', f.login);
      Account.login(r.token, r.user);
      Game.go(CodeScene, { code: r.recovery, title: '계정을 만들었습니다', sub: `${r.user.name} · ${r.user.dojo ? r.user.dojo.name : '무소속'} · ${danName(r.user.dan)}부터 시작합니다` });
    } catch (e) {
      this.busy = false;
      const back = /^login/.test(e.code) ? 1 : /^name/.test(e.code) ? 2 : /^(dojo|region)/.test(e.code) ? 3 : 0;
      if (back) this.go(back);
      this.msg = e.msg || '계정을 만들지 못했습니다';
    }
  },
  update(dt) {
    this.t += dt;
    if (this.busy) return;
    if (Input.wasPressed('Escape')) { this.prev(); return; }
    if (this.step === 4) {
      if (Input.wasPressed('ArrowLeft') || Input.wasPressed('ArrowUp')) this.cycle(-1);
      if (Input.wasPressed('ArrowRight') || Input.wasPressed('ArrowDown')) this.cycle(1);
    }
    if (this.step !== 3 && confirmPressed() && this.t > 0.2) this.next();
  },
  cycle(d) {
    const list = Object.keys(STANCES);
    Account.setStance(list[(list.indexOf(Game.stance) + d + list.length) % list.length]);
  },
  click(x, y) {
    if (this.busy) return;
    if (this.step === 3 && this.picker.click(x, y, this.area)) return;
    const b = lgHit(this.buttons, x, y);
    if (!b) return;
    if (b.id === 'sound') Sound.toggleMute();
    else if (b.id === 'back') this.prev();
    else if (b.id === 'next') this.next();
    else if (b.id === 'stance') Account.setStance(b.stance);
  },
  draw(ctx) {
    drawPaperBG(ctx);
    brushText(ctx, '계정 만들기', 640, 50, 40);
    // 단계 표시 — 지금 단계는 빨강
    SIGNUP_STEPS.forEach((s, i) => {
      const x = 640 + (i - 1.5) * 150, on = i + 1 === this.step, done = i + 1 < this.step;
      brushText(ctx, `${i + 1} ${s}`, x, 100, 19, { weight: on ? 'bold' : 'normal', color: on ? COLORS.red : done ? '#4a3826' : '#9a8466' });
    });
    if (this.step === 1) {
      lgLabel(ctx, '아이디', this.boxes[0]);
      lgLabel(ctx, '비밀번호', this.boxes[1]);
      lgLabel(ctx, '한 번 더', this.boxes[2]);
      brushText(ctx, '아이디는 나중에 바꿀 수 없습니다 · 이메일·전화번호는 받지 않습니다', 640, 420, 18, { weight: 'normal', color: '#4a3826' });
      brushText(ctx, '비밀번호를 잊으면 가입 끝에 받는 \'복구 코드\'로만 되찾을 수 있습니다', 640, 450, 18, { weight: 'normal', color: '#4a3826' });
    } else if (this.step === 2) {
      brushText(ctx, '선수 이름', 640, 200, 22, { color: '#2a1d14' });
      brushText(ctx, '랭킹과 시합에 이 이름이 보입니다 — 한글·영어·숫자 2~8자', 640, 320, 18, { weight: 'normal', color: '#4a3826' });
      brushText(ctx, '같은 도장 안에서는 이름이 겹칠 수 없습니다 · 나중에 \'내 정보\'에서 바꿀 수 있습니다', 640, 350, 18, { weight: 'normal', color: '#4a3826' });
    } else if (this.step === 3) {
      this.picker.draw(ctx, this.area);
    } else if (this.step === 4) {
      const f = this.form;
      brushText(ctx, STANCES[Game.stance].desc, 640, 238, Touch.on ? 18 : 16, { weight: 'normal', color: '#4a3826' });
      brushText(ctx, '자세는 \'내 정보\'에서 언제든 바꿀 수 있습니다 — 대회 중에는 못 바꿉니다', 640, 266, 16, { weight: 'normal', color: '#7a5a3a' });
      brushText(ctx, `${f.login} · ${f.name} · ${dojoLabel(f.dojo)} · 초단부터`, 640, 310, 22);
      ctx.save();
      ctx.fillStyle = 'rgba(255,250,238,0.55)';
      roundRect(ctx, 190, 340, 900, 196, 10);
      ctx.fill();
      ctx.restore();
      brushText(ctx, '개인정보 안내', 210, 362, 18, { align: 'left' });
      const end = lgPrivacy(ctx, 210, 392, 860, Touch.on ? 16 : 15);
      brushText(ctx, '계정을 만들면 위 내용에 동의한 것으로 봅니다', 640, Math.max(end + 6, 552), 16, { weight: 'normal', color: '#5a4630' });
    }
    lgButtons(ctx, this.buttons.map((b) => (b.id === 'stance' ? Object.assign({}, b, { active: b.stance === Game.stance }) : b.id === 'next' && this.busy ? Object.assign({}, b, { label: '만드는 중…', off: true }) : b)));
    lgMsg(ctx, this, this.step === 3 ? 668 : this.step === 4 ? 660 : 490);
    drawCornerInfo(ctx, this.buttons[0], '');
  },
};

// ── 복구 코드 보여 주기 — 가입·비밀번호 찾기 끝에 한 번만 ──
const CodeScene = {
  enter(arg) {
    Sound.play('title');
    this.code = arg.code;
    this.title = arg.title;
    this.sub = arg.sub || '';
    this.msg = '';
    this.msgOk = true;
    this.buttons = [
      lgSound(),
      { id: 'copy', x: 370, y: 540, w: 250, h: 54, label: '코드 복사', size: 23 },
      { id: 'done', x: 660, y: 540, w: 250, h: 56, label: '다 적었습니다', primary: true, size: 26 },
    ];
  },
  done() { if (this.t > 1.2) Game.go(ModeScene); },
  exit() { this.code = ''; },   // 한 번만 보여 줌
  update(dt) {
    this.t += dt;
    if (confirmPressed()) this.done();
  },
  click(x, y) {
    const b = lgHit(this.buttons, x, y);
    if (!b) return;
    if (b.id === 'sound') Sound.toggleMute();
    else if (b.id === 'copy') {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(this.code).then(() => { this.msg = '복사했습니다 — 메모장 등 안전한 곳에 붙여 두세요'; }, () => { this.msg = '복사하지 못했습니다 — 직접 적어 주세요'; });
      else this.msg = '복사하지 못했습니다 — 직접 적어 주세요';
    } else if (b.id === 'done') this.done();
  },
  draw(ctx) {
    drawPaperBG(ctx);
    sealStamp(ctx, 640, 92, 84, '登錄', { rot: -0.05 });
    brushText(ctx, this.title, 640, 172, 38);
    if (this.sub) brushText(ctx, this.sub, 640, 214, 20, { weight: 'normal', color: '#4a3826' });
    brushText(ctx, '복구 코드', 640, 262, 22, { weight: 'normal', color: '#5a4630' });
    ctx.save();
    ctx.fillStyle = 'rgba(255,250,238,0.75)';
    roundRect(ctx, 330, 284, 620, 100, 12);
    ctx.fill();
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = COLORS.ink;
    ctx.font = 'bold 54px Consolas, "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.code, 640, 336);
    ctx.restore();
    brushText(ctx, '비밀번호를 잊었을 때 이 코드로만 새 비밀번호를 정할 수 있습니다', 640, 420, 20, { weight: 'normal' });
    brushText(ctx, '이 화면을 넘기면 다시 볼 수 없습니다 — 꼭 적어 두거나 사진으로 찍어 두세요', 640, 452, 20, { weight: 'normal', color: COLORS.red });
    brushText(ctx, '코드를 쓰면 새 코드가 나옵니다', 640, 484, 17, { weight: 'normal', color: '#5a4630' });
    lgButtons(ctx, this.buttons.map((b) => (b.id === 'done' && this.t <= 1.2 ? Object.assign({}, b, { off: true }) : b)));
    lgMsg(ctx, this, 632);
    drawCornerInfo(ctx, this.buttons[0], '');
  },
};

// ── 비밀번호 찾기 — 아이디 + 복구 코드 → 새 비밀번호 ──
const RecoverScene = {
  enter(arg) {
    Sound.play('title');
    this.from = !!(arg && arg.from);
    this.msg = '';
    this.busy = false;
    this.req = ++lgSeq;
    lgFighters(this);
    this.boxes = [{ x: 520, y: 196, w: 300, h: 46 }, { x: 520, y: 256, w: 300, h: 46 }, { x: 520, y: 330, w: 300, h: 46 }, { x: 520, y: 390, w: 300, h: 46 }];
    hideTextBoxes();
    LoginBox.value = (arg && arg.login) || '';
    RcBox.value = '';
    LoginBox.show(this.boxes[0], { next: () => RcBox });
    RcBox.show(this.boxes[1], { next: () => PwBox, placeholder: 'XXXX-XXXX-XXXX' });
    PwBox.show(this.boxes[2], { next: () => Pw2Box, auto: 'new-password', placeholder: '새 비밀번호 (6자 이상)' });
    Pw2Box.show(this.boxes[3], { onEnter: () => this.submit(), auto: 'new-password' });
    this.buttons = [lgSound(), lgBack('← 로그인'), { id: 'go', x: 495, y: 466, w: 290, h: 56, label: '새 비밀번호 정하기', primary: true, size: 25 }];
    if (!Touch.on) setTimeout(() => { if (Game.scene === RecoverScene) (LoginBox.value ? RcBox : LoginBox).focus(); }, 60);
  },
  exit() { hideTextBoxes(); },
  async submit() {
    if (this.busy) return;
    const login = LoginBox.value.toLowerCase(), code = RcBox.value, pw = PwBox.value;
    if (!login || !code) { this.msg = '아이디와 복구 코드를 넣어 주세요'; return; }
    const e = lgPwError(pw, Pw2Box.value);
    if (e) { this.msg = e; return; }
    this.busy = true;
    this.msg = '';
    const req = this.req;
    try {
      const r = await lgApi('recover', { login, code, pw: await pwHash(login, pw) });
      if (req !== this.req) return;   // 기다리는 동안은 못 나가므로 생기지 않음 (새 복구 코드는 한 번만 보이니 꼭 이 화면에서)
      store.set('lastLogin', login);
      Account.login(r.token, r.user);
      Game.go(CodeScene, { code: r.recovery, title: '새 비밀번호를 정했습니다', sub: '다른 기기의 로그인은 모두 풀렸습니다 · 예전 복구 코드는 이제 못 씁니다' });
    } catch (err) {
      this.msg = err.msg || '바꾸지 못했습니다';
    } finally { if (req === this.req) this.busy = false; }
  },
  update(dt) {
    lgTick(this, dt);
    if (this.busy) return;   // 기다리는 동안은 못 나감 — 답에 새 복구 코드가 옴
    if (Input.wasPressed('Escape')) { Game.go(LoginScene, { from: this.from, login: LoginBox.value }); return; }
    if (confirmPressed() && this.t > 0.2) this.submit();
  },
  click(x, y) {
    const b = lgHit(this.buttons, x, y);
    if (!b || (this.busy && b.id !== 'sound')) return;
    if (b.id === 'sound') Sound.toggleMute();
    else if (b.id === 'back') Game.go(LoginScene, { from: this.from, login: LoginBox.value });
    else if (b.id === 'go') this.submit();
  },
  draw(ctx) {
    drawPaperBG(ctx);
    brushText(ctx, '비밀번호 찾기', 640, 70, 40);
    brushText(ctx, '가입할 때 받은 복구 코드로 새 비밀번호를 정합니다', 640, 122, 20, { weight: 'normal', color: '#4a3826' });
    inkSwipe(ctx, 640, 700, 1320, 20, '#2a1d14', 9, 0.3);
    lgDrawFighters(ctx, this);
    ['아이디', '복구 코드', '새 비밀번호', '한 번 더'].forEach((t, i) => lgLabel(ctx, t, this.boxes[i]));
    lgButtons(ctx, this.buttons.map((b) => (b.id === 'go' && this.busy ? Object.assign({}, b, { label: '확인하는 중…', off: true }) : b)));
    lgMsg(ctx, this, 556);
    brushText(ctx, '복구 코드도 잃어버렸다면 되찾을 수 없습니다 — 새 계정을 만들어 주세요', 640, 640, Touch.on ? 17 : 15, { weight: 'normal', color: '#5a4630' });
    drawCornerInfo(ctx, this.buttons[0], '');
  },
};

// ── 내 정보 — 이름·도장·단·우승, 이름·도장·자세·비밀번호 바꾸기, 로그아웃, 계정 지우기 ──
const ProfileScene = {
  enter() {
    Sound.play('title');
    if (!Account.on) { Game.go(LoginScene, { from: true }); return; }
    this.view = 'main';
    this.msg = '';
    this.busy = false;
    this.picked = null;
    this.picker = new DojoPicker((d) => { this.picked = d; this.show('dojoOk'); });
    this.area = { x: 140, y: 124, w: 1000, h: 520 };
    this.show('main');
    Account.fetchMe();
  },
  exit() { hideTextBoxes(); },
  show(view) {
    this.view = view;
    this.armed = false;
    hideTextBoxes();
    const u = Account.user, B = [lgSound()];
    const wait = u.dojoNext > Date.now();
    if (view === 'main') {
      B.push(lgBack('← 종목'));
      B.push({ id: 'name', x: 700, y: 120, w: 200, h: 48, label: '이름 바꾸기' });
      B.push({ id: 'dojo', x: 920, y: 120, w: 200, h: 48, label: '도장 바꾸기', off: wait });
      Object.keys(STANCES).forEach((s, i) => B.push({ id: 'stance', stance: s, x: 700 + i * 142, y: 222, w: 130, h: 44, label: STANCES[s].name }));
      B.push({ id: 'pw', x: 700, y: 330, w: 200, h: 48, label: '비밀번호 바꾸기', size: 20 });
      B.push({ id: 'logout', x: 920, y: 330, w: 200, h: 48, label: '로그아웃' });
      B.push({ id: 'del', x: 700, y: 396, w: 200, h: 44, label: '계정 지우기', size: 19 });
    } else if (view === 'name') {
      this.box = { x: 490, y: 300, w: 300, h: 52 };
      NameBox.value = u.name;
      NameBox.show(this.box, { onEnter: () => this.saveName() });
      B.push({ id: 'saveName', x: 470, y: 400, w: 160, h: 52, label: '저장', primary: true, size: 24 }, { id: 'cancel', x: 650, y: 404, w: 160, h: 46, label: '취소' });
      if (!Touch.on) setTimeout(() => NameBox.focus(), 60);
    } else if (view === 'dojo') {
      this.picker.reset();
      B.push(lgBack('← 내 정보'));
    } else if (view === 'dojoOk') {
      B.push({ id: 'saveDojo', x: 470, y: 420, w: 160, h: 52, label: '바꾸기', primary: true, size: 24 }, { id: 'cancel', x: 650, y: 424, w: 160, h: 46, label: '취소' });
    } else if (view === 'pw') {
      this.boxes = [{ x: 560, y: 236, w: 280, h: 46 }, { x: 560, y: 300, w: 280, h: 46 }, { x: 560, y: 360, w: 280, h: 46 }];
      PwBox.show(this.boxes[0], { next: () => Pw2Box, auto: 'current-password', placeholder: '지금 비밀번호' });
      Pw2Box.show(this.boxes[1], { next: () => Pw3Box, auto: 'new-password', placeholder: '6자 이상' });
      Pw3Box.show(this.boxes[2], { onEnter: () => this.savePw(), auto: 'new-password', placeholder: '새 비밀번호 한 번 더' });
      B.push({ id: 'savePw', x: 470, y: 440, w: 160, h: 52, label: '바꾸기', primary: true, size: 24 }, { id: 'cancel', x: 650, y: 444, w: 160, h: 46, label: '취소' });
      if (!Touch.on) setTimeout(() => PwBox.focus(), 60);
    } else if (view === 'del') {
      this.box = { x: 520, y: 356, w: 280, h: 46 };
      PwBox.show(this.box, { onEnter: () => this.del(), auto: 'current-password', placeholder: '비밀번호' });
      B.push({ id: 'delGo', x: 450, y: 436, w: 200, h: 52, label: '계정 지우기', primary: true, size: 22 }, { id: 'cancel', x: 670, y: 440, w: 160, h: 46, label: '취소' });
    }
    this.buttons = B;
  },
  /* 실패 — token: 보낼 때의 로그인 표. 로그인이 풀렸거나 바뀌었거나 이미 다른 화면이면 true (그러면 이 화면을 더 그리지 않음) */
  fail(e, token) {
    this.busy = false;
    if (token !== Account.token) return true;   // 그사이 로그인이 바뀜 — 옛 요청의 답은 지금 로그인을 건드리지 않음
    if (e.status === 401 && e.code === 'session' && Account.on) Account.expired();
    if (!Account.on || Game.scene !== this) return true;
    this.msg = e.msg || '바꾸지 못했습니다';
    this.msgOk = false;
    return false;
  },
  ok(text, token) {
    this.busy = false;
    if (token !== Account.token || !Account.on || Game.scene !== this) return;
    this.msg = text;
    this.msgOk = true;
    this.show('main');
  },
  saveName() {
    if (this.busy) return;
    const name = NameBox.value.replace(/\s+/g, ' ');
    const e = lgNameError(name);
    if (e) { this.msg = e; this.msgOk = false; return; }
    if (name === Account.user.name) { this.show('main'); return; }
    this.busy = true;
    this.change({ name }, '이름을 바꿨습니다');
  },
  saveDojo() {
    if (this.busy) return;
    this.busy = true;
    this.change({ dojo: dojoPayload(this.picked) }, '도장을 바꿨습니다', (err) => {
      this.show('main');
      this.msg = err.msg;
      this.msgOk = false;
    });
  },
  /* 이름·도장 바꾸기 — 자세 저장·대회 시작과 같은 줄에 세움 (옛 답이 새 값을 덮지 않게) */
  change(what, text, onFail) {
    const token = Account.token;
    Account.line(() => {
      if (token !== Account.token) { this.busy = false; return null; }
      return Account.send('profile', Object.assign({ token }, what)).then((r) => { Account.apply(r.user, token); this.ok(text, token); }, (err) => {
        if (!this.fail(err, token) && onFail) onFail(err);
      });
    });
  },
  async savePw() {
    if (this.busy) return;
    const old = PwBox.value, pw = Pw2Box.value;
    if (!old) { this.msg = '지금 비밀번호를 넣어 주세요'; this.msgOk = false; return; }
    const e = lgPwError(pw, Pw3Box.value);
    if (e) { this.msg = e; this.msgOk = false; return; }
    this.busy = true;
    const token = Account.token;
    try {
      const login = Account.user.login;
      await lgApi('password', { token, old: await pwHash(login, old), pw: await pwHash(login, pw) });
      this.ok('비밀번호를 바꿨습니다 — 다른 기기의 로그인은 풀렸습니다', token);
    } catch (err) { this.fail(err, token); }
  },
  async del() {
    if (this.busy) return;
    const pw = PwBox.value;
    if (!pw) { this.msg = '비밀번호를 넣어 주세요'; this.msgOk = false; return; }
    if (!this.armed) { this.armed = true; this.msg = '한 번 더 누르면 지웁니다 — 되돌릴 수 없습니다'; this.msgOk = false; return; }
    this.busy = true;
    const token = Account.token;
    try {
      await lgApi('delete', { token, pw: await pwHash(Account.user.login, pw) });
      if (token !== Account.token) return;
      Account.logout(false);
      Game.go(LoginScene, { msg: '계정을 지웠습니다 — 그동안 고맙습니다', ok: true });
    } catch (err) { this.armed = false; this.fail(err, token); }
  },
  update(dt) {
    this.t += dt;
    if (!Account.on) { Game.go(LoginScene, { from: true }); return; }
    if (this.busy) return;
    if (Input.wasPressed('Escape')) {
      if (this.view === 'main') Game.go(ModeScene);
      else if (this.view === 'dojo' && this.picker.back(this.area)) { /* 한 단계 뒤로 */ } else this.show('main');
    }
  },
  click(x, y) {
    if (this.busy) return;
    if (this.view === 'dojo' && this.picker.click(x, y, this.area)) return;
    const b = lgHit(this.buttons, x, y);
    if (!b) return;
    if (b.id !== 'delGo') this.msg = '';
    switch (b.id) {
      case 'sound': Sound.toggleMute(); break;
      case 'back': if (this.view === 'main') Game.go(ModeScene); else this.show('main'); break;
      case 'name': this.show('name'); break;
      case 'dojo': this.show('dojo'); break;
      case 'stance': Account.setStance(b.stance); break;
      case 'pw': this.show('pw'); break;
      case 'logout': Account.logout(); Game.go(LoginScene, { msg: '로그아웃했습니다', ok: true }); break;
      case 'del': this.show('del'); break;
      case 'saveName': this.saveName(); break;
      case 'saveDojo': this.saveDojo(); break;
      case 'savePw': this.savePw(); break;
      case 'delGo': this.del(); break;
      case 'cancel': this.show('main'); break;
    }
  },
  drawMain(ctx) {
    const u = Account.user, dn = { have: u.danHave, need: u.danNeed };
    brushText(ctx, u.name, 380, 130, 50);
    brushText(ctx, u.dojo ? `${u.dojo.name} · ${u.dojo.sido} ${u.dojo.sigungu}` : '무소속', 380, 184, 21, { weight: 'normal', color: '#4a3826' });
    sealStamp(ctx, 220, 262, 84, u.dan <= 1 ? '初段' : `${'一二三四五六七八'[u.dan - 1]}段`, { rot: -0.05 });
    brushText(ctx, danName(u.dan), 300, 246, 36, { align: 'left' });
    if (dn.need) {
      const x = 300, y = 280, w = 300;
      ctx.save();
      ctx.fillStyle = 'rgba(26,20,16,0.15)';
      roundRect(ctx, x, y, w, 12, 6);
      ctx.fill();
      ctx.fillStyle = COLORS.red;
      roundRect(ctx, x, y, Math.max(12, w * dn.have / dn.need), 12, 6);
      ctx.fill();
      ctx.restore();
      brushText(ctx, `${danName(u.dan + 1)}까지 우승 ${dn.need - dn.have}번 (${dn.have}/${dn.need})`, x, 312, 17, { align: 'left', weight: 'normal', color: '#4a3826' });
    } else brushText(ctx, '가장 높은 단입니다', 300, 290, 18, { align: 'left', weight: 'normal', color: '#4a3826' });
    brushText(ctx, `개인전 우승 ${u.solo}회 · 단체전 우승 ${u.team}회`, 380, 364, 22, { weight: 'normal' });
    const w = u.week || {};
    brushText(ctx, w.pts ? `이번 주 ${w.pts}점 · ${w.rank}위` + (w.net ? ` · 온라인 ${w.net}승` : '') : '이번 주 기록 없음 — 우승하거나 온라인에서 이기면 오릅니다', 380, 402, 20, { weight: 'normal', color: w.pts ? COLORS.red : '#5a4630' });
    brushText(ctx, `아이디 ${u.login}`, 380, 440, 16, { weight: 'normal', color: '#7a5a3a' });
    brushText(ctx, '자세', 700, 204, 18, { align: 'left', weight: 'normal', color: '#4a3826' });
    brushText(ctx, STANCES[Game.stance].desc, 910, 290, 14, { weight: 'normal', color: '#4a3826' });
    if (u.dojoNext > Date.now()) brushText(ctx, `도장은 ${kDate(u.dojoNext)}부터 바꿀 수 있습니다`, 1020, 182, 14, { weight: 'normal', color: '#7a5a3a' });
    else brushText(ctx, '도장은 30일에 한 번 바꿀 수 있습니다', 1020, 182, 14, { weight: 'normal', color: '#7a5a3a' });
    // 개인정보 안내 — 상자 높이는 글 줄 수에 맞춤 (휴대폰은 글이 커서 줄이 늘어남)
    const ps = Touch.on ? 15 : 14, pEnd = PRIVACY.reduce((y, p) => y + textLines(ctx, p, 940, ps).length * (ps + 7) + 4, 534);
    ctx.save();
    ctx.fillStyle = 'rgba(255,250,238,0.5)';
    roundRect(ctx, 150, 486, 980, Math.max(150, pEnd - 486), 10);
    ctx.fill();
    ctx.restore();
    brushText(ctx, '개인정보 안내', 170, 506, 17, { align: 'left' });
    lgPrivacy(ctx, 170, 534, 940, ps);
  },
  draw(ctx) {
    if (!Account.on) return;
    drawPaperBG(ctx);
    brushText(ctx, this.view === 'dojo' ? '도장 바꾸기' : '내 정보', 640, 56, 40);
    if (this.view === 'main' || this.view === 'name' || this.view === 'pw' || this.view === 'del' || this.view === 'dojoOk') this.drawMain(ctx);
    if (this.view === 'dojo') this.picker.draw(ctx, this.area);
    if (this.view === 'name') {
      lgPanel(ctx, 340, 210, 600, 290);
      brushText(ctx, '새 선수 이름', 640, 262, 26);
      brushText(ctx, '한글·영어·숫자 2~8자 · 같은 도장 안에서는 겹칠 수 없습니다', 640, 476, 16, { weight: 'normal', color: '#5a4630' });
    } else if (this.view === 'dojoOk') {
      lgPanel(ctx, 300, 200, 680, 310);
      brushText(ctx, '도장을 바꿀까요?', 640, 250, 28);
      const u = Account.user;
      brushText(ctx, `${u.dojo ? u.dojo.name : '무소속'}  →  ${dojoLabel(this.picked)}`, 640, 306, 22, { weight: 'normal' });
      brushText(ctx, this.picked && !this.picked.none ? '바꾸면 30일 동안 다시 바꿀 수 없습니다' : '무소속으로 바꿔도 30일 동안 다시 바꿀 수 없습니다', 640, 350, 18, { weight: 'normal', color: COLORS.red });
      brushText(ctx, '지난 랭킹에는 그때의 도장으로 남습니다', 640, 382, 17, { weight: 'normal', color: '#5a4630' });
    } else if (this.view === 'pw') {
      lgPanel(ctx, 300, 160, 680, 370);
      brushText(ctx, '비밀번호 바꾸기', 640, 204, 26);
      ['지금 비밀번호', '새 비밀번호', '한 번 더'].forEach((t, i) => lgLabel(ctx, t, this.boxes[i]));
    } else if (this.view === 'del') {
      lgPanel(ctx, 280, 160, 720, 370);
      brushText(ctx, '계정 지우기', 640, 204, 28, { color: COLORS.red });
      brushText(ctx, '아이디·이름·도장·단·우승 기록을 모두 지웁니다 — 되돌릴 수 없습니다', 640, 254, 18, { weight: 'normal' });
      brushText(ctx, '지난 랭킹의 점수만 \'탈퇴한 선수\'로 남습니다 (이름·도장 없이)', 640, 284, 17, { weight: 'normal', color: '#5a4630' });
      brushText(ctx, '확인을 위해 비밀번호를 넣어 주세요', 640, 330, 17, { weight: 'normal', color: '#5a4630' });
      lgLabel(ctx, '비밀번호', this.box);
    }
    lgButtons(ctx, this.buttons.map((b) => (b.id === 'stance' ? Object.assign({}, b, { active: b.stance === Game.stance }) : this.busy && b.primary ? Object.assign({}, b, { label: '…', off: true }) : b)));
    lgMsg(ctx, this, this.view === 'main' ? 462 : this.view === 'dojo' ? 668 : 560);
    drawCornerInfo(ctx, this.buttons[0], '');
  },
};

// ── 주간 랭킹 ──
function weekLabel(d) {
  const ago = d.current - d.week;
  const rel = ago === 0 ? '이번 주' : ago === 1 ? '지난주' : `${ago}주 전`;
  return `${rel} · ${kDate(d.start)}(월) ~ ${kDate(d.start + 6 * 864e5)}(일)`;
}
const RANK_COLS = [['순위', 140], ['이름', 280], ['단', 420], ['도장', 610], ['개인전', 800], ['단체전', 890], ['온라인', 980], ['점수', 1080]];
const RankScene = {
  enter() {
    Sound.play('title');
    this.data = null;
    this.err = '';
    this.req = 0;
    this.page = 0;
    this.buttons = [];
    this.load(undefined);
  },
  load(week) {
    this.err = '';
    this.loading = true;
    const req = this.req = ++lgSeq, token = Account.on ? Account.token : '';
    // 다시 불렀으면 옛 답은 버림. 로그인이 바뀌었으면(풀림 등) 지금 로그인으로 다시 (불러오는 중에 멈춰 있지 않게)
    const stale = () => {
      if (req !== this.req) return true;
      if (token === (Account.on ? Account.token : '')) return false;
      if (Game.scene === this) this.load(week);
      return true;
    };
    lgApi('rank', Object.assign({ week }, token ? { token } : {})).then((d) => {
      if (stale()) return;
      this.loading = false;
      this.data = d;
      // 내 줄이 있는 쪽부터 (없으면 1쪽)
      this.page = d.me && d.me.rank <= d.rows.length ? Math.floor((d.me.rank - 1) / 10) : 0;
    }, (e) => {
      if (stale()) return;
      this.loading = false;
      this.err = e.msg;
    });
  },
  get pages() { return this.data ? Math.max(1, Math.ceil(this.data.rows.length / 10)) : 1; },
  layout() {
    const d = this.data, B = [lgSound(), lgBack('← 종목')];
    if (d) {
      B.push({ id: 'prevWeek', x: 250, y: 74, w: 64, h: 42, label: '◀', size: 20, off: d.week <= d.first });
      B.push({ id: 'nextWeek', x: 966, y: 74, w: 64, h: 42, label: '▶', size: 20, off: d.week >= d.current });
      if (this.pages > 1) {
        B.push({ id: 'prevPage', x: 520, y: 612, w: 64, h: 40, label: '◀', size: 18, off: this.page === 0 });
        B.push({ id: 'nextPage', x: 696, y: 612, w: 64, h: 40, label: '▶', size: 18, off: this.page >= this.pages - 1 });
      }
    }
    if (this.err) B.push({ id: 'reload', x: 540, y: 380, w: 200, h: 48, label: '다시 불러오기' });
    this.buttons = B;
  },
  week(d) {
    if (!this.data || this.loading) return;
    const w = this.data.week + d;
    if (w < this.data.first || w > this.data.current) return;
    this.load(w);
  },
  update(dt) {
    this.t += dt;
    this.layout();
    if (Input.wasPressed('Escape')) { Game.go(ModeScene); return; }
    if (Input.wasPressed('ArrowLeft') || Input.wasPressed('KeyA')) this.week(-1);
    if (Input.wasPressed('ArrowRight') || Input.wasPressed('KeyD')) this.week(1);
    if (Input.wasPressed('ArrowUp') || Input.wasPressed('KeyW')) this.page = Math.max(0, this.page - 1);
    if (Input.wasPressed('ArrowDown') || Input.wasPressed('KeyS')) this.page = Math.min(this.pages - 1, this.page + 1);
  },
  click(x, y) {
    this.layout();
    const b = lgHit(this.buttons, x, y);
    if (!b) return;
    switch (b.id) {
      case 'sound': Sound.toggleMute(); break;
      case 'back': Game.go(ModeScene); break;
      case 'prevWeek': this.week(-1); break;
      case 'nextWeek': this.week(1); break;
      case 'prevPage': this.page--; break;
      case 'nextPage': this.page++; break;
      case 'reload': this.load(this.data ? this.data.week : undefined); break;
    }
  },
  row(ctx, r, y, mine) {
    if (mine) {
      ctx.save();
      ctx.fillStyle = 'rgba(179,38,30,0.12)';
      roundRect(ctx, 110, y - 17, 1060, 34, 6);
      ctx.fill();
      ctx.restore();
    }
    const c = mine ? COLORS.red : COLORS.ink, o = { weight: mine ? 'bold' : 'normal', color: c };
    const medal = r.rank <= 3 && !mine ? ['#b8860b', '#7d7d7d', '#8c5a2b'][r.rank - 1] : c;
    brushText(ctx, String(r.rank), RANK_COLS[0][1], y, 22, { color: medal, weight: 'bold' });
    brushText(ctx, r.name, RANK_COLS[1][1], y, 22, Object.assign({}, o, { weight: 'bold' }));
    brushText(ctx, r.dan ? danName(r.dan) : '', RANK_COLS[2][1], y, 19, o);
    const dojo = r.dojo ? (r.area ? `${r.dojo} · ${r.area}` : r.dojo) : r.name === '탈퇴한 선수' ? '' : '무소속';
    brushText(ctx, dojo, RANK_COLS[3][1], y, [...dojo].length > 14 ? 16 : 18, o);
    brushText(ctx, String(r.solo), RANK_COLS[4][1], y, 19, o);
    brushText(ctx, String(r.team), RANK_COLS[5][1], y, 19, o);
    brushText(ctx, String(r.net || 0), RANK_COLS[6][1], y, 19, o);
    brushText(ctx, String(r.pts), RANK_COLS[7][1], y, 22, Object.assign({}, o, { weight: 'bold' }));
  },
  draw(ctx) {
    this.layout();
    drawPaperBG(ctx);
    brushText(ctx, '주간 랭킹', 640, 40, 38);
    const d = this.data;
    if (d) brushText(ctx, weekLabel(d), 640, 96, 21, { weight: 'normal', color: '#4a3826' });
    ctx.save();
    ctx.strokeStyle = 'rgba(26,20,16,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(110, 150);
    ctx.lineTo(1170, 150);
    ctx.stroke();
    ctx.restore();
    for (const [t, x] of RANK_COLS) brushText(ctx, t, x, 134, 17, { weight: 'normal', color: '#5a4630' });
    if (this.err) brushText(ctx, this.err, 640, 330, 20, { weight: 'normal', color: COLORS.red });
    else if (!d) brushText(ctx, '불러오는 중' + '.'.repeat(1 + (Math.floor(this.t * 2) % 3)), 640, 330, 22, { weight: 'normal', color: '#5a4630' });
    else if (!d.rows.length) {
      brushText(ctx, d.week === d.current ? '이번 주에는 아직 우승 기록이 없습니다' : '이 주에는 우승 기록이 없습니다', 640, 300, 24, { weight: 'normal' });
      if (d.week === d.current) brushText(ctx, '개인전·단체전에서 우승하거나 온라인 대전에서 이기면 이름이 오릅니다', 640, 340, 19, { weight: 'normal', color: '#5a4630' });
    } else {
      const rows = d.rows.slice(this.page * 10, this.page * 10 + 10);
      rows.forEach((r, i) => this.row(ctx, r, 172 + i * 38, r.mine));
      if (d.me && !rows.some((r) => r.mine)) {
        brushText(ctx, '내 순위', 70, 566, 15, { weight: 'normal', color: '#5a4630' });
        this.row(ctx, d.me, 566, true);
      }
      if (this.pages > 1) brushText(ctx, `${this.page + 1} / ${this.pages}`, 640, 632, 18, { weight: 'normal', color: '#5a4630' });
      if (d.total > d.rows.length) brushText(ctx, `${d.rows.length}위까지 보여 줍니다 (모두 ${d.total}명)`, 1170, 632, 14, { align: 'right', weight: 'normal', color: '#7a5a3a' });
    }
    if (this.loading && d) brushText(ctx, '불러오는 중…', 1170, 96, 15, { align: 'right', weight: 'normal', color: '#7a5a3a' });
    brushText(ctx, `점수 — 개인전 우승 ${LG_POINTS.solo}점 · 단체전 우승 ${LG_POINTS.team}점 · 온라인 대전 승리 ${LG_POINTS.net}점 (온라인은 하루 ${LG_DUEL_DAY}점, 같은 상대에게는 하루 ${LG_DUEL_PAIR}번까지)`, 640, 676, Touch.on ? 15 : 14, { weight: 'normal', color: '#5a4630' });
    brushText(ctx, '같은 점수면 개인전 우승이 많은 사람, 그다음 그 점수에 먼저 닿은 사람 · 매주 월요일 0시(한국 시간)에 새로 시작 · 단·도장은 게임 속 기록', 640, 700, Touch.on ? 15 : 14, { weight: 'normal', color: '#7a5a3a' });
    lgButtons(ctx, this.buttons);
    drawCornerInfo(ctx, this.buttons[0], '');
  },
};

// ── 우승 기록·승단 — 시상식·기념사진 다음 ──
const RecordScene = {
  enter() {
    this.res = Account.result || { state: 'fail', msg: '' };
    Account.result = null;
    Sound.play('title');
    this.buttons = [
      lgSound(),
      { id: 'rank', x: 380, y: 600, w: 240, h: 54, label: '주간 랭킹 보기', size: 22 },
      { id: 'ok', x: 660, y: 600, w: 240, h: 56, label: '확인', primary: true, size: 26 },
    ];
    this.jingled = false;
  },
  update(dt) {
    this.t += dt;
    const p = this.res.state === 'ok' && this.res.promoted;
    if (p && !this.jingled) { this.jingled = true; Sound.jingle('win'); }
    if (confirmPressed() && this.t > 0.6) Game.go(ModeScene);
    else if (Game.auto && this.t > 2) Game.go(ModeScene);
  },
  click(x, y) {
    const b = lgHit(this.buttons, x, y);
    if (!b) return;
    if (b.id === 'sound') Sound.toggleMute();
    else if (b.id === 'rank') Game.go(RankScene);
    else if (b.id === 'ok' && this.t > 0.4) Game.go(ModeScene);
  },
  draw(ctx) {
    const r = this.res;
    drawPaperBG(ctx);
    const mode = r.mode === 'team' ? '단체전' : '개인전';
    if (r.state === 'sending') {
      enso(ctx, 640, 250, 110, 0.25);
      brushText(ctx, '우승 기록을 보내는 중' + '.'.repeat(1 + (Math.floor(this.t * 2) % 3)), 640, 250, 30, { weight: 'normal' });
    } else if (r.state === 'ok') {
      const u = r.user, p = r.promoted;
      if (p) {
        sealStamp(ctx, 640, 170, 150, '昇段', { rot: -0.05 });
        brushText(ctx, `${danName(p.from)}  →  ${danName(p.to)}`, 640, 300, 46);
        brushText(ctx, '승단했습니다!', 640, 352, 30, { color: COLORS.red });
      } else {
        sealStamp(ctx, 640, 170, 130, '記錄', { rot: -0.05 });
        brushText(ctx, `${mode} 우승을 기록했습니다`, 640, 300, 38);
      }
      if (r.win) brushText(ctx, `${mode} 우승 +${r.win.pts}점`, 640, 410, 26, { weight: 'normal' });
      if (u && u.week) brushText(ctx, `이번 주 ${u.week.pts}점 · ${u.week.rank}위`, 640, 452, 26, { color: COLORS.red });
      if (u) brushText(ctx, u.danNeed ? `${danName(u.dan + 1)}까지 우승 ${u.danNeed - u.danHave}번 남았습니다` : '가장 높은 8단입니다', 640, 496, 20, { weight: 'normal', color: '#4a3826' });
      if (u) brushText(ctx, `개인전 우승 ${u.solo}회 · 단체전 우승 ${u.team}회`, 640, 530, 18, { weight: 'normal', color: '#5a4630' });
    } else {
      enso(ctx, 640, 220, 100, 0.22);
      brushText(ctx, r.state === 'later' ? '기록을 아직 못 보냈습니다' : '이번 우승은 기록되지 않았습니다', 640, 220, 32);
      textLines(ctx, r.msg || '', 900, 21).forEach((l, i) => brushText(ctx, l, 640, 320 + i * 30, 21, { weight: 'normal', color: COLORS.red }));
    }
    lgButtons(ctx, this.buttons);
    drawCornerInfo(ctx, this.buttons[0], '');
  },
};

Account.init();
