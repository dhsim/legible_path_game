// 작업 흐름 규칙: 고르는 목적지 수, 구간 [출발점, 도착점], 목적지 정하기 화면이 있는지.
// 화면(src/main.js), 서버 검사(lib/validate.js), 시트 열(config.SHEET_SEGMENTS)과 분석(scripts/analyze.py)이 같은 규칙을 쓴다.
//   goalChoiceCount  (선택) 참가자가 고르는 목적지 수(C1: 4곳 중 1곳). 없으면 고를 수 있는 목적지 전부
//   independentGoals 목적지마다 출발점에서 따로 감(구간 'start>목적지' 만 있음): C1, C4. 데이터 파일에 값이 없으면 구간 이름으로 판단
//   fixedOrder       목적지 순서가 정해져 있어 정하기 화면 없이 바로 경로를 고름: C4(약 → 물, src/main.js pickGoal).
//                    데이터에 값이 없으면 '출발점에서 따로 가고(independent) 목적지를 모두 들르는' 작업을 정해진 순서로 본다(지금은 C4 만 해당)
//   deliver          (main #16) 물건마다 가져갈 목적지. 있으면 물건 → deliver 구간이 이어짐(구간 수 = 2 × 물건 수)

// 참가자가 고르는(또는 순서대로 가는) 목적지 id. deliver 는 로봇이 알아서 감
export const picksOf = (data) => data.goals.map((g) => g.id).filter((id) => id !== data.deliver);

export function taskStepCount(data) {
  const count = data.goalChoiceCount, n = picksOf(data).length;
  return Number.isInteger(count) && count > 0 && count <= n ? count : n;
}

export function isIndependent(data) {
  if (typeof data.independentGoals === 'boolean') return data.independentGoals;
  const keys = Object.keys(data.segments || {});
  return keys.length > 0 && keys.every((k) => k.startsWith('start>'));
}

export const isFixedOrder = (data) => (typeof data.fixedOrder === 'boolean' ? data.fixedOrder
  : isIndependent(data) && !data.deliver && taskStepCount(data) === picksOf(data).length);
// 순서가 정해진 작업의 순서(목적지 정의 순서)
export const fixedOrderOf = (data) => picksOf(data).slice(0, taskStepCount(data));

// 작업의 구간 [출발점, 도착점] 목록. order 는 참가자가 고른(정해진) 목적지 순서.
//   deliver: 출발 → o1 → deliver → o2 → deliver … / independent: 출발 → o1, 출발 → o2 … / 그 밖: 출발 → o1 → o2 …
export const legsOf = (order, deliver, independent = false) => order.flatMap((to, i) => {
  const from = i === 0 || independent ? 'start' : deliver || order[i - 1];
  return deliver ? [[from, to], [to, deliver]] : [[from, to]];
});
export const taskLegs = (data, order) => legsOf(order, data.deliver, isIndependent(data));

// 작업 한 번의 구간 수(시트 열 수를 정할 때 씀)
export const segmentCount = (data) => taskStepCount(data) * (data.deliver ? 2 : 1);

// 구간마다 목적지 정하기 화면이 있었는지: deliver 로 가는 구간과 순서가 정해진 작업은 없음
export const hasGoalScreen = (data, to) => !(to === data.deliver || isFixedOrder(data));
