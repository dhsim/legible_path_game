import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSubmission, pickSubmission } from '../lib/validate.js';

const T = 1.79e12;
// 구간마다 카드 후보(cards)와 카드 묶음 버전(sets). 화면은 묶음 하나를 골라 보여 주고 set_index 를 남긴다.
const entry = (key, names) => ({ cards: names.map((n) => ({ id: `${key}:${n}` })), sets: [[`${key}:${names[0]}`, `${key}:${names[1]}`], [`${key}:${names[0]}`, `${key}:${names[2]}`]] });
const paths = {
  version: 'mock-1', hash: 'h-mock',
  goals: [{ id: 'G1' }, { id: 'G2' }],
  segments: { 'start>G1': entry('start>G1', ['direct', 'over', 'under']), 'G1>G2': entry('G1>G2', ['direct', 'over', 'under']) },
  practice: { cards: [{ id: 'practice:direct', time_s: 3.1, motion_cm: 95, clearance_cm: 9 }, { id: 'practice:over', time_s: 4.0, motion_cm: 80, clearance_cm: 14 }], sets: [['practice:direct', 'practice:over']] },
};
const shown = (a, b) => [{ cand_id: a, label: 'A', color: '#e4572e', pos: 0 }, { cand_id: b, label: 'B', color: '#2a9d8f', pos: 1 }];
const choice = (a, b, chosen, t) => ({ set_index: 0, shown: shown(a, b), chosen, t_shown: t, t_confirm: t + 3000, decision_ms: 1500,
  play_events: [{ cand_id: chosen, t_start: t + 500, t_end: t + 2000, full: true }], view_changes: 1, hidden_ms: 0 });
// 문항별 시간(item_times, q_times): 응답에 이미 있는 시각으로 만든다
const span = (item, t_start, t_end) => ({ item, t_start, t_end, ms: t_end - t_start });
const withTimes = (p) => ({ ...p,
  item_times: [span('intro', p.timestamps.start - 500, p.timestamps.start), span('practice', p.practice.t_shown, p.practice.t_confirm),
    ...p.segments.flatMap((s, i) => [span(`goal_${i + 1}`, s.t_goal_shown, s.t_goal_commit), span(`route_${i + 1}`, s.t_shown, s.t_confirm)]),
    span('survey', p.timestamps.survey_shown, p.timestamps.survey_submit), ...(p.practice.check ? [span('check', p.practice.check.t_shown, p.practice.check.t_answer)] : [])],
  q_times: { nickname: { t_first: p.timestamps.start - 400, t_last: p.timestamps.start - 300, ms: 200 }, clarity: { t_first: p.timestamps.survey_shown + 100, t_last: p.timestamps.survey_shown + 900, ms: 900 } },
});
const good = () => withTimes({
  submission_id: 'sub-1', browser_id: 'br-1', session_id: 'se-1', nickname: '로봇좋아', age_range: '19~29세', robot_exp: '조금', consent: true,
  condition: 'numbers_shown', lang: 'ko', study_version: 'proto-0.7', data_version: 'mock-1', data_hash: 'h-mock', is_test: true, is_pilot: false, src: 'class',
  viewport: { w: 390, h: 844, dpr: 3 }, order: ['G1', 'G2'],
  practice: { phase: 'practice', ...choice('practice:direct', 'practice:over', 'practice:direct', T - 9000),
    // 확인 문제는 설문을 낸 뒤(T+20000 이후). A=direct 가 더 빠르고, B=over 가 더 적게 움직이고 더 멂
    check: { fastest: 'A', fastest_ok: true, least_motion: 'A', least_motion_ok: false, farthest: 'unknown', farthest_ok: false, t_shown: T + 21000, t_answer: T + 25000 } },
  segments: [
    { index: 0, from: 'start', to: 'G1', t_goal_shown: T - 2000, t_goal_commit: T - 400, goal_view_changes: 2, goal_hidden_ms: 0, goal_events: [{ to: 'G2', t: T - 1500 }, { to: 'G1', t: T - 500 }], ...choice('start>G1:direct', 'start>G1:over', 'start>G1:over', T) },
    { index: 1, from: 'G1', to: 'G2', t_goal_shown: T + 3500, t_goal_commit: T + 3900, goal_view_changes: 0, goal_hidden_ms: 0, goal_events: [{ to: 'G2', t: T + 3800 }], ...choice('G1>G2:over', 'G1>G2:direct', 'G1>G2:direct', T + 4000) },
  ],
  survey: { path_reason: '이동 시간', order_reason: '가까운 순서', look_at: '둘 다 비슷하게', clarity: 4, security: null, frustration: 1, free_text: '' },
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

test('카드 묶음 버전: 보여 준 카드가 고른 묶음과 다르거나 없는 버전이면 거부', () => {
  const p = good(); p.segments[0].set_index = 1;   // 1번 묶음은 direct·under 인데 direct·over 를 보여 줌
  assert.ok(validateSubmission(p, paths).some((m) => m.includes('does not match candidate set')));
  const q = good(); q.segments[1].set_index = 5;
  assert.ok(validateSubmission(q, paths).some((m) => m.includes('set_index invalid')));
  assert.equal(pickSubmission(good()).segments[0].set_index, 0);
});

test('동의, 데이터 해시, 모집 경로, 화면 크기를 검사하고 저장 문서에 남김', () => {
  assert.ok(validateSubmission({ ...good(), consent: false }, paths).includes('consent missing'));
  assert.ok(validateSubmission({ ...good(), data_hash: 'other' }, paths).includes('data_version does not match server data'));
  assert.ok(validateSubmission({ ...good(), src: 'bad src!' }, paths).includes('is_test/is_pilot/src invalid'));
  assert.ok(validateSubmission({ ...good(), src: '01012345678' }, paths).includes('is_test/is_pilot/src invalid'));   // 목록에 없는 값은 받지 않음
  assert.ok(validateSubmission({ ...good(), src: 'pilot' }, paths).includes('is_test/is_pilot/src invalid'));   // pilot 이면 is_pilot 도 true
  assert.deepEqual(validateSubmission({ ...good(), src: 'pilot', is_pilot: true }, paths), []);
  assert.ok(validateSubmission({ ...good(), viewport: { w: 390, h: 844 } }, paths).includes('viewport invalid'));
  const d = pickSubmission(good());
  assert.deepEqual([d.data_hash, d.src, d.is_pilot, d.viewport.w], ['h-mock', 'class', false, 390]);
});

test('설문: 답하지 않음(null)은 받고, 빈칸과 범위 밖은 거부. 주로 본 것 문항도 검사', () => {
  const p = good(); p.survey.clarity = null; p.survey.path_reason = '답하지 않음';
  assert.deepEqual(validateSubmission(p, paths), []);
  const q = good(); q.survey.frustration = undefined;
  assert.ok(validateSubmission(q, paths).some((m) => m.includes('frustration')));
  const r = good(); r.survey.look_at = '아무거나';
  assert.ok(validateSubmission(r, paths).includes('survey.look_at invalid'));
  assert.equal(pickSubmission(good()).survey.security, null);
});

test('확인 문제: 숫자를 보여 준 조건에서는 필수, 세 숫자 모두 답하고 설문 뒤에 나와야 하며, 저장 문서에 남음', () => {
  const p = good(); delete p.practice.check;
  assert.ok(validateSubmission(p, paths).includes('practice check invalid'));
  assert.deepEqual(pickSubmission(good()).practice.check,
    { fastest: 'A', fastest_ok: true, least_motion: 'A', least_motion_ok: false, farthest: 'unknown', farthest_ok: false, t_shown: T + 21000, t_answer: T + 25000 });
  const m = good(); delete m.practice.check.least_motion;   // 세 숫자 중 하나를 빠뜨림
  assert.ok(validateSubmission(m, paths).includes('practice check invalid'));
  const o = good(); o.practice.check.least_motion_ok = true;   // A 는 더 많이 움직이는데 정답 표시
  assert.ok(validateSubmission(o, paths).includes('practice check invalid'));
  const b = good(); b.practice.check.t_shown = T + 19000;   // 설문을 내기 전에 나온 확인 문제
  assert.ok(validateSubmission(b, paths).includes('practice check invalid'));
  const q = good(); q.practice.check.fastest = 'E';   // 보여 주지 않은 이름
  assert.ok(validateSubmission(q, paths).includes('practice check invalid'));
  const r = good(); r.practice.check.farthest_ok = true;   // unknown 인데 정답 표시
  assert.ok(validateSubmission(r, paths).includes('practice check invalid'));
  const h = good(); h.condition = 'numbers_hidden';   // 숨김 조건에는 확인 문제가 없어야 함
  assert.ok(validateSubmission(h, paths).includes('practice check invalid'));
  const r2 = good(); r2.practice.check.t_answer = T + 20500;   // 화면이 뜨기 전에 답함
  assert.ok(validateSubmission(r2, paths).includes('practice check invalid'));
  const mp = structuredClone(paths); delete mp.practice.cards[0].motion_cm;   // 카드 숫자가 없어 정답을 다시 계산할 수 없음
  assert.ok(validateSubmission(good(), mp).includes('practice check invalid'));
});

test('재생 기록에 끝까지 봤는지(full)가 없으면 거부', () => {
  const p = good(); delete p.segments[0].play_events[0].full;
  assert.ok(validateSubmission(p, paths).some((m) => m.includes('play_events invalid')));
});

test('목적지 확정 시각이 목적지 화면보다 앞서면 거부', () => {
  const p = good(); p.segments[0].t_goal_commit = T - 3000;
  assert.ok(validateSubmission(p, paths).some((m) => m.includes('goal events')));
});
