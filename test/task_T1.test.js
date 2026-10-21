import { test } from 'node:test';
import assert from 'node:assert/strict';
import T1, { GOALS, SIT, APPROACH, lift } from '../tasks/T1/scene.mjs';
import { useTask, endpoint, check } from '../scripts/make_paths.mjs';

// lift(tasks/T1/scene.mjs): 집기 직전 툴 끝 높이. 툴 축 둘레 방향(J6)을 역기구학이 정하므로, 어느 방향이든 툴 구가 옷이 놓인 면에서
// margin 이상 떨어지는지, 그리고 1cm 낮추면 어떤 방향에서는 margin 안으로 들어오는지(가장 낮은 cm 값인지)를 직접 돌려 본다.
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
function lowest(pos, dir) {   // 툴 축 둘레 360 방향 중 툴 구 아래 끝의 가장 낮은 높이
  const u = unit(cross(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), v = cross(dir, u), { tcp, spheres } = T1.tool;
  let low = Infinity;
  for (let k = 0; k < 360; k++) {
    const a = (k * Math.PI) / 180, ex = u.map((x, i) => Math.cos(a) * x + Math.sin(a) * v[i]), ey = cross(dir, ex);
    for (const [x, y, z, r] of spheres) low = Math.min(low, pos[2] + dir[2] * (z - tcp) + ex[2] * x + ey[2] * y - r);
  }
  return low;
}
// 바닥·가구 윗면에 놓인 옷: [면 높이, margin(바닥 1cm, 가구 3cm)]
const SURFACE = { bed: [SIT, 0.03], under: [0, 0.01], night: [0, 0.01] };

for (const [id, [h, margin]] of Object.entries(SURFACE)) {
  test(`T1 ${id}: 툴이 어느 방향으로 돌아도 툴 구가 면에서 ${margin * 100}cm 이상, 1cm 낮추면 모자람`, () => {
    const g = T1.goals.find((x) => x.id === id), tilt = GOALS[id][3];
    assert.ok(Math.abs(g.pos[2] - (h + lift(tilt, margin))) < 1e-9, 'goal height uses lift');
    assert.ok(lowest(g.pos, g.dir) - h >= margin - 1e-9, `${((lowest(g.pos, g.dir) - h) * 100).toFixed(2)} cm`);
    assert.ok(lowest([g.pos[0], g.pos[1], g.pos[2] - 0.01], g.dir) - h < margin, 'lift is not the lowest cm value');
  });
}

// 주석에 적은 자리 관계(scene.mjs): 출발은 바구니 위 15.6cm, 침대 위 옷은 가장자리에서 18cm 안쪽, 의자 밑 옷은 앉는 판 아래 9cm 안쪽,
// 협탁 옆 옷은 협탁 밖, 늘어진 옷은 그 면 앞 5cm(책상은 상판 아래, 등받이는 등받이 높이 안)
test('T1 출발과 목적지가 주석에 적은 가구 자리와 맞음', () => {
  const B = (kind) => T1.obstacles.boxes.filter((b) => b.kind === kind);
  const inXY = (p, b) => p[0] > b.min[0] && p[0] < b.max[0] && p[1] > b.min[1] && p[1] < b.max[1];
  const g = Object.fromEntries(T1.goals.map((x) => [x.id, x.pos]));
  const cm = (v) => Math.round(v * 1000) / 10;
  const [floor] = B('basket'), rim = Math.max(...B('basket').map((b) => b.max[2]));
  assert.ok(inXY(T1.start.pos, floor) && cm(T1.start.pos[2] - rim) === 15.6, 'start above the basket');
  const [bed] = B('bed'), [seat, back] = B('chair'), [ns] = B('nightstand'), [desk] = B('desk');
  assert.ok(inXY(g.bed, bed) && cm(bed.max[1] - g.bed[1]) === 18 && g.bed[2] > bed.max[2], 'bed');
  assert.ok(inXY(g.under, seat) && cm(g.under[1] - seat.min[1]) === 9 && g.under[2] < seat.min[2], 'under');
  assert.ok(!inXY(g.night, ns) && g.night[2] < ns.max[2], 'night');
  assert.ok(cm(desk.min[0] - g.desk[0]) === 5 && g.desk[2] < desk.min[2], 'desk');
  assert.ok(cm(back.min[1] - g.back[1]) === 5 && g.back[2] > back.min[2] && g.back[2] < back.max[2], 'back');
});

// scene.mjs 의 '끝 값' 주석(measure.mjs goals·approach 측정): 고른 목적지·출발·공통 직선은 되고, 한 칸 더 나간 값은 안 된다.
// 된다 = 경로 계산과 같은 자세 찾기(endpoint)가 되고, 빠져나오기 직선의 역기구학 점이 모두 충돌·여유 부족 없음
test('T1 고른 목적지·출발·공통 직선은 되고, 한 칸 더 나간 값은 안 됨', () => {
  useTask(T1, {});
  const deg = Math.PI / 180, ok = (pos, dir, approach) => { try { return endpoint({ pos, dir, approach }, 'x').depart.every((q) => check(q).ok); } catch { return false; } };
  const goal = ([r, th, z, tilt], approach = APPROACH) => ok([r * Math.cos(th * deg), r * Math.sin(th * deg), z], [Math.cos(th * deg) * Math.cos(tilt * deg), Math.sin(th * deg) * Math.cos(tilt * deg), -Math.sin(tilt * deg)], approach);
  const NEXT = { bed: 0.72, desk: 0.52, under: 0.68, back: 0.52, night: 0.46 };   // 측정한 다음 r
  for (const [id, g] of Object.entries(GOALS)) {
    assert.ok(goal(g), `${id} chosen`);
    assert.ok(!goal([NEXT[id], ...g.slice(1)]), `${id} r=${NEXT[id]} should fail`);
  }
  for (const id of ['bed', 'desk', 'back']) assert.ok(!goal(GOALS[id], 0.20), `${id} approach 0.20 should fail`);
  assert.ok(ok(T1.start.pos, T1.start.dir, 0) && !ok([T1.start.pos[0], T1.start.pos[1], 0.45], T1.start.dir, 0), 'start z 0.42 ok, 0.45 not');
});
