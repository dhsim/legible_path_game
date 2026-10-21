import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timing, reduce, check, ik, endpoint, goalSpec, R_POST } from '../scripts/make_paths.mjs';
import { VEL } from '../lib/robot.js';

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
