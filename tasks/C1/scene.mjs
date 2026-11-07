// 작업 'C1'(후보): 탁자 건너편에 앉은 사람에게 칼(과일칼)을 건넨다. 로봇은 칼꽂이에서 꺼낸 칼을 들고, 사람 앞 다섯 곳에서 차례로 손잡이를 내민다.
// 칼끝은 건넬 때 아래를 향하고, 지점 사이를 옮기는 길에 따라 칼끝이 사람 쪽을 향하거나 몸 가까이 지나기도 한다. 모양 규칙은 tasks/index.mjs 맨 위.
// 좌표는 로봇 받침 기준(m, z 가 위, 받침이 놓인 탁자 윗면이 z=0). 사람은 +x 쪽에서 로봇을 마주 보고 앉는다(사람의 오른쪽이 +y).
//
// 작업 계약에는 '칼꽂이 칸 → 건네는 곳' 같은 짝 이동이 없고(목적지끼리 오가는 구간만), 툴도 작업마다 하나라서, 처음 안(칸 5개에서 서로 다른 도구를 꺼내
// 건넴)을 그대로 쓸 수 없다. 그래서 칼 한 자루를 칼꽂이(출발)에서 꺼낸 뒤 건네는 곳 다섯 군데를 도는 것으로 바꿨다(보고서에 계약의 빈틈으로 적음).
// ---- 사람(앉은 성인) 치수: ANSUR II 공개 자료의 남녀 중앙값 평균(m) ----
// ref: Gordon et al. 2015, 2012 Anthropometric Survey of U.S. Army Personnel: Methods and Summary Statistics (NATICK/TR-15/007), 공개 CSV https://www.openlab.psu.edu/ansur2/
// 측정: python3 로 ANSUR_II_MALE_Public.csv(4,082명)·ANSUR_II_FEMALE_Public.csv(1,986명) 열마다 중앙값 → (남+여)/2 (2026-10-21).
// 앉은 어깨 높이는 사람마다 sittingheight − (stature − acromialheight) 의 중앙값. 미군 표본이라 참가자(국내 대학생)와 다를 수 있음
export const BODY = {
  elbowRest: 0.2395,      // elbowrestheight(앉은 면 → 팔꿈치 아래), 남 246 · 여 233 mm
  acromionSit: 0.5835,    // 앉은 어깨(견봉) 높이, 남 603 · 여 564 mm
  sitting: 0.8875,        // sittingheight(앉은 면 → 머리 꼭대기), 남 918 · 여 857 mm
  bideltoid: 0.4795,      // bideltoidbreadth(양 어깨 바깥 너비), 남 509 · 여 450 mm
  chestBreadth: 0.2785,   // chestbreadth, 남 289 · 여 268 mm
  chestDepth: 0.249,      // chestdepth, 남 253 · 여 245 mm
  headBreadth: 0.1505,    // headbreadth, 남 154 · 여 147 mm
  headLength: 0.195,      // headlength, 남 200 · 여 190 mm
  neckCirc: 0.3615,       // neckcircumference, 남 395 · 여 328 mm
  forearmHand: 0.459,     // forearmhandlength(팔꿈치 뒤 → 가운뎃손가락 끝), 남 480 · 여 438 mm
  forearmCirc: 0.2865,    // forearmcircumferenceflexed, 남 310 · 여 263 mm
  bicepsCirc: 0.3305,     // bicepscircumferenceflexed, 남 357 · 여 304 mm
  armToWrist: 0.5768,     // acromionradialelength + radialestylionlength(어깨 → 손목, 팔 편 길이), 323 + 253.8 mm
};

// 자세: 위팔을 몸 옆에 내리고 팔꿈치를 90° 굽혀 아래팔을 탁자 위에 둔다. 탁자 윗면은 앉은 팔꿈치 높이(앉은 면이 z = −elbowRest).
// ref: UCOP/UCSF Ergonomics, 'Work Surface and Monitor Heights' (input devices at elbow height; upper arms hanging; elbows bent at 90°),
//      https://ucop.edu/safety-and-loss-prevention/_files/ergonomics/work-surface-and-monitor-heights.pdf
// ref: CCOHS, 'Working in a Sitting Position - Basic Requirements' (materials at or slightly below elbow height), https://www.ccohs.ca/oshanswers/ergonomics/sitting/sitting_basic.html
// 탁자 앞 끝이 가슴 앞면과 맞닿게 앉는다(받침이 놓인 면 크기 base.surface 가 이 값에서 나옴)
const B = BODY, SEAT = -B.elbowRest;
const rT = B.chestDepth / 2, rN = B.neckCirc / (2 * Math.PI), rH = (B.headBreadth + B.headLength) / 4;   // 몸통 두께의 반, 목 둘레 → 반지름, 머리 = 너비·길이 평균의 반
const rU = B.bicepsCirc / (2 * Math.PI), rF = B.forearmCirc / (2 * Math.PI);                         // 위팔·아래팔 둘레 → 반지름
const yArm = B.bideltoid / 2 - rU;                 // 위팔(과 그 아래 아래팔) 중심선의 y: 겉면이 양 어깨 바깥 너비에 닿게
const zShoulder = B.acromionSit - B.elbowRest;     // 탁자 윗면 기준 어깨 높이

// 받침 ↔ 몸통 중심 거리 D: 사람끼리 물건은 두 사람 사이 거의 가운데에서 건넨다 → 건네는 곳 x = D/2.
// ref: Ortenzi et al. 2021, IEEE T-RO, 'Object Handovers: a Review for Robotics' §IV-D ('Human-human handovers have been shown to occur roughly midway
//      between giver and receiver'), https://arxiv.org/pdf/2007.12952
// 사람에게 가까울수록 선호(Cakmak et al. 2011 IROS Table II, near over far 74%)하므로 D 는 작을수록 좋고, 아래로는 탁자 위 손끝을 피해야 한다:
// 손 앞에서 칼날 충돌 구(반지름 1.1cm)가 손끝과 MARGIN(1.5cm) 이상 → D/2 − (forearmHand − 2rF) − rF − 0.011 ≥ 0.015 → D ≥ 0.879m. 5cm 단위로 올려 0.90m.
// ref: Cakmak et al. 2011, 'Human Preferences for Robot-Human Hand-over Configurations', IROS pp.1986-1993, https://ndownloader.figshare.com/files/12037253
export const D = 0.90;
const xT = D;                                      // 몸통·머리 중심
const tipX = xT - (B.forearmHand - 2 * rF);        // 손끝 캡슐 끝 중심(아래팔+손 길이 = 팔꿈치 뒤 → 손끝)

const parts = [
  // 몸통: 가슴 너비·두께를 맞추려고 두 캡슐을 옆으로 붙임. 앉은 면에서 어깨 높이까지
  ...[-1, 1].map((s) => ({ a: [xT, s * (B.chestBreadth / 2 - rT), SEAT + rT], b: [xT, s * (B.chestBreadth / 2 - rT), zShoulder - rT], r: rT })),
  { a: [xT, 0, zShoulder - rT], b: [xT, 0, B.sitting - B.elbowRest - rH], r: rN },   // 목: 몸통 위 → 머리 중심
  { c: [xT, 0, B.sitting - B.elbowRest - rH], r: rH },                               // 머리: 꼭대기가 앉은키
  ...[-1, 1].map((s) => ({ a: [xT, s * yArm, zShoulder - rU], b: [xT, s * yArm, rF], r: rU })),          // 위팔: 어깨 → 팔꿈치(탁자 높이)
  ...[-1, 1].map((s) => ({ a: [xT, s * yArm, rF], b: [tipX, s * yArm, rF], r: rF })),                     // 아래팔+손: 탁자 위에 앞으로
];

// ---- 툴: 2지 그리퍼가 과일칼 손잡이 끝을 쥠(플랜지 좌표, z = 툴 축) ----
// 그리퍼: Robotiq 2F-85 공식 치수 그림(닫힘 높이 162.8, 닫힘 폭 126.4/손가락 38.3, 받침 Ø75×36.3, 손가락 패드 길이 38·폭 22 mm)을 상자·원기둥으로 단순화
// ref: Robotiq 2F-85/2F-140 Instruction Manual §6.1 Fig. 6-1·6-2,
//      https://assets.robotiq.com/website-assets/support_documents/document/online/2F-85_2F-140_TM_InstructionManual_HTML5_20190503.zip/2F-85_2F-140_TM_InstructionManual_HTML5/Content/6.%20Specifications.htm
// 칼: 날 12cm, 손잡이 11.2cm, 날 높이 2.1cm(Victorinox Wood 5.2000.12 제품 사양표). 손잡이 굵기는 사양에 없어 날 높이로 그림(화면용, 충돌 구가 덮음)
// ref: https://knivesandtools.co.uk/en/pt/-victorinox-wood-5200012-utility-knife-12-cm.htm
// 손잡이는 패드 길이(3.8cm)만 쥐고 나머지 7.4cm 를 드러낸다: 손잡이가 보이면 받는 사람이 손잡이를 더 잘, 더 빨리 잡는다.
// ref: Ortenzi et al. 2022, 'Robot, Pass Me the Tool: Handle Visibility Facilitates Task-oriented Handovers', HRI pp.256-264 (초록),
//      https://research.birmingham.ac.uk/en/publications/robot-pass-me-the-tool-handle-visibility-facilitates-task-oriente
const GRIP_TOP = 0.163, PAD = 0.038, HANDLE = 0.112, BLADE = 0.12, BLADE_H = 0.021;
const H0 = GRIP_TOP - PAD, H1 = H0 + HANDLE, TIP = H1 + BLADE;   // 손잡이 끝(그리퍼 안), 날 시작, 칼끝 = 0.357m
const FINGER = 0.0383 / 2;                                     // 손가락 두께(m)
const R_BLADE = 0.011;                                          // 칼날·손잡이 충돌 구 반지름: 날 높이의 반(1.05cm)을 덮음
export const TOOL = {
  tcp: TIP,
  shapes: [
    { type: 'cylinder', r: 0.0375, z0: 0, z1: 0.036, color: '#4a4f57' },                      // 그리퍼 받침 Ø75 × 36.3mm
    { type: 'box', size: [0.126, 0.04, 0.07], at: [0, 0, 0.071], color: '#5b616b' },          // 몸체·링크(닫힘 폭 126.4mm, 깊이는 옆 그림 손가락부 35mm 를 cm 로 올림)
    // 손가락 둘이 손잡이를 양쪽에서 쥠: 두께는 닫힘 폭 38.3mm 의 반(두 손가락이 맞닿은 폭), 폭은 패드 폭 22mm
    ...[-1, 1].map((s) => ({ type: 'box', size: [FINGER, 0.022, GRIP_TOP - 0.106], at: [s * (BLADE_H / 2 + FINGER / 2), 0, (0.106 + GRIP_TOP) / 2], color: '#3a3f47' })),
    { type: 'cylinder', r: BLADE_H / 2, z0: H0, z1: H1, color: '#a8784a' },                   // 손잡이(나무)
    { type: 'box', size: [0.002, BLADE_H, BLADE], at: [0, 0, H1 + BLADE / 2], color: '#c9ced6' },   // 날(두께 1mm 를 화면에 보이게 2mm 로)
  ],
  spheres: [
    [0, 0, 0.03, 0.045], [-0.04, 0, 0.071, 0.04], [0, 0, 0.071, 0.04], [0.04, 0, 0.071, 0.04],    // 받침·몸체
    [0, 0, 0.12, 0.022], [0, 0, 0.15, 0.022],                                                      // 손가락
    ...[0.175, 0.195, 0.215, 0.235].map((z) => [0, 0, z, R_BLADE]),                              // 드러난 손잡이
    ...[0, 1, 2, 3, 4, 5].map((k) => [0, 0, TIP - R_BLADE + 0.001 - 0.02 * (5 - k), R_BLADE]),    // 날(2cm 간격, 끝 구가 칼끝을 덮음)
  ],
};

// ---- 건네는 곳 다섯 군데 ----
// 모두 x = D/2(가운데), 칼끝 높이 같음. y 는 왼손 앞(−yArm)부터 오른손 앞(+yArm)까지 같은 간격(yArm/2 = 9.4cm, MIN_SPATIAL 6cm 보다 넓음).
// 받는 사람이 어느 손으로든 몸을 움직이지 않고 닿는다(손잡이 가운데가 가까운 쪽 어깨에서 팔 편 길이 armToWrist 안, test/task_C1.test.js 가 검사).
// ref: Cakmak et al. 2011 §II-B ('the human should not need to move in order to take the object'), CCOHS 위 문서 ('within arm's reach')
// 좌우로 손 앞까지만 두는 이유: 경유점 툴 방향은 받침에서 바깥쪽(scripts/make_paths.mjs radial)이라, 받침에서 본 사람 몸 폭(±15°, 위팔 바깥 y 0.24m / x 0.9m) 밖
// 구간에서는 칼끝이 사람을 향하는 후보가 없다(당시 셋째 숫자, 지금은 tasks/C1/metrics.mjs 의 접근 속도). 손 바깥(±0.37m, ±40°)까지 둔 첫 계산에서 그 구간 4묶음의 '칼끝이 사람을 향한 시간'이 모두 0 이었음(측정 2026-10-21)
// 높이: 손잡이가 팔꿈치(탁자) 높이에 가깝게 가장 낮게(CCOHS 위 문서 'at or slightly below elbow height'): 칼 충돌 구가 탁자에서 1cm(경로 계산 TABLE_MARGIN)
// 넘게 뜨는 칼끝 3cm. 손잡이를 어깨 높이로 올린 윗줄도 시험했지만 칼을 아래로 든 M0609 가 공통 직선 끝(10cm 위)까지 닿지 않았음
// (측정 node line.mjs: 칼끝 0.267m 까지 역기구학 됨, 0.277m 실패 — 팔이 거의 펴짐)
// 칼끝은 아래를 향한다: 칼끝을 받는 사람에게서 돌리고 손잡이를 내미는 것이 안전하고 사회적으로도 받아들여진다.
// ref: Ortenzi et al. 2021 (위) §V Safety ('pointing the tip of a knife away', 'handing over a knife by offering its handle ... more acceptable than thrusting a blade')
// 넣고 빼는 공통 직선 10cm(툴 축 = 연직): Cakmak et al. 2011 §III-C 의 로봇이 놓은 뒤 물러나는 거리('moves the end-effector 10cm toward itself')
export const HAND_X = D / 2, TIP_Z = 0.03, APPROACH = 0.10;
// 받는 사람이 쥘 손잡이 가운데(건넬 때 툴 축이 연직 아래이므로 칼끝 위로 BLADE + 드러난 손잡이의 반)
export const GRASP_Z = TIP_Z + BLADE + (H1 - GRIP_TOP) / 2;
const SPOTS = [-2, -1, 0, 1, 2].map((k) => (k * yArm) / 2);   // 사람이 보기에 오른쪽(+y)으로 갈수록 뒤 번호
const NAMES = { ko: ['가', '나', '다', '라', '마'], en: ['a', 'b', 'c', 'd', 'e'] };   // 영어는 카드 이름(A/B/C)과 겹치지 않게 소문자(shelf 와 같음)
export const SHOULDERS = [-1, 1].map((s) => [xT, s * (B.bideltoid / 2), zShoulder]);   // 견봉(어깨 끝) 위치
export const REACH = B.armToWrist;

// 출발: 칼꽂이에서 칼을 막 뺀 자세(칼끝이 칼꽂이 위 4cm: 경로 계산은 목적지·출발 자세가 장애물에서 3cm 넘게 떨어지길 요구(scripts/make_paths.mjs poseFor),
// 칼끝 구 아래 끝이 칼끝보다 1mm 낮아 cm 단위로 올림). 칼꽂이는 로봇 바로 앞(사람 쪽): 로봇 끝이 사람 앞쪽에서 다가오면 옆에서 다가올 때보다
// 피부 전도(스트레스)가 낮았고 앞쪽은 움직임이 사람 시야 안에 있다.
// ref: Lu et al. 2022, HFES 66(1):537-541 (front 0.511 vs right side 0.646 skin conductance; 'participants have a better vision of the co-robot ... from the front'),
//      https://par.nsf.gov/servlets/purl/10417872
// 받침에서 거리는 출발 자세가 되는 가장 가까운 값(사람에게서 가장 멀게): 측정 node blockr.mjs → 0.12·0.15·0.18m 는 충돌 없는 자세 없음, 0.20m 됨.
// 처음 계산(칼꽂이를 로봇 옆 −90°)에서는 출발 구간 경유점이 사람 몸 폭 밖이라 그 두 구간이 카드 2장 묶음만 되었음(측정 2026-10-21, 4/50 묶음)
// 칼꽂이 높이 = 날 길이(날이 다 들어감). 바닥 8cm 사각은 화면용(근거 없음, 경로에는 높이만 영향)
const BLOCK_H = BLADE, BLOCK_W = 0.08, BLOCK = [0.20, 0, 0];

export default {
  id: 'C1',
  name: { ko: '칼 건네기', en: 'Knife hand-over' },
  intro: {
    ko: '로봇이 칼꽂이에서 꺼낸 칼을 앉아 있는 사람에게 건넵니다. 사람 앞 다섯 곳에서 차례로 칼끝을 아래로 하고 손잡이를 내밉니다. 각 지점으로 내려가고 올라오는 직선은 모든 경로가 같고, 지점 사이를 옮기는 길만 다릅니다.',
    en: 'The robot hands a knife, taken from a knife block, to a seated person. At five spots in front of the person, one after another, it holds out the handle with the tip pointing down. Going down to and up from each spot is the same straight line for every route; only the way between spots differs.',
  },
  robot: 'm0609',
  base: { surface: [2 * (xT - rT), 2 * (xT - rT)] },   // 받침이 놓인 탁자(m): 앞 끝이 사람 가슴 앞면(x = D − 가슴 두께/2). 폭은 같은 값(정사각, 화면용, 근거 없음): 건네는 곳(|y| 0.19m 이하)과 로봇이 들어가면 됨
  tool: TOOL,
  obstacles: {
    rods: [],
    boxes: [{ min: [BLOCK[0] - BLOCK_W / 2, BLOCK[1] - BLOCK_W / 2, 0], max: [BLOCK[0] + BLOCK_W / 2, BLOCK[1] + BLOCK_W / 2, BLOCK_H], kind: 'knife_block', color: '#8a5a3c' }],
  },
  people: [{ parts }],
  start: { pos: [BLOCK[0], BLOCK[1], BLOCK_H + 0.04], dir: [0, 0, -1] },
  goals: SPOTS.map((y, k) => ({ id: `G${k + 1}`, name: { ko: NAMES.ko[k], en: NAMES.en[k] }, pos: [HAND_X, y, TIP_Z], dir: [0, 0, -1], approach: APPROACH })),
  practice: 'shelf',
  metrics: ['time_s', 'C1_blade_cm', 'C1_tip_approach_cms'],
  demo: ['start', 'G3'],   // 소개 화면: 칼꽂이에서 가운데 지점으로
  views: {
    back: { pos: [-0.45, -0.85, 1.0], target: [0.42, 0, 0.12] },   // 경로가 크게 보이고 로봇·사람이 함께 들어오게(화면 비교 2026-11-07)
    top: { pos: [0.45, 0, 2.6], target: [0.45, 0, 0.1] },
    side: { pos: [0.45, -2.2, 0.75], target: [0.45, 0, 0.2] },
  },
  // 경유점 격자(scripts/make_paths.mjs transfers): 반지름은 받침 가까이(물러났다 건네는 길, Lu et al. 2022 'constrained trajectory')부터 손 위를 지나
  // 가슴 앞까지, 높이는 손 위(공통 직선 끝 0.13m 근처)부터 머리 높이까지, 툴 기울기는 건넬 때와 같은 칼끝 아래(90°)부터 사람 쪽(20°, shelf 값)까지.
  // 값은 이 장면 치수에서 정함(칼꽂이 반지름 0.20m, 건네는 곳 반지름 0.45~0.49m, 손끝 x 0.49m, 가슴 앞 x 0.78m, 머리 꼭대기 z 0.65m)
  plan: { via_r: [0.25, 0.35, 0.45, 0.55, 0.65], via_z: [0.15, 0.30, 0.45, 0.60], via_tilt_deg: [20, 55, 90] },
};
