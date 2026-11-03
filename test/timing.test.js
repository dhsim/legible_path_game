import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timeProfile, poseAt } from '../lib/timing.js';
import { VEL, ACC } from '../lib/robot.js';
import { METRICS, shownValue } from '../lib/metrics.js';

// 화면은 lib/timing.js 의 시간 배분대로 재생한다. 모든 작업 경로 데이터의 모든 후보(와 소개 경로)에서 그 재생이 관절 한계를 지키는지 본다.
const DIR = new URL('../public/data/tasks/', import.meta.url);
const datas = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8')).tasks.map((t) => JSON.parse(readFileSync(new URL(t.file, DIR), 'utf8')));
const all = datas.flatMap((d) => [...Object.values(d.segments).flatMap((s) => s.cards), ...(d.practice ? d.practice.cards : []), ...(d.demo ? [{ id: `${d.id}:demo`, ...d.demo }] : [])]);

test('재생 시각은 저장된 시각 t 와 같고, 카드의 이동 시간 숫자도 지금 계산으로 같음(카드의 이동 시간과 화면 재생이 같은 계산)', () => {
  for (const c of all) {
    const { t } = timeProfile(c.q);
    assert.ok(t.every((v, i) => Math.abs(v - c.t[i]) < 0.002), c.id);
    // 공용 lib/timing.js 가 바뀌어도(spec_hash 에 들어가지 않음) 데이터 파일의 보이는 숫자가 그대로인지
    if ('time_s' in c) assert.equal(c.time_s, shownValue(METRICS.time_s, t[t.length - 1]), c.id);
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
