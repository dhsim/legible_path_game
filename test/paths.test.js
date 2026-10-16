import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARDS, MIN_CARDS } from '../lib/config.js';
import { toolTip, LIMITS } from '../lib/robot.js';

// 배포되는 경로 데이터 검사 (GUIDELINES 7절). 충돌 검사는 경로를 만들 때(scripts/make_paths.mjs) 한다.
const d = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
const goalQ = Object.fromEntries([['start', d.start.q], ...d.goals.map((g) => [g.id, g.q])]);
const all = [...Object.entries(d.segments), ['practice', d.practice.candidates]];
const endsOf = (key) => (key === 'practice' ? [d.practice.from.q, d.practice.to.q] : key.split('>').map((id) => goalQ[id]));

test('방문 순서마다 필요한 구간이 모두 있고, 후보는 MIN_CARDS~CARDS 장(대부분 CARDS 장)', () => {
  const ids = d.goals.map((g) => g.id), ok = (n) => n >= MIN_CARDS && n <= CARDS;
  assert.equal(d.cards, CARDS);
  assert.ok(d.common_cm > 0);   // 화면 안내 문구가 이 값을 씀
  for (const from of ['start', ...ids]) for (const to of ids) if (from !== to) assert.ok(ok(d.segments[`${from}>${to}`]?.length), `${from}>${to}`);
  assert.equal(d.practice.candidates.length, CARDS);   // 연습은 본 게임과 같은 장수로
  const short = Object.values(d.segments).filter((c) => c.length < CARDS).length;
  assert.ok(short <= 15, `${short} segments have fewer than ${CARDS} cards`);
});

test('후보 경로는 출발·도착 자세에서 정확히 시작하고 끝나며, 툴 끝이 목적지에 닿음', () => {
  for (const [key, cs] of all) {
    const [a, b] = endsOf(key);
    for (const c of cs) {
      assert.deepEqual(c.q[0], a, `${c.id} start`);
      assert.deepEqual(c.q[c.q.length - 1], b, `${c.id} end`);
    }
  }
  for (const g of d.goals) assert.ok(toolTip(g.q).every((v, i) => Math.abs(v - g.pos[i]) < 0.001), g.id);
});

test('재생 시각은 0 에서 시작해 늘어나기만 하고, 표시 시간과 같음', () => {
  for (const [, cs] of all) for (const c of cs) {
    assert.equal(c.t.length, c.q.length, c.id);
    assert.equal(c.t[0], 0, c.id);
    assert.ok(c.t.every((v, i) => i === 0 || v >= c.t[i - 1]), c.id);
    assert.ok(Math.abs(c.t[c.t.length - 1] - c.time_s) <= 0.051, c.id);
  }
});

test('관절 한계 안이고, 공통 구간 번호가 경로 안에 있음', () => {
  for (const [, cs] of all) for (const c of cs) {
    assert.ok(c.q.every((q) => q.every((v, i) => Math.abs(v) <= LIMITS[i])), c.id);
    assert.ok(c.common[0] >= 0 && c.common[0] < c.common[1] && c.common[1] < c.q.length, c.id);
  }
});

test('표시 숫자로 한 후보가 다른 후보를 모두 앞서거나 같은 숫자인 경우가 없음(회의록 규칙)', () => {
  const beats = (a, b) => a.time_s <= b.time_s && a.motion_cm <= b.motion_cm && a.clearance_cm >= b.clearance_cm &&
    (a.time_s < b.time_s || a.motion_cm < b.motion_cm || a.clearance_cm > b.clearance_cm);
  const same = (a, b) => a.time_s === b.time_s && a.motion_cm === b.motion_cm && a.clearance_cm === b.clearance_cm;
  const bad = all.filter(([, cs]) => cs.some((a) => cs.some((b) => a !== b && (beats(a, b) || same(a, b))))).map(([k]) => k);
  assert.deepEqual(bad, []);
});

test('전체 구간(공통 구간 포함)에서도 장애물과 1cm 이상 떨어짐', () => {
  for (const [, cs] of all) for (const c of cs) assert.ok(c.clearance_all_cm >= 1 && c.clearance_cm >= c.clearance_all_cm, c.id);
});
