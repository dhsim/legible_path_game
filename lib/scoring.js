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

// segments: [{ candidates: [카드: 지표 key → 숫자], chosenIdx }] (여러 작업의 구간을 섞어도 됨)
// metrics: 지표 정보 목록(key, better, minDiff). 지표마다 그 숫자가 있는 구간만으로 점수를 매긴다(작업마다 지표가 다를 수 있음)
// 돌려주는 값: { scores: key → 0~100 | null, type: 가장 높은 key | 'mixed' | null }. 유형 이름과 글은 화면이 지표 글에서 찾는다
export function tendency(segments, metrics) {
  const scores = {};
  for (const m of metrics) {
    const pts = segments
      .filter((s) => s.candidates.every((c) => Number.isFinite(c[m.key])))
      .map((s) => rankPoints(s.candidates.map((c) => c[m.key]), s.chosenIdx, m.better, m.minDiff))
      .filter((p) => p !== null);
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
