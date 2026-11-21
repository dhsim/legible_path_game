import { test } from 'node:test';
import assert from 'node:assert/strict';
import spec from '../tasks/T2/scene.mjs';

// 작업 T2(용접 셀) 장면에서 계산으로 정한 값이 근거대로인지 검사한다. 근거 출처는 tasks/T2/scene.mjs 의 ref 주석
const deg = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const boxes = (kind) => spec.obstacles.boxes.filter((b) => b.kind === kind);
const head = spec.people[0].parts.find((p) => p.c);

test('토치 방향: 이음매 축(로봇 둘레 접선)에 수직인 면에서 아래판과 45°(작업 각도), 이음매 축 쪽으로 10°(진행 각도), 토치 몸은 로봇 쪽', () => {
  for (const g of spec.goals) {
    const out = unit([g.pos[0], g.pos[1], 0]), e = [-out[1], out[0], 0];   // 이음매 축: 받침 축에서 이음매로 가는 수평 방향에 수직
    assert.ok(Math.abs(Math.asin(Math.abs(dot(g.dir, e))) - 10 * deg) < 1e-4, `${g.id} travel angle`);
    const w = unit(g.dir.map((v, i) => v - dot(g.dir, e) * e[i]));   // 이음매 축을 뺀 작업 면 성분
    assert.ok(Math.abs(Math.acos(-w[2]) - 45 * deg) < 1e-4, `${g.id} work angle`);
    const flange = g.pos.map((v, i) => v - g.dir[i] * spec.tool.tcp);   // 토치 장착면(플랜지)이 토치 끝보다 로봇 받침 축에 가까움
    assert.ok(Math.hypot(flange[0], flange[1]) < Math.hypot(g.pos[0], g.pos[1]) - 0.1, `${g.id} torch body on the robot side`);
  }
});

test('가림막: 모든 이음매에서 작업자 머리 구 겉면의 점(피보나치 점 500개, 장면과 다른 표본)으로 가는 직선이 가림막을 지남', () => {
  const pts = Array.from({ length: 500 }, (_, k) => {
    const z = 1 - (2 * k + 1) / 500, r = Math.sqrt(1 - z * z), a = k * Math.PI * (3 - Math.sqrt(5));
    return [head.c[0] + head.r * r * Math.cos(a), head.c[1] + head.r * r * Math.sin(a), head.c[2] + head.r * z];
  });
  const miss = [];
  for (const g of spec.goals) for (const h of pts) {
    const hit = boxes('screen').some((b) => {
      const x = (b.min[0] + b.max[0]) / 2, t = (x - g.pos[0]) / (h[0] - g.pos[0]);
      const p = g.pos.map((v, i) => v + t * (h[i] - v));
      return t > 0 && t < 1 && p[1] >= b.min[1] - 2e-3 && p[1] <= b.max[1] + 2e-3 && p[2] <= b.max[2] + 2e-3;
    });
    if (!hit) miss.push(`${g.id} → ${h.map((v) => v.toFixed(3))}`);
  }
  assert.deepEqual(miss, []);
});

test('받침: 두 손끝이 받침 가까운 가장자리 바로 위(팔꿈치 높이)이고, 가운데가 어깨에서 팔 길이(어깨~팔꿈치 + 팔꿈치~손끝, ANSUR II 중앙값 328+469mm) 안', () => {
  const [tray] = boxes('tray'), parts = spec.people[0].parts;
  const fore = parts.filter((p) => p.a && p.a[2] === p.b[2]);   // 수평 캡슐 = 아래팔
  assert.equal(fore.length, 2);
  for (const f of fore) {
    const d = unit(f.b.map((v, i) => v - f.a[i])), tip = f.b.map((v, i) => v + d[i] * f.r);
    assert.ok(Math.abs(tip[0] - tray.max[0]) < 2e-3 && tip[1] >= tray.min[1] && tip[1] <= tray.max[1] && tip[2] > tray.max[2], `fingertip ${tip}`);
  }
  const c = tray.min.map((v, i) => (v + tray.max[i]) / 2);
  for (const ua of parts.filter((p) => p.a && p.a[2] > p.b[2] && p.a[1] !== 0)) {   // 위팔(위→아래)
    const sh = [ua.a[0], ua.a[1], ua.a[2] + ua.r];
    assert.ok(Math.hypot(...c.map((v, i) => v - sh[i])) <= 0.328 + 0.469, 'tray centre within arm reach');
  }
});

test('흄 후드: 이음매마다 가장 가까운 후드까지 4~6in, 덕트 지름 3in(29 CFR 1910.252(c)(3)(i) 표에서 같은 행), 슬롯 높이 3in', () => {
  const boxDist = (p, b) => Math.hypot(...p.map((v, i) => Math.max(b.min[i] - v, 0, v - b.max[i])));
  for (const g of spec.goals) {
    const dist = Math.min(...boxes('hood').map((h) => boxDist(g.pos, h))) / 0.0254;
    assert.ok(dist >= 4 - 1e-6 && dist <= 6 + 1e-6, `${g.id}: ${dist.toFixed(2)} in`);
  }
  for (const h of boxes('hood')) assert.ok(Math.abs(h.max[2] - h.min[2] - 3 * 0.0254) < 2e-3);
  const ducts = spec.obstacles.rods.filter((r) => r.kind === 'duct');
  assert.ok(ducts.length === boxes('hood').length && ducts.every((r) => Math.abs(2 * r.r - 3 * 0.0254) < 1e-6));
});
