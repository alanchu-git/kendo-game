#!/usr/bin/env node
/*
 * 랭킹전 관리 도구 — 이상한 기록 지우기, 막기, 이름 고치기, 겹친 도장 합치기
 *  서버에 관리자 열쇠(ADMIN_KEY)를 넣어 둔 뒤에만 됨 (README '랭킹전 관리')
 *    cd server && npx wrangler secret put ADMIN_KEY      ← 열쇠를 정해 넣음 (사용자가 직접)
 *  열쇠는 명령줄 대신 환경 변수로 넘김 (명령 기록에 남지 않게)
 *    PowerShell:  $env:ADMIN_KEY = '열쇠'; node tools/admin.js find q=홍길동
 *    bash:        ADMIN_KEY='열쇠' node tools/admin.js find q=홍길동
 *  내 컴퓨터 서버(tools/serve.js를 ADMIN_KEY와 함께 띄운 것)에 하려면 --local
 *
 * 할 일 (이름=값)
 *   find q=…                          아이디·이름 일부로 사람 찾기
 *   user id=…                         한 사람과 최근 기록 50개 (우승·온라인 승리, 주 번호 week 포함) · 최근 온라인 대전 50개
 *   ban id=… · unban id=…             막기(랭킹에서 숨기고 앞으로 기록 안 함) · 풀기
 *   wipe id=… [week=…]                우승·온라인 승리 기록 지우기 (week가 없으면 전부) — 우승 수·단을 다시 셈
 *   rename id=… name=…                선수 이름 고치기
 *   dojos [sido=… sigungu=… q=…]      도장 목록 (선수 수 n)
 *   dojo-rename id=… name=…           도장 이름 고치기
 *   dojo-merge from=… to=…            겹친 도장 합치기 (from 선수를 to로 옮기고 from을 지움)
 *   dojo-delete id=…                  도장 지우기 (선수는 무소속)
 */
'use strict';
const PROD = 'https://kendo-relay.kendo-relay.workers.dev';
const args = process.argv.slice(2);
const local = args.includes('--local');
const urlArg = args.find((a) => a.startsWith('--url='));
const rest = args.filter((a) => !a.startsWith('--'));
const op = rest[0];
if (!op) {
  console.log(require('fs').readFileSync(__filename, 'utf8').split('\n').slice(2, 21).map((l) => l.replace(/^ \*\/?/, '')).join('\n'));
  process.exit(1);
}
const key = process.env.ADMIN_KEY || '';
if (!key) { console.error('ADMIN_KEY 환경 변수에 관리자 열쇠를 넣어 주세요 (위 설명)'); process.exit(1); }
const body = { key, op };
for (const kv of rest.slice(1)) {
  const i = kv.indexOf('=');
  if (i < 1) { console.error('이름=값 모양으로 넣어 주세요: ' + kv); process.exit(1); }
  const k = kv.slice(0, i), v = kv.slice(i + 1);
  body[k] = /^-?\d+$/.test(v) && !['q', 'name', 'sido', 'sigungu'].includes(k) ? Number(v) : v;
}
const base = urlArg ? urlArg.slice(6).replace(/\/+$/, '') : local ? 'http://localhost:5317' : PROD;
// 시각(ms)은 한국 시간으로 바꿔 보여 줌
const KST = 9 * 3600e3;
const when = (ms) => new Date(ms + KST).toISOString().replace('T', ' ').slice(0, 16);
const pretty = (v) => JSON.stringify(v, (k, x) => (['at', 'created', 'ended', 'dojo_at', 'dojoNext'].includes(k) && typeof x === 'number' && x > 1e12 ? when(x) : x), 2);

fetch(base + '/api/admin', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body) })
  .then(async (r) => {
    const out = await r.json().catch(() => ({ error: 'http', msg: String(r.status) }));
    if (!r.ok) { console.error(`실패 (${r.status}) — ${out.msg || out.error}`); process.exitCode = 1; return; }
    console.log(pretty(out));
  }, (e) => { console.error('서버에 연결하지 못했습니다 — ' + base + ' (' + e.message + ')'); process.exitCode = 1; });
