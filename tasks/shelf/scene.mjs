// 작업 'shelf'(콘셉트): 로봇 앞쪽 300°를 두른 선반 틀(기둥, 가로대), 위에서 내려온 봉, 낮은 상자. 기둥 사이 열마다 칸이 있고 툴을 칸에 넣는다.
// 모든 작업이 함께 쓰는 연습 화면(practice)도 이 장면에 있다. 좌표는 로봇 받침 기준(m, z 가 위). 모양 규칙은 tasks/index.mjs 맨 위.
const deg = Math.PI / 180;
const polar = (r, th, z) => [r * Math.cos(th), r * Math.sin(th), z];
const radial = (th, tilt) => [Math.cos(th) * Math.cos(tilt), Math.sin(th) * Math.cos(tilt), -Math.sin(tilt)];

// 60° 간격 기둥 6개 사이에 열 5개. 뒤쪽은 받침 케이블 쪽이고, 비워 두어야 J1 이 앞쪽으로만 돈다. 열 사이에는 위에서 내려온 봉과 상자를 둬서
// 옮기는 길에 따라 가까이 지나기도, 돌아가기도 하게 한다(목적지 자체는 기둥에서 30° 떨어져 넉넉함).
export const N_COL = 5, SPAN = 300 * deg, R_POST = 0.76, POST_H = 1.0, BEAM_Z = [0.40, 0.85];   // 가로대는 손목이 지나는 높이를 피해 칸 사이에
const colAt = (k) => -SPAN / 2 + ((k + 0.5) * SPAN) / N_COL;   // 열 가운데 각도: -120, -60, 0, 60, 120
const postAt = (k) => -SPAN / 2 + (k * SPAN) / N_COL;          // 기둥: -150, -90, -30, 30, 90, 150
const rods = [], boxes = [];
for (let k = 0; k <= N_COL; k++) {
  const a = polar(R_POST, postAt(k), 0);
  rods.push({ a, b: [a[0], a[1], POST_H], r: 0.025, kind: 'post' });
  if (k === N_COL) break;
  const b = polar(R_POST, postAt(k + 1), 0);
  for (const z of BEAM_Z) rods.push({ a: [a[0], a[1], z], b: [b[0], b[1], z], r: 0.018, kind: 'beam' });
}
for (const th of [-30, 90]) rods.push({ a: polar(0.50, th * deg, 1.05), b: polar(0.50, th * deg, 0.85), r: 0.02, kind: 'hanging' });   // 위에서 내려온 봉(열 사이)
const crate = (r, th, sx, sy, sz) => { const c = polar(r, th, 0); boxes.push({ min: [c[0] - sx / 2, c[1] - sy / 2, 0], max: [c[0] + sx / 2, c[1] + sy / 2, sz], kind: 'crate' }); };
// 낮은 상자(열 사이). 팔뚝이 옆으로 비켜 있어(윗단은 열의 +30°, 아랫단은 -30° 쪽) 높으면 이웃 목적지 자세와 부딪힌다
crate(0.50, -90 * deg, 0.12, 0.12, 0.06);
crate(0.50, 30 * deg, 0.12, 0.12, 0.06);

// 칸: 열마다 아랫단(15cm)·윗단(60cm), 툴은 칸 안쪽으로 20° 숙여 들어간다(G1..G10, 홀수 아랫단).
// 칸에서 툴 축을 따라 빠져나오는 공통 직선 0.25m: 0.16 이면 윗단 G4·G8 의 직선 끝 자세가 위에서 내려온 봉과 6.5cm 라
// 그 목적지를 지나는 구간은 모든 후보의 여유 거리가 그 값에 묶였다. 더 빼면 손목이 봉에서 멀어진다(0.25 면 11.4cm)
const TILT = 20 * deg, R_GOAL = 0.68, DEPART = 0.25;
export const BAYS = Array.from({ length: 2 * N_COL }, (_, i) => {
  const th = colAt(Math.floor(i / 2));
  return { id: `G${i + 1}`, pos: polar(R_GOAL, th, i % 2 ? 0.60 : 0.15), dir: radial(th, TILT), approach: DEPART };
});
// 목적지 5곳(owner 결정 2026-10-21: 작업마다 5곳): 열마다 하나씩(틀의 다섯 열을 모두 씀) 고르는 32가지 중, 10곳 판 데이터
// (m0609-3, git show 46dc0a5:public/data/paths.json)의 카드 묶음으로 잰 D 기준이 가장 큰 조합. 조합마다 그 5곳의 25구간 50묶음으로
// scripts/make_paths.mjs summary 와 같은 log det per set(log det Σ(1/J)Σ(x−x̄)(x−x̄)ᵀ − 3 log 묶음 수)을 잼(측정 2026-10-21):
// G2,G4,G6,G7,G10 = 10.863(1위), 10곳 전체 10.274, 아랫단·윗단을 번갈아 고른 두 조합 10.675(4위)·9.203(32위).
// 이 5곳으로 다시 계산한 결과(m0609-4)는 10.879. 경로 계산은 이 5곳으로 묶음을 다시 고른다
const PICK = ['G2', 'G4', 'G6', 'G7', 'G10'];
const NAMES = { ko: ['가', '나', '다', '라', '마'], en: ['a', 'b', 'c', 'd', 'e'] };   // 영어는 카드 이름(A/B/C)과 겹치지 않게 소문자

const TOOL_LEN = 0.10, TOOL_R = 0.012;   // 게임용 단순 막대 툴(실제 두산 부품이 아닌 콘셉트). m0609-3 과 같은 값

export default {
  id: 'shelf',
  name: { ko: '선반 칸', en: 'Shelf bays' },
  intro: {
    ko: '로봇이 선반 틀의 칸 다섯 곳에 차례로 막대 툴을 넣습니다. 칸마다 넣고 빼는 직선은 모든 경로가 같고, 칸과 칸 사이를 옮기는 길만 다릅니다.',
    en: 'The robot puts its bar tool into five bays of the shelf frame, one after another. Going into and out of each bay is the same straight line for every route; only the way between bays differs.',
  },
  robot: 'm0609',
  base: { surface: [1.9, 1.9] },   // 받침이 놓인 작업대 크기(m). 받침은 늘 원점에 고정(이동 받침, 다른 팔 위 없음)
  tool: {
    tcp: TOOL_LEN,
    shapes: [{ type: 'cylinder', r: TOOL_R, z0: 0, z1: TOOL_LEN, color: '#3a3f47' }],
    spheres: [TOOL_R, 0.03, 0.05, 0.07, TOOL_LEN - TOOL_R].map((z) => [0, 0, z, TOOL_R]),   // m0609-3 의 막대 툴 충돌 구 그대로
  },
  obstacles: { rods, boxes },
  people: [],
  start: { pos: polar(0.15, -20 * deg, 0.50), dir: [0, 0, -1] },   // 받침 앞에서 툴이 아래를 보는 대기 자세(출발 구간이 모두 되도록 후보 비교로 고름)
  goals: PICK.map((id, k) => ({ ...BAYS.find((g) => g.id === id), name: { ko: NAMES.ko[k], en: NAMES.en[k] } })),
  // 모든 작업이 함께 쓰는 연습 한 화면: 틀 안쪽(칸 밖), 장애물에서 떨어진 두 점
  practice: { from: { pos: polar(0.40, -60 * deg, 0.30), dir: radial(-60 * deg, TILT) }, to: { pos: polar(0.40, 60 * deg, 0.30), dir: radial(60 * deg, TILT) } },
  metrics: ['time_s', 'motion_cm', 'clearance_cm'],
  demo: ['start', 'G6'],   // 작업 소개 화면에서 반복 재생하는 구간(관절 보간 경로). 가운데 열이라 앞에서 잘 보임
  // 카메라 시점(로봇 좌표): 뒤쪽은 틀이 없어 앞쪽 목적지가 잘 보인다
  views: {
    back: { pos: [-1.6, -0.45, 1.7], target: [0.15, 0, 0.3] },
    top: { pos: [0.05, 0, 2.7], target: [0.05, 0, 0.2] },
    side: { pos: [0.2, -2.3, 0.95], target: [0.15, 0, 0.35] },
  },
};
