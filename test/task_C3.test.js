import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FOV, inView, outOfViewTime } from '../tasks/C3/metrics.mjs';
import task from '../tasks/C3/metrics.mjs';
import { EYE } from '../tasks/C3/scene.mjs';
import { loadTask } from '../tasks/index.mjs';
import { timeProfile } from '../lib/timing.js';
import { toolTip } from '../lib/robot.js';

// 작업 C3 의 '손님 시야 밖 시간'을 손으로 셀 수 있는 점으로 검사한다. 눈은 원점, 정면은 −y(장면의 손님과 같은 방향)
const eye = [0, 0, 0], facing = [0, -1, 0], deg = Math.PI / 180;
// 정면에서 옆으로 a°, 수평에서 위로 e° 인 방향의 1m 앞 점
const at = (a, e) => [Math.sin(a * deg) * Math.cos(e * deg), -Math.cos(a * deg) * Math.cos(e * deg), Math.sin(e * deg)];

test('범위: 좌우 35°, 수평에서 위 25°·아래 35°(정상 시선 수평 아래 15° 에서 위 40°·아래 20°)', () => {
  assert.deepEqual(FOV, { side: 35, up: 25, down: 35 });
  assert.equal(inView(at(0, -15), eye, facing), true);    // 정상 시선
  assert.equal(inView(at(34, 0), eye, facing), true);
  assert.equal(inView(at(-34, 0), eye, facing), true);    // 왼쪽·오른쪽 같음
  assert.equal(inView(at(36, 0), eye, facing), false);
  assert.equal(inView(at(0, 24), eye, facing), true);
  assert.equal(inView(at(0, 26), eye, facing), false);
  assert.equal(inView(at(0, -34), eye, facing), true);
  assert.equal(inView(at(0, -36), eye, facing), false);
  assert.equal(inView([0, 1, 0], eye, facing), false);     // 뒤
  assert.equal(inView([0, 0, -1], eye, facing), false);    // 바로 아래
});

test('옮기는 구간에서 범위 밖 구간의 시간만 더하고(구간 가운데 점으로 판정), 공통 구간은 뺀다', () => {
  // A = 정상 시선(안), B = 옆 60°(밖), C = 옆 80°(밖). A-B 가운데 점은 옆 30.6°·아래 8.6° 라 안, A-C 가운데 점은 옆 40.8° 라 밖
  const A = at(0, -15), B = at(60, 0), C = at(80, 0);
  const tip = [A, A, B, B, A, C], t = [0, 0.5, 1.5, 2.0, 2.4, 3.0];
  const near = (a, b) => Math.abs(a - b) < 1e-12;
  assert.ok(near(outOfViewTime({ t, tip, moving: [0, 4] }, eye, facing), 0.5));   // B 에 머문 2-3 구간 0.5초만(A-B, B-A 구간은 가운데 점이 안)
  assert.ok(near(outOfViewTime({ t, tip, moving: [0, 5] }, eye, facing), 1.1));   // A-C 구간 0.6초 더함
  assert.ok(near(outOfViewTime({ t, tip, moving: [2, 3] }, eye, facing), 0.5));
  assert.equal(outOfViewTime({ t, tip, moving: [0, 1] }, eye, facing), 0);        // 시선 위에만 있음
  assert.equal(outOfViewTime({ t, tip, moving: [3, 3] }, eye, facing), 0);        // 옮기기 밖(공통 구간)은 세지 않음
});

test('지표 모양: 첫 글자 작업 id, 보이는 자리와 minDiff, 작을수록 좋음', () => {
  const m = task.C3_out_of_view_s;
  assert.equal(m.key, 'C3_out_of_view_s');
  assert.equal(m.better, 'asc');
  assert.equal(m.preferRange, 0.1);   // 묶음 안에서 보이는 만큼은 다른 묶음을 먼저 씀(접시↔머그 묶음이 모두 0.0초가 되던 것을 막음)
  assert.ok(m.minDiff >= 10 ** -m.decimals - 1e-12);
  // 장면의 손님 눈과 방향으로도 계산된다(정면 아래 툴 끝은 범위 안)
  assert.equal(m.compute({ t: [0, 1], tip: [[0.515, -0.3, 0.3], [0.515, -0.3, 0.3]], moving: [0, 1] }), 0);
});

test('시야 경계각 0.01° 안쪽은 범위 안, 0.01° 바깥은 밖', () => {
  for (const [a, e] of [[35, 0], [-35, 0], [0, 25], [0, -35]]) {
    const inner = (v) => v - Math.sign(v) * 0.01, outer = (v) => v + Math.sign(v) * 0.01;
    assert.equal(inView(at(inner(a), inner(e)), eye, facing), true, `${a},${e} inner`);
    assert.equal(inView(at(outer(a), outer(e)), eye, facing), false, `${a},${e} outer`);
  }
});

test('사람 모형이 ANSUR II 치수와 맞음(위팔: 견봉→팔꿈치 아래 점, 아래팔+손 길이, 어깨 너비, 눈·정수리 높이), 아래팔은 테이블 위', async () => {
  const { spec } = await loadTask('C3');
  const [torso, shoulders, , head, rUpper, rFore, , lFore] = spec.people[0].parts;
  const seatZ = 0.45 - 0.74, near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
  const elbowBottom = [rUpper.b[0], rUpper.b[1], rUpper.b[2] - rFore.r];   // 아래팔 캡슐 바닥(팔꿈치 아래 점)
  assert.ok(near(Math.hypot(...rUpper.a.map((v, i) => v - elbowBottom[i])), 0.3485));     // shoulderelbowlength
  assert.ok(near(Math.hypot(...rFore.a.map((v, i) => v - rFore.b[i])) + 2 * rFore.r, 0.459));   // forearmhandlength
  assert.ok(near(rFore.a[2] - rFore.r, 0) && near(lFore.a[2] - lFore.r, 0));             // 테이블 윗면에 얹힘
  assert.ok(near(shoulders.b[0] - shoulders.a[0], 0.39));                                // biacromialbreadth
  assert.ok(near(shoulders.a[2] - seatZ, 0.5835));                                       // 앉은 견봉 높이
  assert.ok(near(EYE[2] - seatZ, 0.776) && near(head.c[2] + head.r - seatZ, 0.8875));   // 앉은 눈높이, 앉은 키
  assert.ok(near(torso.a[1] - torso.r, 0.375));                                          // 몸통 앞면 = 테이블 끝
  assert.ok(lFore.a[0] + lFore.r <= 0.89 + 1e-9);                                        // 왼 아래팔이 테이블 안
  const glass = spec.obstacles.rods.find((o) => o.kind === 'glass');
  assert.ok(near(rFore.b[0] - glass.a[0] - rFore.r - glass.r, 0.015) && near(glass.a[1], rFore.b[1]));   // 잔은 오른손 끝 옆, 1.5cm 띄움
});

test('데이터 파일의 시야 밖 시간 = 저장된 경로를 화면과 같은 시간 배분으로 다시 잰 값(보이는 자리)', () => {
  const d = JSON.parse(readFileSync(new URL('../public/data/tasks/C3.json', import.meta.url), 'utf8'));
  const cards = Object.values(d.segments).flatMap((g) => g.cards);
  assert.ok(cards.length > 0);
  for (const c of cards) {
    const { dense, denseT, at: idx } = timeProfile(c.q);
    const v = outOfViewTime({ t: denseT, tip: dense.map((q) => toolTip(q, d.tool.tcp)), moving: [idx[c.common[0]], idx[c.common[1]]] });
    assert.equal(Math.round(v * 10) / 10, c.C3_out_of_view_s, c.id);
  }
});
