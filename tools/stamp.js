/* 올리기 전에 — index.html의 js·css 주소 뒤에 ?v=버전(지금 시각)을 붙임   node tools/stamp.js
   GitHub Pages는 파일을 10분 동안 캐시에 두게 해서, 그대로 올리면 휴대폰이 새로고침해도 예전 파일을 쓰거나
   예전 파일과 새 파일을 섞어 쓸 수 있음. 주소가 바뀌면 새로고침 한 번에 모두 새 파일을 받음.
   버전은 제목 화면 오른쪽 위에도 나옴 (screens.js BUILD) */
const fs = require('fs'), path = require('path');
const file = path.join(__dirname, '..', 'index.html');
const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
const v = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
let n = 0;
const html = fs.readFileSync(file, 'utf8').replace(/((?:src|href)=")((?:js|css)\/[\w.-]+\.(?:js|css))(?:\?v=[\w-]*)?"/g, (m, attr, url) => {
  n++;
  return `${attr}${url}?v=${v}"`;
});
fs.writeFileSync(file, html);
console.log(`index.html: 파일 ${n}개에 ?v=${v}`);
