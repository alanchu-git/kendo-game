'use strict';
/* 토너먼트 — 32명 개인전, 32강부터 결승까지 다섯 경기. 플레이어 말고는 모두 NPC, NPC끼리의 경기는 결과만 계산 */

const NAME_POOL = {
  family: ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '전', '홍', '유', '고', '문', '양', '손', '배', '백', '허', '남', '노'],
  given: ['도윤', '서준', '하준', '민준', '지호', '현우', '준서', '건우', '우진', '성민', '재원', '동현', '태윤', '승현', '지훈', '민성', '정우', '시우', '윤호', '태경',
    '형준', '상훈', '영재', '기현', '진혁', '세찬', '수호', '한결', '은찬', '동욱', '지성', '경민', '채윤', '서연', '지민', '하은', '수빈', '예린', '다현', '보람'],
  region: ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '수원', '춘천', '청주', '전주', '포항', '제주', '원주', '창원', '안동', '목포', '강릉'],
  hall: ['청운', '백록', '송학', '태극', '무심', '정심', '한빛', '진검', '명덕', '화랑', '청룡', '해동', '일심', '충무', '성검', '무영', '도담', '솔뫼'],
};

/* NPC 자세 인원 — STANCE_ODDS 비율대로 n명을 나눔. 소수점 아래로 남는 자리는 남은 몫이 큰 자세부터 한 명씩 (31명이면 중단 19 · 상단 6 · 이도류 6) */
function stanceCounts(n) {
  const keys = Object.keys(STANCE_ODDS), total = keys.reduce((s, k) => s + STANCE_ODDS[k], 0);
  const exact = keys.map((k) => (STANCE_ODDS[k] / total) * n), c = {};
  keys.forEach((k, i) => { c[k] = Math.floor(exact[i]); });
  const short = n - keys.reduce((s, k) => s + c[k], 0);
  keys.map((k, i) => [k, exact[i] - c[k]]).sort((a, b) => b[1] - a[1]).slice(0, short).forEach(([k]) => c[k]++);
  return c;
}

class Tournament {
  constructor(playerName, playerColor, playerStance = 'chudan', playerDojo = '') {
    this.size = 1 << ROUND_NAMES.length;   // 출전 선수 수 (32명)
    this.playerColor = playerColor;
    this.player = { name: playerName, aff: playerDojo || '도전자', dan: 0, isPlayer: true, rating: 4.5, stance: playerStance };
    const used = new Set([playerName]);
    const npcs = [];
    // 자세는 비율대로 인원을 맞춰 차례로 나눠 줌 — 대진 자리는 아래에서 섞음
    const counts = stanceCounts(this.size - 1);
    const stances = Object.keys(counts).flatMap((k) => Array(counts[k]).fill(k));
    while (npcs.length < this.size - 1) {
      const name = pick(NAME_POOL.family) + pick(NAME_POOL.given);
      if (used.has(name)) continue;
      used.add(name);
      const dan = randInt(3, 6);
      npcs.push({
        name, dan,
        aff: `${pick(NAME_POOL.region)} ${pick(NAME_POOL.hall)}검도관`,
        style: pick(Object.keys(AI_STYLES)),
        stance: stances[npcs.length],
        look: pick(LOOKS.options),
        rating: dan + rand(-0.8, 0.8),
      });
    }
    shuffle(npcs);
    this.entrants = npcs;
    this.entrants.splice(randInt(0, this.size - 1), 0, this.player);
    this.rounds = [this.entrants.slice()];   // 라운드마다 남은 선수 (대진 순서)
    this.results = [];                        // 라운드마다 경기 결과 [{a, b, winner, score:[a점, b점]}]
    this.round = 0;
    this.lost = false;
    this.champion = false;
  }

  get list() { return this.rounds[this.round]; }

  opponent() {
    const L = this.list, i = L.indexOf(this.player);
    return L[i ^ 1];
  }

  /* 플레이어 경기가 끝나면 이번 라운드의 다른 경기들도 결과를 정함 */
  finishRound(playerWon, myScore, oppScore) {
    const L = this.list, res = [];
    for (let i = 0; i < L.length; i += 2) {
      const a = L[i], b = L[i + 1];
      if (a === this.player || b === this.player) {
        const me = a === this.player;
        const winner = playerWon ? this.player : (me ? b : a);
        res.push({ a, b, winner, score: me ? [myScore, oppScore] : [oppScore, myScore] });
      } else res.push(this.simulate(a, b));
    }
    this.results[this.round] = res;
    if (!playerWon) { this.lost = true; return; }
    this.rounds[this.round + 1] = res.map((r) => r.winner);
    this.round++;
    if (this.round >= ROUND_NAMES.length) this.champion = true;
  }

  simulate(a, b) {
    const p = clamp(0.5 + (a.rating - b.rating) * 0.13, 0.15, 0.85);
    const winner = Math.random() < p ? a : b;
    const ws = Math.random() < 0.18 ? 1 : 2;
    const ls = ws === 2 && Math.random() < 0.45 ? 1 : 0;
    return { a, b, winner, score: winner === a ? [ws, ls] : [ls, ws] };
  }
}
