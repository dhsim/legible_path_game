import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CARDS, MIN_CARDS } from '../lib/config.js';
import { toolTip, LIMITS } from '../lib/robot.js';

// 배포되는 경로 데이터 검사 (GUIDELINES 7절). 충돌 검사는 경로를 만들 때(scripts/make_paths.mjs) 한다.
const d = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
const goalQ = Object.fromEntries([['start', d.start.q], ...d.goals.map((g) => [g.id, g.q])]);
const all = [...Object.entries(d.segments).map(([k, e]) => [k, e.cards]), ['practice', d.practice.cards]];
// 카드 묶음(버전)마다 실제로 함께 보여 주는 카드들
const sets = [...Object.entries(d.segments), ['practice', d.practice]].flatMap(([k, e]) => e.sets.map((ids) => [k, ids.map((id) => e.cards.find((c) => c.id === id))]));
const endsOf = (key) => (key === 'practice' ? [d.practice.from.q, d.practice.to.q] : key.split('>').map((id) => goalQ[id]));

test('방문 순서마다 필요한 구간이 모두 있고, 카드 묶음은 MIN_CARDS~CARDS 장(대부분 CARDS 장)이며 묶음의 카드가 모두 있음', () => {
  const ids = d.goals.map((g) => g.id), ok = (n) => n >= MIN_CARDS && n <= CARDS;
  assert.equal(d.cards, CARDS);
  assert.ok(d.common_cm > 0);   // 화면 안내 문구가 이 값을 씀
  for (const from of ['start', ...ids]) for (const to of ids) if (from !== to) {
    const e = d.segments[`${from}>${to}`];
    assert.ok(e && e.sets.length >= 1 && e.sets.every((s) => ok(s.length)), `${from}>${to}`);
  }
  for (const [k, cs] of sets) assert.ok(cs.every(Boolean), `${k} set refers to a missing card`);
  assert.equal(d.practice.sets.length, 1);
  assert.equal(d.practice.sets[0].length, CARDS);   // 연습은 본 게임과 같은 장수로
  const short = sets.filter(([k, cs]) => k !== 'practice' && cs.length < CARDS).length;
  assert.ok(short <= 15, `${short} sets have fewer than ${CARDS} cards`);
});

test('해시가 데이터 내용과 맞음(응답의 data_hash 와 서버 데이터 대조에 씀)', () => {
  const { start, goals, obstacles, segments, practice, common_cm } = d;
  assert.equal(d.hash, createHash('sha256').update(JSON.stringify({ start, goals, obstacles, segments, practice, common_cm })).digest('hex'));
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
  const bad = sets.filter(([, cs]) => cs.some((a) => cs.some((b) => a !== b && (beats(a, b) || same(a, b))))).map(([k]) => k);
  assert.deepEqual(bad, []);
});

test('전체 구간(공통 구간 포함)에서도 장애물과 1cm 이상 떨어짐', () => {
  for (const [, cs] of all) for (const c of cs) assert.ok(c.clearance_all_cm >= 1 && c.clearance_cm >= c.clearance_all_cm, c.id);
});
