import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pauseButton, PLAYBACK_STATES } from '../lib/playback.js';

test('일시정지 버튼은 참가자가 시작한 재생(playing)과 일시정지 중(paused)에만 보임', () => {
  assert.deepEqual(pauseButton('idle'), { visible: false, paused: false });
  assert.deepEqual(pauseButton('auto'), { visible: false, paused: false });   // 소개의 반복 시연, 결과 화면의 첫 재생
  assert.deepEqual(pauseButton('playing'), { visible: true, paused: false });
  assert.deepEqual(pauseButton('paused'), { visible: true, paused: true });
  assert.deepEqual(PLAYBACK_STATES.filter((s) => pauseButton(s).visible), ['playing', 'paused']);
  assert.throws(() => pauseButton('loading'), /unknown playback state/);
});

// 화면 연결(브라우저 없이 소스로 확인): 자동 재생은 pausable=false 로 시작하고, scene.js 는 그 재생을 'auto' 로 알림
test('작업 소개의 반복 시연과 결과 화면의 첫 재생은 일시정지할 수 없는 자동 재생', () => {
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const scene = fs.readFileSync(new URL('../src/scene.js', import.meta.url), 'utf8');
  // 1.4(로컬 재설계): 작업 소개는 반복 시연 대신 출발·도착 표시만 한다. 시연을 다시 넣으면 자동 재생(pausable=false)이어야 함
  if (/v\.play\(demo\b/.test(main)) assert.match(main, /v\.play\(demo, [^\n]*, 1, false\)/);
  else assert.match(main, /v\.showEndpoints\(demo\.q\[0\]/);
  assert.match(main, /replay\(S\.tasks\[S\.tasks\.length - 1\], true\)/);
  assert.match(main, /REPLAY_SPEED, !auto\)/);
  assert.match(scene, /pausable \? 'playing' : 'auto'/);
  assert.match(scene, /if \(!current\?\.pausable\) return false/);
});
