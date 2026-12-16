'use strict';
/* 공용 도구 — 수학, 저장, 글꼴, 붓글씨 그리기 */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const signOf = (v) => (v < 0 ? -1 : 1);
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const easeIn = (t) => t * t;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
/* 받침에 따라 조사 고르기 — josa('홍길동', '이', '가') → '이'. 끝 글자가 한글이 아니면 '이(가)' */
function josa(word, a, b) {
  const c = String(word).trim().slice(-1).charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? a : b;
  return a + '(' + b + ')';
}
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const chance = (p) => Math.random() < p;

function shuffle(arr, rnd = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function weighted(obj) {
  let total = 0;
  for (const k in obj) total += obj[k];
  let r = Math.random() * total;
  for (const k in obj) { r -= obj[k]; if (r <= 0) return k; }
  return Object.keys(obj)[0];
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const URL_PARAMS = new URLSearchParams(location.search);
const DEBUG = URL_PARAMS.has('debug');

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('kendo.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('kendo.' + key, JSON.stringify(value)); } catch (e) { /* 저장 불가 환경 */ }
  },
  del(key) {
    try { localStorage.removeItem('kendo.' + key); } catch (e) { /* 저장 불가 환경 */ }
  },
};

/* 궁서체 — 윈도우 '궁서', 맥 'GungSeo', 그 외에는 웹 글꼴로 대체 */
const FONT_FAMILY = "Gungsuh, '궁서', GungSeo, '궁서체', 'Song Myung', serif";
const font = (size, weight = 'normal') => `${weight} ${size}px ${FONT_FAMILY}`;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* 붓글씨 느낌 글자: 번짐 그림자 + 테두리 + 채움 */
function brushText(ctx, text, x, y, size, o = {}) {
  ctx.save();
  ctx.font = font(size, o.weight || 'bold');
  ctx.textAlign = o.align || 'center';
  ctx.textBaseline = o.baseline || 'middle';
  ctx.globalAlpha = o.alpha === undefined ? 1 : o.alpha;
  if (o.glow) {
    ctx.shadowColor = o.glow;
    ctx.shadowBlur = size * 0.35;
  }
  if (o.stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = o.strokeWidth || Math.max(2, size * 0.12);
    ctx.strokeStyle = o.stroke;
    ctx.strokeText(text, x, y);
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = o.color || COLORS.ink;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/* 먹 붓으로 그은 띠 (구호 배경 등). seed가 같으면 모양이 같음 */
const _swipeCache = new Map();
function inkSwipe(ctx, cx, cy, w, h, color, seed = 1, alpha = 1) {
  const key = seed + ':' + Math.round(w) + ':' + Math.round(h);
  let pts = _swipeCache.get(key);
  if (!pts) {
    const r = seeded(seed * 7919 + 13);
    const top = [], bot = [];
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const taper = Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.02)) * 0.35 + 0.65;
      const x = -w / 2 + t * w + (r() - 0.5) * w * 0.02;
      top.push([x, -h / 2 * taper + (r() - 0.5) * h * 0.18]);
      bot.push([x, h / 2 * taper + (r() - 0.5) * h * 0.18]);
    }
    pts = { top, bot, flecks: Array.from({ length: 9 }, () => [(r() - 0.5) * w * 1.05, (r() - 0.5) * h * 1.3, r() * h * 0.06 + 1]) };
    _swipeCache.set(key, pts);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts.top[0][0], pts.top[0][1]);
  for (const p of pts.top) ctx.lineTo(p[0], p[1]);
  for (let i = pts.bot.length - 1; i >= 0; i--) ctx.lineTo(pts.bot[i][0], pts.bot[i][1]);
  ctx.closePath();
  ctx.fill();
  for (const f of pts.flecks) {
    ctx.beginPath();
    ctx.arc(f[0], f[1], f[2], 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* 붉은 낙관(도장) */
function sealStamp(ctx, x, y, size, text, o = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(o.rot || -0.06);
  ctx.globalAlpha = o.alpha === undefined ? 0.92 : o.alpha;
  ctx.fillStyle = o.color || COLORS.red;
  roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.08);
  ctx.fill();
  ctx.strokeStyle = '#f3e7d3';
  ctx.lineWidth = Math.max(1.5, size * 0.04);
  roundRect(ctx, -size / 2 + size * 0.08, -size / 2 + size * 0.08, size * 0.84, size * 0.84, size * 0.05);
  ctx.stroke();
  ctx.fillStyle = '#f7eedf';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  if (chars.length <= 1) {
    ctx.font = font(size * 0.62, 'bold');
    ctx.fillText(text, 0, size * 0.04);
  } else {
    // 두 글자면 위아래, 네 글자면 2×2
    const fs = size * (chars.length <= 2 ? 0.38 : 0.34);
    ctx.font = font(fs, 'bold');
    if (chars.length <= 2) {
      ctx.fillText(chars[0], 0, -size * 0.19);
      ctx.fillText(chars[1], 0, size * 0.21);
    } else {
      ctx.fillText(chars[0], size * 0.19, -size * 0.19);
      ctx.fillText(chars[1], size * 0.19, size * 0.21);
      ctx.fillText(chars[2], -size * 0.19, -size * 0.19);
      ctx.fillText(chars[3] || '', -size * 0.19, size * 0.21);
    }
  }
  ctx.restore();
}

/* 한지 질감 배경 (한 번 만들어 재사용) */
let _paperPattern = null;
function paperFill(ctx, x, y, w, h, tint) {
  if (!_paperPattern) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = COLORS.paper;
    g.fillRect(0, 0, 256, 256);
    const r = seeded(42);
    for (let i = 0; i < 2600; i++) {
      const v = r();
      g.fillStyle = v < 0.5 ? `rgba(120,95,60,${0.03 + r() * 0.05})` : `rgba(255,255,255,${0.05 + r() * 0.08})`;
      g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1);
    }
    g.strokeStyle = 'rgba(140,110,70,0.10)';
    for (let i = 0; i < 70; i++) {
      g.lineWidth = 0.4 + r() * 0.6;
      g.beginPath();
      const sx = r() * 256, sy = r() * 256;
      g.moveTo(sx, sy);
      g.quadraticCurveTo(sx + (r() - 0.5) * 40, sy + (r() - 0.5) * 40, sx + (r() - 0.5) * 70, sy + (r() - 0.5) * 70);
      g.stroke();
    }
    _paperPattern = ctx.createPattern(c, 'repeat');
  }
  ctx.save();
  ctx.fillStyle = _paperPattern;
  ctx.fillRect(x, y, w, h);
  if (tint) {
    ctx.fillStyle = tint;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

/* 오늘 날짜 (상장용) */
function koreanDate(d = new Date()) {
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}
