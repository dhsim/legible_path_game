import { test } from 'node:test';
import assert from 'node:assert/strict';
import metrics from '../tasks/C1/metrics.mjs';
import { METRICS } from '../lib/metrics.js';
import scene, { D, HAND_X, BODY, SHOULDERS, REACH, GRASP_Z, TOOL } from '../tasks/C1/scene.mjs';
import { readFileSync } from 'node:fs';
import { MARGIN, useTask, measure } from '../scripts/make_paths.mjs';
import { shownValue } from '../lib/metrics.js';

// 작업 C1 의 지표 계산과 장면 치수 규칙을 손으로 셀 수 있는 값으로 검사한다
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
const ctx = (o) => ({ t: [], q: [], tip: [], axis: [], moving: [0, 0], sweep: [], spheres: () => [], personPoint: () => null, ...o });

test('C1_blade_cm: 옮기는 동안 칼끝과 사람 겉면 최소 거리(cm), 옮기기 밖은 뺌', () => {
  const personPoint = (p) => [1, p[1], p[2]];   // x = 1 인 벽
  const tip = [[0.95, 0, 0], [0.7, 0, 0], [0.8, 0, 0], [0.6, 0, 0]];
  assert.ok(near(metrics.C1_blade_cm.compute(ctx({ tip, moving: [1, 3], personPoint })), 20));   // 0번(5cm)은 공통 구간
});

test('C1_tip_approach_cms: 칼끝이 가장 가까운 사람 쪽으로 다가가는 속도의 최댓값(cm/s), 멀어지면 0, 옮기기 밖은 뺌', () => {
  const personPoint = (p) => [1, p[1], p[2]];   // x = 1 인 벽
  const t = [0, 1, 2, 3], tip = [[0.5, 0, 0], [0.6, 0, 0], [0.4, 0, 0], [0.7, 0, 0]];   // 다가감 10cm/s, 멀어짐, 다가감 30cm/s
  assert.ok(near(metrics.C1_tip_approach_cms.compute(ctx({ t, tip, moving: [0, 3], personPoint })), 30));
  assert.ok(near(metrics.C1_tip_approach_cms.compute(ctx({ t, tip, moving: [0, 2], personPoint })), 10));   // 마지막 30cm/s 는 옮기기 밖
  assert.ok(near(metrics.C1_tip_approach_cms.compute(ctx({ t, tip, moving: [0, 3], personPoint })), METRICS.approach_cms.compute(ctx({ t, tip, moving: [0, 3], personPoint }))));
});

test('장면: 건네는 곳은 받침과 몸통 중심 사이 가운데이고, 손잡이 가운데가 가까운 어깨에서 팔 편 길이 안', () => {
  for (const g of scene.goals) {
    assert.ok(near(g.pos[0], D / 2) && near(g.pos[0], D - g.pos[0]), g.id);
    const grasp = [g.pos[0], g.pos[1], GRASP_Z];
    assert.ok(Math.min(...SHOULDERS.map((s) => Math.hypot(...s.map((v, i) => v - grasp[i])))) <= REACH, g.id);
  }
});

test('장면: D 는 손 앞 건네는 곳의 칼날 구가 손끝과 MARGIN 이상 떨어지는 가장 작은 5cm 단위', () => {
  const rF = BODY.forearmCirc / (2 * Math.PI), rBlade = Math.max(...TOOL.spheres.slice(-6).map((s) => s[3]));
  const dMin = 2 * (BODY.forearmHand - 2 * rF + rF + rBlade + MARGIN);   // D/2 − (손끝 캡슐 끝 중심까지) − rF − rBlade ≥ MARGIN
  assert.ok(D >= dMin && D - 0.05 < dMin, `D ${D}, minimum ${dMin.toFixed(3)}`);
});

// 저장된 카드 숫자가 지금 지표 정의로 잰 값인지: 저장된 경로를 다시 재서 대조한다(한 묶음, 약 5초). 저장된 관절은 소수 4자리로 반올림돼 있고
// 다시 잴 때 점 줄이기를 한 번 더 하므로 보이는 자리 한 칸까지 차이를 허용한다(측정: 117장 중 115장 같음, 2장은 한 칸 차이)
test('C1.json: 저장된 경로를 다시 재면 카드의 세 숫자와 보이는 자리 한 칸 안에서 같음', () => {
  const d = JSON.parse(readFileSync(new URL('../public/data/tasks/C1.json', import.meta.url), 'utf8')), g = d.segments['start>G3'];
  useTask(scene, metrics);
  for (const id of g.sets[0]) {
    const c = g.cards.find((x) => x.id === id), m = measure(c.q, c.common);
    for (const mt of d.metrics) assert.ok(Math.abs(shownValue(mt, m.values[mt.key]) - c[mt.key]) <= 10 ** -mt.decimals + 1e-9, `${id} ${mt.key}: ${m.values[mt.key]} vs ${c[mt.key]}`);
  }
});
