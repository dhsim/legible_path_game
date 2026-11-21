// 작업 C4 전용 지표: 툴 끝(그리퍼 손가락 끝, 물건을 집는 점)과 사람 머리 사이를 잰다. 모양은 lib/metrics.js 와 같다(ctx 설명도 그 파일 맨 위).
// 왜 머리만: 이 작업은 손바닥 위로 물건을 건네므로 사람 전체와의 거리는 손 가까이에서 정해져 구간의 모든 후보가 같은 값이 되기 쉽다
// (측정 2026-10-21, 이 작업 데이터의 카드 50묶음을 툴 끝↔사람 모형 전체 거리로 다시 재면: 손이 끼는 구간 카드는 대부분 13cm, 세 카드가 같은 값인 묶음 28개.
//  머리만 재는 아래 지표는 0개, 묶음 안 범위 최소 2cm).
// 사람 몸 중 얼굴은 ISO/TS 15066 신체 모델에서 허용 충돌 힘이 가장 낮은 부위다(얼굴 65 N, 머리뼈·이마 130 N, 손 140 N).
// ref: Ghanbarzadeh & Najafi 2023, arXiv:2311.13814, Table 1 'Parameters of the human body model given in ISO/TS 15066', https://arxiv.org/pdf/2311.13814
// 다가오는 로봇이 빠를수록, 가까울수록 감정 관련 정신적 스트레스가 커졌다는 측정이 두 숫자(거리, 다가가는 속도)를 고른 근거다.
// ref: Kato & Arai 2009, Int J Automation Technol 3(5):569-579, Abstract, https://www.fujipress.jp/ijat/au/ijate000300050569/
import { HEAD } from './scene.mjs';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
// 옮기는 동안(조밀한 재생 점) 툴 끝과 머리 구 겉면 사이 최소 거리, cm. 조밀한 점은 관절 0.01rad 간격이라(lib/timing.js) 점 사이 최솟값을 놓쳐도 그 차이는 점 간격 안이다.
// 로봇 전체(lib/metrics.js person_cm 처럼 구 근사)가 아니라 툴 끝을 쓰는 이유: 로봇 전체로 재면 가까운 곳이 대개 팔꿈치·손목이고, 그 거리는
// 목적지에서 물건을 들어 올린 자세에서 가장 작아 한 구간의 후보가 모두 같은 값이 됐다(측정 2026-10-21, 8구간 시험: 로봇 전체는 GLS>P1 89개 후보 모두 51cm,
// P1>CUP 89개 중 79개, CUP>GLS 90개 중 70개가 최댓값과 같음 / 툴 끝은 같은 구간에서 21, 37, 31개). 다가가는 속도(아래)도 툴 끝으로 잰다
export function headDistance(c, head = HEAD) {
  let d = Infinity;
  for (let i = c.moving[0]; i <= c.moving[1]; i++) d = Math.min(d, norm(sub(c.tip[i], head.c)) - head.r);
  return d * 100;
}
// 옮기는 동안 툴 끝이 머리 쪽으로 다가가는 속도 성분의 최댓값(멀어지면 0), cm/s. 구의 가장 가까운 겉면 점은 중심 쪽 방향이라 중심 방향 성분을 쓴다.
// lib/metrics.js approach_cms 와 같은 식에서 '가장 가까운 사람 표면 점'만 머리로 바꿈.
// ref: Campomaggiore et al. 2019, ICINCO pp.78-87, eq.(10) v_R = ṗ_Rᵀ (p_H − p_R)/‖p_H − p_R‖, https://www.scitepress.org/Papers/2019/78387/78387.pdf
export function headApproach(c, head = HEAD) {
  let peak = 0;
  for (let i = c.moving[0]; i < c.moving[1]; i++) {
    const dt = c.t[i + 1] - c.t[i], toH = sub(head.c, c.tip[i]), d = norm(toH);
    if (dt > 0 && d > 0) peak = Math.max(peak, dot(sub(c.tip[i + 1], c.tip[i]), toH) / d / dt);
  }
  return peak * 100;
}

export default {
  C4_cup_acc: {
    key: 'C4_cup_acc', label: { ko: '컵 최대 가속도', en: 'Peak cup acceleration' }, unit: { ko: 'm/s²', en: 'm/s²' },
    better: 'asc', decimals: 1, minDiff: 0.1, total: 'max',
    compute: (c) => {
      const [i0, i1] = c.moving; let peak = 0;
      for (let i = i0 + 1; i < i1; i++) {
        const dt0 = c.t[i] - c.t[i - 1], dt1 = c.t[i + 1] - c.t[i];
        if (!(dt0 > 0 && dt1 > 0)) continue;
        const a = [0, 1].map((k) => ((c.tip[i + 1][k] - c.tip[i][k]) / dt1 - (c.tip[i][k] - c.tip[i - 1][k]) / dt0) / ((dt0 + dt1) / 2));
        peak = Math.max(peak, Math.hypot(...a));
      }
      return peak;
    },
    text: {
      ko: { note: '컵 최대 가속도: 이동 중 컵이 수평 방향으로 받은 가장 큰 가속도.', ask: '컵 최대 가속도가 가장 작은 경로는?', best: '컵을 가장 부드럽게 옮기는 길', bar: '부드러운 이동', type: '부드러운 운반형', line: '컵의 급격한 움직임이 적은 경로를 자주 골랐어요', title: '부드러운 운반자', about: ['컵 최대 가속도가 작은 쪽을 고른 정도가 가장 컸어요.', '구간마다 고른 카드의 컵 가속도 순위를 평균한 값이에요.'] },
      en: { note: 'Peak horizontal acceleration of the cup while moving.', ask: 'Which route has the lowest cup acceleration?', best: 'the gentlest route', bar: 'Gentle motion', type: 'Gentle carrier', line: 'You often chose gentler cup motions.', title: 'The Gentle Carrier', about: ['You leaned toward lower cup acceleration.', 'This averages the rank of your choices on cup acceleration.'] },
    },
  },
  C4_object_clearance_cm: {
    key: 'C4_object_clearance_cm',
    label: { ko: '컵과의 최소 거리', en: 'Min. distance to cup' },
    unit: { ko: 'cm', en: 'cm' },
    better: 'desc', decimals: 0, minDiff: 1, total: 'min', preferRange: 1,
    compute: (c) => {
      const [i0, i1] = c.moving, start = c.tip[i0];
      const route = c.sweep.filter((s, i) => s.moving && i >= i0 && i <= i1 && norm(sub(c.tip[i], start)) >= 0.08);
      const samples = route.length ? route : c.sweep.filter((s) => s.moving);
      return Math.min(...samples.map((s) => s.obstacle)) * 100;
    },
    text: {
      ko: {
        note: '이동 중 로봇과 주변 물체 사이의 최소 거리.',
        ask: '주변 물체와 최소 거리가 가장 큰 경로는?', best: '주변 물체에서 가장 멀리 움직이는 길', bar: '물체와 거리',
        type: '주변 물체 거리형', line: '이번에는 주변 물체와 거리를 두는 경로를 자주 골랐어요', title: '세심한 이동 관리자',
        about: ['카드 숫자 가운데 주변 물체와 최소 거리가 큰 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 주변 물체와 최소 거리에서 몇 등이었는지를 평균한 값이에요.'],
      },
      en: {
        note: 'Minimum distance between the moving robot and the cup on the supply table.',
        ask: 'Which route has the largest minimum distance to the cup?', best: 'the route farthest from the cup', bar: 'Cup clearance',
        type: 'Cup-clearance first', line: 'You often chose routes farther from the cup.', title: 'The Careful Mover',
        about: ['You leaned most toward a larger minimum distance to the cup.', 'This score averages how your chosen card ranked on cup clearance.'],
      },
    },
  },
  C4_head_cm: {
    key: 'C4_head_cm', label: { ko: '머리와 최소 거리', en: 'Min. distance to head' }, unit: { ko: 'cm', en: 'cm' },
    // minDiff: 카드에 보이는 가장 작은 차이(1cm). lib/metrics.js person_cm 과 같은 이유(지각 문턱값 근거 없음)
    better: 'desc', decimals: 0, minDiff: 1, total: 'min',
    compute: (c) => headDistance(c),
    text: {
      ko: { note: '머리와 최소 거리: 옮기는 동안 툴 끝(그리퍼 손가락 끝)과 사람 머리 사이 가장 짧은 거리. 머리를 공 모양으로 근사해 잼. 팔의 다른 부분은 이보다 머리에 더 가까울 수 있음.', ask: '머리와 최소 거리가 가장 큰 경로는?', best: '머리에서 가장 먼 길', bar: '머리와 거리',
        type: '머리 거리형', line: '이번에는 사람 머리에서 멀리 떨어진 경로를 자주 골랐어요', title: '얼굴을 배려하는 도우미',
        about: ['카드 숫자 가운데 머리와 최소 거리가 큰 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 머리와 최소 거리에서 몇 등이었는지를 평균한 값이에요. 화면의 거리가 멀다고 실제로 더 안전하다는 뜻은 아니에요.'] },
      en: { note: 'Min. distance to head: the shortest distance between the tool tip (the gripper fingertips) and the person\'s head while moving. The head is approximated by a sphere. Other parts of the arm may come closer to the head than this.', ask: 'Which route has the largest min. distance to the head?', best: 'the route farthest from the head', bar: 'Distance to head',
        type: 'Head distance first', line: 'This time, you often chose routes farther from the person\'s head.', title: 'The Face-Minding Helper',
        about: ['Of the card numbers, you leaned most toward a larger minimum distance to the head.', 'This score averages how your chosen card ranked on min. distance to the head in each segment. A larger distance on screen does not mean the route is actually safer.'] },
    },
  },
  C4_head_approach_cms: {
    key: 'C4_head_approach_cms', label: { ko: '머리 쪽 최고 속도', en: 'Peak speed toward head' }, unit: { ko: 'cm/s', en: 'cm/s' },
    better: 'asc', decimals: 0, minDiff: 1, total: 'max',   // minDiff: 보이는 가장 작은 차이(위와 같은 이유)
    compute: (c) => headApproach(c),
    text: {
      ko: { note: '머리 쪽 최고 속도: 옮기는 동안 툴 끝이 사람 머리 쪽으로 다가가는 속도 중 가장 빠른 값(멀어질 때는 0).', ask: '머리 쪽 최고 속도가 가장 작은 경로는?', best: '머리 쪽으로 가장 느리게 다가가는 길', bar: '머리 쪽 느린 접근',
        type: '머리 쪽 느린 접근형', line: '이번에는 머리 쪽으로 천천히 다가가는 경로를 자주 골랐어요', title: '조용히 다가가는 도우미',
        about: ['카드 숫자 가운데 머리 쪽 최고 속도가 작은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 머리 쪽 최고 속도에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Peak speed toward head: the fastest speed at which the tool tip moves toward the person\'s head while moving (0 when moving away).', ask: 'Which route has the lowest peak speed toward the head?', best: 'the route that approaches the head most slowly', bar: 'Slow toward head',
        type: 'Slow toward head', line: 'This time, you often chose routes that move toward the head slowly.', title: 'The Quiet Approacher',
        about: ['Of the card numbers, you leaned most toward a lower peak speed toward the head.', 'This score averages how your chosen card ranked on peak speed toward the head in each segment.'] },
    },
  },
};
