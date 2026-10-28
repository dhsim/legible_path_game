import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskOrderForRow, STUDY_TASKS, ATI, ATTN, ATI_PAGE } from '../lib/config.js';

// 작업 순서 배정(시트 행 번호 → AB/BA): 4명씩 ABBA, BAAB 를 번갈아 씀(owner 결정 2026-10-21)
test('첫 세션(2행)부터 ABBA BAAB ABBA … 순서', () => {
  assert.equal(Array.from({ length: 12 }, (_, i) => taskOrderForRow(i + 2)).map((o) => o[0]).join(''), 'ABBABAABABBA');
});

test('어느 4명 묶음에서도 AB 2명·BA 2명, 묶음 안 자리마다 두 묶음에 걸쳐 AB·BA 가 1명씩', () => {
  const orders = Array.from({ length: 400 }, (_, i) => taskOrderForRow(i + 2));
  for (let b = 0; b < 100; b++) assert.equal(orders.slice(4 * b, 4 * b + 4).filter((o) => o === 'AB').length, 2, `block ${b}`);
  for (let pos = 0; pos < 4; pos++) for (let b = 0; b < 100; b += 2) assert.notEqual(orders[4 * b + pos], orders[4 * (b + 1) + pos], `pos ${pos} block ${b}`);
});

test('행 번호가 아니면 배정하지 않음(화면이 무작위로 대신함)', () => {
  for (const r of [null, undefined, 1, 0, -3, 2.5, '5', NaN]) assert.equal(taskOrderForRow(r), null, String(r));
});

test('본 실험 작업은 2개(owner 결정 2026-10-21)', () => assert.equal(STUDY_TASKS.length, 2));

test('지시 응답 문항은 ATI 5번과 6번 사이에 한 번, 답은 6점 안의 값', () => {
  assert.deepEqual(ATI_PAGE, ['ati_01', 'ati_02', 'ati_03', 'ati_04', 'ati_05', 'attn_01', 'ati_06', 'ati_07', 'ati_08', 'ati_09']);
  assert.ok(Number.isInteger(ATTN.answer) && ATTN.answer >= 1 && ATTN.answer <= ATI.points);
});
