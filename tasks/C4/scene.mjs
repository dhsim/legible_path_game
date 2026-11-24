// 작업 C4: 준비 테이블의 약 캡슐과 물컵을 환자 옆 테이블로 옮긴다.
// 좌표는 로봇 받침 기준(m, z 가 위, 받침 윗면 = 탁자 윗면 z=0). x 는 침대 길이 방향(+x 가 침대 머리 쪽), 침대는 로봇의 +y 쪽. 모양 규칙은 tasks/index.mjs 맨 위.
// 할 일 고르기: 노인은 로봇이 물건을 가져다주는 일(Bring drink 등)과 약 알림은 받아들이지만, 어떤 약을 먹을지 정하는 일은 사람이 하길 더 바랐다.
// 그래서 로봇은 이미 나눠 둔 약 칸에서 약을 집어 건네기만 한다(약을 고르지 않음).
// ref: Smarr et al. 2014, Int J Soc Robot 6(2):229-247, Table 5(Bring drink 등), Table 9 · 'prefer robot assistance with reminding to take their medication, whereas ...
//      human assistance with deciding what medication to take', https://pmc.ncbi.nlm.nih.gov/articles/PMC4138547/
const deg = Math.PI / 180;
const add = (a, b) => a.map((v, i) => v + b[i]);
const mul = (a, s) => a.map((v) => v * s);
const r3 = (v) => v.map((x) => Math.round(x * 1e4) / 1e4);

// ---- 사람 치수(m): ANSUR II 공개 자료 남녀 합친 6,068명 중앙값(mm → m). 군인 표본이라 노인·민간인 대표값은 아님(자료 페이지의 안내)
// ref: ANSUR II, https://www.openlab.psu.edu/ansur2/ (ANSUR_II_MALE_Public.csv + ANSUR_II_FEMALE_Public.csv 의 열 중앙값)
const H = {
  headlength: 0.197, neckcircumference: 0.380, chestdepth: 0.251, biacromialbreadth: 0.404, shoulderelbowlength: 0.355,
  forearmhandlength: 0.469, handlength: 0.1895, forearmcircumferenceflexed: 0.297, bicepscircumferenceflexed: 0.341, wristcircumference: 0.170,
  thighclearance: 0.175, calfcircumference: 0.385, sittingheight: 0.900, stature: 1.719, acromialheight: 1.410, buttockkneelength: 0.609,
  hipbreadthsitting: 0.384, kneeheightsitting: 0.541,
};
const R_HEAD = H.headlength / 2;                       // 머리 = 구, 앞뒤 길이(가장 긴 수평 치수)의 절반
const R_NECK = H.neckcircumference / (2 * Math.PI);    // 둘레 → 원기둥 반지름(아래도 같음)
const R_TRUNK = H.chestdepth / 2;                      // 몸통 = 가슴 두께를 지름으로 한 캡슐
const R_UPPER = H.bicepscircumferenceflexed / (2 * Math.PI), R_FORE = H.forearmcircumferenceflexed / (2 * Math.PI), R_HAND = H.wristcircumference / (2 * Math.PI);
const R_THIGH = H.thighclearance / 2, R_SHIN = H.calfcircumference / (2 * Math.PI);
const SHOULDER_S = H.sittingheight - (H.stature - H.acromialheight);   // 앉은키에서 어깨(견봉)까지: 앉은 바닥에서 몸통 축을 따라 0.591m
const FOREARM = H.forearmhandlength - H.handlength;                    // 팔꿈치~손목

// ---- 가구(바닥 기준 높이 m)
// 로봇 탁자: 병상용 이동 탁자 제품 치수(위판 34″ × 18″, 높이 30″~45⅝″). 가장 낮은 30″ 로 둬서 침대 매트리스와 높이 차를 가장 작게 한다
// (경로 계산은 z=0 아래로 내려가지 못하므로(scripts/make_paths.mjs check 의 작업대 여유), 사람 손이 탁자 윗면보다 위에 있어야 건넬 수 있음).
// ref: Steelcase Mobile Overbed Tables, Dimensions c-base 'Width of top 34″, Depth of top 18″, Table top height 30″ – 45 5/8″',
//      https://www.steelcase.com/products/overbed-healthcare-tables/mobile-overbed-tables/
// 병실 침상마다 높이 조절 침대, 약을 넣는 침대 옆 수납장, 오버베드 탁자를 둔다(장면 구성의 근거): SHPN 04-01 para 3.11, https://nss.nhs.scot/media/5267/shpn-04-01-v1-oct-2010.pdf
const IN = 0.0254;
const TABLE = { sx: 34 * IN, sy: 18 * IN, top: 30 * IN };   // 긴 변을 침대 길이 방향(x)으로
// 침대: 병원 침대 조달 규격의 범위 가운데값. 누울 면 180-220 × 81-99cm, 매트리스 없는 높이 45-55cm, 매트리스 11-13cm, 등판 80°까지
// ref: UNFPA Product Catalogue ITM-1000400 'Bed, hospital, ICU, with mattress', https://globalsupply.unfpa.org/products/bed-hospital-icu-with-mattress-1000400.html
const BED = { length: 2.00, width: 0.90, frame: 0.50, mattress: 0.12 };
const Z_MAT = BED.frame + BED.mattress - TABLE.top;   // 매트리스 윗면(로봇 좌표): 0.62 - 0.762 = -0.142
const Y_BED = TABLE.sy / 2;                           // 매트리스 가까운 쪽 끝 = 탁자 끝(평면에서 겹치지 않고 가장 가깝게. M0609 가 손까지 닿도록)
const Y_MID = Y_BED + BED.width / 2;                  // 사람은 침대 가운데

// ---- 자세: 반쯤 앉음. 등판(머리 쪽) 각도는 흡인 위험 환자에게 권하는 30~45° 범위 안에서 고른다(아래 BACKREST)
// ref: CDC 2003 Guidelines for Preventing Health-Care-Associated Pneumonia, Part II IV-B-2-a 'elevate at an angle of 30--45 degrees of the head of the bed',
//      https://www.cdc.gov/mmwr/preview/mmwrhtml/rr5303a1.htm
// 30° 와 45° 를 같은 8구간 후보로 비교(측정 2026-10-21): 45° 에서 '머리와 최소 거리'가 그 구간 최댓값과 같은 후보가 더 적었다(8구간 합 125개 vs 157개)
export const BACKREST = 45 * deg;
// 사람 위치(엉덩이 x, 머리 방향): 머리가 물건 4곳(방위각 -22°~11°)과 손(93°) 사이 방위각(43°)에 오게 해서 물건과 손 사이를 옮기는 길이 머리 옆을 지나게 했다.
// 측정(2026-10-21, 후보 비교, 이때 머리 거리는 로봇 전체로 잼): 머리를 -x 쪽에 두고 물건을 탁자 양 끝에 나눈 배치는 HAND>CUP 후보 99개가 모두 34cm,
// 머리를 +x 쪽에 두고 물건을 나눈 배치는 P1>HAND 후보 96개가 모두 58cm 로 같았다(옮기는 길이 머리에서 멀어지는 쪽이면 목적지 자세에서 거리가 정해짐)
export const X_HIP = 0.35;   // 엉덩이(등판이 꺾이는 곳)의 x: 로봇은 환자의 상체보다 하체 쪽에 배치
export const HEAD_X = 1;     // 머리 쪽 = +x
const u = [HEAD_X * Math.cos(BACKREST), 0, Math.sin(BACKREST)];   // 몸통 축(엉덩이 → 머리)
const n = [-HEAD_X * Math.sin(BACKREST), 0, Math.cos(BACKREST)];   // 몸통 앞쪽(배 쪽)
const FEET = -HEAD_X;
const seat = [X_HIP, Y_MID, Z_MAT];
const axis = (s, dy = 0) => add(add(add(seat, mul(n, R_TRUNK)), mul(u, s)), [0, dy, 0]);   // 몸통 축 위 점(등판에서 몸통 반지름만큼 떨어짐)

export const HEAD = { c: r3(axis(H.sittingheight - R_HEAD)), r: R_HEAD };   // 정수리가 앉은키 위치. 지표(tasks/C4/metrics.mjs)가 이 머리를 쓴다
const trunkTop = axis(SHOULDER_S - R_TRUNK);
const parts = [
  HEAD,
  { a: trunkTop, b: HEAD.c, r: R_NECK },
  { a: axis(R_TRUNK), b: trunkTop, r: R_TRUNK },
];
// 팔: 위팔은 몸통 옆에 몸통 축을 따라 내려놓고, 아래팔은 팔꿈치에서 넓적다리 위로, 손은 넓적다리 위에 손바닥을 위로(건네받는 손은 로봇 쪽 = -y 쪽)
const yThigh = H.hipbreadthsitting / 4;   // 두 넓적다리 중심선(앉은 엉덩이 너비를 둘로 나눈 가운데)
let HAND;
for (const side of [-1, 1]) {
  const sh = axis(SHOULDER_S - R_UPPER, side * (H.biacromialbreadth / 2 - R_UPPER)), elbow = add(sh, mul(u, -(H.shoulderelbowlength - R_UPPER)));
  const wristZ = Z_MAT + H.thighclearance + R_HAND, dz = wristZ - elbow[2], dy = Y_MID + side * yThigh - elbow[1];
  const wrist = [elbow[0] + FEET * Math.sqrt(FOREARM ** 2 - dz ** 2 - dy ** 2), Y_MID + side * yThigh, wristZ];
  const tip = add(wrist, [FEET * (H.handlength - R_HAND), 0, 0]);
  parts.push({ a: sh, b: elbow, r: R_UPPER }, { a: elbow, b: wrist, r: R_FORE }, { a: wrist, b: tip, r: R_HAND });
  if (side < 0) HAND = add(wrist, [FEET * H.handlength / 2, 0, 0]);   // 손바닥 가운데
  // 다리: 넓적다리(엉덩이 → 무릎), 정강이(무릎 → 발 쪽). 다리를 침대에 뻗고 있으므로 앉은 무릎 높이(발바닥 → 무릎 위, 정강이를 세웠을 때의 길이)를 수평 길이로 씀
  const hip = [X_HIP + FEET * R_THIGH, Y_MID + side * yThigh, Z_MAT + R_THIGH], knee = [X_HIP + FEET * (H.buttockkneelength - R_THIGH), hip[1], hip[2]];
  parts.push({ a: hip, b: knee, r: R_THIGH }, { a: knee, b: [knee[0] + FEET * (H.kneeheightsitting - R_SHIN), hip[1], Z_MAT + R_SHIN], r: R_SHIN });
}

// ---- 침대 모양: 평평한 매트리스(엉덩이 → 발 쪽) + 세운 등판(매트리스 두께를 지름으로 한 막대들을 침대 폭에 나란히). 등판 길이 = 앉은키(머리까지 받침)
const rods = [], boxes = [];
const BACK_LEN = H.sittingheight, ROD_R = BED.mattress / 2, N_ROD = Math.ceil(BED.width / BED.mattress);
for (let k = 0; k < N_ROD; k++) {
  const y = Y_BED + ROD_R + (k * (BED.width - 2 * ROD_R)) / (N_ROD - 1), a = [X_HIP, y, Z_MAT - ROD_R];
  rods.push({ a, b: add(a, mul(u, BACK_LEN)), r: ROD_R, kind: 'bed', color: '#c9d3de' });
}
const xFoot = X_HIP + FEET * (BED.length - BACK_LEN);
boxes.push({ min: [Math.min(X_HIP, xFoot), Y_BED, Z_MAT - BED.mattress], max: [Math.max(X_HIP, xFoot), Y_BED + BED.width, Z_MAT], kind: 'bed', color: '#c9d3de' });

// 환자 반대편의 준비 테이블에서 약 캡슐과 물컵을 집어 옮긴다.
const SUPPLY_TABLE = { min: [-0.28, -0.78, -0.04], max: [0.12, -0.48, 0] };
boxes.push({ min: SUPPLY_TABLE.min, max: SUPPLY_TABLE.max, kind: 'supply-table', color: '#9a744d' });
// 준비 테이블의 컵은 경로 계산에서 실제 장애물로 취급한다.
// 화면용 에셋보다 조금 단순한 경계 상자를 사용하되 외곽 크기는 에셋과 맞춘다.
boxes.push({ min: [-0.005, -0.675, 0], max: [0.085, -0.585, 0.13], kind: 'source-cup', color: '#dbe8ee' });

// ---- 툴: 두 손가락 그리퍼(직접 만든 단순 도형). 크기는 공개된 Robotiq 2F-85 설명서 그림 치수를 따랐다(제품 메시는 쓰지 않음):
// 몸통 Ø75, 바닥 몸통 높이 36.3, 그리퍼 높이 149.3, 손가락 사이 85, 손가락 바깥 98(두께 6.5), 손가락 패드 22 × 38, 링크부 너비 123.5 × 두께 35 (mm),
// 커플링 포함 툴 끝(TCP) z = 174.0 mm → 커플링 두께 174.0 - 149.3 = 24.7 mm.
// ref: Robotiq 2F-85 & 2F-140 Instruction Manual (e-Series, 2019-02-06) Fig. 6-1, §6.2.3 표 '2F-85 TCP Z 174.0',
//      https://assets.robotiq.com/website-assets/support_documents/document/2F-85_2F-140_Instruction_Manual_e-Series_PDF_20190206.pdf
const MM = 0.001, CPL = (174.0 - 149.3) * MM, TCP = 174.0 * MM, BODY_Z = CPL + 36.3 * MM, FINGER_Z = TCP - 38 * MM;
const FX = (85 / 2 + 6.5 / 2) * MM;
const tool = {
  tcp: TCP,
  shapes: [
    { type: 'cylinder', r: 37.5 * MM, z0: 0, z1: BODY_Z, color: '#3a3f47' },
    { type: 'box', size: [123.5 * MM, 35 * MM, FINGER_Z - BODY_Z], at: [0, 0, (BODY_Z + FINGER_Z) / 2], color: '#4b525c' },
    ...[-1, 1].map((s) => ({ type: 'box', size: [6.5 * MM, 22 * MM, 38 * MM], at: [s * FX, 0, (FINGER_Z + TCP) / 2], color: '#20242a' })),
  ],
  // 충돌 구: 몸통 2개, 링크부 6개, 손가락마다 2개. 도형 겉면이 구 밖으로 1.5cm(MARGIN) 넘게 나오지 않음(test/tasks.test.js)
  spheres: [
    [0, 0, 0.02, 0.04], [0, 0, 0.045, 0.04],
    ...[-0.04, 0, 0.04].flatMap((x) => [[x, 0, 0.08, 0.035], [x, 0, 0.115, 0.035]]),
    ...[-1, 1].flatMap((s) => [[s * 0.046, 0, 0.145, 0.015], [s * 0.046, 0, 0.165, 0.015]]),
  ],
};

// ---- 목적지: 탁자 위 물건 4곳은 위에서 집는다(툴 아래 방향). 물건 자체는 그리지 않고 목적지 이름으로 보여 준다.
// 물건은 탁자의 머리 쪽 절반(+x)에 2×2 로 둔다(위 '사람 위치'의 측정). 자리는 목적지 자세가 되는 곳(경로 계산의 poseFor: 충돌 없고 장애물에서 3cm 이상)으로
// 손으로 고름: 그리퍼는 툴 축으로 돌 수 있어 툴 축에서 7.5cm(링크부 충돌 구 x=±4cm, 반지름 3.5cm)까지 차지하므로 받침(충돌 구가 +x 로 0.121m 까지, lib/m0609_spheres.json link0)과 탁자 끝(y ±0.229)에서 떨어지게.
// 높이는 경로 계산의 여유값(scripts/make_paths.mjs: 작업대 위 TABLE_MARGIN 1cm, 사람과 MARGIN 1.5cm)에서 정한다. 툴이 아래를 볼 때
// 가장 낮은 툴 구는 손가락 구(반지름 1.5cm, 중심이 툴 끝보다 TCP - 0.165 = 0.9cm 위)라 그 아래 끝이 툴 끝보다 0.6cm 아래에 있다.
const TABLE_MARGIN = 0.01, MARGIN = 0.015, FINGER_BELOW_TIP = 0.015 - (TCP - 0.165), SPARE = 0.005;   // SPARE: 역기구학 오차(1e-4m)보다 넉넉한 여분
const GRASP_Z = TABLE_MARGIN + FINGER_BELOW_TIP + SPARE;
// 넣고 빼는 공통 직선(툴 축 = 연직). 물건을 들어 올리고 내려놓는 직선. 길이를 정할 물건 치수 근거가 없어 10cm 와 15cm 를 같은 8구간 후보로 비교했고(측정 2026-10-21),
// 10cm 에서 '머리와 최소 거리'가 그 구간 최댓값과 같은 후보가 더 적었다(8구간 합 125개 vs 162개). 더 짧은 값은 비교하지 않음
const LIFT = 0.10;
const DOWN = [0, 0, -1];
// 건네기: 손바닥 위로 툴 끝을 둔다. 손(캡슐) 겉면 위 MARGIN + 손가락 구가 툴 끝 아래로 나온 만큼 + 여분 = 2.6cm
const HANDOFF = add(HAND, [0, 0, R_HAND + MARGIN + FINGER_BELOW_TIP + SPARE]);

export default {
  id: 'C4',
  name: { ko: '환자의 복약 돕기', en: 'Helping a patient take medicine' },
  intro: {
    ko: '약과 물이 가득 찬 컵을 환자 옆으로 옮기는 작업입니다.\n이동 경로를 골라 주세요.',
    en: 'Move a medicine capsule and a full cup of water to the bedside table. Choose a route for each item.',
  },
  robot: 'm0609',
  base: { surface: [TABLE.sx, TABLE.sy] },
  tool,
  obstacles: { rods, boxes },
  people: [{ parts: parts.map((p) => (p.c ? { c: r3(p.c), r: p.r } : { a: r3(p.a), b: r3(p.b), r: p.r })) }],
  // 0.16m 이탈의 관절 경로는 세 구간 모두 충돌 검사를 통과했다(측정 2026-11-16, scripts/make_paths.mjs measure).
  start: { pos: [-0.16, -0.63, GRASP_Z + 0.05], dir: DOWN },
  startArcs: [
    { tag: 'cup-close-1', offset: [0.045, 0.08, 0.120], bulge: 0.035 },
    { tag: 'cup-close-2', offset: [0.025, 0.11, 0.145], bulge: 0.045 },
    { tag: 'cup-close-3', offset: [0.000, 0.14, 0.165], bulge: 0.055 },
    { tag: 'middle-1', offset: [-0.060, 0.12, 0.140], bulge: 0.055 },
    { tag: 'middle-2', offset: [-0.100, 0.16, 0.165], bulge: 0.065 },
    { tag: 'middle-3', offset: [-0.130, 0.20, 0.185], bulge: 0.075 },
    { tag: 'wide-1', offset: [-0.160, 0.16, 0.120], bulge: 0.075 },
    { tag: 'wide-2', offset: [-0.210, 0.20, 0.145], bulge: 0.090 },
    { tag: 'hand-wide-1', offset: [-0.180, 0.24, 0.200], bulge: 0.120 },
    { tag: 'hand-wide-2', offset: [-0.280, 0.28, 0.260], bulge: 0.150 },
    { tag: 'hand-wide-3', offset: [0.000, 0.24, 0.220], bulge: 0.140 },
  ],
  bowArcs: [
    { tag: 'near-left-high', bow: -0.025, lift: 0.28, tilt: -0.06 },
    { tag: 'near-center-high', bow: 0.020, lift: 0.30, tilt: 0.05 },
    { tag: 'near-right-high', bow: 0.045, lift: 0.27, tilt: 0.08 },
    { tag: 'away-soft', bow: 0.065, lift: 0.20, tilt: 0.10 },
    { tag: 'away-middle', bow: 0.085, lift: 0.24, tilt: 0.13 },
    { tag: 'away-wide', bow: 0.120, lift: 0.28, tilt: 0.17 },
    { tag: 'left-low', bow: -0.07, lift: 0.15, tilt: -0.10 },
    { tag: 'left-high', bow: -0.11, lift: 0.22, tilt: -0.16 },
    { tag: 'center-low', bow: 0.035, lift: 0.14, tilt: 0.08 },
    { tag: 'center-high', bow: 0.055, lift: 0.23, tilt: 0.12 },
    { tag: 'right-low', bow: 0.10, lift: 0.16, tilt: 0.14 },
    { tag: 'right-high', bow: 0.15, lift: 0.25, tilt: 0.20 },
    // 2026-11-21 owner 의견('너무 유사한 경로들만 있으면 별로'): 한 묶음에 왼쪽·오른쪽으로 크게 도는 길, 앞에서 높이 올랐다 낮게 들어오는 길, 곧은 길이
    // 함께 들어갈 수 있게 크게 다른 원호를 더한다(옆 bow ±0.18~0.30m, 끝은 낮게 lift2). 툴은 거의 곧게(tilt 0): 컵 기울기 상한(maxByGoal)과 맞춤
    // 바깥 원호(2026-11-21, '너무 유사한 경로들만 있으면 별로'): 로봇 받침 반대쪽(bow < 0)으로 크게 돌아 경유점 길(받침 가까이 도는 길)과 위에서 봐도 확 다르게.
    // 출발 옆 물컵(높이 0.13m)을 넘도록 앞쪽 제어점은 높이(lift), 목적지 쪽 제어점은 낮게(lift2) 두어 높이 올랐다 수직으로 떨어지는 모양을 피함
    ...[-0.16, -0.22, -0.28, -0.36, -0.46].flatMap((bow) => [[0.20, 0.0], [0.28, 0.0], [0.40, 0.04], [0.50, 0.10]].map(([lift, lift2]) => ({ tag: `outer${bow} l${lift}/${lift2}`, bow, lift, lift2, tilt: 0 }))),
    // 높은 원호(2026-11-22, owner 승인: 약 접시만 관절 되돌기 기준 완화 naturalByGoal): 앞에서 높이(~0.35m) 올랐다가 목적지 쪽 제어점을 탁자 아래로 두어 길게 비스듬히 내려옴
    ...[-0.22, -0.28, -0.36, -0.46].flatMap((bow) => [[0.6, -0.06], [0.7, -0.08], [0.75, -0.10]].map(([lift, lift2]) => ({ tag: `high${bow} l${lift}/${lift2}`, bow, lift, lift2, tilt: 0 }))),
    ...[[0.04, 0.04], [0.10, 0.06], [0.28, 0.0], [0.36, 0.02]].map(([lift, lift2]) => ({ tag: `direct l${lift}/${lift2}`, bow: 0, lift, lift2, tilt: 0 })),
    ...[-0.12, 0.12].map((bow) => ({ tag: `high-early ${bow}`, bow, bow2: bow / 2, lift: 0.34, lift2: 0.0, tilt: 0 })),
  ],
  // 이름은 화면 이름표(src/scene.js label: 64px 캔버스에 'bold 34px sans-serif')에 들어가는 길이로 줄이고 소개 글에서 풀어 쓴다.
  // 측정(headless Chromium measureText, 2026-10-21): 약1·약2 50px, 컵·손 31px, 안경 62px, p1·p2 40px, cup 60px, gls 49px, hnd 62px (원래 이름 '안경집' 93px, 'pill 1' 77px 는 잘림)
  goals: [
    { id: 'MED', name: { ko: '약 접시', en: 'medicine dish' }, pos: [0.18, 0.12, GRASP_Z], dir: DOWN },
    { id: 'WATER', name: { ko: '컵 받침', en: 'cup coaster' }, pos: [0.29, 0.10, GRASP_Z + 0.05], dir: DOWN, approach: LIFT },
  ],
  payloads: ['capsule', 'cup'],
  // 병실 장면은 짧은 테이블 간 이동이므로, 전역 기본값의 높고 큰 우회호 대신
  // 테이블 주변에서 컵을 피해 가는 낮고 짧은 호만 후보로 만든다.
  plan: {
    via_r: [0.20, 0.26, 0.32, 0.38, 0.44],
    via_z: [0.14, 0.20, 0.26, 0.32, 0.40],
    via_tilt_deg: [20, 40, 55],
  },
  practice: 'shelf',
  metrics: ['time_s', 'motion_cm', 'C4_object_clearance_cm'],
  independentGoals: true,
  // 카드 경로 모양(owner 제약 2026-11-21, scripts/make_paths.mjs arcShape): 옮기는 부분의 툴 끝 경로가 접선이 이어지는 원호 1~2개(이웃 방향 꺾임 15° 이하)
  arcs: { max: 2, kink_deg: 15 },
  // 컵 받침(물 컵)은 카드에서 컵을 25° 넘게 기울이지 않는다(owner 결정 2026-11-21: 35°·49° 카드는 자연스럽지 않음, scripts/make_paths.mjs maxByGoal).
  // 측정 2026-11-21: 경유점 툴 기울기를 20° 만 두면(planByGoal) 원호·이유·25° 를 지키는 카드가 3장(묶음 1개)뿐이라 세 가중치를 구할 수 없었다.
  // 경유점 기울기는 경로를 만드는 씨앗일 뿐(원호로 바꾸면 실제 기울기는 더 작아지기도 함)이라 격자는 그대로 두고 보이는 기울기로만 자른다
  maxByGoal: { WATER: { tilt_deg: 25 } },
  // 카드 경로 차이(owner 의견 2026-11-21 '너무 유사한 경로들만 있으면 별로'): 한 묶음의 두 경로는 한 점에서 17cm 이상, 위·옆 그림 중 한쪽에서 평균 8cm 이상 떨어짐
  // (scripts/make_paths.mjs visualGap). 측정 2026-11-22: 약 접시(MED)는 받침(자기 충돌)·출발 옆 물컵·팔이 닿는 높이(원호 꼭대기 ~0.36m) 때문에
  // 세 경로가 서로 20cm 이상인 묶음이 없음(관절 되돌기를 완화한 뒤 자연스러운 후보 70개 중 0개, 가장 큰 값 16.8~17.8cm). 17cm 는 이유 있는 3장 묶음이 남는 가장 큰 값
  spatial: { max_cm: 17, view_cm: 8 },
  // 끝 부분(owner 의견 2026-11-21): 목적지 위로 높이 올랐다가 거의 수직으로 떨어지지 않게. 옮기는 길 마지막 35% 는 끝점보다 20cm 넘게 높지 않고,
  // 지나쳤다 돌아오지 않으며, 마지막 15% 의 내려오는 각도는 수평에서 30° 이하(scripts/make_paths.mjs approachShape)
  // 약 접시(MED)는 목적지로 y 방향으로 들어와 옆 그림(x-z)에서 수직으로 떨어지는 것처럼 보이는 카드가 있어(owner 의견 2026-11-22) 옆 그림 각도도 45° 이하
  approachShape: { tail: 0.35, rise_m: 0.20, descent_deg: 30, byGoal: { MED: { side_deg: 45 } } },
  // 약 접시만 자연스러움의 관절 되돌기(back, rad) 0.8 → 1.25: 출발 옆 물컵·받침 때문에 길 폭이 좁아, 위로 높이 도는 길(관절이 올라갔다 내려옴)을 하나 더 쓰려고
  // (owner 승인 2026-11-22. 측정: 높은 원호 high-0.36 l0.7 의 back 1.17, 나머지 기준은 그대로)
  naturalByGoal: { MED: { back: 1.25 } },
  metricsByGoal: {
    MED: ['time_s', 'motion_cm', 'C4_object_clearance_cm'],
    WATER: ['time_s', 'tilt_deg', 'C4_cup_acc'],
  },
  demo: ['start', 'MED'],   // 소개 애니메이션: 준비 테이블의 약을 환자 옆 약 접시로 옮김
  // 카메라: 물건 4곳이 12~20cm 간격이라 처음 시점(2m 거리)에서는 이름표가 겹쳤다(휴대폰 390px 화면 캡처로 확인). 탁자와 손·머리가 함께 보이는 1.4m 쯤으로 당김
  views: {
    back: { pos: [0.95, -0.85, 1.35], target: [0.2, 0.25, 0.1] },   // 로봇 팔이 물건→손 경로를 가리지 않게 높고 비스듬히(화면 비교 2026-11-07)
    top: { pos: [0.3, 0.3, 1.9], target: [0.3, 0.3, 0] },
    side: { pos: [-0.85, -0.45, 0.9], target: [0.3, 0.3, 0.15] },
  },
};
