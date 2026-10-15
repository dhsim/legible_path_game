import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 배포되는 경로 데이터 검사 (GUIDELINES 7절)
const d = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
const all = [...Object.entries(d.segments), ['practice', d.practice.candidates]];

test('한 후보가 모든 숫자에서 앞서는 구간이 없음 (회의록 규칙)', () => {
  const better = (a, b) => a.time_s <= b.time_s && a.motion_cm <= b.motion_cm && a.clearance_cm >= b.clearance_cm &&
    (a.time_s < b.time_s || a.motion_cm < b.motion_cm || a.clearance_cm > b.clearance_cm);
  const bad = all.filter(([, cs]) => cs.some((a) => cs.every((b) => a === b || better(a, b)))).map(([k]) => k);
  assert.deepEqual(bad, []);
});

test('같은 구간 후보는 같은 점에서 출발해 같은 점에 도착', () => {
  for (const [k, cs] of all) for (const c of cs) {
    assert.deepEqual(c.points[0], cs[0].points[0], `${k} start`);
    assert.deepEqual(c.points.at(-1), cs[0].points.at(-1), `${k} end`);
  }
});

test('방문 순서마다 필요한 구간이 모두 있음', () => {
  const ids = d.goals.map((g) => g.id);
  for (const from of ['start', ...ids]) for (const to of ids) if (from !== to) assert.ok(d.segments[`${from}>${to}`]?.length === 3, `${from}>${to}`);
});
