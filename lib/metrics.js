// 카드 숫자(지표) 목록. 경로 계산(scripts/make_paths.mjs)이 compute 로 재고, 이름·단위·글은 작업 데이터 파일에 함께 저장해 화면과 서버가 읽는다.
// 지표 하나 = { key, label{ko,en}, unit{ko,en}, better('asc' 작을수록 좋음 | 'desc' 클수록 좋음), decimals(카드에 보이는 소수 자리),
//   minDiff(한 묶음 안 차이가 이보다 작으면 성향 점수에서 뺌), total(결과 화면에서 고른 경로들을 합치는 법: sum|min|max),
//   preferRange(선택. 카드 묶음 안 최대-최소가 이 이상인 묶음을 먼저 씀), compute(ctx),
//   text{ko,en}: note(카드 아래 정의, 없으면 ''), ask(확인 문제), best(결과의 '가장 ~한 길'), bar(결과 막대 이름), type·line·title·about(결과 유형 글) }
// 결과 글은 이번 판의 선택에서 실제로 잰 것(이 숫자를 좋게 고른 정도)만 말하고, 성격·안전처럼 재지 않은 것은 단정하지 않는다.
// 작업마다 다른 지표는 tasks/<id>/metrics.mjs 에 같은 모양으로 두면 경로 계산이 이 목록과 합쳐 쓴다(같은 key 는 쓰지 않음).
//
// compute(ctx) 가 받는 ctx(경로 하나, scripts/make_paths.mjs 의 measure 가 만듦). 거리는 m, 시간은 s. 돌려주는 값은 카드 단위.
//   t[i], q[i]          조밀한 재생 점의 시각과 관절 자세(lib/timing.js timeProfile 의 denseT, dense: 관절 0.01rad 이하 간격)
//   tip[i], axis[i]     그 점의 툴 끝 위치와 툴 축(단위 벡터, 플랜지 z)
//   moving: [i0, i1]    옮기기 구간의 조밀한 점 번호(목적지에 넣고 빼는 공통 직선은 모든 후보가 같아서 뺌)
//   sweep[k]            충돌 검사 점({ moving, obstacle, person }: 로봇 표면(구 근사)과 장애물, 사람 사이 최소 거리). 남은 여유에 맞춰
//                       잘게 나눈 점이라 조밀한 재생 점보다 최솟값이 정확하다
//   spheres(i)          조밀한 점 i 에서 로봇·툴 구 목록 [[x, y, z, r]] (받침 좌표)
//   personPoint(p)      p 에서 가장 가까운 사람 표면 점(사람이 없으면 null)
// 거리 지표를 옮기기 구간만 재는 이유: 공통 직선의 값은 모든 후보가 같아 그 값이 최소가 되면 한 묶음의 카드가 모두 같은 숫자가 된다
// (tasks/shelf/scene.mjs 의 DEPART 설명: 넣고 빼는 직선이 0.16m 일 때 윗단 목적지를 지나는 구간의 여유 거리가 모두 6.5cm 에 묶였음).
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const minOf = (xs) => xs.reduce((a, x) => Math.min(a, x), Infinity);
const range = ({ moving: [i0, i1] }) => Array.from({ length: i1 - i0 + 1 }, (_, k) => i0 + k);

export const METRICS = {
  time_s: {
    key: 'time_s', label: { ko: '이동 시간', en: 'Travel time' }, unit: { ko: '초', en: 's' },
    better: 'asc', decimals: 1, minDiff: 0.2, total: 'sum',
    // 관절 속도·가속도 한계 안에서 가장 빠른 시간(lib/timing.js, 화면 재생과 같은 계산), 넣고 빼는 직선 포함
    compute: (c) => c.t[c.t.length - 1],
    text: {
      ko: { note: '', ask: '이동 시간이 가장 짧은 경로는?', best: '가장 빠른 길', bar: '빠름',
        type: '빠른 경로형', line: '이번에는 빠른 경로를 자주 골랐어요', title: '시간을 아끼는 지휘관',
        about: ['카드 숫자 가운데 이동 시간이 짧은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 이동 시간에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: '', ask: 'Which route has the shortest travel time?', best: 'the fastest route', bar: 'Speed',
        type: 'Speed first', line: 'This time, you often chose faster routes.', title: 'The Time-Saving Commander',
        about: ['Of the card numbers, you leaned most toward shorter travel time.', 'This score averages how your chosen card ranked on travel time in each segment.'] },
    },
  },
  motion_cm: {
    key: 'motion_cm', label: { ko: '툴 끝 이동 거리', en: 'Tool-tip travel' }, unit: { ko: 'cm', en: 'cm' },
    better: 'asc', decimals: 0, minDiff: 2, total: 'sum',
    compute: (c) => { let s = 0; for (let i = 1; i < c.tip.length; i++) s += norm(sub(c.tip[i], c.tip[i - 1])); return s * 100; },
    text: {
      ko: { note: '툴 끝 이동 거리: 로봇 끝에 달린 툴 끝이 움직인 길이.', ask: '툴 끝 이동 거리가 가장 짧은 경로는?', best: '가장 적게 움직이는 길', bar: '적은 움직임',
        type: '적은 움직임형', line: '이번에는 덜 움직이는 경로를 자주 골랐어요', title: '군더더기 없는 효율가',
        about: ['카드 숫자 가운데 툴 끝 이동 거리가 짧은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 툴 끝 이동 거리에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Tool-tip travel: how far the tip of the tool on the robot moves.', ask: 'Which route has the shortest tool-tip travel?', best: 'the route with the least motion', bar: 'Less motion',
        type: 'Less motion', line: 'This time, you often chose routes with less motion.', title: 'The No-Frills Optimizer',
        about: ['Of the card numbers, you leaned most toward shorter tool-tip travel.', 'This score averages how your chosen card ranked on tool-tip travel in each segment.'] },
    },
  },
  clearance_cm: {
    key: 'clearance_cm', label: { ko: '최소 여유 거리', en: 'Min. clearance' }, unit: { ko: 'cm', en: 'cm' },
    better: 'desc', decimals: 0, minDiff: 1, total: 'min', preferRange: 3,   // preferRange: 기존 MIN_CLEAR_RANGE(3cm) 그대로
    compute: (c) => minOf(c.sweep.filter((s) => s.moving).map((s) => s.obstacle)) * 100,
    text: {
      ko: { note: '최소 여유 거리: 옮기는 동안 로봇(받침 제외)과 장애물 사이 가장 짧은 거리. 로봇을 공 모양들로 근사해 재므로 실제 겉면 사이 거리와 조금 다를 수 있음.', ask: '최소 여유 거리가 가장 큰 경로는?', best: '장애물과 가장 먼 길', bar: '여유 거리',
        type: '여유 거리형', line: '이번에는 장애물에서 멀리 떨어진 경로를 자주 골랐어요', title: '신중한 안전 관리자',
        about: ['카드 숫자 가운데 최소 여유 거리가 큰 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 최소 여유 거리에서 몇 등이었는지를 평균한 값이에요. 화면의 거리가 멀다고 실제로 더 안전하다는 뜻은 아니에요.'] },
      en: { note: 'Min. clearance: the shortest distance between the robot (excluding its base) and the obstacles while moving. It is measured on an approximation of the robot made of spheres, so it may differ slightly from the distance between the real surfaces.', ask: 'Which route has the largest min. clearance?', best: 'the route farthest from obstacles', bar: 'Clearance',
        type: 'Clearance first', line: 'This time, you often chose routes farther from obstacles.', title: 'The Careful Safety Manager',
        about: ['Of the card numbers, you leaned most toward larger minimum clearance.', 'This score averages how your chosen card ranked on min. clearance in each segment. A larger distance on screen does not mean the route is actually safer.'] },
    },
  },
  // ISO/TS 15066 의 속도·거리 감시(SSM)는 로봇과 사람 사이 거리를 보호 거리와 비교한다. 여기서는 같은 거리(로봇 표면과 사람 모형 사이 최소)를 카드 숫자로 보여 준다.
  // ref: Campomaggiore et al. 2019, ICINCO pp.78-87, eq.(3) 보호 거리 S, https://www.scitepress.org/Papers/2019/78387/78387.pdf
  person_cm: {
    key: 'person_cm', label: { ko: '사람과 최소 거리', en: 'Min. distance to person' }, unit: { ko: 'cm', en: 'cm' },
    // minDiff: 카드에 보이는 가장 작은 차이(1cm). 지각 문턱값 근거가 없어 보이는 차이는 모두 비교에 넣는다
    better: 'desc', decimals: 0, minDiff: 1, total: 'min',
    compute: (c) => minOf(c.sweep.filter((s) => s.moving).map((s) => s.person)) * 100,
    text: {
      ko: { note: '사람과 최소 거리: 옮기는 동안 로봇(받침 제외)과 사람 모형 사이 가장 짧은 거리. 로봇을 공 모양들로 근사해 재므로 실제 겉면 사이 거리와 조금 다를 수 있음.', ask: '사람과 최소 거리가 가장 큰 경로는?', best: '사람과 가장 먼 길', bar: '사람과 거리',
        type: '사람 거리형', line: '이번에는 사람에게서 멀리 떨어진 경로를 자주 골랐어요', title: '거리를 두는 동료',
        about: ['카드 숫자 가운데 사람과 최소 거리가 큰 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 사람과 최소 거리에서 몇 등이었는지를 평균한 값이에요. 화면의 거리가 멀다고 실제로 더 안전하다는 뜻은 아니에요.'] },
      en: { note: 'Min. distance to person: the shortest distance between the robot (excluding its base) and the person model while moving. It is measured on an approximation of the robot made of spheres, so it may differ slightly from the distance between the real surfaces.', ask: 'Which route has the largest min. distance to the person?', best: 'the route farthest from the person', bar: 'Distance to person',
        type: 'Person distance first', line: 'This time, you often chose routes farther from the person.', title: 'The Respectful Coworker',
        about: ['Of the card numbers, you leaned most toward a larger minimum distance to the person.', 'This score averages how your chosen card ranked on min. distance to the person in each segment. A larger distance on screen does not mean the route is actually safer.'] },
    },
  },
  // 툴 끝이 가장 가까운 사람 쪽으로 다가가는 속도(가까운 사람 표면 점 방향 성분, 멀어지면 0)의 최댓값. ISO/TS 15066 의 'directed speed'(로봇이 사람 쪽으로
  // 움직이는 속도, 0 이상) 정의를 따른다. 논문은 사람에 가장 가까운 로봇 점을 쓰고, 여기서는 정한 정의대로 툴 끝을 쓴다.
  // ref: Campomaggiore et al. 2019, ICINCO pp.78-87, eq.(10) v_R = ṗ_Rᵀ (p_H − p_R)/‖p_H − p_R‖, https://www.scitepress.org/Papers/2019/78387/78387.pdf
  approach_cms: {
    key: 'approach_cms', label: { ko: '사람 쪽 최고 속도', en: 'Peak speed toward person' }, unit: { ko: 'cm/s', en: 'cm/s' },
    better: 'asc', decimals: 0, minDiff: 1, total: 'max',   // minDiff: 보이는 가장 작은 차이(person_cm 과 같은 이유)
    compute: (c) => {
      let peak = 0;
      for (const i of range(c).slice(0, -1)) {
        const dt = c.t[i + 1] - c.t[i], p = c.personPoint(c.tip[i]);
        if (!(dt > 0) || !p) continue;
        const toP = sub(p, c.tip[i]), d = norm(toP);
        if (d > 0) peak = Math.max(peak, dot(sub(c.tip[i + 1], c.tip[i]), toP) / d / dt);
      }
      return peak * 100;
    },
    text: {
      ko: { note: '사람 쪽 최고 속도: 옮기는 동안 툴 끝이 가장 가까운 사람 쪽으로 다가가는 속도 중 가장 빠른 값(멀어질 때는 0).', ask: '사람 쪽 최고 속도가 가장 작은 경로는?', best: '사람 쪽으로 가장 느리게 다가가는 길', bar: '느린 접근',
        type: '느린 접근형', line: '이번에는 사람 쪽으로 천천히 다가가는 경로를 자주 골랐어요', title: '조심스러운 접근자',
        about: ['카드 숫자 가운데 사람 쪽 최고 속도가 작은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 사람 쪽 최고 속도에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Peak speed toward person: the fastest speed at which the tool tip moves toward the nearest person while moving (0 when moving away).', ask: 'Which route has the lowest peak speed toward the person?', best: 'the route that approaches the person most slowly', bar: 'Slow approach',
        type: 'Slow approach', line: 'This time, you often chose routes that approach the person slowly.', title: 'The Gentle Approacher',
        about: ['Of the card numbers, you leaned most toward a lower peak speed toward the person.', 'This score averages how your chosen card ranked on peak speed toward the person in each segment.'] },
    },
  },
  // 툴 축과 연직 아래 방향 사이 각도의 최댓값(0° = 툴이 똑바로 아래를 봄). 열린 용기를 나르는 연구가 용기의 연직 기울기와 그 최댓값을 지표로 쓴다.
  // ref: Cabral Muchacho et al. 2022, IROS, 'A Solution to Slosh-free Robot Trajectory Optimization' 식(1) 기울기 θ 와 'maximum tilt', https://arxiv.org/pdf/2210.12614
  tilt_deg: {
    key: 'tilt_deg', label: { ko: '툴 최대 기울기', en: 'Max. tool tilt' }, unit: { ko: '°', en: '°' },
    better: 'asc', decimals: 0, minDiff: 1, total: 'max',   // minDiff: 보이는 가장 작은 차이(person_cm 과 같은 이유)
    compute: (c) => Math.max(...range(c).map((i) => Math.acos(Math.max(-1, Math.min(1, -c.axis[i][2]))))) * 180 / Math.PI,
    text: {
      ko: { note: '툴 최대 기울기: 옮기는 동안 툴이 똑바로 아래를 보는 방향에서 가장 많이 기운 각도.', ask: '툴 최대 기울기가 가장 작은 경로는?', best: '툴을 가장 덜 기울이는 길', bar: '적은 기울기',
        type: '반듯한 자세형', line: '이번에는 툴을 덜 기울이는 경로를 자주 골랐어요', title: '반듯한 운반자',
        about: ['카드 숫자 가운데 툴 최대 기울기가 작은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 툴 최대 기울기에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Max. tool tilt: the largest angle the tool leans away from pointing straight down while moving.', ask: 'Which route has the smallest max. tool tilt?', best: 'the route that tilts the tool least', bar: 'Less tilt',
        type: 'Steady posture', line: 'This time, you often chose routes that tilt the tool less.', title: 'The Steady Carrier',
        about: ['Of the card numbers, you leaned most toward a smaller maximum tool tilt.', 'This score averages how your chosen card ranked on max. tool tilt in each segment.'] },
    },
  },
};

// 데이터 파일에 저장하는 지표 정보(compute 는 빼고). 화면과 서버는 이 값만 쓴다
export const metricMeta = ({ compute, ...meta }) => meta;
// 카드 숫자(보이는 자리로 반올림)
export const shownValue = (m, v) => Math.round(v * 10 ** m.decimals) / 10 ** m.decimals;
// 지표 목록에서 a 카드가 b 카드를 지배하는지(모든 숫자가 같거나 좋고 하나 이상 더 좋음). a, b: key → 보이는 값
export function beats(metrics, a, b) {
  let strict = false;
  for (const m of metrics) {
    const d = m.better === 'asc' ? b[m.key] - a[m.key] : a[m.key] - b[m.key];
    if (d < 0) return false;
    if (d > 0) strict = true;
  }
  return strict;
}
