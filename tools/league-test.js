/*
 * 랭킹전 시험 — node tools/sim.js league 가 부름 (게임 스크립트를 불러 둔 뒤)
 *  1 서버 규칙 (server/league.js를 바로 부름, 서버 시계는 마음대로)
 *    주 번호·단 계산·게임과 같은 값 · 가입 규칙(아이디·이름·도장·욕설·예약어·같은 도장 이름) · 비밀번호 잠금·접속 횟수 제한 · 로그인 기기 수
 *    · 내 정보 바꾸기(도장 30일) · 비밀번호 바꾸기·찾기 · 대회 표(너무 빠름·하루 지남·두 번 보냄·새 대회·자세 바꿈·탈락) · 253번 우승 → 8단
 *    · 순위(점수 → 개인전 우승 → 먼저 닿은 사람) · 지난 주는 그때 이름 · 100위 밖 내 순위 · 계정 지우기 · 관리 일 · 비밀 값을 그대로 저장하지 않음
 *  1-2 온라인 대전 — 같은 열쇠로 두 사람이 알린 결과가 맞으면 이긴 사람에게 1점 · 맞지 않음 · 셋째 사람 · 하루 10점 · 같은 상대 5번
 *    · 한 시간 넘음 · 막힌 계정 · 한 시간 60개 · 계정을 지운 상대 · 치우기 · 옛 점수를 새 점수로(저장소 판 번호)
 *  2 HTTP — 내 컴퓨터 서버(tools/league-dev.js)의 주소 막기·OPTIONS·없는 요청·너무 긴 본문
 *  3 Cloudflare 쪽(server/worker.js) — 가짜 Durable Object(Node SQLite)로 이어 같은 흐름이 도는지
 *  4 게임 화면 — 로그인 화면 → 계정 만들기(도장 새로 넣기) → 복구 코드 → 대회 → 우승 기록·승단 → 랭킹 → 내 정보(이름·도장·자세·비밀번호)
 *    → 온라인 대전 결과 알리기(상대 기기는 API로 흉내) → 로그아웃·로그인 → 인터넷이 끊겼던 우승 다시 보내기 → 로그인 풀림 → 비밀번호 찾기 → 계정 지우기 → 손님
 */
const path = require('path'), http = require('http'), crypto = require('crypto'), vm = require('vm');
const { pathToFileURL } = require('url');
const { attachLeague } = require('./league-dev');

const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); return ok; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, what) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('시간 넘김 — ' + what); await sleep(5); } };
const pwOf = (s) => crypto.createHash('sha256').update('pw:' + s).digest('hex');   // 기기가 섞어 보내는 64자리 대신
const H = 3600e3, D = 864e5;
let ipN = 0;
const freshIp = () => `10.${(++ipN >> 16) & 255}.${(ipN >> 8) & 255}.${ipN & 255}`;

/* ── 1 서버 규칙 ── */
async function rules() {
  let now = Date.UTC(2026, 11, 14, 3, 0, 0);   // 2026-12-14(월) 12:00 한국 시간
  const L = await attachLeague({ now: () => now, adminKey: 'test-admin-key', file: ':memory:' });
  const { mod, league, db } = L;
  const call = (action, body, ip) => league.handle(action, body, { ip: ip || freshIp() });
  const ok = async (action, body, what, ip) => {
    const r = await call(action, body, ip);
    if (!check(r.status === 200, `${what}: ${r.status} ${JSON.stringify(r.body)}`)) throw new Error(what);
    return r.body;
  };
  const bad = async (action, body, status, code, what, ip) => {
    const r = await call(action, body, ip);
    check(r.status === status && r.body.error === code, `${what}: ${r.status} ${r.body.error} (기대 ${status} ${code})`);
    return r.body;
  };
  const AREA = { sido: '서울', sigungu: '강남구' };
  const signup = (login, name, dojo, extra = {}, ip) => ok('signup', Object.assign({ login, pw: pwOf(login), name, dojo, stance: 'chudan' }, extra), `가입 ${login}`, ip);
  const win = async (token, mode = 'solo', what = '우승') => {
    const t = await ok('start', { token, mode, stance: 'chudan' }, what + ' 시작');
    now += 61e3;
    return ok('win', { token, ticket: t.ticket }, what);
  };

  // 주 번호 — 한국 시간 월요일 0시
  const mon = Date.UTC(2026, 11, 13, 15, 0, 0);   // 12-14(월) 0시 한국 시간
  check(mod.weekStart(mod.weekOf(mon)) === mon && mod.weekOf(mon - 1) === mod.weekOf(mon) - 1 && mod.weekOf(mon + 7 * D - 1) === mod.weekOf(mon), '주가 월요일 0시(한국)에 바뀜');
  for (let i = 0; i < 200; i++) {
    const t = Date.UTC(2020, 0, 1) + Math.floor(Math.random() * 3000) * D + Math.floor(Math.random() * D);
    const s = mod.weekStart(mod.weekOf(t)), k = new Date(s + 9 * H);
    if (!check(s <= t && t < s + 7 * D && k.getUTCDay() === 1 && k.getUTCHours() === 0, '주 시작이 월요일 0시가 아님 ' + t)) break;
  }
  // 단 — 1·4·8·16·32·64·128 (8단까지 253번)
  const danAt = { 0: 1, 1: 2, 4: 2, 5: 3, 12: 3, 13: 4, 28: 4, 29: 5, 60: 5, 61: 6, 124: 6, 125: 7, 252: 7, 253: 8, 999: 8 };
  for (const [n, d] of Object.entries(danAt)) check(mod.danOf(+n).dan === d, `우승 ${n}번 → ${mod.danOf(+n).dan}단 (기대 ${d}단)`);
  check(eq(mod.danOf(5), { dan: 3, have: 0, need: 8 }) && eq(mod.danOf(253), { dan: 8, have: 0, need: 0 }), '단 진행 표시');
  // 게임(js/league.js·js/regions.js)과 서버 값이 같은지
  const G = vm.runInThisContext('({ LG_DAN_NEED, LG_POINTS, REGIONS })');
  const R = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'regions.js')).href);
  check(eq(G.LG_DAN_NEED, mod.DAN_NEED) && eq(G.LG_POINTS, mod.POINTS), '게임과 서버의 단·점수 값이 다름');
  check(eq(G.REGIONS, R.REGIONS), 'js/regions.js와 server/regions.js가 다름');
  const nGu = R.REGIONS.reduce((s, [, l]) => s + l.length, 0);
  check(R.REGIONS.length === 16 && nGu === 230 && R.REGIONS.every(([, l]) => new Set(l).size === l.length), `시·도 ${R.REGIONS.length}개 · 시·군·구 ${nGu}개 (기대 16·230, 겹침 없음)`);

  // 가입
  const a = await signup('alpha_1', '홍길동', { sido: '서울', sigungu: '강남구', name: '  충무  검도관 ' });
  check(/^[A-Za-z0-9]{32}$/.test(a.token) && /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(a.recovery), '가입 답 모양');
  check(a.user.dan === 1 && a.user.danNeed === 1 && a.user.dojo && a.user.dojo.name === '충무 검도관' && a.user.dojoNext === 0 && a.user.stance === 'chudan', '가입한 사람 정보 ' + JSON.stringify(a.user));
  const row = db.one('SELECT * FROM users WHERE login = ?', 'alpha_1');
  check(row.pw !== pwOf('alpha_1') && /^[0-9a-f]{64}$/.test(row.pw) && row.rc !== a.recovery.replace(/-/g, '') && !db.one('SELECT 1 AS x FROM sessions WHERE hash = ?', a.token), '비밀번호·복구 코드·로그인 표를 그대로 저장함');
  const dojoId = a.user.dojo.id;
  const b = await signup('beta', '김철수', { sido: '서울', sigungu: '강남구', name: '충무검도관' });
  check(b.user.dojo.id === dojoId, '띄어쓰기만 다른 도장 이름이 다른 도장이 됨');
  const c = await signup('gamma', '홍길동', { sido: '서울', sigungu: '서초구', name: '충무검도관' });
  check(c.user.dojo.id !== dojoId, '다른 구의 같은 이름 도장이 같은 도장이 됨');
  await signup('delta', '홍길동', { none: true });
  await bad('signup', { login: 'Alpha_1', pw: pwOf('x'), name: '이몽룡', dojo: { none: true } }, 409, 'login-taken', '대문자만 다른 아이디');
  await bad('signup', { login: 'epsilon', pw: pwOf('x'), name: '홍 길동', dojo: { id: dojoId } }, 409, 'name-taken', '같은 도장 같은 이름(띄어쓰기만 다름)');
  await bad('signup', { login: 'epsilon', pw: pwOf('x'), name: '홍길동', dojo: { none: true } }, 409, 'name-taken', '무소속 같은 이름');
  for (const [login, code] of [['ab', 'login-format'], ['한글아이디', 'login-format'], ['abc-def', 'login-format'], ['a'.repeat(17), 'login-format']]) {
    await bad('signup', { login, pw: pwOf('x'), name: '이몽룡', dojo: { none: true } }, 400, code, '아이디 ' + login);
  }
  for (const [name, code] of [['가', 'name-format'], ['123', 'name-format'], ['ㄱㄴㄷ', 'name-format'], ['가나다라마바사아자', 'name-format'], ['홍길동!', 'name-format'],
    ['시발놈', 'name-bad'], ['개새끼1', 'name-bad'], ['F u c k', 'name-bad'], ['관리자', 'name-bad'], ['ad min', 'name-bad'], ['탈퇴한 선수', 'name-bad']]) {
    await bad('signup', { login: 'zeta_' + (++ipN % 1000), pw: pwOf('x'), name, dojo: { none: true } }, 400, code, '이름 ' + name);
  }
  await bad('signup', { login: 'eta1', pw: 'short', name: '이몽룡', dojo: { none: true } }, 400, 'bad', '섞지 않은 비밀번호');
  await bad('signup', { login: 'eta1', pw: pwOf('x'), name: '이몽룡', dojo: { sido: '서울', sigungu: '해운대구', name: '부산도장' } }, 400, 'region', '없는 지역');
  await bad('signup', { login: 'eta1', pw: pwOf('x'), name: '이몽룡', dojo: Object.assign({ name: '무소속' }, AREA) }, 400, 'dojo-bad', '도장 이름 무소속');
  await bad('signup', { login: 'eta1', pw: pwOf('x'), name: '이몽룡', dojo: Object.assign({ name: '가' }, AREA) }, 400, 'dojo-format', '한 글자 도장');
  await bad('signup', { login: 'eta1', pw: pwOf('x'), name: '이몽룡', dojo: { id: 99999 } }, 409, 'dojo-gone', '없는 도장 번호');
  check(!db.one('SELECT id FROM users WHERE login = ?', 'eta1'), '실패한 가입이 남음');
  const ip = freshIp();
  const [SIGN_MAX] = mod.RATE.signup, [LOGIN_MAX] = mod.RATE.login, [ADMIN_MAX] = mod.RATE.admin;
  for (let i = 0; i < SIGN_MAX; i++) await signup('rate' + i, '선수' + i, { none: true }, {}, ip);
  await bad('signup', { login: 'ratex', pw: pwOf('x'), name: '선수엑스', dojo: { none: true } }, 429, 'rate', '한 주소에서 한 시간에 너무 많이 가입', ip);
  now += 3600e3 + 1;
  await signup('ratey', '선수와이', { none: true }, {}, ip);   // 한 시간 뒤 다시 됨
  const dl = await ok('dojos', AREA, '도장 목록');
  check(dl.dojos.length === 1 && dl.dojos[0].name === '충무 검도관' && dl.dojos[0].n === 2, '도장 목록 ' + JSON.stringify(dl));
  await bad('dojos', { sido: '서울', sigungu: '없는구' }, 400, 'region', '없는 지역 도장 목록');

  // 로그인 — 10번 틀리면 15분 잠금
  await bad('login', { login: 'nobody', pw: pwOf('x') }, 401, 'auth', '없는 아이디');
  for (let i = 0; i < 9; i++) await bad('login', { login: 'beta', pw: pwOf('wrong') }, 401, 'auth', '틀린 비밀번호');
  await ok('login', { login: ' BETA ', pw: pwOf('beta') }, '9번 틀린 뒤 맞게 (대문자·빈칸 아이디)');
  for (let i = 0; i < 10; i++) await bad('login', { login: 'beta', pw: pwOf('wrong') }, 401, 'auth', '틀린 비밀번호');
  await bad('login', { login: 'beta', pw: pwOf('beta') }, 429, 'locked', '10번 틀린 뒤에는 맞아도 잠김');
  now += 15 * 60e3 + 1;
  await ok('login', { login: 'beta', pw: pwOf('beta') }, '15분 뒤 풀림');
  const lip = freshIp();
  for (let i = 0; i < LOGIN_MAX; i++) await call('login', { login: 'nobody', pw: pwOf('x') }, lip);
  await bad('login', { login: 'beta', pw: pwOf('beta') }, 429, 'rate', '한 주소에서 10분에 너무 많이 로그인', lip);
  // 로그인 기기는 10개까지 — 11번째에 가장 오래된 것이 풀림
  const toks = [];
  for (let i = 0; i < 11; i++) { toks.push((await ok('login', { login: 'gamma', pw: pwOf('gamma') }, '로그인')).token); now += 1000; }
  await bad('me', { token: toks[0] }, 401, 'session', '11번째 로그인 뒤 가장 오래된 기기');
  await ok('me', { token: toks[1] }, '두 번째 기기는 그대로');
  await bad('me', { token: c.token }, 401, 'session', '가입 때 받은 표(가장 오래됨)');
  await bad('me', { token: 'x'.repeat(32) }, 401, 'session', '모르는 표');
  await bad('me', { token: 12 }, 401, 'session', '표 모양이 아님');
  await ok('logout', { token: toks[10] }, '로그아웃');
  await bad('me', { token: toks[10] }, 401, 'session', '로그아웃한 표');

  // 내 정보 — 이름·도장(30일에 한 번)·자세
  let p = await ok('profile', { token: a.token, name: '홍길순' }, '이름 바꾸기');
  check(p.user.name === '홍길순', '바꾼 이름');
  await bad('profile', { token: a.token, name: '김 철수' }, 409, 'name-taken', '같은 도장 사람 이름으로');
  p = await ok('profile', { token: a.token, dojo: { none: true } }, '처음 도장 바꾸기 (가입 뒤 한 번은 바로)');
  check(p.user.dojo === null && p.user.dojoNext === now + mod.DOJO_WAIT, '무소속 · 다음 바꿀 날');
  await bad('profile', { token: a.token, dojo: { id: dojoId } }, 409, 'dojo-wait', '30일 안에 또 바꾸기');
  p = await ok('profile', { token: a.token, dojo: { none: true } }, '같은 도장(무소속)으로는 언제든');
  now += mod.DOJO_WAIT;
  p = await ok('profile', { token: a.token, dojo: { id: dojoId } }, '30일 뒤 도장 바꾸기');
  check(p.user.dojo && p.user.dojo.id === dojoId, '돌아간 도장');
  // 잘못된 도장 값은 무소속이 아니라 거절 (있던 도장이 지워지지 않게)
  for (const [v, what] of [['x', '글자'], [7, '숫자'], [null, 'null'], [[], '배열'], [{ none: 'false' }, "none: 'false'"], [{ none: 1 }, 'none: 1'], [{ none: false }, 'none: false']])
    await bad('profile', { token: a.token, dojo: v }, 400, 'bad', '잘못된 도장 값 ' + what);
  check((await ok('me', { token: a.token }, '잘못된 도장 값 뒤')).user.dojo.id === dojoId, '잘못된 도장 값으로 도장이 지워짐');
  await bad('profile', { token: a.token, stance: 'iaido' }, 400, 'bad', '없는 자세');

  // 비밀번호 바꾸기 — 다른 기기는 풀림
  const a2 = await ok('login', { login: 'alpha_1', pw: pwOf('alpha_1') }, '두 번째 기기');
  await bad('password', { token: a.token, old: pwOf('nope'), pw: pwOf('new') }, 401, 'auth', '틀린 지금 비밀번호');
  await ok('password', { token: a.token, old: pwOf('alpha_1'), pw: pwOf('alpha_new') }, '비밀번호 바꾸기');
  await bad('me', { token: a2.token }, 401, 'session', '비밀번호를 바꾼 뒤 다른 기기');
  await ok('me', { token: a.token }, '바꾼 기기는 그대로');
  await bad('login', { login: 'alpha_1', pw: pwOf('alpha_1') }, 401, 'auth', '옛 비밀번호');
  await ok('login', { login: 'alpha_1', pw: pwOf('alpha_new') }, '새 비밀번호');

  // 비밀번호 찾기 — 복구 코드 (소문자·빈칸이어도), 쓰면 새 코드
  await bad('recover', { login: 'alpha_1', code: 'AAAA-AAAA-AAAA', pw: pwOf('r1') }, 401, 'auth', '틀린 복구 코드');
  const rc = await ok('recover', { login: 'alpha_1', code: a.recovery.toLowerCase().replace(/-/g, ' '), pw: pwOf('r1') }, '복구 코드');
  check(rc.recovery !== a.recovery && rc.user.login === 'alpha_1', '새 복구 코드');
  await bad('me', { token: a.token }, 401, 'session', '비밀번호를 찾은 뒤 옛 기기');
  await bad('recover', { login: 'alpha_1', code: a.recovery, pw: pwOf('r2') }, 401, 'auth', '이미 쓴 복구 코드');
  await ok('login', { login: 'alpha_1', pw: pwOf('r1') }, '찾은 비밀번호로 로그인');
  const A = rc.token;

  // 대회 표
  await bad('start', { token: A, mode: 'duo' }, 400, 'bad', '없는 종목');
  let t = await ok('start', { token: A, mode: 'solo', stance: 'jodan' }, '대회 시작');
  check(t.stance === 'jodan' && (await ok('me', { token: A }, 'me')).user.stance === 'jodan', '대회 시작 때 자세 저장');
  await bad('win', { token: A, ticket: t.ticket }, 409, 'too-fast', '1분 안에 우승');
  now += 61e3;
  await bad('win', { token: A, ticket: t.ticket }, 409, 'ticket', '너무 빨라 닫힌 표');
  t = await ok('start', { token: A, mode: 'solo' }, '대회 시작');
  now += 61e3;
  let w = await ok('win', { token: A, ticket: t.ticket }, '우승');
  check(w.win.pts === 10 && eq(w.promoted, { from: 1, to: 2 }) && w.user.solo === 1 && w.user.dan === 2 && w.user.week.pts === 10 && w.user.week.rank === 1, '첫 우승 → 2단 ' + JSON.stringify(w));
  w = await ok('win', { token: A, ticket: t.ticket }, '같은 표 다시 (답을 못 받은 것처럼)');
  check(w.again && w.user.solo === 1 && w.promoted === null && w.win.pts === 10, '같은 표는 한 번만 셈');
  const t1 = await ok('start', { token: A, mode: 'team' }, '대회 A'), t2 = await ok('start', { token: A, mode: 'team' }, '대회 B');
  now += 61e3;
  await bad('win', { token: A, ticket: t1.ticket }, 409, 'ticket', '새 대회를 시작해 버려진 표');
  w = await ok('win', { token: A, ticket: t2.ticket }, '단체전 우승');
  check(w.win.pts === 5 && w.user.team === 1 && w.user.week.pts === 15 && w.user.week.net === 0, '단체전 5점');
  t = await ok('start', { token: A, mode: 'solo', stance: 'jodan' }, '대회');
  await ok('profile', { token: A, stance: 'nito' }, '대회 중 자세 바꾸기');
  now += 61e3;
  await bad('win', { token: A, ticket: t.ticket }, 409, 'ticket', '자세를 바꿔 버려진 표');
  t = await ok('start', { token: A, mode: 'solo' }, '대회');
  await ok('end', { token: A, ticket: t.ticket }, '탈락');
  now += 61e3;
  await bad('win', { token: A, ticket: t.ticket }, 409, 'ticket', '탈락한 표');
  t = await ok('start', { token: A, mode: 'solo' }, '대회');
  now += 23.5 * H;
  await ok('rank', {}, '치우기 (아직 하루 안 됨)');
  now += 0.6 * H;   // 치운 지 한 시간이 안 돼 이번에는 치우지 않음 → 우승 요청이 하루 지난 표를 봄
  await bad('win', { token: A, ticket: t.ticket }, 409, 'ticket-old', '하루 지난 표');
  t = await ok('start', { token: A, mode: 'solo' }, '대회');
  await bad('win', { token: b.token, ticket: t.ticket }, 409, 'ticket', '남의 표');
  await bad('win', { token: A, ticket: 'not-a-ticket' }, 409, 'ticket', '모양이 다른 표');
  now += 25 * H;
  await ok('rank', {}, '시간 지남 (치우기)');
  check(db.one('SELECT state FROM tickets WHERE id = ?', t.ticket).state === 'expired', '하루 지난 열린 표를 치우지 않음');

  // 253번 우승 → 8단 (개인전·단체전 섞어서)
  const m = await signup('master', '사범님', { none: true });
  const promos = [];
  for (let i = 1; i <= 254; i++) {
    const r = await win(m.token, i % 3 ? 'solo' : 'team', `${i}번째 우승`);
    if (r.promoted) promos.push(i + ':' + r.promoted.from + '>' + r.promoted.to);
  }
  const mu = (await ok('me', { token: m.token }, 'me')).user;
  check(eq(promos, ['1:1>2', '5:2>3', '13:3>4', '29:4>5', '61:5>6', '125:6>7', '253:7>8']), '승단 시점 ' + promos.join(' '));
  check(mu.dan === 8 && mu.danNeed === 0 && mu.solo + mu.team === 254, '8단에서 멈춤 ' + JSON.stringify(mu));

  // 순위 — 새 주에 A·B·C·D·E·F
  now = mod.weekStart(mod.weekOf(now) + 1) + H;   // 다음 주 월요일 1시
  const U = {};
  for (const k of ['ra', 'rb', 'rc', 'rd', 're', 'rf']) U[k] = (await signup('rank_' + k, '순위' + k[1].toUpperCase(), { none: true })).token;
  for (let i = 0; i < 2; i++) await win(U.rc, 'solo');          // C 20점 (개인전 2)
  for (let i = 0; i < 4; i++) await win(U.rd, 'team');          // D 20점 (개인전 0) → C 아래
  await win(U.ra, 'solo'); await win(U.ra, 'team');             // A 15점 (개인전 1) — 15점에 가장 먼저 닿음
  await win(U.re, 'solo'); await win(U.rf, 'solo');             // E·F 10점 — E가 먼저
  await win(U.re, 'team'); await win(U.rf, 'team');             // E·F 15점 — 마지막 우승도 E가 먼저 → A, E, F 차례
  await win(U.rb, 'team');                                       // B 5점
  let rk = await ok('rank', { token: U.rf }, '이번 주 순위');
  check(eq(rk.rows.map((r) => r.name), ['순위C', '순위D', '순위A', '순위E', '순위F', '순위B']), '순위 차례 ' + rk.rows.map((r) => r.name + r.pts).join(' '));
  check(rk.rows[4].mine && rk.me && rk.me.rank === 5 && rk.week === rk.current && rk.total === 6 && rk.start === mod.weekStart(rk.week), '내 줄 표시 ' + JSON.stringify(rk.me));
  check(eq(rk.rows[0], { rank: 1, name: '순위C', dojo: '', area: '', dan: 2, solo: 2, team: 0, net: 0, pts: 20, mine: false }), '줄 모양 ' + JSON.stringify(rk.rows[0]));
  const lastWeek = rk.week;
  // 다음 주 — 지난주는 그때 이름·단, 이번 주는 비어 있음
  now = mod.weekStart(lastWeek + 1) + 60e3;
  await ok('profile', { token: U.rc, name: '새이름C' }, '주가 바뀐 뒤 이름 바꾸기');
  rk = await ok('rank', {}, '새 주 순위');
  check(rk.rows.length === 0 && rk.week === lastWeek + 1 && rk.first <= lastWeek, '새 주는 비어 있음');
  rk = await ok('rank', { week: lastWeek }, '지난주 순위');
  check(rk.rows[0].name === '순위C' && rk.rows[0].dan === 2 && rk.week === lastWeek, '지난주는 그때 이름 ' + JSON.stringify(rk.rows[0]));
  await win(U.rc, 'solo');
  rk = await ok('rank', {}, '새 주 순위');
  check(rk.rows[0].name === '새이름C' && rk.rows[0].dan === 2 && rk.rows[0].solo === 1, '이번 주는 지금 이름·단 ' + JSON.stringify(rk.rows[0]));
  check((await ok('rank', { week: -5 }, '아주 옛날 주')).week === rk.first && (await ok('rank', { week: 1e9 }, '먼 앞날 주')).week === rk.current, '주 번호를 있는 범위로');
  // 100위 밖 내 순위 — 105명이 같은 10점, 늦게 우승한 사람이 뒤
  now = mod.weekStart(rk.current + 1) + H;
  const many = [];
  for (let i = 0; i < 105; i++) many.push((await signup('many' + i, '많은' + i, { none: true })).token);
  const tk = [];
  for (const tok of many) tk.push((await ok('start', { token: tok, mode: 'solo' }, '대회')).ticket);
  now += 61e3;
  for (let i = 0; i < many.length; i++) { await ok('win', { token: many[i], ticket: tk[i] }, '우승'); now += 10; }
  rk = await ok('rank', { token: many[104] }, '105명 순위');
  check(rk.rows.length === 100 && rk.total === 105 && rk.me && rk.me.rank === 105 && rk.me.mine && !rk.rows.some((r) => r.mine) && rk.rows[0].name === '많은0', '100위 밖 내 순위 ' + JSON.stringify(rk.me));

  // 계정 지우기 — 지난 랭킹에는 '탈퇴한 선수'
  const fw = rk.week;
  await bad('delete', { token: many[0], pw: pwOf('nope') }, 401, 'auth', '틀린 비밀번호로 지우기');
  await ok('delete', { token: many[0], pw: pwOf('many0') }, '계정 지우기');
  await bad('login', { login: 'many0', pw: pwOf('many0') }, 401, 'auth', '지운 계정 로그인');
  rk = await ok('rank', { week: fw }, '지운 뒤 순위');
  check(rk.rows[0].name === mod.GONE_NAME && rk.rows[0].dojo === '' && rk.rows[0].area === '' && rk.rows[0].dan === 0 && rk.total === 105, '지운 사람 줄 ' + JSON.stringify(rk.rows[0]));
  check(!db.one('SELECT id FROM users WHERE login = ?', 'many0') && !db.one("SELECT 1 AS x FROM wins WHERE name = '많은0'"), '지운 사람 이름이 남음');
  await signup('many0b', '많은0', { none: true });   // 이름은 다시 쓸 수 있음

  // 관리 일
  const AK = 'test-admin-key';
  await bad('admin', { key: 'wrong', op: 'find' }, 403, 'admin', '틀린 관리자 열쇠');
  const noKey = new mod.League({ db: L.db, now: () => now, adminKey: '' });
  const nk = await noKey.handle('admin', { key: '', op: 'find' }, { ip: freshIp() });
  check(nk.status === 403, '열쇠가 없는 서버에서 관리 일이 됨');
  const found = await ok('admin', { key: AK, op: 'find', q: 'rank_r' }, '사람 찾기');
  check(found.users.length === 6, '찾기 ' + found.users.length);
  const idC = found.users.find((u) => u.login === 'rank_rc').id, idA = found.users.find((u) => u.login === 'rank_ra').id;
  const uinfo = await ok('admin', { key: AK, op: 'user', id: idC }, '한 사람');
  check(uinfo.user.login === 'rank_rc' && uinfo.wins.length === 3 && Array.isArray(uinfo.duels), '한 사람 우승 기록');
  t = await ok('start', { token: U.rc, mode: 'solo' }, '막기 전에 시작한 대회');
  await ok('admin', { key: AK, op: 'ban', id: idC }, '막기');
  rk = await ok('rank', { week: lastWeek }, '막은 뒤 순위');
  check(rk.rows[0].name === '순위D' && rk.total === 5, '막은 사람이 순위에 보임');
  await bad('start', { token: U.rc, mode: 'solo' }, 403, 'banned', '막힌 사람은 대회 표를 못 받음');
  now += 61e3;
  await bad('win', { token: U.rc, ticket: t.ticket }, 403, 'banned', '막기 전에 시작한 대회도 막힌 동안은 기록 안 함');
  await ok('admin', { key: AK, op: 'unban', id: idC }, '풀기');
  await bad('win', { token: U.rc, ticket: t.ticket }, 409, 'ticket', '막힌 동안 거절된 표는 풀려도 안 됨');
  for (const [v, what] of [[true, 'true'], [[idC], '배열'], ['1e3', '1e3'], [-1, '음수'], [1.5, '소수']]) await bad('admin', { key: AK, op: 'user', id: v }, 400, 'bad', '관리 번호 ' + what, freshIp());
  check((await ok('admin', { key: AK, op: 'user', id: ' ' + idC + ' ' }, '관리 번호 글자', freshIp())).user.id === idC, '관리 번호를 글자로');
  await bad('admin', { key: AK, op: ['find'] }, 400, 'bad', '관리 일 이름이 배열', freshIp());
  await bad('admin', { key: AK, op: 'constructor' }, 400, 'bad', '관리 일 이름 constructor', freshIp());
  rk = await ok('rank', { week: lastWeek }, '푼 뒤 순위');
  check(rk.rows[0].name === '순위C', '푼 사람이 다시 보임');
  const wp = await ok('admin', { key: AK, op: 'wipe', id: idA, week: lastWeek }, '한 주 기록 지우기');
  check(wp.user.solo === 0 && wp.user.dan === 1, '지운 뒤 우승 수·단 다시 셈 ' + JSON.stringify(wp.user));
  rk = await ok('rank', { week: lastWeek }, '지운 뒤 순위');
  check(!rk.rows.some((r) => r.name === '순위A'), '지운 기록이 순위에 남음');
  await ok('admin', { key: AK, op: 'rename', id: idA, name: '고친이름' }, '이름 고치기');
  await bad('admin', { key: AK, op: 'rename', id: idA, name: '시발' }, 400, 'name-bad', '관리자도 욕설 이름은 못 씀');
  await bad('admin', { key: AK, op: 'user', id: 999999 }, 404, 'none', '없는 사람');
  await bad('admin', { key: AK, op: 'nope' }, 400, 'bad', '없는 관리 일');
  // 도장 합치기 — 같은 이름이 있으면 먼저 이름을 고쳐야 함
  const x1 = await signup('dj_a', '박검사', { sido: '부산', sigungu: '해운대구', name: '해운대검도관' });
  const x2 = await signup('dj_b', '박검사', { sido: '부산', sigungu: '해운대구', name: '해운대 검도장' });
  await signup('dj_c', '최검사', { sido: '부산', sigungu: '해운대구', name: '해운대 검도장' });
  const ds = await ok('admin', { key: AK, op: 'dojos', sido: '부산', sigungu: '해운대구' }, '도장 목록');
  check(ds.dojos.length === 2, '부산 해운대구 도장 수 ' + ds.dojos.length);
  await bad('admin', { key: AK, op: 'dojo-merge', from: x2.user.dojo.id, to: x1.user.dojo.id }, 409, 'name-taken', '같은 이름이 있는 도장 합치기');
  await bad('admin', { key: AK, op: 'dojo-rename', id: x2.user.dojo.id, name: '해운대 검도관' }, 409, 'dojo-taken', '있는 도장 이름으로 고치기');
  await ok('admin', { key: AK, op: 'rename', id: x2.user.id, name: '박검사2' }, '이름 고치기');
  await ok('admin', { key: AK, op: 'dojo-merge', from: x2.user.dojo.id, to: x1.user.dojo.id }, '도장 합치기');
  const dm = await ok('dojos', { sido: '부산', sigungu: '해운대구' }, '합친 뒤 목록');
  check(dm.dojos.length === 1 && dm.dojos[0].n === 3, '합친 뒤 ' + JSON.stringify(dm.dojos));
  await bad('admin', { key: AK, op: 'dojo-merge', from: x1.user.dojo.id, to: x1.user.dojo.id }, 404, 'none', '자기 자신과 합치기');
  await bad('admin', { key: AK, op: 'dojo-merge', from: x1.user.dojo.id, to: String(x1.user.dojo.id) }, 404, 'none', '자기 자신과 합치기(글자 번호)');
  await ok('admin', { key: AK, op: 'dojo-rename', id: x1.user.dojo.id, name: '해운대 본관' }, '도장 이름 고치기');
  check((await ok('me', { token: x1.token }, 'me')).user.dojo.name === '해운대 본관', '고친 도장 이름');
  await ok('admin', { key: AK, op: 'dojo-delete', id: x1.user.dojo.id }, '도장 지우기');
  const xd = (await ok('me', { token: x1.token }, 'me')).user;
  check(xd.dojo === null, '지운 도장 사람은 무소속');
  const aip = freshIp();
  for (let i = 0; i < ADMIN_MAX; i++) await call('admin', { key: 'wrong', op: 'find' }, aip);
  await bad('admin', { key: AK, op: 'find' }, 429, 'rate', '관리 요청 횟수 제한', aip);

  // 이상한 요청
  await bad('nope', {}, 404, 'none', '없는 요청');
  await bad('me', null, 400, 'bad', '본문 없음');
  await bad('me', [], 400, 'bad', '배열 본문');
  await bad('__proto__', {}, 404, 'none', '__proto__ 요청');
  await bad('constructor', {}, 404, 'none', 'constructor 요청');
  // 글자로 바꿀 수 없는 값(JSON의 {"toString":1})·배열 — 500이 아니라 거절
  const weird = { toString: 1 };
  await bad('signup', { login: 'oddone', pw: weird, name: '이상한이', dojo: { none: true } }, 400, 'bad', '글자가 아닌 비밀번호로 가입', freshIp());
  await bad('signup', { login: 'oddone', pw: [pwOf('oddone')], name: '이상한이', dojo: { none: true } }, 400, 'bad', '배열 비밀번호로 가입', freshIp());
  const odd = await signup('oddone', '이상한이', { none: true }, {}, freshIp());
  await bad('login', { login: 'oddone', pw: weird }, 401, 'auth', '글자가 아닌 비밀번호로 로그인', freshIp());
  await bad('login', { login: 'oddone', pw: [pwOf('oddone')] }, 401, 'auth', '배열 비밀번호로 로그인', freshIp());
  await bad('password', { token: odd.token, old: weird, pw: pwOf('n') }, 401, 'auth', '글자가 아닌 지금 비밀번호');
  await bad('password', { token: odd.token, old: pwOf('oddone'), pw: weird }, 400, 'bad', '글자가 아닌 새 비밀번호');
  await bad('delete', { token: odd.token, pw: weird }, 401, 'auth', '글자가 아닌 비밀번호로 지우기');
  await bad('recover', { login: 'oddone', code: weird, pw: pwOf('n') }, 401, 'auth', '글자가 아닌 복구 코드', freshIp());
  await bad('profile', { token: odd.token, name: weird }, 400, 'name-format', '글자가 아닌 이름');
  check((await ok('admin', { key: AK, op: 'dojos', sido: weird, sigungu: weird, q: weird }, '관리 도장 목록 이상한 값')).dojos.length > 0, '관리 도장 목록 이상한 값은 빈 것으로');
  await ok('admin', { key: AK, op: 'find', q: weird }, '관리 찾기 이상한 값');
  check((await ok('me', { token: odd.token }, 'me')).user.name === '이상한이', '이상한 요청 뒤에도 계정 그대로');
  // 가입 때 도장을 아예 빼면 무소속, 잘못된 값은 거절
  check((await ok('signup', { login: 'nodojo1', pw: pwOf('nodojo1'), name: '도장없음' }, '도장 없이 가입', freshIp())).user.dojo === null, '도장을 빼고 가입하면 무소속');
  await bad('signup', { login: 'nodojo2', pw: pwOf('nodojo2'), name: '도장이상', dojo: 'x' }, 400, 'bad', '잘못된 도장 값으로 가입', freshIp());
  // 한 시간마다 하는 정리 바로 뒤에 1년이 지난 로그인 표 — 다음 정리 전이라도 랭킹의 내 줄은 손님처럼
  const ex = await signup('expire_me', '만료될이', { none: true }, {}, freshIp());
  const et = await ok('start', { token: ex.token, mode: 'solo' }, '만료 시험 대회');
  now += 61e3;
  await ok('win', { token: ex.token, ticket: et.ticket }, '만료 시험 우승');
  const wk = (await ok('rank', {}, '만료 시험 주')).week;
  check((await ok('rank', { token: ex.token, week: wk }, '만료 전 랭킹')).me !== null, '만료 전 내 줄이 안 보임');
  const seen = db.one('SELECT seen FROM sessions WHERE user_id = ?', ex.user.id).seen;
  now = seen + mod.SESSION_LIFE - 10 * 60e3;
  await ok('rank', {}, '정리');   // 여기서 한 시간마다 하는 정리 (아직 안 풀림)
  now += 20 * 60e3;
  check((await ok('rank', { token: ex.token, week: wk }, '만료 뒤 랭킹')).me === null, '1년 넘게 안 쓴 로그인 표로 랭킹의 내 줄이 보임');
  return 'ok';
}

/* ── 1-2 온라인 대전 (duel) — 같은 열쇠로 두 사람이 알린 결과가 맞으면 이긴 사람에게 1점 ── */
async function duels() {
  let now = Date.UTC(2026, 11, 15, 3, 0, 0);   // 2026-12-15(화) 12:00 한국 시간
  const L = await attachLeague({ now: () => now, adminKey: 'test-admin-key', file: ':memory:' });
  const { mod, league, db } = L;
  const call = (action, body) => league.handle(action, body, { ip: freshIp() });
  const ok = async (action, body, what) => {
    const r = await call(action, body);
    if (!check(r.status === 200, `${what}: ${r.status} ${JSON.stringify(r.body)}`)) throw new Error(what);
    return r.body;
  };
  const bad = async (action, body, status, code, what) => {
    const r = await call(action, body);
    check(r.status === status && r.body.error === code, `${what}: ${r.status} ${r.body.error} (기대 ${status} ${code})`);
    return r.body;
  };
  const signup = (login, name) => ok('signup', { login, pw: pwOf(login), name, dojo: { none: true }, stance: 'chudan' }, '가입 ' + login);
  let kn = 0;
  const newKey = () => 'Duel' + String(++kn).padStart(16, '0');   // 20자
  const say = (u, k, won, what) => ok('duel', { token: u.token, key: k, won }, what);
  const play = async (w, l, what) => { const k = newKey(); await say(l, k, false, what + ' — 진 쪽'); return say(w, k, true, what + ' — 이긴 쪽'); };   // 진 쪽이 먼저 알림
  const weekOf = async (u) => (await ok('me', { token: u.token }, 'me')).user.week;
  const AK = 'test-admin-key';

  const G = vm.runInThisContext('({ LG_POINTS, LG_DUEL_DAY, LG_DUEL_PAIR })');
  check(mod.POINTS.net === 1 && eq(G.LG_POINTS, mod.POINTS) && G.LG_DUEL_DAY === mod.DUEL_DAY && G.LG_DUEL_PAIR === mod.DUEL_PAIR, '게임과 서버의 온라인 점수·한도가 다름');
  const P = await signup('duel_p', '피선수'), Q = await signup('duel_q', '큐선수'), R = await signup('duel_r', '알선수');
  // 이긴 쪽이 먼저 알림 → 기다림 → 진 쪽이 알리면 정해짐 → 이긴 쪽이 다시 물으면 +1점
  const k1 = newKey();
  check((await say(P, k1, true, '이긴 쪽 먼저')).state === 'wait', '먼저 알린 쪽은 기다림');
  check((await say(P, k1, true, '이긴 쪽 다시')).state === 'wait', '같은 사람이 다시 보내도 기다림');
  let r = await say(Q, k1, false, '진 쪽');
  check(r.state === 'ok' && r.pts === 0 && r.user.week.pts === 0, '진 쪽 답 ' + JSON.stringify(r));
  r = await say(P, k1, true, '이긴 쪽 다시 물음');
  check(r.state === 'ok' && r.pts === 1 && r.user.week.pts === 1 && r.user.week.net === 1 && r.user.week.rank === 1 && r.user.solo === 0 && r.user.dan === 1, '이긴 쪽 +1점 (단은 그대로) ' + JSON.stringify(r));
  for (const [u, won] of [[P, true], [Q, false], [P, false], [Q, true]]) await say(u, k1, won, '정해진 뒤 다시 보냄');
  check((await weekOf(P)).pts === 1 && (await weekOf(Q)).pts === 0, '다시 보내도 한 번만 셈 · 나중에 다른 결과를 보내도 그대로');
  r = await say(R, k1, true, '셋째 사람');
  check(r.state === 'ok' && r.pts === 0 && (await weekOf(R)).pts === 0 && db.one('SELECT b FROM duels WHERE key = ?', k1).b === Q.user.id, '셋째 사람은 끼지 못함 ' + JSON.stringify(r));
  let rk = await ok('rank', { token: P.token }, '순위');
  check(eq(rk.rows[0], { rank: 1, name: '피선수', dojo: '', area: '', dan: 1, solo: 0, team: 0, net: 1, pts: 1, mine: true }), '순위 줄 ' + JSON.stringify(rk.rows[0]));
  // 결과가 서로 맞지 않으면 점수 없음
  for (const [a, b, what] of [[true, true, '둘 다 이겼다'], [false, false, '둘 다 졌다']]) {
    const k = newKey();
    await say(P, k, a, what);
    r = await say(Q, k, b, what);
    check(r.state === 'no' && r.why === 'disagree' && /결과가 달라/.test(r.msg), what + ' ' + JSON.stringify(r));
    check((await say(P, k, a, what + ' 다시')).why === 'disagree', what + ' — 먼저 알린 쪽도 까닭을 받음');
  }
  check((await weekOf(P)).pts === 1 && (await weekOf(Q)).pts === 0, '맞지 않은 시합에 점수를 줌');
  // 잘못된 요청
  for (const [b, what] of [[{ key: 'short', won: true }, '짧은 열쇠'], [{ key: 'x'.repeat(19) + '!', won: true }, '열쇠에 이상한 글자'], [{ key: newKey(), won: 'yes' }, '이김이 글자'],
    [{ key: newKey() }, '이김 없음'], [{ key: [newKey()], won: true }, '열쇠가 배열'], [{ key: { toString: 1 }, won: true }, '열쇠가 객체']]) await bad('duel', Object.assign({ token: P.token }, b), 400, 'bad', what);
  await bad('duel', { key: newKey(), won: true }, 401, 'session', '로그인 없이');
  await bad('duel', { token: 'A'.repeat(32), key: newKey(), won: true }, 401, 'session', '없는 로그인 표');

  // 하루 10점 — 상대 다섯 명에게 두 번씩 이기면 그날은 더 안 셈, 다음 날(한국 0시)부터 다시
  const S = await signup('duel_s', '에스선수'), O = [];
  for (let i = 0; i < 6; i++) O.push(await signup('duel_o' + i, '상대' + i));
  for (let i = 0; i < 10; i++) { r = await play(S, O[i % 5], `하루 ${i + 1}번째`); check(r.state === 'ok' && r.pts === 1, `하루 ${i + 1}번째 승리 ` + JSON.stringify(r)); }
  r = await play(S, O[5], '하루 11번째');
  check(r.state === 'no' && r.why === 'day' && (await weekOf(S)).pts === 10, '하루 10점 넘음 ' + JSON.stringify(r));
  now = mod.dayStart(now) + 864e5 + 60e3;   // 다음 날 0시 1분 (한국 시간)
  r = await play(S, O[5], '다음 날');
  check(r.state === 'ok' && r.pts === 1 && (await weekOf(S)).pts === 11, '다음 날은 다시 셈 ' + JSON.stringify(r));
  // 같은 상대에게 이긴 것은 하루 5번까지 — 거꾸로(진 쪽이 이김)는 따로 셈
  const T = await signup('duel_t', '티선수'), U = await signup('duel_u', '유선수');
  for (let i = 0; i < 5; i++) check((await play(T, U, `같은 상대 ${i + 1}번째`)).pts === 1, `같은 상대 ${i + 1}번째`);
  r = await play(T, U, '같은 상대 6번째');
  check(r.state === 'no' && r.why === 'pair' && (await weekOf(T)).pts === 5, '같은 상대 6번째 ' + JSON.stringify(r));
  r = await play(U, T, '거꾸로');
  check(r.state === 'ok' && r.pts === 1, '거꾸로는 셈 ' + JSON.stringify(r));
  // 두 알림이 한 시간 넘게 떨어짐
  let k = newKey();
  await say(R, k, true, '오래된 시합 먼저');
  now += mod.DUEL_LIFE + 1000;
  r = await say(Q, k, false, '오래된 시합 나중');
  check(r.state === 'no' && r.why === 'old', '한 시간 넘음 ' + JSON.stringify(r));
  // 막힌 계정이 끼면 점수 없음 (이긴 쪽·진 쪽 모두)
  await ok('admin', { key: AK, op: 'ban', id: Q.user.id }, '막기');
  r = await play(R, Q, '막힌 상대에게 이김');
  check(r.state === 'no' && r.why === 'banned', '막힌 상대 ' + JSON.stringify(r));
  r = await play(Q, R, '막힌 사람이 이김');
  check(r.state === 'no' && r.why === 'banned', '막힌 사람이 이김 ' + JSON.stringify(r));
  await ok('admin', { key: AK, op: 'unban', id: Q.user.id }, '풀기');
  check((await play(R, Q, '푼 뒤')).pts === 1, '풀린 뒤에는 셈');
  const ui = await ok('admin', { key: AK, op: 'user', id: T.user.id }, '관리 — 한 사람');
  check(ui.duels.length === 7 && ui.duels.every((d) => d.a === T.user.id || d.b === T.user.id) && ui.wins.filter((w) => w.mode === 'net').length === 5, '관리에서 온라인 대전 보기 ' + JSON.stringify(ui.duels.length));
  // 한 사람이 한 시간에 새로 알릴 수 있는 시합은 60개 — 먼저 알리든 나중에 알리든 (알린 시합을 다시 묻는 것은 셈하지 않음)
  const X = await signup('duel_x', '엑스선수'), X2 = await signup('duel_x2', '엑스둘');
  const xKey = newKey();
  await say(X, xKey, true, '새 시합 1');
  for (let i = 1; i < mod.DUEL_HOUR; i++) await say(X, newKey(), true, `새 시합 ${i + 1}`);
  await bad('duel', { token: X.token, key: newKey(), won: true }, 429, 'rate', '한 시간 60개 넘음');
  check((await say(X, xKey, true, '넘은 뒤 다시 묻기')).state === 'wait', '넘은 뒤에도 알린 시합은 다시 물을 수 있음');
  const xLate = newKey();
  await say(X2, xLate, false, '다른 사람이 먼저 알림');
  await bad('duel', { token: X.token, key: xLate, won: true }, 429, 'rate', '나중에 알리는 시합도 60개에 셈');
  check(L.db.one('SELECT b FROM duels WHERE key = ?', xLate).b === 0, '막힌 알림은 줄에 넣지 않음');
  now += 3600e3 + 1;
  check((await say(X, newKey(), true, '한 시간 뒤')).state === 'wait', '한 시간 뒤에는 다시');
  // 나중에 알린 시합만 60개여도 새로 먼저 알리기가 막힘
  const V = await signup('duel_v', '브이선수'), V2 = await signup('duel_v2', '브이둘');
  for (let i = 0; i < mod.DUEL_HOUR; i++) { const kv = newKey(); await say(V2, kv, true, `브이둘 ${i + 1}`); await say(V, kv, false, `브이 나중 ${i + 1}`); }
  await bad('duel', { token: V.token, key: newKey(), won: true }, 429, 'rate', '나중에 알린 시합 60개 뒤 먼저 알리기');
  // 진 쪽이 알린 뒤 계정을 지움 → 이긴 쪽은 '상대가 지움'. 지운 사람 번호는 온라인 대전 줄에 남지 않음
  const Y = await signup('duel_y', '와이선수'), Z = await signup('duel_z', '제트선수');
  check((await play(Y, Z, '지우기 전 시합')).pts === 1, '지우기 전 시합');
  k = newKey();
  await say(Z, k, false, '지울 사람 알림');
  const kOpen = newKey();
  await say(Z, kOpen, true, '지울 사람이 먼저 이겼다고 알림');
  await ok('delete', { token: Z.token, pw: pwOf('duel_z') }, '계정 지우기');
  r = await say(Y, k, true, '상대가 지운 시합');
  check(r.state === 'no' && r.why === 'gone', '상대가 계정을 지움 ' + JSON.stringify(r));
  check((await say(Y, kOpen, false, '지운 사람이 연 시합')).why === 'gone', '지운 사람이 연 시합');
  check(!db.one('SELECT key FROM duels WHERE a = ? OR b = ? OR winner = ? OR loser = ?', Z.user.id, Z.user.id, Z.user.id, Z.user.id), '지운 사람 번호가 온라인 대전 줄에 남음');
  check((await weekOf(Y)).pts === 1, '지우기 전에 정해진 점수는 남음');
  // 이틀 지난 줄은 치움
  now += 3 * 864e5;
  await ok('rank', {}, '치우기');
  check(db.one('SELECT COUNT(*) AS n FROM duels').n === 0, '이틀 지난 온라인 대전 줄이 남음');
  // 옛 점수(개인전 5·단체전 3)로 쌓인 우승을 새 점수로 — 저장소 판 번호를 보고 한 번만
  db.run('DELETE FROM meta');
  for (const [mode, pts] of [['solo', 5], ['team', 3], ['solo', 5]]) {
    db.run('INSERT INTO wins (user_id, mode, pts, at, week, took, name, dojo, area, dan, stance) VALUES (?, ?, ?, ?, ?, 61000, ?, \'\', \'\', 1, \'chudan\')', P.user.id, mode, pts, now, mod.weekOf(now), '피선수');
  }
  new mod.League({ db, now: () => now });
  const pts = (m) => db.all('SELECT pts FROM wins WHERE mode = ?', m).map((w) => w.pts);
  check(pts('solo').every((p) => p === 10) && pts('team').every((p) => p === 5) && pts('net').every((p) => p === 1) && db.one("SELECT v FROM meta WHERE k = 'ver'").v === mod.DB_VER, '옛 점수 고치기 ' + JSON.stringify([pts('solo'), pts('team')]));
  db.run("UPDATE wins SET pts = 7 WHERE mode = 'solo'");
  new mod.League({ db, now: () => now });
  check(pts('solo').every((p) => p === 7), '판 번호가 있으면 다시 고치지 않음');
  return 'ok';
}

/* ── 2 HTTP (내 컴퓨터 서버) ── */
async function httpLayer() {
  const L = await attachLeague({ file: ':memory:', adminKey: '' });
  const server = http.createServer((q, s) => { if (!L.handle(q, s)) { s.writeHead(404); s.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = (p, o = {}) => fetch(base + p, Object.assign({ method: 'POST' }, o));
  try {
    let r = await req('/api/rank', { body: '{}', headers: { Origin: 'http://localhost:5317' } });
    check(r.status === 200 && r.headers.get('access-control-allow-origin') === 'http://localhost:5317', 'localhost 페이지에서 순위 ' + r.status);
    r = await req('/api/rank', { body: '{}', headers: { Origin: 'https://evil.example' } });
    check(r.status === 403, '다른 웹사이트 페이지에서 ' + r.status);
    r = await req('/api/rank', { method: 'OPTIONS', headers: { Origin: 'http://127.0.0.1:5317' } });
    check(r.status === 204 && r.headers.get('access-control-allow-origin') === 'http://127.0.0.1:5317', 'OPTIONS ' + r.status);
    r = await req('/api/rank', { method: 'GET' });
    check(r.status === 404 && (await r.json()).error === 'none', 'GET ' + r.status);
    r = await req('/api/nope', { body: '{}' });
    check(r.status === 404 && (await r.json()).error === 'none', '없는 요청 ' + r.status);
    r = await req('/api/rank', { body: '{"x":"' + 'a'.repeat(9000) + '"}' });
    check(r.status === 413, '너무 긴 본문 ' + r.status);
    r = await req('/api/rank', { body: '{"x":"' + '가'.repeat(3000) + '"}' });   // 3천 자지만 9천 바이트
    check(r.status === 413, '바이트로 너무 긴 본문 ' + r.status);
    r = await req('/api/rank', { body: '{"x":"' + '가'.repeat(2000) + '"}' });
    check(r.status === 200, '한도 안의 한글 본문 ' + r.status);
    r = await req('/api/rank', { body: '{나쁜 json' });
    check(r.status === 400 && (await r.json()).error === 'bad', '잘못된 JSON ' + r.status);
    r = await req('/__league/clock?add=1000');
    check(r.status === 403, '시험 시계를 머리글 없이 ' + r.status);
    r = await req('/__league/clock?add=1000', { headers: { 'x-relay-test': '1' } });
    check(r.status === 200 && (await r.json()).shift === 1000, '시험 시계 ' + r.status);
    r = await req('/api/admin', { body: JSON.stringify({ key: '', op: 'find' }) });
    check(r.status === 403, '열쇠 없는 관리 ' + r.status);
  } finally { server.close(); }
  return 'ok';
}

/* ── 3 Cloudflare 쪽 (worker.js + 가짜 Durable Object) ── */
async function worker() {
  const W = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'worker.js')).href);
  const { DatabaseSync } = require('node:sqlite');
  const sq = new DatabaseSync(':memory:');
  // Cloudflare의 ctx.storage.sql·transactionSync 흉내 — exec(문장, ...값).toArray()
  const ctx = {
    storage: {
      sql: {
        exec(s, ...p) {
          if (!p.length && /;\s*\S/.test(s)) { sq.exec(s); return { toArray: () => [] }; }
          for (const v of p) if (!(typeof v === 'string' || typeof v === 'number' || v === null)) throw new TypeError('Cloudflare SQL에 넣을 수 없는 값: ' + typeof v);
          const rows = sq.prepare(s).all(...p).map((r) => Object.assign({}, r));
          return { toArray: () => rows };
        },
      },
      transactionSync(fn) {
        sq.exec('SAVEPOINT t');
        try { const r = fn(); sq.exec('RELEASE t'); return r; } catch (e) { sq.exec('ROLLBACK TO t'); sq.exec('RELEASE t'); throw e; }
      },
    },
  };
  const obj = new W.LeagueObject(ctx, { ADMIN_KEY: '' });
  let seenIp = '';
  const env = { LEAGUE: { idFromName: (n) => n, get: () => ({ fetch: (u, init) => { seenIp = init.headers['x-ip']; return obj.fetch(new Request(u, init)); } }) } };
  const GH = 'https://alanchu-git.github.io';
  const post = (p, body, headers = {}) => W.default.fetch(new Request('https://relay.example' + p, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: Object.assign({ Origin: GH, 'CF-Connecting-IP': '9.9.9.9' }, headers) }), env);
  let r = await post('/api/signup', { login: 'worker1', pw: pwOf('w'), name: '일꾼', dojo: { sido: '제주', sigungu: '제주시', name: '한라검도관' }, stance: 'nito' });
  let j = await r.json();
  check(r.status === 200 && r.headers.get('access-control-allow-origin') === GH && j.user && j.user.dojo.name === '한라검도관' && j.user.stance === 'nito', 'Cloudflare 가입 ' + r.status + ' ' + JSON.stringify(j));
  check(seenIp === '9.9.9.9', 'Cloudflare 접속 주소가 저장소로 안 넘어감');
  const token = j.token;
  r = await post('/api/start', { token, mode: 'team' });
  j = await r.json();
  check(r.status === 200 && /^[A-Za-z0-9]{20}$/.test(j.ticket), 'Cloudflare 대회 시작 ' + JSON.stringify(j));
  r = await post('/api/win', { token, ticket: j.ticket });
  check(r.status === 409 && (await r.json()).error === 'too-fast', 'Cloudflare 너무 빠른 우승 ' + r.status);
  r = await post('/api/rank', { token });
  j = await r.json();
  check(r.status === 200 && j.rows.length === 0 && j.me === null, 'Cloudflare 순위 ' + JSON.stringify(j));
  r = await post('/api/profile', { token, name: '이름바꿈', dojo: { none: true } });
  j = await r.json();
  check(r.status === 200 && j.user.name === '이름바꿈' && j.user.dojo === null, 'Cloudflare 내 정보 ' + JSON.stringify(j));
  r = await post('/api/admin', { key: '', op: 'find' });
  check(r.status === 403, 'Cloudflare 열쇠 없는 관리 ' + r.status);
  r = await post('/api/rank', {}, { Origin: 'https://evil.example' });
  check(r.status === 403, 'Cloudflare 다른 웹사이트 ' + r.status);
  r = await W.default.fetch(new Request('https://relay.example/api/rank', { method: 'POST', body: '{}' }), env);
  check(r.status === 200 && !r.headers.get('access-control-allow-origin'), 'Cloudflare Origin 없는 요청(관리 도구) ' + r.status);
  r = await W.default.fetch(new Request('https://relay.example/api/rank', { method: 'OPTIONS', headers: { Origin: GH } }), env);
  check(r.status === 204 && r.headers.get('access-control-allow-origin') === GH, 'Cloudflare OPTIONS ' + r.status);
  r = await W.default.fetch(new Request('https://relay.example/api/rank', { headers: { Origin: GH } }), env);
  check(r.status === 404, 'Cloudflare GET ' + r.status);
  r = await post('/api/rank', '{"x":"' + 'a'.repeat(9000) + '"}');
  check(r.status === 413, 'Cloudflare 너무 긴 본문 ' + r.status);
  r = await post('/api/rank', '{"x":"' + '가'.repeat(3000) + '"}');
  check(r.status === 413, 'Cloudflare 바이트로 너무 긴 본문 ' + r.status);
  let pulls = 0;   // 길이를 알리지 않고 끝없이 오는 본문 — 한도를 넘으면 그만 읽어야 함
  const endless = new ReadableStream({ pull(c) { pulls++; c.enqueue(new TextEncoder().encode('a'.repeat(1024))); } });
  r = await W.default.fetch(new Request('https://relay.example/api/rank', { method: 'POST', body: endless, duplex: 'half', headers: { Origin: GH } }), env);
  check(r.status === 413 && pulls < 20, 'Cloudflare 길이 모르는 긴 본문 ' + r.status + ' ' + pulls);
  r = await W.default.fetch(new Request('https://relay.example/api/rank', { method: 'POST', body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"week":')); c.enqueue(new TextEncoder().encode('0}')); c.close(); } }), duplex: 'half', headers: { Origin: GH } }), env);
  check(r.status === 200, 'Cloudflare 나눠 온 짧은 본문 ' + r.status);
  r = await post('/api/x', {});
  check(r.status === 404, 'Cloudflare 짧은 이름 ' + r.status);
  const M = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'league.js')).href);
  for (let i = 0; i < M.RATE.signup[0] - 1; i++) await post('/api/signup', { login: 'wrate' + i, pw: pwOf('w'), name: '일꾼' + i, dojo: { none: true } });
  r = await post('/api/signup', { login: 'wrate9', pw: pwOf('w'), name: '일꾼아홉', dojo: { none: true } });
  check(r.status === 429, 'Cloudflare 접속 주소별 가입 제한 ' + r.status);
  r = await W.default.fetch(new Request('https://relay.example/'), env);
  check(r.status === 200, 'Cloudflare 첫 주소 ' + r.status);
  return 'ok';
}

/* ── 4 게임 화면 ── */
async function client() {
  let now = Date.now();
  const L = await attachLeague({ now: () => now, file: ':memory:', adminKey: '' });
  const server = http.createServer((q, s) => { if (!L.handle(q, s)) { s.writeHead(404); s.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  // 게임이 쓰는 입력칸 흉내
  const els = {};
  document.getElementById = (id) => (els[id] = els[id] || { id, value: '', style: {}, placeholder: '', addEventListener() {}, focus() {}, blur() {}, setAttribute() {}, getAttribute() { return null; } });
  vm.runInThisContext(`for (const b of TEXT_BOXES) b.init();`);
  Object.assign(location, { hostname: 'localhost', host: '127.0.0.1:' + port, origin: 'http://127.0.0.1:' + port, protocol: 'http:' });
  const G = vm.runInThisContext(`({ Game, Account, store, LoginScene, SignupScene, CodeScene, RecoverScene, ProfileScene, RankScene, RecordScene, ModeScene, TitleScene,
    BracketScene, PhotoScene, Net, NameBox, DojoBox, LoginBox, PwBox, Pw2Box, Pw3Box, RcBox, lgTourLine, leagueUrl, OnlineScene, STANCES })`);
  const { Game, Account, store } = G;
  const Input = vm.runInThisContext('Input');
  const draw = () => Game.draw(fakeCtx);
  const btn = (scene, id, f = () => true) => {
    const b = (scene.buttons || []).find((x) => x.id === id && f(x));
    if (!b) throw new Error(`${id} 버튼이 없음`);
    return b;
  };
  const press = (scene, id, f) => { const b = btn(scene, id, f); Game.click(b.x + b.w / 2, b.y + b.h / 2); draw(); };
  const put = (box, v) => { box.el.value = v; };
  const step = (sec) => { for (let i = 0; i < sec * 60; i++) { Game.update(1 / 60); Input.endStep(); } draw(); };
  const scene = () => Game.scene;
  const pendOf = (login) => { const all = store.get('pendingWins', []); return (Array.isArray(all) && all.find((p) => p.login === login)) || null; };
  const PW = 'test-pass-1', PW2 = 'test-pass-2', PW3 = 'test-pass-3';

  try {
    // 처음 — 계정이 없으면 로그인 화면
    check(!Account.on && !Account.guest && store.get('name', null) === null && store.get('best', null) === null && store.get('online', null) === null && store.get('league', 0) === 1
      && Game.name === '' && Game.titles === 0 && Game.color === 'blue', '옛 기록 지우기 (설정은 남김) ' + JSON.stringify({ name: store.get('name', null), best: store.get('best', null), color: Game.color }));
    Game.go(G.ModeScene);
    draw();
    check(scene() === G.LoginScene, '처음 화면이 로그인이 아님');
    // 계정 만들기
    press(G.LoginScene, 'signup');
    check(scene() === G.SignupScene && G.SignupScene.step === 1, '계정 만들기 화면');
    put(G.LoginBox, 'Tester_1'); put(G.PwBox, PW); put(G.Pw2Box, 'other');
    press(G.SignupScene, 'next');
    check(G.SignupScene.step === 1 && /다릅니다/.test(G.SignupScene.msg), '다른 두 비밀번호 ' + G.SignupScene.msg);
    put(G.PwBox, PW); put(G.Pw2Box, PW);
    press(G.SignupScene, 'next');
    check(G.SignupScene.step === 2, '2단계로 ' + G.SignupScene.msg);
    put(G.NameBox, 'ㄱ');
    press(G.SignupScene, 'next');
    check(G.SignupScene.step === 2 && G.SignupScene.msg, '낱자 이름');
    put(G.NameBox, '시험  선수');
    press(G.SignupScene, 'next');
    check(G.SignupScene.step === 3 && G.SignupScene.form.name === '시험 선수', '3단계로');
    const pk = G.SignupScene.picker, area = G.SignupScene.area;
    const pickBtn = (id, v) => { const b = pk.buttons(area).find((x) => x.id === id && (v === undefined || x.v === v)); if (!b) throw new Error('도장 고르기 버튼 ' + id + ' ' + v); Game.click(b.x + b.w / 2, b.y + b.h / 2); draw(); };
    pickBtn('sido', '전남·광주');
    pickBtn('sigungu', '광주 동구');
    await until(() => pk.list, 3000, '도장 목록');
    check(pk.list.length === 0, '빈 지역 도장 목록');
    draw();
    pickBtn('new');
    put(G.DojoBox, '빛고을 검도관');
    pickBtn('add');
    check(G.SignupScene.step === 4 && G.SignupScene.form.dojo.isNew && G.SignupScene.form.dojo.sigungu === '광주 동구', '새 도장 고름');
    press(G.SignupScene, 'stance', (b) => b.stance === 'jodan');
    check(Game.stance === 'jodan', '가입 때 자세');
    press(G.SignupScene, 'next');
    await until(() => scene() !== G.SignupScene || (!G.SignupScene.busy && G.SignupScene.msg), 8000, '가입');
    check(scene() === G.CodeScene && Account.on, '가입 뒤 복구 코드 화면 ' + G.SignupScene.msg);
    const code = G.CodeScene.code;
    check(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) && Account.user.login === 'tester_1' && Account.user.stance === 'jodan' && Account.user.dojo.name === '빛고을 검도관' && Game.name === '시험 선수' && Game.dojo === '빛고을 검도관', '가입한 정보 ' + JSON.stringify(Account.user));
    check(G.PwBox.el.value === '' && G.Pw2Box.el.value === '', '숨긴 비밀번호 칸이 지워지지 않음');
    check(G.SignupScene.form.pw === '' && G.SignupScene.form.pw2 === '', '가입 화면을 나가도 비밀번호가 남음');
    step(0.3);
    press(G.CodeScene, 'done');
    check(scene() === G.CodeScene, '복구 코드를 너무 빨리 넘김');
    step(1.2);
    press(G.CodeScene, 'done');
    check(scene() === G.ModeScene && G.CodeScene.code === '', '복구 코드 다음은 종목 화면 (코드는 지움)');
    // 대회 → 우승 → 기록·승단
    G.ModeScene.choose('solo');
    check(scene() === G.TitleScene && !G.NameBox.rect && !G.DojoBox.rect, '계정이 있으면 이름·도장 칸을 숨김');
    G.TitleScene.start();
    const T = Game.tour;
    check(scene() === G.BracketScene && T.league && T.league.state === 'starting', '대회 표 받기 시작');
    draw();
    await T.league.p;
    check(T.league.state === 'open' && /^[A-Za-z0-9]{20}$/.test(T.league.ticket), '대회 표 ' + JSON.stringify(T.league));
    draw();
    now += 61e3;
    T.champion = true;
    Account.winTour(T);
    Account.winTour(T);   // 두 번 불러도 한 번
    await until(() => Account.result && Account.result.state !== 'sending', 5000, '우승 기록');
    const res = Account.result;
    check(res.state === 'ok' && eq(res.promoted, { from: 1, to: 2 }) && res.win.pts === 10 && Account.user.dan === 2 && Account.user.solo === 1 && !pendOf('tester_1'), '우승 기록 ' + JSON.stringify(res));
    G.PhotoScene.next();
    check(scene() === G.RecordScene && !Game.tour, '시상식 다음은 우승 기록 화면');
    step(1);
    press(G.RecordScene, 'rank');
    check(scene() === G.RankScene, '기록 화면에서 랭킹으로');
    await until(() => G.RankScene.data, 3000, '랭킹');
    draw();
    const rk = G.RankScene.data;
    check(rk.rows.length === 1 && rk.rows[0].name === '시험 선수' && rk.rows[0].mine && rk.rows[0].dojo === '빛고을 검도관' && rk.rows[0].area === '광주 동구' && rk.rows[0].dan === 2, '랭킹 ' + JSON.stringify(rk.rows));
    check(btn(G.RankScene, 'prevWeek').off && btn(G.RankScene, 'nextWeek').off, '처음 주에는 앞뒤 주가 없음');
    press(G.RankScene, 'back');
    check(scene() === G.ModeScene, '랭킹에서 종목으로');
    draw();
    // 온라인 대전 — 두 사람 모두 로그인했으면 두 기기가 결과를 알리고, 맞으면 이긴 사람에게 1점 (상대 기기는 API로 흉내)
    {
      const NL = vm.runInThisContext('({ netLeague, netLeagueText, netVersusLine, netKey, Net, NET_KEY_RE, OnlineResultScene })');
      const rival = (await L.league.handle('signup', { login: 'rival_1', pw: pwOf('rival_1'), name: '맞수', dojo: { none: true }, stance: 'chudan' }, { ip: '10.9.9.9' })).body;
      const rivalSays = (key, won) => L.league.handle('duel', { token: rival.token, key, won }, { ip: '10.9.9.9' }).then((r) => r.body);
      const k0 = NL.netKey();
      check(NL.NET_KEY_RE.test(k0) && k0 !== NL.netKey(), '시합 열쇠 모양 ' + k0);
      const w0 = Account.user.week.pts;
      const result = (won) => ({ playerWon: won, draw: false, forfeited: false, playerPoints: won ? ['men', 'kote'] : [], oppPoints: won ? [] : ['men', 'kote'], encho: false });
      NL.Net.opp = { name: '맞수', dojo: '', stance: 'chudan', dan: 1, acct: true };
      check(/이기면 \+1점/.test(NL.netVersusLine()), '준비 화면 랭킹 줄 ' + NL.netVersusLine());
      // 내가 이기고 먼저 알림 → 기다림 → 상대 기기가 진 것을 알림 → 다시 물어 +1점
      const k1 = NL.netKey(), r1 = result(true);
      r1.league = NL.netLeague(k1, r1);
      await until(() => r1.league.state !== 'sending', 3000, '온라인 결과 알림');
      check(r1.league.state === 'wait' && /기다리는/.test(NL.netLeagueText(r1).text), '먼저 알린 쪽은 기다림 ' + JSON.stringify(r1.league));
      Game.go(NL.OnlineResultScene, r1);
      draw();
      check((await rivalSays(k1, false)).state === 'ok', '상대 기기(진 쪽) 알림');
      await until(() => r1.league.state !== 'wait', 5000, '다시 묻기');
      draw();
      check(r1.league.state === 'ok' && r1.league.pts === 1 && Account.user.week.pts === w0 + 1 && Account.user.week.net === 1 && /랭킹 \+1점 · 이번 주/.test(NL.netLeagueText(r1).text),
        '온라인 승리 +1점 ' + JSON.stringify(r1.league) + ' ' + NL.netLeagueText(r1).text);
      // 상대 기기가 먼저 알렸으면 바로 정해짐 — 진 시합은 화면에 랭킹 줄이 없음
      const k2 = NL.netKey(), r2 = result(false);
      await rivalSays(k2, true);
      r2.league = NL.netLeague(k2, r2);
      await until(() => r2.league.state !== 'sending', 3000, '진 쪽 알림');
      check(r2.league.state === 'ok' && r2.league.pts === 0 && NL.netLeagueText(r2).text === '' && Account.user.week.pts === w0 + 1, '진 시합 ' + JSON.stringify(r2.league));
      // 두 기기 결과가 다르면 기록 안 함 — 까닭을 보여 줌
      const k3 = NL.netKey(), r3 = result(true);
      await rivalSays(k3, true);
      r3.league = NL.netLeague(k3, r3);
      await until(() => r3.league.state !== 'sending', 3000, '다른 결과 알림');
      check(r3.league.state === 'no' && /결과가 달라/.test(NL.netLeagueText(r3).text) && Account.user.week.pts === w0 + 1, '두 기기 결과가 다름 ' + JSON.stringify(r3.league));
      // 상대 기기의 결과가 끝내 안 오면 '오면 점수가 들어갑니다' — 나중에 오면 서버가 그대로 셈
      Account.duelWaits = [10, 10];
      const k4 = NL.netKey(), r4 = result(true);
      r4.league = NL.netLeague(k4, r4);
      await until(() => r4.league.state === 'later', 3000, '상대 결과가 안 옴');
      check(/오면 점수가/.test(NL.netLeagueText(r4).text), '상대 결과가 안 옴 ' + NL.netLeagueText(r4).text);
      check((await rivalSays(k4, false)).state === 'ok' && L.db.one("SELECT COUNT(*) AS n FROM wins w JOIN users u ON u.id = w.user_id WHERE u.login = 'tester_1' AND w.mode = 'net'").n === 2, '늦게 온 상대 결과로 셈');
      // 다시 묻기도 요청 줄에 섬 — 앞 요청(자세 저장 등)이 끝나기 전에는 묻지 않음 (늦게 온 옛 내 정보가 새 값을 덮지 않게)
      Account.duelWaits = [30, 30, 30, 30, 30, 30];
      const k6 = NL.netKey(), r6 = result(true);
      r6.league = NL.netLeague(k6, r6);
      await until(() => r6.league.state === 'wait', 3000, '기다림');
      let release = null;
      Account.line(() => new Promise((res) => { release = res; }));
      await until(() => release, 3000, '줄 막기');
      await rivalSays(k6, false);
      await sleep(250);
      check(r6.league.state === 'wait', '줄이 막힌 동안은 다시 묻지 않음 ' + JSON.stringify(r6.league));
      release();
      await until(() => r6.league.state !== 'wait', 3000, '줄이 풀린 뒤 다시 묻기');
      check(r6.league.state === 'ok' && r6.league.pts === 1, '줄이 풀리면 다시 물어 +1점 ' + JSON.stringify(r6.league));
      // 기다리는 사이 연결이 끊기면 '확인하지 못함' — 상대 기기의 알림으로 점수는 들어갔을 수 있어 빨간 글('기록 안 됨')이 아님
      const realWait = Account.retryWait, realUrl7 = global.leagueUrl;
      Account.retryWait = 10;
      const k7 = NL.netKey(), r7 = result(true);
      r7.league = NL.netLeague(k7, r7);
      await until(() => r7.league.state === 'wait', 3000, '기다림');
      global.leagueUrl = () => 'http://127.0.0.1:1';
      check((await rivalSays(k7, false)).state === 'ok', '상대 기기는 알림');
      await until(() => r7.league.state !== 'wait', 8000, '끊긴 다시 묻기');
      global.leagueUrl = realUrl7;
      Account.retryWait = realWait;
      const t7 = NL.netLeagueText(r7);
      check(r7.league.state === 'unknown' && /확인하지 못했습니다/.test(t7.text) && t7.color !== vm.runInThisContext('COLORS.red'), '끊기면 확인하지 못함 ' + JSON.stringify(r7.league));
      check(L.db.one("SELECT COUNT(*) AS n FROM wins w JOIN users u ON u.id = w.user_id WHERE u.login = 'tester_1' AND w.mode = 'net'").n === 4, '점수는 서버에 들어감');
      Account.duelWaits = [1000, 2000, 3000, 5000, 8000, 12000];
      // 상대가 손님 · 비김 · 열쇠 없음
      NL.Net.opp.acct = false;
      const r5 = result(true);
      r5.league = NL.netLeague(NL.netKey(), r5);
      check(r5.league.state === 'opp-guest' && /손님/.test(NL.netLeagueText(r5).text) && /손님/.test(NL.netVersusLine()), '상대가 손님 ' + JSON.stringify(r5.league));
      NL.Net.opp.acct = true;
      check(NL.netLeague(NL.netKey(), Object.assign(result(false), { draw: true })) === null && NL.netLeague('', result(true)) === null, '비김·열쇠 없음은 알리지 않음');
      check(/로그인하면/.test(NL.netLeagueText({ playerWon: true, league: { state: 'guest' } }).text), '손님 승리 글');
      NL.Net.opp = null;
      Game.go(G.ModeScene);
      draw();
    }
    // 탈락 — 대회 표를 닫음
    G.ModeScene.choose('team');
    G.TitleScene.start();
    const T2 = Game.tour;
    await T2.league.p;
    Game.quitTour();
    await until(() => L.db.one('SELECT state FROM tickets WHERE id = ?', T2.league.ticket).state === 'lost', 3000, '탈락 표 닫기');
    Game.go(G.ModeScene);
    // 내 정보 — 이름·도장·자세·비밀번호
    press(G.ModeScene, 'account');
    check(scene() === G.ProfileScene, '내 정보 화면');
    draw();
    press(G.ProfileScene, 'name');
    put(G.NameBox, '새 이름');
    press(G.ProfileScene, 'saveName');
    await until(() => !G.ProfileScene.busy, 3000, '이름 바꾸기');
    check(Account.user.name === '새 이름' && Game.name === '새 이름' && G.ProfileScene.view === 'main', '이름 바꾸기 ' + G.ProfileScene.msg);
    press(G.ProfileScene, 'dojo');
    draw();
    const ppk = G.ProfileScene.picker, parea = G.ProfileScene.area;
    const nb = ppk.buttons(parea).find((x) => x.id === 'none');
    Game.click(nb.x + nb.w / 2, nb.y + nb.h / 2);
    check(G.ProfileScene.view === 'dojoOk' && G.ProfileScene.picked.none, '무소속 고름');
    draw();
    press(G.ProfileScene, 'saveDojo');
    await until(() => !G.ProfileScene.busy, 3000, '도장 바꾸기');
    check(Account.user.dojo === null && Game.dojo === '' && Account.user.dojoNext > now, '무소속으로 ' + G.ProfileScene.msg);
    check(btn(G.ProfileScene, 'dojo').off, '30일 안에는 도장 바꾸기 버튼이 흐림');
    G.ProfileScene.picked = { sido: '서울', sigungu: '종로구', name: '종로도장', isNew: true };
    G.ProfileScene.saveDojo();
    await until(() => !G.ProfileScene.busy, 3000, '도장 다시 바꾸기');
    check(/30일/.test(G.ProfileScene.msg) && !G.ProfileScene.msgOk && Account.user.dojo === null, '30일 안에 다시 바꾸기 ' + G.ProfileScene.msg);
    press(G.ProfileScene, 'stance', (b) => b.stance === 'nito');
    await Account.q;
    check(Game.stance === 'nito' && L.db.one('SELECT stance FROM users WHERE login = ?', 'tester_1').stance === 'nito', '자세 저장');
    press(G.ProfileScene, 'pw');
    put(G.PwBox, 'wrong-pass'); put(G.Pw2Box, PW2); put(G.Pw3Box, PW2);
    press(G.ProfileScene, 'savePw');
    await until(() => !G.ProfileScene.busy, 5000, '비밀번호 바꾸기');
    check(!G.ProfileScene.msgOk && /맞지 않/.test(G.ProfileScene.msg) && Account.on, '틀린 지금 비밀번호 ' + G.ProfileScene.msg);
    put(G.PwBox, PW);
    press(G.ProfileScene, 'savePw');
    await until(() => !G.ProfileScene.busy, 5000, '비밀번호 바꾸기');
    check(G.ProfileScene.msgOk && G.ProfileScene.view === 'main', '비밀번호 바꾸기 ' + G.ProfileScene.msg);
    // 로그아웃 → 로그인 (자세를 바꾸자마자 로그아웃 — 저장 중이던 것이 다음 로그인의 자세를 막지 않아야)
    check(store.get('sessionApi', '') === G.leagueUrl(), '로그인 표는 받은 서버 주소와 함께');
    press(G.ProfileScene, 'stance', (b) => b.stance === 'jodan');
    check(Account.stanceSaving === 1, '자세 저장 중');
    press(G.ProfileScene, 'logout');
    check(scene() === G.LoginScene && !Account.on && store.get('session', null) === null && store.get('sessionApi', null) === null && Game.name === '' && Account.stanceSaving === 0, '로그아웃');
    await Account.q;
    check(G.LoginBox.el.value === 'tester_1', '마지막 아이디를 채워 둠');
    put(G.PwBox, PW);
    press(G.LoginScene, 'login');
    await until(() => !G.LoginScene.busy, 5000, '옛 비밀번호 로그인');
    check(scene() === G.LoginScene && /맞지 않/.test(G.LoginScene.msg), '옛 비밀번호로 로그인됨 ' + G.LoginScene.msg);
    put(G.PwBox, PW2);
    press(G.LoginScene, 'login');
    await until(() => scene() !== G.LoginScene || !G.LoginScene.busy, 5000, '로그인');
    check(scene() === G.ModeScene && Account.on && Account.user.name === '새 이름' && Game.stance === Account.user.stance, '로그인 ' + G.LoginScene.msg + ' ' + Game.stance + '/' + Account.user.stance);
    G.ProfileScene.picked = null;
    Account.setStance('nito');
    await Account.q;
    // 인터넷이 끊긴 채 우승 → 다음에 열 때 다시 보냄
    G.ModeScene.choose('solo');
    G.TitleScene.start();
    const T3 = Game.tour;
    await T3.league.p;
    now += 61e3;
    const realUrl = global.leagueUrl;
    global.leagueUrl = () => 'http://127.0.0.1:1';
    T3.champion = true;
    Account.winTour(T3);
    await until(() => Account.result.state !== 'sending', 8000, '끊긴 우승');
    check(Account.result.state === 'later' && pendOf('tester_1') && pendOf('tester_1').ticket === T3.league.ticket, '끊긴 우승은 남겨 둠 ' + JSON.stringify(Account.result));
    G.PhotoScene.next();
    draw();
    global.leagueUrl = realUrl;
    Game.go(G.ModeScene);
    await until(() => !Account.retrying && !pendOf('tester_1'), 5000, '다시 보내기');
    check(Account.user.solo === 2 && /지난 우승/.test(Account.notice), '다시 보낸 우승 ' + Account.notice);
    draw();
    const realApi = global.lgApi;
    const userId = L.db.one('SELECT id FROM users WHERE login = ?', 'tester_1').id;
    const openTickets = () => L.db.all("SELECT id FROM tickets WHERE user_id = ? AND state = 'open'", userId).map((r) => r.id);
    try {
      // 서버가 잠깐 탈(503) — 우승은 남겨 두고, 그것을 못 보낸 채로는 새 대회 표를 받지 않음 (받으면 서버가 앞 표를 버림)
      G.ModeScene.choose('solo');
      G.TitleScene.start();
      const T4 = Game.tour;
      await T4.league.p;
      now += 61e3;
      global.lgApi = (action, body, ms) => (action === 'win' ? Promise.reject({ type: 'http', status: 503, code: 'server', msg: '서버 탈' }) : realApi(action, body, ms));
      T4.champion = true;
      Account.winTour(T4);
      await until(() => Account.result.state !== 'sending', 5000, '503 우승');
      check(Account.result.state === 'later' && pendOf('tester_1') && pendOf('tester_1').ticket === T4.league.ticket, '서버 탈(503)이면 우승을 남겨 둠 ' + JSON.stringify(Account.result));
      G.PhotoScene.next();
      G.ModeScene.choose('solo');
      G.TitleScene.start();
      const T5 = Game.tour;
      await T5.league.p;
      check(T5.league.state === 'fail' && /앞 대회 우승/.test(T5.league.msg) && eq(openTickets(), [T4.league.ticket]), '못 보낸 우승이 있으면 새 대회 표를 받지 않음 ' + JSON.stringify(T5.league));
      draw();
      Game.quitTour();
      const stanceDb = () => L.db.one('SELECT stance FROM users WHERE id = ?', userId).stance;
      const before = stanceDb(), want = before === 'jodan' ? 'chudan' : 'jodan';
      Account.setStance(want);
      await Account.q;
      check(stanceDb() === before && Account.stanceLater && Game.stance === want && eq(openTickets(), [T4.league.ticket]), '못 보낸 우승이 있으면 자세를 서버에 바로 넣지 않음 ' + stanceDb());
      Account.fetchMe();
      await sleep(40);
      check(Game.stance === want, '서버의 옛 자세로 되돌리지 않음 ' + Game.stance);
      // 다른 아이디의 못 보낸 우승은 지우지 않음
      const otherP = { ticket: 'A'.repeat(20), mode: 'solo', at: Date.now() };
      store.set('pendingWins', store.get('pendingWins', []).concat([Object.assign({ login: 'other_id' }, otherP)]));
      Game.go(G.ModeScene);
      await Account.q;
      check(pendOf('other_id') && pendOf('other_id').ticket === otherP.ticket && pendOf('tester_1'), '다른 아이디의 못 보낸 우승을 지움');
      // 객체의 기본 이름과 같은 아이디(constructor·__proto__)도 못 보낸 우승이 섞이지 않음
      const realLogin = Account.user.login, tk = 'B'.repeat(20);
      for (const id of ['constructor', '__proto__']) {
        Account.user.login = id;
        const none = Account.pending() === null;
        Account.setPending({ ticket: tk, mode: 'solo', at: Date.now() });
        const got = !!Account.pending() && Account.pending().ticket === tk && Array.isArray(store.get('pendingWins', null));
        Account.dropPending(id, tk);
        check(none && got && Account.pending() === null, '아이디 ' + id + '의 못 보낸 우승');
      }
      Account.user.login = realLogin;
      // 서버가 돌아옴 — 종목 화면을 거치지 않고 바로 새 대회를 시작해도 앞 우승부터 보냄
      global.lgApi = realApi;
      G.ModeScene.choose('solo');
      G.TitleScene.start();
      const T6 = Game.tour;
      await T6.league.p;
      check(T6.league.state === 'open' && !pendOf('tester_1') && Account.user.solo === 3 && /지난 우승/.test(Account.notice) && eq(openTickets(), [T6.league.ticket]), '새 대회 전에 앞 우승부터 ' + JSON.stringify(T6.league) + ' ' + Account.notice);
      check(stanceDb() === want && !Account.stanceLater && Account.user.stance === want, '미뤄 둔 자세는 대회 시작 때 들어감 ' + stanceDb());
      // 가운데 서버(공유기·방화벽 등)가 HTML로 403·404를 줌 — 우리 서버의 거절이 아니니 우승을 남겨 둠. 우리 서버가 거절하면 버림
      for (const st of [403, 404]) {
        store.set('pendingWins', [{ login: 'tester_1', ticket: 'C'.repeat(20), mode: 'solo', at: Date.now() }]);
        global.lgApi = (action, body, ms) => (action === 'win' ? Promise.reject({ type: 'http', status: st, code: 'http', msg: '가운데 서버' }) : realApi(action, body, ms));
        await Account.flushPending();
        check(pendOf('tester_1') && pendOf('tester_1').ticket === 'C'.repeat(20), `HTML ${st}이면 우승을 남겨 둠`);
      }
      global.lgApi = realApi;
      await Account.flushPending();
      check(!pendOf('tester_1'), '우리 서버가 거절한 우승은 버림');
      store.set('pendingWins', []);
      // 묻는 사이 바꾼 것 — 늦게 온 '내 정보' 답(옛 자세)이 새 자세를 덮지 않음
      global.lgApi = (action, body, ms) => (action === 'me' ? realApi(action, body, ms).then((r) => sleep(80).then(() => r)) : realApi(action, body, ms));
      const want2 = want === 'jodan' ? 'nito' : 'jodan';
      Account.fetchMe();
      await sleep(10);
      Account.setStance(want2);
      await Account.q;
      await sleep(120);
      check(Game.stance === want2 && Account.user.stance === want2 && stanceDb() === want2, '늦게 온 내 정보 답이 새 자세를 덮음 ' + Game.stance);
      // 자세를 빠르게 여러 번 — 첫 답이 온 뒤 처음 고른 자세로 돌아와도 마지막 선택이 남음
      global.lgApi = (action, body, ms) => (action === 'profile' ? sleep(30).then(() => realApi(action, body, ms)) : realApi(action, body, ms));
      const others = Object.keys(G.STANCES).filter((x) => x !== Account.user.stance);
      Account.setStance(others[0]);
      Account.setStance(others[1]);
      await until(() => Account.stanceSaving === 1, 5000, '첫 자세 답');
      Account.setStance(others[0]);
      await Account.q;
      check(stanceDb() === others[0] && Game.stance === others[0] && Account.user.stance === others[0], '빠르게 바꾼 자세의 마지막 선택이 남지 않음 ' + stanceDb() + ' ' + Game.stance);
      global.lgApi = realApi;
      // 표를 기다리는 사이 그만두고 새 대회 — 옛 요청(늦게 실패)이 다시 해 보며 새 대회 표를 버리지 않음
      Game.quitTour();
      let release = null;
      global.lgApi = (action, body, ms) => {
        if (action === 'start' && !release) return new Promise((_, no) => { release = () => no({ type: 'net', msg: '끊김' }); });
        return realApi(action, body, ms);
      };
      Account.retryWait = 10;
      G.ModeScene.choose('solo');
      G.TitleScene.start();
      const T7 = Game.tour;
      await until(() => release, 3000, '붙잡은 시작 요청');
      Game.quitTour();   // 표를 기다리는 중에 그만둠
      G.ModeScene.choose('team');
      G.TitleScene.start();
      const T8 = Game.tour;
      await sleep(30);
      check(T8.league.state === 'starting', '앞 요청이 끝나기 전에는 새 대회 표를 받지 않음');
      release();
      await T8.league.p;
      check(T7.league.state === 'fail' && T8.league.state === 'open' && eq(openTickets(), [T8.league.ticket]), '그만둔 대회는 다시 해 보지 않음 ' + JSON.stringify([T7.league, T8.league, openTickets()]));
      Game.quitTour();
      await sleep(30);
      check(openTickets().length === 0, '그만둔 대회 표를 닫음');
    } finally { global.lgApi = realApi; Account.retryWait = 2500; }
    // 내 정보에서 도장을 바꾸다 로그인이 풀림 → 로그인 화면 (내 정보를 다시 그리다 멈추지 않음)
    Game.go(G.ModeScene);
    Game.go(G.ProfileScene);
    await sleep(30);
    G.ProfileScene.picked = { none: true };
    G.ProfileScene.show('dojoOk');
    L.db.run('DELETE FROM sessions');
    G.ProfileScene.saveDojo();
    await until(() => scene() === G.LoginScene && !G.ProfileScene.busy, 5000, '도장 바꾸다 로그인 풀림');
    await sleep(20);
    check(!Account.on && !!G.LoginBox.rect && !!G.PwBox.rect && /풀렸/.test(G.LoginScene.msg), '도장 바꾸다 로그인 풀림 ' + G.LoginScene.msg);
    draw();
    put(G.PwBox, PW2);
    press(G.LoginScene, 'login');
    await until(() => scene() !== G.LoginScene || !G.LoginScene.busy, 5000, '다시 로그인');
    check(scene() === G.ModeScene && Account.on, '다시 로그인 ' + G.LoginScene.msg);
    Game.go(G.RankScene);
    Account.expired();   // 불러오는 사이 로그인이 풀림 (랭킹 화면에서는 그대로 머묾)
    await until(() => !G.RankScene.loading, 5000, '로그인이 풀린 뒤 랭킹');
    check(scene() === G.RankScene && G.RankScene.data && !G.RankScene.data.me && !G.RankScene.err, '로그인이 풀린 뒤 랭킹을 다시 불러옴');
    Game.go(G.ModeScene);
    put(G.PwBox, PW2);
    press(G.LoginScene, 'login');
    await until(() => scene() !== G.LoginScene || !G.LoginScene.busy, 5000, '또 로그인');
    check(scene() === G.ModeScene && Account.on, '또 로그인 ' + G.LoginScene.msg);
    // 같은 브라우저의 다른 탭에서 다른 계정으로 로그인함 — 이 탭의 늦은 답이 그 계정의 저장된 정보를 덮거나 지우지 않음
    const tabTok = 'T'.repeat(32), tabUser = Object.assign({}, Account.user, { login: 'other_tab', name: '다른탭' });
    store.set('session', tabTok);
    store.set('user', tabUser);
    Account.apply(Object.assign({}, Account.user), Account.token);
    check(store.get('user', {}).login === 'other_tab', '다른 탭의 계정 정보를 덮음');
    Account.setStance(Object.keys(G.STANCES).find((x) => x !== Account.user.stance));
    await Account.q;
    check(store.get('user', {}).login === 'other_tab', '자세 저장이 다른 탭의 계정 정보를 덮음');
    // 대회 준비 화면에서 로그인이 풀림 → 로그인 화면 (다른 탭의 로그인은 지우지 않음)
    G.ModeScene.choose('solo');
    check(scene() === G.TitleScene, '대회 준비 화면');
    Account.expired();
    check(scene() === G.LoginScene && store.get('session', '') === tabTok && store.get('user', {}).login === 'other_tab', '로그인이 풀린 탭이 다른 탭의 로그인을 지움');
    put(G.PwBox, PW2);
    press(G.LoginScene, 'login');
    await until(() => scene() !== G.LoginScene || !G.LoginScene.busy, 5000, '탭 시험 뒤 로그인');
    check(scene() === G.ModeScene && Account.on && store.get('session', '') === Account.token && store.get('user', {}).login === Account.user.login, '다시 로그인한 탭이 저장소를 가짐');
    // 온라인 방 고르기에서 로그인이 풀림 → 방은 그대로, 이름·도장 칸은 손님용으로
    Game.go(G.OnlineScene);
    const boxesBefore = !!G.NameBox.rect;
    Account.expired();
    check(scene() === G.OnlineScene && !boxesBefore && !!G.NameBox.rect && !!G.DojoBox.rect && !G.OnlineScene.buttons.some((b) => b.id === 'profile'), '온라인에서 로그인이 풀리면 손님 이름 칸');
    Game.go(G.ModeScene);
    check(scene() === G.LoginScene, '손님도 계정도 아니면 로그인 화면');
    put(G.PwBox, PW2);
    press(G.LoginScene, 'login');
    await until(() => scene() !== G.LoginScene || !G.LoginScene.busy, 5000, '온라인 시험 뒤 로그인');
    check(scene() === G.ModeScene && Account.on, '온라인 시험 뒤 로그인 ' + G.LoginScene.msg);
    // 자동 시험(?auto)에서는 랭킹전·계정 단추가 없고 서버에 묻지 않음
    Game.auto = true;
    Game.go(G.ModeScene);
    const autoBtns = G.ModeScene.buttons.map((b) => b.id);
    const autoErr = await global.lgApi('rank', {}).then(() => null, (e) => e);
    Game.auto = false;
    Game.go(G.ModeScene);
    check(!autoBtns.includes('rank') && !autoBtns.includes('account') && autoBtns.includes('manual') && autoErr && autoErr.type === 'auto' && G.ModeScene.buttons.some((b) => b.id === 'rank'), '자동 시험의 랭킹전 단추 ' + autoBtns.join(','));
    // 로그인 풀림 (다른 곳에서 비밀번호를 찾음 등) → 로그인 화면
    L.db.run('DELETE FROM sessions');
    Account.refreshed = false;
    Game.go(G.ModeScene);
    await until(() => scene() === G.LoginScene, 5000, '로그인 풀림');
    check(!Account.on && /풀렸/.test(G.LoginScene.msg), '로그인 풀림 알림 ' + G.LoginScene.msg);
    // 비밀번호 찾기
    press(G.LoginScene, 'recover');
    check(scene() === G.RecoverScene, '비밀번호 찾기 화면');
    put(G.RcBox, code.toLowerCase().replace(/-/g, ' ')); put(G.PwBox, PW3); put(G.Pw2Box, PW3);
    press(G.RecoverScene, 'go');
    await until(() => scene() !== G.RecoverScene || !G.RecoverScene.busy, 5000, '비밀번호 찾기');
    check(scene() === G.CodeScene && G.CodeScene.code !== code && Account.on, '비밀번호 찾기 ' + G.RecoverScene.msg);
    step(1.5);
    press(G.CodeScene, 'done');
    // 온라인 대전 이름표에 단
    const me = G.Net.me();
    check(me.name === '새 이름' && me.dan === 2 && me.dojo === '', '온라인 이름표 ' + JSON.stringify(me));
    check(G.Net.profile({ name: 'x', dan: 99 }).dan === 8 && G.Net.profile({ name: 'x', dan: 'ㄱ' }).dan === 0 && G.Net.profile({ name: 'x' }).dan === 0, '상대 단 거르기');
    const weirdP = G.Net.profile({ name: { toString: 1 }, dojo: { toString: 1 }, dan: { valueOf: 1, toString: 1 }, stance: { toString: 1 } });
    check(weirdP.name === '상대' && weirdP.dojo === '' && weirdP.dan === 0 && weirdP.stance === 'chudan', '상대가 보낸 이상한 값 ' + JSON.stringify(weirdP));
    // 계정 지우기
    Game.go(G.ProfileScene);
    press(G.ProfileScene, 'del');
    put(G.PwBox, PW3);
    press(G.ProfileScene, 'delGo');
    check(G.ProfileScene.armed && Account.on, '한 번 누르면 확인만');
    press(G.ProfileScene, 'delGo');
    await until(() => scene() !== G.ProfileScene || !G.ProfileScene.busy, 5000, '계정 지우기');
    check(scene() === G.LoginScene && !Account.on && !L.db.one('SELECT id FROM users WHERE login = ?', 'tester_1'), '계정 지우기 ' + G.ProfileScene.msg);
    // 손님
    press(G.LoginScene, 'guest');
    check(scene() === G.ModeScene && Account.guest && store.get('guest', false) === true, '손님으로');
    draw();
    G.ModeScene.choose('solo');
    check(!!G.NameBox.rect && !!G.DojoBox.rect, '손님은 이름·도장 칸');
    put(G.NameBox, '손님선수');
    G.TitleScene.start();
    check(!Game.tour.league && Game.name === '손님선수' && store.get('name', '') === '손님선수', '손님 대회는 기록 안 함');
    draw();
    Game.quitTour();
    // 서버가 꺼져 있어도 손님 게임은 됨, 랭킹 화면은 알림
    global.leagueUrl = () => 'http://127.0.0.1:1';
    Game.go(G.RankScene);
    await until(() => G.RankScene.err, 5000, '랭킹 실패');
    draw();
    check(btn(G.RankScene, 'reload'), '다시 불러오기 버튼');
    global.leagueUrl = realUrl;
    const UP = vm.runInThisContext('URL_PARAMS'), PROD = vm.runInThisContext('LEAGUE_PROD');
    const urlFor = (v) => { UP.set('api', v); const u = G.leagueUrl(); UP.delete('api'); return u; };
    check(urlFor('https://evil.example') === location.origin && urlFor(PROD + '/') === PROD && urlFor('http://localhost:8787/') === 'http://localhost:8787'
      && urlFor('http://localhost.evil.example') === location.origin && urlFor('javascript:alert(1)') === location.origin, '?api=는 올린 서버나 내 컴퓨터 서버만');
    // 손님 → 로그인 화면에서 확인하는 동안에는 Esc로 못 나감 (늦게 온 답이 계정을 바꾸지 않게)
    Game.go(G.ModeScene);
    press(G.ModeScene, 'account');
    check(scene() === G.LoginScene && G.LoginScene.from, '손님 → 로그인 화면');
    put(G.LoginBox, 'nobody_here'); put(G.PwBox, PW);
    press(G.LoginScene, 'login');
    check(G.LoginScene.busy, '로그인 확인 중');
    Input.vpress('Escape');
    Game.update(1 / 60);
    Input.endStep();
    check(scene() === G.LoginScene, '확인하는 동안 Esc로 못 나감');
    await until(() => !G.LoginScene.busy, 5000, '없는 아이디 로그인');
    Input.vpress('Escape');
    Game.update(1 / 60);
    Input.endStep();
    check(scene() === G.ModeScene && !Account.on && Account.guest, '확인이 끝나면 Esc로 나감');
  } finally { server.close(); }
  return 'ok';
}

module.exports = async function leagueTest() {
  const t0 = Date.now();
  const parts = [['서버 규칙', rules], ['온라인 대전', duels], ['HTTP', httpLayer], ['Cloudflare 쪽', worker], ['게임 화면', client]];
  for (const [name, fn] of parts) {
    const n0 = fails.length, t = Date.now();
    try { await fn(); } catch (e) { fails.push(name + ' 멈춤 — ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' / ') : e)); }
    console.log(name, fails.length === n0 ? '통과' : `실패 ${fails.length - n0}`, `(${Date.now() - t}ms)`);
  }
  for (const f of fails) console.log('  !!', f);
  console.log(fails.length ? `실패 ${fails.length}개` : '모두 통과', `(${((Date.now() - t0) / 1000).toFixed(1)}초)`);
  return fails.length === 0;
};
