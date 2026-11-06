import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTask } from '../tasks/index.mjs';
import { headDistance, headApproach } from '../tasks/C4/metrics.mjs';

// 작업 C4 전용 지표(툴 끝과 머리)를 손으로 셀 수 있는 작은 경로(ctx)로 검사한다. ctx 모양은 lib/metrics.js 맨 위
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
const head = { c: [1, 0, 0], r: 0.1 };

test('C4_head_cm: 옮기는 동안 툴 끝과 머리 구 겉면 사이 최솟값(cm), 옮기기 밖 점은 뺌', () => {
  const tip = [[0.95, 0, 0], [0.5, 0, 0], [0.7, 0, 0], [0.6, 0, 0]];   // 0번은 머리 바로 앞(옮기기 밖)
  // 옮기기 [1, 3]: 점 2 가 머리 중심에서 0.3m → 겉면까지 0.2m
  assert.ok(near(headDistance({ tip, moving: [1, 3] }, head), 20));
  // 옮기기 [3, 3]: 0.4 - 0.1 = 0.3m
  assert.ok(near(headDistance({ tip, moving: [3, 3] }, head), 30));
});

test('C4_head_approach_cms: 툴 끝이 머리 중심 쪽으로 다가가는 속도 성분의 최댓값(cm/s), 옆·멀어짐은 0, 옮기기 구간만', () => {
  const tip = [[0, 0, 0], [0.1, 0, 0], [0.1, 0.1, 0], [0, 0.1, 0]], t = [0, 0.5, 1.0, 1.5];
  // 0~0.5s: 머리 쪽(+x)으로 0.1m → 20cm/s, 0.5~1.0s: 옆(+y, 머리 방향과 수직), 1.0~1.5s: 멀어짐
  assert.ok(near(headApproach({ t, tip, moving: [0, 3] }, head), 20));
  assert.equal(headApproach({ t, tip, moving: [2, 3] }, head), 0);
  // 비스듬히 가면 머리 쪽 성분만: (0.1, 0.1)m / 0.5s 중 +x 성분 0.2 m/s
  assert.ok(near(headApproach({ t: [0, 0.5], tip: [[0, 0, 0], [0.1, 0.1, 0]], moving: [0, 1] }, head), 20));
  // 옮기기 밖의 빠른 접근은 세지 않는다: 0→1 은 머리 쪽 1 m/s 지만 옮기기 [1, 2] 는 머리 방향(+x)과 수직으로만 감
  assert.equal(headApproach({ t: [0, 0.5, 1.0], tip: [[0, 0, 0], [0.5, 0, 0], [0.5, 0.1, 0]], moving: [1, 2] }, head), 0);
});

test('C4 장면: 지표가 재는 머리가 화면에 그리는 사람 모형의 한 조각이고, 건네는 목적지는 손 위', async () => {
  const { spec } = await loadTask('C4');
  const { HEAD } = await import('../tasks/C4/scene.mjs');
  assert.ok(spec.people[0].parts.some((p) => p.c && p.c.every((v, i) => near(v, HEAD.c[i], 1e-4)) && near(p.r, HEAD.r)), 'HEAD is drawn');
  const hand = spec.goals.find((g) => g.id === 'HAND');
  assert.deepEqual(hand.dir, [0, 0, -1]);
  // 출발·목적지 방위각(경로 계산이 J1 시작값으로 씀, atan2 라 ±180° 에서 끊김) 사이 가장 넓은 빈 각이 ±180°(로봇 뒤)를 품음:
  // 아니면 ±180° 양쪽에 놓인 가까운 두 목적지 사이에서 J1 이 거의 한 바퀴 돈다
  const yaw = [spec.start, ...spec.goals].map((g) => Math.atan2(g.pos[1], g.pos[0])).sort((a, b) => a - b);
  const wrapGap = yaw[0] + 2 * Math.PI - yaw[yaw.length - 1];
  assert.ok(yaw.every((a, i) => i === 0 || a - yaw[i - 1] < wrapGap), yaw.map((a) => (a * 180 / Math.PI).toFixed(0)).join());
});

test('C4 사람 모형: 팔 길이가 ANSUR 치수와 같고, 건네는 목적지가 로봇 쪽 손 바로 위, 머리는 물건과 손 사이 방위각', async () => {
  const { spec } = await loadTask('C4');
  const parts = spec.people[0].parts, len = (p) => Math.hypot(...p.a.map((v, i) => v - p.b[i]));
  const r = (circ) => circ / (2 * Math.PI);
  // 캡슐 반지름이 위팔·아래팔·손 둘레(ANSUR bicepscircumferenceflexed 341, forearmcircumferenceflexed 297, wristcircumference 170mm)에서 온 조각
  const upper = parts.filter((p) => p.a && near(p.r, r(0.341))), fore = parts.filter((p) => p.a && near(p.r, r(0.297))), hands = parts.filter((p) => p.a && near(p.r, r(0.170)));
  assert.equal(upper.length, 2); assert.equal(fore.length, 2); assert.equal(hands.length, 2);
  for (const p of upper) assert.ok(near(len(p), 0.355 - r(0.341), 2e-4), 'shoulder-elbow');
  for (const p of fore) assert.ok(near(len(p), 0.469 - 0.1895, 2e-4), 'elbow-wrist = forearmhandlength - handlength');
  for (const p of hands) assert.ok(near(len(p), 0.1895 - r(0.170), 2e-4), 'hand');
  // 건네받는 손 = 로봇(받침 원점)에 가까운 쪽 손. 목적지는 그 손 축 위(수평으로 손 캡슐 안), 손 겉면에서 2.6cm 위
  const near_hand = hands.reduce((a, p) => (Math.hypot(p.a[0], p.a[1]) < Math.hypot(a.a[0], a.a[1]) ? p : a));
  const goal = spec.goals.find((g) => g.id === 'HAND').pos;
  const t = (goal[0] - near_hand.a[0]) / (near_hand.b[0] - near_hand.a[0]);
  assert.ok(t > 0 && t < 1 && near(goal[1], near_hand.a[1], 1e-3), `goal over the hand (t=${t})`);
  assert.ok(near(goal[2] - near_hand.a[2] - near_hand.r, 0.026, 1e-3), `gap ${goal[2] - near_hand.a[2] - near_hand.r}`);
  // 머리 방위각이 물건 4곳과 손 사이(물건↔손 경로가 머리 옆을 지나게 한 배치, tasks/C4/scene.mjs '사람 위치')
  const { HEAD } = await import('../tasks/C4/scene.mjs');
  const az = (p) => Math.atan2(p[1], p[0]), items = spec.goals.filter((g) => g.id !== 'HAND').map((g) => az(g.pos));
  assert.ok(az(HEAD.c) > Math.max(...items) && az(HEAD.c) < az(goal), [HEAD.c, goal].map((p) => (az(p) * 180 / Math.PI).toFixed(0)).join());
});
