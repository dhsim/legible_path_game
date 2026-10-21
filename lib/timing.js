// 관절 경로 시간 배분: 관절 속도·가속도 한계 안에서 가장 빠르게. 경로 계산(scripts/make_paths.mjs)과 화면 재생(src/scene.js)이 같이 쓴다.
//
// 저장된 관절 점 사이를 0.01rad 이하 조각으로 나눈다(화면 재생과 같은 직선 보간).
// 경로 매개변수 s = '모든 관절이 최고 속도로 갈 때 걸리는 시간'. 조각 경계마다 x = (ds/dt)² 를 두고 조각 안은 등가속으로 본다.
//   - 속도: x ≤ 1 (어떤 관절도 최고 속도를 넘지 않음)
//   - 가속도: 조각 안에서 관절 가속도 = u·(d²s/dt²) 이므로 |d²s/dt²| ≤ min_j ACC_j/|u_j|
//   - 꺾이는 점: 관절 속도 방향이 이웃 두 조각(약 0.01rad) 동안 바뀌는 것으로 보고, 그 동안 가속도가 한계를 넘지 않게
//     x ≤ ACC_j·(앞뒤 조각 평균 길이)/|Δu_j|  (실제 제어기의 짧은 블렌딩에 해당)
// 정지에서 출발해 정지로 끝나며, 앞에서 한 번(가속)·뒤에서 한 번(감속) 훑는다.
import { VEL, ACC } from './robot.js';

const maxAbs = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const lerpQ = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Q: 저장된 관절 점. 돌려주는 값: t(저장 점마다의 시각), dense(조각 경계 자세), denseT(조각 경계 시각), at(저장 점마다의 dense 번호)
export function timeProfile(Q) {
  const P = [Q[0]], at = [0];
  for (let k = 1; k < Q.length; k++) {
    const n = Math.ceil(maxAbs(Q[k], Q[k - 1]) / 0.01);
    for (let i = 1; i <= n; i++) P.push(i === n ? Q[k] : lerpQ(Q[k - 1], Q[k], i / n));   // 조각 끝은 저장 점 그대로(a + (b - a)·1 은 부동소수 오차로 b 와 다를 수 있음)
    at.push(P.length - 1);   // 같은 점이 이어지면(n=0) 앞 점과 같은 번호
  }
  const ds = [], u = [];
  for (let i = 1; i < P.length; i++) {
    const dq = P[i].map((v, j) => v - P[i - 1][j]), d = Math.max(...dq.map((v, j) => Math.abs(v) / VEL[j]));
    ds.push(d); u.push(dq.map((v) => v / d));
  }
  const m = ds.length;
  if (m === 0) return { t: at.map(() => 0), dense: P, denseT: [0], at };
  const amax = u.map((uk) => Math.min(...uk.map((v, j) => (Math.abs(v) > 1e-12 ? ACC[j] / Math.abs(v) : Infinity))));
  const x = new Array(m + 1).fill(1);
  x[0] = x[m] = 0;
  for (let k = 1; k < m; k++) for (let j = 0; j < 6; j++) {
    const du = Math.abs(u[k][j] - u[k - 1][j]);
    if (du > 1e-12) x[k] = Math.min(x[k], (ACC[j] * (ds[k - 1] + ds[k])) / 2 / du);
  }
  for (let k = 0; k < m; k++) x[k + 1] = Math.min(x[k + 1], x[k] + 2 * amax[k] * ds[k]);
  for (let k = m - 1; k >= 0; k--) x[k] = Math.min(x[k], x[k + 1] + 2 * amax[k] * ds[k]);
  const T = [0];
  for (let k = 0; k < m; k++) T.push(T[k] + (2 * ds[k]) / (Math.sqrt(x[k]) + Math.sqrt(x[k + 1])));
  return { t: at.map((i) => T[i]), dense: P, denseT: T, at };
}

// 시각 sec 의 자세(조각 경계 사이 직선 보간)
export function poseAt({ dense, denseT }, sec) {
  if (sec <= 0) return dense[0];
  if (sec >= denseT[denseT.length - 1]) return dense[dense.length - 1];
  let lo = 0, hi = denseT.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (denseT[mid] <= sec) lo = mid; else hi = mid; }
  return lerpQ(dense[lo], dense[hi], (sec - denseT[lo]) / (denseT[hi] - denseT[lo] || 1));
}
