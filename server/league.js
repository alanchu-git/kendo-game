/*
 * 랭킹전 — 계정·도장·대회 기록·주간 랭킹
 *  - Cloudflare에서는 Durable Object 하나('league', server/worker.js의 LeagueObject)가 모든 요청을 차례로 맡고, 저장소는 그 안의 SQLite.
 *    내 컴퓨터 시험은 tools/league-dev.js가 Node의 SQLite로 같은 규칙을 돌림. 서버마다 다른 것(db, now)은 밖에서 넘겨받음
 *  - 비밀번호: 기기가 PBKDF2(20만 번)로 섞은 64자리를 보내고, 서버는 사람마다 다른 소금을 붙여 SHA-256으로 한 번 더 섞어 저장.
 *    무료 플랜은 요청마다 계산 시간이 10ms뿐이라 서버에서 무겁게 섞을 수 없음 — 무거운 몫은 기기가 맡음 (js/league.js pwHash)
 *  - 로그인 표(세션)·복구 코드도 SHA-256으로 바꿔 저장 — 저장소가 새어도 그대로는 못 씀
 *  - 한 요청의 DB 일은 await 없이 한 번에 한다 (Durable Object는 await 사이에만 다른 요청이 끼어듦). 해시는 DB 일 전에 다 구해 둠
 *
 * 요청: POST /api/<이름>, 본문은 JSON. 답은 JSON — 실패하면 { error: 코드, msg: 화면에 보일 말 }
 *  signup login logout me profile password recover delete  계정
 *  dojos                                                     한 지역의 도장 목록
 *  start win end                                             대회 표(시작) · 우승 기록 · 탈락
 *  rank                                                      주간 랭킹
 *  admin                                                     관리 (서버에 ADMIN_KEY가 있을 때만)
 */
import { REGIONS } from './regions.js';

export const LEAGUE_PROTO = 1;
export const STANCE_IDS = ['chudan', 'jodan', 'nito'];
export const MODES = ['solo', 'team'];
export const POINTS = { solo: 5, team: 3 };               // 개인전 우승 5점, 단체전 우승 3점
export const DAN_NEED = [0, 1, 4, 8, 16, 32, 64, 128];   // [n] = n단에서 다음 단까지 필요한 우승 수 (8단이 끝)
export const DAN_MAX = 8;
export const MIN_TOUR = { solo: 60e3, team: 60e3 };       // 이보다 빨리 끝난 대회는 기록하지 않음 (가장 빠른 사람도 못 넘는 값)
export const TICKET_LIFE = 24 * 3600e3;                   // 대회 표는 하루 동안만 씀
export const DOJO_WAIT = 30 * 24 * 3600e3;                // 도장은 30일에 한 번 바꿈
export const SESSION_LIFE = 365 * 24 * 3600e3;            // 1년 동안 안 쓰면 로그인이 풀림
export const SESSION_MAX = 10;                            // 한 사람이 동시에 로그인해 둘 수 있는 기기 수
export const LOCK_AFTER = 10, LOCK_TIME = 15 * 60e3;      // 비밀번호(복구 코드)를 10번 잇따라 틀리면 15분 잠금
export const RANK_ROWS = 100;                             // 랭킹은 100위까지 보냄 (내 순위는 따로)
// 접속 주소(IP)마다 [횟수, 동안] — 휴대폰 통신사·도장 와이파이는 여러 사람이 주소 하나를 같이 쓰므로 넉넉히 (계정마다 잠금은 따로)
export const RATE = { signup: [20, 3600e3], login: [60, 600e3], recover: [20, 3600e3], admin: [30, 600e3] };
const WEEK = 7 * 864e5, KST = 9 * 3600e3, MONDAY0 = 4 * 864e5;   // 1970-01-05(월) 0시가 0주의 시작

/* 주 번호 — 한국 시간 월요일 0시에 바뀜 */
export const weekOf = (ms) => Math.floor((ms + KST - MONDAY0) / WEEK);
export const weekStart = (w) => w * WEEK + MONDAY0 - KST;
/* 우승 수 → 단. 단마다 그 단에서 DAN_NEED[단]번 우승하면 다음 단 (1단 1번, 2단 4번, …, 7단 128번 — 8단까지 모두 253번) */
export function danOf(total) {
  let dan = 1, have = Math.max(0, total | 0);
  while (dan < DAN_MAX && have >= DAN_NEED[dan]) { have -= DAN_NEED[dan]; dan++; }
  return { dan, have, need: dan < DAN_MAX ? DAN_NEED[dan] : 0 };
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  dojo_id INTEGER NOT NULL DEFAULT 0,
  stance TEXT NOT NULL DEFAULT 'chudan',
  solo INTEGER NOT NULL DEFAULT 0,
  team INTEGER NOT NULL DEFAULT 0,
  salt TEXT NOT NULL,
  pw TEXT NOT NULL,
  rc TEXT NOT NULL,
  created INTEGER NOT NULL,
  dojo_at INTEGER NOT NULL DEFAULT 0,
  fails INTEGER NOT NULL DEFAULT 0,
  lock_until INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS users_name ON users(dojo_id, name_key);
CREATE TABLE IF NOT EXISTS dojos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sido TEXT NOT NULL,
  sigungu TEXT NOT NULL,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  by_user INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dojos_area ON dojos(sido, sigungu);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  mode TEXT NOT NULL,
  stance TEXT NOT NULL,
  created INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'open',
  ended INTEGER NOT NULL DEFAULT 0,
  win_id INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS tickets_user ON tickets(user_id, state);
CREATE TABLE IF NOT EXISTS wins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  mode TEXT NOT NULL,
  pts INTEGER NOT NULL,
  at INTEGER NOT NULL,
  week INTEGER NOT NULL,
  took INTEGER NOT NULL,
  name TEXT NOT NULL,
  dojo TEXT NOT NULL,
  area TEXT NOT NULL,
  dan INTEGER NOT NULL,
  stance TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS wins_week ON wins(week, user_id);
CREATE INDEX IF NOT EXISTS wins_user ON wins(user_id);
`;

// ── 글자 규칙 ──
const LOGIN_RE = /^[a-z0-9_]{4,16}$/;
const PW_RE = /^[0-9a-f]{64}$/;                   // 기기에서 섞어 온 비밀번호
const TOKEN_RE = /^[A-Za-z0-9]{32}$/;
const TICKET_RE = /^[A-Za-z0-9]{20}$/;
const TEXT_RE = /^[가-힣A-Za-z0-9 ]+$/;           // 이름·도장 이름에 쓸 수 있는 글자 (낱자 ㄱ·ㅏ 등은 안 됨)
const TOKEN_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const RC_CHARS = 'ACDEFHJKLMNPQRTUVWXY34679';      // 복구 코드 — 헷갈리는 글자(0·O·1·I·B·8·S·5·G·2·Z)는 뺌
const HEX = '0123456789abcdef';
export const GONE_NAME = '탈퇴한 선수';
// 쓰면 안 되는 말 — 띄어쓰기·숫자를 빼고 영어는 소문자로 바꿔 그 안에 들어 있으면 막음
const BAD_WORDS = ['시발', '씨발', '씨바', '시바', '십발', '씹', '병신', '븅신', '빙신', '개새', '개색', '개세끼', '새끼', '색끼', '좆', '존나', '졸라',
  '지랄', '미친', '미췬', '염병', '엠창', '니미', '느금', '니애미', '니엄마', '꺼져', '닥쳐', '등신', '썅', '쌍놈', '창녀', '걸레', '보지', '자지', '섹스', '야동',
  'fuck', 'shit', 'bitch', 'sex', 'porn', 'dick', 'pussy', 'asshole', 'nigger', 'nigga', 'cunt', 'slut'];
const RESERVED_NAMES = ['관리자', '운영자', '운영진', '운영팀', 'admin', '대한검도회', '심판', '주심', '손님', GONE_NAME.replace(/ /g, '')];
const RESERVED_DOJOS = ['관리자', '운영자', 'admin', '대한검도회', '무소속'];
const REGION_MAP = new Map(REGIONS.map(([sido, list]) => [sido, new Set(list)]));

const squash = (s) => s.replace(/\s+/g, '').toLowerCase();
const cleanText = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const isBad = (s) => { const k = squash(s).replace(/[0-9]/g, ''); return BAD_WORDS.some((w) => k.includes(w)); };

// ── 암호 도구 (Cloudflare와 Node 모두 WebCrypto) ──
const enc = new TextEncoder();
/* 기기에서 섞어 보낸 비밀번호(64자리 16진수) — 글자가 아닌 값(배열·객체)은 String()으로 바꾸지 않고 거절 */
const isPw = (v) => typeof v === 'string' && PW_RE.test(v);
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (text) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
/* 고르게 뽑은 무작위 글자 (256을 글자 수로 나눈 나머지 쪽 값은 버림) */
function randStr(n, chars) {
  const lim = 256 - (256 % chars.length);
  let out = '';
  while (out.length < n) {
    const a = new Uint8Array(n * 2);
    crypto.getRandomValues(a);
    for (const x of a) if (x < lim && out.length < n) out += chars[x % chars.length];
  }
  return out;
}
/* 길이가 같으면 끝까지 다 비교 (맞는 앞부분 길이로 답이 빨라지지 않게) */
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
const fmtRc = (rc) => rc.match(/.{4}/g).join('-');
const normRc = (v) => (typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');

class Fail {
  constructor(status, code, msg) { this.status = status; this.code = code; this.msg = msg; }
}
const fail = (status, code, msg) => { throw new Fail(status, code, msg); };
const AUTH_MSG = '아이디나 비밀번호가 맞지 않습니다';
const SESSION_MSG = '로그인이 풀렸습니다 — 다시 로그인해 주세요';

export class League {
  /* io: { db, now(), adminKey } — db: { exec(sql), all(sql, ...값), one(sql, ...값), run(sql, ...값), tx(fn) } (모두 바로 끝나는 함수) */
  constructor(io) {
    this.db = io.db;
    this.now = io.now || (() => Date.now());
    this.adminKey = io.adminKey || '';
    this.rates = new Map();     // 접속 주소마다 횟수 (메모리에만 — 서버가 다시 켜지면 비움)
    this.cache = new Map();     // 주 번호 → 그 주 순위 (우승·이름 바꾸기 등이 있으면 버림)
    this.cleanAt = 0;
    this.db.exec(SCHEMA);
  }

  /* 요청 하나 — meta: { ip } */
  async handle(action, body, meta = {}) {
    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'bad', '요청이 잘못됐습니다');
      const fn = Object.prototype.hasOwnProperty.call(ROUTES, action) ? ROUTES[action] : null;
      if (!fn) fail(404, 'none', '없는 요청입니다');
      this.tidy();
      const out = await fn.call(this, body, meta);
      return { status: 200, body: out };
    } catch (e) {
      if (e instanceof Fail) return { status: e.status, body: { error: e.code, msg: e.msg } };
      console.error('league', action, e);
      this.cache.clear();   // 되돌린 쓰기로 셈한 순위가 남지 않게
      return { status: 500, body: { error: 'server', msg: '서버에 문제가 생겼습니다 — 잠시 뒤에 다시 해 주세요' } };
    }
  }

  // ── 도우미 ──
  /* 접속 주소마다 window 동안 max번까지 */
  limit(kind, ip, max, windowMs, msg) {
    const now = this.now(), k = kind + '|' + (ip || '?');
    let e = this.rates.get(k);
    if (!e || now - e.t > windowMs) { e = { t: now, n: 0, w: windowMs }; this.rates.set(k, e); }
    if (++e.n > max) fail(429, 'rate', msg);
  }
  /* 한 시간에 한 번 — 오래된 횟수·로그인·대회 표를 치움 */
  tidy() {
    const now = this.now();
    if (now - this.cleanAt < 3600e3) return;
    this.cleanAt = now;
    for (const [k, e] of this.rates) if (now - e.t > e.w) this.rates.delete(k);
    this.db.run('DELETE FROM sessions WHERE seen < ?', now - SESSION_LIFE);
    this.db.run("DELETE FROM tickets WHERE created < ? AND state <> 'open'", now - 2 * TICKET_LIFE);
    this.db.run("UPDATE tickets SET state = 'expired', ended = ? WHERE state = 'open' AND created < ?", now, now - TICKET_LIFE);
  }
  dirty(all) {
    if (all) this.cache.clear();
    else this.cache.delete(weekOf(this.now()));
  }

  checkLogin(v) {
    const login = typeof v === 'string' ? v.trim().toLowerCase() : '';
    if (!LOGIN_RE.test(login)) fail(400, 'login-format', '아이디는 영어 소문자·숫자·밑줄(_)로 4~16자입니다');
    return login;
  }
  checkPw(v) { if (!isPw(v)) fail(400, 'bad', '비밀번호를 다시 넣어 주세요'); return v; }
  checkName(v) {
    const name = cleanText(v);
    if (name.length < 2 || name.length > 8 || !TEXT_RE.test(name)) fail(400, 'name-format', '선수 이름은 한글·영어·숫자로 2~8자입니다');
    if (/^[0-9 ]+$/.test(name)) fail(400, 'name-format', '선수 이름을 숫자로만 쓸 수는 없습니다');
    if (isBad(name) || RESERVED_NAMES.includes(squash(name))) fail(400, 'name-bad', '쓸 수 없는 이름입니다 — 다른 이름을 써 주세요');
    return name;
  }
  checkDojoName(v) {
    const name = cleanText(v);
    if (name.length < 2 || name.length > 10 || !TEXT_RE.test(name)) fail(400, 'dojo-format', '도장 이름은 한글·영어·숫자로 2~10자입니다');
    if (isBad(name) || RESERVED_DOJOS.includes(squash(name))) fail(400, 'dojo-bad', '쓸 수 없는 도장 이름입니다');
    return name;
  }
  checkArea(sido, sigungu) {
    const list = typeof sido === 'string' ? REGION_MAP.get(sido) : null;
    if (!list || typeof sigungu !== 'string' || !list.has(sigungu)) fail(400, 'region', '지역을 다시 골라 주세요');
  }
  /* 도장 고르기 값 — { none: true } 무소속 · { id } 목록에서 고름 · { sido, sigungu, name } 새로 넣음.
   *  그 밖의 값은 거절 (잘못 온 값으로 있던 도장이 지워지지 않게). 가입 때(signup) 도장을 아예 빼면 무소속 */
  checkDojo(v, signup) {
    if (v === undefined && signup) return { none: true };
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail(400, 'bad', '도장을 다시 골라 주세요');
    if (v.none !== undefined) {
      if (v.none !== true) fail(400, 'bad', '도장을 다시 골라 주세요');
      return { none: true };
    }
    if (v.id !== undefined) {
      if (!Number.isSafeInteger(v.id) || v.id <= 0) fail(400, 'bad', '도장을 다시 골라 주세요');
      return { id: v.id };
    }
    this.checkArea(v.sido, v.sigungu);
    return { sido: v.sido, sigungu: v.sigungu, name: this.checkDojoName(v.name) };
  }
  /* 도장 번호 — 새 도장은 같은 지역에 띄어쓰기·대소문자만 다른 이름이 있으면 그것을 씀 (0 = 무소속) */
  resolveDojo(want, userId, now) {
    if (want.none) return 0;
    if (want.id) {
      if (!this.db.one('SELECT id FROM dojos WHERE id = ?', want.id)) fail(409, 'dojo-gone', '그 도장이 목록에서 없어졌습니다 — 다시 골라 주세요');
      return want.id;
    }
    const key = `${want.sido}|${want.sigungu}|${squash(want.name)}`;
    const old = this.db.one('SELECT id FROM dojos WHERE key = ?', key);
    if (old) return old.id;
    return this.db.one('INSERT INTO dojos (sido, sigungu, name, key, by_user, created) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
      want.sido, want.sigungu, want.name, key, userId, now).id;
  }
  nameFree(dojoId, name, exceptId = 0) {
    return !this.db.one('SELECT id FROM users WHERE dojo_id = ? AND name_key = ? AND id <> ?', dojoId, squash(name), exceptId);
  }
  newSession(userId, hash, now) {
    this.db.run('INSERT INTO sessions (hash, user_id, created, seen) VALUES (?, ?, ?, ?)', hash, userId, now, now);
    this.db.run('DELETE FROM sessions WHERE user_id = ? AND hash NOT IN (SELECT hash FROM sessions WHERE user_id = ? ORDER BY seen DESC, created DESC LIMIT ?)', userId, userId, SESSION_MAX);
  }
  async tokenHash(b) {
    if (typeof b.token !== 'string' || !TOKEN_RE.test(b.token)) fail(401, 'session', SESSION_MSG);
    return sha('s:' + b.token);
  }
  /* 로그인 표 → 사람. 하루에 한 번만 '마지막으로 쓴 때'를 고침 (쓰기를 줄이려고) */
  sessionUser(hash, now) {
    const s = this.db.one('SELECT user_id, seen FROM sessions WHERE hash = ?', hash);
    if (!s || now - s.seen > SESSION_LIFE) {
      if (s) this.db.run('DELETE FROM sessions WHERE hash = ?', hash);
      fail(401, 'session', SESSION_MSG);
    }
    if (now - s.seen > 864e5) this.db.run('UPDATE sessions SET seen = ? WHERE hash = ?', now, hash);
    const u = this.db.one('SELECT * FROM users WHERE id = ?', s.user_id);
    if (!u) fail(401, 'session', SESSION_MSG);
    return u;
  }
  /* 비밀번호(복구 코드)를 틀림 — 10번 잇따라 틀리면 잠금. 이 쓰기는 실패로 끝나도 남아야 하니 tx 안에서 오류를 던지지 않고 돌려줌 */
  wrong(u, now, msg) {
    const fails = u.fails + 1, lock = fails >= LOCK_AFTER;
    this.db.run('UPDATE users SET fails = ?, lock_until = ? WHERE id = ?', lock ? 0 : fails, lock ? now + LOCK_TIME : 0, u.id);
    return { err: [401, 'auth', msg] };
  }
  locked(u, now) {
    if (u.lock_until <= now) return null;
    return { err: [429, 'locked', `여러 번 틀려서 잠깐 잠갔습니다 — ${Math.ceil((u.lock_until - now) / 60e3)}분 뒤에 다시 해 주세요`] };
  }
  done(r) { if (r && r.err) fail(...r.err); return r; }

  /* 화면에 보낼 내 정보 */
  userPayload(id) {
    const u = this.db.one('SELECT u.*, d.sido AS dsido, d.sigungu AS dsigungu, d.name AS dname FROM users u LEFT JOIN dojos d ON d.id = u.dojo_id WHERE u.id = ?', id);
    const dn = danOf(u.solo + u.team), w = weekOf(this.now());
    const row = this.ranking(w).find((r) => r.uid === u.id);
    return {
      id: u.id, login: u.login, name: u.name, stance: u.stance,
      dan: dn.dan, danHave: dn.have, danNeed: dn.need, solo: u.solo, team: u.team,
      dojo: u.dojo_id && u.dname ? { id: u.dojo_id, sido: u.dsido, sigungu: u.dsigungu, name: u.dname } : null,
      dojoNext: u.dojo_at ? u.dojo_at + DOJO_WAIT : 0,
      week: { id: w, pts: row ? row.pts : 0, rank: row ? row.rank : 0, solo: row ? row.solo : 0, team: row ? row.team : 0 },
      banned: !!u.banned, created: u.created,
    };
  }

  /* 한 주의 순위 전체 — 점수 → 개인전 우승 수 → 그 점수에 먼저 닿은 사람(그 주 마지막 우승이 이른 사람) 순.
   *  이번 주는 지금의 이름·도장·단으로, 지난 주는 그 주 마지막 우승 때의 이름·도장·단으로 보임 */
  ranking(w) {
    const cur = weekOf(this.now()) === w;
    const c = this.cache.get(w);
    if (c && c.cur === cur) return c.list;
    // 묶음 안에서 MAX(at)가 하나뿐이면 w.name 같은 낱 칸은 그 줄(그 주 마지막 우승)의 값 — SQLite 규칙
    const rows = this.db.all(`SELECT w.user_id AS uid, SUM(w.mode = 'solo') AS solo, SUM(w.mode = 'team') AS team, SUM(w.pts) AS pts, MAX(w.at) AS last,
        w.name AS wname, w.dojo AS wdojo, w.area AS warea, w.dan AS wdan,
        u.name AS uname, u.solo + u.team AS total, d.name AS udojo, d.sigungu AS uarea
      FROM wins w LEFT JOIN users u ON u.id = w.user_id LEFT JOIN dojos d ON d.id = u.dojo_id
      WHERE w.week = ? AND w.hidden = 0 GROUP BY w.user_id ORDER BY pts DESC, solo DESC, last ASC, uid ASC`, w);
    const list = rows.map((r, i) => {
      const live = cur && r.uname != null;
      return {
        rank: i + 1, uid: r.uid, solo: r.solo, team: r.team, pts: r.pts,
        name: live ? r.uname : r.wname,
        dojo: live ? r.udojo || '' : r.wdojo,
        area: live ? r.uarea || '' : r.warea,
        dan: live ? danOf(r.total).dan : r.wdan,
      };
    });
    this.cache.set(w, { cur, list });
    return list;
  }
}

// ── 요청마다 ──
const ROUTES = {
  /* 계정 만들기 — { login, pw, name, dojo, stance } → { token, recovery, user } */
  async signup(b, meta) {
    this.limit('signup', meta.ip, ...RATE.signup, '이 인터넷 주소에서 계정을 너무 많이 만들었습니다 — 한 시간 뒤에 다시 해 주세요');
    const login = this.checkLogin(b.login), pwIn = this.checkPw(b.pw), name = this.checkName(b.name), want = this.checkDojo(b.dojo, true);
    const stance = STANCE_IDS.includes(b.stance) ? b.stance : 'chudan';
    const salt = randStr(16, HEX), rc = randStr(12, RC_CHARS), token = randStr(32, TOKEN_CHARS);
    const [pw, rch, th] = await Promise.all([sha(salt + pwIn), sha(`rc:${login}:${rc}`), sha('s:' + token)]);
    return this.db.tx(() => {
      const now = this.now();
      if (this.db.one('SELECT id FROM users WHERE login = ?', login)) fail(409, 'login-taken', '이미 쓰는 아이디입니다 — 다른 아이디를 써 주세요');
      const dojoId = this.resolveDojo(want, 0, now);
      if (!this.nameFree(dojoId, name)) fail(409, 'name-taken', dojoId ? '같은 도장에 같은 이름이 있습니다 — 다른 이름을 써 주세요' : '무소속에 같은 이름이 있습니다 — 다른 이름을 써 주세요');
      const u = this.db.one('INSERT INTO users (login, name, name_key, dojo_id, stance, salt, pw, rc, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        login, name, squash(name), dojoId, stance, salt, pw, rch, now);
      if (want.name) this.db.run('UPDATE dojos SET by_user = ? WHERE id = ? AND by_user = 0', u.id, dojoId);
      this.newSession(u.id, th, now);
      return { token, recovery: fmtRc(rc), user: this.userPayload(u.id) };
    });
  },

  /* 로그인 — { login, pw } → { token, user } */
  async login(b, meta) {
    this.limit('login', meta.ip, ...RATE.login, '로그인을 너무 많이 시도했습니다 — 10분 뒤에 다시 해 주세요');
    const login = typeof b.login === 'string' ? b.login.trim().toLowerCase() : '';
    if (!LOGIN_RE.test(login) || !isPw(b.pw)) fail(401, 'auth', AUTH_MSG);
    const u0 = this.db.one('SELECT salt FROM users WHERE login = ?', login);
    const salt = u0 ? u0.salt : '-', token = randStr(32, TOKEN_CHARS);
    const [pw, th] = await Promise.all([sha(salt + b.pw), sha('s:' + token)]);
    return this.done(this.db.tx(() => {
      const now = this.now();
      const u = this.db.one('SELECT id, salt, pw, fails, lock_until FROM users WHERE login = ?', login);
      if (!u) return { err: [401, 'auth', AUTH_MSG] };
      const lk = this.locked(u, now);
      if (lk) return lk;
      if (u.salt !== salt || !same(u.pw, pw)) return this.wrong(u, now, AUTH_MSG);
      this.db.run('UPDATE users SET fails = 0, lock_until = 0 WHERE id = ?', u.id);
      this.newSession(u.id, th, now);
      return { token, user: this.userPayload(u.id) };
    }));
  },

  async logout(b) {
    if (typeof b.token === 'string' && TOKEN_RE.test(b.token)) this.db.run('DELETE FROM sessions WHERE hash = ?', await sha('s:' + b.token));
    return { ok: true };
  },

  async me(b) {
    const th = await this.tokenHash(b);
    return this.db.tx(() => ({ user: this.userPayload(this.sessionUser(th, this.now()).id) }));
  },

  /* 내 정보 바꾸기 — { token, name?, dojo?, stance? }. 도장은 30일에 한 번, 자세를 바꾸면 치르던 대회는 기록하지 않음 */
  async profile(b) {
    const th = await this.tokenHash(b);
    const name = b.name !== undefined ? this.checkName(b.name) : null;
    const want = b.dojo !== undefined ? this.checkDojo(b.dojo) : null;
    if (b.stance !== undefined && !STANCE_IDS.includes(b.stance)) fail(400, 'bad', '자세를 다시 골라 주세요');
    return this.db.tx(() => {
      const now = this.now(), u = this.sessionUser(th, now);
      let dojoId = u.dojo_id, dojoAt = u.dojo_at;
      if (want) {
        const id = this.resolveDojo(want, u.id, now);
        if (id !== u.dojo_id) {
          if (u.dojo_at && now < u.dojo_at + DOJO_WAIT) {
            const d = new Date(u.dojo_at + DOJO_WAIT + KST);
            fail(409, 'dojo-wait', `도장은 30일에 한 번 바꿀 수 있습니다 — ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일부터 바꿀 수 있어요`);
          }
          dojoId = id;
          dojoAt = now;
        }
      }
      const newName = name || u.name;
      if ((dojoId !== u.dojo_id || squash(newName) !== u.name_key) && !this.nameFree(dojoId, newName, u.id)) {
        fail(409, 'name-taken', dojoId ? '그 도장에 같은 이름이 있습니다 — 다른 이름을 써 주세요' : '무소속에 같은 이름이 있습니다 — 다른 이름을 써 주세요');
      }
      if (dojoId !== u.dojo_id || newName !== u.name) {
        this.db.run('UPDATE users SET name = ?, name_key = ?, dojo_id = ?, dojo_at = ? WHERE id = ?', newName, squash(newName), dojoId, dojoAt, u.id);
        this.dirty();
      }
      if (b.stance !== undefined && b.stance !== u.stance) {
        this.db.run('UPDATE users SET stance = ? WHERE id = ?', b.stance, u.id);
        this.db.run("UPDATE tickets SET state = 'cancelled', ended = ? WHERE user_id = ? AND state = 'open'", now, u.id);
      }
      return { user: this.userPayload(u.id) };
    });
  },

  /* 비밀번호 바꾸기 — { token, old, pw }. 다른 기기의 로그인은 풀림 */
  async password(b) {
    const th = await this.tokenHash(b);
    if (!isPw(b.old)) fail(401, 'auth', '지금 비밀번호가 맞지 않습니다');
    this.checkPw(b.pw);
    const u0 = this.sessionUser(th, this.now()), salt = randStr(16, HEX);
    const [oldH, newH] = await Promise.all([sha(u0.salt + b.old), sha(salt + b.pw)]);
    return this.done(this.db.tx(() => {
      const now = this.now(), u = this.sessionUser(th, now);
      const lk = this.locked(u, now);
      if (lk) return lk;
      if (u.salt !== u0.salt || !same(u.pw, oldH)) return this.wrong(u, now, '지금 비밀번호가 맞지 않습니다');
      this.db.run('UPDATE users SET salt = ?, pw = ?, fails = 0, lock_until = 0 WHERE id = ?', salt, newH, u.id);
      this.db.run('DELETE FROM sessions WHERE user_id = ? AND hash <> ?', u.id, th);
      return { ok: true };
    }));
  },

  /* 비밀번호 잊음 — { login, code, pw } → 새 비밀번호를 정하고 새 복구 코드를 줌. 모든 기기의 로그인이 풀림 */
  async recover(b, meta) {
    this.limit('recover', meta.ip, ...RATE.recover, '너무 많이 시도했습니다 — 한 시간 뒤에 다시 해 주세요');
    const login = typeof b.login === 'string' ? b.login.trim().toLowerCase() : '', code = normRc(b.code);
    const MSG = '아이디나 복구 코드가 맞지 않습니다';
    if (!LOGIN_RE.test(login) || code.length !== 12) fail(401, 'auth', MSG);
    this.checkPw(b.pw);
    const salt = randStr(16, HEX), rc = randStr(12, RC_CHARS), token = randStr(32, TOKEN_CHARS);
    const [rcH, pw, rcNew, th] = await Promise.all([sha(`rc:${login}:${code}`), sha(salt + b.pw), sha(`rc:${login}:${rc}`), sha('s:' + token)]);
    return this.done(this.db.tx(() => {
      const now = this.now();
      const u = this.db.one('SELECT id, rc, fails, lock_until FROM users WHERE login = ?', login);
      if (!u) return { err: [401, 'auth', MSG] };
      const lk = this.locked(u, now);
      if (lk) return lk;
      if (!same(u.rc, rcH)) return this.wrong(u, now, MSG);
      this.db.run('UPDATE users SET salt = ?, pw = ?, rc = ?, fails = 0, lock_until = 0 WHERE id = ?', salt, pw, rcNew, u.id);
      this.db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      this.newSession(u.id, th, now);
      return { token, recovery: fmtRc(rc), user: this.userPayload(u.id) };
    }));
  },

  /* 계정 지우기 — { token, pw }. 지난 랭킹에는 '탈퇴한 선수'로 남음 (점수만, 이름·도장 없이) */
  async delete(b) {
    const th = await this.tokenHash(b);
    if (!isPw(b.pw)) fail(401, 'auth', '비밀번호가 맞지 않습니다');
    const u0 = this.sessionUser(th, this.now());
    const h = await sha(u0.salt + b.pw);
    return this.done(this.db.tx(() => {
      const now = this.now(), u = this.sessionUser(th, now);
      const lk = this.locked(u, now);
      if (lk) return lk;
      if (u.salt !== u0.salt || !same(u.pw, h)) return this.wrong(u, now, '비밀번호가 맞지 않습니다');
      this.db.run("UPDATE wins SET user_id = -user_id, name = ?, dojo = '', area = '', dan = 0, stance = '' WHERE user_id = ?", GONE_NAME, u.id);   // 점수만 남김
      this.db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      this.db.run('DELETE FROM tickets WHERE user_id = ?', u.id);
      this.db.run('DELETE FROM users WHERE id = ?', u.id);
      this.dirty(true);
      return { ok: true };
    }));
  },

  /* 한 지역의 도장 목록 — { sido, sigungu } → { dojos: [{ id, name, n(선수 수) }] } */
  async dojos(b) {
    this.checkArea(b.sido, b.sigungu);
    const rows = this.db.all(`SELECT d.id, d.name, COUNT(u.id) AS n FROM dojos d LEFT JOIN users u ON u.dojo_id = d.id
      WHERE d.sido = ? AND d.sigungu = ? GROUP BY d.id ORDER BY n DESC, d.name ASC LIMIT 300`, b.sido, b.sigungu);
    return { dojos: rows.map((r) => ({ id: r.id, name: r.name, n: r.n })) };
  },

  /* 대회 시작 — { token, mode, stance } → { ticket }. 하나만 열려 있음 (전에 연 대회 표는 버림). 자세는 이때 계정에 저장 */
  async start(b) {
    const th = await this.tokenHash(b);
    if (!MODES.includes(b.mode)) fail(400, 'bad', '종목이 잘못됐습니다');
    const id = randStr(20, TOKEN_CHARS);
    return this.db.tx(() => {
      const now = this.now(), u = this.sessionUser(th, now);
      // 막힌 계정은 표를 주지 않음 — 대진표에 '기록되지 않음'이 바로 보이고 게임은 그대로 함 (막힌 동안 시작한 대회가 풀린 뒤 기록되지도 않게)
      if (u.banned) fail(403, 'banned', '기록이 막힌 계정입니다 — 대회는 할 수 있지만 랭킹에 기록되지 않습니다');
      const stance = STANCE_IDS.includes(b.stance) ? b.stance : u.stance;
      this.db.run("UPDATE tickets SET state = 'cancelled', ended = ? WHERE user_id = ? AND state = 'open'", now, u.id);
      if (stance !== u.stance) this.db.run('UPDATE users SET stance = ? WHERE id = ?', stance, u.id);
      this.db.run('INSERT INTO tickets (id, user_id, mode, stance, created) VALUES (?, ?, ?, ?, ?)', id, u.id, b.mode, stance, now);
      return { ticket: id, stance };
    });
  },

  /* 우승 — { token, ticket } → { user, win: { mode, pts }, promoted: { from, to } | null }. 같은 표를 다시 보내면(답을 못 받아 다시 보냄) 한 번만 셈 */
  async win(b) {
    const th = await this.tokenHash(b);
    if (typeof b.ticket !== 'string' || !TICKET_RE.test(b.ticket)) fail(409, 'ticket', '이번 대회 기록을 찾지 못했습니다');
    return this.done(this.db.tx(() => {
      const now = this.now(), u = this.sessionUser(th, now);
      const t = this.db.one('SELECT * FROM tickets WHERE id = ? AND user_id = ?', b.ticket, u.id);
      if (!t) return { err: [409, 'ticket', '이번 대회 기록을 찾지 못했습니다'] };
      if (t.state === 'won') {
        const w = this.db.one('SELECT mode, pts FROM wins WHERE id = ?', t.win_id);
        return { user: this.userPayload(u.id), win: w ? { mode: w.mode, pts: w.pts } : null, promoted: null, again: true };
      }
      if (u.banned) {   // 막힌 계정 — 막을 때 열린 표도 닫았지만, 까닭은 막힘으로 알려 줌
        if (t.state === 'open') this.db.run("UPDATE tickets SET state = 'rejected', ended = ? WHERE id = ?", now, t.id);
        return { err: [403, 'banned', '기록이 막힌 계정입니다 — 관리자에게 물어 주세요'] };
      }
      if (t.state !== 'open') return { err: [409, 'ticket', '이번 대회는 기록되지 않습니다 — 대회 중에 자세를 바꿨거나, 다른 기기에서 새 대회를 시작했습니다'] };
      const took = now - t.created;
      const close = (state, err) => { this.db.run('UPDATE tickets SET state = ?, ended = ? WHERE id = ?', state, now, t.id); return { err }; };
      if (took > TICKET_LIFE) return close('expired', [409, 'ticket-old', '대회를 시작한 지 하루가 지나 기록하지 않습니다']);
      if (took < MIN_TOUR[t.mode]) return close('rejected', [409, 'too-fast', '대회가 너무 빨리 끝나 기록하지 않습니다']);
      const before = danOf(u.solo + u.team), after = danOf(u.solo + u.team + 1);
      const d = u.dojo_id ? this.db.one('SELECT name, sigungu FROM dojos WHERE id = ?', u.dojo_id) : null;
      this.db.run(`UPDATE users SET ${t.mode === 'solo' ? 'solo = solo + 1' : 'team = team + 1'} WHERE id = ?`, u.id);
      const w = this.db.one('INSERT INTO wins (user_id, mode, pts, at, week, took, name, dojo, area, dan, stance) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        u.id, t.mode, POINTS[t.mode], now, weekOf(now), took, u.name, d ? d.name : '', d ? d.sigungu : '', after.dan, t.stance);
      this.db.run("UPDATE tickets SET state = 'won', ended = ?, win_id = ? WHERE id = ?", now, w.id, t.id);
      this.dirty();
      return { user: this.userPayload(u.id), win: { mode: t.mode, pts: POINTS[t.mode] }, promoted: after.dan > before.dan ? { from: before.dan, to: after.dan } : null };
    }));
  },

  /* 탈락·기권 — { token, ticket }. 표를 닫기만 함 */
  async end(b) {
    const th = await this.tokenHash(b);
    return this.db.tx(() => {
      const now = this.now(), u = this.sessionUser(th, now);
      if (typeof b.ticket === 'string') this.db.run("UPDATE tickets SET state = 'lost', ended = ? WHERE id = ? AND user_id = ? AND state = 'open'", now, b.ticket, u.id);
      return { ok: true };
    });
  },

  /* 주간 랭킹 — { week?, token? } → { week, current, first, start, rows, total, me } */
  async rank(b) {
    const th = typeof b.token === 'string' && TOKEN_RE.test(b.token) ? await sha('s:' + b.token) : null;
    const now = this.now(), cur = weekOf(now);
    const f = this.db.one('SELECT MIN(week) AS w FROM wins');
    const first = Math.min(cur, f && f.w != null ? f.w : cur);
    const w = Number.isSafeInteger(b.week) ? clampInt(b.week, first, cur) : cur;
    let meId = 0;
    if (th) { const s = this.db.one('SELECT user_id FROM sessions WHERE hash = ? AND seen >= ?', th, now - SESSION_LIFE); if (s) meId = s.user_id; }   // 풀린 로그인은 손님으로
    const list = this.ranking(w);
    const strip = (r) => ({ rank: r.rank, name: r.name, dojo: r.dojo, area: r.area, dan: r.dan, solo: r.solo, team: r.team, pts: r.pts, mine: r.uid === meId });
    const mine = meId ? list.find((r) => r.uid === meId) : null;
    return { week: w, current: cur, first, start: weekStart(w), rows: list.slice(0, RANK_ROWS).map(strip), total: list.length, me: mine ? strip(mine) : null };
  },

  /* 관리 — { key, op, ... } (tools/admin.js). 서버에 ADMIN_KEY가 없으면 늘 거절 */
  async admin(b, meta) {
    this.limit('admin', meta.ip, ...RATE.admin, '너무 많이 시도했습니다');
    const ok = this.adminKey && typeof b.key === 'string' && same(await sha('admin:' + b.key), await sha('admin:' + this.adminKey));
    if (!ok) fail(403, 'admin', '관리자 열쇠가 맞지 않습니다');
    const op = typeof b.op === 'string' && Object.prototype.hasOwnProperty.call(ADMIN, b.op) ? ADMIN[b.op] : null;
    if (!op) fail(400, 'bad', `없는 관리 일입니다 — ${Object.keys(ADMIN).join(', ')}`);
    return this.db.tx(() => op.call(this, b, this.now()));
  },
};
const clampInt = (v, a, b) => (v < a ? a : v > b ? b : v);

/* 관리 일 — 모두 tx 안에서 */
const str = (v) => (typeof v === 'string' ? v : '');
const likeOf = (q) => '%' + str(q).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
/* 관리 도구가 보낸 번호 — '12'처럼 글자로 와도 숫자로 (Cloudflare SQL은 true·객체 같은 값을 받지 않음) */
const idOf = (v, zero) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,15}$/.test(v.trim()) ? Number(v.trim()) : NaN;   // true·[1] 같은 값은 1이 되지 않게
  if (!Number.isSafeInteger(n) || n < (zero ? 0 : 1)) fail(400, 'bad', '번호가 잘못됐습니다');
  return n;
};
const userOr404 = (db, id) => { const u = db.one('SELECT * FROM users WHERE id = ?', idOf(id)); if (!u) fail(404, 'none', '그런 사람이 없습니다'); return u; };
const ADMIN = {
  /* 사람 찾기 — { q } 아이디나 이름 일부 */
  find(b) {
    return { users: this.db.all(`SELECT u.id, u.login, u.name, d.name AS dojo, d.sigungu AS area, u.solo, u.team, u.banned, u.created
      FROM users u LEFT JOIN dojos d ON d.id = u.dojo_id WHERE u.login LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\' ORDER BY u.id DESC LIMIT 50`, likeOf(b.q), likeOf(b.q)) };
  },
  /* 한 사람과 최근 우승 50개 — { id } */
  user(b) {
    const u = userOr404(this.db, b.id);
    return { user: { id: u.id, login: u.login, name: u.name, dojo_id: u.dojo_id, solo: u.solo, team: u.team, banned: u.banned, created: u.created },
      wins: this.db.all('SELECT id, mode, pts, at, week, took, hidden FROM wins WHERE user_id = ? ORDER BY at DESC LIMIT 50', u.id) };
  },
  /* 막기 — { id }. 랭킹에서 숨기고 앞으로의 우승을 기록하지 않음 */
  ban(b, now) {
    const u = userOr404(this.db, b.id);
    this.db.run('UPDATE users SET banned = 1 WHERE id = ?', u.id);
    this.db.run('UPDATE wins SET hidden = 1 WHERE user_id = ?', u.id);
    this.db.run("UPDATE tickets SET state = 'cancelled', ended = ? WHERE user_id = ? AND state = 'open'", now, u.id);
    this.dirty(true);
    return { ok: true };
  },
  unban(b) {
    const u = userOr404(this.db, b.id);
    this.db.run('UPDATE users SET banned = 0 WHERE id = ?', u.id);
    this.db.run('UPDATE wins SET hidden = 0 WHERE user_id = ?', u.id);
    this.dirty(true);
    return { ok: true };
  },
  /* 우승 기록 지우기 — { id, week? } (week가 없으면 전부). 우승 수·단을 남은 기록으로 다시 셈 */
  wipe(b) {
    const u = userOr404(this.db, b.id);
    if (b.week !== undefined) this.db.run('DELETE FROM wins WHERE user_id = ? AND week = ?', u.id, idOf(b.week, true));
    else this.db.run('DELETE FROM wins WHERE user_id = ?', u.id);
    this.db.run(`UPDATE users SET solo = (SELECT COUNT(*) FROM wins WHERE user_id = ? AND mode = 'solo'),
      team = (SELECT COUNT(*) FROM wins WHERE user_id = ? AND mode = 'team') WHERE id = ?`, u.id, u.id, u.id);
    this.dirty(true);
    return { user: this.userPayload(u.id) };
  },
  /* 이름 바꾸기 — { id, name } */
  rename(b) {
    const u = userOr404(this.db, b.id), name = this.checkName(b.name);
    if (!this.nameFree(u.dojo_id, name, u.id)) fail(409, 'name-taken', '같은 도장에 같은 이름이 있습니다');
    this.db.run('UPDATE users SET name = ?, name_key = ? WHERE id = ?', name, squash(name), u.id);
    this.dirty(true);
    return { ok: true };
  },
  /* 도장 목록 — { sido?, sigungu?, q? } */
  dojos(b) {
    return { dojos: this.db.all(`SELECT d.id, d.sido, d.sigungu, d.name, d.by_user, d.created, COUNT(u.id) AS n FROM dojos d LEFT JOIN users u ON u.dojo_id = d.id
      WHERE (? = '' OR d.sido = ?) AND (? = '' OR d.sigungu = ?) AND d.name LIKE ? ESCAPE '\\' GROUP BY d.id ORDER BY d.sido, d.sigungu, d.name LIMIT 300`,
    str(b.sido), str(b.sido), str(b.sigungu), str(b.sigungu), likeOf(b.q)) };
  },
  /* 도장 이름 고치기 — { id, name } */
  'dojo-rename'(b) {
    const d = this.db.one('SELECT * FROM dojos WHERE id = ?', idOf(b.id));
    if (!d) fail(404, 'none', '그런 도장이 없습니다');
    const name = this.checkDojoName(b.name), key = `${d.sido}|${d.sigungu}|${squash(name)}`;
    const other = this.db.one('SELECT id FROM dojos WHERE key = ? AND id <> ?', key, d.id);
    if (other) fail(409, 'dojo-taken', `같은 이름의 도장(${other.id}번)이 있습니다 — dojo-merge로 합치세요`);
    this.db.run('UPDATE dojos SET name = ?, key = ? WHERE id = ?', name, key, d.id);
    this.dirty(true);
    return { ok: true };
  },
  /* 도장 합치기 — { from, to }. from 도장 선수를 to로 옮기고 from을 지움 (같은 이름이 있으면 먼저 rename) */
  'dojo-merge'(b) { return moveMembers.call(this, b.from, b.to); },
  /* 도장 지우기 — { id }. 선수는 무소속이 됨 */
  'dojo-delete'(b) { return moveMembers.call(this, b.id, 0); },
};
function moveMembers(from, to) {
  const fromId = idOf(from), toId = idOf(to, true);
  const d = this.db.one('SELECT * FROM dojos WHERE id = ?', fromId);
  if (!d) fail(404, 'none', '그런 도장이 없습니다');
  if (toId && (toId === fromId || !this.db.one('SELECT id FROM dojos WHERE id = ?', toId))) fail(404, 'none', '옮길 도장이 없습니다');
  const clash = this.db.all('SELECT a.id, a.name FROM users a JOIN users c ON c.dojo_id = ? AND c.name_key = a.name_key WHERE a.dojo_id = ?', toId, fromId);
  if (clash.length) fail(409, 'name-taken', '옮길 곳에 같은 이름이 있습니다 — 먼저 rename: ' + clash.map((c) => `${c.id}번 ${c.name}`).join(', '));
  this.db.run('UPDATE users SET dojo_id = ? WHERE dojo_id = ?', toId, fromId);
  this.db.run('DELETE FROM dojos WHERE id = ?', fromId);
  this.dirty(true);
  return { ok: true };
}
