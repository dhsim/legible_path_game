import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STR } from '../src/i18n.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

// 화면에 보이는 글에 소프트 하이픈·보이지 않는 글자가 없어야 함(좁은 화면에서 'com-pletely' 처럼 낱말이 쪼개져 보였다)
test('화면 글에 소프트 하이픈, 너비 없는 공백 같은 보이지 않는 글자가 없음', () => {
  const bad = /[\u00AD\u200B-\u200D\u2060\uFEFF]/;
  const walk = (v, path) => {
    if (typeof v === 'string') assert.ok(!bad.test(v), `${path} has an invisible character`);
    else if (typeof v === 'function') assert.ok(!bad.test(String(v)), `${path} has an invisible character`);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(STR, 'STR');
});

test('좁은 화면에서 6단계 척도는 두 줄(--nm 칸)로 놓고, 한국어는 낱말 단위로 줄을 바꿈', () => {
  const css = read('../src/style.css'), main = read('../src/main.js');
  assert.match(css, /@media \(max-width: 520px\) \{ \.likert\.labeled \{ grid-template-columns: repeat\(var\(--nm, var\(--n\)\)/);
  assert.match(main, /--nm:/);
  assert.match(css, /:lang\(ko\) body \{ word-break: keep-all/);
});

// 목적지 고르기: '고른 목적지' 줄과 오류 줄은 자리를 미리 잡은 칸 안에 있고, 이 칸이 버튼보다 위에 있어 줄이 생겨도 버튼이 움직이지 않음
test('목적지 고르기 화면은 상태 줄 자리를 미리 잡아 둠', () => {
  const css = read('../src/style.css'), main = read('../src/main.js');
  assert.match(css, /\.goal-status \{[^}]*min-height: 3\.2em/);
  assert.match(main, /<div class="goal-status"><p id="picked"><\/p><p id="err" class="error"><\/p><\/div>\s*<button class="primary" id="go" disabled>/);
});

// 조작 연습(연습 1/2)의 다음 버튼은 회전·확대 완료와 상관없이 바로 누를 수 있어야 함
// (카카오톡 인앱 브라우저 등에서 핀치 확대가 동작하지 않아도 참가자가 막히지 않게)
test('조작 연습 다음 버튼은 회전·확대 완료 여부와 상관없이 활성화됨', () => {
  const main = read('../src/main.js');
  assert.match(main, /<button class="primary" id="controlNext">\$\{esc\(L\.controlsNext\)\}<\/button>/);
  assert.doesNotMatch(main, /\$\('controlNext'\)\.disabled/);
});

// 기본 정보 화면의 전화번호는 선택 입력이며, 경품 전송용이고 비워 두어도 된다
test('기본 정보 화면에 선택 전화번호 칸과 경품 전송 안내가 있다', () => {
  const main = read('../src/main.js');
  assert.match(main, /id="phone"/);
  assert.match(main, /type="tel"/);
  assert.match(main, /maxlength="40"/);
  assert.match(main, /\$\{L\.phoneHint\}/);
  assert.equal(STR.ko.phone, '전화번호 (선택)');
  assert.match(STR.ko.phoneHint, /경품 전송/);
  assert.match(STR.ko.phoneHint, /미작성하셔도 됩니다/);
  assert.equal(STR.en.phone, 'Phone number (optional)');
  assert.match(STR.en.phoneHint, /prize/);
  assert.match(STR.ko.note, /경품 추첨용 전화번호는 원하실 때만 선택 입력/);
  assert.match(STR.ko.privacyDetails, /선택 입력한 전화번호는 경품 전달에만 사용하며, 전달 후 삭제합니다/);
  assert.match(STR.en.privacyDetails, /used only to deliver the prize and is deleted afterward/);
});

