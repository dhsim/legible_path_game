// 성향 결과 계산. 참가자에게 보여 주는 요약용이며 연구 분석에는 선택 기록 원자료를 쓴다.
import { MIXED_GAP, MIN_VALID_SEGMENTS } from './config.js';

// 후보들 중 chosen 의 점수(1등 100, 꼴찌 0, 같은 값은 평균). 차이가 minDiff 미만이면 null(비교 제외).
export function rankPoints(values, chosenIdx, better, minDiff) {
  const n = values.length;
  if (n < 2) return null;
  if (Math.max(...values) - Math.min(...values) < minDiff) return null;
  const v = values[chosenIdx];
  const isBetter = (x) => (better === 'asc' ? x < v : x > v);
  const nBetter = values.filter(isBetter).length;
  const nTied = values.filter((x) => x === v).length;  // chosen 포함
  const avgRank = nBetter + (nTied - 1) / 2;           // 0 = 1등
  return (100 * (n - 1 - avgRank)) / (n - 1);
}

// 지표 m 으로 비교할 수 있는 구간만 추린다: 그 지표 숫자가 모든 카드에 있고, 카드 사이 차이가 minDiff 이상인 구간(점수 계산과 결과 문장이 같은 기준을 쓰도록 한곳에 둠)
function comparable(segments, m) {
  return segments
    .filter((s) => s.candidates.every((c) => Number.isFinite(c[m.key])))
    .map((s) => ({ s, vals: s.candidates.map((c) => c[m.key]) }))
    .filter(({ vals }) => rankPoints(vals, 0, m.better, m.minDiff) !== null);   // 차이 여부는 고른 카드와 무관(chosenIdx 는 아무 값이나)
}

// 결과 문장용: 지표마다 비교할 수 있던 구간 수(n)와 그중 그 지표가 가장 좋은 카드(같은 값 포함)를 고른 횟수(k).
// n 이 MIN_VALID_SEGMENTS 보다 적으면 enough 가 false(점수 막대가 "비교할 선택 부족"인 지표와 같음) → 문장에 쓰지 않는다.
export function bestCounts(segments, metrics) {
  return metrics.map((m) => {
    const rows = comparable(segments, m);
    const k = rows.filter(({ s, vals }) => vals[s.chosenIdx] === (m.better === 'asc' ? Math.min(...vals) : Math.max(...vals))).length;
    return { key: m.key, k, n: rows.length, enough: rows.length >= MIN_VALID_SEGMENTS };
  });
}

// segments: [{ candidates: [카드: 지표 key → 숫자], chosenIdx }] (여러 작업의 구간을 섞어도 됨)
// metrics: 지표 정보 목록(key, better, minDiff). 지표마다 그 숫자가 있는 구간만으로 점수를 매긴다(작업마다 지표가 다를 수 있음)
// 돌려주는 값: { scores: key → 0~100 | null, type: 가장 높은 key | 'mixed' | null }. 유형 이름과 글은 화면이 지표 글에서 찾는다
export function tendency(segments, metrics) {
  const scores = {};
  for (const m of metrics) {
    const pts = comparable(segments, m).map(({ s, vals }) => rankPoints(vals, s.chosenIdx, m.better, m.minDiff));
    scores[m.key] = pts.length >= MIN_VALID_SEGMENTS ? pts.reduce((a, b) => a + b, 0) / pts.length : null;
  }
  const ranked = Object.entries(scores).filter(([, s]) => s !== null).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return { scores, type: null };
  if (ranked.length > 1 && ranked[0][1] - ranked[1][1] <= MIXED_GAP) return { scores, type: 'mixed' };
  return { scores, type: ranked[0][0] };
}

// 리커트 척도 평균(게임 전 ATI, 자동화 신뢰 성향). answers: 문항 key → 1..points 정수 | null(답하지 않음), items: [{ key, reverse }].
// 역문항은 points + 1 - 값으로 바꾼 뒤 평균한다. 답하지 않은 문항이 하나라도 있으면 null(채우거나 빼는 방법은 분석에서 정함).
// ref: ATI 채점(역문항 6=1 … 1=6, 9문항 평균) https://ati-scale.org/assets/scales/ati-scale_english_2022-02-25.pdf
// ref: TiA 채점(역문항 5→1, 4→2, no response 는 결측) https://github.com/moritzkoerber/TiA_Trust_in_Automation_Questionnaire/blob/master/1_manual/TiA_Manual_Eng.pdf
export function scaleMean(answers, items, points) {
  const v = items.map(({ key, reverse }) => { const x = answers[key]; return x == null ? null : reverse ? points + 1 - x : x; });
  return v.includes(null) ? null : v.reduce((a, b) => a + b, 0) / v.length;
}
