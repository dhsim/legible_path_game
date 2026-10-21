import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankPoints, tendency } from '../lib/scoring.js';
import { METRICS } from '../lib/metrics.js';

const SHELF = [METRICS.time_s, METRICS.motion_cm, METRICS.clearance_cm];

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
  const r = tendency([seg(0), seg(0), seg(0), seg(0)], SHELF);
  assert.equal(r.type, 'time_s');
  assert.equal(r.scores.time_s, 100);
});

test('tendency: 최고 점수끼리 10점 이내면 복합형', () => {
  assert.equal(tendency([seg(0), seg(1), seg(0), seg(1)], SHELF).type, 'mixed');   // 시간 50, 거리 50
});

test('tendency: 비교할 구간이 부족하면 유형을 정하지 않음', () => {
  assert.equal(tendency([seg(0), seg(1)], SHELF).type, null);
});

test('tendency: 작업마다 지표가 달라도 지표마다 그 숫자가 있는 구간만으로 점수를 매김(여러 작업 합치기)', () => {
  const other = (chosenIdx) => ({ chosenIdx, candidates: [{ time_s: 2, person_cm: 30, tilt_deg: 10 }, { time_s: 3, person_cm: 50, tilt_deg: 40 }, { time_s: 4, person_cm: 40, tilt_deg: 5 }] });
  const r = tendency([seg(1), seg(1), seg(1), other(1), other(1), other(1)], [...SHELF, METRICS.person_cm, METRICS.tilt_deg]);
  assert.equal(r.scores.time_s, 25);              // 6구간 모두: shelf 에서 꼴찌(0), 다른 작업에서 2등(50)
  assert.equal(r.scores.clearance_cm, 100);       // shelf 3구간만
  assert.equal(r.scores.person_cm, 100);          // 다른 작업 3구간만
  assert.equal(r.scores.tilt_deg, 0);             // 다른 작업에서 가장 많이 기운 카드
  assert.equal(r.scores.motion_cm, 0);
  assert.equal(r.type, 'mixed');                  // 가장 높은 두 점수(100, 100) 차이 0
});
