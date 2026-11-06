import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flange, toolTip, withinLimits } from '../lib/robot.js';

const d = Math.PI / 180;
const near = (a, b, tol = 1e-4) => a.every((v, i) => Math.abs(v - b[i]) < tol);

// 기준값: 공식 모델(URDF)로 따로 계산한 값. 회사 기구학 표와도 200개 자세에서 1mm 안으로 일치함을 확인함(2026-10-16)
test('관절 0 이면 팔이 위로 곧게 서고 플랜지는 1.0345m 높이', () => assert.ok(near(flange([0, 0, 0, 0, 0, 0]), [0.0001, 0.0064, 1.0345])));
test('(0, 0, 90°, 0, 90°, 0) 이면 플랜지가 앞쪽 아래를 향함', () => assert.ok(near(flange([0, 0, 90 * d, 0, 90 * d, 0]), [0.368, 0.0062, 0.4244])));
test('툴 끝은 플랜지에서 툴 길이만큼 떨어짐', () => {
  const q = [0.3, -0.4, 1.2, 0.5, 0.8, -0.2], a = flange(q), b = toolTip(q, 0.17);
  assert.ok(Math.abs(Math.hypot(...b.map((v, i) => v - a[i])) - 0.17) < 1e-9);
});
test('관절 한계 검사', () => { assert.ok(withinLimits([0, 0, 0, 0, 0, 0])); assert.ok(!withinLimits([0, 2.0, 0, 0, 0, 0])); });

// 화면의 로봇 메시가 충돌 구 안에 있어야 경로 계산이 지킨 여유(MARGIN)가 화면에서도 지켜진다(사람 모형과 겹쳐 보이지 않음).
// 측정(2026-10-21): 정점 118,241개 모두 구 안, 가장 바깥 정점도 구 겉면에서 4.9mm 안쪽
test('화면 메시(GLB)의 모든 정점이 그 링크의 충돌 구 안', () => {
  const buf = readFileSync(new URL('../public/models/m0609/m0609.glb', import.meta.url));
  const jsonLen = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString()), bin = buf.subarray(20 + jsonLen + 8);
  const sph = JSON.parse(readFileSync(new URL('../lib/m0609_spheres.json', import.meta.url), 'utf8')).links;
  const parentOf = {};
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => { parentOf[c] = i; }));
  let worst = -Infinity, n = 0;
  json.nodes.forEach((node, i) => {
    if (node.mesh === undefined) return;
    assert.ok(!node.matrix && !node.translation && !node.rotation && !node.scale, 'mesh nodes are stored in link coordinates');
    const k = Number(/^link_(\d)/.exec(node.name || '')?.[1] ?? /link_(\d)/.exec(json.nodes[parentOf[i]]?.name || '')?.[1]);
    for (const prim of json.meshes[node.mesh].primitives) {
      const acc = json.accessors[prim.attributes.POSITION], bv = json.bufferViews[acc.bufferView], off = (bv.byteOffset || 0) + (acc.byteOffset || 0), st = bv.byteStride || 12;
      for (let v = 0; v < acc.count; v++, n++) {
        const p = [0, 4, 8].map((b) => bin.readFloatLE(off + v * st + b));
        worst = Math.max(worst, Math.min(...sph[k].map((s) => Math.hypot(p[0] - s[0], p[1] - s[1], p[2] - s[2]) - s[3])));
      }
    }
  });
  assert.ok(n > 100000, `${n} vertices read`);
  assert.ok(worst <= 0, `a mesh vertex is ${(worst * 1000).toFixed(1)} mm outside the collision spheres`);
});
