// 작업 'C2'(후보): 물이 가득 든 컵 나르기. 로봇은 카운터(받침 면 z=0) 위에 고정되어 있고, 카운터 앞쪽 가장자리에 두 사람이 앉아 있다.
// 컵을 놓는 곳 5곳은 모두 카운터 위: 커피 머신 앞, 식기 건조대 칸, 가운데 쟁반, 두 사람 앞 자리. 좌표는 로봇 받침 기준(m, z 가 위). 모양 규칙은 tasks/index.mjs 맨 위.
//
// 컵은 모두 카운터 높이에 놓는다(선반 위 같은 높은 곳 없음). 경로 계산은 목적지 자세에서 툴(컵 포함) 충돌 구가 모든 장애물과 3cm 넘게 떨어져야 하므로
// (scripts/make_paths.mjs poseFor 의 c.clear > 0.03), 장애물 위에 컵을 올리면 컵이 그 면에서 3cm 넘게 떠 보인다. 카운터 면(z=0)은 장애물이 아니라 1cm 여유만 지키면 된다.
const r3 = (v) => Math.round(v * 1000) / 1000;
const IN = 0.0254;   // m/inch

// ---- 사람(앉은 성인 두 명) ----
// 크기: 미국 성인 남성 50 백분위수(NC State Ergonomics Center, 'Anthropometric Data for U.S. Adults', Gordon et al. 2014 ANSUR II 요약, 단위 inch)
// ref: https://ergocenter.ncsu.edu/wp-content/uploads/sites/358/2026/02/01-Anthropometry-Summary-Tables.pdf (8 Sitting height 36.14, 10 Sitting shoulder height 23.74,
//      11 Sitting elbow height 9.69, 13 Buttock-knee length 24.29, 17 Shoulder breadth (bideltoid) 20.04, 18 (biacromial) 16.34, 20 Chest depth 9.96,
//      21 Abdominal depth 9.88, 26 Head length 7.87, 27 Head breadth 6.06)
const SIT_H = 36.14 * IN, SHOULDER_H = 23.74 * IN, ELBOW_H = 9.69 * IN, BUTTOCK_KNEE = 24.29 * IN;
const BIDELTOID = 20.04 * IN, BIACROMIAL = 16.34 * IN, CHEST_D = 9.96 * IN, ABDOMEN_D = 9.88 * IN, HEAD_L = 7.87 * IN, HEAD_B = 6.06 * IN;
// 목 둘레: ANSUR II 남성 50 백분위수 38.7cm. ref: Fichera, Svensson & John 2026, 'How Different Is The Female Neck From Male?', ESV26-044, Table 2,
//      https://research.chalmers.se/publication/552208/file/552208_Fulltext.pdf
const NECK_C = 0.387;
// 카운터 높이 36in(914mm)에 앉는 사람마다 폭 24in(610mm) × 깊이 15in(381mm) 무릎 공간
// ref: NKBA Kitchen Planning Guidelines, Guideline 9b Seating Clearance, https://kb.nkba.org/uploads/2022/05/Kitchen-Planning-Guidelines.pdf
const SEAT_W = 24 * IN, KNEE_D = 15 * IN;
// 앉은 높이(자세 선택): 앉은 팔꿈치 높이가 카운터 면과 같게(팔꿈치를 카운터에 올릴 수 있는 높이). 의자 면 = 카운터 면 − 9.69in(0.246m)
const SEAT_Z = -ELBOW_H;
// 몸통 앞면: 무릎을 무릎 공간(381mm) 끝까지 넣으면 엉덩이~무릎 617mm − 381mm − 배 두께 251mm = −15mm(배가 가장자리를 넘음) → 가장자리에 맞춤(0)
const FRONT = Math.max(0, BUTTOCK_KNEE - KNEE_D - ABDOMEN_D);
export const EDGE_X = 0.62;   // 로봇 받침에서 카운터 앞 가장자리까지(m). 처음 둔 값 0.62 에서 목적지 자세와 25구간 3장 묶음이 모두 됨(다른 값과 비교하지 않음, 아래 측정)
// 몸통 = 세로 캡슐(지름 = 가슴 두께, 위 끝 = 어깨 높이), 어깨 = 양 어깨점(biacromial) 사이 가로 캡슐, 위팔 = 어깨 끝에서 팔꿈치(카운터 높이)까지 세로 캡슐.
// 어깨·위팔 반지름 = (bideltoid − biacromial)/2 = 4.7cm: 이 값이면 어깨 바깥 폭이 bideltoid 와 같다. 목 = 목 둘레의 원, 머리 = 구(지름 = 머리 길이와 너비의 평균)
const TORSO_R = CHEST_D / 2, ARM_R = (BIDELTOID - BIACROMIAL) / 2, NECK_R = NECK_C / (2 * Math.PI), HEAD_R = (HEAD_L + HEAD_B) / 4;
function seated(y) {
  const x = EDGE_X + FRONT + TORSO_R, sh = SEAT_Z + SHOULDER_H, side = BIACROMIAL / 2, head = SEAT_Z + SIT_H - HEAD_R;
  const P = (px, py, pz) => [r3(px), r3(py), r3(pz)];
  return {
    parts: [
      { a: P(x, y, SEAT_Z + TORSO_R), b: P(x, y, sh - TORSO_R), r: r3(TORSO_R) },
      { a: P(x, y - side, sh - ARM_R), b: P(x, y + side, sh - ARM_R), r: r3(ARM_R) },
      { a: P(x, y - side, sh - ARM_R), b: P(x, y - side, SEAT_Z + ELBOW_H), r: r3(ARM_R) },
      { a: P(x, y + side, sh - ARM_R), b: P(x, y + side, SEAT_Z + ELBOW_H), r: r3(ARM_R) },
      { a: P(x, y, sh - TORSO_R), b: P(x, y, head), r: r3(NECK_R) },
      { c: P(x, y, head), r: r3(HEAD_R) },
    ],
  };
}
const SEATS_Y = [SEAT_W / 2, -SEAT_W / 2];   // 두 사람이 나란히, 자리 폭 610mm(NKBA 9b) 씩

// ---- 툴: 위에서 컵을 쥔 집게(직접 만든 단순 도형, 실제 부품 아님) ----
// 컵: 지름 7cm × 높이 10cm('a typical mug, 7 cm in diameter and 10 cm tall')
// ref: Physics 5, s64 (2012) 'Science of Slosh' (Mayer & Krechetnikov 2012, Phys. Rev. E 85, 046117 요약), https://physics.aps.org/articles/v5/s64
export const CUP = { r: 0.035, h: 0.10 };
// 집게를 위에서 쥐는 이유: 경로 계산의 역기구학은 툴 끝 위치와 툴 축 방향만 맞추고 툴 축 둘레 회전은 정하지 않는다(scripts/make_paths.mjs ik).
// 컵 축 = 툴 축이면 컵은 축대칭이라 그 회전과 상관없이 똑바로 서고, 툴 기울기(tilt_deg)가 곧 컵 기울기다
const PALM = 0.04, CUP_TOP = 0.045, TCP = CUP_TOP + CUP.h;   // 툴 끝 = 컵 바닥 가운데(플랜지에서 0.145m)
const FINGER = { t: 0.012, w: 0.02, z0: 0.04, z1: 0.11 };     // 손가락 두 개가 컵 위쪽 70%를 양옆에서 잡음
const fy = CUP.r + FINGER.t / 2;
const tool = {
  tcp: TCP,
  shapes: [
    { type: 'box', size: [0.05, 0.09, PALM], at: [0, 0, PALM / 2], color: '#3a3f47' },
    { type: 'box', size: [FINGER.w, FINGER.t, FINGER.z1 - FINGER.z0], at: [0, fy, (FINGER.z0 + FINGER.z1) / 2], color: '#5b626c' },
    { type: 'box', size: [FINGER.w, FINGER.t, FINGER.z1 - FINGER.z0], at: [0, -fy, (FINGER.z0 + FINGER.z1) / 2], color: '#5b626c' },
    { type: 'cylinder', r: CUP.r, z0: CUP_TOP, z1: TCP, color: '#f4f1ea' },
  ],
  // 충돌 구: 도형 겉면이 구에서 1.5cm(MARGIN) 안이 되게(test/tasks.test.js). 맨 아래 구의 바닥 = 컵 바닥(툴 끝)이라 컵을 카운터에서 1cm 위까지 내릴 수 있다
  spheres: [[0, 0, 0.02, 0.045], [0, 0, 0.06, 0.045], [0, 0, 0.085, 0.04], [0, 0, TCP - CUP.r, CUP.r]],
};

// ---- 카운터 위 물건(직접 만든 단순 도형) ----
// 놓은 곳에서 컵을 똑바로 들어 올리는(내리는) 공통 직선 길이(m). 건조대 칸막이 위(0.12 + 0.006)로 컵 바닥이 MARGIN(0.015) 넘게 올라와야 하므로
// 0.126 + 0.015 − 컵 바닥 높이 0.012 = 0.129 이상. 모든 목적지가 같은 길이여야 카드 설명에 한 숫자로 나온다(make_paths common_cm)
const LIFT = 0.15;
const DOWN = [0, 0, -1];
const rods = [], boxes = [];
// 커피 머신: 컵 자리 뒤쪽 상자(at = 컵 자리). 폭·깊이·높이는 근거 없는 디자인 값이고, 높이만 카운터 위 공간 15in(381mm, NKBA Guideline 25) 안
const MACHINE = { at: [0.0, 0.50], w: 0.24, d: 0.26, h: 0.33 };
// 컵 자리에서 머신 앞면까지 0.13m: 컵을 놓은 자세에서 손목(링크 4·5)이 컵 축보다 4cm 바깥, 0.33m 높이에 있다.
// 측정(node --test test/task_C2.test.js, make_paths 의 ik·check 로 푼 목적지 자세): 0.08 이면 손목과 머신이 −1.9cm(겹침), 0.13 이면 3.1cm(목적지 자세 여유 3cm 넘음, make_paths poseFor)
const machineFront = MACHINE.at[1] + 0.13;
boxes.push({ min: [MACHINE.at[0] - MACHINE.w / 2, machineFront, 0], max: [MACHINE.at[0] + MACHINE.w / 2, machineFront + MACHINE.d, MACHINE.h], kind: 'machine', color: '#4a4f57' });
// 식기 건조대: 컵 한 칸을 네 기둥과 위 테두리로 둘러쌈. 칸 반폭 0.085 = 툴 충돌 구 반지름 0.045 + 목적지 여유 0.03 + 기둥 반지름 0.006 + 0.004,
// 높이 0.12 = 컵 높이(0.10)보다 조금 높게(디자인 값). 측정(같은 테스트): 목적지 자세에서 건조대와 최소 3.2cm
const RACK = { at: [0.0, -0.50], half: 0.085, h: 0.12, r: 0.006 };
{
  const [cx, cy] = RACK.at, h = RACK.half, c = [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]];
  c.forEach(([x, y], i) => {
    rods.push({ a: [x, y, RACK.r], b: [x, y, RACK.h], r: RACK.r, kind: 'rack', color: '#b8c4cf' });
    const [nx, ny] = c[(i + 1) % 4];
    rods.push({ a: [x, y, RACK.h], b: [nx, ny, RACK.h], r: RACK.r, kind: 'rack', color: '#b8c4cf' });
  });
}
// 쟁반: 두 자리 사이 앞쪽, 낮은 테두리만(바닥판은 그리지 않음: 바닥판 위에 놓으면 컵이 3cm 넘게 떠 보임). 크기 0.20 × 0.28m 는 디자인 값.
// 위치: 받침에서 0.30 이면 다른 목적지 자세에서 위팔(링크 2, 받침 옆으로 0.1~0.27m 나와 낮게 지남)이 테두리와 0.7cm 라 목적지 여유 3cm 를 못 넘음(측정, 같은 테스트) → 0.42
const TRAY = { at: [0.42, 0.0], hx: 0.10, hy: 0.14, r: 0.008 };
{
  const [cx, cy] = TRAY.at, c = [[cx - TRAY.hx, cy - TRAY.hy], [cx + TRAY.hx, cy - TRAY.hy], [cx + TRAY.hx, cy + TRAY.hy], [cx - TRAY.hx, cy + TRAY.hy]];
  c.forEach(([x, y], i) => { const [nx, ny] = c[(i + 1) % 4]; rods.push({ a: [x, y, TRAY.r], b: [nx, ny, TRAY.r], r: TRAY.r, kind: 'tray', color: '#a87b4f' }); });
}

// 컵 바닥 높이: 맨 아래 충돌 구 바닥 = 컵 바닥이고, 카운터 여유 1cm(make_paths TABLE_MARGIN) 위 2mm
const CUP_Z = 0.012;
// 자리 앞 컵: 가장자리에서 0.25m 안쪽(사람 앞). 앉은 사람이 앞으로 뻗어 쥐는 거리 29.76in(756mm, 같은 표 36 Forward grip reach) 안이고,
// 로봇 받침에서 0.48m(EDGE_X 0.62 − 0.25 = 0.37, 옆 0.305). 측정(node --test test/task_C2.test.js): 목적지 자세에서 사람과 8.3cm(오른쪽)·15.3cm(왼쪽), 장애물과 11.8cm 이상
const MAT_IN = 0.25;
// 이름은 한 글자: 장면의 이름표(src/scene.js label)가 64px 원 안에 글자를 그려 두 글자부터 잘린다. 어느 물건인지는 소개 글에 적는다
const GOALS = [
  { id: 'coffee', name: { ko: '가', en: 'a' }, pos: [MACHINE.at[0], MACHINE.at[1], CUP_Z] },
  { id: 'rack', name: { ko: '나', en: 'b' }, pos: [RACK.at[0], RACK.at[1], CUP_Z] },
  { id: 'tray', name: { ko: '다', en: 'c' }, pos: [TRAY.at[0], TRAY.at[1], CUP_Z] },
  { id: 'seatL', name: { ko: '라', en: 'd' }, pos: [r3(EDGE_X - MAT_IN), r3(SEATS_Y[0]), CUP_Z] },
  { id: 'seatR', name: { ko: '마', en: 'e' }, pos: [r3(EDGE_X - MAT_IN), r3(SEATS_Y[1]), CUP_Z] },
].map((g) => ({ ...g, dir: DOWN, approach: LIFT }));

export default {
  id: 'C2',
  name: { ko: '가득 찬 컵 나르기', en: 'Carrying a full cup' },
  intro: {
    ko: '로봇이 물이 가득 든 컵을 카운터 위 다섯 곳(가 커피 머신 앞, 나 식기 건조대, 다 쟁반, 라·마 앉은 두 사람 앞)으로 차례로 옮깁니다. 집게가 컵을 위에서 쥐고 있어 툴 기울기가 곧 컵 기울기입니다. 컵을 똑바로 들어 올리고 내려놓는 부분은 모든 경로가 같고, 그 사이를 옮기는 길만 다릅니다.',
    en: 'The robot carries a cup full of water to five places on the counter, one after another (a: coffee machine, b: dish rack, c: tray, d and e: in front of the two seated people). The gripper holds the cup from above, so the tool tilt is the cup tilt. Lifting the cup straight up and putting it straight down is the same for every route; only the way in between differs.',
  },
  robot: 'm0609',
  // 그리는 카운터 면(받침 중심): 앞 가장자리가 EDGE_X 에 오게 x 폭 2·EDGE_X, y 폭 1.9m 는 머신(y 0.89m 까지)과 건조대를 덮게. 경로 계산은 z=0 아래 전체를 막음
  base: { surface: [2 * EDGE_X, 1.9] },
  tool,
  obstacles: { rods, boxes },
  people: SEATS_Y.map(seated),
  start: { pos: [0.30, 0.0, 0.30], dir: DOWN },   // 받침 앞 0.3m, 높이 0.3m 에서 컵을 든 대기 자세(측정, 같은 테스트: 장애물과 21cm, 사람과 29cm)
  goals: GOALS,
  practice: 'shelf',
  // 카드 숫자: 이동 시간(첫째, owner 결정), 툴(= 컵) 최대 기울기(lib/metrics.js tilt_deg), 컵 가운데의 수평 가속도 최댓값(tasks/C2/metrics.mjs C2_acc).
  // 기울기와 수평 가속도는 출렁임 없이 옮기는 조건 (a_z + g) tanθ = a_x 의 두 재료(Cabral Muchacho et al. 2022 식(1), https://arxiv.org/pdf/2210.12614)
  metrics: ['time_s', 'tilt_deg', 'C2_acc'],
  // 경유점 격자: 반지름·높이는 shelf 값 그대로(scripts/make_paths.mjs VIA_DEFAULT), 경유점에서 툴(컵)은 똑바로만(90° = 툴 축이 연직 아래).
  // ref: Morissette et al. 2023, arXiv:2311.13021 (preprint, NeurIPS 2022 워크숍), 5.1절 'the full cup must be kept upright at all costs', https://arxiv.org/pdf/2311.13021
  // 이 격자로는 툴 끝 직선·경유점 후보의 기울기가 0° 이다. 기울기가 생기는 후보는 관절 보간과 공용 코드의 관절 경유점 격자(make_paths transfers 의 J2·J3·J5 변화)뿐이고,
  // 그 격자는 작업마다 줄일 수 없어 컵을 60° 까지 기울이는 후보가 카드에 나온다(측정: public/data/tasks/C2.json 카드의 tilt_deg 최대 60°, 묶음 안 최대−최소의 중앙값 49°). 작업별 기울기 상한은 공용 코드에 없음(보고함)
  plan: { via_r: [0.28, 0.36, 0.44, 0.52, 0.60], via_z: [0.20, 0.35, 0.50, 0.65, 0.80], via_tilt_deg: [90] },
  demo: ['coffee', 'seatL'],   // 소개 화면: 커피 머신에서 왼쪽 사람 앞까지(커피를 갖다 주는 장면)
  // 카메라 시점(로봇 좌표): 로봇 뒤 조금 왼쪽 위에서 앞의 두 사람과 다섯 곳이 함께 보이게(소개·카드 화면 캡처로 확인)
  views: {
    back: { pos: [-1.2, 0.35, 1.15], target: [0.2, 0, 0.12] },
    top: { pos: [0.2, 0, 2.6], target: [0.2, 0, 0.0] },
    side: { pos: [0.3, -2.2, 0.9], target: [0.25, 0, 0.2] },
  },
};
