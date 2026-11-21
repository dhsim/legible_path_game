// 작업 C3 전용 지표(lib/metrics.js 와 같은 모양). 손님 시야 밖 시간.
import { EYE, FACING } from './scene.mjs';

// 손님이 눈을 돌리고 고개는 거의 돌리지 않고 보는 범위(primary maximum field of view): 정상 시선(수평 아래 15°)에서 좌우 35°, 위 40°, 아래 20°.
// 수평에서 재면 위 25°, 아래 35°. 좌우는 수평면에서, 위아래는 수직면에서 잰 각도(그림 1)로 본다. 가림(로봇 몸이 툴 끝을 가리는 것)은 따지지 않는다.
// ref: FAA AC 23.1311-1C §15.2-15.3, Figure 1 ('normal line-of-sight established at 15 degrees below the horizontal plane',
//      'Primary maximum FOV ... eye rotation and minimal head rotation ... +/-35 degrees horizontal, and +40 degrees up and -20 degrees down vertical'),
//      https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC%2023.1311-1C.pdf
export const FOV = { side: 35, up: 40 - 15, down: 20 + 15 };   // °, 수평 기준
const deg = 180 / Math.PI;
// p 가 그 범위 안인지(eye, facing: 눈 위치, 수평 정면 방향 단위 벡터)
export function inView(p, eye = EYE, facing = FACING) {
  const v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const ahead = v[0] * facing[0] + v[1] * facing[1], across = v[0] * facing[1] - v[1] * facing[0];   // 수평면에서 정면·옆 성분
  const side = Math.atan2(Math.abs(across), ahead) * deg, el = Math.atan2(v[2], Math.hypot(v[0], v[1])) * deg;
  return side <= FOV.side && el <= FOV.up && el >= -FOV.down;
}
// 옮기는 동안 툴 끝이 범위 밖에 있던 시간(s): 조밀한 재생 점 사이 구간마다 가운데 점으로 판정해 그 구간 시간을 더한다
export function outOfViewTime(c, eye = EYE, facing = FACING) {
  let s = 0;
  for (let i = c.moving[0]; i < c.moving[1]; i++) {
    const a = c.tip[i], b = c.tip[i + 1];
    if (!inView([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], eye, facing)) s += c.t[i + 1] - c.t[i];
  }
  return s;
}

// 식기를 든 구간의 툴 끝 최대 가속도. 급격한 방향·속도 변화가 적은 경로를 구분하는 운반 안정성 지표다.
export function peakItemAcc(c) {
  let peak = 0;
  const [begin, end] = c.moving;
  for (let i = begin + 1; i < end; i++) {
    const dt0 = c.t[i] - c.t[i - 1], dt1 = c.t[i + 1] - c.t[i];
    if (dt0 <= 0 || dt1 <= 0) continue;
    const v0 = c.tip[i].map((x, k) => (x - c.tip[i - 1][k]) / dt0);
    const v1 = c.tip[i + 1].map((x, k) => (x - c.tip[i][k]) / dt1);
    const dt = (dt0 + dt1) / 2;
    peak = Math.max(peak, Math.hypot(...v1.map((x, k) => (x - v0[k]) / dt)));
  }
  return peak;
}

export default {
  C3_item_acc: {
    key: 'C3_item_acc', label: { ko: '식기 최대 가속도', en: 'Peak item acceleration' }, unit: { ko: 'm/s²', en: 'm/s²' },
    better: 'asc', decimals: 1, minDiff: 0.1, total: 'max',
    compute: (c) => peakItemAcc(c),
    text: {
      ko: { note: '식기 최대 가속도: 식기를 들고 수거함으로 옮기는 동안 툴 끝의 가속도가 가장 컸던 값. 값이 작을수록 움직임이 덜 급격합니다.',
        ask: '식기를 가장 부드럽게 옮기는 경로는?', best: '식기 최대 가속도가 가장 낮은 길', bar: '부드러운 운반',
        type: '안정 운반형', line: '이번에는 식기를 덜 급격하게 움직이는 경로를 자주 골랐어요', title: '차분한 테이블 정리',
        about: ['카드 숫자 가운데 식기 최대 가속도가 낮은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 식기 최대 가속도에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Peak item acceleration: the largest tool-tip acceleration while carrying an item to the collection bin. Lower values mean less abrupt motion.',
        ask: 'Which route carries the item most smoothly?', best: 'the route with the lowest peak item acceleration', bar: 'Smooth carrying',
        type: 'Stable carrier', line: 'This time, you often chose routes that moved the item less abruptly.', title: 'The Steady Table Clearer',
        about: ['Of the card numbers, you leaned most toward lower peak item acceleration.', 'This score averages how your chosen card ranked on peak item acceleration in each segment.'] },
    },
  },
  // 작업자 시야 안에서 다가온 툴(end effector)이 시야 밖보다 피부 전도(스트레스 지표)가 낮았다는 연구를 따라, 툴이 손님 시야 밖에 있던 시간을 보여 준다.
  // ref: Lu et al. 2022, Proc. HFES 66(1):537-541, 'end effector approaching within workers view ... led to a significantly lower skin conductance',
  //      https://par.nsf.gov/servlets/purl/10417872
  C3_out_of_view_s: {
    key: 'C3_out_of_view_s', label: { ko: '손님 시야 밖 시간', en: "Time out of customer's view" }, unit: { ko: '초', en: 's' },
    // minDiff: 카드에 보이는 가장 작은 차이(0.1초). 지각 문턱값 근거가 없어 보이는 차이는 모두 비교에 넣는다(lib/metrics.js person_cm 과 같은 이유)
    // preferRange: 묶음 안에서 이 숫자가 보이는 만큼(0.1초)이라도 다른 묶음을 먼저 씀. 측정: 없이 계산하면(node scripts/make_paths.mjs --task C3 --workers 4)
    // 접시↔머그 묶음 4개(50개 중)가 세 카드 모두 0.0초였다. 두 물건이 손님 앞이라 시야 밖으로 도는 길은 더 느리고 접시 끝점 때문에 손님에서 더 멀지도 않아,
    // 정보량 기준(D)이 그 숫자가 같은 묶음을 골랐다. 묶음 안에서 같은 숫자는 선택에서 그 효과를 잴 수 없다(test/paths.test.js preferRange 검사와 같은 이유)
    better: 'asc', decimals: 1, minDiff: 0.1, total: 'sum', preferRange: 0.1,
    compute: (c) => outOfViewTime(c),
    text: {
      ko: { note: '손님 시야 밖 시간: 옮기는 동안 툴 끝이, 앞을 보고 앉은 손님이 고개를 거의 돌리지 않고 볼 수 있는 범위(정면에서 좌우 35°, 수평에서 위 25°·아래 35°) 밖에 있던 시간.',
        ask: '손님 시야 밖 시간이 가장 짧은 경로는?', best: '손님 시야 밖에 가장 짧게 있는 길', bar: '보이는 움직임',
        type: '보이는 경로형', line: '이번에는 손님 시야 밖에 덜 머무는 경로를 자주 골랐어요', title: '눈앞에서 일하는 직원',
        about: ['카드 숫자 가운데 손님 시야 밖 시간이 짧은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 손님 시야 밖 시간에서 몇 등이었는지를 평균한 값이에요. 손님이 실제로 무엇을 보는지는 재지 않았어요.'] },
      en: { note: "Time out of customer's view: while moving, how long the tool tip stays outside what the seated customer, looking ahead, can see without really turning the head (35° left or right of straight ahead, 25° above and 35° below horizontal).",
        ask: "Which route has the shortest time out of the customer's view?", best: "the route that spends the least time out of the customer's view", bar: 'Visible motion',
        type: 'Stays in view', line: "This time, you often chose routes that spend less time out of the customer's view.", title: 'The Server in Plain Sight',
        about: ["Of the card numbers, you leaned most toward less time out of the customer's view.", "This score averages how your chosen card ranked on time out of the customer's view in each segment. Where the customer actually looks was not measured."] },
    },
  },
};
