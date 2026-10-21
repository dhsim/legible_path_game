import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STR, EN_OPTIONS, TYPES } from '../src/i18n.js';
import { TYPE_TEXT } from '../src/result_text.js';
import { METRICS } from '../lib/metrics.js';
import { LANGS, AGE_RANGES, ROBOT_EXP, PATH_REASONS, ORDER_REASONS, LOOK_AT } from '../lib/config.js';

// 영어 화면에서 빠진 글이 없어야 함(빠지면 화면에 undefined 가 보임). 작업 이름·목적지 이름은 test/tasks.test.js 가 본다
const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? `array${v.length}` : typeof v === 'object' ? shape(v) : typeof v === 'function' ? `fn${v.length}` : typeof v]));

test('언어마다 화면 글의 항목과 인자 수가 같음', () => {
  assert.deepEqual(Object.keys(STR), LANGS);
  assert.deepEqual(shape(STR.en), shape(STR.ko));
});

test('영어 화면에 선택지, 유형, 결과 글이 모두 있음', () => {
  for (const v of [...AGE_RANGES, ...ROBOT_EXP, ...PATH_REASONS, ...ORDER_REASONS, ...LOOK_AT]) assert.ok(EN_OPTIONS[v], v);
  for (const l of LANGS) for (const k of ['mixed', 'none']) assert.ok(TYPES[l][k]?.name, `${l} ${k}`);
  assert.deepEqual(Object.keys(TYPE_TEXT), LANGS);
  assert.deepEqual(shape(TYPE_TEXT.en), shape(TYPE_TEXT.ko));
});

test('지표마다 두 언어의 이름, 단위, 화면 글이 모두 있고 모양이 같음', () => {
  for (const m of Object.values(METRICS)) {
    for (const l of LANGS) {
      assert.ok(m.label[l] && m.unit[l], `${m.key} ${l}`);
      for (const k of ['ask', 'best', 'bar', 'type', 'line', 'title']) assert.ok(m.text[l][k], `${m.key}.text.${l}.${k}`);
      assert.ok(m.text[l].about.length >= 1 && typeof m.text[l].note === 'string', m.key);
    }
    assert.deepEqual(shape(m.text.en), shape(m.text.ko), m.key);
    assert.equal(Boolean(m.text.en.note), Boolean(m.text.ko.note), m.key);
  }
});
