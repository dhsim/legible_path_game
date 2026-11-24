// 작업 목록(경로 계산과 테스트가 읽음, node 전용). 화면과 서버는 계산 결과 public/data/tasks/index.json 과 <id>.json 만 읽는다.
//
// ==== 작업 추가 규칙 ====
// 만들 파일(공용 파일은 이 목록의 한 줄 말고는 고치지 않음):
//   1. tasks/<id>/scene.mjs   export default 로 아래 모양의 객체(계산해서 만들어도 되지만 내보내는 값은 숫자·글·배열만)
//   2. tasks/<id>/metrics.mjs (선택) export default { <key>: 지표 } — lib/metrics.js 와 같은 모양. 라이브러리에 없는 지표만, key 는 '<id>_' 로 시작(작업끼리 겹치지 않게)
//   3. 아래 TASKS 에 한 줄:  <id>: () => import('./<id>/scene.mjs'),
//   4. node scripts/make_paths.mjs --task <id> --workers 4   → public/data/tasks/<id>.json 생성, index.json 갱신(둘 다 커밋)
//      브랜치를 합칠 때 index.json 이 충돌하면 node scripts/make_paths.mjs --index 로 다시 만든다(파일들에서 읽어 만듦)
//   5. npm test (test/tasks.test.js 가 아래 규칙과 데이터 최신 여부를, test/paths.test.js 가 카드 규칙을 검사), npm run build
//   시험 실행: npm run dev 뒤 /?dryrun=1&tasks=<id> (연습 → 소개 → 목적지 5곳 → 설문 → 확인 문제 → 결과)
//
// scene.mjs 모양. 좌표는 모두 로봇 받침 기준(m, z 가 위, 받침은 원점에 고정: 이동 받침·다른 팔 위 아님), 방향은 단위 벡터
//   id            폴더 이름과 같은 글자(영문·숫자·_-, 32자 이하)
//   name, intro   { ko, en } 작업 이름, 소개 화면 글(소개 애니메이션과 함께 보임)
//   robot         'm0609' (이번 판은 모두 두산 M0609 공식 공개 모델)
//   base          { surface: [sx, sy] } 받침이 놓인 면(z=0) 크기. 링크 2~6 과 툴은 이 면 위로 1cm 이상(경로 계산)
//   tool          { tcp, shapes, spheres }: tcp = 플랜지에서 툴 끝까지 길이(툴 축 = 플랜지 z), 툴 끝이 목적지 pos 에 닿는다.
//                 shapes: 화면용 단순 도형(플랜지 좌표, z 가 툴 축) — { type: 'cylinder', r, r1?(끝 반지름, 원뿔), z0, z1, color? }
//                 | { type: 'box', size: [x, y, z], at: [x, y, z], color? } | { type: 'sphere', r, at, color? }
//                 spheres: 충돌 구 [[x, y, z, r]] (플랜지 좌표). 도형 겉면이 구에서 1.5cm(MARGIN) 넘게 벗어나면 테스트가 실패한다
//   obstacles     { rods: [{ a, b, r, kind, color? }] (양 끝 반구 캡슐), boxes: [{ min, max, kind, color? }] (축 정렬 상자) }
//                 kind 로 색을 정한다(src/scene.js KIND_COLORS, 없는 kind 는 color 를 쓰거나 회색)
//   people        [{ parts: [{ a, b, r } (캡슐) | { c, r } (구)] }] 사람 모형(없으면 []). 로봇은 사람과 MARGIN 이상 떨어져야 함(경로 계산의 제약)
//   start         { pos, dir }: 출발 자세(툴 끝 위치, 툴 축 방향). 역기구학으로 자세를 찾는다
//   goals         정확히 5개 [{ id, name: { ko, en }, pos, dir, approach }]: approach(m) = 툴 축을 따라 넣고 빼는 공통 직선 길이(0 이면 없음)
//                 id 는 'start', 'practice' 가 아닌 글자. name 은 화면 이름표(영어는 카드 이름 A/B/C 와 겹치지 않게)
//   deliver       (선택) 목적지 id 하나. 있으면 참가자는 나머지 목적지(물건)의 순서만 고르고, 로봇은 물건을 하나 집을 때마다 이 목적지로 가져간다
//                 (출발 → 물건 → deliver → 물건 → … → deliver, 물건 → deliver 구간도 경로 카드를 고름). 없으면 목적지 5곳을 한 번씩 고름
//   goalChoiceCount  (선택) 참가자가 고르는 목적지 수(C1: 4곳 중 1곳). 없으면 목적지를 모두 고름
//   independentGoals (선택) true 면 목적지마다 출발점에서 따로 감(구간 'start>목적지' 만 만듦: C1, C4). 목적지를 모두 들르면 순서는 정의 순서(lib/task_flow.js)
//   metricsByGoal    (선택) 목적지마다 카드 숫자가 다를 때 { 목적지 id: [지표 key 3개] } (C4: 약 접시 MED, 컵 받침 WATER). 분석은 작업·목적지 단위로 나눔(scripts/analyze.py)
//   arcs             (선택) { max, kink_deg }: 카드 경로의 툴 끝이 접선이 이어지는 원호 max 개 이하, 꺾임 kink_deg 이하(C4, scripts/make_paths.mjs arcShape)
//   planByGoal       (선택) { 목적지 id: plan 일부 }: 그 목적지로 가는 구간만 경유점 격자를 바꿈(C4 컵 받침: 툴 기울기 20° 만)
//   maxByGoal        (선택) { 목적지 id: { 지표 key: 상한 } }: 보이는 값이 상한을 넘는 후보는 카드가 될 수 없음(C4 컵 받침 tilt_deg 25)
//   spatial          (선택) { max_cm, view_cm }: 한 묶음의 두 카드 경로는 툴 끝이 한 점에서 max_cm 이상, 위(x-y)·옆(x-z) 그림 중 한쪽에서 평균 view_cm 이상 떨어짐
//                    (없으면 minApart. scripts/make_paths.mjs visualGap)
//   approachShape    (선택) { tail, rise_m, descent_deg }: 옮기는 길 마지막 tail 비율에서 툴 끝이 끝점보다 rise_m 넘게 높지 않고, 지나쳤다 돌아오지 않으며,
//                    마지막 15% 의 내려오는 각도가 descent_deg 이하(목적지 위로 솟았다 수직으로 떨어지는 카드 막기. approachShape)
//   bowArcs[].bow2·lift2 (선택) 뒤쪽 제어점의 옆·위 거리(없으면 bow·lift)
//   spatial.byGoal   (선택) { 목적지 id: { max_cm, view_cm } }: 그 목적지 구간만 경로 차이 기준을 바꿈
//   approachShape.byGoal (선택) { 목적지 id: { side_deg 등 } }: side_deg = 옆 그림(x-z)에 비친 마지막 15% 의 내려오는 각도 상한
//   naturalByGoal    (선택) { 목적지 id: { back 등 } }: 그 목적지 구간만 자연스러움 기준을 바꿈(C4 약 접시: 관절 되돌기 back 1.25 rad)
//   practice      'shelf' (모든 작업이 shelf 의 연습 한 화면을 함께 씀. shelf 만 { from, to } 를 가짐)
//   metrics       정확히 3개, 첫 번째는 'time_s'(작업끼리 시간 가중치를 비교). lib/metrics.js 의 key 나 이 작업 metrics.mjs 의 key
//   demo          ['start' | 목적지 id, 목적지 id]: 소개 화면에서 반복 재생할 구간(관절 보간 경로, 안 되면 처음 되는 후보)
//   views         { back, top, side: { pos, target } } 카메라 시점(로봇 좌표)
//   plan          (선택) { via_r: [m...], via_z: [m...], via_tilt_deg: [°...] } 경유점 격자. 없으면 shelf 값(scripts/make_paths.mjs VIA_DEFAULT)
// 숫자·크기·거리·지표를 정한 근거는 그 줄 옆에 '// ref: <출처, URL>' 이나 '// 측정: <명령> → <값>' 으로 적는다.
import { existsSync } from 'node:fs';

export const TASKS = {
  shelf: () => import('./shelf/scene.mjs'),
  C1: () => import('./C1/scene.mjs'),
  C4: () => import('./C4/scene.mjs'),
  E1: () => import('./E1/scene.mjs'),
};

// 작업 정의와 작업 전용 지표를 읽는다. 없는 id 면 오류
export async function loadTask(id) {
  if (!Object.hasOwn(TASKS, id)) throw new Error(`unknown task '${id}' (registered: ${Object.keys(TASKS).join(', ')})`);
  const spec = (await TASKS[id]()).default, url = new URL(`./${id}/metrics.mjs`, import.meta.url);
  return { spec, metrics: existsSync(url) ? (await import(url.href)).default : {} };
}
