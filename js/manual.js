'use strict';
/*
 * 조작 설명서 — 첫 화면의 '조작키 보기', 일시정지 메뉴의 '조작 설명'(H)에서 엶. 지금 화면 위에 겹쳐 그림
 *  쪽마다 [이름, 설명] 줄. 이름·설명은 글 하나이거나 [키보드일 때, 터치일 때] 두 가지
 *  touchRows가 있는 쪽은 터치일 때 줄을 통째로 바꿈
 *  글이 많으면 칸에 맞을 때까지 글자를 줄임
 */
const MANUAL_PAGES = [
  {
    tab: '기본 조작',
    rows: [
      ['A · D', '앞뒤로 이동. 화면 기준이라 A는 늘 왼쪽, D는 늘 오른쪽입니다. 치고 빠져나가 서로 자리가 바뀌어도 그대로입니다.'],
      ['W · S', '옆걸음. 상대와 같은 줄에 서야 칼이 맞습니다. 줄이 어긋나면 화면 아래 거리 막대가 주황색으로 알려 줍니다.'],
      ['J · K · L', 'J 손목, K 머리, L 허리. 허리는 오른쪽 위에서 비스듬히 베어 상대 오른쪽 허리를 칩니다.'],
      ['Space', '누르고 있는 동안 막기. 상대가 치는 머리·손목 쪽으로 칼이 저절로 옮겨 갑니다.'],
      ['Esc', '일시정지. 일시정지 메뉴에서 H는 이 조작 설명, Q는 기권하고 처음으로, Esc는 계속하기입니다.'],
      ['M', '소리 켜기·끄기.'],
      ['Enter', '다음 화면으로. 시합 앞뒤의 례·발도·납도는 아무 키나 누르면 건너뜁니다.'],
    ],
    touchRows: [
      ['이동 막대', '화면 왼쪽 아무 데나 대고 밀면 손가락 자리에 막대가 생깁니다. 좌우로 밀면 앞뒤, 위아래로 밀면 옆걸음입니다.'],
      ['같은 줄', '상대와 같은 줄에 서야 칼이 맞습니다. 줄이 어긋나면 화면 아래 거리 막대가 주황색으로 알려 줍니다.'],
      ['치기 버튼', '오른쪽의 머리·손목·허리 버튼. 허리는 오른쪽 위에서 비스듬히 베어 상대 오른쪽 허리를 칩니다.'],
      ['막기 버튼', '누르고 있는 동안 막기. 상대가 치는 머리·손목 쪽으로 칼이 저절로 옮겨 갑니다.'],
      ['‖ 버튼', '오른쪽 위. 일시정지 — 계속하기 · 조작 설명 · 기권 · 소리.'],
      ['화면 누르기', '시합 앞뒤의 례·발도·납도 건너뛰기, 끝난 시합 넘기기.'],
      ['가로 화면', '가로로 들고 합니다. 세로로 들면 시합이 멈춥니다.'],
    ],
  },
  {
    tab: '거리·득점',
    rows: [
      ['한 판', '심판 세 명 가운데 두 명 이상이 깃발을 들면 한 판입니다. 두 판을 먼저 따면 이깁니다.'],
      ['거리', '화면 아래 거리 막대의 표시가 밝은 칸에 들어왔을 때 치면 완벽한 거리입니다. 너무 멀면 칼끝만 스치고, 너무 가까우면 칼 밑동으로 칩니다.'],
      ['거리 이름', '원간 — 먼 거리 · 일족일도 — 한 발 들어가 칠 거리 · 근간 — 너무 가까운 거리(빼면서 치기 거리).'],
      ['빈틈', '상대가 다가오는 순간, 칼을 드는 순간, 헛치고 자세를 되찾는 중이 크게 열립니다. 가만히 겨누는 상대에게는 잘 안 들어갑니다(손목이 비교적 잘 들어감).'],
      ['빠져나가기', ['머리·허리가 맞으면 상대 옆을 지나 쭉 빠져나간 뒤 돌아서고, 서로 자리가 바뀝니다. W·S를 누른 채 치면 그쪽으로 비스듬히 들어가 그쪽 옆으로 빠져나갑니다.',
        '머리·허리가 맞으면 상대 옆을 지나 쭉 빠져나간 뒤 돌아서고, 서로 자리가 바뀝니다. 이동 막대를 위아래로 민 채 치면 그쪽 옆으로 빠져나갑니다.']],
      ['몸받음', '손목이나 너무 붙어서 친 타격은 그대로 들어가 몸으로 부딪히고, 코등이 싸움이 됩니다.'],
      ['등 뒤', '빠져나간 상대가 돌아서기 전에는 칠 곳이 없어 무효입니다. 대신 돌아서는 0.3초 동안은 빈틈이 큽니다.'],
    ],
  },
  {
    tab: '막기·받아치기',
    rows: [
      ['막기', ['Space를 누르고 있으면 상대가 치는 머리·손목 쪽으로 칼이 저절로 옮겨 가 막습니다. 막는 동안은 발이 느려집니다.',
        '막기 버튼을 누르고 있으면 상대가 치는 머리·손목 쪽으로 칼이 저절로 옮겨 가 막습니다. 막는 동안은 발이 느려집니다.']],
      ['허리는 못 막음', '손을 들어 막는 동안 허리는 오히려 활짝 열립니다.'],
      ['튕겨내기', ['상대 칼이 닿기 직전(0.22초 안)에 Space를 누르면 칼을 튕겨 내고, 상대 자세가 크게 무너집니다.',
        '상대 칼이 닿기 직전(0.22초 안)에 막기 버튼을 누르면 칼을 튕겨 내고, 상대 자세가 크게 무너집니다.']],
      ['받아치기', '막아 낸 뒤 0.5초 안에 치면 거리가 저절로 넉넉하게 맞춰집니다. 붙은 거리에서도 들어갑니다.'],
      ['받아허리', ["막아서 '막았다 — L!'이 뜨면 0.5초 안에 L(쉬움). 상대가 칼을 드는 순간 바로 L도 됩니다(어려움). 받아 막고 손목을 돌려 허리를 베며 빠져나갑니다.",
        '막기를 누른 채 허리 쪽으로 손가락을 밀기. 막아 낸 직후 허리 버튼 둘레가 붉게 깜박일 때 하면 쉽습니다. 받아 막고 손목을 돌려 허리를 베며 빠져나갑니다.']],
      ['물고 물림', '머리·손목은 막기에 막히고, 막기는 허리에 뚫리고, 허리는 느려서 먼저 들어오는 머리·손목에 집니다.'],
      ['막히면', '머리·손목이 막히면 그대로 밀고 들어가 코등이 싸움이 됩니다. 처음 0.5초쯤은 천천히 들어오니, 막은 쪽은 그 사이에 받아치세요. 받아치면 들어오던 몸이 멈춥니다.'],
    ],
  },
  {
    tab: '코등이 싸움',
    rows: [
      ['들어가기', '몸이 붙으면(같은 줄에서 몸 중심 1m 안) 저절로 손을 낮추고 코등이를 맞댑니다. 막기 중이어도 들어갑니다.'],
      ['빼면서 치기', ['뒤로 누른 채 J·K·L — 크게 물러나며 칩니다. 뒤는 상대 반대쪽입니다(내가 왼쪽에 있으면 A, 오른쪽에 있으면 D).',
        '이동 막대를 뒤로(상대 반대쪽) 당긴 채 치기 — 크게 물러나며 칩니다.']],
      ['밀기', ['앞으로 누르기. 다 밀면 상대 자세가 0.5초 무너져 머리·손목이 열립니다. 대신 미는 동안과 그 뒤 잠깐은 내 손이 올라가 허리가 열립니다.',
        '이동 막대를 앞으로 밀기. 다 밀면 상대 자세가 0.5초 무너져 머리·손목이 열립니다. 대신 미는 동안과 그 뒤 잠깐은 내 손이 올라가 허리가 열립니다.']],
      ['노릴 곳', '상대가 밀어 오면 빼면서 허리, 내가 밀어 무너뜨렸으면 빼면서 머리·손목이 잘 들어갑니다.'],
      ['헤어지기', ["뒤로만 누르면 스스로 물러나 헤어집니다. 붙은 채 10초가 지나면(쳐도 떨어지지 않으면 이어서 셈) 주심이 '헤어져'를 선고하고, 물러났다가 '계속'으로 다시 시작합니다.",
        "이동 막대를 뒤로만 당기면 스스로 물러나 헤어집니다. 붙은 채 10초가 지나면(쳐도 떨어지지 않으면 이어서 셈) 주심이 '헤어져'를 선고하고, 물러났다가 '계속'으로 다시 시작합니다."]],
      ['막기', ['들어가면 막기를 내립니다. 그 전부터 누르고 있던 Space는 상대가 칠 때만 칼을 들어 막고(튕겨내기는 안 됨), 떼었다가 새로 누르면 보통 막기입니다.',
        '들어가면 막기를 내립니다. 그 전부터 누르고 있던 막기 버튼은 상대가 칠 때만 칼을 들어 막고(튕겨내기는 안 됨), 손을 뗐다가 새로 누르면 보통 막기입니다.']],
      ['앞으로 치기', '붙은 채 앞으로 치면 너무 가까워 칼 밑동으로 칩니다. 빼면서 치세요.'],
    ],
  },
  {
    tab: '자세',
    rows: [
      ['고르기', () => {
        const c = stanceCounts((1 << ROUND_NAMES.length) - 1);
        const npc = `NPC는 대회마다 중단 ${c.chudan}명 · 상단 ${c.jodan}명 · 이도류 ${c.nito}명이 나옵니다.`;
        return [`첫 화면에서 중단·상단·이도류 가운데 고릅니다(↑·↓ 키로도). ${npc}`, `첫 화면에서 중단·상단·이도류 가운데 고릅니다. ${npc}`];
      }],
      ['중단', '칼끝을 상대 목에 겨누는 기본 자세. 가만히 겨누면 어설픈 머리·손목이 칼끝에 걸립니다.'],
      ['상단', '칼을 머리 위로 들고 왼발이 앞. 한 손으로 치는 머리·손목이 빠르고 약 0.3m 더 멀리 닿습니다. 칼끝으로 막지 못하고, 든 손목과 허리가 열립니다. 한 손 타격이라 조금 약합니다.'],
      ['이도류', '오른손 긴 칼은 상단, 왼손 짧은 칼은 겨눔. 짧은 칼이 어설픈 머리·손목을 걸어 막고, 막으면 바로 받아칠 수 있습니다. 두 손을 다 들어 허리가 활짝 열립니다. 득점은 긴 칼로만 인정합니다.'],
      ['상대 자세', '상단 상대는 머리 위로 든 왼손 손목과 허리를, 이도류 상대는 허리를 노리세요. 상단의 손목은 보통 손목보다 한 발 더 다가가야 맞습니다.'],
    ],
  },
  {
    tab: '경기 규칙',
    rows: [
      ['대회', () => `${ROUND_NAMES[0]}부터 결승까지 ${['한', '두', '세', '네', '다섯', '여섯', '일곱'][ROUND_NAMES.length - 1]} 경기를 치릅니다. 위 회전으로 올라갈수록 상대가 강해지고, 한 번이라도 지면 처음부터입니다.`],
      ['승패', '두 판을 먼저 따면 이깁니다. 시합 시간은 5분이고 겨루는 동안에만 시계가 갑니다. 시간이 끝나면 앞선 쪽이 이기고, 같으면 먼저 한 판을 따는 쪽이 이기는 연장입니다.'],
      ['판정', '심판 세 명 가운데 두 명 이상이 깃발을 들면 한 판. 0.12초 안에 둘 다 유효타를 내면 동시 타격으로 무효입니다.'],
      ['반칙', '발이 경계선 밖으로 완전히 나가면 장외 반칙입니다. 반칙이 두 번이면 상대에게 한 판을 줍니다.'],
      ['헤어져', "코등이 싸움으로 붙은 채 10초가 지나면 주심이 '헤어져'로 갈라놓습니다. 서로 떨어졌다가 다시 붙으면 처음부터 셉니다."],
      ['예법', '시합 앞뒤에 례·발도·납도를 합니다. 아무 키나 누르거나 화면을 누르면 건너뜁니다.'],
    ],
  },
];

const Manual = {
  on: false,
  page: 0,
  saved: null,     // 첫 화면의 이름·도장 입력칸 자리 — 설명서를 여는 동안 숨겼다가 되돌림
  cache: new Map(),
  open() {
    this.on = true;
    this.saved = null;
    if (Game.scene === TitleScene) {
      this.saved = TEXT_BOXES.map((b) => b.rect);
      for (const b of TEXT_BOXES) b.hide();
    }
  },
  close() {
    this.on = false;
    if (this.saved && Game.scene === TitleScene) TEXT_BOXES.forEach((b, i) => { if (this.saved[i]) b.show(this.saved[i]); });
    this.saved = null;
  },
  go(i) { this.page = (i + MANUAL_PAGES.length) % MANUAL_PAGES.length; },
  update() {
    if (Input.wasPressed('Escape') || Input.wasPressed('KeyH') || Input.wasPressed('Enter')) { this.close(); return; }
    if (Input.wasPressed('ArrowLeft') || Input.wasPressed('KeyA')) this.go(this.page - 1);
    if (Input.wasPressed('ArrowRight') || Input.wasPressed('KeyD')) this.go(this.page + 1);
    MANUAL_PAGES.forEach((_, i) => { if (Input.wasPressed('Digit' + (i + 1))) this.go(i); });
  },
  /* 버튼 자리 (그리기와 누르기가 같이 씀) */
  buttons() {
    const n = MANUAL_PAGES.length, w = 180, gap = 8, x0 = CONFIG.W / 2 - (n * w + (n - 1) * gap) / 2;
    return {
      tabs: MANUAL_PAGES.map((p, i) => ({ id: i, x: x0 + i * (w + gap), y: 98, w, h: 46, label: p.tab, size: Touch.on ? 22 : 20 })),
      close: { id: 'close', x: 1098, y: 34, w: 122, h: 48, label: '닫기', size: 22 },
    };
  },
  click(x, y) {
    const { tabs, close } = this.buttons();
    if (hitBtn(close, x, y)) { this.close(); return; }
    const t = tabs.find((b) => hitBtn(b, x, y));
    if (t) this.go(t.id);
  },
  /* 이 쪽 글 배치 — 칸(높이 avail)에 맞을 때까지 글자를 줄임 */
  layout(ctx, avail) {
    const touch = Touch.on, key = this.page + (touch ? 't' : 'k');
    if (this.cache.has(key)) return this.cache.get(key);
    const P = MANUAL_PAGES[this.page];
    const pickV = (v) => (typeof v === 'function' ? pickV(v()) : Array.isArray(v) ? v[touch ? 1 : 0] : v);
    const rows = ((touch && P.touchRows) || P.rows).map(([k, t]) => [pickV(k), pickV(t)]);
    let L = null;
    for (let s = touch ? 25 : 22; s >= 15; s--) {
      const lh = Math.round(s * 1.42), gap = Math.round(s * 0.7);
      const blocks = rows.map(([, t]) => textLines(ctx, t, 890, s));
      const h = blocks.reduce((a, b) => a + b.length * lh, 0) + gap * (rows.length - 1);
      L = { rows, blocks, s, lh, gap };
      if (h <= avail) break;
    }
    this.cache.set(key, L);
    return L;
  },
  draw(ctx) {
    const W = CONFIG.W, H = CONFIG.H, touch = Touch.on;
    ctx.save();
    ctx.fillStyle = 'rgba(14,9,5,0.66)';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    roundRect(ctx, 40, 22, W - 80, H - 44, 16);
    ctx.clip();
    paperFill(ctx, 40, 22, W - 80, H - 44);
    ctx.restore();
    ctx.strokeStyle = 'rgba(60,40,24,0.45)';
    ctx.lineWidth = 2;
    roundRect(ctx, 52, 34, W - 104, H - 68, 10);
    ctx.stroke();
    brushText(ctx, '조작 설명', W / 2, 62, 38);
    const { tabs, close } = this.buttons(), mx = Game.mouse.x, my = Game.mouse.y;
    for (const b of tabs) drawButton(ctx, Object.assign({ active: b.id === this.page }, b), hitBtn(b, mx, my));
    drawButton(ctx, close, hitBtn(close, mx, my));
    // 내용 — 왼쪽은 이름(붉은 글씨), 오른쪽은 설명
    const top = 170, bottom = touch ? 668 : 640;
    const L = this.layout(ctx, bottom - top);
    let y = top + L.lh / 2;
    L.rows.forEach(([k], i) => {
      if (i > 0) {
        const ly = Math.round(y - L.lh / 2 - L.gap / 2) + 0.5;
        ctx.strokeStyle = 'rgba(60,40,24,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(84, ly);
        ctx.lineTo(W - 84, ly);
        ctx.stroke();
      }
      brushText(ctx, k, 86, y, L.s, { align: 'left', color: COLORS.red });
      L.blocks[i].forEach((line, j) => brushText(ctx, line, 306, y + j * L.lh, L.s, { align: 'left', weight: 'normal' }));
      y += L.blocks[i].length * L.lh + L.gap;
    });
    if (!touch) brushText(ctx, `← → 쪽 넘기기 · 1~${MANUAL_PAGES.length} 바로 가기 · Esc 닫기`, W / 2, 664, 16, { weight: 'normal', color: '#5a4630' });
    ctx.restore();
  },
};
