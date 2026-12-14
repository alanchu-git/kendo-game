/*
 * 온라인 대전 중계 방 — 방장(host)과 참가자(guest) 두 자리. 한쪽이 보낸 메시지를 다른 쪽에 건넴
 *  - Cloudflare Durable Object(server/worker.js)와 내 컴퓨터 시험 서버(tools/relay-dev.js)가 같이 씀 — 여기에는 둘 다 쓰는 규칙만
 *  - 메시지마다 번호(s)가 붙어 옴. 상대가 받았다고 알릴 때({$:'a'})까지 보관했다가, 다시 이으면 못 받은 것부터 다시 보냄
 *  - 자리 비움: 연결이 끊기거나, 화면을 내렸다고 알리거나({$:'hb', v:0}), 소식이 STALE 동안 없을 때
 *    이어진 뒤에는 GRACE_OPEN, 이어지기 전(방장이 친구를 기다릴 때)에는 GRACE_WAIT 동안 자리를 남겨 둠
 *  - 아무도 들어오지 않은 방은 WAIT_MAX 뒤 닫음 (켜 두고 잊은 방이 서버 시간을 쓰지 않게)
 *
 * 받는 것: {s, m} 건넬 메시지 · {$:'hb', v} 살아 있음(v 0이면 화면 내림) · {$:'a', r} 상대 메시지를 r번까지 받음 · {$:'leave'} 나감
 * 보내는 것: {$:'hi', got, opened, away} 붙음(got = 이 사람에게서 받은 마지막 번호, away = 상대가 지금 자리를 비웠는지 — 끊긴 사이 놓친 away·back 대신)
 *           {$:'open'} 둘이 이어짐 · {$:'wait', away} 아직 못 이어짐 (away = 방장이 자리를 비움, 아니면 참가자가 화면을 내린 채 붙음)
 *           {$:'hb'} 살아 있음에 대한 답 (휴대폰이 와이파이↔데이터를 바꾸면 연결이 조용히 죽어, 답이 안 오는 것으로 알아챔)
 *           {$:'away'}/{$:'back'} 상대가 자리 비움/돌아옴 · {$:'a', r} 네 메시지를 r번까지 받음
 *           {$:'gone'} 방이 닫힘 · {$:'none'} 없는 방 · {$:'full'} 찬 방 · {$:'taken'} 이미 쓰는 코드 · {$:'bad'} 약속이 다름
 */
export const RELAY_PROTO = 1;
export const GRACE_OPEN = 3 * 60e3;
export const GRACE_WAIT = 10 * 60e3;
export const WAIT_MAX = 30 * 60e3;
export const STALE = 8e3;      // 이만큼 소식(2초마다 hb)이 없으면 자리 비움
const BUF_MAX = 8000;           // 상대가 아직 못 받은 메시지 보관 한도 (보통 1초에 35개쯤)
const MSG_MAX = 4096;           // 메시지 하나 크기 한도(글자)
const RATE_MAX = 600;           // 2초에 이만큼 넘게 보내면 방을 닫음
const TOKEN = /^[A-Za-z0-9]{12,40}$/;
const ROLES = ['host', 'guest'];
const seqOf = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : -1);   // 메시지 번호 — 이상한 값은 -1

export class Room {
  constructor(io) {
    this.io = io;               // { now(), save(state|null), alarm(time|0), rateMax? } — 서버마다 다름
    this.rateMax = io.rateMax || RATE_MAX;
    this.slots = { host: null, guest: null };
    this.opened = false;
    this.born = 0;              // 방을 연 때
    this.evicted = [];          // 이어지기 전에 자리를 새 참가자에게 넘겨준 옛 참가자 표 (최근 8개)
    this.byeWs = new WeakSet(); // 나가려고 잠깐 붙은 연결 (bye=1) — 돌아온 것으로 치지 않음
  }

  /* 서버가 다시 켜졌을 때 남겨 둔 자리를 되살림. 이어졌던 방은 메시지 보관함이 사라져 이어 받을 수 없으니 닫음 */
  restore(saved) {
    if (!saved || typeof saved !== 'object') return;
    if (saved.opened) { this.io.save(null); this.io.alarm(0); return; }
    const now = this.io.now();
    if (Array.isArray(saved.ev)) this.evicted = saved.ev.filter((t) => TOKEN.test(t)).slice(-8);
    for (const r of ROLES) {
      const s = saved[r];
      if (s && TOKEN.test(s.token)) this.slots[r] = this.newSlot(s.token, s.awayAt || now);
    }
    this.born = Number(saved.born) || now;
    this.persist();
  }

  newSlot(token, awayAt = 0) {
    return { token, ws: null, visible: true, present: false, seen: 0, awayAt, recv: 0, buf: [], rate: 0, rateT: 0 };
  }
  other(r) { return r === 'host' ? 'guest' : 'host'; }
  roleOf(ws) { return ROLES.find((r) => this.slots[r] && this.slots[r].ws === ws) || null; }
  hasSockets() { return ROLES.some((r) => this.slots[r] && this.slots[r].ws); }
  empty() { return !this.slots.host && !this.slots.guest; }
  /* 메모리에 붙잡아 둘 방인지 — 연결이 있거나, 이어진 방이 돌아올 사람을 기다리는 중 (메시지 보관함은 메모리에만 있음. 기다리는 방은 저장한 자리 정보로 충분) */
  live() { return this.hasSockets() || (this.opened && !this.empty()); }
  tell(s, type, extra) { if (s && s.ws) s.ws.send(JSON.stringify(Object.assign({ $: type }, extra))); }
  reject(ws, why) { ws.send(JSON.stringify({ $: why })); ws.close(1000, why); }

  /* 새 연결 — p: role, token, v(약속 번호), resume('1'이면 다시 잇기), r(상대 메시지를 받은 마지막 번호), h('1'이면 화면을 내린 채 붙음) */
  connect(ws, p) {
    const role = p.role, token = String(p.token || ''), resume = p.resume === '1', bye = p.bye === '1';
    if (!ROLES.includes(role) || !TOKEN.test(token) || String(p.v) !== String(RELAY_PROTO)) { this.reject(ws, 'bad'); return; }
    // 자리를 새 참가자에게 넘겨준 옛 참가자는 같은 표로 다시 와도(첫 인사를 못 받아 다시 시도하는 중이어도) 못 들어옴
    if (role === 'guest' && this.evicted.includes(token)) { this.reject(ws, 'full'); return; }
    let me = this.slots[role];
    if (bye) {
      // 다시 잇는 중에 나간 사람이 나감을 알리려고 잠깐 붙음 — 돌아온 것으로 치지 않아 이어지지 않은 방을 열지 않음.
      //  인사(hi)로 서버가 받은 번호만 알려 주고, 못 보낸 메시지(나감 인사 포함)와 leave를 기다림
      if (!me || me.token !== token) { this.reject(ws, 'gone'); return; }
      if (me.ws && me.ws !== ws) { const old = me.ws; me.ws = null; old.close(4000, 'replaced'); }
      me.ws = ws;
      this.byeWs.add(ws);
      this.setPresent(role, false);   // 조용히 죽은 옛 연결 때문에 아직 '있음'으로 남아 있었어도 바로 비움 — 그사이 상대가 돌아와도 방이 열리지 않음
      ws.send(JSON.stringify({ $: 'hi', got: me.recv, opened: this.opened, away: false }));
      return;
    }
    if (me && me.token !== token && role === 'guest' && !this.opened && !resume && (!me.ws || this.io.now() - me.seen > STALE)) {
      // 이어지기 전에 연결이 끊긴 참가자(창이 꺼졌거나 다시 들어오는 중, 소식이 끊김)는 새로 온 사람에게 자리를 넘김.
      //  화면만 내린 채 응답하는 참가자(메신저에 잠깐 감)는 자리를 지킴
      if (me.ws) { const old = me.ws; me.ws = null; this.tell({ ws: old }, 'gone'); old.close(1000, 'gone'); }
      this.evicted.push(me.token);
      if (this.evicted.length > 8) this.evicted.shift();
      me = this.slots.guest = null;
    }
    if (me) {
      if (me.token !== token) { this.reject(ws, role === 'host' ? 'taken' : 'full'); return; }
      if (me.ws && me.ws !== ws) { const old = me.ws; me.ws = null; old.close(4000, 'replaced'); }   // 같은 사람이 다시 이음
    } else {
      if (resume) { this.reject(ws, 'gone'); return; }                     // 자리가 이미 없어짐 (오래 비웠거나 서버가 다시 켜짐)
      if (role === 'guest' && !this.slots.host) { this.reject(ws, 'none'); return; }
      if (this.empty()) this.born = this.io.now();
      me = this.slots[role] = this.newSlot(token, this.io.now());   // 화면을 내린 채 붙어도 자리를 만든 때부터 셈
    }
    me.ws = ws;
    me.seen = this.io.now();
    me.visible = p.h !== '1';
    const o = this.slots[this.other(role)];
    const r = Math.max(0, parseInt(p.r, 10) || 0);
    if (o && o.buf.length && o.buf[0].s > r + 1) { this.finish('gone'); return; }   // 못 받은 메시지를 이미 버림 — 이어 받을 수 없음
    ws.send(JSON.stringify({ $: 'hi', got: me.recv, opened: this.opened, away: !!(o && !o.present) }));
    if (o) for (const e of o.buf) if (e.s > r) ws.send(e.t);
    this.setPresent(role, true);
    if (!this.opened && role === 'guest') this.tell(me, 'wait', { away: !!(o && !o.present) });   // 방장이 자리를 비운 사이에 들어옴(away) 또는 화면을 내린 채 들어옴 — 둘 다 있게 되면 open
    this.persist();
  }

  /* 자리에 있음/비움이 바뀜 — 이어지기 전이면 둘 다 있을 때 open, 이어진 뒤면 상대에게 알림 */
  setPresent(role, want) {
    const s = this.slots[role];
    if (!s) return;
    const p = !!(want && s.ws && s.visible);
    if (s.present === p) return;
    s.present = p;
    s.awayAt = p ? 0 : this.io.now();
    const { host, guest } = this.slots;
    if (this.opened) this.tell(this.slots[this.other(role)], p ? 'back' : 'away');
    else if (host && guest && host.present && guest.present) {
      this.opened = true;
      this.tell(host, 'open');
      this.tell(guest, 'open');
    } else if (!p && role === 'host') this.tell(guest, 'wait', { away: true });
    this.persist();
  }

  message(ws, text) {
    const role = this.roleOf(ws);
    if (!role) return;
    const me = this.slots[role], o = this.slots[this.other(role)], now = this.io.now();
    if (now - me.rateT > 2000) { me.rateT = now; me.rate = 0; }
    if (++me.rate > this.rateMax || typeof text !== 'string' || text.length > MSG_MAX) { this.finish('gone'); return; }
    let x;
    try { x = JSON.parse(text); } catch (e) { return; }
    if (!x || typeof x !== 'object') return;
    me.seen = now;
    if (x.$ !== undefined) {
      if (x.$ === 'hb') { me.visible = x.v !== 0; if (!this.byeWs.has(ws)) this.setPresent(role, true); this.tell(me, 'hb', { n: seqOf(x.n) }); }   // 받은 hb 번호를 돌려줌 — 나→서버 쪽이 살아 있다는 확인
      else if (x.$ === 'a') {                       // 상대 메시지를 r번까지 받음 — 상대가 실제로 보낸 번호 안에서만
        const r = seqOf(x.r);
        if (o && r >= 0 && r <= o.recv) while (o.buf.length && o.buf[0].s <= r) o.buf.shift();
      }
      else if (x.$ === 'leave') {
        ws.send(JSON.stringify({ $: 'left' }));      // 나감을 받았다는 답 — 이 답이 없으면 나가는 쪽이 잠깐 다시 붙어 한 번 더 알림
        if (!this.opened && role === 'guest') { this.slots.guest = null; ws.close(1000, 'bye'); this.persist(); }   // 기다리던 참가자만 빠짐
        else this.finish('gone');
      }
      return;
    }
    if (!me.present && !this.byeWs.has(ws)) this.setPresent(role, true);   // 소식이 끊겼다가 다시 옴 (화면을 내린 상태면 그대로 비움)
    if (x.s !== me.recv + 1) return;                // 이미 받은 것(다시 이으며 다시 보낸 것)은 버림
    me.recv = x.s;
    me.buf.push({ s: x.s, t: text });
    if (me.buf.length > BUF_MAX) me.buf.shift();
    if (o && o.ws) o.ws.send(text);
    if (x.s % 30 === 0) this.tell(me, 'a', { r: me.recv });
  }

  closed(ws) {
    const role = this.roleOf(ws);
    if (!role) return;
    this.slots[role].ws = null;
    this.setPresent(role, false);
    this.persist();
  }

  /* 2초마다(그리고 알람으로) — 소식이 끊긴 자리는 비움으로, 너무 오래 비운 자리는 정리 */
  tick() {
    const now = this.io.now();
    if (!this.opened && !this.empty() && now - this.born > WAIT_MAX) { this.finish('gone'); return; }
    for (const r of ROLES) {
      const s = this.slots[r];
      if (!s) continue;
      if (s.present && now - s.seen > STALE) this.setPresent(r, false);
      if (!s.present && now - s.awayAt > (this.opened ? GRACE_OPEN : GRACE_WAIT)) this.expire(r);
    }
  }
  expire(role) {
    if (this.opened || role === 'host') { this.finish('gone'); return; }
    const s = this.slots.guest;                     // 방장을 기다리던 참가자만 빠짐 — 방장은 계속 기다림
    this.slots.guest = null;
    if (s.ws) { this.tell(s, 'gone'); s.ws.close(1000, 'gone'); }
    this.persist();
  }
  /* 방을 닫음 — 남은 사람에게 알리고 끊음 */
  finish(why) {
    const list = ROLES.map((r) => this.slots[r]).filter(Boolean);
    this.slots = { host: null, guest: null };
    this.opened = false;
    for (const s of list) if (s.ws) { this.tell(s, why); s.ws.close(1000, why); }
    this.persist();
  }

  /* 서버가 잠들었다 깨어나도 알 수 있게 자리 정보만 저장하고, 가장 이른 정리 시각에 알람 */
  persist() {
    if (this.empty()) { this.io.save(null); this.io.alarm(0); return; }
    const state = { opened: this.opened, born: this.born }, grace = this.opened ? GRACE_OPEN : GRACE_WAIT;
    if (this.evicted.length) state.ev = this.evicted;
    let due = this.opened ? 0 : this.born + WAIT_MAX;
    for (const r of ROLES) {
      const s = this.slots[r];
      if (!s) continue;
      state[r] = { token: s.token, awayAt: s.present ? 0 : s.awayAt };
      if (!s.present && (!due || s.awayAt + grace < due)) due = s.awayAt + grace;
    }
    this.io.save(state);
    this.io.alarm(due ? due + 1000 : 0);
  }
}
