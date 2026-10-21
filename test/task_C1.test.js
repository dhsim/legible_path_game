import { test } from 'node:test';
import assert from 'node:assert/strict';
import metrics, { segSeg, hitsPerson, rayEnd, RAY_MAX } from '../tasks/C1/metrics.mjs';
import scene, { D, HAND_X, BODY, SHOULDERS, REACH, GRASP_Z, TOOL } from '../tasks/C1/scene.mjs';
import { readFileSync } from 'node:fs';
import { MARGIN, useTask, measure } from '../scripts/make_paths.mjs';
import { shownValue } from '../lib/metrics.js';

// 작업 C1 의 지표 계산과 장면 치수 규칙을 손으로 셀 수 있는 값으로 검사한다
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
const ctx = (o) => ({ t: [], q: [], tip: [], axis: [], moving: [0, 0], sweep: [], spheres: () => [], personPoint: () => null, ...o });

test('segSeg: 두 선분 사이 최소 거리(안쪽 교차, 끝점, 평행, 점)', () => {
  assert.ok(near(segSeg([-1, 0, 0], [1, 0, 0], [0, -1, 2], [0, 1, 2]), 2));          // 엇갈린 수직 선분: 가운데끼리 2
  assert.ok(near(segSeg([0, 0, 0], [1, 0, 0], [3, 0, 4], [3, 1, 4]), Math.hypot(2, 4)));   // 가장 가까운 곳이 끝점 (1,0,0)–(3,0,4)
  assert.ok(near(segSeg([0, 0, 0], [1, 0, 0], [0.5, 3, 0], [2, 3, 0]), 3));             // 평행: 겹치는 구간에서 3
  assert.ok(near(segSeg([0, 0, 0], [0, 0, 1], [2, 0, 0.5], [2, 0, 0.5]), 2));           // 점(길이 0 선분)
});

test('rayEnd: 탁자(z=0, base.surface 안)에 막히면 그 점에서, 아니면 RAY_MAX 에서 끝남', () => {
  assert.deepEqual(rayEnd([0.2, 0, 0.5], [0, 0, -1], [1, 1]), [0.2, 0, 0]);              // 아래로: 탁자 윗면에서 끝
  assert.deepEqual(rayEnd([0.2, 0, 0.5], [0, 0, 1], [1, 1]), [0.2, 0, 0.5 + RAY_MAX]);   // 위로: 막히지 않음
  assert.deepEqual(rayEnd([0.9, 0, 0.5], [0, 0, -1], [1, 1]), [0.9, 0, 0.5 - RAY_MAX]);  // 탁자 밖(|x| > 0.5)으로 내려가면 막히지 않음
});

test('hitsPerson: 반직선이 사람 모형 겉면에 닿을 때만, 탁자에 가린 부분은 빼고', () => {
  const ball = [{ c: [1, 0, 0.5], r: 0.1 }], surf = [1, 1];
  assert.equal(hitsPerson([0, 0, 0.5], [1, 0, 0], ball, surf), true);                    // 똑바로 향함
  assert.equal(hitsPerson([0, 0, 0.5], [-1, 0, 0], ball, surf), false);                  // 반대쪽(반직선은 뒤로 가지 않음)
  const a = Math.atan2(0.09, 1), b = Math.atan2(0.11, 1);                               // 공 가장자리(반지름 0.1)를 스치는 각도 안팎
  assert.equal(hitsPerson([0, 0, 0.5], [Math.cos(a), Math.sin(a), 0], ball, surf), true);
  assert.equal(hitsPerson([0, 0, 0.5], [Math.cos(b), Math.sin(b), 0], ball, surf), false);
  const lap = [{ c: [0.3, 0, -0.2], r: 0.05 }];                                          // 탁자 아래 부품
  assert.equal(hitsPerson([0.3, 0, 0.3], [0, 0, -1], lap, surf), false);                 // 탁자에 가려 안 닿음
  assert.equal(hitsPerson([0.3, 0, 0.3], [0, 0, -1], lap, [0.4, 0.4]), true);            // 탁자가 거기까지 없으면 닿음
});

test('C1_blade_cm: 옮기는 동안 칼끝과 사람 겉면 최소 거리(cm), 옮기기 밖은 뺌', () => {
  const personPoint = (p) => [1, p[1], p[2]];   // x = 1 인 벽
  const tip = [[0.95, 0, 0], [0.7, 0, 0], [0.8, 0, 0], [0.6, 0, 0]];
  assert.ok(near(metrics.C1_blade_cm.compute(ctx({ tip, moving: [1, 3], personPoint })), 20));   // 0번(5cm)은 공통 구간
});

test('C1_aimed_s: 칼끝 반직선이 사람에 닿는 시간을 사다리꼴로 더함, 옮기기 밖은 뺌', () => {
  const at = [1, 0, 0], away = [-1, 0, 0], tip = Array(5).fill([0.2, 0, 0.3]);   // 기본 장면의 사람(x 0.78~1.02)을 +x 로 향하면 닿음
  assert.equal(hitsPerson(tip[0], at), true);
  assert.equal(hitsPerson(tip[0], away), false);
  const t = [0, 0.5, 1.0, 1.5, 2.0], axis = [at, at, away, at, at];
  // 구간 [0,0.5] 둘 다 닿음 0.5 + [0.5,1] 반 0.25 + [1,1.5] 반 0.25 + [1.5,2] 0.5 = 1.5
  assert.ok(near(metrics.C1_aimed_s.compute(ctx({ t, tip, axis, moving: [0, 4] })), 1.5));
  assert.ok(near(metrics.C1_aimed_s.compute(ctx({ t, tip, axis, moving: [3, 4] })), 0.5));
  // 툴이 아래를 보며 탁자 위에 있으면(건넬 때 자세) 탁자에 막혀 0
  assert.equal(metrics.C1_aimed_s.compute(ctx({ t: [0, 1], tip: [[HAND_X, 0, 0.13], [HAND_X, 0.1, 0.13]], axis: [[0, 0, -1], [0, 0, -1]], moving: [0, 1] })), 0);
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
