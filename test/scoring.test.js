import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankPoints, tendency } from '../lib/scoring.js';

test('rankPoints: 1등 100, 2등 50, 3등 0', () => {
  assert.equal(rankPoints([10, 12, 15], 0, 'asc', 0.2), 100);
  assert.equal(rankPoints([10, 12, 15], 1, 'asc', 0.2), 50);
  assert.equal(rankPoints([10, 12, 15], 2, 'asc', 0.2), 0);
  assert.equal(rankPoints([3, 8, 5], 1, 'desc', 1), 100);
});

test('rankPoints: 같은 값은 점수를 나눠 가짐, 차이가 작으면 제외', () => {
  assert.equal(rankPoints([10, 10, 15], 0, 'asc', 0.2), 75);
  assert.equal(rankPoints([10, 10.1, 10.15], 0, 'asc', 0.2), null);
});

const seg = (chosenIdx) => ({
  chosenIdx,
  candidates: [
    { time_s: 2.0, motion_cm: 60, clearance_cm: 3 },
    { time_s: 3.0, motion_cm: 80, clearance_cm: 12 },
    { time_s: 2.6, motion_cm: 50, clearance_cm: 7 },
  ],
});

test('tendency: 늘 가장 빠른 후보를 고르면 빠른 경로형', () => {
  const r = tendency([seg(0), seg(0), seg(0), seg(0)]);
  assert.equal(r.type, 'time_s');
  assert.equal(r.scores.time_s, 100);
});

test('tendency: 최고 점수끼리 10점 이내면 복합형', () => {
  assert.equal(tendency([seg(0), seg(1), seg(0), seg(1)]).type, 'mixed');   // 시간 50, 거리 50
});

test('tendency: 비교할 구간이 부족하면 유형을 정하지 않음', () => {
  assert.equal(tendency([seg(0), seg(1)]).type, null);
});
