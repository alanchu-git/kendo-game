/*
 * 온라인 대전 중계 서버 + 랭킹전 서버 — Cloudflare Workers + Durable Objects
 *  wss://<주소>/room/<방 코드>?role=host|guest&token=…&v=1&resume=0|1&r=…
 *    방 코드마다 Durable Object 하나(RoomObject)가 두 사람의 연결을 맡음. 방 규칙은 room.js
 *  https://<주소>/api/<이름>  (POST, 본문 JSON)
 *    계정·도장·대회 기록·주간 랭킹. Durable Object 하나(LeagueObject, 이름 'league')가 모든 요청을 차례로 맡음. 규칙은 league.js
 *  올리기: server 폴더에서 npx wrangler deploy (README '중계 서버 올리기')
 */
import { Room } from './room.js';
import { League } from './league.js';

const ALLOW = [/^https:\/\/alanchu-git\.github\.io$/, /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];   // 이 게임 페이지에서만
const CODE = /^\/room\/([ACDEFHJKLMNPQRTUVWXY34679]{4})$/;
const API = /^\/api\/([a-z-]{2,20})$/;
const BODY_MAX = 8192;   // 바이트

/* 본문을 조금씩 읽다가 BODY_MAX를 넘으면 그만 읽음 (Content-Length가 없는 큰 본문을 다 받지 않게) — 넘으면 null */
async function readBody(req) {
  if (!req.body) return '';
  const reader = req.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > BODY_MAX) { reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const buf = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.byteLength; }
  return new TextDecoder().decode(buf);
}

/* 랭킹전 요청 — 다른 웹사이트의 페이지에서 온 것(Origin이 다름)은 거절. Origin이 없는 요청(관리 도구 등)은 받음.
 *  게임은 본문을 text/plain으로 보내 미리 묻는 요청(OPTIONS)이 생기지 않음 — 그래도 오면 답함 */
async function api(req, env, url) {
  const origin = req.headers.get('Origin');
  const cors = {};
  if (origin) {
    if (!ALLOW.some((re) => re.test(origin))) return new Response('forbidden\n', { status: 403 });
    Object.assign(cors, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
  }
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors) });
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign({ 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }, cors) });
  }
  const m = url.pathname.match(API);
  if (!m || req.method !== 'POST') return reply(404, { error: 'none', msg: '없는 요청입니다' });
  if ((+req.headers.get('Content-Length') || 0) > BODY_MAX) return reply(413, { error: 'bad', msg: '요청이 너무 깁니다' });
  const text = await readBody(req);
  if (text === null) return reply(413, { error: 'bad', msg: '요청이 너무 깁니다' });
  const res = await env.LEAGUE.get(env.LEAGUE.idFromName('league')).fetch('https://league/' + m[1], {
    method: 'POST', body: text, headers: { 'x-ip': req.headers.get('CF-Connecting-IP') || '' },
  });
  const out = new Response(res.body, res);
  for (const k in cors) out.headers.set(k, cors[k]);
  return out;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('kendo relay\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (url.pathname.startsWith('/api/')) return api(req, env, url);
    const m = url.pathname.match(CODE);
    if (!m) return new Response('not found\n', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only\n', { status: 426 });
    if (!ALLOW.some((re) => re.test(req.headers.get('Origin') || ''))) return new Response('forbidden\n', { status: 403 });
    // 위치 힌트 없이 — 방은 처음 붙은 사람(방장)이 들어온 Cloudflare 데이터센터 가까이에 생김.
    //  한국 인터넷은 연결마다 오사카·도쿄·홍콩 등으로 갈리는데, 동북아('apac-ne')로 못 박으면 홍콩으로 들어온 사람은
    //  홍콩→일본을 오가느라 왕복이 60ms쯤 늘었음 (재 보니 126ms ↔ 힌트 없이 35~70ms). 두 사람 사이 길 위에 방이 있으면 됨
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

export class RoomObject {
  constructor(ctx) {
    this.ctx = ctx;
    this.timer = 0;
    this.room = new Room({
      now: () => Date.now(),
      save: (s) => { (s ? ctx.storage.put('room', s) : ctx.storage.delete('room')).catch(() => {}); },
      alarm: (t) => { (t ? ctx.storage.setAlarm(t) : ctx.storage.deleteAlarm()).catch(() => {}); },
    });
    ctx.blockConcurrencyWhile(async () => { this.room.restore(await ctx.storage.get('room')); });
  }

  async fetch(req) {
    const params = Object.fromEntries(new URL(req.url).searchParams);
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const ws = {
      send: (t) => { try { server.send(t); } catch (e) { /* 이미 닫힘 */ } },
      close: (code, reason) => { try { server.close(code, reason); } catch (e) { /* 이미 닫힘 */ } },
    };
    server.addEventListener('message', (e) => {
      try { this.room.message(ws, typeof e.data === 'string' ? e.data : ''); } catch (err) { console.error('message', err); }
    });
    const gone = () => { this.room.closed(ws); ws.close(1000, 'bye'); };
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    this.room.connect(ws, params);
    this.tickSoon();
    return new Response(null, { status: 101, webSocket: client });
  }

  /* 2초마다 자리 확인 — 연결이 있거나 이어진 방이 돌아올 사람을 기다리는 동안(room.live). 그 밖의 정리는 알람이 맡음.
   *  이 기다림이 방을 메모리에 붙잡아 둠: Cloudflare는 들어오는 소식이 70~140초 없으면 방을 메모리에서 내리는데(Durable Object
   *  lifecycle 문서), 그러면 메모리에만 있는 메시지 보관함이 사라져 3분 안에 돌아와도 이어 가지 못함 (둘 다 다른 앱에 간 경우 등).
   *  연결이 하나도 없을 때는 타이머만으로는 안 붙잡혀서(실서버에서 100초 뒤 내려감) ctx.waitUntil에 넘김 — wrangler.toml의
   *  durable_object_io_tasks_prevent_eviction. 한 번의 기다림은 시작 뒤 15분까지만 막아 주므로 매번 새로 이음 (다음 것을 건 뒤에 앞의 것을 끝냄) */
  tickSoon() {
    if (this.timer || !this.room.live()) return;   // 거절한 연결(없는 방·찬 방 등)만 왔으면 켜지 않음
    let done = null;
    const wait = new Promise((r) => { done = r; });
    try { this.ctx.waitUntil(wait); } catch (e) { /* waitUntil이 없는 곳(시험용 가짜 환경 등) */ }
    this.timer = setTimeout(() => {
      this.timer = 0;
      try { this.room.tick(); } catch (e) { console.error('tick', e); }
      this.tickSoon();
      done();
    }, 2000);
  }

  async alarm() { this.room.tick(); }
}

/* 랭킹전 저장소 — 온 세상에 하나('league'). SQLite에 계정·도장·대회 표·우승 기록을 둠.
 *  한 요청의 DB 일은 await 없이 끝나므로 다른 요청과 섞이지 않음 (league.js 머리말) */
export class LeagueObject {
  constructor(ctx, env) {
    const sql = ctx.storage.sql;
    this.league = new League({
      now: () => Date.now(),
      adminKey: env.ADMIN_KEY || '',   // npx wrangler secret put ADMIN_KEY 로 넣으면 관리 도구(tools/admin.js)를 쓸 수 있음
      db: {
        exec: (s) => { sql.exec(s); },
        all: (s, ...p) => sql.exec(s, ...p).toArray(),
        one: (s, ...p) => sql.exec(s, ...p).toArray()[0] || null,
        run: (s, ...p) => { sql.exec(s, ...p).toArray(); },
        tx: (fn) => ctx.storage.transactionSync(fn),
      },
    });
  }

  async fetch(req) {
    const action = new URL(req.url).pathname.slice(1);
    let body = null;
    try { body = JSON.parse(await req.text()); } catch (e) { /* 아래 handle이 '요청이 잘못됐습니다'로 답함 */ }
    const r = await this.league.handle(action, body, { ip: req.headers.get('x-ip') || '' });
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
}
