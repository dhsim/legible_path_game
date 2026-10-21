// 성향 결과 계산. 참가자에게 보여 주는 요약용이며 연구 분석에는 선택 기록 원자료를 쓴다.
import { METRICS, TENDENCY, MIXED_GAP, MIN_VALID_SEGMENTS } from './config.js';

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

// segments: [{ candidates: [{time_s, motion_cm, clearance_cm}], chosenIdx }]
export function tendency(segments) {
  const scores = {};
  for (const m of METRICS) {
    const pts = segments
      .map((s) => rankPoints(s.candidates.map((c) => c[m.key]), s.chosenIdx, m.better, m.minDiff))
      .filter((p) => p !== null);
    scores[m.key] = pts.length >= MIN_VALID_SEGMENTS ? pts.reduce((a, b) => a + b, 0) / pts.length : null;
  }
  const ranked = Object.entries(scores).filter(([, s]) => s !== null).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return { scores, type: null, name: '비교할 선택이 부족해요', line: '' };
  if (ranked.length > 1 && ranked[0][1] - ranked[1][1] <= MIXED_GAP)
    return { scores, type: 'mixed', name: '복합형', line: '이번에는 세 숫자의 점수가 서로 비슷했어요' };
  const top = ranked[0][0];
  return { scores, type: top, ...TENDENCY[top] };
}
