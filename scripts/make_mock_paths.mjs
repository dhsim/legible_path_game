// 화면과 저장 흐름을 시험하기 위한 임시 경로 데이터. 실제 로봇 경로 계산(역기구학, 충돌 검사)이 아님.
// 손끝 경로만 만들고 숫자 세 개를 계산한다: 이동 시간(사다리꼴 속도 + 꺾임 벌점), 움직임량(손끝 이동 거리), 장애물 최소 거리.
// usage: node scripts/make_mock_paths.mjs  -> public/data/paths.json
import { writeFileSync, mkdirSync } from 'node:fs';

const VERSION = 'mock-2';
const V_MAX = 0.5, ACC = 1.0, TURN_PENALTY = 0.15;   // m/s, m/s^2, s/rad (임시 값)

// 단위 m, y 가 위. 로봇 받침은 원점, 작업대 윗면은 y=0.
const towers = [];
for (let i = 0; i < 10; i++) {
  const a = (i / 10) * 2 * Math.PI + 0.3, r = i % 2 ? 0.62 : 0.52, h = 0.35 + 0.08 * (i % 4);
  const x = r * Math.cos(a), z = r * Math.sin(a), w = 0.04;
  towers.push({ min: [x - w, 0, z - w], max: [x + w, h, z + w] });
}
// 목적지 사이 안쪽의 낮은 기둥: 곧은 경로는 가까이 지나고, 위로 넘는 경로는 멀어지게 해 후보끼리 고를 이유가 생기게 한다
for (const deg of [71, 143, 215, 323]) {
  const a = deg * Math.PI / 180, x = 0.3 * Math.cos(a), z = 0.3 * Math.sin(a), w = 0.03;
  towers.push({ min: [x - w, 0, z - w], max: [x + w, 0.28, z + w] });
}
const goalAt = (id, deg, r, y) => ({ id, pos: [r * Math.cos(deg * Math.PI / 180), y, r * Math.sin(deg * Math.PI / 180)] });
// 기둥은 17° + 36°·k 에 있으므로 목적지는 그 사이에 둔다. 목적지가 기둥에 너무 붙으면 모든 후보의 최소 거리가
// 끝점에서 같아져 한 후보가 모든 숫자에서 앞서므로, G1, G2 는 기둥에서 조금 떨어뜨렸다(mock-2)
const goals = [goalAt('G1', 37, 0.38, 0.28), goalAt('G2', 111, 0.38, 0.36), goalAt('G3', 179, 0.42, 0.25), goalAt('G4', 251, 0.42, 0.32)];
const start = [0.0, 0.55, 0.3];
const practice = { from: [0.05, 0.5, -0.35], to: [-0.35, 0.35, -0.05] };   // 기둥에서 떨어진 자리, 본 게임 목적지와 겹치지 않음

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const mul = (a, s) => a.map((v) => v * s);
const len = (a) => Math.hypot(...a);
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

function bezier(p0, c, p1, n = 40) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push(add(add(mul(p0, u * u), mul(c, 2 * u * t)), mul(p1, t * t)));
  }
  return pts;
}
function boxDist(p, b) {
  const d = p.map((v, i) => Math.max(b.min[i] - v, 0, v - b.max[i]));
  return len(d);
}
function metrics(pts) {
  let L = 0, turn = 0;
  for (let i = 1; i < pts.length; i++) L += len(sub(pts[i], pts[i - 1]));
  for (let i = 1; i < pts.length - 1; i++) {
    const a = sub(pts[i], pts[i - 1]), b = sub(pts[i + 1], pts[i]);
    const c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b) || 1);
    turn += Math.acos(Math.max(-1, Math.min(1, c)));
  }
  const t = L > V_MAX ** 2 / ACC ? L / V_MAX + V_MAX / ACC : 2 * Math.sqrt(L / ACC);
  // 화면 이름(장애물 최소 거리) 그대로 경로 전체에서 잰다
  const clearance = Math.min(...pts.map((p) => Math.min(...towers.map((b) => boxDist(p, b)))));
  return { time_s: round(t + TURN_PENALTY * turn, 1), motion_cm: round(L * 100, 0), clearance_cm: round(clearance * 100, 0) };
}
// 곡선 모양 값을 바꿔 보며 한 후보가 모든 숫자에서 앞서지 않는 조합을 고른다(회의록 규칙: 고를 이유가 없는 구간은 쓰지 않음)
const SHAPE_TRIES = [[0.3, 0.45, 0.12], [0.4, 0.6, 0.05], [0.22, 0.3, 0.2], [0.5, 0.8, 0.0], [0.15, 0.7, 0.25]];
function candidates(key, p0, p1) {
  const mid = mul(add(p0, p1), 0.5);
  let cands = null;
  for (const [up, inward, inUp] of SHAPE_TRIES) {
    const shapes = [
      ['direct', add(mid, [0, 0.03, 0])],
      ['over', add(mid, [0, up, 0])],
      ['inside', add(add(mid, mul([mid[0], 0, mid[2]], -inward)), [0, inUp, 0])],
    ];
    cands = shapes.map(([kind, c]) => {
      const points = bezier(p0, c, p1);
      return { id: `${key}:${kind}`, kind, ...metrics(points), points: points.map((p) => p.map((v) => round(v, 3))) };
    });
    if (!dominated(cands)) break;
  }
  return cands;
}
function dominated(cands) {
  const better = (a, b) => a.time_s <= b.time_s && a.motion_cm <= b.motion_cm && a.clearance_cm >= b.clearance_cm &&
    (a.time_s < b.time_s || a.motion_cm < b.motion_cm || a.clearance_cm > b.clearance_cm);
  return cands.some((a) => cands.every((b) => a === b || better(a, b)));
}

const segments = {};
const ends = [['start', start], ...goals.map((g) => [g.id, g.pos])];
for (const [fid, fp] of ends) for (const g of goals) if (fid !== g.id) {
  const key = `${fid}>${g.id}`;
  segments[key] = candidates(key, fp, g.pos);
  if (dominated(segments[key])) console.warn(`warning: one candidate dominates in ${key}`);
}
const practiceCands = candidates('practice', practice.from, practice.to);
if (dominated(practiceCands)) console.warn('warning: one candidate dominates in practice');
const out = { version: VERSION, start, goals, towers, segments, practice: { ...practice, candidates: practiceCands } };
mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/paths.json', JSON.stringify(out));
console.log(`wrote public/data/paths.json: ${Object.keys(segments).length} segments`);
