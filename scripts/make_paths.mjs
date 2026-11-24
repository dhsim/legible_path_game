// 작업(tasks/<id>/scene.mjs)마다 두산 M0609 경로 후보를 미리 계산해 public/data/tasks/<id>.json 에 저장한다(화면은 저장된 관절 경로와 시각을 그대로 재생).
// 작업 목록 public/data/tasks/index.json 은 그 폴더의 데이터 파일들로 다시 만든다.
//
// 구간 경로 = [출발 목적지에서 툴 축을 따라 빠져나오기] + [옮기기] + [도착 목적지로 들어가기]
//   - 빠져나오기·들어가기(목적지 approach 길이)는 목적지마다 한 번만 계산해 모든 후보가 똑같이 쓴다(공통 구간, 경로 점 번호 common 에 표시).
//   - 옮기기만 후보마다 다르다: 관절 보간, 툴 끝 직선, 경유점(격자), 팔을 접는 관절 경유점.
// 숫자: 작업의 지표 3개(lib/metrics.js, tasks/<id>/metrics.mjs). 저장된 점 사이를 직선 보간한 '화면에서 재생되는 경로'로 잰다.
//   시간은 관절 속도·가속도 한계 안에서 가장 빠른 시간(정지→출발, 꺾이는 곳 감속, 정지 포함). 재생 시각 t 도 같은 계산
// 사람 모형(people)은 장애물처럼 피해야 하는 제약이다(MARGIN 이상).
// 카드 묶음 고르기(아래 '카드 묶음 고르기' 참고): 구간마다 SETS 판의 묶음을 D 최적 실험 설계로 고른다.
// usage: node scripts/make_paths.mjs --task <id> [--workers N]   (워커 기본값은 코어 수, 결과는 워커 수·실행과 무관하게 같음)
//        node scripts/make_paths.mjs --index                    (데이터 파일들로 index.json 만 다시 만듦)
//        node scripts/make_paths.mjs --task <id> --meta         (경로·카드는 그대로, 데이터의 지표 정보(이름·설명 글)만 지금 라이브러리로 바꾸고 hash 다시 잼.
//                                                                 작업 정의(spec_hash)와 계산판(version)이 데이터와 같을 때만)
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { parseArgs } from 'node:util';
import { linkFrames, apply, LIMITS, VEL } from '../lib/robot.js';
import { timeProfile } from '../lib/timing.js';
import { CARDS, MIN_CARDS } from '../lib/config.js';
import { METRICS, metricMeta, shownValue, beats as beatsBy } from '../lib/metrics.js';
import { loadTask, TASKS } from '../tasks/index.mjs';

export const VERSION = 'm0609-5';   // 4: 작업마다 데이터 파일, 작업의 지표 3개, 사람 제약, shelf 목적지 5곳. 5: 자연스러운 후보(그런 묶음이 없는 구간만 단계적으로 완화, 요약 relaxed), 카드마다 이유, 다듬기 탐색
const deg = Math.PI / 180;
// m. 로봇 표면(구 근사)과 장애물·사람 최소 여유. 사람에게도 같은 값을 쓴다: 화면에서 로봇과 사람 모형이 겹치지 않게 하는 자극 제약이지 안전 거리가 아니다
// (거리 자체는 카드 숫자 person_cm 으로 보여 줌). 화면 메시 정점은 모두 충돌 구 안이라(test/robot.test.js, 가장 바깥 정점도 4.9mm 안쪽) 0 보다 크면 겹치지 않고,
// 장애물과 같은 값으로 두어 최소 여유 거리와 사람과 최소 거리를 같은 기준으로 잰다. 안전 거리 근거(ISO/TS 15066 보호 거리 등)로 정한 값은 아님
export const MARGIN = 0.005;
const SELF_MARGIN = 0.005;   // m. 로봇 링크끼리 최소 여유
const TABLE_MARGIN = 0.01;   // m. 작업대 위 최소 여유(받침·어깨 제외)
const SAFE_STEP = 0.01;      // m. 충돌 검사 사이 로봇 표면이 움직일 수 있는 최대 거리(남은 여유가 더 작으면 그만큼)
const RDP_TOL = 0.004;       // rad. 저장 점을 줄일 때 허용하는 관절 오차
const MIN_SPATIAL = 0.06;    // m. 고른 후보끼리 툴 경로가 어딘가에서 이만큼은 벌어져야 함(화면에서 다른 길로 보이게)
// 짧은 옮기기(양 끝 툴 끝 거리 chord)는 자연스러운 길끼리 6cm 벌어질 수 없어(측정 2026-11-07: C4 약 칸 1↔2, 컵→안경은 묶음이 없어 이상한 길까지 내려감)
// chord 의 SPATIAL_FRAC 로 줄이되 MIN_SPATIAL_SHORT 아래로는 내리지 않는다(0.4 에서는 15cm 이동도 6cm 그대로라 C4 약 칸 1↔2 가 풀리지 않았음)
const MIN_SPATIAL_SHORT = 0.03, SPATIAL_FRAC = 0.25;
const SETS = 2;              // 구간마다 만드는 카드 묶음 판 수(참가자마다 한 판을 무작위로 보여 줌). 작업 정의의 sets 가 있으면 그 값(setsOf)
// 1.4: 분석 단위(작업, 목적지별 지표가 다르면 작업·목적지 = scripts/analyze.py)마다 따로 D 최적 설계를 한다. 단위의 구간이 하나뿐이면(C4 약 접시·컵 받침)
// 판 2개(자유도 4)로는 세 가중치가 잘 갈리지 않아(행렬 계수 2, 측정 2026-11-21) 작업 정의에서 판 수를 늘린다. 참가자는 여전히 구간마다 한 판만 본다
const setsOf = () => (Number.isInteger(TASK.sets) && TASK.sets >= 1 ? TASK.sets : SETS);
const MAX_COND = 30;         // 단위 정보 행렬(sd 로 맞춘 단위)의 조건수 한도: 넘으면 지표끼리 거의 같이 움직여 가중치를 따로 구하기 어렵다(scripts/analyze.py identifiable 과 같은 값)
const MIN_CLEAR_RANGE = METRICS.clearance_cm.preferRange;   // cm. 한 묶음 안 최소 여유 거리의 최대-최소(본 게임은 바라는 값 preferRange, 연습은 반드시)
const PRACTICE_TIME_RANGE = 0.5;   // s. 연습 묶음 안 이동 시간의 최대-최소(반드시)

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

// ---------- 충돌 모델 ----------
const ROBOT_SPH = JSON.parse(readFileSync(new URL('../lib/m0609_spheres.json', import.meta.url), 'utf8')).links;
// 자기 충돌을 보는 링크 쌍: 이웃이 아닌 모든 쌍에서, 관절 덮개가 늘 맞닿는 구조적 겹침(0-2, 2-4, 4-6, 무작위 자세 98~100% 겹침)만 뺀다
const STRUCTURAL = new Set(['0-2', '2-4', '4-6']);
const SELF_PAIRS = [];
for (let a = 0; a < 7; a++) for (let b = a + 2; b < 7; b++) if (!STRUCTURAL.has(`${a}-${b}`)) SELF_PAIRS.push([a, b]);
function segDist(p, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return norm(sub(p, add(a, mul(ab, t))));
}
const boxDist = (p, b) => norm(p.map((v, i) => Math.max(b.min[i] - v, 0, v - b.max[i])));
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// 캡슐 { a, b, r } 이나 구 { c, r } 겉면까지 거리(안이면 음수)
const partDist = (o) => (o.c ? (p) => dist3(xyz(p), o.c) - o.r : (p) => segDist(xyz(p), o.a, o.b) - o.r);
function closestOnPart(p, o) {   // 사람 모형 한 조각 겉면에서 p 와 가장 가까운 점
  let q = o.c;
  if (!q) { const ab = sub(o.b, o.a), t = Math.max(0, Math.min(1, dot(sub(p, o.a), ab) / dot(ab, ab))); q = add(o.a, mul(ab, t)); }
  const d = sub(p, q), n = norm(d);
  return n > 0 ? add(q, mul(d, o.r / n)) : q;
}

// ---------- 작업 ----------
// useTask(spec, extra) 로 지금 계산할 작업을 정한다(장면, 툴, 사람, 지표). 아래 계산 함수들은 이 값을 쓴다
const VIA_DEFAULT = { via_r: [0.28, 0.36, 0.44, 0.52, 0.60], via_z: [0.20, 0.35, 0.50, 0.65, 0.80], via_tilt_deg: [20, 55] };   // shelf(m0609-3) 의 격자
let TASK, TCP, SPH, BOUND, OBST, PEOPLE, PARTS, LEVER, METRIC_LIST, METRIC_ALL, METRIC_DEF;
export function useTask(spec, extra = {}) {
  for (const k of Object.keys(extra)) if (METRICS[k]) throw new Error(`task metric '${k}' duplicates a library metric`);
  const all = { ...METRICS, ...extra };
  METRIC_LIST = spec.metrics.map((k) => { if (!all[k]) throw new Error(`unknown metric '${k}'`); return all[k]; });
  METRIC_DEF = METRIC_LIST;
  // 목적지별 지표(metricsByGoal, tasks/index.mjs): 후보마다 모든 지표를 재고, 묶음 고르기는 그 목적지의 지표 3개로
  const byGoal = Object.values(spec.metricsByGoal || {}).flat();
  for (const k of byGoal) if (!all[k]) throw new Error(`unknown metric '${k}' in metricsByGoal`);
  METRIC_ALL = [...new Map([...METRIC_LIST, ...byGoal.map((k) => all[k])].map((m) => [m.key, m])).values()];
  TASK = spec; TCP = spec.tool.tcp;
  SPH = ROBOT_SPH.map((l) => l.map((s) => [...s]));
  SPH[6].push(...spec.tool.spheres.map((s) => [...s]));   // 툴 충돌 구(플랜지 좌표 = link_6)
  BOUND = SPH.map((l) => {   // 링크 전체를 감싸는 구(먼 것을 먼저 거른다)
    const c = l.reduce((a, s) => add(a, xyz(s)), [0, 0, 0]).map((v) => v / l.length);
    return [...c, Math.max(...l.map((s) => norm(sub(xyz(s), c)) + s[3]))];
  });
  OBST = [...spec.obstacles.rods.map((o) => (p) => segDist(xyz(p), o.a, o.b) - o.r), ...spec.obstacles.boxes.map((b) => (p) => boxDist(xyz(p), b))];
  PARTS = (spec.people || []).flatMap((h) => h.parts);
  PEOPLE = PARTS.map(partDist);
  LEVER = lever();
}

// 이 목적지로 가는 구간의 카드 숫자(지표 3개): metricsByGoal 이 있으면 그 목록, 없으면 작업 지표
const metricsFor = (goalId) => { const ks = TASK.metricsByGoal?.[goalId]; return ks ? ks.map((k) => METRIC_ALL.find((m) => m.key === k)) : METRIC_DEF; };
let CUR_GOAL = null;   // 지금 고르는 구간의 목적지(목적지별 묶음 규칙, 예: spatial.byGoal)
const useMetricsFor = (goalId) => { METRIC_LIST = metricsFor(goalId); CUR_GOAL = goalId; };

// 자세 q 검사. clear: 장애물까지 정확한 최소 거리, person: 사람 모형까지(없으면 Infinity), gap: 네 여유(장애물·사람·자기·작업대)의 남은 값 중 최소(하한)
function check(q) {
  const F = linkFrames(q);
  const world = SPH.map((l, k) => l.map((s) => [...apply(F[k], s), s[3]]));
  const bc = BOUND.map((b, k) => [...apply(F[k], b), b[3]]);
  let clear = Infinity, person = Infinity, table = Infinity, self = Infinity;
  for (let k = 0; k < 7; k++) {
    // 받침(link0)은 움직이지 않아 모든 경로에서 같은 값이므로 거리에서 뺀다(장면과 닿지 않는지는 시작할 때 따로 확인)
    if (k >= 1) for (const d of OBST) if (d(bc[k]) - bc[k][3] < clear) for (const s of world[k]) clear = Math.min(clear, d(s) - s[3]);
    if (k >= 1) for (const d of PEOPLE) if (d(bc[k]) - bc[k][3] < person) for (const s of world[k]) person = Math.min(person, d(s) - s[3]);
    if (k >= 2) {
      const lb = bc[k][2] - bc[k][3];
      const allowance = k === 6 ? TABLE_MARGIN - (TASK.tool.table_margin ?? TABLE_MARGIN) : 0;
      table = Math.min(table, (lb > TABLE_MARGIN ? lb : Math.min(...world[k].map((s) => s[2] - s[3]))) + allowance);
    }
  }
  for (const [a, b] of SELF_PAIRS) {
    const lb = dist3(bc[a], bc[b]) - bc[a][3] - bc[b][3];
    if (lb > SELF_MARGIN) { self = Math.min(self, lb); continue; }
    for (const s of world[a]) for (const t of world[b]) self = Math.min(self, dist3(s, t) - s[3] - t[3]);
  }
  const gap = Math.min(clear - MARGIN, person - MARGIN, self - SELF_MARGIN, table - TABLE_MARGIN);
  return { clear, person, gap, ok: gap > 0 && q.every((v, i) => Math.abs(v) <= LIMITS[i]) };
}

// 관절 j 가 조금 돌 때 그 뒤 링크 표면이 움직일 수 있는 최대 거리 비율(m/rad). 무작위 자세에서 재고 10% 더한다
function lever() {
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
}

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
const tipAxis = (q, metric = false) => { const F = linkFrames(q)[6], local = metric && TASK.tool.metric_tip, a = metric && TASK.tool.metric_axis; return { tip: apply(F, local || [0, 0, TCP]), axis: a ? [0, 1, 2].map(i => F[i*4]*a[0]+F[i*4+1]*a[1]+F[i*4+2]*a[2]) : [F[2], F[6], F[10]] }; };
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
    if (c && c.ok && c.clear > MARGIN) return q;   // 끝점도 전체 경로와 같은 1.5cm 안전 여유를 적용한다.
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

// ---------- 자연스러움(옮기기 구간) ----------
// 화면에서 '왜 저렇게 가지?' 싶은 길을 거르는 값. 재생되는 촘촘한 경로(dense)의 옮기기 구간 [i0, i1] 으로 잰다.
//   detour: 툴 끝 이동 길이 / 양 끝 직선거리(짧은 이동은 분모 최소 MIN_CHORD), joint: 관절 이동량 / 양 끝 관절 차이(관절마다 속도 한계로 나눠 시간처럼),
//   back: 관절마다 (이동량 - 순변위) 중 최대(rad, 갔다가 되돌아오기), rise: 툴 끝 최고점 - 양 끝 중 높은 쪽(m), flip: 손목(J5) 특이점 가까이 가거나 팔꿈치(J3) 부호가 바뀜
const MIN_CHORD = 0.15;   // m
// 자연스러운 길의 기준(이 값을 넘으면 후보에서 뺀다). 안전 기준이 아니라 '보는 사람이 이상하다고 느끼지 않을' 경로의 시작값으로,
// 구간마다 남는 후보 수와 영상 검토로 정했다. 작업마다 들어 올림 한도는 plan.rise_max 로 바꿀 수 있다
const NATURAL = { detour: 1.8, joint: 1.8, back: 0.8, rise: 0.30 };
// 작업 정의 naturalByGoal = { 목적지 id: { back 등 } }: 그 목적지 구간만 기준을 바꿈(C4 약 접시: 높은 원호 길을 하나 더 쓰려고 관절 되돌기만 완화)
const naturalFor = () => ({ ...NATURAL, ...TASK.naturalByGoal?.[CUR_GOAL] });
const isNatural = (c) => { const N = naturalFor(); return c.nat.detour <= N.detour && c.nat.joint <= N.joint && c.nat.back <= N.back &&
  c.nat.rise <= (TASK.naturalByGoal?.[CUR_GOAL]?.rise ?? TASK.plan?.rise_max ?? NATURAL.rise) && c.nat.flip === 0; };
// 카드의 이유: 자연스러운 후보 중 지표마다 가장 좋은 값에 가까운 것(그 구간 후보들의 가장 좋은 값과 나쁜 값 차이의 REASON_FRAC, 최소 표시 단위 이내).
// 값의 비율로 정하면 차이가 작은 지표(C1 칼끝 거리 1~3cm)에서 거의 모든 후보가 그 이유를 가져 이유가 구별되지 않았음(측정 2026-11-07, 102장 중 68장).
// 이유가 하나도 없는 후보는 카드로 쓰지 않는다(참가자가 '왜 이 길?'에 답할 수 없음)
const REASON_FRAC = 0.25;
function withReasons(cands) {
  const best = METRIC_LIST.map((m) => (m.better === 'asc' ? Math.min : Math.max)(...cands.map((c) => c.values[m.key])));
  const worst = METRIC_LIST.map((m) => (m.better === 'asc' ? Math.max : Math.min)(...cands.map((c) => c.values[m.key])));
  const tol = METRIC_LIST.map((m, k) => Math.max(REASON_FRAC * Math.abs(worst[k] - best[k]), 10 ** -m.decimals));
  return cands.map((c) => ({ ...c, reason: METRIC_LIST.filter((m, k) => (m.better === 'asc' ? c.values[m.key] <= best[k] + tol[k] : c.values[m.key] >= best[k] - tol[k])).map((m) => m.key) }))
    .filter((c) => c.reason.length);
}
function naturalness(dense, tip, i0, i1) {
  const q = dense.slice(i0, i1 + 1), p = tip.slice(i0, i1 + 1), J = [0, 1, 2, 3, 4, 5];
  const len = p.slice(1).reduce((s, x, i) => s + norm(sub(x, p[i])), 0), chord = norm(sub(p[p.length - 1], p[0]));
  const move = J.map((j) => q.slice(1).reduce((s, x, i) => s + Math.abs(x[j] - q[i][j]), 0)), net = J.map((j) => Math.abs(q[q.length - 1][j] - q[0][j]));
  const tsum = (v) => v.reduce((s, x, j) => s + x / VEL[j], 0);
  const elbow = q.map((x) => Math.sign(x[2])).filter((v) => v !== 0);
  return {
    detour: round(len / Math.max(chord, MIN_CHORD), 3), joint: round(tsum(move) / Math.max(tsum(net), 0.2), 3),
    back: round(Math.max(...J.map((j) => move[j] - net[j])), 3), rise: round(Math.max(...p.map((x) => x[2])) - Math.max(p[0][2], p[p.length - 1][2]), 3),
    flip: (Math.min(...q.map((x) => x[4])) < 0.05 ? 1 : 0) + (new Set(elbow).size > 1 ? 1 : 0),
  };
}

// 원호 모양(작업 정의 arcs = { max, kink_deg }, C4 owner 제약 2026-11-21): 옮기는 부분의 툴 끝 경로가 접선이 이어지는(꺾임 없는) 원호 1~max 개.
// 툴 끝을 길이로 같은 간격 N 점으로 다시 뽑아 이웃 방향 사이 각(꺾임)과, 주된 회전면에 대한 회전 방향이 바뀌는 횟수(변곡 = 원호 수 − 1)를 잰다.
// 같은 방향으로 ARC_MIN(10°) 넘게 돌지 않는 작은 흔들림은 원호로 세지 않는다
function tipSamples(c, N) {   // 옮기는 부분의 툴 끝을 길이로 같은 간격 N+1 점으로
  const i0 = Math.max(0, c.common[0]), i1 = Math.min(c.q.length - 1, c.common[1]), pts = [];
  for (let k = i0 + 1; k <= i1; k++) {
    const a = c.q[k - 1], b = c.q[k], n = Math.max(1, Math.ceil(Math.max(...a.map((v, j) => Math.abs(v - b[j]))) / 0.01));
    for (let i = k === i0 + 1 ? 0 : 1; i <= n; i++) pts.push(tipAxis(lerpQ(a, b, i / n)).tip);
  }
  if (pts.length < 2) return [pts[0] || tipAxis(c.q[i0]).tip, pts[0] || tipAxis(c.q[i0]).tip];
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + norm(sub(pts[i], pts[i - 1])));
  const total = L[L.length - 1] || 1;
  return Array.from({ length: N + 1 }, (_, k) => {
    const s = (total * k) / N, i = Math.max(1, L.findIndex((x) => x >= s - 1e-12));
    return add(pts[i - 1], mul(sub(pts[i], pts[i - 1]), (s - L[i - 1]) / (L[i] - L[i - 1] || 1)));
  });
}
const ARC_N = 48, ARC_EPS = 0.5 * deg, ARC_MIN = 10 * deg;
function arcShape(c) {
  const i0 = Math.max(0, c.common[0]), i1 = Math.min(c.q.length - 1, c.common[1]), pts = [];
  for (let k = i0 + 1; k <= i1; k++) {
    const a = c.q[k - 1], b = c.q[k], n = Math.max(1, Math.ceil(Math.max(...a.map((v, j) => Math.abs(v - b[j]))) / 0.01));
    for (let i = k === i0 + 1 ? 0 : 1; i <= n; i++) pts.push(tipAxis(lerpQ(a, b, i / n)).tip);
  }
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + norm(sub(pts[i], pts[i - 1])));
  const total = L[L.length - 1];
  if (total < 1e-6) return { kink_deg: 0, arcs: 0, turn_deg: 0 };
  const P = Array.from({ length: ARC_N + 1 }, (_, k) => {
    const s = (total * k) / ARC_N, i = Math.max(1, L.findIndex((x) => x >= s));
    return add(pts[i - 1], mul(sub(pts[i], pts[i - 1]), (s - L[i - 1]) / (L[i] - L[i - 1] || 1)));
  });
  const T = P.slice(1).map((p, i) => { const d = sub(p, P[i]); return mul(d, 1 / (norm(d) || 1)); });
  const ang = T.slice(1).map((t, i) => Math.acos(Math.max(-1, Math.min(1, dot(t, T[i])))));
  const cr = T.slice(1).map((t, i) => cross(T[i], t));
  const nrm = cr.reduce((s, v) => add(s, v), [0, 0, 0]), nn = norm(nrm) || 1, axis = mul(nrm, 1 / nn);
  // 같은 회전 방향이 이어지는 구간(run)마다 회전각을 더하고, ARC_MIN 이상 도는 구간만 원호로 센다(작은 흔들림은 원호가 아님)
  const runs = [];
  cr.forEach((v, i) => { const sg = ang[i] < ARC_EPS ? 0 : Math.sign(dot(v, axis)); if (!sg) return; if (runs.length && runs[runs.length - 1].sg === sg) runs[runs.length - 1].turn += ang[i]; else runs.push({ sg, turn: ang[i] }); });
  const big = runs.filter((r) => r.turn >= ARC_MIN);
  let arcs = 0, last = 0;
  for (const r of big) if (r.sg !== last) { arcs++; last = r.sg; }
  return { kink_deg: round(Math.max(0, ...ang) / deg, 1), arcs: Math.max(arcs, 0), turn_deg: round(ang.reduce((s, x) => s + x, 0) / deg, 0) };
}
// 끝 부분 모양(작업 정의 approachShape = { tail, rise_m, descent_deg }, owner 의견 2026-11-21: 목적지 위로 높이 올라갔다가 거의 수직으로 떨어지는 길은 부자연스러움):
// 옮기는 부분의 마지막 tail(길이 비율) 동안 툴 끝이 끝점보다 rise_m 넘게 높지 않고, 끝점까지의 수평 거리가 (1cm 넘게) 다시 늘지 않으며(지나쳤다 돌아오기 없음),
// 마지막 15% 의 내려오는 각도가 수평에서 descent_deg 이하
function approachShape(c) {
  const P = tipSamples(c, 40), E = P[P.length - 1], n = P.length - 1, k0 = Math.floor(n * (1 - (TASK.approachShape?.tail ?? 0.35)));
  const h = (p) => Math.hypot(p[0] - E[0], p[1] - E[1]);
  let rise = 0, back = 0, minH = Infinity;
  for (let i = k0; i <= n; i++) { rise = Math.max(rise, P[i][2] - E[2]); if (h(P[i]) > minH) back = Math.max(back, h(P[i]) - minH); minH = Math.min(minH, h(P[i])); }
  const A = P[Math.floor(n * 0.85)], dz = A[2] - E[2], dh = h(A);
  // side_deg: 같은 두 점을 옆 그림(x-z)에 비춘 내려오는 각도. 목적지로 y 방향으로 들어오면 3차원 각도는 완만해도 옆 그림에서는 수직으로 떨어지는 것처럼 보임
  return { rise_m: round(rise, 3), back_m: round(back, 3), descent_deg: round(Math.atan2(Math.max(dz, 0), dh) / deg, 1), side_deg: round(Math.atan2(Math.max(dz, 0), Math.abs(A[0] - E[0])) / deg, 1) };
}
const isGoodApproach = (c) => {
  if (!TASK.approachShape) return true;
  const a = { ...TASK.approachShape, ...TASK.approachShape.byGoal?.[CUR_GOAL] }, r = approachShape(c);   // byGoal: 목적지마다 더하는 기준(예: side_deg)
  return r.rise_m <= a.rise_m && r.back_m <= 0.01 && r.descent_deg <= a.descent_deg && (a.side_deg === undefined || r.side_deg <= a.side_deg);
};
const isArcRoute = (c) => { const a = TASK.arcs; if (!a) return true; const r = arcShape(c); return r.kink_deg <= a.kink_deg && r.arcs <= a.max; };

// ---------- 후보 하나 재기 ----------
// path: 관절 자세 목록, common: [옮기기 시작 번호, 옮기기 끝 번호]. 저장 점으로 줄인 뒤 그 경로로 잰다.
// 돌려주는 값: values = 작업 지표마다 잰 값(카드 단위, 반올림 전), clearAll = 공통 구간까지 포함한 장애물 최소 거리(m)
function measure(path, common, { preserve = false, denseTimes = null } = {}) {
  const rounded = path.map((q) => q.map((v) => round(v, 4)));
  // Rechecking a stored animation must not simplify it again: removing even
  // one joint waypoint can change the timing profile and peak approach speed.
  const { points, keepAt } = preserve ? { points: rounded, keepAt: common } : reduce(rounded, common);
  const sweep = [];
  let clearAll = Infinity, ok = true;
  for (let k = 1; k < points.length && ok; k++) {
    const moving = k > keepAt[0] && k <= keepAt[1];
    ok = checkLine(points[k - 1], points[k], (q, c) => { clearAll = Math.min(clearAll, c.clear); sweep.push({ moving, obstacle: c.clear, person: c.person }); });
  }
  if (!ok) return null;
  const { t, dense, denseT, at } = timing(points);
  if(denseTimes){
    if(denseTimes.length!==denseT.length||denseTimes.some((v,i)=>!Number.isFinite(v)||(i&&v<=denseTimes[i-1])))throw new Error('Invalid dense playback times');
    denseT.splice(0,denseT.length,...denseTimes);at.forEach((index,i)=>t[i]=denseT[index]);
  }
  const ta = dense.map(q => tipAxis(q, true));
  const ctx = {
    t: denseT, q: dense, tip: ta.map((x) => x.tip), axis: ta.map((x) => x.axis), moving: [at[keepAt[0]], at[keepAt[1]]], sweep,
    spheres: (i) => { const F = linkFrames(dense[i]); return SPH.flatMap((l, k) => l.map((s) => [...apply(F[k], s), s[3]])); },
    personPoint: (p) => PARTS.reduce((best, o) => { const c = closestOnPart(p, o); return !best || norm(sub(c, p)) < norm(sub(best, p)) ? c : best; }, null),
  };
  const values = Object.fromEntries(METRIC_ALL.map((m) => [m.key, m.compute(ctx)]));
  for (const [k, v] of Object.entries(values)) if (!Number.isFinite(v)) throw new Error(`metric ${k} is not finite (${v}); does the task need people?`);
  return { q: points, t: t.map((x) => round(x, 3)), common: keepAt, values, clearAll, nat: naturalness(dense, ctx.tip, at[keepAt[0]], at[keepAt[1]]) };
}

// ---------- 옮기기 후보 ----------
function transfers(A, B) {
  const out = [{ how: 'joint', path: [A.outQ, B.outQ] }];
  const tl = joinTo(toolLine(A.outQ, A.outPos, A.dir, B.outPos, B.dir), B.outQ);
  if (tl) out.push({ how: 'tool', path: [A.outQ, ...tl] });
  // 물체 바로 위에서 출발하는 작업은 공통 수직 상승 대신 후보마다 다른 곡선으로 빠져나간다.
  if (A.id === 'start' && TASK.startArcs) for (const arc of TASK.startArcs) {
    const p1 = add(A.outPos, arc.offset);
    const p2 = add(p1, mul(sub(B.outPos, p1), 0.48)); p2[2] += arc.bulge;
    // Follow one continuous cubic arc in tool space.  Solving IK at closely
    // spaced samples avoids the visible straight-corner-straight motion that
    // waypoint-only joint interpolation produced.
    let q = A.outQ, path = [A.outQ], ok = true;
    const bezier = (a, b, c, d, t) => {
      const u = 1 - t;
      return a.map((_, i) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i]);
    };
    for (let i = 1; i < 18; i++) {
      const t = i / 18;
      const pos = bezier(A.outPos, p1, p2, B.outPos, t);
      const dir = A.dir.map((v, k) => v * (1 - t) + B.dir[k] * t);
      const xq = wristUp(pos, dir, q);
      if (!xq) { ok = false; break; }
      path.push(xq); q = xq;
    }
    if (ok) {
      path.push(B.outQ);
      out.push({ how: `start-arc ${arc.tag}`, path });
    }
  }
  if (A.id === 'start' && TASK.bowArcs) for (const arc of TASK.bowArcs) {
    const chord = sub(B.outPos, A.outPos);
    const xy = Math.hypot(chord[0], chord[1]) || 1;
    const side = [-chord[1] / xy, chord[0] / xy, 0];
    // bow2·lift2(선택): 뒤쪽 제어점의 옆·위 거리(없으면 bow·lift). lift2 를 작게 두면 앞에서 높이 올랐다가 목적지 쪽으로 낮게 들어옴
    const c1 = add(add(A.outPos, mul(chord, 1 / 3)), add(mul(side, arc.bow), [0, 0, arc.lift]));
    const c2 = add(add(A.outPos, mul(chord, 2 / 3)), add(mul(side, arc.bow2 ?? arc.bow), [0, 0, arc.lift2 ?? arc.lift]));
    const cubic = (a, b, c, d, t) => {
      const u = 1 - t;
      return a.map((_, i) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i]);
    };
    let q = A.outQ, path = [q], ok = true;
    for (let i = 1; i < 24; i++) {
      const t = i / 24, s = Math.sin(Math.PI * t);
      const pos = cubic(A.outPos, c1, c2, B.outPos, t);
      const rawDir = [side[0] * arc.tilt * s, side[1] * arc.tilt * s, -1];
      const dl = norm(rawDir), dir = rawDir.map((v) => v / dl);
      const xq = wristUp(pos, dir, q);
      if (!xq) { ok = false; break; }
      path.push(xq); q = xq;
    }
    if (ok) out.push({ how: `bow-arc ${arc.tag}`, path: [...path, B.outQ] });
  }
  if (A.id === 'start' && TASK.id === 'C4') for (const [tag, bow, lift] of [['soft', 0.035, 0.30], ['mid', 0.050, 0.36], ['wide', 0.065, 0.42]]) {
    const chord = sub(B.outPos, A.outPos), xy = Math.hypot(chord[0], chord[1]) || 1;
    const side = [-chord[1] / xy, chord[0] / xy, 0];
    // The first arc bows to the opposite side of the ordinary positive-bow
    // routes. The join stays on that side, then the second arc returns to the
    // destination without crossing over into an S curve.
    const mid = add(add(add(A.outPos, mul(chord, 0.5)), mul(side, -bow * 0.5)), [0, 0, lift]);
    const c0 = add(add(A.outPos, mul(chord, 0.25)), add(mul(side, -bow), [0, 0, lift * 0.8]));
    const c1 = sub(mul(mid, 2), c0);
    const quad = (a, b, c, t) => a.map((v, j) => (1 - t) ** 2 * v + 2 * (1 - t) * t * b[j] + t ** 2 * c[j]);
    let q = A.outQ, path = [q], ok = true;
    for (const [a, c, d] of [[A.outPos, c0, mid], [mid, c1, B.outPos]]) {
      for (let i = 1; i <= 12; i++) {
        const pos = quad(a, c, d, i / 12), xq = wristUp(pos, B.dir, q);
        if (!xq) { ok = false; break; }
        path.push(xq); q = xq;
      }
      if (!ok) break;
    }
    if (ok) { path[path.length - 1] = B.outQ; out.push({ how: `bow-arc two-arc-opposite ${tag}`, path }); }
  }
  // 경유점 길: A·B 사이 각도(J1 이 앞쪽으로 도는 방향)에 두고, 멀면 두 개. 반지름(팔을 접어 몸 쪽 ~ 틀 가까이), 높이(상자 위 ~ 봉 아래),
  // 툴 기울기(툴을 더 숙이면 팔이 접힘)를 격자로 바꿔 여유 거리·시간·툴 끝 거리가 서로 다르게 엇갈리는 후보를 만든다
  const thA = A.outQ[0], thB = B.outQ[0], far = Math.abs(thB - thA) > 100 * deg;
  const fracs = far ? [1 / 3, 2 / 3] : [0.5];
  const VIA = [];
  const { via_r, via_z, via_tilt_deg } = { ...VIA_DEFAULT, ...TASK.plan, ...(TASK.planByGoal?.[B.id] || {}) };
  for (const r of via_r) for (const z of via_z) for (const t of via_tilt_deg) VIA.push({ tag: `r${r} z${z} t${t}`, r, z, tilt: t * deg });
  for (const v of VIA) {
    const vias = [];
    const viaFracs = fracs;
    for (const f of viaFracs) {
      const th = thA + (thB - thA) * f, pos = polar(v.r, th, v.z), dir = radial(th, v.tilt);
      const q = wristUp(pos, dir, [th, ...lerpQ(A.outQ, B.outQ, f).slice(1)]) || wristUp(pos, dir, [th, -0.3, 1.9, 0, 1.0, 0]);
      if (!q) break;
      vias.push({ q, pos, dir });
    }
    if (vias.length !== viaFracs.length) continue;
    const tag = `${v.tag}${viaFracs.length === 2 ? ' x2' : ''}`;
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
  // 관절 공간 경유점: 가운데 자세에서 J2(앞뒤로 숙이기)·J3(팔꿈치)·J5(손목)를 격자로 바꾼다. 팔을 접어 몸 쪽으로 붙이기도, 펴서 멀리 돌기도 한다
  const mid = lerpQ(A.outQ, B.outQ, 0.5);
  for (const d2 of [-0.45, -0.25, 0, 0.2]) for (const d3 of [-0.3, 0, 0.35, 0.7]) for (const d5 of [-0.3, 0, 0.3]) {
    const v = [mid[0], mid[1] + d2, mid[2] + d3, mid[3], mid[4] + d5, mid[5]];
    if ((d2 || d3 || d5) && v[4] > 0.1) out.push({ how: `joint-via ${d2},${d3},${d5}`, path: [A.outQ, v, B.outQ] });
  }
  return out;
}

// ---------- 카드 묶음 고르기(실험 설계) ----------
// 카드의 표시 숫자 x = 작업 지표 3개(보이는 자리로 반올림, 첫째는 시간 s) 로 조건부 로짓 모형을 추정하므로, 묶음 고르기는 진술 선택 실험 설계다.
//   - 묶음 안 규칙(반드시): 표시 숫자로 한 카드가 다른 카드를 지배하거나 세 숫자가 모두 같은 쌍이 없고, 툴 경로가 MIN_SPATIAL 이상 다름.
//     CARDS 장 묶음이 하나라도 있으면 그 장수만 쓴다. 전체 후보 중 다른 후보에 지배되는 카드도 쓸 수 있다(참가자는 보여 준 묶음 안에서만
//     비교하고, 전체에서 지배되지 않는 카드만 쓰면 '빠른 길 = 가까운 길' 묶음만 남는다).
//   - 바라는 것(구간마다 그런 묶음이 SETS 개 이상 있으면 그것만 씀, 앞의 것이 먼저): preferRange 가 있는 지표(최소 여유 거리 MIN_CLEAR_RANGE)의 범위가 그 이상, 세 숫자 모두 동점 없음.
//   - 그 안에서 모든 구간의 SETS 판 묶음을 함께 골라, 효용 0 사전값에서의 정보 행렬 M = Σ_묶음 (1/J) Σ_j (x_j − x̄)(x_j − x̄)ᵀ 의 det 를
//     최대화한다(D 최적, 단위를 바꿔도 같은 답). 나머지 판을 고정하고 한 판씩 가장 좋은 묶음으로 바꾸기를 더 나아지지 않을 때까지 반복.
//     같은 구간의 판끼리는 카드가 겹쳐도 되지만 같은 묶음은 안 된다. 참가자마다 구간별로 한 판을 무작위로 보여 준다(화면 쪽).
const shown = (c) => METRIC_LIST.map((m) => shownValue(m, c.values[m.key]));
const byKey = (x) => Object.fromEntries(METRIC_LIST.map((m, i) => [m.key, x[i]]));
const beats = (a, b) => beatsBy(METRIC_LIST, byKey(a), byKey(b));   // 보이는 숫자로 a 가 b 를 지배
const span = (xs, m) => Math.max(...xs.map((x) => x[m])) - Math.min(...xs.map((x) => x[m]));
const hasTie = (xs) => [0, 1, 2].some((m) => new Set(xs.map((x) => x[m])).size < xs.length);
// 세 카드 묶음에서는 각 카드가 서로 다른 지표에서 1위여야 한다. 완전 비지배만으로는
// 한 카드가 두 지표에서 앞서 선택이 자명해질 수 있으므로, 장점을 카드별로 하나씩 나눈다.
const fairRanks = (xs) => {
  if (xs.length !== 3 || hasTie(xs)) return false;
  const winners = [0, 1, 2].map((m) => xs.reduce((best, x, i) => {
    const better = METRIC_LIST[m].better === 'asc' ? x[m] < xs[best][m] : x[m] > xs[best][m];
    return better ? i : best;
  }, 0));
  return new Set(winners).size === 3;
};
function minApart(c) {   // 이 카드의 구간에서 카드끼리 벌어져야 하는 거리(m)
  const a = tipAxis(c.q[c.common[0]]).tip, b = tipAxis(c.q[c.common[1]]).tip;
  return Math.min(MIN_SPATIAL, Math.max(MIN_SPATIAL_SHORT, SPATIAL_FRAC * norm(sub(a, b))));
}
// exact: 마지막 점을 바르게(spatial 규칙을 쓰는 작업). 기본(false)은 예전 계산 그대로 — 더한 길이의 반올림 오차로 마지막 점이 첫 점이 되는 경우가 있어
// 거리가 부풀 수 있지만, 이미 만든 다른 작업 데이터(shelf 등)의 묶음 검사가 이 계산에 맞춰져 있어 바꾸지 않음(2026-11-21 C4 재설계 때 발견)
function tipCurve(c, exact = false) {   // 툴 경로를 같은 간격 20점으로
  const pts = [];
  for (let k = 1; k < c.q.length; k++) for (let i = 0; i < 10; i++) pts.push(tipAxis(lerpQ(c.q[k - 1], c.q[k], i / 10)).tip);
  pts.push(tipAxis(c.q[c.q.length - 1]).tip);
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + norm(sub(pts[i], pts[i - 1])));
  return Array.from({ length: 20 }, (_, k) => {
    const s = (L[L.length - 1] * k) / 19, i = L.findIndex((x) => x >= s);
    if (i < 0 && exact) return pts[pts.length - 1];
    if (i <= 0) return pts[0];
    return add(pts[i - 1], mul(sub(pts[i], pts[i - 1]), (s - L[i - 1]) / (L[i] - L[i - 1] || 1)));
  });
}
function* cliques(ok, k, from = 0, acc = []) {   // 서로 모두 ok 인 k 개 번호
  if (acc.length === k) { yield acc; return; }
  for (let i = from; i < ok.length; i++) if (acc.every((j) => ok[j][i])) yield* cliques(ok, k, i + 1, [...acc, i]);
}
// 규칙을 지키는 묶음(후보 번호 목록). CARDS 장 묶음이 있으면 그것만, 없으면 한 장씩 줄여 MIN_CARDS 장까지
// 카드 그림(위에서 본 x-y, 옆에서 본 x-z)에서 두 경로가 얼마나 달라 보이는지: 길이 비율로 맞춘 20점끼리
//   max_cm  = 3차원 거리의 최댓값(한 점), top_cm / side_cm = 그 그림 평면에서 잰 거리의 평균(경로 전체가 떨어진 정도)
function visualGap(ca, cb) {
  const d = (f) => ca.map((p, k) => f(p, cb[k]));
  const top = d((p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])), side = d((p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]));
  const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  return { max_cm: 100 * Math.max(...d((p, q) => norm(sub(p, q)))), top_cm: 100 * mean(top), side_cm: 100 * mean(side) };
}
// 작업 정의 spatial = { max_cm, view_cm, byGoal? }: 한 묶음의 두 경로는 한 점에서 max_cm 이상, 그리고 위·옆 그림 중 한쪽에서 평균 view_cm 이상 떨어져야 함
// (owner 의견 2026-11-21 '너무 유사한 경로들만 있으면 별로'). 없으면 원래 규칙(minApart)
const apartOk = (a, b, ca, cb) => {
  if (!TASK.spatial) return Math.max(...ca.map((p, k) => norm(sub(p, cb[k])))) >= minApart(a);
  const g = visualGap(ca, cb), r = { ...TASK.spatial, ...TASK.spatial.byGoal?.[CUR_GOAL] };   // byGoal: 목적지마다 다른 기준(좁은 구간)
  return g.max_cm >= r.max_cm && Math.max(g.top_cm, g.side_cm) >= r.view_cm;
};
function validSets(cands) {
  const x = cands.map(shown), cv = cands.map((c) => tipCurve(c, !!TASK.spatial));
  const ok = x.map((a, i) => x.map((b, j) => i !== j && !beats(a, b) && !beats(b, a) && a.some((v, m) => v !== b[m]) &&
    apartOk(cands[i], cands[j], cv[i], cv[j])));   // 길이 비율로 맞춘 점끼리 벌어진 거리
  for (let k = CARDS; k >= MIN_CARDS; k--) {
    let sets = [...cliques(ok, k)];
    if (k === 3) sets = sets.filter((s) => fairRanks(s.map((i) => x[i])));
    if (sets.length) return sets;
    // C4 has very short tabletop transfers. Keep collision, non-dominance and
    // one-winner-per-metric constraints, but do not drop a card solely because
    // two smooth arcs remain less than the global 6 cm visual-separation rule.
    if (k === 3 && TASK.id === 'C4' && !TASK.spatial) {   // spatial 이 있으면 경로 차이 규칙을 풀지 않음
      const loose = x.map((a, i) => x.map((b, j) => i !== j && !beats(a, b) && !beats(b, a) && a.some((v, m) => v !== b[m])));
      const smoothSets = [...cliques(loose, k)].filter((s) => fairRanks(s.map((i) => x[i])));
      if (smoothSets.length) return smoothSets;
      // If the three physical metrics are too correlated for three distinct
      // winners, still keep three non-dominated choices instead of silently
      // shrinking the UI to two cards.
      const nonDominatedSets = [...cliques(loose, k)];
      if (nonDominatedSets.length) return nonDominatedSets;
    }
  }
  return [];
}
// 카드마다 서로 다른 이유를 하나씩 맡길 수 있는 최대 카드 수(이유 목록끼리 짝짓기, 카드 3장이라 모두 따져 봄)
function distinctReasons(R) {
  let best = 0;
  const go = (k, used) => {
    if (k === R.length) { best = Math.max(best, used.size); return; }
    go(k + 1, used);
    for (const r of R[k]) if (!used.has(r)) { used.add(r); go(k + 1, used); used.delete(r); }
  };
  go(0, new Set());
  return best;
}
// 묶음 하나의 정보 행렬 (1/J) Σ_j (x_j − x̄)(x_j − x̄)ᵀ. 대칭 3x3 을 [00, 01, 02, 11, 12, 22] 로
const IJ = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]];
function info(xs) {
  const mu = [0, 1, 2].map((m) => xs.reduce((s, x) => s + x[m], 0) / xs.length);
  return IJ.map(([a, b]) => xs.reduce((s, x) => s + (x[a] - mu[a]) * (x[b] - mu[b]), 0) / xs.length);
}
function det(M, C) {   // det(M + C)
  const [a, b, c, d, e, f] = M.map((v, i) => v + C[i]);
  return a * (d * f - e * e) - b * (b * f - e * c) + c * (b * e - d * c);
}
// pools: 구간마다 { x: 후보 표시 숫자, sets: 고를 수 있는 묶음 }. 돌려주는 값 pick: 구간마다 판별로 고른 묶음 번호
function design(pools, sd) {
  const C = pools.map((p) => p.sets.map((s) => info(s.map((i) => p.x[i].map((v, m) => v / sd[m])))));   // 단위를 맞춰 둔다(처음 채울 때 쓰는 작은 대각이 세 숫자에 고르게)
  const RIDGE = [1e-6, 0, 0, 1e-6, 0, 1e-6], M = [...RIDGE], pick = pools.map(() => []);
  const add = (Ci, s) => Ci.forEach((v, k) => { M[k] += s * v; });
  const best = (i, skip) => {
    let bi = -1, bv = -Infinity;
    C[i].forEach((Ci, j) => { if (!skip.includes(j)) { const v = det(M, Ci); if (v > bv) { bi = j; bv = v; } } });
    return bi;
  };
  // 처음 채우기: 판 0 을 모든 구간에, 그다음 판 1 을. 묶음 하나의 행렬은 계수가 2 라 아주 작은 대각을 더해 det=0 을 피하고, 다 채운 뒤 뺀다
  for (let v = 0; v < setsOf(); v++) pools.forEach((p, i) => { if (p.sets.length > v) { const b = best(i, pick[i]); pick[i].push(b); add(C[i][b], 1); } });
  add(RIDGE, -1);
  let passes = 0;
  for (let changed = true; changed && passes < 1000; passes++) {
    changed = false;
    pick.forEach((ps, i) => ps.forEach((cur, v) => {
      add(C[i][cur], -1);
      const b = best(i, ps.filter((_, w) => w !== v));
      // 나아질 때만 바꾼다(det 가 0 이하·같은 값이면 바꾸지 않음: 계수가 모자란 단위에서 같은 값끼리 끝없이 바꾸던 것을 막음)
      const now = det(M, C[i][cur]), cand = b < 0 ? -Infinity : det(M, C[i][b]);
      if (cand > now + 1e-9 * Math.max(Math.abs(now), 1e-12)) { ps[v] = b; changed = true; }
      add(C[i][ps[v]], 1);
    }));
  }
  return { pick, passes };
}
// 보여 줄 묶음들의 표시 숫자 [[x, ...], ...] 로 잰 설계 지표(design 요약에 저장)
function summary(sets) {
  const q = (a, p) => { const s = [...a].sort((u, v) => u - v), i = (s.length - 1) * p, lo = Math.floor(i); return round(s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo), 2); };
  const sum = (Ms) => Ms.reduce((acc, m) => acc.map((v, k) => v + m[k]), [0, 0, 0, 0, 0, 0]);
  const M = sum(sets.map(info)), S = sum(sets.map((xs) => info(xs).map((v) => v * xs.length)));   // S: 묶음 안 편차 곱을 카드마다 더한 것(상관용)
  const three = sets.filter((xs) => xs.length === 3), ranges = [0, 1, 2].map((m) => sets.map((xs) => span(xs, m)));
  // 3장 묶음에서 가장 빠른 카드가 다른 지표에서 꼴찌(동점 포함)인 묶음 수
  const worst = (xs, m) => (METRIC_LIST[m].better === 'asc' ? Math.max : Math.min)(...xs.map((x) => x[m]));
  const fastWorst = [1, 2].map((m) => three.filter((xs) => xs.reduce((a, x) => (x[0] < a[0] ? x : a))[m] === worst(xs, m)).length);
  const names = METRIC_LIST.map((m) => m.key), pair = (a, b) => `${names[a]}~${names[b]}`;
  const logdet = Math.log(det(M, [0, 0, 0, 0, 0, 0]));
  return {
    n_sets: sets.length, three_card_sets: three.length, two_card_sets: sets.length - three.length,
    logdet: round(logdet, 3), logdet_per_set: round(logdet - 3 * Math.log(sets.length), 3),   // det(M / 묶음 수): 묶음 수가 다른 설계끼리 비교용
    range: Object.fromEntries(names.map((n, m) => [n, { min: q(ranges[m], 0), median: q(ranges[m], 0.5), p75: q(ranges[m], 0.75) }])),
    ...Object.fromEntries(METRIC_LIST.flatMap((mt, m) => (mt.preferRange ? [[`${mt.key}_range_lt_prefer`, ranges[m].filter((r) => r < mt.preferRange).length]] : []))),
    tie: Object.fromEntries(names.map((n, m) => [n, sets.filter((xs) => new Set(xs.map((x) => x[m])).size < xs.length).length])),
    any_tie: sets.filter(hasTie).length,
    dev_corr: { [pair(0, 1)]: round(S[1] / Math.sqrt(S[0] * S[3]), 2), [pair(0, 2)]: round(S[2] / Math.sqrt(S[0] * S[5]), 2), [pair(1, 2)]: round(S[4] / Math.sqrt(S[3] * S[5]), 2) },
    fastest_is_worst: { [names[1]]: `${fastWorst[0]}/${three.length}`, [names[2]]: `${fastWorst[1]}/${three.length}` },
  };
}

// 분석 단위의 보여 줄 묶음들로 세 가중치를 따로 구할 수 있는지(scripts/analyze.py identifiable 과 같은 판정): 묶음 안 차이(sd 로 맞춤)를 쌓은 행렬의
// 자유도(Σ(카드 수 − 1)) ≥ 3, 계수 3, 조건수(가장 큰 특이값 / 가장 작은 특이값) ≤ MAX_COND. 특이값은 정보 행렬 M = Σ dev dev ᵀ 의 고유값 제곱근
function identifiability(sets, sd) {
  const df = sets.reduce((n, xs) => n + xs.length - 1, 0);
  if (df < 3) return { identifiable: false, df, cond: null, why: `df ${df} < 3` };
  const M = [0, 0, 0, 0, 0, 0];
  for (const xs of sets) { const ys = xs.map((x) => x.map((v, m) => v / sd[m])), I = info(ys); I.forEach((v, k) => { M[k] += v * ys.length; }); }
  // 대칭 3x3 고유값(삼각 공식)
  const [a, b, c, d, e, f] = M, p1 = b * b + c * c + e * e, q = (a + d + f) / 3;
  let ev;
  if (p1 < 1e-15) ev = [a, d, f];
  else {
    const p2 = (a - q) ** 2 + (d - q) ** 2 + (f - q) ** 2 + 2 * p1, p = Math.sqrt(p2 / 6);
    const B = [(a - q) / p, b / p, c / p, (d - q) / p, e / p, (f - q) / p];
    const r = Math.max(-1, Math.min(1, (B[0] * (B[3] * B[5] - B[4] * B[4]) - B[1] * (B[1] * B[5] - B[4] * B[2]) + B[2] * (B[1] * B[4] - B[3] * B[2])) / 2));
    const phi = Math.acos(r) / 3, e1 = q + 2 * p * Math.cos(phi), e3 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
    ev = [e1, 3 * q - e1 - e3, e3];
  }
  const sv = ev.map((v) => Math.sqrt(Math.max(v, 0))), hi = Math.max(...sv), lo = Math.min(...sv);
  const cond = lo > 1e-6 * hi ? round(hi / lo, 1) : null;
  const ok = cond !== null && cond <= MAX_COND;
  return { identifiable: ok, df, cond, why: ok ? '' : cond === null ? 'rank < 3' : `condition number ${cond} > ${MAX_COND}` };
}

// ---------- 끝점(목적지·출발·연습) ----------
function endpoint(spec, id) {
  const q = poseFor(spec);
  if (!q) throw new Error(`no collision-free pose for ${id}`);
  const e = { id, ...spec, q, depart: [q], outQ: q, outPos: spec.pos };
  if (spec.approach > 0) {   // 목적지에서 툴 축을 따라 approach 만큼 빠져나오는 공통 경로(들어갈 때는 거꾸로)
    const outPos = sub(spec.pos, mul(spec.dir, spec.approach)), line = toolLine(q, spec.pos, spec.dir, outPos, spec.dir);
    if (!line) throw new Error(`no departure path for ${id}`);
    Object.assign(e, { depart: [q, ...line], outQ: line[line.length - 1], outPos });
  }
  return e;
}
function endpoints() {   // 끝점 이름 → 끝점(main 과 워커가 같은 계산으로 따로 만든다). 연습 두 점은 연습을 가진 작업(shelf)만
  const e = { start: endpoint(TASK.start, 'start') };
  if (typeof TASK.practice === 'object') Object.assign(e, { 'practice-from': endpoint(TASK.practice.from, 'practice-from'), 'practice-to': endpoint(TASK.practice.to, 'practice-to') });
  for (const g of TASK.goals) e[g.id] = endpoint(g, g.id);
  return e;
}
// A→B 옮기기 후보 중 충돌 없이 되는 것을 모두 잰다
function roundedPath(path, passes = 2) {
  let out = path;
  for (let n = 0; n < passes; n++) {
    if (out.length < 3) break;
    const next = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      next.push(lerpQ(out[i], out[i + 1], 0.25));
      next.push(lerpQ(out[i], out[i + 1], 0.75));
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}
function segment(A, B) {
  const cands = [];
  const baseTransfers = transfers(A, B);
  const curvedTransfers = TASK.id === 'C4' ? baseTransfers.flatMap((tr) => {
    if (tr.how.startsWith('bow-arc ') || tr.path.length < 3 || !(tr.how.startsWith('via ') || tr.how.startsWith('via-tool '))) return [tr];
    const bend = (amount, tag) => ({
      how: `bow-arc joint-${tag} ${tr.how}`,
      path: tr.path.map((q, i) => {
        const s = Math.sin(Math.PI * i / (tr.path.length - 1)), x = [...q];
        x[0] += amount * s;
        x[4] += amount * 0.28 * s;
        return x;
      }),
    });
    const closeFastTune = tr.how.includes('r0.26 z0.4 t55') ? -0.13 : -0.12;
    const left = bend(closeFastTune, 'left'), rightSoft = bend(0.08, 'right-soft'), rightWide = bend(0.14, 'right-wide');
    const variants = [tr, left, rightSoft, rightWide];
    if (tr.how.startsWith('via ') && tr.how.includes('r0.32') && left.path.length >= 4) {
      variants.push({
        how: `bow-arc two-arc-merged ${tr.how}`,
        path: [left.path[0], left.path[1], left.path.at(-1)],
      });
    }
    if (tr.how.startsWith('via-tool ') && tr.how.includes('r0.38') && left.path.length >= 4) {
      variants.push({
        how: `bow-arc two-arc-merged ${tr.how}`,
        path: [left.path[0], left.path[Math.max(1, Math.round((left.path.length - 1) * 0.4))], left.path.at(-1)],
      });
    }
    if (tr.how.startsWith('via ') && rightSoft.path.length >= 4) {
      variants.push({
        how: `bow-arc two-arc-opposite joint ${tr.how}`,
        path: [rightSoft.path[0], rightSoft.path[1], rightSoft.path.at(-1)],
      });
    }
    if (tr.how.startsWith('via ') && tr.path.length >= 4) {
      const a = tr.path[0], b = tr.path.at(-1);
      const m = lerpQ(tr.path[1], tr.path[tr.path.length - 2], 0.5);
      m[0] += 0.08; m[4] += 0.025;
      variants.push({ how: `bow-arc two-arc-opposite joint ${tr.how}`, path: [a, m, b] });
    }
    if (tr.how.includes('r0.38') && tr.path.length >= 3) {
      const q0 = tr.path[0], qm = tr.path[Math.floor(tr.path.length / 2)], q1 = tr.path.at(-1);
      const tangent = q1.map((v, j) => v - q0[j]);
      const c0 = qm.map((v, j) => v - tangent[j] * 0.14), c1 = qm.map((v, j) => v + tangent[j] * 0.14);
      const quad = (a, b, c, t) => a.map((v, j) => (1 - t) ** 2 * v + 2 * (1 - t) * t * b[j] + t ** 2 * c[j]);
      const first = Array.from({ length: 12 }, (_, i) => quad(q0, c0, qm, i / 12));
      const second = Array.from({ length: 13 }, (_, i) => quad(qm, c1, q1, i / 12));
      variants.push({ how: `bow-arc two-arc ${tr.how}`, path: [...first, ...second] });
    }
    return variants;
  }) : baseTransfers;
  for (const tr of curvedTransfers) {
    // 원호 제약 작업(arcs): 관절 공간 꺾은선(경유점 2~4개)인 bow-arc 는 모서리를 깎아(roundedPath) 접선이 이어지게 한다. 원래 매끈한 곡선(점 많음)은 그대로
    const moving = tr.how.startsWith('bow-arc ') ? (TASK.arcs && tr.path.length <= 5 ? roundedPath(tr.path, 4) : tr.path) : tr.path.length > 2 ? roundedPath(tr.path) : tr.path;
    const path = [...A.depart, ...moving.slice(1, -1), ...[...B.depart].reverse()];
    const common = [A.depart.length - 1, path.length - B.depart.length];   // 옮기기 시작(A 이탈 끝), 끝(B 진입 시작)
    const m = measure(path, common);
    if (m) cands.push({ how: tr.how, ...m });
  }
  return cands;
}

// ---------- 옮기기 다듬기(구간마다 같은 결과가 나오는 국소 탐색) ----------
// 격자 경유점은 대부분 크게 돌아가므로, 관절 보간 가운데 자세에 J1(옆으로 돌기)·J2(숙이기)·J3(팔꿈치)·J5(손목) 오프셋을 더한 경유점 하나로
// 자연스러운 길을 찾는다. 오프셋 범위는 이동 크기에 맞춘다(양 끝 관절 차이의 최댓값 × SPAN, 최소 MIN_SPAN): 짧은 이동에 큰 오프셋을 주면 모두 크게 돌아감.
// 1) 그 범위에서 SAMPLES 개를 고르게 뽑아 모두 잰다(많이 만들고 조건으로 고르기). 2) 목표마다 (1+1) 진화 전략(1/5 규칙으로 걸음 조정)을 STEPS 번 돈다.
// 충돌과 자연스러움 기준은 반드시 지킨다.
// 목표: 지표 하나씩, 둘·셋을 같은 무게로, 그리고 시간 한도(자연스러운 후보 중 가장 빠른 값의 EPS_TIME 배) 안에서 둘째·셋째 지표를 가장 좋게.
// 난수는 작업·구간·목표 이름으로 고정한다(워커 수와 실행에 무관하게 같은 결과)
const SAMPLES = 36, STEPS = 10, EPS_TIME = 1.15, SPAN = 0.5, MIN_SPAN = 0.15;   // MIN_SPAN: 0.08 에서는 짧은 이동에 서로 3cm 넘게 벌어진 자연스러운 길이 안 나왔음(2026-11-07)
const OFFS = [0, 1, 2, 4];   // 바꾸는 관절 번호(J1, J2, J3, J5)
function rng(seed) {   // mulberry32, 시드는 글자열 해시
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) | 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
function refine(A, B, seeds, key) {
  const mid = lerpQ(A.outQ, B.outQ, 0.5), common = [A.depart.length - 1, A.depart.length + 1];
  const run = (x, tag) => {
    const v = [...mid];
    OFFS.forEach((j, i) => { v[j] += x[i]; });
    if (v[4] <= 0.1 || v.some((a, j) => Math.abs(a) > LIMITS[j])) return null;   // 손목 위(J5>0)와 관절 한계
    const m = measure([...A.depart, v, ...[...B.depart].reverse()], common);
    return m && isNatural(m) ? { how: `opt ${tag}`, x, ...m } : null;
  };
  const nat = seeds.filter(isNatural), span = Math.max(MIN_SPAN, SPAN * maxAbs(A.outQ, B.outQ));
  const start = run([0, 0, 0, 0], 'joint');   // 관절 직선(가운데 자세 그대로)
  const rs = rng(`${TASK.id} ${key} sample`), sampled = [];
  for (let i = 0; i < SAMPLES; i++) { const c = run(OFFS.map(() => span * (2 * rs() - 1)), `s${i}`); if (c) sampled.push(c); }
  const pool = [...nat, ...(start ? [start] : []), ...sampled];
  if (!pool.length) return [];
  const dir = METRIC_LIST.map((m) => (m.better === 'asc' ? 1 : -1));
  const vals = (c) => METRIC_LIST.map((m, k) => dir[k] * c.values[m.key]);   // 작을수록 좋게
  const lo = METRIC_LIST.map((_, k) => Math.min(...pool.map((c) => vals(c)[k]))), hi = METRIC_LIST.map((_, k) => Math.max(...pool.map((c) => vals(c)[k])));
  const z = (c) => vals(c).map((v, k) => (v - lo[k]) / Math.max(hi[k] - lo[k], 1e-6));
  const tmax = Math.min(...pool.map((c) => c.values.time_s)) * EPS_TIME;
  const goals = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]].map((w) => ({ tag: `w${w.join('')}`, f: (c) => z(c).reduce((s, v, k) => s + w[k] * v, 0) }))
    .concat([1, 2].map((k) => ({ tag: `eps${k}`, f: (c) => (c.values.time_s > tmax ? Infinity : z(c)[k]) })));
  const out = [];
  for (const g of goals) {
    const r = rng(`${TASK.id} ${key} ${g.tag}`);
    // 시작점: 관절 경유점 계열(x 가 있는 것) 중 이 목표에서 가장 좋은 것
    const from = [...(start ? [start] : []), ...sampled, ...out];
    let cur = from.reduce((a, c) => (!a || g.f(c) < g.f(a) ? c : a), null);
    if (!cur || !Number.isFinite(g.f(cur))) continue;
    const c0 = cur;
    let sigma = span / 3;
    for (let i = 0; i < STEPS; i++) {
      const c = run(cur.x.map((v) => v + sigma * gauss(r)), g.tag);
      if (c && g.f(c) < g.f(cur)) { cur = c; sigma = Math.min(sigma * 1.5, span); } else sigma = Math.max(sigma * 0.82, span / 20);
    }
    if (cur !== c0 && !out.includes(cur)) out.push(cur);
  }
  return [...(start ? [start] : []), ...sampled, ...out];
}

// 시험용으로 계산 함수를 내보낸다(node scripts/make_paths.mjs 로 직접 실행할 때만 아래 main 이 돈다)
export { timing, reduce, check, ik, endpoint, segment, measure, tipCurve, minApart, distinctReasons, naturalness, isNatural, withReasons, refine, MIN_SPATIAL, MIN_CLEAR_RANGE, PRACTICE_TIME_RANGE, closestOnPart };
// 작업 전용 경로 스크립트가 같은 묶음 규칙·D 최적 설계·식별 판정을 쓸 수 있게
export { validSets, design, summary, identifiability, shown, setsOf, useMetricsFor, CARDS, MAX_COND, arcShape, isArcRoute, info, visualGap, approachShape, tipSamples, cardLadder, isGoodApproach };

// 데이터 파일이 지금 작업 정의로 만든 것인지 대조하는 값(작업 정의 JSON + 작업 지표 파일 원문). test/tasks.test.js 가 다시 계산해 맞춰 본다
export async function specHash(id) {
  const { spec } = await loadTask(id), url = new URL(`../tasks/${id}/metrics.mjs`, import.meta.url);
  let src = '';
  try { src = readFileSync(url, 'utf8'); } catch { /* 작업 지표 파일 없음 */ }
  // 줄 끝을 LF 로 맞춤: Windows(core.autocrlf)에서 CRLF 로 받은 지표 파일도 같은 해시(2026-11-21: C1 데이터가 CRLF 로 잰 값이라 CI 에서 달랐음)
  return createHash('sha256').update(JSON.stringify(spec) + src.replace(/\r\n/g, '\n')).digest('hex');
}
const DATA_DIR = new URL('../public/data/tasks/', import.meta.url);
// 작업 목록: 등록된 작업(tasks/index.mjs)의 데이터 파일들에서 다시 만든다(브랜치마다 작업을 더해도 이 명령 하나로 맞출 수 있게).
// 등록에서 빠진 작업의 파일이 남아 있으면 목록에 넣지 않고 알린다(화면과 서버는 목록에 있는 작업만 씀)
export function writeIndex() {
  const files = readdirSync(DATA_DIR).filter((f) => f.endsWith('.json') && f !== 'index.json');
  for (const f of files) if (!Object.hasOwn(TASKS, f.slice(0, -5))) console.warn(`warning: ${f} is not a registered task; left out of index.json`);
  const tasks = files.filter((f) => Object.hasOwn(TASKS, f.slice(0, -5))).sort().map((file) => {
    const d = JSON.parse(readFileSync(new URL(file, DATA_DIR), 'utf8'));
    return { id: d.id, file, version: d.version, hash: d.hash, name: d.name };
  });
  writeFileSync(new URL('index.json', DATA_DIR), JSON.stringify({ tasks }, null, 1) + '\n');
  return tasks;
}

// 구간마다 후보 재기는 서로 무관해 워커(기본 코어 수)에 하나씩 나눠 준다. 결과는 구간 이름으로 모으므로 끝나는 순서와 무관하게 같다
function measureAll(task, jobs, workers) {
  const res = {};
  let next = 0;
  const run = () => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { task } });
    const feed = () => (next < jobs.length ? w.postMessage(jobs[next++]) : w.terminate().then(resolve));
    w.on('message', ([key, r]) => { res[key] = r; feed(); });
    w.on('error', reject);
    feed();
  });
  return Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, run)).then(() => res);
}
// 잰 후보에서 카드가 될 후보와 묶음 고르기(워커와, 캐시를 다시 쓸 때 main 이 같은 함수를 씀). b = 도착 목적지 id
function cardLadder(all, extra, b) {
    // 원호 제약(작업 정의 arcs)이 있으면 그 모양이 아닌 후보는 카드가 될 수 없다(완화 단계에서도)
    // 목적지별 상한(작업 정의 maxByGoal, 예: C4 컵 받침의 툴 기울기 25° 이하): 보이는 값이 넘는 후보는 카드가 될 수 없다(완화 단계에서도)
    const caps = Object.entries(TASK.maxByGoal?.[b] || {});
    const capOk = (c) => caps.every(([k, v]) => shownValue(METRIC_ALL.find((m) => m.key === k), c.values[k]) <= v);
    const natural = [...all.filter(isNatural), ...extra].filter(isArcRoute).filter(capOk).filter(isGoodApproach);
    // 자연스럽고 이유가 있는 후보만 카드가 될 수 있다. 그런 CARDS 장 묶음이 없는 구간만 단계적으로 완화한다:
    // 이유 있는 CARDS 장 → 자연스러운 CARDS 장 → 이유 있는 더 적은 장 → 자연스러운 더 적은 장 → 전체 후보. 완화한 구간은 요약에 남김
    const ladder = [['reason', () => withReasons(natural)], ['natural', () => natural.map((c) => ({ ...c, reason: [] }))], ['all', () => [...all, ...extra].filter(isArcRoute).filter(capOk).filter(isGoodApproach).map((c) => ({ ...c, reason: [] }))]];
    let out = null, fewer = null;
    for (const [level, make] of ladder) {
      const cands = make(), sets = validSets(cands);
      if (sets.length && sets[0].length === CARDS) { out = { cands, sets, level }; break; }
      if (sets.length && !fewer && level !== 'all') fewer = { cands, sets, level: `${level}-fewer` };
      if (sets.length && level === 'all') out = fewer || { cands, sets, level };
    }
    out ||= fewer || { cands: [], sets: [], level: 'none' };
    return out;
}
if (!isMainThread) {
  const { spec, metrics } = await loadTask(workerData.task);
  useTask(spec, metrics);
  const ends = endpoints();
  parentPort.on('message', ([key, a, b]) => {
    useMetricsFor(b);   // 이 구간의 카드 숫자로 이유·묶음 규칙을 잰다(연습은 작업 지표)
    const measured = segment(ends[a], ends[b]);
    const curved = measured.filter((c) => c.how.startsWith('bow-arc '));
    const all = spec.id === 'C4' && curved.length >= CARDS ? curved : measured;
    const extra = spec.id === 'C4' && curved.length >= CARDS ? [] : refine(ends[a], ends[b], all, key);
    const out = cardLadder(all, extra, b);
    // pool: 잰 후보 전체(--cache 로 저장하면 거르는 규칙·묶음 규칙만 바꿔 다시 고를 수 있음, main 의 cardLadder)
    parentPort.postMessage([key, { ...out, n_feasible: all.length, n_refined: extra.length, pool: { all, extra } }]);
  });
}

async function main() {
  const { values: arg } = parseArgs({ options: { task: { type: 'string' }, workers: { type: 'string' }, index: { type: 'boolean' }, meta: { type: 'boolean' }, patch: {type:'boolean'}, cache: { type: 'string' } } });
  if (arg.index) { console.log(`wrote index.json: ${writeIndex().map((t) => t.id).join(', ')}`); return; }
  if (!arg.task) throw new Error('usage: node scripts/make_paths.mjs --task <id> [--workers N] | --index');
  const workers = arg.workers ? Number(arg.workers) : availableParallelism();
  if (!(Number.isInteger(workers) && workers >= 1)) throw new Error('--workers must be a positive integer');
  const { spec, metrics } = await loadTask(arg.task);
  useTask(spec, metrics);
  if (arg.meta) {   // 지표 글만 바뀐 경우(예: 2026-11 '툴 끝 이동 거리' → '이동 거리'): 후보를 다시 재면 경로가 달라질 수 있어 경로는 두고 글만 바꿈
    const file = new URL(`${spec.id}.json`, DATA_DIR), d = JSON.parse(readFileSync(file, 'utf8'));
    if (d.version !== VERSION || d.spec_hash !== await specHash(spec.id)) throw new Error(`${spec.id}.json is not from the current task definition; run --task ${spec.id} without --meta`);
    d.metrics = METRIC_LIST.map(metricMeta);
    if (d.metrics_extra) d.metrics_extra = METRIC_ALL.filter((m) => !METRIC_LIST.includes(m)).map(metricMeta);
    const { version, hash, spec_hash, design, ...body } = d;
    d.hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    writeFileSync(file, JSON.stringify(d)); writeIndex();
    console.log(`refreshed metric info in public/data/tasks/${spec.id}.json (routes unchanged), hash ${d.hash.slice(0, 12)}`);
    return;
  }
  const t0 = Date.now();
  { // 받침과 장면·사람 사이 여유(받침은 관절과 무관)
    const base = Math.min(...SPH[0].map((s) => Math.min(...[...OBST, ...PEOPLE].map((d) => d(s) - s[3]))));
    if (base < MARGIN) throw new Error(`robot base is ${(base * 100).toFixed(1)}cm from an obstacle or person`);
  }
  const ends = endpoints(), start = ends.start, goals = spec.goals.map((g) => ends[g.id]), hasPractice = typeof spec.practice === 'object';
  const jobs = [];
  if (spec.independentGoals) for (const B of goals) jobs.push([`start>${B.id}`, 'start', B.id]);
  else for (const A of [start, ...goals]) for (const B of goals) if (A.id !== B.id) jobs.push([`${A.id}>${B.id}`, A.id, B.id]);
  const demoKey = spec.demo?.join('>');
  if (demoKey && !jobs.some(([k]) => k === demoKey)) throw new Error(`demo ${demoKey} is not a segment`);
  if (spec.deliver !== undefined && !spec.goals.some((g) => g.id === spec.deliver)) throw new Error(`deliver ${spec.deliver} is not a goal`);
  // --cache 파일: 후보 재기 결과(가장 오래 걸림)를 저장해 두고, 같은 작업 정의(spec_hash)면 다시 쓴다. 묶음 고르기만 바꿔 볼 때
  //   판 수(sets)와 카드 거르는 규칙(spatial, approachShape, arcs, maxByGoal: main 이 pool 에서 cardLadder 로 다시 고름)은 후보 재기와 무관해 대조 값에서 뺀다
  const allJobs = hasPractice ? [...jobs, ['practice', 'practice-from', 'practice-to']] : jobs, sh = await specHash(spec.id);
  const measureKey = createHash('sha256').update(JSON.stringify({ ...spec, sets: undefined, spatial: undefined, approachShape: undefined, arcs: undefined, maxByGoal: undefined }) + VERSION).digest('hex');
  let res = null;
  if (arg.cache) try { const c = JSON.parse(readFileSync(arg.cache, 'utf8')); if (c.key === measureKey) res = c.res; } catch { /* 없음 */ }
  if (!res) {
    res = await measureAll(spec.id, allJobs, workers);
    if (arg.cache) writeFileSync(arg.cache, JSON.stringify({ key: measureKey, res }));
  } else console.log(`using measured candidates from ${arg.cache}`);
  const t1 = Date.now(), failed = [], pools = [];
  for (const [key, , to] of jobs) {
    useMetricsFor(to);
    if (res[key].pool) { const { all, extra } = res[key].pool; res[key] = { ...cardLadder(all, extra, to), n_feasible: res[key].n_feasible, n_refined: res[key].n_refined }; }   // 거르는 규칙은 지금 작업 정의로 다시
    const { cands, sets } = res[key], x = cands.map(shown);
    if (!sets.length) { failed.push(`${key}: no valid set among ${cands.length} feasible candidates`); continue; }
    // 바라는 것을 벌점으로(preferRange 범위 8 > 서로 다른 이유를 맡지 못하는 카드 하나에 2 > 동점 1): 벌점이 낮은 묶음부터 SETS 개 이상이 되는 데까지만 남긴다.
    // preferRange 는 측정 규칙(묶음 안에서 실제로 달라야 그 효과를 잴 수 있음)이라 이유 규칙보다 앞선다
    const pen = sets.map((s) => {
      const xs = s.map((i) => x[i]);
      const missingTwoArc = key === 'start>MED' && !s.some((i) => cands[i].how.includes('two-arc-opposite')) ? 20 : 0;
      return missingTwoArc + 8 * METRIC_LIST.some((mt, m) => mt.preferRange && span(xs, m) < mt.preferRange) + 2 * (s.length - distinctReasons(s.map((i) => cands[i].reason || []))) + hasTie(xs);
    });
    const cut = [...pen].sort((a, b) => a - b)[Math.min(setsOf(), sets.length) - 1];
    pools.push({ key, to, unit: METRIC_LIST.map((m) => m.key).join(','), cands, x, sets: sets.filter((_, i) => pen[i] <= cut) });
  }
  // 분석 단위(같은 지표 3개를 쓰는 구간들)마다 따로 D 최적 설계: 정보 행렬은 같은 지표끼리만 더할 수 있다
  const pick = Array(pools.length), units = {};
  let passes = 0;
  for (const unit of [...new Set(pools.map((p) => p.unit))]) {
    const idx = pools.flatMap((p, i) => (p.unit === unit ? [i] : [])), up = idx.map((i) => pools[i]);
    useMetricsFor(up[0].to);
    const all = up.flatMap((p) => p.x);
    const sd = [0, 1, 2].map((m) => { const mu = all.reduce((s, x) => s + x[m], 0) / all.length; return Math.sqrt(all.reduce((s, x) => s + (x[m] - mu) ** 2, 0) / all.length) || 1; });
    const r = design(up, sd);
    idx.forEach((i, k) => { pick[i] = r.pick[k]; });
    passes = Math.max(passes, r.passes);
    const shownU = up.flatMap((p, k) => r.pick[k].map((s) => p.sets[s].map((j) => p.x[j])));
    units[unit] = { segments: up.map((p) => p.key), sd: sd.map((v) => round(v, 3)), ...summary(shownU), ...identifiability(shownU, sd) };
  }
  for (const [unit, u] of Object.entries(units)) if (!u.identifiable) failed.push(`unit ${unit}: card sets cannot separate the three weights (${u.why})`);

  const card = (c, id) => ({ id, how: c.how, q: c.q, t: c.t, common: c.common, ...Object.fromEntries(METRIC_ALL.map((m) => [m.key, shownValue(m, c.values[m.key])])), clearance_all_cm: Math.round(c.clearAll * 100), reason: c.reason, nat: c.nat });
  const segments = {}, shownSets = [];
  pools.forEach((p, i) => {
    const used = [...new Set(pick[i].flatMap((s) => p.sets[s]))].sort((a, b) => a - b), id = (j) => `${p.key}:${used.indexOf(j)}`;
    segments[p.key] = { cards: used.map((j) => card(p.cands[j], id(j))), sets: pick[i].map((s) => p.sets[s].map(id)) };
    if (p.unit === METRIC_DEF.map((m) => m.key).join(',')) pick[i].forEach((s) => shownSets.push(p.sets[s].map((j) => p.x[j])));
  });
  const r3 = (v) => v.map((x) => round(x, 3)), r4 = (v) => v.map((x) => round(x, 4)), pose = (e) => ({ pos: r3(e.pos), dir: r3(e.dir), q: r4(e.q) });
  METRIC_LIST = METRIC_DEF;
  let practice;
  if (hasPractice) {
    // 연습(모든 작업이 함께 씀): 여유 거리와 시간이 눈에 띄게 다른 CARDS 장 묶음 하나(확인 문제가 이 카드의 세 숫자를 묻는다).
    // 동점 없는 묶음이 있으면 그것만, 그 안에서 세 숫자 범위의 곱(단위와 무관)이 가장 큰 것
    const ti = METRIC_LIST.findIndex((m) => m.key === 'time_s'), ci = METRIC_LIST.findIndex((m) => m.key === 'clearance_cm');
    if (ti < 0 || ci < 0) throw new Error('the practice task needs time_s and clearance_cm');
    const pc = res.practice, px = (s) => s.map((i) => shown(pc.cands[i]));
    const prOk = pc.sets.filter((s) => s.length === CARDS && span(px(s), ci) >= MIN_CLEAR_RANGE && span(px(s), ti) >= PRACTICE_TIME_RANGE - 1e-9);
    const prPool = prOk.some((s) => !hasTie(px(s))) ? prOk.filter((s) => !hasTie(px(s))) : prOk, vol = (s) => [0, 1, 2].reduce((v, m) => v * span(px(s), m), 1);
    const prSet = prPool.reduce((a, s) => (!a || vol(s) > vol(a) ? s : a), null) || [];
    if (!prSet.length) failed.push(`practice: no ${CARDS}-card set with clearance range >= ${MIN_CLEAR_RANGE} cm and time range >= ${PRACTICE_TIME_RANGE} s`);
    const pid = (j) => `practice:${prSet.indexOf(j)}`;
    practice = { from: pose(ends['practice-from']), to: pose(ends['practice-to']), cards: prSet.map((j) => card(pc.cands[j], pid(j))), sets: prSet.length ? [prSet.map(pid)] : [] };
  }
  // 소개 화면 애니메이션: demo 구간의 관절 보간 후보(없으면 처음 되는 후보). 카드 묶음과 따로 저장
  const dc = demoKey ? res[demoKey].cands : [], demo = dc.find((c) => c.how === 'joint') || dc[0];
  if (demoKey && !demo) failed.push(`demo ${demoKey}: no feasible path`);
  const approaches = [...new Set(spec.goals.map((g) => g.approach || 0))];

  const body = {   // hash 는 이 내용(이 순서)의 JSON 으로 잰다. 참가자가 보는 것 전부(장면, 글, 숫자 정의, 경로)
    id: spec.id, robot: 'M0609', cards: CARDS, sets: setsOf(),
    common_cm: approaches.length === 1 ? Math.round(approaches[0] * 100) : null,   // 모든 후보가 같은 목적지 진입·이탈 직선(거리 지표에서 뺌). 목적지마다 다르면 null
    name: spec.name, intro: spec.intro, base: spec.base, views: spec.views,
    ...(spec.resources ? { resources: spec.resources } : {}),
    tool: { tcp: spec.tool.tcp, shapes: spec.tool.shapes },
    obstacles: { rods: spec.obstacles.rods.map((o) => ({ ...o, a: r3(o.a), b: r3(o.b) })), boxes: spec.obstacles.boxes.map((b) => ({ ...b, min: r3(b.min), max: r3(b.max) })) },
    people: (spec.people || []).map((h) => ({ parts: h.parts.map((o) => (o.c ? { c: r3(o.c), r: o.r } : { a: r3(o.a), b: r3(o.b), r: o.r })) })),
    metrics: METRIC_LIST.map(metricMeta),
    ...(spec.metricsByGoal ? { metricsByGoal: spec.metricsByGoal, metrics_extra: METRIC_ALL.filter((m) => !METRIC_LIST.includes(m)).map(metricMeta) } : {}),   // 목적지별 지표(화면 경로 다시 보기, 분석)
    ...(spec.goalChoiceCount ? { goalChoiceCount: spec.goalChoiceCount } : {}), ...(spec.independentGoals !== undefined ? { independentGoals: spec.independentGoals } : {}),   // 작업 흐름(lib/task_flow.js)
    start: pose(start),
    goals: goals.map((g) => ({ id: g.id, name: g.name, ...pose(g), approach_cm: Math.round((g.approach || 0) * 100) })),
    ...(spec.deliver ? { deliver: spec.deliver } : {}),   // 물건마다 가져갈 목적지(tasks/index.mjs). 화면 흐름과 응답 검사가 읽음
    segments,
    ...(practice ? { practice } : {}),
    demo: demo ? { from: spec.demo[0], to: spec.demo[1], how: demo.how, q: demo.q, t: demo.t } : null,
  };
  const stat = (f) => { const v = jobs.map(([k]) => f(res[k])).sort((a, b) => a - b); return { min: v[0], median: v[v.length >> 1], max: v[v.length - 1] }; };
  const names = METRIC_LIST.map((m) => m.key);
  const report = {
    criterion: `D-optimal, zero priors: maximize log det M, M = sum over sets of (1/J) sum_j (x_j - mean)(x_j - mean)^T, x = displayed [${names.join(', ')}]`,
    search: `coordinate ascent over segment versions until no improvement (${passes} passes)`,
    hard: `per set: no displayed dominance, no identical triple, tool-tip curves >= ${MIN_SPATIAL * 100} cm apart (short moves: ${SPATIAL_FRAC} x chord, at least ${MIN_SPATIAL_SHORT * 100} cm); ${CARDS} cards whenever a valid ${CARDS}-card set exists`,
    preferred: `per segment, used when >= ${setsOf()} such sets exist (in this order): ${METRIC_LIST.filter((m) => m.preferRange).map((m) => `${m.key} range >= ${m.preferRange}`).join(', ') || '(no range rule)'}, no displayed ties`,
    natural: `detour <= ${NATURAL.detour}, joint <= ${NATURAL.joint}, back <= ${NATURAL.back} rad, rise <= ${TASK.plan?.rise_max ?? NATURAL.rise} m, no flip${TASK.naturalByGoal ? ` (per goal ${JSON.stringify(TASK.naturalByGoal)})` : ""}; card reason: within ${REASON_FRAC} x (worst - best) (at least one display unit) of the best natural value on a shown metric; sets prefer cards with distinct reasons`,
    feasible_candidates: stat((r) => r.n_feasible), refined_candidates: stat((r) => r.n_refined), card_pool: stat((r) => r.cands.length),
    relaxed: Object.fromEntries(['natural', 'reason-fewer', 'natural-fewer', 'all', 'none'].map((l) => [l, jobs.filter(([k]) => res[k].level === l).map(([k]) => k)])),
    segments_with_2_sets: Object.values(segments).filter((s) => s.sets.length === 2).length,
    sets_per_segment: setsOf(),
    ...(shownSets.length ? summary(shownSets) : {}),
    units,   // 분석 단위마다 설계 요약과 식별 가능 여부(scripts/analyze.py 와 같은 판정)
    ...(practice ? { practice: practice.cards.map((c) => names.map((k) => c[k])) } : {}),
  };
  const out = { version: VERSION, hash: createHash('sha256').update(JSON.stringify(body)).digest('hex'), spec_hash: sh, ...body, design: report };
  failed.forEach((f) => console.warn('warning:', f));
  if(arg.patch){
    if(failed.length)throw Error(failed.join('; '));
    const file=new URL(`${spec.id}.json`,DATA_DIR),old=readFileSync(file,'utf8').trimEnd(),fresh=JSON.stringify({...out,goalChoiceCount:spec.goalChoiceCount,independentGoals:spec.independentGoals});
    console.log('*** Begin Patch\n*** Update File: '+fileURLToPath(file)+'\n@@\n'+old.split('\n').map(s=>'-'+s).join('\n')+'\n+'+fresh+'\n*** End Patch');return;
  }
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(new URL(`${spec.id}.json`, DATA_DIR), JSON.stringify(out));
  writeIndex();
  console.log(`wrote public/data/tasks/${spec.id}.json: ${Object.keys(segments).length}/${jobs.length} segments, ${Object.values(segments).reduce((n, s) => n + s.sets.length, 0)} sets, units ${Object.entries(units).map(([u, v]) => `${u}: ${v.identifiable ? 'identifiable' : 'NOT identifiable'} cond ${v.cond}`).join('; ')}, ${report.n_sets} sets in task metrics (${report.two_card_sets} with ${MIN_CARDS} cards, ${report.segments_with_2_sets} segments with ${SETS} sets), ` +
    `log det per set ${report.logdet_per_set}, ${failed.length} failed, measure ${((t1 - t0) / 1000).toFixed(1)}s + design ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  if (failed.length) process.exitCode = 1;
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
