// 작업 C2 전용 지표(모양은 lib/metrics.js 와 같음, ctx 설명도 거기). key 는 'C2_' 로 시작.
import { CUP } from './scene.mjs';

// 컵 가운데의 수평 가속도 최댓값(m/s², 세계 좌표의 수평 성분). 옮기는 동안만 잰다(똑바로 들고 내리는 공통 직선은 수직이고 모든 후보가 같음).
// 왜 수평 성분인가: 출렁임 없이 옮기는 조건 (a_z + g) tanθ = a_x 에서 a_x 가 세계 좌표의 수평 가속도, θ 가 용기 기울기다(수직 가속도는 g 를 키우거나 줄일 뿐).
// 카드는 이 식의 두 재료를 따로 보여 준다: θ 의 최댓값 = tilt_deg, a_x 의 최댓값 = 이 지표. 컵 기준 옆 방향 힘(기울기와 가속도를 합친 값)은 tilt_deg 와 겹쳐 쓰지 않음.
// 이 지표는 액체의 출렁임이나 넘침을 계산하지 않는다(카드 설명도 가속도만 말함).
// ref: Cabral Muchacho et al. 2022 IROS, 'A Solution to Slosh-free Robot Trajectory Optimization' 식(1), https://arxiv.org/pdf/2210.12614
// ref: Toth et al. 2024, Acta Mechanica 235(12):7039-7058, doi:10.1007/s00707-024-04068-w ('waiter-tray' 방법은 'only seeks to minimize lateral acceleration',
//      'the lateral accelerations of the liquid are greatly reduced, thereby efficiently reducing sloshing excitation'), https://link.springer.com/article/10.1007/s00707-024-04068-w
// 재는 점: 툴 끝(컵 바닥)에서 툴 축을 거슬러 컵 높이의 절반 = 컵 가운데. 위 논문은 액체를 질량 중심의 한 점으로 본다(Cabral Muchacho 2022 III-D, 점질량 모형).
// 그 점의 위치는 논문이 정하지 않으므로 기하로 정함: 컵(원기둥)에 액체가 가득 차면 액체의 질량 중심은 원기둥의 도심 = 높이의 절반
// 가속도: 화면에서 재생하는 조밀한 점(시각 t)으로 잰 중앙 차분 a_i = (v_i − v_{i−1}) / ((t_{i+1} − t_{i−1}) / 2), v_i = (p_{i+1} − p_i) / (t_{i+1} − t_i).
// 세 점 i−1, i, i+1 이 모두 옮기기 구간 [i0, i1] 안인 i 만 쓴다(공통 직선 쪽 점은 섞지 않음)
const center = (c, i) => c.tip[i].map((v, k) => v - c.axis[i][k] * (CUP.h / 2));
export function peakHorizontalAcc(c) {
  const [i0, i1] = c.moving;
  let peak = 0;
  for (let i = i0 + 1; i <= i1 - 1; i++) {
    const p0 = center(c, i - 1), p1 = center(c, i), p2 = center(c, i + 1), dt0 = c.t[i] - c.t[i - 1], dt1 = c.t[i + 1] - c.t[i];
    if (!(dt0 > 0 && dt1 > 0)) continue;
    const a = [0, 1].map((k) => ((p2[k] - p1[k]) / dt1 - (p1[k] - p0[k]) / dt0) / ((dt0 + dt1) / 2));
    peak = Math.max(peak, Math.hypot(a[0], a[1]));
  }
  return peak;
}

export default {
  C2_acc: {
    key: 'C2_acc', label: { ko: '컵 최대 가속도', en: 'Peak cup acceleration' }, unit: { ko: 'm/s²', en: 'm/s²' },
    // minDiff: 카드에 보이는 가장 작은 차이(0.1). 지각 문턱값 근거가 없어 보이는 차이는 모두 비교에 넣는다(lib/metrics.js person_cm 과 같은 이유)
    better: 'asc', decimals: 1, minDiff: 0.1, total: 'max',
    compute: peakHorizontalAcc,
    text: {
      ko: { note: '컵 최대 가속도: 옮기는 동안 컵 가운데가 수평 방향으로 받는 가속도 중 가장 큰 값.', ask: '컵 최대 가속도가 가장 작은 경로는?', best: '컵 가속도가 가장 작은 길', bar: '작은 가속도',
        type: '부드러운 운반형', line: '이번에는 컵 가속도가 작은 경로를 자주 골랐어요', title: '살살 나르는 운반자',
        about: ['카드 숫자 가운데 컵 최대 가속도가 작은 쪽을 고른 정도가 가장 컸어요.', '이 점수는 구간마다 고른 카드가 컵 최대 가속도에서 몇 등이었는지를 평균한 값이에요.'] },
      en: { note: 'Peak cup acceleration: the largest horizontal acceleration of the middle of the cup while moving.', ask: 'Which route has the lowest peak cup acceleration?', best: 'the route with the lowest cup acceleration', bar: 'Low acceleration',
        type: 'Gentle carrier', line: 'This time, you often chose routes with low cup acceleration.', title: 'The Gentle Carrier',
        about: ['Of the card numbers, you leaned most toward a lower peak cup acceleration.', 'This score averages how your chosen card ranked on peak cup acceleration in each segment.'] },
    },
  },
};
