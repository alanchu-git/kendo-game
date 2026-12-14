/*
 * 온라인 대전 중계 서버 — Cloudflare Workers + Durable Objects
 *  wss://<주소>/room/<방 코드>?role=host|guest&token=…&v=1&resume=0|1&r=…
 *  방 코드마다 Durable Object 하나(RoomObject)가 두 사람의 연결을 맡음. 방 규칙은 room.js
 *  올리기: server 폴더에서 npx wrangler deploy (README '중계 서버 올리기')
 */
import { Room } from './room.js';

const ALLOW = [/^https:\/\/alanchu-git\.github\.io$/, /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];   // 이 게임 페이지에서만
const CODE = /^\/room\/([ACDEFHJKLMNPQRTUVWXY34679]{4})$/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('kendo relay\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const m = url.pathname.match(CODE);
    if (!m) return new Response('not found\n', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only\n', { status: 426 });
    if (!ALLOW.some((re) => re.test(req.headers.get('Origin') || ''))) return new Response('forbidden\n', { status: 403 });
    // 방을 처음 만들 때 동북아시아(한국·일본) 쪽 데이터센터에 두어 가깝게 — 힌트는 처음 만들 때만 쓰임.
    //  'apac-ne'는 2026-06-19에 생긴 값 (Cloudflare 변경 기록). 혹시 이 값을 모르는 곳이면 아시아·태평양 전체('apac')로
    const id = env.ROOMS.idFromName(m[1]);
    let stub;
    try { stub = env.ROOMS.get(id, { locationHint: 'apac-ne' }); } catch (e) { stub = env.ROOMS.get(id, { locationHint: 'apac' }); }
    return stub.fetch(req);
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
