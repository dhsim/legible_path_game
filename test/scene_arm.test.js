import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArm } from '../src/scene.js';
import { linkFrames } from '../lib/robot.js';

// 화면의 팔 관절 계층(three.js)과 계산용 순기구학(lib/robot.js)이 같은 자세를 만드는지: 화면에 보이는 팔과 숫자를 잰 팔이 같아야 함
test('화면 팔 계층과 순기구학의 링크 좌표계가 일치', () => {
  const arm = buildArm();
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let n = 0; n < 50; n++) {
    const q = [0, 0, 0, 0, 0, 0].map(() => rnd() * 2.5);
    arm.setPose(q); arm.links[0].updateMatrixWorld(true);
    const F = linkFrames(q);
    for (let k = 1; k <= 6; k++) {
      const e = arm.links[k].matrixWorld.elements;   // 열 우선
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) assert.ok(Math.abs(e[c * 4 + r] - F[k][r * 4 + c]) < 1e-9, `link ${k} [${r},${c}]`);
    }
  }
});
