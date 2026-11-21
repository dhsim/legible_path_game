import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import metrics, { peakHorizontalAcc } from '../tasks/C2/metrics.mjs';
import { CUP } from '../tasks/C2/scene.mjs';
import { loadTask } from '../tasks/index.mjs';
import { useTask, endpoint, check, ik } from '../scripts/make_paths.mjs';
import { METRICS, shownValue } from '../lib/metrics.js';
import { timeProfile } from '../lib/timing.js';
import { linkFrames, apply } from '../lib/robot.js';

// 작업 C2 전용 지표(컵 가운데의 수평 가속도 최댓값)를 손으로 셀 수 있는 작은 경로로 검사한다. ctx 모양은 lib/metrics.js 맨 위
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
const DOWN = [0, 0, -1];
const ctx = (o) => ({ t: [], q: [], tip: [], axis: [], moving: [0, 0], sweep: [], spheres: () => [], personPoint: () => null, ...o });
// 시각 t 에서 위치 p(t) 인 툴 끝(툴 축은 연직 아래로 고정)을 n 점으로
const path = (p, n, dt) => {
  const t = Array.from({ length: n }, (_, i) => i * dt);
  return { t, tip: t.map(p), axis: t.map(() => DOWN) };
};

test('C2_acc: 수평으로 등가속(2 m/s²)하면 2, 수직 가속은 세지 않음', () => {
  const horiz = path((t) => [0.5 * 2 * t * t, 0, 0.2], 11, 0.05);
  assert.ok(near(peakHorizontalAcc(ctx({ ...horiz, moving: [0, 10] })), 2, 1e-9));
  const vert = path((t) => [0, 0, 0.5 * 5 * t * t], 11, 0.05);
  assert.ok(near(peakHorizontalAcc(ctx({ ...vert, moving: [0, 10] })), 0, 1e-9));
  // x 3 m/s², y 4 m/s² 이면 수평 크기 5
  const diag = path((t) => [1.5 * t * t, 2 * t * t, 0], 11, 0.05);
  assert.ok(near(peakHorizontalAcc(ctx({ ...diag, moving: [0, 10] })), 5, 1e-9));
});

test('C2_acc: 시간 간격이 고르지 않아도 중앙 차분이 맞음, 등속이면 0', () => {
  const t = [0, 0.1, 0.15, 0.3, 0.32];
  assert.ok(near(peakHorizontalAcc(ctx({ t, tip: t.map((s) => [s * s, 0, 0]), axis: t.map(() => DOWN), moving: [0, 4] })), 2, 1e-9));
  assert.ok(near(peakHorizontalAcc(ctx({ t, tip: t.map((s) => [0.7 * s, -0.2 * s, 0]), axis: t.map(() => DOWN), moving: [0, 4] })), 0, 1e-9));
});

test('C2_acc: 옮기기 구간(moving) 밖의 가속은 뺌', () => {
  // 0~2번 점은 수평 가속, 2번 뒤로는 등속. 옮기기를 [3, 5] 로 두면 0
  const t = [0, 0.1, 0.2, 0.3, 0.4, 0.5], x = [0, 0.01, 0.04, 0.07, 0.10, 0.13];
  const c = { t, tip: x.map((v) => [v, 0, 0]), axis: t.map(() => DOWN) };
  assert.ok(peakHorizontalAcc(ctx({ ...c, moving: [0, 5] })) > 1);
  assert.ok(near(peakHorizontalAcc(ctx({ ...c, moving: [2, 5] })), 0, 1e-9));
});

test('C2_acc: 옮기기 구간 바로 밖에서 속도가 바뀌어도 세지 않음(세 점이 모두 구간 안인 점만)', () => {
  // 0→1 은 0.5 m/s, 1 부터 등속 0.1 m/s. 옮기기 [1, 4] 이면 1번 점의 속도 변화(구간 밖 0번 점을 써야 보임)는 빼고 0
  const t = [0, 0.1, 0.2, 0.3, 0.4], x = [0, 0.05, 0.06, 0.07, 0.08];
  const c = { t, tip: x.map((v) => [v, 0, 0]), axis: t.map(() => DOWN) };
  assert.ok(peakHorizontalAcc(ctx({ ...c, moving: [0, 4] })) > 1);
  assert.ok(near(peakHorizontalAcc(ctx({ ...c, moving: [1, 4] })), 0, 1e-9));
});

test('C2_acc: 컵이 기울어져 있어도 세계 좌표의 수평 가속도를 잼(기울기는 tilt_deg 가 따로 보여 줌)', () => {
  // 컵 축이 30° 기운 채 고정, 툴 끝이 x 로 2 m/s² 등가속 → 컵 가운데도 같은 가속 → 2 (컵 기준 옆 성분 2·cos30° 가 아님)
  const r = 30 * Math.PI / 180, tilted = [Math.sin(r), 0, -Math.cos(r)], n = 11, t = Array.from({ length: n }, (_, i) => i * 0.05);
  assert.ok(near(peakHorizontalAcc(ctx({ t, tip: t.map((s) => [s * s, 0, 0.2]), axis: t.map(() => tilted), moving: [0, n - 1] })), 2, 1e-9));
});

test('C2_acc: 재는 점은 컵 가운데(툴 끝에서 툴 축을 거슬러 컵 높이 절반): 툴 끝이 멈춰도 컵이 기울며 돌면 잼', () => {
  // 툴 끝은 원점에 고정, 툴 축이 x-z 면에서 각속도 w 로 돌면 컵 가운데 x = −(h/2)·sin(wt) → 수평 가속 크기 (h/2)·w²·|sin(wt)|, wt = π/2 에서 최대 (h/2)·w².
  // 재는 점이 툴 끝이면 0, 컵 윗면이면 2배라 위치가 틀리면 실패한다
  const w = 2, n = 1001, dt = 0.001, t = Array.from({ length: n }, (_, i) => i * dt);
  const axis = t.map((s) => [Math.sin(w * s), 0, -Math.cos(w * s)]);
  const a = peakHorizontalAcc(ctx({ t, tip: t.map(() => [0, 0, 0]), axis, moving: [0, n - 1] }));
  assert.ok(near(a, (CUP.h / 2) * w * w, 1e-4), String(a));
});

test('C2_acc: 지표 모양(이름, 좋은 방향, 보이는 자리, minDiff 는 보이는 단위 이상)', () => {
  const m = metrics.C2_acc;
  assert.equal(m.key, 'C2_acc');
  assert.equal(m.better, 'asc');
  assert.equal(m.compute, peakHorizontalAcc);
  assert.ok(m.minDiff >= 10 ** -m.decimals - 1e-12);
});

// ---- 장면 측정값(tasks/C2/scene.mjs 의 '측정' 주석을 다시 잼) ----
const { spec, metrics: extra } = await loadTask('C2');
const cm = (v) => Math.round(v * 1000) / 10;   // m → cm, 소수 한 자리
// 목적지 자세: make_paths 가 쓰는 것과 같은 풀이(poseFor 의 첫 시작 자세)로 장애물·사람까지 최소 거리
const goalCheck = (g) => { const q = ik(g.pos, g.dir, [Math.atan2(g.pos[1], g.pos[0]), 0.3, 1.2, 0, 0.6, 0]); assert.ok(q, g.id); return check(q); };

test('[C2] 목적지·출발 자세의 여유(scene.mjs 주석 값): 머신 3.1, 건조대 3.2, 자리 앞 사람 8.3·15.3cm, 출발 21·29cm', () => {
  useTask(spec, extra);
  const at = Object.fromEntries([['start', spec.start], ...spec.goals.map((g) => [g.id, g])].map(([id, g]) => [id, check(endpoint(g, id).q)]));
  assert.equal(cm(at.coffee.clear), 3.1);
  assert.equal(cm(at.rack.clear), 3.2);
  assert.equal(cm(at.seatR.person), 8.3);
  assert.equal(cm(at.seatL.person), 15.3);
  assert.equal(cm(Math.min(at.seatL.clear, at.seatR.clear)), 11.8);
  assert.equal(Math.round(at.start.clear * 100), 21);
  assert.equal(Math.round(at.start.person * 100), 29);
});

test('[C2] 배치를 바꾸면 목적지 자세가 여유 3cm 를 못 넘음(scene.mjs 주석): 머신 앞면 0.08 이면 −1.9cm, 쟁반을 0.30 에 두면 건조대 자세 0.7cm', () => {
  const moved = (f) => { const s = JSON.parse(JSON.stringify(spec)); f(s); useTask(s, extra); return s; };
  const m = moved((s) => s.obstacles.boxes.filter((b) => b.kind === 'machine').forEach((b) => { b.min[1] -= 0.05; b.max[1] -= 0.05; }));
  assert.equal(cm(goalCheck(m.goals.find((g) => g.id === 'coffee')).clear), -1.9);
  const t = moved((s) => s.obstacles.rods.filter((o) => o.kind === 'tray').forEach((o) => { o.a[0] -= 0.12; o.b[0] -= 0.12; }));
  assert.equal(cm(goalCheck(t.goals.find((g) => g.id === 'rack')).clear), 0.7);
  useTask(spec, extra);
});

// ---- 저장된 카드 숫자를 경로에서 다시 잼(make_paths measure 와 같은 계산: 저장 점 → timeProfile 조밀한 점 → 지표) ----
test('[C2] 저장된 카드의 tilt_deg, C2_acc 가 그 카드의 관절 경로로 다시 잰 값과 같음', () => {
  const d = JSON.parse(readFileSync(new URL('../public/data/tasks/C2.json', import.meta.url), 'utf8'));
  const cards = Object.values(d.segments).flatMap((s) => s.cards);
  assert.ok(cards.length >= 100, `${cards.length} cards`);
  const bad = [];
  for (const c of cards) {
    const { dense, denseT, at } = timeProfile(c.q), F = dense.map((q) => linkFrames(q)[6]);
    const cx = ctx({ t: denseT, q: dense, tip: F.map((f) => apply(f, [0, 0, d.tool.tcp])), axis: F.map((f) => [f[2], f[6], f[10]]), moving: [at[c.common[0]], at[c.common[1]]] });
    const tilt = shownValue(METRICS.tilt_deg, METRICS.tilt_deg.compute(cx)), acc = shownValue(metrics.C2_acc, peakHorizontalAcc(cx));
    if (tilt !== c.tilt_deg || acc !== c.C2_acc) bad.push(`${c.id}: ${tilt}/${c.tilt_deg} ${acc}/${c.C2_acc}`);
  }
  assert.deepEqual(bad, []);
});
