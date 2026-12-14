/*
 * 내 컴퓨터 시험용 중계 서버 — server/room.js의 방 규칙을 그대로 씀 (의존성 없음, WebSocket을 직접 처리)
 *  tools/serve.js가 같은 포트에 붙임: ws://localhost:5317/room/<방 코드>
 *  시험용 주소 (요청에 머리글 x-relay-test: 1 이 있어야 함 — 다른 웹사이트가 몰래 부르지 못하게):
 *              /__relay/kill?room=CODE&role=host|guest  그 연결을 인사 없이 갑자기 끊음 (인터넷이 끊긴 것처럼)
 *              /__relay/freeze?room=CODE&role=host|guest 서버가 그 연결에 더는 답하지 않음 (끊김 알림 없이 연결이 죽은 것처럼)
 *              /__relay/state?room=CODE                    방 상태
 */
const crypto = require('crypto'), path = require('path'), { pathToFileURL } = require('url');
const CODE = /^\/room\/([ACDEFHJKLMNPQRTUVWXY34679]{4})$/;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;   // 이 컴퓨터의 페이지에서 온 연결만 (Origin 없는 Node 시험도 받음)

async function attachRelay(server, opts = {}) {
  const { Room } = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'room.js')).href);
  const rooms = new Map();
  const roomFor = (code) => {
    let r = rooms.get(code);
    if (!r) {
      let t = null;
      r = new Room({
        now: () => Date.now(),
        rateMax: opts.rateMax,
        save: () => {},                // 이 서버는 꺼지지 않는 한 기억함
        alarm: (at) => { clearTimeout(t); if (at) { t = setTimeout(() => r.tick(), Math.max(0, at - Date.now())); t.unref(); } },
      });
      rooms.set(code, r);
    }
    return r;
  };
  const iv = setInterval(() => { for (const [code, r] of rooms) { r.tick(); if (r.empty()) rooms.delete(code); } }, 2000);
  iv.unref();
  const api = { rooms, muteNext: null };   // muteNext {code, role}: 그 다음 연결은 서버가 받아 자리는 만들지만 답을 못 보내고 끊김 (시험용)

  server.on('upgrade', (req, socket) => {
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(CODE), key = req.headers['sec-websocket-key'];
    if (!m || !key || (req.headers.origin && !LOCAL.test(req.headers.origin))) { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    const room = roomFor(m[1]), params = Object.fromEntries(u.searchParams);
    const ws = wrap(socket, (text) => { try { room.message(ws, text); } catch (e) { console.error('relay message', e); } }, () => room.closed(ws));
    const mute = api.muteNext;
    if (mute && mute.code === m[1] && mute.role === params.role) { api.muteNext = null; ws.freeze(); setTimeout(() => ws.kill(), 50); }
    room.connect(ws, params);
  });

  return Object.assign(api, {
    /* 시험용 주소 — 처리했으면 true */
    handle(req, res) {
      const u = new URL(req.url, 'http://x');
      if (!u.pathname.startsWith('/__relay/')) return false;
      if (req.headers['x-relay-test'] !== '1') { res.writeHead(403); res.end(); return true; }   // 다른 사이트는 이 머리글을 붙일 수 없음(CORS)
      const r = rooms.get(u.searchParams.get('room') || '');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (u.pathname === '/__relay/kill' || u.pathname === '/__relay/freeze') {
        const s = r && r.slots[u.searchParams.get('role')], ws = s && s.ws;
        if (ws) { if (u.pathname === '/__relay/kill') ws.kill(); else ws.freeze(); }
        res.end(JSON.stringify({ done: !!ws }));
      } else {
        const slot = (s) => s && { present: s.present, visible: s.visible, connected: !!s.ws, recv: s.recv, buf: s.buf.length, awayAt: s.awayAt };
        res.end(JSON.stringify(r ? { opened: r.opened, host: slot(r.slots.host), guest: slot(r.slots.guest) } : null));
      }
      return true;
    },
    close() { clearInterval(iv); for (const r of rooms.values()) r.finish('gone'); },
  });
}

/* 소켓 하나를 WebSocket처럼 — 글 메시지만 (브라우저는 작은 메시지를 나누지 않고 보냄) */
function wrap(socket, onText, onClose) {
  let buf = Buffer.alloc(0), closed = false, frozen = false, deaf = false;
  const frame = (op, payload) => {
    const n = payload.length;
    let head;
    if (n < 126) head = Buffer.from([0x80 | op, n]);
    else if (n < 65536) head = Buffer.from([0x80 | op, 126, n >> 8, n & 255]);
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    return Buffer.concat([head, payload]);
  };
  const end = () => {
    if (closed) return;
    closed = true;
    socket.end();
    setTimeout(() => socket.destroy(), 200).unref();
    onClose();
  };
  const ws = {
    send(text) { if (!closed && !frozen) socket.write(frame(1, Buffer.from(text))); },
    close(code = 1000, reason = '') {
      if (closed) return;
      const p = Buffer.alloc(2 + Buffer.byteLength(reason));
      p.writeUInt16BE(code, 0);
      p.write(reason, 2);
      socket.write(frame(8, p));
      end();
    },
    kill() { if (closed) return; closed = true; socket.destroy(); onClose(); },   // 인사 없이 끊김
    freeze() { frozen = true; },                                                  // 받지도 보내지도 않음 — 서버는 STALE 뒤 자리 비움으로 봄
    deaf() { deaf = true; },                                                      // 받기만 못 함 — 그 기기→서버 쪽만 끊긴 것처럼 (시험용)
  };
  socket.on('data', (d) => {
    if (frozen || deaf) return;
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2 && !closed) {
      const op = buf[0] & 15, masked = buf[1] & 128;
      let n = buf[1] & 127, off = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); off = 4; }
      else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (n > 65536) { ws.kill(); return; }   // 방 규칙의 한도(4KB)보다 훨씬 큼 — 다 모으기 전에 끊음
      const start = off + (masked ? 4 : 0);
      if (buf.length < start + n) return;
      const payload = Buffer.from(buf.subarray(start, start + n));
      if (masked) for (let i = 0; i < n; i++) payload[i] ^= buf[off + (i & 3)];
      buf = buf.subarray(start + n);
      if (op === 1) onText(payload.toString('utf8'));
      else if (op === 8) { socket.write(frame(8, payload.subarray(0, 2))); end(); }
      else if (op === 9) socket.write(frame(10, payload));
    }
  });
  socket.on('close', end);
  socket.on('error', end);
  return ws;
}

module.exports = { attachRelay };
