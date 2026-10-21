import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CARDS, MIN_CARDS } from '../lib/config.js';
import { toolTip, LIMITS } from '../lib/robot.js';
import { tipCurve, goalSpec, MIN_SPATIAL, MIN_CLEAR_RANGE, PRACTICE_TIME_RANGE } from '../scripts/make_paths.mjs';

// 배포되는 경로 데이터 검사 (GUIDELINES 7절). 충돌 검사는 경로를 만들 때(scripts/make_paths.mjs) 한다.
const d = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
const goalQ = Object.fromEntries([['start', d.start.q], ...d.goals.map((g) => [g.id, g.q])]);
const groups = [...Object.entries(d.segments), ['practice', d.practice]];   // [구간, { cards, sets }]
const allCards = groups.flatMap(([key, g]) => g.cards.map((c) => [key, c]));
const allSets = groups.flatMap(([key, g]) => g.sets.map((s) => [key, s.map((id) => g.cards.find((c) => c.id === id))]));
const endsOf = (key) => (key === 'practice' ? [d.practice.from.q, d.practice.to.q] : key.split('>').map((id) => goalQ[id]));
const span = (cs, k) => Math.max(...cs.map((c) => c[k])) - Math.min(...cs.map((c) => c[k]));

test('hash 는 장면·구간·연습 내용의 sha256 과 같음(응답에 저장해 어떤 데이터를 봤는지 대조)', () => {
  const { start, goals, obstacles, segments, practice, common_cm } = d;
  assert.equal(d.hash, createHash('sha256').update(JSON.stringify({ start, goals, obstacles, segments, practice, common_cm })).digest('hex'));
});

test('방문 순서마다 필요한 구간이 모두 있고, 구간마다 1~sets 판의 서로 다른 묶음(MIN_CARDS~CARDS 장, 대부분 CARDS 장)', () => {
  const ids = d.goals.map((g) => g.id);
  assert.deepEqual(ids, goalSpec.map((g) => g.id));   // 목록이 비어 아래 검사가 공허하게 통과하지 않게, 경로 계산의 목적지 목록과 대조
  assert.equal(Object.keys(d.segments).length, ids.length * ids.length);   // 출발 위치에서 ids.length 개 + 목적지끼리 방향별
  assert.equal(d.cards, CARDS);
  assert.ok(Number.isInteger(d.sets) && d.sets >= 1);
  assert.ok(d.common_cm > 0);   // 화면 안내 문구가 이 값을 씀
  for (const from of ['start', ...ids]) for (const to of ids) if (from !== to) assert.ok(d.segments[`${from}>${to}`]?.sets.length >= 1, `${from}>${to}`);
  for (const [key, g] of groups) {
    const cardIds = g.cards.map((c) => c.id);
    assert.equal(new Set(cardIds).size, cardIds.length, `${key} duplicate card ids`);
    assert.ok(g.sets.length >= 1 && g.sets.length <= d.sets, key);
    assert.equal(new Set(g.sets.map((s) => [...s].sort().join())).size, g.sets.length, `${key} identical sets`);
    for (const s of g.sets) assert.ok(s.length >= MIN_CARDS && s.length <= CARDS && new Set(s).size === s.length && s.every((id) => cardIds.includes(id)), key);
    assert.ok(cardIds.every((id) => g.sets.some((s) => s.includes(id))), `${key} has a card in no set`);
  }
  assert.equal(new Set(allCards.map(([, c]) => c.id)).size, allCards.length);   // 응답에는 카드 id 만 저장하므로 전체에서 겹치지 않아야 함
  assert.ok(d.practice.sets.length === 1 && d.practice.sets[0].length === CARDS);   // 연습은 본 게임과 같은 장수로 한 판
  const short = allSets.filter(([, s]) => s.length < CARDS).length;
  assert.ok(short <= 15, `${short} sets have fewer than ${CARDS} cards`);
});

test('후보 경로는 출발·도착 자세에서 정확히 시작하고 끝나며, 툴 끝이 목적지에 닿음', () => {
  for (const [key, c] of allCards) {
    const [a, b] = endsOf(key);
    assert.deepEqual(c.q[0], a, `${c.id} start`);
    assert.deepEqual(c.q[c.q.length - 1], b, `${c.id} end`);
  }
  for (const g of d.goals) assert.ok(toolTip(g.q).every((v, i) => Math.abs(v - g.pos[i]) < 0.001), g.id);
});

test('재생 시각은 0 에서 시작해 늘어나기만 하고, 표시 시간과 같음', () => {
  for (const [, c] of allCards) {
    assert.equal(c.t.length, c.q.length, c.id);
    assert.equal(c.t[0], 0, c.id);
    assert.ok(c.t.every((v, i) => i === 0 || v >= c.t[i - 1]), c.id);
    assert.ok(Math.abs(c.t[c.t.length - 1] - c.time_s) <= 0.051, c.id);
  }
});

test('관절 한계 안이고, 공통 구간 번호가 경로 안에 있고, 세 숫자가 모두 있음(화면의 확인 문제와 서버 검사가 이 값으로 정답을 계산)', () => {
  for (const [, c] of allCards) {
    assert.ok(['time_s', 'motion_cm', 'clearance_cm'].every((k) => Number.isFinite(c[k])), c.id);
    assert.ok(c.q.every((q) => q.every((v, i) => Math.abs(v) <= LIMITS[i])), c.id);
    assert.ok(c.common[0] >= 0 && c.common[0] < c.common[1] && c.common[1] < c.q.length, c.id);
  }
});

test('한 묶음 안에서 표시 숫자로 한 카드가 다른 카드를 앞서거나 같은 숫자인 경우가 없고(회의록 규칙), 툴 경로가 눈에 띄게 다름', () => {
  const beats = (a, b) => a.time_s <= b.time_s && a.motion_cm <= b.motion_cm && a.clearance_cm >= b.clearance_cm &&
    (a.time_s < b.time_s || a.motion_cm < b.motion_cm || a.clearance_cm > b.clearance_cm);
  const same = (a, b) => a.time_s === b.time_s && a.motion_cm === b.motion_cm && a.clearance_cm === b.clearance_cm;
  const curve = new Map(allCards.map(([, c]) => [c.id, tipCurve(c)]));
  const apart = (a, b) => Math.max(...curve.get(a.id).map((p, i) => Math.hypot(...p.map((v, k) => v - curve.get(b.id)[i][k]))));
  const bad = [];
  for (const [key, cs] of allSets) for (const a of cs) for (const b of cs) if (a !== b && (beats(a, b) || same(a, b) || apart(a, b) < MIN_SPATIAL)) bad.push(`${key}: ${a.id} vs ${b.id}`);
  assert.deepEqual(bad, []);
});

test('연습 묶음은 여유 거리와 이동 시간이 눈에 띄게 다름', () => {
  const cs = d.practice.sets[0].map((id) => d.practice.cards.find((c) => c.id === id));
  assert.ok(span(cs, 'clearance_cm') >= MIN_CLEAR_RANGE, cs.map((c) => c.clearance_cm).join());
  assert.ok(span(cs, 'time_s') >= PRACTICE_TIME_RANGE - 1e-9, cs.map((c) => c.time_s).join());
});

test('본 게임 묶음 대부분은 여유 거리 범위가 MIN_CLEAR_RANGE 이상(묶음 안에서 실제로 달라야 선택에서 그 효과를 잴 수 있음)', () => {
  const small = allSets.filter(([key, cs]) => key !== 'practice' && span(cs, 'clearance_cm') < MIN_CLEAR_RANGE).map(([key]) => key);
  assert.ok(small.length <= 0.1 * allSets.length, `${small.length} sets: ${small.join(', ')}`);
});

test('전체 구간(공통 구간 포함)에서도 장애물과 1cm 이상 떨어짐', () => {
  for (const [, c] of allCards) assert.ok(c.clearance_all_cm >= 1 && c.clearance_cm >= c.clearance_all_cm, c.id);
});
