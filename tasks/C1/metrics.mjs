// 작업 C1 전용 카드 숫자(lib/metrics.js 와 같은 모양, ctx 모양도 그 파일 맨 위). 칼끝 = 툴 끝(tip), 날 방향 = 툴 축(axis).
// 칼을 건네는 로봇은 칼끝을 받는 사람에게서 돌려야 하고(칼끝을 사람 쪽으로 내미는 것은 위험하고 잘못된 의도로 읽힘), 날카로운 끝이 사람 쪽으로 오면
// 사람이 두려움을 느낄 수 있다. 그래서 '칼끝이 몸에 얼마나 가까이 지나는가'와 '칼끝이 사람을 얼마나 오래 향하는가'를 카드 숫자로 보여 준다.
// ref: Ortenzi et al. 2021, IEEE T-RO, 'Object Handovers: a Review for Robotics' §V ('pointing the tip of a knife away'; 'handing over a knife by offering
//      its handle ... more acceptable than thrusting a blade to one's partner'), https://arxiv.org/pdf/2007.12952
// ref: Lu et al. 2022, HFES 66(1):537-541 ('if a co-robot with a sharp end effector moves quickly toward a worker ... workers could feel fear'),
//      https://par.nsf.gov/servlets/purl/10417872
import scene from './scene.mjs';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const range = ({ moving: [i0, i1] }) => Array.from({ length: i1 - i0 + 1 }, (_, k) => i0 + k);

function pointSeg(p, a, b) {   // 점 p 와 선분 ab 사이 거리
  const ab = sub(b, a), L = dot(ab, ab), t = L > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L)) : 0;
  return norm(sub(p, add(a, mul(ab, t))));
}
// 두 선분 p1q1, p2q2 사이 최소 거리. |(p1 + s d1) − (p2 + t d2)|² 는 (s, t) ∈ [0,1]² 에서 볼록이라 최솟값은 안쪽 정류점이거나 네 변(한 매개변수를 0 이나 1 로
// 고정 = 끝점과 선분 사이 거리) 위에 있다. 평행하면 안쪽 정류점이 없거나 변 위 값과 같으므로 변만 본다
export function segSeg(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), b = dot(d1, d2), c = dot(d1, r), f = dot(d2, r), den = a * e - b * b;
  let best = Math.min(pointSeg(p1, p2, q2), pointSeg(q1, p2, q2), pointSeg(p2, p1, q1), pointSeg(q2, p1, q1));
  if (den > 1e-12 * a * e) {
    const s = (b * f - c * e) / den, t = (a * f - b * c) / den;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) best = Math.min(best, norm(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t)))));
  }
  return best;
}

// 칼끝에서 날 방향으로 그은 반직선. 탁자 윗면(z = 0, base.surface 안)에 닿으면 거기서 끝난다(탁자 아래는 가려짐). 칼꽂이(높이 12cm, 받침 바로 앞)에
// 가리는 것은 따지지 않는다: 사람은 칼꽂이 너머 +x 쪽이고 칼꽂이 위 칼끝은 아래를 향해 탁자에서 끝난다
// 탁자에 막히지 않으면 RAY_MAX 까지: 장면 어디서든 사람까지 거리보다 길다(측정: 칼끝은 받침에서 J2 높이 0.1345 + 팔 0.9 + 툴 0.357 = 1.39m 안,
// 사람 모형은 받침에서 1.15m 안(머리 겉면, node 로 부품 끝점+반지름 최댓값) → 둘 사이 2.54m 미만)
export const RAY_MAX = 3;
export function rayEnd(p, d, surface = scene.base.surface) {
  let t = RAY_MAX;
  if (d[2] < 0) {
    const s = -p[2] / d[2], q = add(p, mul(d, s));
    if (s >= 0 && Math.abs(q[0]) <= surface[0] / 2 && Math.abs(q[1]) <= surface[1] / 2) t = Math.min(t, s);
  }
  return add(p, mul(d, t));
}
// 반직선이 사람 모형(캡슐 { a, b, r }, 구 { c, r })에 닿는지. 원뿔 각도·거리 문턱값 대신 모형 겉면과의 교차를 그대로 쓴다(근거 없는 문턱값이 필요 없음)
export function hitsPerson(p, d, parts = scene.people.flatMap((h) => h.parts), surface = scene.base.surface) {
  const e = rayEnd(p, d, surface);
  return parts.some((o) => (o.c ? segSeg(p, e, o.c, o.c) : segSeg(p, e, o.a, o.b)) <= o.r);
}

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
  // 옮기는 동안 칼끝에서 날 방향으로 그은 반직선이 사람 모형에 닿는 시간(s). 조밀한 점 사이 시간을 두 끝의 판정 평균으로 더한다(사다리꼴)
  C1_aimed_s: {
    key: 'C1_aimed_s', label: { ko: '칼끝이 사람을 향한 시간', en: 'Time tip points at person' }, unit: { ko: '초', en: 's' },
    better: 'asc', decimals: 1, minDiff: 0.1, total: 'sum',   // minDiff: 보이는 가장 작은 차이(0.1초, C1_blade_cm 과 같은 이유)
    compute: (c) => {
      const idx = range(c), hit = idx.map((i) => hitsPerson(c.tip[i], c.axis[i]));
      let s = 0;
      for (let k = 1; k < idx.length; k++) s += ((hit[k - 1] + hit[k]) / 2) * (c.t[idx[k]] - c.t[idx[k - 1]]);
      return s;
    },
    text: {
      ko: { note: '칼끝이 사람을 향한 시간: 옮기는 동안 칼끝에서 날 방향으로 그은 직선이 사람 몸(모형)에 닿는 시간(탁자에 막히면 세지 않음).', ask: '칼끝이 사람을 향한 시간이 가장 짧은 경로는?', best: '칼끝이 사람을 가장 덜 향하는 길', bar: '칼끝 돌림',
        type: '칼끝 돌림형', line: '이번에는 칼끝이 사람을 덜 향하는 경로를 자주 골랐어요', title: '칼끝을 돌리는 배려자',
        about: ['카드 숫자 가운데 칼끝이 사람을 향한 시간이 짧은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 칼끝이 사람을 향한 시간에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Time tip points at person: how long, while moving, the line drawn from the knife tip along the blade hits the person\'s body (model); not counted when the table blocks it.', ask: 'Which route has the shortest time the tip points at the person?', best: 'the route that points the knife tip at the person least', bar: 'Tip turned away',
        type: 'Tip away first', line: 'This time, you often chose routes that point the knife tip at the person less.', title: 'The Tip-Turning Partner',
        about: ['Of the card numbers, you leaned most toward less time with the knife tip pointing at the person.', 'This score averages how your chosen card ranked on the time the tip points at the person in each segment.'] },
    },
  },
};
