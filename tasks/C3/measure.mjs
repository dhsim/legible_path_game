// 작업 C3 장면의 자리·간격을 정한 측정을 다시 낸다(node 전용, 데이터 파일과 무관). usage: node tasks/C3/measure.mjs
//   1. 받침 충돌 구의 바깥 끝(테이블 시작 X0)  2. 로봇 링크 1~3 이 뒤로 나오는 범위(통 자리)
//   3. 머그·냅킨·나이프 자리(leximin)와 다섯 곳 사이 가장 가까운 거리  4. 끝점(들어 올린 끝) 자세의 사람 거리
import { readFileSync } from 'node:fs';
import { linkFrames, apply } from '../../lib/robot.js';
import { useTask, endpoint, check } from '../../scripts/make_paths.mjs';
import { loadTask } from '../index.mjs';

const SPH = JSON.parse(readFileSync(new URL('../../lib/m0609_spheres.json', import.meta.url), 'utf8')).links;
const f3 = (v) => v.toFixed(3);
const b = SPH[0];
console.log(`1. base spheres: x ${f3(Math.min(...b.map((s) => s[0] - s[3])))}..${f3(Math.max(...b.map((s) => s[0] + s[3])))}, y ${f3(Math.min(...b.map((s) => s[1] - s[3])))}..${f3(Math.max(...b.map((s) => s[1] + s[3])))}`);

// 2. J1 이 앞쪽(|J1| ≤ 90°), J2 ≥ 0(테이블 쪽으로 숙임), J3 전 범위에서 z 0.14(통 높이 + MARGIN) 아래 링크 1~3 구의 가장 뒤 x
let back = Infinity;
for (let j1 = -90; j1 <= 90; j1 += 5) for (let j2 = 0; j2 <= 95; j2 += 5) for (let j3 = -150; j3 <= 150; j3 += 10) {
  const F = linkFrames([j1, j2, j3, 0, 0, 0].map((d) => (d * Math.PI) / 180));
  for (const k of [1, 2, 3]) for (const s of SPH[k]) { const p = apply(F[k], s); if (p[2] - s[3] < 0.14 && p[2] + s[3] > 0) back = Math.min(back, p[0] - s[3]); }
}
console.log(`2. links 1-3 below z 0.14 reach back to x ${f3(back)}`);

// 3. 격자 점마다 목적지 자세와 들어 올리는 직선이 되는지(그 물건 높이), 바닥 자국이 테이블 안이고 아래팔·접시·잔과 겹치지 않는지 본 뒤 leximin
const { spec, metrics } = await loadTask('C3');
const G = Object.fromEntries(spec.goals.map((g) => [g.id, g]));
const liftOk = (g) => { try { return endpoint(g, g.id).depart.every((q) => check(q).ok); } catch { return false; } };
const fixedKinds = ['plate', 'glass', 'table', 'chair', 'tub', 'cart', 'stand'];
useTask({ ...spec, obstacles: { rods: spec.obstacles.rods.filter((o) => fixedKinds.includes(o.kind)), boxes: spec.obstacles.boxes.filter((o) => fixedKinds.includes(o.kind)) } }, metrics);
console.log(`3. plate/glass goal + lift line ok: ${liftOk(G.plate)}, ${liftOk(G.glass)}`);
const parts = spec.people[0].parts, fore = [parts[5], parts[7]];
const HALF = { mug: [0.038, 0.038], napkin: [0.1, 0.1], knife: [0.01, 0.105] };   // 머그 지름 7.6, 냅킨 20x20, 나이프 2x21 cm 의 절반
const tbl = spec.obstacles.boxes.find((o) => o.kind === 'table');
const rect = (id, c) => [c[0] - HALF[id][0], c[1] - HALF[id][1], c[0] + HALF[id][0], c[1] + HALF[id][1]];
const gap = (p, q) => Math.hypot(Math.max(0, p[0] - q[2], q[0] - p[2]), Math.max(0, p[1] - q[3], q[1] - p[3]));
const placed = [...spec.obstacles.boxes.filter((o) => o.kind === 'plate').map((o) => [o.min[0], o.min[1], o.max[0], o.max[1]]),
  ...spec.obstacles.rods.filter((o) => o.kind === 'glass').map((o) => [o.a[0] - o.r, o.a[1] - o.r, o.a[0] + o.r, o.a[1] + o.r])];
const offArm = (r) => fore.every((o) => { let m = Infinity; for (let t = 0; t <= 1; t += 0.02) { const x = o.a[0] + (o.b[0] - o.a[0]) * t, y = o.a[1] + (o.b[1] - o.a[1]) * t; m = Math.min(m, gap([x, y, x, y], r)); } return m > o.r; });
const fits = (id, c) => { const r = rect(id, c); return r[0] >= tbl.min[0] && r[1] >= tbl.min[1] && r[2] <= tbl.max[0] && r[3] <= tbl.max[1] && offArm(r) && placed.every((q) => gap(r, q) > 0); };
const cells = {};
for (const id of ['mug', 'napkin', 'knife']) {
  cells[id] = [];
  for (let x = 0.15; x <= 0.9; x += 0.03) for (let y = 0.36; y >= -0.375; y -= 0.03) {
    const c = [+x.toFixed(2), +y.toFixed(2)];
    if (fits(id, c) && liftOk({ ...G[id], pos: [c[0], c[1], G[id].pos[2]] })) cells[id].push(c);
  }
}
console.log(`   feasible cells: ${Object.entries(cells).map(([k, v]) => `${k} ${v.length}`).join(', ')}`);
const xy = (id) => G[id].pos.slice(0, 2), d2 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
let best = null;
for (const m of cells.mug) for (const n of cells.napkin) for (const k of cells.knife) {
  if (gap(rect('mug', m), rect('napkin', n)) <= 0 || gap(rect('mug', m), rect('knife', k)) <= 0 || gap(rect('napkin', n), rect('knife', k)) <= 0) continue;
  const p = [xy('plate'), xy('glass'), m, n, k], ds = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) ds.push(d2(p[i], p[j]));
  ds.sort((u, v) => u - v);
  const i = best ? ds.findIndex((v, j) => Math.abs(v - best.ds[j]) > 1e-9) : 0;
  if (!best || (i >= 0 && ds[i] > best.ds[i])) best = { ds, pick: { mug: m, napkin: n, knife: k } };   // 작은 거리부터 견줘 큰 쪽, 같으면 먼저 나온 것
}
console.log(`   leximin pick ${JSON.stringify(best.pick)}, nearest two items ${(best.ds[0] * 100).toFixed(1)} cm (scene: ${JSON.stringify(Object.fromEntries(['mug', 'napkin', 'knife'].map((id) => [id, xy(id)])))})`);

// 4. 장면 그대로에서 끝점 자세(출발, 들어 올린 끝)의 사람 거리
useTask(spec, metrics);
console.log(`4. person distance at lifted poses (cm): ${[spec.start, ...spec.goals].map((g) => `${g.id || 'start'} ${Math.round(check(endpoint(g, g.id || 'start').outQ).person * 100)}`).join(', ')}`);
