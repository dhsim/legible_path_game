import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankPoints, tendency, scaleMean, bestCounts } from '../lib/scoring.js';
import { ATI, PTT } from '../lib/config.js';
import { METRICS } from '../lib/metrics.js';

const SHELF = [METRICS.time_s, METRICS.motion_cm, METRICS.clearance_cm];

test('rankPoints: 1등 100, 2등 50, 3등 0', () => {
  assert.equal(rankPoints([10, 12, 15], 0, 'asc', 0.2), 100);
  assert.equal(rankPoints([10, 12, 15], 1, 'asc', 0.2), 50);
  assert.equal(rankPoints([10, 12, 15], 2, 'asc', 0.2), 0);
  assert.equal(rankPoints([3, 8, 5], 1, 'desc', 1), 100);
});

test('rankPoints: 같은 값은 점수를 나눠 가짐, 차이가 작으면 제외', () => {
  assert.equal(rankPoints([10, 10, 15], 0, 'asc', 0.2), 75);
  assert.equal(rankPoints([10, 10.1, 10.15], 0, 'asc', 0.2), null);
});

const seg = (chosenIdx) => ({
  chosenIdx,
  candidates: [
    { time_s: 2.0, motion_cm: 60, clearance_cm: 3 },
    { time_s: 3.0, motion_cm: 80, clearance_cm: 12 },
    { time_s: 2.6, motion_cm: 50, clearance_cm: 7 },
  ],
});

test('tendency: 늘 가장 빠른 후보를 고르면 빠른 경로형', () => {
  const r = tendency([seg(0), seg(0), seg(0), seg(0)], SHELF);
  assert.equal(r.type, 'time_s');
  assert.equal(r.scores.time_s, 100);
});

test('tendency: 최고 점수끼리 10점 이내면 복합형', () => {
  assert.equal(tendency([seg(0), seg(1), seg(0), seg(1)], SHELF).type, 'mixed');   // 시간 50, 거리 50
});

test('tendency: 비교할 구간이 부족하면 유형을 정하지 않음', () => {
  assert.equal(tendency([seg(0), seg(1)], SHELF).type, null);
});

test('tendency: 작업마다 지표가 달라도 지표마다 그 숫자가 있는 구간만으로 점수를 매김(여러 작업 합치기)', () => {
  const other = (chosenIdx) => ({ chosenIdx, candidates: [{ time_s: 2, person_cm: 30, tilt_deg: 10 }, { time_s: 3, person_cm: 50, tilt_deg: 40 }, { time_s: 4, person_cm: 40, tilt_deg: 5 }] });
  const r = tendency([seg(1), seg(1), seg(1), other(1), other(1), other(1)], [...SHELF, METRICS.person_cm, METRICS.tilt_deg]);
  assert.equal(r.scores.time_s, 25);              // 6구간 모두: shelf 에서 꼴찌(0), 다른 작업에서 2등(50)
  assert.equal(r.scores.clearance_cm, 100);       // shelf 3구간만
  assert.equal(r.scores.person_cm, 100);          // 다른 작업 3구간만
  assert.equal(r.scores.tilt_deg, 0);             // 다른 작업에서 가장 많이 기운 카드
  assert.equal(r.scores.motion_cm, 0);
  assert.equal(r.type, 'mixed');                  // 가장 높은 두 점수(100, 100) 차이 0
});

// 게임 전 척도 채점: ATI 6점(역문항 3, 6, 8), 신뢰 성향 5점(Pro1 역문항)
test('scaleMean: 역문항을 바꾼 뒤 평균, 답하지 않은 문항이 있으면 null', () => {
  const all = (v) => Object.fromEntries(ATI.items.map((i) => [i.key, v]));
  assert.equal(scaleMean(all(6), ATI.items, 6), (6 * 6 + 3 * 1) / 9);   // 모두 6 이면 역문항 셋은 1
  assert.equal(scaleMean({ ...all(1), ati_03: 6, ati_06: 6, ati_08: 6 }, ATI.items, 6), 1);   // 친화성이 가장 낮은 응답
  assert.equal(scaleMean({ ...all(6), ati_03: 1, ati_06: 1, ati_08: 1 }, ATI.items, 6), 6);   // 가장 높은 응답
  assert.equal(scaleMean({ ...all(4), ati_06: null }, ATI.items, 6), null);
  assert.equal(scaleMean({ ...all(4), attn_01: 2 }, ATI.items, 6), (6 * 4 + 3 * 3) / 9);   // 지시 응답 문항은 점수에 안 들어감
  assert.deepEqual(ATI.items.filter((i) => i.reverse).map((i) => i.key), ['ati_03', 'ati_06', 'ati_08']);
  assert.equal(scaleMean({ ptt_01: 5, ptt_02: 5, ptt_03: 5 }, PTT.items, 5), (1 + 5 + 5) / 3);   // Pro1 5 → 1
  assert.equal(scaleMean({ ptt_01: 2, ptt_02: 3, ptt_03: 4 }, PTT.items, 5), (4 + 3 + 4) / 3);
  assert.deepEqual(PTT.items.filter((i) => i.reverse).map((i) => i.key), ['ptt_01']);
});

// 결과 화면의 점수 막대와 "N구간 중 k번" 문장이 같은 기준을 쓴다(예비시험: 팁 거리 막대는 "비교할 선택 부족"인데 문장은 "5번 중 4번"이라고 나왔다)
const TIP = [METRICS.person_cm];   // 큰 값이 좋고(desc) minDiff 1cm: '멀수록 좋은' 거리 지표
const tipSeg = (tips, chosenIdx) => ({ chosenIdx, candidates: tips.map((t) => ({ [TIP[0].key]: t })) });

test('bestCounts: 카드 사이 차이가 minDiff 보다 작은 구간은 세지 않음(같은 값에서 늘 A 를 골라도 "5번 중 5번"이 되지 않음)', () => {
  const m = TIP[0], k = m.key;
  // 다섯 구간 중 둘만 차이가 있고, 나머지 셋은 사실상 같은 값(0.4cm 차이 < minDiff 1)
  const segs = [tipSeg([10, 10.4, 10.2], 0), tipSeg([10, 10.4, 10.2], 0), tipSeg([10, 10.4, 10.2], 0), tipSeg([12, 8, 9], 0), tipSeg([12, 8, 9], 0)];
  const [c] = bestCounts(segs, TIP);
  assert.deepEqual({ k: c.k, n: c.n, enough: c.enough }, { k: 2, n: 2, enough: false });
  assert.equal(tendency(segs, TIP).scores[k], null);   // 막대도 같은 이유로 "비교할 선택 부족"
});

test('bestCounts: 비교할 수 있는 구간이 충분하면 그 구간만으로 k/n 을 세고, 막대 점수도 있음', () => {
  const k = TIP[0].key;
  const segs = [tipSeg([12, 8, 9], 0), tipSeg([12, 8, 9], 0), tipSeg([12, 8, 9], 1), tipSeg([10, 10.2, 10.1], 0)];   // 앞 셋만 비교 가능(desc: 12 가 가장 좋음)
  const [c] = bestCounts(segs, TIP);
  assert.deepEqual({ k: c.k, n: c.n, enough: c.enough }, { k: 2, n: 3, enough: true });
  assert.notEqual(tendency(segs, TIP).scores[k], null);
});

test('bestCounts: 어느 입력에서도 enough 는 점수 막대가 있을 때와 같음(문장과 막대가 서로 어긋나지 않음)', () => {
  const metrics = [...SHELF, METRICS.person_cm];
  const other = (idx) => ({ chosenIdx: idx, candidates: [{ time_s: 2, person_cm: 30 }, { time_s: 2.05, person_cm: 30.5 }, { time_s: 2.1, person_cm: 31 }] });
  for (const segs of [[seg(0), seg(0)], [seg(0), seg(1), seg(2)], [seg(2), other(0), other(1), other(2), seg(0)], [other(0), other(0), other(0)], []]) {
    const counts = bestCounts(segs, metrics), { scores } = tendency(segs, metrics);
    for (const c of counts) {
      assert.equal(c.enough, scores[c.key] !== null, `${c.key} ${JSON.stringify(c)}`);
      assert.ok(c.k <= c.n);
    }
  }
});
