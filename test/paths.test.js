import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CARDS, MIN_CARDS, PRACTICE_TASK, STUDY_TASKS } from '../lib/config.js';
import { toolTip, LIMITS, linkFrames } from '../lib/robot.js';
import { beats } from '../lib/metrics.js';
import { tipCurve, minApart, useTask, MIN_CLEAR_RANGE, PRACTICE_TIME_RANGE } from '../scripts/make_paths.mjs';
import { loadTask } from '../tasks/index.mjs';

// 배포되는 작업별 경로 데이터 검사 (GUIDELINES 7절). 충돌 검사는 경로를 만들 때(scripts/make_paths.mjs) 한다.
const DIR = new URL('../public/data/tasks/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8'));
const tasks = index.tasks.map((t) => JSON.parse(readFileSync(new URL(t.file, DIR), 'utf8')));
const span = (cs, k) => Math.max(...cs.map((c) => c[k])) - Math.min(...cs.map((c) => c[k]));

test('작업 목록에 연습 작업이 있음(목록이 비어 아래 검사가 공허하게 통과하지 않게)', () => {
  assert.ok(tasks.length >= 1 && tasks.some((d) => d.id === PRACTICE_TASK));
});

for (const d of tasks) {
  const goalQ = Object.fromEntries([['start', d.start.q], ...d.goals.map((g) => [g.id, g.q])]);
  const groups = [...Object.entries(d.segments), ...(d.practice ? [['practice', d.practice]] : [])];   // [구간, { cards, sets }]
  const allCards = groups.flatMap(([key, g]) => g.cards.map((c) => [key, c]));
  const allSets = groups.flatMap(([key, g]) => g.sets.map((s) => [key, s.map((id) => g.cards.find((c) => c.id === id))]));
  const endsOf = (key) => (key === 'practice' ? [d.practice.from.q, d.practice.to.q] : key.split('>').map((id) => goalQ[id]));
  const keys = d.metrics.map((m) => m.key);
  const w = `[${d.id}]`;

  test(`${w} hash 는 데이터 내용(version, hash, spec_hash, design 제외)의 sha256 과 같음(응답에 저장해 어떤 데이터를 봤는지 대조)`, () => {
    const { version, hash, spec_hash, design, ...body } = d;
    assert.equal(hash, createHash('sha256').update(JSON.stringify(body)).digest('hex'));
  });

  test(`${w} 방문 순서마다 필요한 구간이 모두 있고, 구간마다 1~sets 판의 서로 다른 묶음(MIN_CARDS~CARDS 장, 대부분 CARDS 장)`, async () => {
    const ids = d.goals.map((g) => g.id), { spec } = await loadTask(d.id);
    assert.deepEqual(ids, spec.goals.map((g) => g.id));   // 목록이 비어 아래 검사가 공허하게 통과하지 않게, 작업 정의의 목적지 목록과 대조
    assert.equal(Object.keys(d.segments).length, spec.independentGoals ? ids.length : ids.length * ids.length);
    // C1 은 두 카드 이분 선택(tasks/C1/scene.mjs twoStyles, scripts/build_c1_two_styles.mjs): 묶음마다 정확히 2장, 나머지 작업은 CARDS 장
    const n = spec.twoStyles ? 2 : CARDS;
    assert.equal(d.cards, n);
    assert.ok(Number.isInteger(d.sets) && d.sets >= 1);
    const froms = spec.independentGoals ? ['start'] : ['start', ...ids];
    for (const from of froms) for (const to of ids) if (from !== to) assert.ok(d.segments[`${from}>${to}`]?.sets.length >= 1, `${from}>${to}`);
    for (const [key, g] of groups) {
      const cardIds = g.cards.map((c) => c.id);
      assert.equal(new Set(cardIds).size, cardIds.length, `${key} duplicate card ids`);
      assert.ok(g.sets.length >= 1 && g.sets.length <= d.sets, key);
      assert.equal(new Set(g.sets.map((s) => [...s].sort().join())).size, g.sets.length, `${key} identical sets`);
      for (const s of g.sets) assert.ok(s.length >= Math.min(MIN_CARDS, n) && s.length <= n && new Set(s).size === s.length && s.every((id) => cardIds.includes(id)), key);
      assert.ok(cardIds.every((id) => g.sets.some((s) => s.includes(id))), `${key} has a card in no set`);
    }
    assert.equal(new Set(allCards.map(([, c]) => c.id)).size, allCards.length);   // 응답에는 카드 id 만 저장하므로 작업 안에서 겹치지 않아야 함
    const short = allSets.filter(([, s]) => s.length < n).length;
    assert.ok(short <= (15 / 200) * allSets.length, `${short} sets have fewer than ${n} cards`);   // m0609-3 검사의 한도(200묶음 중 15)와 같은 비율
  });

  test(`${w} 후보 경로는 출발·도착 자세에서 정확히 시작하고 끝나며, 툴 끝이 목적지에 닿음`, () => {
    for (const [key, c] of allCards) {
      const [a, b] = endsOf(key);
      assert.deepEqual(c.q[0], a, `${c.id} start`);
      // 끝: 관절값이 같거나, 손목 관절만 한 바퀴(2π) 다른 같은 툴 자세(C1: 손목을 안·밖으로 돌려 같은 칼 자세로 도착하는 길, scripts/build_c1_sets.mjs)
      const e = c.q[c.q.length - 1], same = e.every((v, i) => v === b[i]);
      if (!same) {
        assert.ok(e.every((v, i) => Math.abs(Math.atan2(Math.sin(v - b[i]), Math.cos(v - b[i]))) < 2e-3), `${c.id} end joints (mod 2π)`);
        const F = linkFrames(e)[6], G = linkFrames(b)[6];
        assert.ok(F.every((v, i) => Math.abs(v - G[i]) < 2e-3), `${c.id} end pose`);
      }
    }
    for (const g of d.goals) assert.ok(toolTip(g.q, d.tool.tcp).every((v, i) => Math.abs(v - g.pos[i]) < 0.001), g.id);
  });

  test(`${w} 재생 시각은 0 에서 시작해 늘어나기만 하고, 표시 시간과 같음(소개 경로 포함)`, () => {
    if(d.id!=='E1')assert.ok(d.demo && d.demo.q.length >= 2, 'demo path missing');
    else assert.equal(d.demo,null,'emergency introduction must not reveal candidate routes');
    for (const [, c] of [...allCards, ...(d.demo ? [['demo', d.demo]] : [])]) {
      assert.equal(c.t.length, c.q.length, c.id);
      assert.equal(c.t[0], 0, c.id);
      assert.ok(c.t.every((v, i) => i === 0 || v >= c.t[i - 1]), c.id);
      if (c.time_s !== undefined) assert.ok(Math.abs(c.t[c.t.length - 1] - c.time_s) <= 0.051, c.id);
    }
  });

  test(`${w} 관절 한계 안이고, 공통 구간 번호가 경로 안에 있고, 작업의 세 숫자가 모두 있음(확인 문제와 서버 검사가 이 값으로 정답을 계산)`, () => {
    assert.equal(keys.length, 3);
    assert.equal(keys[0], 'time_s');
    for (const [, c] of allCards) {
      assert.ok(keys.every((k) => Number.isFinite(c[k])), c.id);
      assert.ok(c.q.every((q) => q.every((v, i) => Math.abs(v) <= LIMITS[i])), c.id);
      assert.ok(c.common[0] >= 0 && c.common[0] < c.common[1] && c.common[1] < c.q.length, c.id);
    }
  });

  test(`${w} 한 묶음 안에서 표시 숫자로 한 카드가 다른 카드를 앞서거나 같은 숫자인 경우가 없고(회의록 규칙), 툴 경로가 눈에 띄게 다름`, async () => {
    const { spec, metrics } = await loadTask(d.id);
    useTask(spec, metrics);   // tipCurve 가 이 작업의 툴 길이를 쓰게
    const curve = new Map(allCards.map(([, c]) => [c.id, tipCurve(c)]));
    const apart = (a, b) => Math.max(...curve.get(a.id).map((p, i) => Math.hypot(...p.map((v, k) => v - curve.get(b.id)[i][k]))));
    const bad = [];
    // 목적지마다 카드 숫자가 다르면(metricsByGoal, C4) 그 구간 카드에 보이는 세 숫자로 잰다
    const shownMetrics = (key) => { const g = d.metricsByGoal?.[key.split('>')[1]]; return g ? g.map((k) => [...d.metrics, ...(d.metrics_extra || [])].find((m) => m.key === k)) : d.metrics; };
    for (const [key, cs] of allSets) for (const a of cs) for (const b of cs) {
      const ms = shownMetrics(key), sameShown = ms.every((m) => a[m.key] === b[m.key]);
      if (a !== b && (beats(ms, a, b) || sameShown || apart(a, b) < minApart(a))) bad.push(`${key}: ${a.id} vs ${b.id}`);
    }
    assert.deepEqual(bad, []);
  });

  // 측정에 쓰는 본 실험 작업(STUDY_TASKS)만: 연습 작업(shelf)의 본 게임 구간은 본 실험에서 쓰지 않고(연습 화면은 아래 연습 검사가 따로 봄),
  // 자연스러운 경로만 쓰면 shelf 구간 일부는 이 범위를 채우는 묶음이 없다(측정 2026-11-07, 50판 중 16판)
  test(`${w} 본 게임 묶음 대부분은 preferRange 가 있는 지표의 범위가 그 이상(묶음 안에서 실제로 달라야 선택에서 그 효과를 잴 수 있음)`, { skip: !STUDY_TASKS.includes(d.id) && 'not a study task' }, () => {
    for (const m of d.metrics.filter((x) => x.preferRange)) {
      const small = allSets.filter(([key, cs]) => key !== 'practice' && span(cs, m.key) < m.preferRange).map(([key]) => key);
      assert.ok(small.length <= 0.1 * allSets.length, `${m.key}: ${small.length} sets: ${small.join(', ')}`);
    }
  });

  test(`${w} 전체 구간(공통 구간 포함)에서도 장애물과 1cm 이상 떨어지고, 옮기는 동안 값은 그 이상`, () => {
    const noObstacles = !d.obstacles.rods.length && !d.obstacles.boxes.length;   // 장애물이 없으면 거리는 무한대(JSON null): C1
    for (const [, c] of allCards) assert.ok((noObstacles && c.clearance_all_cm === null) || (c.clearance_all_cm >= 1 && (c.clearance_cm === undefined || c.clearance_cm >= c.clearance_all_cm)), c.id);
  });
}

test('연습(모든 작업이 함께 씀): CARDS 장 한 판이고, 여유 거리와 이동 시간이 눈에 띄게 다름', () => {
  const p = tasks.find((d) => d.id === PRACTICE_TASK).practice;
  assert.ok(p.sets.length === 1 && p.sets[0].length === CARDS);   // 연습은 본 게임과 같은 장수로 한 판
  const cs = p.sets[0].map((id) => p.cards.find((c) => c.id === id));
  assert.ok(span(cs, 'clearance_cm') >= MIN_CLEAR_RANGE, cs.map((c) => c.clearance_cm).join());
  assert.ok(span(cs, 'time_s') >= PRACTICE_TIME_RANGE - 1e-9, cs.map((c) => c.time_s).join());
  assert.equal(tasks.filter((d) => d.practice).length, 1, 'only the practice task has practice cards');
});
