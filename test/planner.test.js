import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timing, reduce, check, ik, endpoint, measure, useTask, MARGIN } from '../scripts/make_paths.mjs';
import { VEL } from '../lib/robot.js';
import { loadTask } from '../tasks/index.mjs';
import { R_POST } from '../tasks/shelf/scene.mjs';

const shelf = await loadTask('shelf');
useTask(shelf.spec, shelf.metrics);
const goalSpec = shelf.spec.goals;

const A = [0, 0.3, 1.2, 0, 0.6, 0];
const near = (a, b, tol = 2e-3) => Math.abs(a - b) < tol;

// 가속도 = 속도(MoveIt 설정)라 J1 이 d rad 움직일 때 이론 시간: 짧으면 가속 후 바로 감속 2√(d/VEL), 길면 d/VEL + VEL/ACC(=1s)
test('시간 배분이 관절 속도·가속도 한계의 이론값과 같음', () => {
  const end = (d) => timing([A, [A[0] + d, ...A.slice(1)]]).t.at(-1);
  assert.ok(near(end(1), 2 * Math.sqrt(1 / VEL[0])), String(end(1)));
  assert.ok(near(end(3), 3 / VEL[0] + 1), String(end(3)));
});

test('같은 직선에 점이 더 있거나 같은 점이 겹쳐도 시간은 같고, 시각은 늘어나기만 함', () => {
  const B = [1, 0.1, 1.0, 0.2, 0.8, 0.3], M = A.map((v, i) => (v + B[i]) / 2);
  const t1 = timing([A, B]).t, t2 = timing([A, M, M, B]).t;
  assert.ok(near(t1.at(-1), t2.at(-1)));
  assert.ok(t2.every((v, i) => i === 0 || v >= t2[i - 1]));
  assert.ok(near(t2[1], t2.at(-1) / 2));   // 대칭이라 가운데 점은 절반 시각
});

test('저장 점 줄이기는 공통 구간 경계(keep)를 남김', () => {
  const path = Array.from({ length: 21 }, (_, k) => A.map((v, i) => v + (i === 0 ? k * 0.01 : 0)));   // 직선
  const { points, keepAt } = reduce(path, [5, 15]);
  assert.equal(points.length, 4);   // 처음, 5, 15, 끝
  assert.deepEqual(keepAt, [1, 2]);
});

test('목적지 자세는 장애물에서 3cm 이상 떨어지고 손목은 J5>0 쪽', () => {
  for (const g of goalSpec) {
    const e = endpoint(g, g.id);
    assert.ok(e.q[4] > 0, g.id);
    assert.ok(check(e.q).ok && check(e.q).clear > 0.03, g.id);
  }
});

test('충돌 검사는 툴 끝이 기둥 속에 들어간 자세를 거부함', () => {
  const th = -Math.PI / 2, pos = [R_POST * Math.cos(th), R_POST * Math.sin(th), 0.3], dir = [Math.cos(th), Math.sin(th), 0];   // -90° 기둥 한가운데
  const q = ik(pos, dir, [th, 0.3, 1.2, 0, 0.6, 0]);
  assert.ok(q, 'IK should reach the post');
  assert.equal(check(q).ok, false);
  assert.ok(check(q).clear < 0);
});

test('사람 모형은 장애물처럼 피해야 하는 제약: 툴 끝에 사람 구가 있으면 거부하고, 떨어져 있으면 그 거리를 잼', () => {
  const q = endpoint(goalSpec[0], goalSpec[0].id).q, tip = goalSpec[0].pos;
  try {
    useTask({ ...shelf.spec, people: [{ parts: [{ c: tip, r: 0.05 }] }] }, shelf.metrics);
    const c = check(q);
    assert.equal(c.ok, false);
    assert.ok(c.person < 0, String(c.person));
    useTask({ ...shelf.spec, people: [{ parts: [{ a: [tip[0], tip[1], tip[2] + 0.5], b: [tip[0], tip[1], tip[2] + 0.9], r: 0.05 }] }] }, shelf.metrics);
    const far = check(q);
    assert.ok(far.person > 0 && far.person < 0.5, String(far.person));
    assert.equal(check(q).clear, far.clear);   // 장애물 거리는 사람과 따로 잼
  } finally { useTask(shelf.spec, shelf.metrics); }
  assert.equal(check(q).person, Infinity);
});

test('사람이 있는 장면에서 경로 하나를 재면 사람 지표 셋이 나오고, 조밀한 재생 점에서 따로 잰 값과 맞음', () => {
  // 연습 두 점(틀 안쪽) 사이 관절 보간. 사람은 로봇 뒤쪽 틀이 없는 곳에 선 캡슐+머리
  const person = { parts: [{ a: [-0.75, 0, 0.1], b: [-0.75, 0, 1.2], r: 0.15 }, { c: [-0.75, 0, 1.45], r: 0.11 }] };
  try {
    useTask({ ...shelf.spec, people: [person], metrics: ['time_s', 'person_cm', 'approach_cms', 'tilt_deg'] }, shelf.metrics);
    const A = endpoint(shelf.spec.practice.from, 'a'), B = endpoint(shelf.spec.practice.to, 'b');
    const m = measure([A.q, B.q], [0, 1]);
    assert.ok(m, 'path should be collision-free');
    const { person_cm, approach_cms, tilt_deg, time_s } = m.values;
    assert.ok(person_cm >= MARGIN * 100 && person_cm < 200, String(person_cm));
    assert.ok(approach_cms >= 0 && approach_cms < 500, String(approach_cms));
    assert.ok(tilt_deg >= 0 && tilt_deg <= 180, String(tilt_deg));
    assert.ok(Math.abs(time_s - m.t[m.t.length - 1]) < 1e-3);
    // 충돌 검사 점(더 촘촘함)의 최솟값은 조밀한 재생 점에서 잰 최솟값보다 크지 않고, 차이는 1cm 안
    const { dense } = timing(m.q), denseMin = Math.min(...dense.map((q) => check(q).person)) * 100;
    assert.ok(person_cm <= denseMin + 1e-9 && denseMin - person_cm < 1, `${person_cm} vs ${denseMin}`);
  } finally { useTask(shelf.spec, shelf.metrics); }
});
