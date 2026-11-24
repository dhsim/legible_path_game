import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STR, EN_OPTIONS, TYPES } from '../src/i18n.js';
import { TYPE_TEXT } from '../src/result_text.js';
import { METRICS } from '../lib/metrics.js';
import { LANGS, AGE_RANGES, MAJORS, ACADEMIC_STATUS, ROBOT_EXPERIENCE_KINDS, ROBOT_USE_FREQ, PATH_REASONS, ORDER_REASONS, LOOK_AT, ATI, ATTN, ATI_PAGE, PTT, ROBOT_TRUST } from '../lib/config.js';

// 영어 화면에서 빠진 글이 없어야 함(빠지면 화면에 undefined 가 보임). 작업 이름·목적지 이름은 test/tasks.test.js 가 본다
const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? `array${v.length}` : typeof v === 'object' ? shape(v) : typeof v === 'function' ? `fn${v.length}` : typeof v]));

test('언어마다 화면 글의 항목과 인자 수가 같음', () => {
  assert.deepEqual(Object.keys(STR), LANGS);
  assert.deepEqual(shape(STR.en), shape(STR.ko));
});

test('영어 화면에 선택지, 유형, 결과 글이 모두 있음', () => {
  for (const v of [...AGE_RANGES, ...MAJORS, ...ACADEMIC_STATUS, ...ROBOT_EXPERIENCE_KINDS, ...ROBOT_USE_FREQ, ...PATH_REASONS, ...ORDER_REASONS, ...LOOK_AT]) assert.ok(EN_OPTIONS[v], v);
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

test('게임 전 척도: 두 언어 모두 문항마다 글이 있고, 응답 단계 이름 수가 척도 점수 수와 같으며, 지시 응답 문항이 가리키는 단계 이름이 그 답의 이름', () => {
  for (const l of LANGS) {
    const L = STR[l];
    assert.deepEqual(Object.keys(L.items).sort(), [...ATI_PAGE, ...PTT.items.map((i) => i.key), ...ROBOT_TRUST.items.map((i) => i.key)].sort(), l);
    assert.equal(L.scales.ati.labels.length, ATI.points);
    assert.equal(L.scales.ptt.labels.length, PTT.points);
    assert.equal(L.scales.robotTrust.labels.length, ROBOT_TRUST.points);
    assert.ok(L.items[ATTN.key].includes(L.scales.ati.labels[ATTN.answer - 1]), `${l}: attention item must name answer ${ATTN.answer}`);
  }
});

// 참가자에게 전체 작업 수를 알리지 않음(owner 결정 2026-11-06): 눈에 띄는 수(7)를 넣어도 소개문과 작업 제목에 나오지 않아야 함
test('소개문과 작업 제목에 전체 작업 수가 나오지 않음', () => {
  for (const l of LANGS) {
    assert.ok(!STR[l].intro(7, 5, 13).includes('7'), `${l} intro`);
    assert.ok(!STR[l].taskTitle(1, 7, 'x').includes('7'), `${l} taskTitle`);
  }
});

// 동의 안내에 보관 기간과 문의처가 두 언어 모두 보이는 글(note)과 저장 정보 자세히(privacyDetails)에 있어야 함
test('동의 안내에 보관 기간(1년)과 연구팀 문의처가 있음', () => {
  for (const l of LANGS) for (const k of ['note', 'privacyDetails']) {
    assert.ok(STR[l][k].includes('eaudechance@yonsei.ac.kr'), `${l}.${k} contact`);
    assert.ok(l === 'ko' ? STR[l][k].includes('1년') : /one year/.test(STR[l][k]), `${l}.${k} retention`);
  }
});

// pause/resume button labels and the after-finish study notice exist in both languages
test('pause labels and debrief exist in both languages, debrief has the same number of paragraphs', () => {
  for (const l of LANGS) {
    assert.ok(STR[l].pauseMotion && STR[l].resumeMotion, l + ' pause labels');
    assert.ok(STR[l].debriefTitle && Array.isArray(STR[l].debrief) && STR[l].debrief.length > 0, l + ' debrief');
  }
  assert.equal(STR.ko.debrief.length, STR.en.debrief.length);
});
