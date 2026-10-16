import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSubmission, pickSubmission } from '../lib/validate.js';

const T = 1.79e12;
const paths = {
  version: 'mock-1',
  goals: [{ id: 'G1' }, { id: 'G2' }],
  segments: {
    'start>G1': [{ id: 'start>G1:direct' }, { id: 'start>G1:over' }],
    'G1>G2': [{ id: 'G1>G2:direct' }, { id: 'G1>G2:over' }],
  },
  practice: { candidates: [{ id: 'practice:direct' }, { id: 'practice:over' }] },
};
const shown = (a, b) => [{ cand_id: a, label: 'A', color: '#e4572e', pos: 0 }, { cand_id: b, label: 'B', color: '#2a9d8f', pos: 1 }];
const choice = (a, b, chosen, t) => ({ shown: shown(a, b), chosen, t_shown: t, t_confirm: t + 3000, decision_ms: 1500, play_events: [{ cand_id: chosen, t_start: t + 500, t_end: t + 2000 }] });
const good = () => ({
  submission_id: 'sub-1', browser_id: 'br-1', session_id: 'se-1', nickname: '로봇좋아', age_range: '20대', robot_exp: '조금',
  condition: 'numbers_shown', lang: 'ko', study_version: 'proto-0.2', data_version: 'mock-1', is_test: true, order: ['G1', 'G2'],
  practice: { phase: 'practice', ...choice('practice:direct', 'practice:over', 'practice:direct', T - 9000) },
  segments: [
    { index: 0, from: 'start', to: 'G1', t_goal_shown: T - 2000, goal_events: [{ to: 'G2', t: T - 1500 }, { to: 'G1', t: T - 500 }], ...choice('start>G1:direct', 'start>G1:over', 'start>G1:over', T) },
    { index: 1, from: 'G1', to: 'G2', t_goal_shown: T + 3500, goal_events: [{ to: 'G2', t: T + 3800 }], ...choice('G1>G2:over', 'G1>G2:direct', 'G1>G2:direct', T + 4000) },
  ],
  survey: { path_reason: '이동 시간', order_reason: '가까운 순서', clarity: 4, security: 5, frustration: 1, free_text: '' },
  timestamps: { start: T - 10000, survey_shown: T + 8000, survey_submit: T + 20000 },
  hidden_ms: 0,
});

test('정상 응답은 통과', () => assert.deepEqual(validateSubmission(good(), paths), []));

test('보여 주지 않은 후보를 고르면 거부', () => {
  const p = good(); p.segments[0].chosen = 'start>G1:inside';
  assert.ok(validateSubmission(p, paths).some((m) => m.includes('chosen was not shown')));
});

test('방문 순서와 구간 끝점이 다르면 거부', () => {
  const p = good(); p.segments[1].from = 'start';
  assert.ok(validateSubmission(p, paths).some((m) => m.includes('endpoints')));
});

test('목적지를 빠뜨린 순서, 중복 후보, 잘못된 배정은 거부', () => {
  const p = good(); p.order = ['G1']; p.segments = [p.segments[0]];
  assert.ok(validateSubmission(p, paths).some((m) => m.includes('every goal')));
  const q = good(); q.segments[0].shown[1].cand_id = 'start>G1:direct';
  assert.ok(validateSubmission(q, paths).some((m) => m.includes('duplicate')));
  const r = good(); r.segments[0].shown[1].label = 'A';
  assert.ok(validateSubmission(r, paths).some((m) => m.includes('labels')));
});

test('구조가 깨진 응답은 예외 없이 오류 목록을 돌려줌', () => {
  const p = good(); p.segments = [null, null];
  assert.doesNotThrow(() => validateSubmission(p, paths));
  assert.ok(validateSubmission(p, paths).length > 0);
  const q = good(); q.segments[0].shown = [null, null];
  assert.ok(validateSubmission(q, paths).some((m) => m.includes('shown invalid')));
});

test('닉네임 21자, 점수 범위 밖은 거부', () => {
  const p = good(); p.nickname = 'x'.repeat(21); p.survey.clarity = 6;
  const e = validateSubmission(p, paths);
  assert.ok(e.some((m) => m.startsWith('nickname')));
  assert.ok(e.some((m) => m.includes('clarity')));
});

test('화면 언어가 없거나 정해진 값이 아니면 거부하고, 저장 문서에 남김', () => {
  for (const lang of [undefined, 'jp', '']) assert.ok(validateSubmission({ ...good(), lang }, paths).includes('lang invalid'), String(lang));
  assert.deepEqual(validateSubmission({ ...good(), lang: 'en' }, paths), []);
  assert.equal(pickSubmission({ ...good(), lang: 'en' }).lang, 'en');
});

test('저장용 문서에는 정해진 필드만 남음', () => {
  const p = good(); p.ip = '1.2.3.4'; p.segments[0].extra = 'x'.repeat(1000); p.survey.secret = 'y';
  const d = pickSubmission(p);
  assert.equal(d.ip, undefined);
  assert.equal(d.segments[0].extra, undefined);
  assert.equal(d.survey.secret, undefined);
  assert.equal(d.segments[1].chosen, 'G1>G2:direct');
});

test('형식이 이상한 값과 보여 주지 않은 후보의 재생 기록은 예외 없이 거부', () => {
  const p = good(); p.segments[0].shown[0].color = { toString: null };
  assert.doesNotThrow(() => validateSubmission(p, paths));
  assert.ok(validateSubmission(p, paths).some((m) => m.includes('colors invalid')));
  const r = good(); r.segments[0].shown[0].pos = { toString: null };
  assert.doesNotThrow(() => validateSubmission(r, paths));
  assert.ok(validateSubmission(r, paths).some((m) => m.includes('positions invalid')));
  const q = good(); q.segments[0].play_events[0].cand_id = 'G1>G2:direct';
  assert.ok(validateSubmission(q, paths).some((m) => m.includes('play_events invalid')));
});

test('눌러 본 목적지 기록: 마지막이 도착점이어야 하고, 들른 곳은 안 되며, 저장 문서에 남음', () => {
  const a = good(); a.segments[0].goal_events.reverse();   // 마지막에 누른 곳이 도착점(G1)이 아님
  assert.ok(validateSubmission(a, paths).some((m) => m.includes('goal events')));
  const b = good(); b.segments[1].goal_events.unshift({ to: 'G1', t: T + 3600 });   // 이미 들른 G1
  assert.ok(validateSubmission(b, paths).some((m) => m.includes('goal events')));
  const c = good(); delete c.segments[1].goal_events;
  assert.ok(validateSubmission(c, paths).some((m) => m.includes('goal events')));
  assert.deepEqual(pickSubmission(good()).segments[0].goal_events, [{ to: 'G2', t: T - 1500 }, { to: 'G1', t: T - 500 }]);
});
