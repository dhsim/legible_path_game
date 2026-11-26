import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createItemTimer, validateItemTimes, pickItemTimes, itemNames, timingCols, QUESTIONS } from '../lib/item_times.js';
import { SHEET_SEGMENTS, MAX_TASKS, PRACTICE_TASK } from '../lib/config.js';
import { SHEET_HEADERS, legsOf } from '../lib/validate.js';
import { segmentCount, picksOf, taskStepCount, taskLegs } from '../lib/task_flow.js';

const T = 1.79e12;
const clock = () => { let t = T; return { now: () => t, tick: (ms) => { t += ms; } }; };
const check = (p, n) => { const e = []; validateItemTimes(p, n, e); return e; };

test('기록기: 화면마다 시작, 끝, 걸린 시간. 다시 그려도 처음 연 시각 유지', () => {
  const c = clock(), tm = createItemTimer(c.now);
  tm.start('intro'); c.tick(1000); tm.start('intro'); c.tick(2000); tm.end('intro');
  tm.start('practice'); c.tick(500);
  const { item_times } = tm.snapshot();
  assert.deepEqual(item_times, [{ item: 'intro', t_start: T, t_end: T + 3000, ms: 3000 }]);   // 끝나지 않은 practice 는 빠짐
  assert.equal(tm.snapshot({ practice: T + 3700 }).item_times[1].ms, 700);   // ended 로 끝난 셈 친 사본
  assert.equal(tm.snapshot().item_times.length, 1);                           // 기록은 그대로
});

test('기록기: 질문마다 처음 답, 마지막 답, 화면이 열린 뒤 마지막 답까지', () => {
  const c = clock(), tm = createItemTimer(c.now);
  tm.start('survey'); c.tick(1200); tm.answer('clarity'); c.tick(800); tm.answer('clarity');
  assert.deepEqual(tm.snapshot().q_times.clarity, { t_first: T + 1200, t_last: T + 2000, ms: 2000 });
});

test('기록기: 검사 목록에 없는 질문(전화번호, 옛 임시 저장분)은 내보내지 않아 제출이 막히지 않음', () => {
  const c = clock(), tm = createItemTimer(c.now);
  tm.restore({ q_times: { phone: { t_first: T, t_last: T } } });
  tm.start('intro'); tm.answer('age_range'); tm.answer('phone');
  assert.deepEqual(Object.keys(tm.snapshot().q_times), ['age_range']);
});

const full = (goals) => ({
  item_times: itemNames(goals).map((item, k) => ({ item, t_start: T + k * 1000, t_end: T + k * 1000 + 900, ms: 900 })),
  q_times: { age_range: { t_first: T + 10, t_last: T + 20, ms: 20 } },
});

test('deliver 로 가는 구간은 목적지 정하기 화면 없이 경로 고르기만(구간 번호는 그대로)', () => {
  const names = itemNames([[true, false, true, false]]).filter((n) => n.startsWith('task1_'));
  assert.deepEqual(names, ['task1_intro', 'task1_goal_1', 'task1_route_1', 'task1_route_2', 'task1_goal_3', 'task1_route_3', 'task1_route_4']);
  assert.deepEqual(itemNames([2]), itemNames([[true, true]]));
  const legs = [true, false, true, false];
  assert.deepEqual(check(full([legs]), [legs]), []);
  assert.ok(check(full([4]), [legs]).includes('item_times invalid'));   // 없는 화면(task1_goal_2)의 기록은 받지 않음
});

test('검사: 정상, 확인 문제는 없어도 됨', () => {
  assert.deepEqual(check(full([2, 3]), [2, 3]), []);
  const p = full([2, 3]); p.item_times = p.item_times.filter((x) => x.item !== 'check');
  assert.deepEqual(check(p, [2, 3]), []);
});

test('검사: 빠진 화면, 모르는 이름, 중복, 거꾸로 된 시각, 틀린 ms 는 거부', () => {
  const cases = [
    (p) => { p.item_times = p.item_times.filter((x) => x.item !== 'task2_route_3'); },
    (p) => { p.item_times = p.item_times.filter((x) => x.item !== 'task1_intro'); },
    (p) => { p.item_times[0].item = 'task1_route_9'; },
    (p) => { p.item_times[1].item = 'intro'; },
    (p) => { p.item_times[0].t_end = p.item_times[0].t_start - 1; p.item_times[0].ms = -1; },
    (p) => { p.item_times[0].ms = 1; },
    (p) => { delete p.item_times; },
    (p) => { p.q_times = { phone: { t_first: T, t_last: T, ms: 0 } }; },
    (p) => { p.q_times.age_range.t_last = T; },
  ];
  for (const f of cases) { const p = full([2, 3]); f(p); assert.ok(check(p, [2, 3]).length > 0, f.toString()); }
});

test('저장 문서에는 정해진 필드만', () => {
  const p = full([1]); p.item_times[0].extra = 'x'; p.q_times.age_range.extra = 'x';
  const d = pickItemTimes(p);
  assert.equal(d.item_times[0].extra, undefined);
  assert.equal(d.q_times.age_range.extra, undefined);
});

test('시트 열: 화면마다 ms, 시작, 끝. 질문마다 ms, 처음, 마지막. 없는 값은 빈 칸', () => {
  const cols = timingCols([2, 2]), names = cols.map(([k]) => k);
  assert.ok(names.includes('ms_task2_route_2') && names.includes('t_task1_goal_1_start') && names.includes('ms_task2_intro') && names.includes('t_check_end') && names.includes('ms_q_free_text'));
  assert.equal(cols.length, itemNames([2, 2]).length * 3 + Object.values(QUESTIONS).flat().length * 3);
  const d = pickItemTimes(full([2, 2]));
  assert.equal(cols.find(([k]) => k === 'ms_practice')[1](d), 900);
  assert.equal(cols.find(([k]) => k === 'ms_q_clarity')[1](d), undefined);
  assert.ok(SHEET_HEADERS.submissions.includes(`ms_task${MAX_TASKS}_route_${SHEET_SEGMENTS}`) && SHEET_HEADERS.submissions.includes(`ms_task${MAX_TASKS}_goal_${SHEET_SEGMENTS}`));
});

// 등록된 작업 데이터(public/data/tasks/)와 맞춰 본다: 시트 열은 가장 많은 구간 수만큼, 확인 문제 질문은 연습 작업 카드의 지표 key
const read = (f) => JSON.parse(readFileSync(new URL(`../public/data/tasks/${f}`, import.meta.url), 'utf8'));
const datas = Object.fromEntries(read('index.json').tasks.map((t) => [t.id, read(t.file)]));
test('시트의 작업당 구간 수가 등록된 작업의 가장 많은 구간 수와 같음(deliver 가 있으면 물건마다 두 구간, goalChoiceCount 가 있으면 그 수)', () => {
  assert.equal(SHEET_SEGMENTS, Math.max(...Object.values(datas).map(segmentCount)));
  // 구간 목록(lib/task_flow.js)도 같은 수: 출발점에서 따로 가는 작업(C1, C4)은 구간마다 'start' 에서 출발
  for (const d of Object.values(datas)) {
    const order = picksOf(d).slice(0, taskStepCount(d)), legs = taskLegs(d, order);
    assert.equal(legs.length, segmentCount(d), d.id);
    for (const [from, to] of legs) assert.ok(d.segments[`${from}>${to}`], `${d.id} ${from}>${to}`);
  }
});
test('확인 문제 질문이 연습 작업 카드의 지표와 같음', () => {
  assert.deepEqual(QUESTIONS.check, datas[PRACTICE_TASK].metrics.map((m) => m.key));
});
