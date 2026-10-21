import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STR, GOAL_NAMES, EN_OPTIONS, EN_METRICS, EN_TYPES } from '../src/i18n.js';
import { TYPE_TEXT } from '../src/result_text.js';
import { LANGS, METRICS, TENDENCY, AGE_RANGES, ROBOT_EXP, PATH_REASONS, ORDER_REASONS, LOOK_AT } from '../lib/config.js';

// 영어 화면에서 빠진 글이 없어야 함(빠지면 화면에 undefined 가 보임)
const d = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? shape(v) : typeof v === 'function' ? `fn${v.length}` : typeof v]));

test('언어마다 화면 글의 항목과 인자 수가 같음', () => {
  assert.deepEqual(Object.keys(STR), LANGS);
  assert.deepEqual(shape(STR.en), shape(STR.ko));
});

test('영어 화면에 선택지, 숫자 이름, 유형, 결과 글, 목적지 이름이 모두 있음', () => {
  for (const v of [...AGE_RANGES, ...ROBOT_EXP, ...PATH_REASONS, ...ORDER_REASONS, ...LOOK_AT]) assert.ok(EN_OPTIONS[v], v);
  for (const m of METRICS) assert.equal(EN_METRICS[m.key].length, 2, m.key);
  for (const k of [...Object.keys(TENDENCY), 'mixed', 'none']) assert.ok(EN_TYPES[k]?.name, k);
  assert.deepEqual(Object.keys(TYPE_TEXT), LANGS);
  assert.deepEqual(shape(TYPE_TEXT.en), shape(TYPE_TEXT.ko));
  for (const l of LANGS) assert.equal(new Set(GOAL_NAMES[l].slice(0, d.goals.length)).size, d.goals.length, l);
});
