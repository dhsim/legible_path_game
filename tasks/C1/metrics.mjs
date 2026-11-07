// 작업 C1 전용 카드 숫자(lib/metrics.js 와 같은 모양, ctx 모양도 그 파일 맨 위). 칼끝 = 툴 끝(tip).
// 칼을 건네는 로봇은 칼끝을 받는 사람에게서 돌려야 하고(칼끝을 사람 쪽으로 내미는 것은 위험하고 잘못된 의도로 읽힘), 날카로운 끝이 사람 쪽으로 빠르게 오면
// 사람이 두려움을 느낄 수 있다. 그래서 '칼끝이 몸에 얼마나 가까이 지나는가'와 '칼끝이 사람 쪽으로 얼마나 빠르게 다가가는가'를 카드 숫자로 보여 준다.
// ref: Ortenzi et al. 2021, IEEE T-RO, 'Object Handovers: a Review for Robotics' §V ('pointing the tip of a knife away'; 'handing over a knife by offering
//      its handle ... more acceptable than thrusting a blade to one's partner'), https://arxiv.org/pdf/2007.12952
// ref: Lu et al. 2022, HFES 66(1):537-541 ('if a co-robot with a sharp end effector moves quickly toward a worker ... workers could feel fear'),
//      https://par.nsf.gov/servlets/purl/10417872
// 처음 셋째 숫자였던 '칼끝이 사람을 향한 시간'(칼끝에서 날 방향 반직선이 사람에 닿는 시간)은 뺐다: 이상하게 돌아가는 길을 빼고 자연스러운 후보만 남기면
// 칼끝이 늘 아래를 향해 25구간 중 7구간에서 모든 후보가 0초였다. '칼끝이 사람 쪽으로 다가가는 최고 속도'는 같은 후보에서 구간마다 15~71 cm/s(중앙값 37)
// 차이가 나고 이동 시간과 거의 무관하다(구간 안 상관 중앙값 0.02). 측정 2026-11-07, 구간마다 자연스러운 후보 19~95개(중앙값 43)
import { METRICS } from '../../lib/metrics.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const range = ({ moving: [i0, i1] }) => Array.from({ length: i1 - i0 + 1 }, (_, k) => i0 + k);

export default {
  // 옮기는 동안 칼끝과 사람 모형 겉면 사이 가장 짧은 거리(cm). 조밀한 재생 점(관절 0.01rad 간격)에서 잰다
  C1_blade_cm: {
    key: 'C1_blade_cm', label: { ko: '칼끝–몸 최소 거리', en: 'Min. knife tip to body' }, unit: { ko: 'cm', en: 'cm' },
    // minDiff: 카드에 보이는 가장 작은 차이(1cm). 지각 문턱값 근거가 없어 보이는 차이는 모두 비교에 넣는다(lib/metrics.js person_cm 과 같은 이유)
    better: 'desc', decimals: 0, minDiff: 1, total: 'min',
    compute: (c) => Math.min(...range(c).map((i) => { const q = c.personPoint(c.tip[i]); return q ? norm(sub(q, c.tip[i])) : Infinity; })) * 100,
    text: {
      ko: { note: '칼끝–몸 최소 거리: 옮기는 동안 칼끝과 사람 몸(모형) 사이 가장 짧은 거리.', ask: '칼끝–몸 최소 거리가 가장 큰 경로는?', best: '칼끝이 몸에서 가장 먼 길', bar: '칼끝 거리',
        type: '칼끝 거리형', line: '이번에는 칼끝이 몸에서 멀리 지나는 경로를 자주 골랐어요', title: '날을 멀리 두는 조력자',
        about: ['카드 숫자 가운데 칼끝–몸 최소 거리가 큰 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 칼끝–몸 최소 거리에서 몇 등이었는지를 평균한 값이에요. 화면의 거리가 멀다고 실제로 더 안전하다는 뜻은 아니에요.'] },
      en: { note: 'Min. knife tip to body: the shortest distance between the knife tip and the person\'s body (model) while moving.', ask: 'Which route has the largest min. knife tip to body distance?', best: 'the route that keeps the knife tip farthest from the body', bar: 'Tip distance',
        type: 'Tip distance first', line: 'This time, you often chose routes that keep the knife tip away from the body.', title: 'The Blade-Aware Helper',
        about: ['Of the card numbers, you leaned most toward a larger minimum distance between the knife tip and the body.', 'This score averages how your chosen card ranked on min. knife tip to body distance in each segment. A larger distance on screen does not mean the route is actually safer.'] },
    },
  },
  // 옮기는 동안 칼끝이 가장 가까운 사람 겉면 점 쪽으로 다가가는 속도 성분의 최댓값(멀어지면 0), cm/s. 계산은 lib/metrics.js approach_cms 와 같고(툴 끝 = 칼끝) 글만 칼에 맞춤.
  // ref: Campomaggiore et al. 2019, ICINCO pp.78-87, eq.(10) v_R = ṗ_Rᵀ (p_H − p_R)/‖p_H − p_R‖, https://www.scitepress.org/Papers/2019/78387/78387.pdf
  C1_tip_approach_cms: {
    key: 'C1_tip_approach_cms', label: { ko: '칼끝 접근 최고 속도', en: 'Peak knife-tip speed toward person' }, unit: { ko: 'cm/s', en: 'cm/s' },
    better: 'asc', decimals: 0, minDiff: 1, total: 'max',   // minDiff: 보이는 가장 작은 차이(C1_blade_cm 과 같은 이유)
    compute: (c) => METRICS.approach_cms.compute(c),
    text: {
      ko: { note: '칼끝 접근 최고 속도: 옮기는 동안 칼끝이 가장 가까운 사람 몸 쪽으로 다가가는 속도 중 가장 빠른 값(멀어질 때는 0).', ask: '칼끝 접근 최고 속도가 가장 작은 경로는?', best: '칼끝이 사람 쪽으로 가장 천천히 다가가는 길', bar: '칼끝 느린 접근',
        type: '칼끝 천천히형', line: '이번에는 칼끝이 사람 쪽으로 천천히 다가가는 경로를 자주 골랐어요', title: '칼끝을 천천히 내미는 조력자',
        about: ['카드 숫자 가운데 칼끝 접근 최고 속도가 작은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 칼끝 접근 최고 속도에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Peak knife-tip speed toward person: the fastest speed at which the knife tip moves toward the nearest part of the person while moving (0 when moving away).', ask: 'Which route has the lowest peak knife-tip speed toward the person?', best: 'the route whose knife tip approaches the person most slowly', bar: 'Slow tip approach',
        type: 'Slow knife tip', line: 'This time, you often chose routes whose knife tip approaches the person slowly.', title: 'The Gentle Blade Handler',
        about: ['Of the card numbers, you leaned most toward a lower peak knife-tip speed toward the person.', 'This score averages how your chosen card ranked on peak knife-tip speed toward the person in each segment.'] },
    },
  },
};
