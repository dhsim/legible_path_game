// 두산 M0609 경로 후보를 미리 계산해 public/data/paths.json 에 저장한다(화면은 저장된 관절 경로와 시각을 그대로 재생).
//
// 장면(콘셉트): 로봇 앞쪽 300°를 두른 비계 틀(기둥, 가로대), 위에서 내려온 봉, 낮은 상자. 기둥 사이 칸마다 목적지 1개.
// 구간 경로 = [출발 칸에서 툴 축을 따라 빠져나오기] + [옮기기] + [도착 칸으로 들어가기]
//   - 빠져나오기·들어가기는 목적지마다 한 번만 계산해 모든 후보가 똑같이 쓴다(공통 구간, 경로 점 번호 common 에 표시).
//   - 옮기기만 후보마다 다르다: 관절 보간, 툴 끝 직선, 틀 안쪽 통로를 지나는 경유점, 팔을 접는 경유점.
// 숫자(저장된 점 사이를 직선 보간한 '화면에서 재생되는 경로'로 잼):
//   - time_s: 관절 속도·가속도 한계 안에서 가장 빠른 시간(정지→출발, 꺾이는 곳 감속, 정지 포함). 재생 시각 t 도 같은 계산
//   - motion_cm: 툴 끝 이동 거리
//   - clearance_cm: 옮기는 동안(공통 구간 제외) 로봇 표면과 장애물(틀·봉·상자) 사이 최소 거리. 전체 구간 값은 clearance_all_cm
// 후보 고르기: 서로 지배하지 않고, 반올림한 표시 값으로도 지배·중복이 없고, 툴 경로가 공간적으로 다른 CARDS 개 중 숫자 차이가 가장 큰 조합.
// usage: node scripts/make_paths.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { linkFrames, apply, LIMITS, TOOL_LEN, TOOL_R } from '../lib/robot.js';
import { timeProfile } from '../lib/timing.js';
import { CARDS, MIN_CARDS } from '../lib/config.js';

const VERSION = 'm0609-2';
const deg = Math.PI / 180;
const MARGIN = 0.015;        // m. 로봇 표면과 장애물 최소 여유
const SELF_MARGIN = 0.005;   // m. 로봇 링크끼리 최소 여유
const TABLE_MARGIN = 0.01;   // m. 작업대 위 최소 여유(받침·어깨 제외)
const SAFE_STEP = 0.01;      // m. 충돌 검사 사이 로봇 표면이 움직일 수 있는 최대 거리(남은 여유가 더 작으면 그만큼)
const DEPART = 0.16;         // m. 칸에서 툴 축을 따라 빠져나오는 공통 직선(입구에서도 팔뚝이 틀에서 떨어지도록)
const RDP_TOL = 0.004;       // rad. 저장 점을 줄일 때 허용하는 관절 오차
const MIN_SPATIAL = 0.06;    // m. 고른 후보끼리 툴 경로가 어딘가에서 이만큼은 벌어져야 함(화면에서 다른 길로 보이게)

// ---------- 벡터 ----------
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(...a);
const xyz = (p) => [p[0], p[1], p[2]];   // 구는 [x, y, z, 반지름]
const polar = (r, th, z) => [r * Math.cos(th), r * Math.sin(th), z];
const lerpQ = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const maxAbs = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
function slerp(a, b, t) {   // 단위 벡터 구면 보간
  const w = angle(a, b);
  if (w < 1e-9) return a;
  const s = Math.sin(w);
  return add(mul(a, Math.sin((1 - t) * w) / s), mul(b, Math.sin(t * w) / s));
}
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const radial = (th, tilt) => [Math.cos(th) * Math.cos(tilt), Math.sin(th) * Math.cos(tilt), -Math.sin(tilt)];

// ---------- 장면 ----------
// 로봇 앞쪽 300°(-150°~+150°)를 두른 선반 틀: 60° 간격 기둥 6개 사이에 열 5개, 열마다 아랫단·윗단 칸(목적지 10개).
// 뒤쪽은 받침 케이블 쪽이고, 비워 두어야 J1 이 앞쪽으로만 돈다. 열 사이에는 위에서 내려온 봉과 상자를 둬서
// 옮기는 길에 따라 가까이 지나기도, 돌아가기도 하게 한다(목적지 자체는 기둥에서 30° 떨어져 넉넉함).
const N_COL = 5, SPAN = 300 * deg, R_POST = 0.76, POST_H = 1.0, BEAM_Z = [0.40, 0.85];   // 가로대는 손목이 지나는 높이를 피해 칸 사이에
const colAt = (k) => -SPAN / 2 + ((k + 0.5) * SPAN) / N_COL;   // 열 가운데 각도: -120, -60, 0, 60, 120
const postAt = (k) => -SPAN / 2 + (k * SPAN) / N_COL;          // 기둥: -150, -90, -30, 30, 90, 150
const rods = [], boxes = [];
for (let k = 0; k <= N_COL; k++) {
  const a = polar(R_POST, postAt(k), 0);
  rods.push({ a, b: [a[0], a[1], POST_H], r: 0.025, kind: 'post' });
  if (k === N_COL) break;
  const b = polar(R_POST, postAt(k + 1), 0);
  for (const z of BEAM_Z) rods.push({ a: [a[0], a[1], z], b: [b[0], b[1], z], r: 0.018, kind: 'beam' });
}
for (const th of [-30, 90]) rods.push({ a: polar(0.50, th * deg, 1.05), b: polar(0.50, th * deg, 0.85), r: 0.02, kind: 'hanging' });   // 위에서 내려온 봉(열 사이)
const crate = (r, th, sx, sy, sz) => { const c = polar(r, th, 0); boxes.push({ min: [c[0] - sx / 2, c[1] - sy / 2, 0], max: [c[0] + sx / 2, c[1] + sy / 2, sz] }); };
// 낮은 상자(열 사이). 팔뚝이 옆으로 비켜 있어(윗단은 열의 +30°, 아랫단은 -30° 쪽) 높으면 이웃 목적지 자세와 부딪힌다
crate(0.50, -90 * deg, 0.12, 0.12, 0.06);
crate(0.50, 30 * deg, 0.12, 0.12, 0.06);

// 목적지: 열마다 아랫단(15cm)·윗단(60cm) 칸. 툴은 칸 안쪽으로 20° 숙여 들어간다.
const TILT = 20 * deg, R_GOAL = 0.68;
const goalSpec = Array.from({ length: 2 * N_COL }, (_, i) => {
  const th = colAt(Math.floor(i / 2));
  return { id: `G${i + 1}`, pos: polar(R_GOAL, th, i % 2 ? 0.60 : 0.15), dir: radial(th, TILT), inBay: true };
});
// 출발 자세와 연습 두 점: 틀 안쪽(칸 밖), 장애물에서 떨어진 곳
const START = { pos: polar(0.15, -20 * deg, 0.50), dir: [0, 0, -1], inBay: false };   // 받침 앞에서 툴이 아래를 보는 대기 자세(출발 구간 10개가 모두 되도록 후보 비교로 고름)
const PRACTICE = [{ pos: polar(0.40, -60 * deg, 0.30), dir: radial(-60 * deg, TILT), inBay: false }, { pos: polar(0.40, 60 * deg, 0.30), dir: radial(60 * deg, TILT), inBay: false }];

// ---------- 충돌 모델 ----------
const SPH = JSON.parse(readFileSync(new URL('../lib/m0609_spheres.json', import.meta.url), 'utf8')).links.map((l) => l.map((s) => [...s]));
SPH[6].push(...[TOOL_R, 0.03, 0.05, 0.07, TOOL_LEN - TOOL_R].map((z) => [0, 0, z, TOOL_R]));   // 막대 툴(화면의 툴과 같은 굵기·길이)
const BOUND = SPH.map((l) => {   // 링크 전체를 감싸는 구(먼 것을 먼저 거른다)
  const c = l.reduce((a, s) => add(a, xyz(s)), [0, 0, 0]).map((v) => v / l.length);
  return [...c, Math.max(...l.map((s) => norm(sub(xyz(s), c)) + s[3]))];
});
// 자기 충돌을 보는 링크 쌍: 이웃이 아닌 모든 쌍에서, 관절 덮개가 늘 맞닿는 구조적 겹침(0-2, 2-4, 4-6, 무작위 자세 98~100% 겹침)만 뺀다
const STRUCTURAL = new Set(['0-2', '2-4', '4-6']);
const SELF_PAIRS = [];
for (let a = 0; a < 7; a++) for (let b = a + 2; b < 7; b++) if (!STRUCTURAL.has(`${a}-${b}`)) SELF_PAIRS.push([a, b]);
function segDist(p, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return norm(sub(p, add(a, mul(ab, t))));
}
const boxDist = (p, b) => norm(p.map((v, i) => Math.max(b.min[i] - v, 0, v - b.max[i])));
const OBST = [...rods.map((o) => (p) => segDist(xyz(p), o.a, o.b) - o.r), ...boxes.map((b) => (p) => boxDist(xyz(p), b))];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// 자세 q 검사. clear: 장애물까지 정확한 최소 거리, gap: 세 여유(장애물·자기·작업대)의 남은 값 중 최소(하한)
function check(q) {
  const F = linkFrames(q);
  const world = SPH.map((l, k) => l.map((s) => [...apply(F[k], s), s[3]]));
  const bc = BOUND.map((b, k) => [...apply(F[k], b), b[3]]);
  let clear = Infinity, table = Infinity, self = Infinity;
  for (let k = 0; k < 7; k++) {
    // 받침(link0)은 움직이지 않아 모든 경로에서 같은 값이므로 거리에서 뺀다(장면과 닿지 않는지는 시작할 때 따로 확인)
    if (k >= 1) for (const d of OBST) if (d(bc[k]) - bc[k][3] < clear) for (const s of world[k]) clear = Math.min(clear, d(s) - s[3]);
    if (k >= 2) {
      const lb = bc[k][2] - bc[k][3];
      table = Math.min(table, lb > TABLE_MARGIN ? lb : Math.min(...world[k].map((s) => s[2] - s[3])));
    }
  }
  for (const [a, b] of SELF_PAIRS) {
    const lb = dist3(bc[a], bc[b]) - bc[a][3] - bc[b][3];
    if (lb > SELF_MARGIN) { self = Math.min(self, lb); continue; }
    for (const s of world[a]) for (const t of world[b]) self = Math.min(self, dist3(s, t) - s[3] - t[3]);
  }
  const gap = Math.min(clear - MARGIN, self - SELF_MARGIN, table - TABLE_MARGIN);
  return { clear, gap, ok: gap > 0 && q.every((v, i) => Math.abs(v) <= LIMITS[i]) };
}

// 관절 j 가 조금 돌 때 그 뒤 링크 표면이 움직일 수 있는 최대 거리 비율(m/rad). 무작위 자세에서 재고 10% 더한다
const LEVER = (() => {
  const R = [0, 0, 0, 0, 0, 0];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 400; n++) {
    const F = linkFrames(LIMITS.map((L) => (rnd() * 2 - 1) * Math.min(L, Math.PI)));
    for (let j = 0; j < 6; j++) {
      const o = [F[j + 1][3], F[j + 1][7], F[j + 1][11]], z = [F[j + 1][2], F[j + 1][6], F[j + 1][10]];
      for (let k = j + 1; k < 7; k++) for (const s of SPH[k]) {
        const p = sub(apply(F[k], s), o);
        R[j] = Math.max(R[j], norm(sub(p, mul(z, dot(p, z)))) + s[3]);
      }
    }
  }
  return R.map((r) => r * 1.1);
})();

// qa→qb 관절 직선을 검사한다. 두 검사 사이 표면 이동이 min(남은 여유, SAFE_STEP)/2 를 넘지 않게 나눈다(링크 쌍은 서로 움직이므로 절반)
function checkLine(qa, qb, onSample) {
  const dq = sub(qb, qa), M = dq.reduce((s, v, i) => s + Math.abs(v) * LEVER[i], 0);
  for (let t = 0; ;) {
    const q = lerpQ(qa, qb, t), c = check(q);
    onSample(q, c);
    if (!c.ok) return false;
    if (t >= 1) return true;
    t = M > 0 ? Math.min(1, t + Math.max(Math.min(c.gap, SAFE_STEP), 0.001) / (2 * M)) : 1;
  }
}

// ---------- 역기구학(툴 끝 위치 + 툴 축 방향, 감쇠 최소제곱) ----------
const tipAxis = (q) => { const F = linkFrames(q)[6]; return { tip: apply(F, [0, 0, TOOL_LEN]), axis: [F[2], F[6], F[10]] }; };
function solve6(A, b) {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < 6; c++) {
    let p = c; for (let r = c + 1; r < 6; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 6; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 7; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, i) => row[6] / row[i]);
}
function ik(pos, dir, seed, iters = 80) {
  let q = [...seed];
  const err = (q) => { const { tip, axis } = tipAxis(q); return [...sub(pos, tip), ...cross(axis, dir)]; };
  for (let it = 0; it < iters; it++) {
    const e = err(q);
    if (Math.hypot(e[0], e[1], e[2]) < 1e-4 && Math.hypot(e[3], e[4], e[5]) < 1e-4) {
      return dot(tipAxis(q).axis, dir) > 0 && q.every((v, i) => Math.abs(v) <= LIMITS[i]) ? q : null;
    }
    const J = [0, 1, 2, 3, 4, 5].map((j) => { const d = [...q]; d[j] += 1e-6; const e2 = err(d); return e.map((v, i) => (v - e2[i]) / 1e-6); });
    const JJt = [0, 1, 2, 3, 4, 5].map((a) => [0, 1, 2, 3, 4, 5].map((b) => J.reduce((s, col) => s + col[a] * col[b], 0) + (a === b ? 1e-4 : 0)));
    const y = solve6(JJt, e);
    q = q.map((v, j) => v + J[j].reduce((s, x, i) => s + x * y[i], 0));
  }
  return null;
}
// 툴 끝 직선(툴 축은 구면 보간). 앞 자세에서 이어 풀고, 한 걸음에 관절이 0.15rad 넘게 튀면 버린다
function toolLine(q0, p0, u0, p1, u1) {
  const n = Math.max(1, Math.ceil(Math.max(norm(sub(p1, p0)) / 0.01, angle(u0, u1) / 0.03)));
  const out = [];
  let q = q0;
  for (let k = 1; k <= n; k++) {
    const nq = ik(add(p0, mul(sub(p1, p0), k / n)), slerp(u0, u1, k / n), q, 50);
    if (!nq || maxAbs(nq, q) > 0.15) return null;
    out.push((q = nq));
  }
  return out;
}
// 경로 끝을 정해진 자세에 붙인다(차이가 작을 때만, 짧은 관절 보간으로)
const joinTo = (path, qEnd) => (path && maxAbs(path[path.length - 1], qEnd) < 0.2 ? [...path, qEnd] : null);

// 툴 위치·방향의 관절 자세. 모든 자세를 같은 손목 모양(J5>0)으로 맞춰 구간 사이에 손목이 특이점(J5=0)을 지나지 않게 한다.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function wristUp(pos, dir, seed) {
  let q = ik(pos, dir, seed);
  if (q && q[4] < 0) q = ik(pos, dir, [q[0], q[1], q[2], wrap(q[3] + Math.PI), -q[4], q[5]], 200);
  return q && q[4] > 0.05 ? q : null;
}
function poseFor(spec) {
  const yaw = Math.atan2(spec.pos[1], spec.pos[0]);
  for (const s of [[yaw, 0.3, 1.2, 0, 0.6, 0], [yaw, -0.2, 1.6, 0, 0.4, 0], [yaw, 0.6, 0.9, 0, 0.8, 0]]) {
    const q = wristUp(spec.pos, spec.dir, s);
    const c = q && check(q);
    if (c && c.ok && c.clear > 0.03) return q;   // 목적지 자세는 장애물에서 3cm 이상(작업대는 어깨 덮개가 늘 2cm 위라 여유값만 지키면 됨)
  }
  return null;
}

// ---------- 저장 점 줄이기(관절 공간 Ramer-Douglas-Peucker, keep 번호는 반드시 남김) ----------
function reduce(path, keep) {
  const mark = new Array(path.length).fill(false);
  mark[0] = mark[path.length - 1] = true;
  keep.forEach((i) => { mark[i] = true; });
  const fixed = mark.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  const rdp = (a, b) => {
    let worst = -1, wd = RDP_TOL;
    for (let i = a + 1; i < b; i++) {
      const d = maxAbs(path[i], lerpQ(path[a], path[b], (i - a) / (b - a)));
      if (d > wd) { wd = d; worst = i; }
    }
    if (worst >= 0) { mark[worst] = true; rdp(a, worst); rdp(worst, b); }
  };
  for (let k = 1; k < fixed.length; k++) rdp(fixed[k - 1], fixed[k]);
  const idx = mark.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  return { points: idx.map((i) => path[i]), keepAt: keep.map((i) => idx.indexOf(i)) };
}

// ---------- 시간 배분: lib/timing.js (화면 재생과 같은 함수) ----------
const timing = (Q) => timeProfile(Q);

// ---------- 후보 하나 재기 ----------
// path: 관절 자세 목록, common: [옮기기 시작 번호, 옮기기 끝 번호]. 저장 점으로 줄인 뒤 그 경로로 잰다.
function measure(path, common) {
  const { points, keepAt } = reduce(path.map((q) => q.map((v) => round(v, 4))), common);
  let clear = Infinity, clearAll = Infinity, ok = true;
  for (let k = 1; k < points.length && ok; k++) {
    const moving = k > keepAt[0] && k <= keepAt[1];
    ok = checkLine(points[k - 1], points[k], (q, c) => { clearAll = Math.min(clearAll, c.clear); if (moving) clear = Math.min(clear, c.clear); });
  }
  if (!ok) return null;
  const { t, dense } = timing(points);
  let len = 0, prev = tipAxis(dense[0]).tip;
  for (const q of dense) { const tip = tipAxis(q).tip; len += norm(sub(tip, prev)); prev = tip; }
  return { q: points, t: t.map((x) => round(x, 3)), common: keepAt, time: t[t.length - 1], motion: len, clear, clearAll };
}

// ---------- 옮기기 후보 ----------
function transfers(A, B) {
  const out = [{ how: 'joint', path: [A.outQ, B.outQ] }];
  const tl = joinTo(toolLine(A.outQ, A.outPos, A.dir, B.outPos, B.dir), B.outQ);
  if (tl) out.push({ how: 'tool', path: [A.outQ, ...tl] });
  // 경유점 길 세 갈래: 안쪽으로 접어 돌기(툴을 더 숙여 팔을 접음), 위로 넘기, 아래로 지나기. A·B 사이 각도(J1 이 앞쪽으로 도는 방향)에 두고, 멀면 두 개
  const thA = A.outQ[0], thB = B.outQ[0], zMid = (A.outPos[2] + B.outPos[2]) / 2, far = Math.abs(thB - thA) > 100 * deg;
  const fracs = far ? [1 / 3, 2 / 3] : [0.5];
  const VIA = [
    ...[0.25, 0.32, 0.40].map((r) => ({ tag: `in r${r}`, r, z: zMid + 0.08, tilt: 55 * deg })),
    { tag: 'over', r: 0.45, z: 0.80, tilt: 20 * deg },
    { tag: 'under', r: 0.45, z: 0.25, tilt: 20 * deg },
    { tag: 'mid', r: 0.50, z: zMid, tilt: TILT },
  ];
  for (const v of VIA) {
    const vias = [];
    for (const f of fracs) {
      const th = thA + (thB - thA) * f, pos = polar(v.r, th, v.z), dir = radial(th, v.tilt);
      const q = wristUp(pos, dir, [th, ...lerpQ(A.outQ, B.outQ, f).slice(1)]) || wristUp(pos, dir, [th, -0.3, 1.9, 0, 1.0, 0]);
      if (!q) break;
      vias.push({ q, pos, dir });
    }
    if (vias.length !== fracs.length) continue;
    const tag = `${v.tag}${far ? ' x2' : ''}`;
    out.push({ how: `via ${tag}`, path: [A.outQ, ...vias.map((x) => x.q), B.outQ] });
    // 같은 경유점을 툴 끝 직선으로 잇기
    let q = A.outQ, p = A.outPos, d = A.dir, path = [A.outQ];
    for (const x of [...vias, { q: B.outQ, pos: B.outPos, dir: B.dir }]) {
      const seg = joinTo(toolLine(q, p, d, x.pos, x.dir), x.q);
      if (!seg) { path = null; break; }
      path.push(...seg); q = x.q; p = x.pos; d = x.dir;
    }
    if (path) out.push({ how: `via-tool ${tag}`, path });
  }
  // 관절 공간 경유점: 가운데 자세에서 J2(앞뒤로 숙이기)·J3(팔꿈치)·J5(손목)를 조금씩 바꾼다. 팔을 접어 몸 쪽으로 붙이기도, 펴서 멀리 돌기도 한다
  const mid = lerpQ(A.outQ, B.outQ, 0.5);
  for (const [d2, d3, d5] of [[-0.3, 0.4, 0], [-0.5, 0.7, 0], [-0.15, 0.2, 0.3], [0.15, -0.2, 0], [0, 0.3, -0.3], [-0.35, 0.5, 0.25], [0.1, 0.2, 0.3], [0.2, -0.35, 0.2]]) {
    const v = [mid[0], mid[1] + d2, mid[2] + d3, mid[3], mid[4] + d5, mid[5]];
    if (v[4] > 0.1) out.push({ how: `joint-via ${d2},${d3},${d5}`, path: [A.outQ, v, B.outQ] });
  }
  return out;
}

// ---------- CARDS 개 고르기 ----------
const shown = (c) => [round(c.time, 1), Math.round(c.motion * 100), Math.round(c.clear * 100)];
const beats = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && (a[0] < b[0] || a[1] < b[1] || a[2] > b[2]);   // [시간, 길이, 여유]
function tipCurve(c) {   // 툴 경로를 같은 간격 20점으로
  const pts = [];
  for (let k = 1; k < c.q.length; k++) for (let i = 0; i < 10; i++) pts.push(tipAxis(lerpQ(c.q[k - 1], c.q[k], i / 10)).tip);
  pts.push(tipAxis(c.q[c.q.length - 1]).tip);
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + norm(sub(pts[i], pts[i - 1])));
  return Array.from({ length: 20 }, (_, k) => {
    const s = (L[L.length - 1] * k) / 19, i = L.findIndex((x) => x >= s);
    if (i <= 0) return pts[0];
    return add(pts[i - 1], mul(sub(pts[i], pts[i - 1]), (s - L[i - 1]) / (L[i] - L[i - 1] || 1)));
  });
}
function* combos(arr, k, start = 0, acc = []) {
  if (acc.length === k) { yield acc; return; }
  for (let i = start; i < arr.length; i++) yield* combos(arr, k, i + 1, [...acc, arr[i]]);
}
function choose(key, cands) {
  for (let k = CARDS; k >= MIN_CARDS; k--) { const r = chooseK(key, cands, k); if (!r.fail || k === MIN_CARDS) return r; }
}
function chooseK(key, cands, K) {
  const raw = (c) => [c.time, c.motion, c.clear];
  const front = cands.filter((a) => !cands.some((b) => b !== a && beats(raw(b), raw(a))));
  if (front.length < K) return { fail: `only ${front.length} non-dominated of ${cands.length} feasible` };
  front.forEach((c) => { c.show = shown(c); c.curve = tipCurve(c); });
  const range = [0, 1, 2].map((m) => Math.max(...front.map((c) => c.show[m])) - Math.min(...front.map((c) => c.show[m])) || 1);
  let best = null;
  for (const set of combos(front, K)) {
    let ok = true, score = Infinity;
    for (const [a, b] of combos(set, 2)) {
      if (beats(a.show, b.show) || beats(b.show, a.show) || a.show.every((v, i) => v === b.show[i])) { ok = false; break; }
      const spatial = Math.max(...a.curve.map((p, i) => norm(sub(p, b.curve[i]))));   // 길이 비율로 맞춘 점끼리 가장 크게 벌어진 거리
      if (spatial < MIN_SPATIAL) { ok = false; break; }
      score = Math.min(score, Math.hypot(...[0, 1, 2].map((m) => (a.show[m] - b.show[m]) / range[m])));
    }
    if (ok && (!best || score > best.score)) best = { set, score };
  }
  if (!best) return { fail: `no ${K} distinct non-dominated candidates (front ${front.length}, feasible ${cands.length})` };
  return {
    cands: best.set.map((c, i) => ({
      id: `${key}:${i}`, how: c.how, q: c.q, t: c.t, common: c.common,
      time_s: c.show[0], motion_cm: c.show[1], clearance_cm: c.show[2], clearance_all_cm: Math.round(c.clearAll * 100),
    })),
  };
}

// ---------- 끝점(목적지·출발·연습) ----------
function endpoint(spec, id) {
  const q = poseFor(spec);
  if (!q) throw new Error(`no collision-free pose for ${id}`);
  const e = { id, ...spec, q, depart: [q], outQ: q, outPos: spec.pos };
  if (spec.inBay) {   // 칸에서 툴 축을 따라 DEPART 만큼 빠져나오는 공통 경로(들어갈 때는 거꾸로)
    const outPos = sub(spec.pos, mul(spec.dir, DEPART)), line = toolLine(q, spec.pos, spec.dir, outPos, spec.dir);
    if (!line) throw new Error(`no departure path for ${id}`);
    Object.assign(e, { depart: [q, ...line], outQ: line[line.length - 1], outPos });
  }
  return e;
}
function segment(key, A, B) {
  const cands = [];
  for (const tr of transfers(A, B)) {
    const path = [...A.depart, ...tr.path.slice(1, -1), ...[...B.depart].reverse()];
    const common = [A.depart.length - 1, path.length - B.depart.length];   // 옮기기 시작(A 이탈 끝), 끝(B 진입 시작)
    const m = measure(path, common);
    if (m) cands.push({ how: tr.how, ...m });
  }
  return choose(key, cands);
}

// 시험용으로 계산 함수를 내보낸다(node scripts/make_paths.mjs 로 직접 실행할 때만 아래 main 이 돈다)
export { timing, reduce, check, ik, endpoint, segment, goalSpec, START, R_POST };

function main() {
  const t0 = Date.now();
  { // 받침과 장면 사이 여유(받침은 관절과 무관)
    const base = Math.min(...SPH[0].map((s) => Math.min(...OBST.map((d) => d(s) - s[3]))));
    if (base < MARGIN) throw new Error(`robot base is ${(base * 100).toFixed(1)}cm from an obstacle`);
  }
  const goals = goalSpec.map((g) => endpoint(g, g.id));
  const start = endpoint(START, 'start');
  const segments = {}, failed = [];
  for (const A of [start, ...goals]) for (const B of goals) if (A.id !== B.id) {
    const key = `${A.id}>${B.id}`, r = segment(key, A, B);
    if (r.fail) { failed.push(`${key}: ${r.fail}`); continue; }
    segments[key] = r.cands;
  }
  const p0 = endpoint(PRACTICE[0], 'practice-from'), p1 = endpoint(PRACTICE[1], 'practice-to');
  const pr = segment('practice', p0, p1);
  if (pr.fail) failed.push(`practice: ${pr.fail}`);

  const r3 = (v) => v.map((x) => round(x, 3)), r4 = (v) => v.map((x) => round(x, 4));
  const out = {
    version: VERSION, robot: 'M0609', cards: CARDS, common_cm: Math.round(DEPART * 100),   // common_cm: 모든 후보가 같은 칸 진입·이탈 직선(최소 여유 거리에서 뺌)
    start: { pos: r3(start.pos), dir: r3(start.dir), q: r4(start.q) },
    goals: goals.map((g) => ({ id: g.id, pos: r3(g.pos), dir: r3(g.dir), q: r4(g.q) })),
    obstacles: { rods: rods.map((o) => ({ a: r3(o.a), b: r3(o.b), r: o.r, kind: o.kind })), boxes: boxes.map((b) => ({ min: r3(b.min), max: r3(b.max) })) },
    segments,
    practice: { from: { pos: r3(p0.pos), dir: r3(p0.dir), q: r4(p0.q) }, to: { pos: r3(p1.pos), dir: r3(p1.dir), q: r4(p1.q) }, candidates: pr.cands || [] },
  };
  failed.forEach((f) => console.warn('warning:', f));
  mkdirSync('public/data', { recursive: true });
  writeFileSync('public/data/paths.json', JSON.stringify(out));
  const short = Object.values(segments).filter((c) => c.length < CARDS).length;
  console.log(`wrote public/data/paths.json: ${Object.keys(segments).length}/100 segments (${short} with fewer than ${CARDS} cards), ${failed.length} failed, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
