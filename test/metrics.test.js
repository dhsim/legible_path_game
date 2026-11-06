import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METRICS, beats, shownValue, metricMeta } from '../lib/metrics.js';

// 지표 계산을 손으로 셀 수 있는 작은 경로(ctx)로 검사한다. ctx 모양은 lib/metrics.js 맨 위
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
const ctx = (o) => ({ t: [], q: [], tip: [], axis: [], moving: [0, 0], sweep: [], spheres: () => [], personPoint: () => null, ...o });

test('time_s: 마지막 재생 시각(초)', () => assert.equal(METRICS.time_s.compute(ctx({ t: [0, 0.5, 1.2] })), 1.2));

test('motion_cm: 툴 끝이 지난 길이(공통 구간 포함), cm', () => {
  assert.ok(near(METRICS.motion_cm.compute(ctx({ tip: [[0, 0, 0], [0.03, 0.04, 0], [0.03, 0.04, 0.1]] })), 15));
});

test('clearance_cm, person_cm: 옮기는 동안 충돌 검사 점의 최솟값(cm), 공통 구간 점은 뺌', () => {
  const sweep = [{ moving: false, obstacle: 0.01, person: 0.02 }, { moving: true, obstacle: 0.05, person: 0.30 }, { moving: true, obstacle: 0.03, person: 0.25 }];
  assert.ok(near(METRICS.clearance_cm.compute(ctx({ sweep })), 3));
  assert.ok(near(METRICS.person_cm.compute(ctx({ sweep })), 25));
  // 사람이 없으면 무한대(경로 계산이 '사람이 필요한 지표'라며 멈춤)
  assert.equal(METRICS.person_cm.compute(ctx({ sweep: [{ moving: true, obstacle: 0.1, person: Infinity }] })), Infinity);
});

test('approach_cms: 툴 끝이 가장 가까운 사람 쪽으로 다가가는 속도 성분의 최댓값(cm/s), 멀어지거나 옆으로 가면 0, 옮기기 구간만', () => {
  const person = () => [1, 0, 0];
  // 0~0.5s: x 로 0.1m(사람 쪽 0.2 m/s), 0.5~1.0s: y 로 0.1m(옆, 0), 1.0~1.5s: x 로 -0.1m(멀어짐)
  const tip = [[0, 0, 0], [0.1, 0, 0], [0.1, 0.1, 0], [0, 0.1, 0]], t = [0, 0.5, 1.0, 1.5];
  assert.ok(near(METRICS.approach_cms.compute(ctx({ t, tip, moving: [0, 3], personPoint: person })), 20));
  // 옆으로만 가면 사람 쪽 성분은 0
  assert.equal(METRICS.approach_cms.compute(ctx({ t, tip, moving: [1, 2], personPoint: person })), 0);
  // 멀어지기만 하면 0
  assert.equal(METRICS.approach_cms.compute(ctx({ t, tip, moving: [2, 3], personPoint: person })), 0);
  // 비스듬히 가면 사람 쪽 성분만: (0.1, 0.1)m / 0.5s 중 x 성분 0.2 m/s = 20 cm/s (전체 속력 28.3 cm/s 가 아님)
  assert.ok(near(METRICS.approach_cms.compute(ctx({ t: [0, 0.5], tip: [[0, 0, 0], [0.1, 0.1, 0]], moving: [0, 1], personPoint: person })), 20));
  // 공통 구간(옮기기 밖)의 빠른 접근은 세지 않는다: 0→1 은 사람 쪽 1 m/s 지만 옮기기 [1, 2] 는 옆으로만 감
  assert.equal(METRICS.approach_cms.compute(ctx({ t: [0, 0.5, 1.0], tip: [[0, 0, 0], [0.5, 0, 0], [0.5, 0.1, 0]], moving: [1, 2], personPoint: person })), 0);
});

test('tilt_deg: 옮기는 동안 툴 축이 연직 아래에서 기운 최대 각도, 옮기기 밖은 뺌', () => {
  const r = 30 * Math.PI / 180, tilted = [Math.sin(r), 0, -Math.cos(r)], flat = [1, 0, 0];
  assert.ok(near(METRICS.tilt_deg.compute(ctx({ axis: [[0, 0, -1], tilted, [0, 0, -1]], moving: [0, 2] })), 30, 1e-9));
  assert.ok(near(METRICS.tilt_deg.compute(ctx({ axis: [flat, [0, 0, -1], tilted], moving: [1, 2] })), 30, 1e-9));   // 0번(90°)은 옮기기 밖
  assert.ok(near(METRICS.tilt_deg.compute(ctx({ axis: [[0, 0, 1]], moving: [0, 0] })), 180, 1e-9));   // 위를 보면 180°
});

test('보이는 숫자 반올림과 지배 판정(좋은 방향이 asc/desc 섞여도)', () => {
  assert.equal(shownValue(METRICS.time_s, 2.349), 2.3);
  assert.equal(shownValue(METRICS.clearance_cm, 6.5), 7);
  const ms = [METRICS.time_s, METRICS.motion_cm, METRICS.clearance_cm];
  assert.equal(beats(ms, { time_s: 2, motion_cm: 50, clearance_cm: 8 }, { time_s: 2, motion_cm: 60, clearance_cm: 8 }), true);
  assert.equal(beats(ms, { time_s: 2, motion_cm: 50, clearance_cm: 8 }, { time_s: 2, motion_cm: 50, clearance_cm: 8 }), false);   // 같으면 지배 아님
  assert.equal(beats(ms, { time_s: 2, motion_cm: 50, clearance_cm: 7 }, { time_s: 3, motion_cm: 60, clearance_cm: 8 }), false);   // 여유는 더 나쁨
});

test('모든 지표: 모양이 맞고, 데이터 파일용 정보에는 계산 함수가 없음', () => {
  for (const [key, m] of Object.entries(METRICS)) {
    assert.equal(m.key, key);
    assert.ok(['asc', 'desc'].includes(m.better) && Number.isInteger(m.decimals) && m.minDiff > 0 && ['sum', 'min', 'max'].includes(m.total), key);
    assert.equal(typeof m.compute, 'function');
    assert.equal(metricMeta(m).compute, undefined);
    assert.ok(m.minDiff >= 10 ** -m.decimals - 1e-12, `${key}: minDiff smaller than the displayed step`);
  }
});
