# 전국 사회인 검도 대회 (kendo-game)

브라우저에서 도는 1대1 검도 시합 게임. 빌드 도구 없이 바닐라 JS + Canvas(논리 크기 1280×720)이고, 클래식 `<script>`들이 전역 하나를 같이 쓴다. main에 푸시하면 GitHub Pages(https://alanchu-git.github.io/kendo-game/)에 바로 올라간다.

- 로컬 실행: `node tools/serve.js` (포트 5317, 온라인 중계 서버와 랭킹전 서버도 같이 뜸 — 랭킹전 저장소는 메모리)
- 시험: `node tools/sim.js flow 4`, `teamflow 4`, `matches 4`, `online 20 4 3`, `relay 6`, `league` 등 (tools/sim.js 맨 위 설명 참고)
- 랭킹전(계정·승단·주간 랭킹): 규칙은 `server/league.js` 하나를 Cloudflare(`worker.js`의 LeagueObject)와 로컬(`tools/league-dev.js`, node:sqlite)이 같이 쓴다. 게임 쪽은 `js/league.js`. 관리 도구 `tools/admin.js`는 서버에 ADMIN_KEY가 있어야 하는데, 열쇠를 정해 넣는 것(`npx wrangler secret put ADMIN_KEY`)은 사용자가 한다. 실서버에 계정을 만들거나 로그인하지 않는다.
- 온라인 중계 서버: `server/` (Cloudflare Workers + Durable Objects, 무료 플랜). 방 규칙은 `server/room.js` 하나를 Cloudflare(`worker.js`)와 로컬(`tools/relay-dev.js`)이 같이 쓴다. 올리기는 `server` 폴더에서 `npx wrangler deploy` (README '중계 서버 올리기') — 계정 로그인은 사용자가 한다. 올리면 하던 온라인 시합이 끊긴다.
- 커밋 직전: `node tools/stamp.js` (index.html의 js·css 주소에 ?v=버전을 붙임)
- promo/(홍보 그림)는 git에 넣지 않는다.
- 화면 글·주석·README는 쉬운 우리말로 쓴다.

## 작업 규칙: Claude 제작 → Codex 2차 검증

1. 기능을 끝내고 시험이 통과하면, 커밋하기 전에 Codex 리뷰를 돌린다.
   ```bash
   bash tools/codex-review.sh            # 커밋 전 변경분
   bash tools/codex-review.sh <커밋>     # 그 커밋 이후 전체 + 커밋 전 변경분
   ```
   리뷰 기준은 AGENTS.md에 있다. Windows에서는 `codex review --uncommitted`가 샌드박스 정책 때문에 git을 실행하지 못하므로, 스크립트가 diff를 뽑아 stdin으로 넘긴다. 몇 분 걸리니 타임아웃을 넉넉히 준다.
2. Codex 지적은 하나씩 판단해 반영한다. 반영하지 않는 항목은 이유를 사용자에게 보고한다.
3. 반영한 뒤 시험을 다시 돌리고, 리뷰 결과 요약을 커밋 메시지에 남긴다.
4. 커밋·푸시는 사용자가 요청할 때만 한다 (푸시하면 바로 공개 사이트에 반영된다).
