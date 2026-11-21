// 작업 C1(칼 건네기) 데이터 파일을 만든다: 탁자 위 칼 놓기 경로(scripts/place_c1_on_table.mjs, speed_up_c1_direct.mjs 의 두 모양 —
// 곧게 와서 손목을 돌리는 길, 바깥 한 점으로 돌아 수평으로 들어오는 길)를 후보 모양으로 쓰되, 카드 묶음은 경로 계산판(scripts/make_paths.mjs)과
// 같은 방법으로 고른다(2026-11-21, 동현님 방식):
//   - 모양마다 재생 속도를 몇 가지로 나눠 후보를 늘린다(시간 ↔ 칼끝 접근 속도는 속도로, 칼끝–몸 거리는 모양으로 따로 움직이게).
//   - 묶음 규칙은 make_paths validSets 그대로: 카드 3장, 보이는 숫자로 지배·동점 없음, 카드마다 서로 다른 지표에서 1위, 툴 경로가 MIN_SPATIAL 이상 다름
//     (같은 모양의 속도만 다른 후보는 한 묶음에 함께 들어가지 못함).
//   - 네 목적지(분석 단위 C1 하나)의 묶음을 함께 D 최적(make_paths design)으로 sets 판씩 고르고, 세 가중치를 따로 구할 수 있는지 확인(make_paths identifiability,
//     scripts/analyze.py 와 같은 판정)한다. 참가자는 목적지 하나를 고르고 그 구간의 한 판을 무작위로 본다.
// 쓰기: node scripts/build_c1_sets.mjs  → public/data/tasks/C1.json, index.json
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import spec from '../tasks/C1/scene.mjs';
import metrics from '../tasks/C1/metrics.mjs';
import { useTask, ik, check, measure, specHash, writeIndex, VERSION, validSets, design, summary, identifiability, shown, setsOf, useMetricsFor, CARDS, MIN_SPATIAL, tipCurve, minApart } from './make_paths.mjs';
import { linkFrames, LIMITS, apply } from '../lib/robot.js';
import { shownValue } from '../lib/metrics.js';
import { timeProfile } from '../lib/timing.js';

const file = new URL('../public/data/tasks/C1.json', import.meta.url), d = JSON.parse(fs.readFileSync(file, 'utf8'));
useTask(spec, metrics);
useMetricsFor(spec.goals[0].id);
let seed = 31; const rand = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function solve(p, yaw, hint) {
  const q = ik(p, [0, 0, -1], hint, 250); if (!q) return null;
  const f = linkFrames(q)[6], angle = Math.atan2(f[4], f[0]);
  q[5] = wrap(q[5] + wrap(angle - yaw));
  return check(q).ok ? q : null;
}
const step = (q, next) => { for (const k of [0, 3, 5]) { const delta = wrap(next[k] - q[k]); if (Math.abs(q[k] + delta) <= LIMITS[k]) next[k] = q[k] + delta; } return Math.max(...next.map((v, k) => Math.abs(v - q[k]))) > 0.35 ? null : next; };
// 출발: place_c1_on_table.mjs 와 같은 점·같은 난수
const S = [0.25, -0.05, 0.35], starts = [];
for (let i = 0; i < 1500 && starts.length < 20; i++) {
  const q = solve(S, 0, LIMITS.map((v) => (rand() * 2 - 1) * Math.min(v, 2.5)));
  if (q && !starts.some((a) => Math.max(...a.map((v, k) => Math.abs(v - q[k]))) < 0.3)) starts.push(q);
}
// 후보 모양: 곧은 길(도착 뒤 손목을 안쪽으로 반 바퀴), 바깥 점 거리 BOWS 마다 돌아 들어오는 길, 바깥 점 앞뒤 OUTER_X
const BOWS = [0.30, 0.34, 0.38, 0.42, 0.46, 0.50, 0.54], OUTER_X = [0.20, 0.28];
// 곧은 길: turn = 손목 돌리는 방향(1 안쪽 = 두 팔뚝 사이 빈 곳으로, place_c1_on_table.mjs; −1 바깥쪽), during = 이동 끝 몇 할 동안 돌리기 시작(0 = 도착 뒤 제자리)
function direct(start, E, turn = 1, during = 0) {
  const sign = E[1] < -0.05 ? -1 : 1, path = [start], yawEnd = -sign * turn * Math.PI; let q = start;
  const N = 100, W = during ? 0 : 50;
  for (let i = 1; i <= N; i++) {
    const t = i / N, u = ((v) => v * v * (3 - 2 * v))(t), w = during ? Math.min(1, Math.max(0, (t - (1 - during)) / during)) : 0;
    const next = solve(S.map((v, k) => v + (E[k] - v) * u), yawEnd * w * w * (3 - 2 * w), q);
    if (!next || !(q = step(path.at(-1), next))) return null; path.push(q);
  }
  for (let i = 1; i <= W; i++) {
    const t = i / W, u = t * t * (3 - 2 * t), next = solve(E, yawEnd * u, q);
    if (!next || !(q = step(path.at(-1), next))) return null; path.push(q);
  }
  const m = measure(path, [0, path.length - 1], { preserve: true });
  const how = `horizontal direct approach, wrist turn ${turn > 0 ? 'inward' : 'outward'} ${during ? `during the last ${during * 100}% of the move` : 'on arrival'}`;
  return m && { ...m, how, role: during ? 'direct-turning' : 'direct-fast', shape: during ? { kind: 'straight-with-wrist-turn', turn_from: 1 - during, turn_degrees: 180 * turn } : { kind: 'straight-then-wrist-turn', arrival_index: N, turn_degrees: 180 * turn } };
}
function lateral(start, E, bow, ox) {
  const sign = E[1] < -0.05 ? -1 : 1, M = [ox, -0.05 + sign * bow, E[2]], path = [start]; let q = start;
  for (let i = 1; i <= 100; i++) {
    const t = i / 100, ease = (v) => v * v * (3 - 2 * v);
    let p, yaw;
    if (t <= 0.65) { const u = ease(t / 0.65), C = [S[0] - 0.06, M[1], S[2] * 0.45 + E[2] * 0.55]; p = S.map((v, k) => (1 - u) ** 2 * v + 2 * (1 - u) * u * C[k] + u * u * M[k]); yaw = sign * Math.PI * u; }
    else { const u = ease((t - 0.65) / 0.35); p = M.map((v, k) => v + (E[k] - v) * u); yaw = sign * Math.PI; }
    const next = solve(p, yaw, q);
    if (!next || !(q = step(path.at(-1), next))) return null; path.push(q);
  }
  const m = measure(path, [0, path.length - 1], { preserve: true });
  return m && { ...m, how: `horizontal lateral approach via outer point ${bow} m to the side`, role: 'lateral-horizontal', shape: { kind: 'single-arc-then-level-line', outer: M, join_index: 65 } };
}
// 재생 속도 나누기: 곧은 길은 이동 부분만(speed_up_c1_direct.mjs 처럼 손목 돌리기는 그대로), 돌아오는 길은 전체를 같은 비율로. 표시 시간은 0.1초 단위
const DIRECT_MOVE = [0.65, 0.9, 1.2, 1.6], LATERAL = [1.15, 1.45, 1.8, 2.2];
function retimed(m) {
  const p = timeProfile(m.q), T = p.denseT, out = [];
  const variants = m.role === 'direct-fast' && m.shape.kind === 'straight-then-wrist-turn'
    ? DIRECT_MOVE.map((r) => { const join = p.at[m.shape.arrival_index]; return { r, dt: T.map((t, i) => (i <= join ? t * r : T[join] * r + t - T[join])) }; })
    : (m.role === 'direct-turning' ? DIRECT_MOVE.map((r) => r * 1.1) : LATERAL).map((r) => ({ r, dt: T.map((t) => t * r) }));
  for (const { r, dt } of variants) {
    const duration = Math.ceil(dt.at(-1) * 10) / 10, denseTimes = dt.map((t) => (t * duration) / dt.at(-1));
    const mm = measure(m.q, m.common, { preserve: true, denseTimes });
    if (!mm) continue;
    out.push({ ...mm, how: `${m.how}, ${m.shape.arrival_index ? 'move' : 'playback'} time x${r}`, role: m.role, shape: { ...m.shape, ...(m.shape.arrival_index ? { movement_time_scale: r } : { time_scale: r }) }, duration, denseTimes });
  }
  return out;
}
let result = null;
for (const start of starts) {
  const entries = [];
  for (const g of spec.goals.filter((g) => !process.env.GOALS || process.env.GOALS.split(',').includes(g.id))) {
    const shapes = [direct(start, g.pos), direct(start, g.pos, -1), ...[0.3, 0.6, 1].flatMap((f) => [direct(start, g.pos, 1, f), direct(start, g.pos, -1, f)]), ...BOWS.flatMap((b) => OUTER_X.map((ox) => lateral(start, g.pos, b, ox)))].filter(Boolean);
    if (process.env.DEBUG) console.error(g.id, shapes.map((s) => s.role));
    if (!shapes.length || shapes[0].role !== "direct-fast") break;
    const cands = shapes.flatMap(retimed);
    const sets = validSets(cands);
    if (process.env.DEBUG) { console.error(shapes.map((sh) => [sh.how.slice(0, 60), shown({ values: sh.values })])); console.error(cands.map((c) => shown(c)).join(' | ')); const cv = shapes.map(tipCurve); console.error(cv.map((a) => cv.map((b) => Math.round(100 * Math.max(...a.map((p, k) => Math.hypot(p[0] - b[k][0], p[1] - b[k][1], p[2] - b[k][2]))))).join(' ')).join('\n'), 'minApart', minApart(shapes[0])); process.exit(); }
    console.error(g.id, 'shapes', shapes.length, 'candidates', cands.length, 'sets', sets.length, sets[0]?.length);
    if (!sets.length || sets[0].length !== CARDS) break;
    entries.push({ g, cands, sets, end: shapes[0].q.at(-1) });
  }
  if (entries.length === spec.goals.length) { result = { start, entries }; break; }
}
assert.ok(result, 'no shared start with 3-card sets at every goal');
const unit = spec.metrics.join(',');
const pools = result.entries.map(({ g, cands, sets }) => ({ key: `start>${g.id}`, to: g.id, unit, cands, x: cands.map(shown), sets }));
const all = pools.flatMap((p) => p.x);
const sd = [0, 1, 2].map((m) => { const mu = all.reduce((s, x) => s + x[m], 0) / all.length; return Math.sqrt(all.reduce((s, x) => s + (x[m] - mu) ** 2, 0) / all.length) || 1; });
const { pick, passes } = design(pools, sd);
const shownSets = pools.flatMap((p, i) => pick[i].map((s) => p.sets[s].map((j) => p.x[j])));
const ident = identifiability(shownSets, sd);
console.error('unit C1', ident);
const r2 = (v) => +v.toFixed(4);
d.tool = spec.tool; d.views = spec.views; d.cards = CARDS; d.sets = setsOf();
d.start = { pos: S, dir: [0, 0, -1], q: result.start.map(r2) };
d.goals = result.entries.map(({ g, end }) => ({ ...g, dir: [0, 0, -1], q: end }));
d.segments = {};
pools.forEach((p, i) => {
  const used = [...new Set(pick[i].flatMap((s) => p.sets[s]))].sort((a, b) => a - b), id = (j) => `${p.key}:${used.indexOf(j)}`;
  const reasonOf = (j) => { const set = p.sets[pick[i].find((s) => p.sets[s].includes(j))], xs = set.map((k) => p.x[k]);
    return d.metrics.filter((m, mi) => xs.every((x) => (m.better === 'asc' ? p.x[j][mi] <= x[mi] : p.x[j][mi] >= x[mi]))).map((m) => m.key); };
  const card = (j) => { const c = p.cands[j];
    return { id: id(j), how: c.how, q: c.q, t: c.t, common: c.common, ...Object.fromEntries(d.metrics.map((m) => [m.key, shownValue(m, c.values[m.key])])),
      playback_duration_s: c.duration, playback_dense_t: c.denseTimes, nat: c.nat, clearance_all_cm: Number.isFinite(c.clearAll) ? +(c.clearAll * 100).toFixed(2) : null,
      design_role: c.role, route_shape: c.shape, reason: reasonOf(j) }; };
  d.segments[p.key] = { cards: used.map(card), sets: pick[i].map((s) => p.sets[s].map(id)) };
  for (const c of d.segments[p.key].cards) { const f = linkFrames(c.q.at(-1))[6], tip = apply(f, spec.tool.metric_tip); assert.ok(Math.abs(tip[2] - 0.012) < 0.0005, c.id); }
  console.error(p.key, d.segments[p.key].sets.map((s) => s.map((cid) => { const c = d.segments[p.key].cards.find((x) => x.id === cid); return [c.time_s, c.C1_blade_cm, c.C1_tip_approach_cms]; })));
});
const demoGoal = spec.demo[1], demoCard = result.entries.find((e) => e.g.id === demoGoal).cands.find((c) => c.role === 'direct-fast');
d.demo = { from: spec.demo[0], to: spec.demo[1], how: demoCard.how, q: demoCard.q, t: demoCard.t };
d.goalChoiceCount = spec.goalChoiceCount; d.independentGoals = spec.independentGoals;
const { version, hash, spec_hash, design: _old, ...body } = d;
const out = { version: VERSION, hash: createHash('sha256').update(JSON.stringify(body)).digest('hex'), spec_hash: await specHash('C1'), ...body,
  design: { criterion: `D-optimal over the four goals (one analysis unit), zero priors: maximize log det M, M = sum over sets of (1/J) sum_j (x_j - mean)(x_j - mean)^T, x = displayed [${spec.metrics.join(', ')}] (scripts/make_paths.mjs design)`,
    candidates: `per goal: 1 direct + up to ${BOWS.length * OUTER_X.length} lateral shapes (outer point ${BOWS.join('/')} m to the side, x ${OUTER_X.join('/')}); direct move time x${DIRECT_MOVE.join('/')}, lateral playback x${LATERAL.join('/')}`,
    hard: `make_paths validSets: ${CARDS} cards, no displayed dominance or ties, each card best on a different metric, tool-tip curves >= ${MIN_SPATIAL * 100} cm apart`,
    search: `coordinate ascent (${passes} passes)`, sets_per_segment: setsOf(), sd: sd.map((v) => +v.toFixed(3)), ...summary(shownSets), units: { [unit]: { segments: pools.map((p) => p.key), ...ident } } } };
fs.writeFileSync(file, JSON.stringify(out));
writeIndex();
console.log(`wrote public/data/tasks/C1.json: ${pools.length} segments x ${setsOf()} sets, unit C1 ${ident.identifiable ? 'identifiable' : 'NOT identifiable'} (df ${ident.df}, cond ${ident.cond})`);
