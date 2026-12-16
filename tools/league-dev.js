/*
 * 내 컴퓨터 시험용 랭킹전 서버 — server/league.js의 규칙을 Node에 들어 있는 SQLite(node:sqlite)로 돌림 (의존성 없음, Node 22.13 이상)
 *  tools/serve.js가 같은 포트에 붙임: POST http://localhost:5317/api/<이름>
 *  저장소는 메모리라 serve.js를 끄면 사라짐 — 남겨 두려면 LEAGUE_DB=파일경로 (git에 넣지 말 것)
 *  관리 도구 시험: ADMIN_KEY=아무말 로 serve.js를 띄우면 tools/admin.js --local 로 씀
 *  시험용 주소 (요청에 머리글 x-relay-test: 1 이 있어야 함 — 다른 웹사이트가 몰래 부르지 못하게):
 *              /__league/clock?add=ms   서버 시계를 ms만큼 앞으로 (대회 최소 시간·주 바뀜을 기다리지 않고 시험)
 */
const path = require('path'), { pathToFileURL } = require('url');
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const BODY_MAX = 8192;

/* SQLite 하나를 league.js가 쓰는 모양으로 — exec / all / one / run / tx */
function nodeDb(file) {
  const { DatabaseSync } = require('node:sqlite');
  const sql = new DatabaseSync(file || ':memory:');
  return {
    sql,
    exec: (s) => sql.exec(s),
    all: (s, ...p) => sql.prepare(s).all(...p),
    one: (s, ...p) => sql.prepare(s).get(...p) || null,
    run: (s, ...p) => { sql.prepare(s).run(...p); },
    tx: (fn) => {
      sql.exec('BEGIN');
      try { const r = fn(); sql.exec('COMMIT'); return r; } catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
  };
}

async function attachLeague(opts = {}) {
  const mod = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'league.js')).href);
  const db = nodeDb(opts.file || process.env.LEAGUE_DB);
  let shift = 0;
  const now = opts.now || (() => Date.now() + shift);
  const league = new mod.League({ db, now, adminKey: opts.adminKey !== undefined ? opts.adminKey : process.env.ADMIN_KEY || '' });
  return {
    mod, db, league,
    clock(ms) { shift += ms; },
    /* 처리했으면 true (본문은 나중에 읽어 답함) */
    handle(req, res) {
      const u = new URL(req.url, 'http://x');
      if (u.pathname.startsWith('/__league/')) {
        if (req.headers['x-relay-test'] !== '1') { res.writeHead(403); res.end(); return true; }
        if (u.pathname === '/__league/clock') shift += Number(u.searchParams.get('add')) || 0;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ shift }));
        return true;
      }
      if (!u.pathname.startsWith('/api/')) return false;
      const origin = req.headers.origin;
      const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
      if (origin) {
        if (!LOCAL.test(origin)) { res.writeHead(403); res.end(); return true; }
        Object.assign(head, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, Object.assign({ 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' }, head));
        res.end();
        return true;
      }
      const m = u.pathname.match(/^\/api\/([a-z-]{2,20})$/);
      if (!m || req.method !== 'POST') { res.writeHead(404, head); res.end(JSON.stringify({ error: 'none', msg: '없는 요청입니다' })); return true; }
      const parts = [];
      let n = 0, big = false;
      req.on('data', (c) => {   // 바이트로 셈 (Cloudflare worker.js의 readBody와 같게)
        if (big) return;
        n += c.length;
        if (n > BODY_MAX) { big = true; res.writeHead(413, head); res.end(JSON.stringify({ error: 'bad', msg: '요청이 너무 깁니다' })); return; }
        parts.push(c);
      });
      req.on('end', async () => {
        if (big) return;
        let body = null;
        try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (e) { /* handle이 거절 */ }
        const r = await league.handle(m[1], body, { ip: req.socket.remoteAddress || '' });
        res.writeHead(r.status, head);
        res.end(JSON.stringify(r.body));
      });
      return true;
    },
  };
}

module.exports = { attachLeague, nodeDb };
