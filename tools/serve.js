/* 시험용 정적 파일 서버 + 온라인 대전 중계 서버 (의존성 없음) — node tools/serve.js [포트]  →  http://localhost:5317
 *  중계는 tools/relay-dev.js (ws://localhost:5317/room/<방 코드>) — 내 컴퓨터 페이지는 이 중계를 씀 */
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const port = +process.argv[2] || 5317;
let relay = null;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };
const server = http.createServer((req, res) => {
  if (relay && relay.handle(req, res)) return;
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});
// 중계가 준비된 뒤에 엶 — 시작 글이 뜬 뒤 바로 붙어도 거절되지 않게 (중계를 못 띄우면 정적 파일만)
require('./relay-dev').attachRelay(server)
  .then((r) => { relay = r; }, (e) => console.error('중계 서버를 못 띄움 — 정적 파일만 엶:', e))
  .then(() => server.listen(port, '127.0.0.1', () => console.log('serving ' + root + ' on http://localhost:' + port + (relay ? ' (+ relay ws://localhost:' + port + '/room/…)' : ''))));
