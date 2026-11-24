// 작업 C1(칼 건네기) 데이터 만들기: tasks/C1/scene.mjs 만 읽어 public/data/tasks/C1.json 전체를 만든다(목적지마다 두 카드, 이분 선택).
//   node scripts/build_c1_two_styles.mjs            → C1.json 과 index.json 을 씀
//   node scripts/build_c1_two_styles.mjs --check    → 쓰지 않고 지금 파일과 같은지만 확인(다르면 종료 코드 1)
// 두 카드(설계 값은 scene.mjs twoStyles):
//   direct-fast        출발 → 목적지 직선(칼 수평 유지)으로 도착한 뒤 제자리에서 손목을 180° 돌려 손잡이를 사람 쪽으로
//   lateral-horizontal 사람 몸 옆 바깥 한 점까지 원호 한 번(위로 솟지 않음) 뒤 탁자 높이로 수평 직선 진입
// 시간: 두 카드 모두 계산한 움직임 시간 × slack(올림 0.1초). lateral 은 direct 보다 lateralGapS 이상 길고, 칼끝 접근 최고 속도가 direct 의
// lateralPeakFrac 이하가 되게 늘림. direct 는 옮기는 부분만 directMoveScale 배로 빨리(손목 돌리기 시간은 그대로, playback_dense_t)
// 경로 계산판(scripts/make_paths.mjs VERSION)과 작업 정의 해시(specHash)를 적어 test/tasks.test.js 가 다시 만든 데이터인지 확인한다.
// 예전 일회성 수정 스크립트(place_c1_on_table, speed_up_c1_direct, shift_c1_goals, shift_c1_grid, widen_c1_route, rebuild_c1_balanced,
// set_single_knife_goal)의 결과를 이 스크립트 하나로 합침(2026-11-23, PR #19 리뷰)
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { loadTask } from '../tasks/index.mjs';
import { useTask, ik, check, measure, specHash, writeIndex, VERSION } from './make_paths.mjs';
import { linkFrames, LIMITS, apply } from '../lib/robot.js';
import { METRICS, metricMeta, shownValue } from '../lib/metrics.js';
import { timeProfile } from '../lib/timing.js';

const FILE = new URL('../public/data/tasks/C1.json', import.meta.url);
const { spec, metrics: extra } = await loadTask('C1');
useTask(spec, extra);
const S2 = spec.twoStyles, L = S2.lateral, TM = S2.timing;
const DOWN = spec.start.dir, S = spec.start.pos;
assert.deepEqual(DOWN, [0, 0, -1], 'C1 two-style cards keep the gripper pointing down');

let seed = S2.seed;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (v) => v * v * (3 - 2 * v);
// 툴 끝 위치 p, 그리퍼 아래, 칼 축의 수평 방향 yaw(0 = +x)
function solve(p, yaw, hint) {
  const q = ik(p, DOWN, hint, 250);
  if (!q) return null;
  const f = linkFrames(q)[6], angle = Math.atan2(f[4], f[0]);
  q[5] = wrap(q[5] + wrap(angle - yaw));
  return check(q).ok ? q : null;
}
// 이웃 점과 같은 감김(2π)으로 맞추고, 너무 크게 튀면 실패
function follow(next, q) {
  for (const k of [0, 3, 5]) { const delta = wrap(next[k] - q[k]); if (Math.abs(q[k] + delta) <= LIMITS[k]) next[k] = q[k] + delta; }
  return Math.max(...next.map((v, k) => Math.abs(v - q[k]))) > S2.maxJointStep ? null : next;
}
const starts = [];
for (let i = 0; i < 1500 && starts.length < S2.startCandidates; i++) {
  const q = solve(S, 0, LIMITS.map((v) => (rand() * 2 - 1) * Math.min(v, 2.5)));
  if (q && !starts.some((a) => Math.max(...a.map((v, k) => Math.abs(v - q[k]))) < 0.3)) starts.push(q);
}
assert.ok(starts.length, 'no collision-free start pose');

function route(start, E, kind) {   // kind 0 = direct-fast, 1 = lateral-horizontal
  const sign = E[1] < S[1] ? -1 : 1;
  for (const bow of kind ? L.bows : [0]) {
    const M = [L.outerX, S[1] + sign * bow, E[2]], C = [S[0] - L.ctrlBackX, M[1], S[2] * L.ctrlZFrac + E[2] * (1 - L.ctrlZFrac)];
    const path = [start];
    let q = start, ok = true;
    for (let i = 1; i <= S2.steps && ok; i++) {
      const t = i / S2.steps;
      let p, yaw = 0;
      if (!kind) p = S.map((v, k) => v + (E[k] - v) * ease(t));
      else if (t <= L.join) { const u = ease(t / L.join); p = S.map((v, k) => (1 - u) ** 2 * v + 2 * (1 - u) * u * C[k] + u * u * M[k]); yaw = sign * Math.PI * u; }
      else { const u = ease((t - L.join) / (1 - L.join)); p = M.map((v, k) => v + (E[k] - v) * u); yaw = sign * Math.PI; }
      const next = solve(p, yaw, q);
      q = next && follow(next, q);
      if (q) path.push(q); else ok = false;
    }
    // direct: 도착한 뒤 제자리에서 손목을 돌려 손잡이를 사람 쪽으로(사람 두 팔 사이 빈 곳으로 돎)
    for (let i = 1; !kind && ok && i <= S2.turnSteps; i++) {
      const next = solve(E, -sign * Math.PI * ease(i / S2.turnSteps), q);
      q = next && follow(next, q);
      if (q) path.push(q); else ok = false;
    }
    if (!ok) continue;
    const m = measure(path, [0, path.length - 1], { preserve: true });
    if (m) return { m, outer: kind ? M : null };
  }
  return null;
}
let result = null;
for (const start of starts) {
  const entries = [];
  for (const g of spec.goals) {
    const cards = [0, 1].map((kind) => route(start, g.pos, kind));
    if (cards.some((c) => !c)) break;
    entries.push({ g, cards });
  }
  if (entries.length === spec.goals.length) { result = { start, entries }; break; }
}
assert.ok(result, 'no start pose with both card routes to every goal');

const metricDefs = spec.metrics.map((k) => extra[k] || METRICS[k]);
const shownOf = (values) => Object.fromEntries(metricDefs.map((mt) => [mt.key, shownValue(mt, values[mt.key])]));
const ceil1 = (v) => Math.ceil(v * 10) / 10;
const r4 = (v) => v.map((x) => +x.toFixed(4));
const segments = {};
for (const { g, cards: [direct, lateral] } of result.entries) {
  const T0 = ceil1(direct.m.t.at(-1) * TM.slack);
  // direct: 옮기는 부분만 빨리, 손목 돌리기는 그대로
  const prof = timeProfile(direct.m.q), base = prof.denseT.map((t) => t * T0 / prof.denseT.at(-1));
  const join = prof.at[S2.steps], move = base[join], wrist = base.at(-1) - move;
  const directT = ceil1(move * TM.directMoveScale + wrist), ratio = (directT - wrist) / move;
  const dense = base.map((t, i) => (i <= join ? t * ratio : move * ratio + t - move));
  const dm = measure(direct.m.q, direct.m.common, { preserve: true, denseTimes: dense });
  assert.ok(dm, `${g.id} direct retime`);
  // lateral: 원래 움직임 시간 × slack, direct 보다 lateralGapS 길게, 칼끝 접근 최고 속도가 (direct 의 처음 속도) × lateralPeakFrac 이하
  const fastPeak = direct.m.values.C1_tip_approach_cms * direct.m.t.at(-1) / T0, lm = lateral.m;
  let lateralT = ceil1(Math.max(lm.t.at(-1) * TM.slack, direct.m.t.at(-1) * TM.slack + TM.lateralGapS));
  lateralT = ceil1(Math.max(lateralT, lm.values.C1_tip_approach_cms * lm.t.at(-1) / (fastPeak * TM.lateralPeakFrac)));
  const ls = lateralT / lm.t.at(-1);
  const cards = [
    { id: `start>${g.id}:0`, q: dm.q, t: prof.at.map((i) => dense[i]), common: dm.common, ...shownOf(dm.values), playback_duration_s: directT,
      nat: dm.nat, clearance_all_cm: Number.isFinite(dm.clearAll) ? +(dm.clearAll * 100).toFixed(2) : null, design_role: 'direct-fast',
      route_shape: { kind: 'straight-then-wrist-turn', arrival_index: S2.steps, turn_degrees: 180, movement_time_scale: ratio, wrist_duration_s: wrist },
      reason: ['time_s'], playback_dense_t: dense },
    { id: `start>${g.id}:1`, q: lm.q, t: lm.t.map((t) => t * ls), common: lm.common, ...shownOf({ ...lm.values, time_s: lateralT, C1_tip_approach_cms: lm.values.C1_tip_approach_cms / ls }),
      playback_duration_s: lateralT, nat: lm.nat, clearance_all_cm: Number.isFinite(lm.clearAll) ? +(lm.clearAll * 100).toFixed(2) : null, design_role: 'lateral-horizontal',
      route_shape: { kind: 'single-arc-then-level-line', outer: lateral.outer, join_index: Math.round(S2.steps * L.join) }, reason: ['C1_tip_approach_cms'] },
  ];
  assert.equal(cards[0].time_s, directT);
  segments[`start>${g.id}`] = { cards, sets: [cards.map((c) => c.id)] };
  for (const c of cards) { const tip = apply(linkFrames(c.q.at(-1))[6], spec.tool.metric_tip); assert.ok(Math.abs(tip[2] - g.pos[2]) < 0.0005, `${c.id} ends on the desk`); }
  console.error(g.id, g.name.ko, cards.map((c) => [c.design_role, c.time_s, c.C1_blade_cm, c.C1_tip_approach_cms]));
}
const g3 = segments[`start>${spec.demo[1]}`]?.cards[0];
const body = {
  id: spec.id, robot: 'M0609', cards: 2, sets: 1, common_cm: Math.round((spec.goals[0].approach || 0) * 100),
  name: spec.name, intro: spec.intro, base: spec.base, views: spec.views, tool: spec.tool, obstacles: spec.obstacles, people: spec.people,
  metrics: metricDefs.map(metricMeta),
  start: { pos: S, dir: DOWN, q: r4(result.start) },
  goals: result.entries.map(({ g, cards }) => ({ ...g, q: cards[0].m.q.at(-1) })),   // 손잡이를 사람 쪽으로 돌린 뒤 자세
  segments,
  // 소개 화면: demo 구간(scene.mjs demo)의 direct-fast 카드 움직임
  demo: g3 ? { from: spec.demo[0], to: spec.demo[1], how: 'direct-fast', q: g3.q, t: g3.t, playback_dense_t: g3.playback_dense_t } : null,
  goalChoiceCount: spec.goalChoiceCount, independentGoals: spec.independentGoals,
};
const design = {
  criterion: 'Two styles per goal (binary choice): direct-fast (straight, then in-place wrist turn) versus lateral-horizontal (one arc to an outer point, then a level sideways line); knife horizontal, handle 1.5 mm above the desk.',
  builder: 'scripts/build_c1_two_styles.mjs (reads tasks/C1/scene.mjs twoStyles only)',
};
const out = { version: VERSION, hash: createHash('sha256').update(JSON.stringify(body)).digest('hex'), spec_hash: await specHash('C1'), ...body, design };
const text = JSON.stringify(out);
if (process.argv.includes('--check')) {
  const same = readFileSync(FILE, 'utf8').trimEnd() === text;
  console.log(same ? 'C1.json is up to date' : 'C1.json differs from what tasks/C1/scene.mjs builds');
  process.exitCode = same ? 0 : 1;
} else {
  writeFileSync(FILE, text);
  writeIndex();
  console.log(`wrote public/data/tasks/C1.json (${Object.keys(segments).length} goals x 2 cards, hash ${out.hash.slice(0, 12)})`);
}
