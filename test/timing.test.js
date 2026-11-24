import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timeProfile, poseAt } from '../lib/timing.js';
import { VEL, ACC } from '../lib/robot.js';

// 화면은 lib/timing.js 의 시간 배분대로 재생한다. 모든 작업 경로 데이터의 모든 후보(와 소개 경로)에서 그 재생이 관절 한계를 지키는지 본다.
const DIR = new URL('../public/data/tasks/', import.meta.url);
const datas = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8')).tasks.map((t) => JSON.parse(readFileSync(new URL(t.file, DIR), 'utf8')));
const all = datas.flatMap((d) => [...Object.values(d.segments).flatMap((s) => s.cards), ...(d.practice ? d.practice.cards : []), ...(d.demo ? [{ id: `${d.id}:demo`, ...d.demo }] : [])]);

// 화면 재생(src/scene.js profile·play)과 같은 계산: lib/timing.js 시간 배분, 카드에 playback_dense_t 가 있으면 그 시각(C1 직진 카드: 옮기는 부분만
// route_shape.movement_time_scale 배로 빨리, 손목 돌리기는 그대로 — scripts/build_c1_two_styles.mjs), playback_duration_s 가 있으면 그 길이로 늘이거나 줄임
const playbackT = (c) => {
  const p = timeProfile(c.q), dense = c.playback_dense_t?.length === p.denseT.length ? c.playback_dense_t : p.denseT;
  const k = Number.isFinite(c.playback_duration_s) && c.playback_duration_s > 0 ? c.playback_duration_s / dense.at(-1) : 1;
  return p.at.map((i) => dense[i] * k);
};
test('재생 시각은 저장된 시각 t 와 같음(카드의 이동 시간과 화면 재생이 같은 계산)', () => {
  for (const c of all) assert.ok(playbackT(c).every((v, i) => Math.abs(v - c.t[i]) < 0.002), c.id);
});

test('C1 직진 카드의 빠른 재생은 문서화된 모양만: 옮기는 부분은 기본 시간 배분의 한 배율, 손목 돌리기 길이는 그대로, 시각은 늘어나기만', () => {
  const special = all.filter((c) => c.playback_dense_t);
  assert.ok(special.length > 0);
  for (const c of special) {
    const p = timeProfile(c.q), d = c.playback_dense_t, rs = c.route_shape;
    assert.equal(d.length, p.denseT.length, c.id);
    assert.ok(d.every((v, i) => i === 0 ? v === 0 : v >= d[i - 1]), c.id);
    if (!rs) continue;   // 소개 경로(demo)는 G3 직진 카드와 같은 시각
    assert.equal(rs.kind, 'straight-then-wrist-turn', c.id);
    const join = p.at[rs.arrival_index], r = d[join] / p.denseT[join];
    for (let i = 1; i <= join; i++) assert.ok(Math.abs(d[i] / p.denseT[i] - r) < 1e-6, `${c.id} move part is one uniform scale`);
    assert.ok(Math.abs(d.at(-1) - d[join] - rs.wrist_duration_s) < 1e-6, `${c.id} wrist duration kept`);
    assert.ok(Math.abs(d.at(-1) - c.playback_duration_s) < 1e-6, c.id);
    // 빨라진 재생에서도 관절 속도는 한계 안
    for (let k = 1; k < p.dense.length; k++) if (d[k] > d[k - 1]) assert.ok(p.dense[k].every((x, j) => Math.abs(x - p.dense[k - 1][j]) / (d[k] - d[k - 1]) <= VEL[j] * (1 + 1e-6)), `${c.id} joint speed`);
  }
});

// 재생은 0.01rad 조각 사이를 직선으로 잇는다. 검사 세 가지:
//   - 모든 조각에서 관절 속도 ≤ 최고 속도
//   - 곧게 이어지는 조각 사이(가속·감속 구간)에서 관절 가속도 ≤ 한계
//   - 관절 방향이 크게 꺾이는 점(최고 속도 기준 50% 넘게 바뀜)에서는 거의 멈춤(최고 속도의 12% 이하). 작은 꺾임은 짧은 블렌딩으로 지난다
test('재생 중 관절 속도·가속도가 한계 안이고, 크게 꺾이는 곳에서는 거의 멈춤', () => {
  let worstV = 0, worstA = 0, worstCorner = 0;
  for (const c of all) {
    const { dense, denseT } = timeProfile(c.q);
    const st = [];
    for (let k = 1; k < dense.length; k++) {
      const dq = dense[k].map((x, j) => x - dense[k - 1][j]), dt = denseT[k] - denseT[k - 1], s = Math.max(...dq.map((v, j) => Math.abs(v) / VEL[j]));
      if (dt > 0) st.push({ dq, dt, s, u: dq.map((v) => v / s) });
    }
    for (const x of st) worstV = Math.max(worstV, x.s / x.dt);
    for (let k = 1; k < st.length; k++) {
      const a = st[k - 1], b = st[k], turn = Math.max(...b.u.map((v, j) => Math.abs(v - a.u[j]) / VEL[j]));
      if (turn < 1e-6) worstA = Math.max(worstA, ...b.dq.map((v, j) => Math.abs(v / b.dt - a.dq[j] / a.dt) / ((a.dt + b.dt) / 2) / ACC[j]));
      else if (turn > 0.5) worstCorner = Math.max(worstCorner, (a.s / a.dt + b.s / b.dt) / 2);
    }
  }
  assert.ok(worstV <= 1 + 1e-6, `velocity ratio ${worstV}`);
  assert.ok(worstA <= 1 + 1e-3, `acceleration ratio ${worstA}`);
  assert.ok(worstCorner <= 0.12, `speed ratio at sharp corners ${worstCorner}`);
});

test('재생 자세는 처음·끝과 중간 시각에서 경로를 따름', () => {
  const c = all[0], prof = timeProfile(c.q);
  assert.deepEqual(poseAt(prof, -1), c.q[0]);
  assert.deepEqual(poseAt(prof, 1e9), c.q[c.q.length - 1]);
  const k = Math.floor(prof.dense.length / 2), mid = poseAt(prof, prof.denseT[k]);
  assert.ok(mid.every((v, j) => Math.abs(v - prof.dense[k][j]) < 1e-9));
});
