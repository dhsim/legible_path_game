import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flange, toolTip, withinLimits, TOOL_LEN } from '../lib/robot.js';

const d = Math.PI / 180;
const near = (a, b, tol = 1e-4) => a.every((v, i) => Math.abs(v - b[i]) < tol);

// 기준값: 공식 모델(URDF)로 따로 계산한 값. 회사 기구학 표와도 200개 자세에서 1mm 안으로 일치함을 확인함(2026-10-16)
test('관절 0 이면 팔이 위로 곧게 서고 플랜지는 1.0345m 높이', () => assert.ok(near(flange([0, 0, 0, 0, 0, 0]), [0.0001, 0.0064, 1.0345])));
test('(0, 0, 90°, 0, 90°, 0) 이면 플랜지가 앞쪽 아래를 향함', () => assert.ok(near(flange([0, 0, 90 * d, 0, 90 * d, 0]), [0.368, 0.0062, 0.4244])));
test('툴 끝은 플랜지에서 툴 길이만큼 떨어짐', () => {
  const q = [0.3, -0.4, 1.2, 0.5, 0.8, -0.2], a = flange(q), b = toolTip(q);
  assert.ok(Math.abs(Math.hypot(...b.map((v, i) => v - a[i])) - TOOL_LEN) < 1e-9);
});
test('관절 한계 검사', () => { assert.ok(withinLimits([0, 0, 0, 0, 0, 0])); assert.ok(!withinLimits([0, 2.0, 0, 0, 0, 0])); });
