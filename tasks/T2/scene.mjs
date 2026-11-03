// 작업 'T2'(콘셉트): 작업자 옆 용접 셀. 작업자가 맞은편에 서서 받침에 부품을 놓고, 로봇은 양옆 지그 두 곳의 이음매 다섯 곳을 용접 토치로 찾아간다.
// 목적지 다섯 곳은 모두 용접할 이음매다. 참가자가 들를 순서를 고르므로(src/main.js pickGoal) '받침에서 집기 → 용접 → 거치대에 두기'처럼 순서가 정해진 일은
// 목적지로 쓸 수 없고, 토치는 부품을 옮기지 못한다. 그래서 받침은 작업자 쪽 장애물로 두었다(사람이 놓고 로봇이 그 자리에 공정을 하는 공유 작업 구도,
// ref: Lasota & Shah 2015, Human Factors 57(1):21-33 'human participants placed eight screws ..., while the robot simulated the application of a sealant',
//      https://pmc.ncbi.nlm.nih.gov/articles/PMC4359211/)
// 좌표는 로봇 받침 기준(m, z 가 위, 받침 윗면 = 작업대 윗면 z=0). 모양 규칙은 tasks/index.mjs 맨 위. 숫자 근거는 줄마다 ref/측정 주석.
const deg = Math.PI / 180;
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);

// ---------- 작업자(사람 모형): ANSUR II 공개 자료(미 육군 2012, 남 4,082명·여 1,986명) 전체 중앙값(mm) ----------
// ref: Gordon et al. 2014, NATICK/TR-15/007, 공개 자료 https://www.openlab.psu.edu/ansur2/ (ANSUR_II_MALE/FEMALE_Public.csv)
// 측정: python3 ansur_medians.py (두 파일을 합친 6,068명의 중앙값) → 아래 값
const A = {
  stature: 1719, acromialheight: 1410, acromionradialelength: 328, forearmhandlength: 469, biacromialbreadth: 404,
  chestdepth: 251, chestbreadth: 283, headbreadth: 152, headlength: 197, neckcircumference: 380, bicepscircumferenceflexed: 341, forearmcircumferenceflexed: 297,
};
const mm = (v) => v / 1000;
// 서 있을 때 팔꿈치 높이 = 어깨 높이 − 어깨~팔꿈치 길이(사람마다 빼서 중앙값). 측정: 같은 스크립트 → 1,080mm
const ELBOW_H = 1.080;
// 작업대 높이 = 팔꿈치 높이 − 7.5cm. 부품을 놓는 일은 '가벼운 일'(조립 라인)이라 팔꿈치보다 5~10cm 아래, 그 가운데 값
// ref: CCOHS, 'Working in a Standing Position - Basic Information' (Light work ... about 5-10 cm below elbow height),
//      https://www.ccohs.ca/oshanswers/ergonomics/standing/standing_basic.html
const BENCH_H = ELBOW_H - 0.075;
const zOf = (h) => h - BENCH_H;   // 바닥에서 잰 높이 → 로봇 좌표 z

// 작업대: 로봇 팔(툴 제외)이 닿는 거리만큼 사방으로. 팔 끝(플랜지)까지 거리 0.411 + 0.368 + 0.121 = 0.900m (lib/robot.js JOINTS, 두산 공식 모델)
// 그래서 작업자는 팔이 닿는 곳 밖에 서고, 툴(토치)만 작업자 쪽으로 더 나올 수 있다
const HALF = 0.411 + 0.368 + 0.121;

// 몸통: 앞뒤 두께와 너비의 평균을 지름으로 하는 캡슐, 작업대 끝에 붙어 선다(CCOHS: 'Keep body close to the work', 위 같은 쪽)
const R_TORSO = (mm(A.chestdepth) + mm(A.chestbreadth)) / 4;
const X_W = HALF + R_TORSO;   // 작업자 몸 가운데(로봇 정면 +x, 작업대 맞은편)
const Z_SH = zOf(mm(A.acromialheight)), Z_EL = zOf(ELBOW_H), Z_TOP = zOf(mm(A.stature));
const R_HEAD = (mm(A.headbreadth) + mm(A.headlength)) / 4, R_NECK = mm(A.neckcircumference) / (2 * Math.PI);
const R_UARM = mm(A.bicepscircumferenceflexed) / (2 * Math.PI), R_FARM = mm(A.forearmcircumferenceflexed) / (2 * Math.PI);
const Y_SH = mm(A.biacromialbreadth) / 2;
// 받침(작업자가 부품을 놓는 곳): 두 손 앞. 크기 TRAY×TRAY, 높이 TRAY_H. UNVERIFIED: 화면용 크기, 목적지가 아니라 장애물로만 쓰임
const TRAY = 0.20, TRAY_H = 0.02;
// 아래팔: 위팔은 옆구리에 수직, 팔꿈치를 90° 굽혀 아래팔을 수평으로 받침 쪽에 둔다. 손끝이 받침 가까운 가장자리 안쪽(손 반지름만큼 들어온 y)에 오도록
// 아래팔을 안으로 모은다(계산, 약 21°). 팔꿈치 뒤에서 손끝까지 = forearmhandlength 이고 팔꿈치 뒤 끝을 위팔 캡슐 겉면으로 보아(근사)
// 팔꿈치 축에서 손끝까지 L = forearmhandlength − 위팔 반지름
const FARM_L = mm(A.forearmhandlength) - R_UARM, HAND_Y = TRAY / 2 - R_FARM;
const FINGER_X = X_W - Math.sqrt(FARM_L ** 2 - (Y_SH - HAND_Y) ** 2);   // 손끝 x(= 받침 가까운 가장자리)
const arm = (s) => {
  const e = [X_W, s * Y_SH, Z_EL], f = [FINGER_X, s * HAND_Y, Z_EL], d = unit(f.map((v, i) => v - e[i]));
  return [
    { a: [X_W, s * Y_SH, Z_SH - R_UARM], b: e, r: R_UARM },                       // 위팔(수직)
    { a: e, b: f.map((v, i) => v - d[i] * R_FARM), r: R_FARM },                    // 아래팔+손(수평, 끝 반구 겉면이 손끝)
  ];
};
const WORKER = {
  parts: [
    { a: [X_W, 0, zOf(R_TORSO)], b: [X_W, 0, Z_SH - R_TORSO], r: R_TORSO },   // 몸통·다리(바닥~어깨)
    { a: [X_W, 0, Z_SH], b: [X_W, 0, Z_TOP - R_HEAD], r: R_NECK },              // 목
    { c: [X_W, 0, Z_TOP - R_HEAD], r: R_HEAD },                                 // 머리(꼭대기 = 키)
    ...arm(1), ...arm(-1),
  ].map((p) => (p.c ? { c: r3(p.c), r: +p.r.toFixed(4) } : { a: r3(p.a), b: r3(p.b), r: +p.r.toFixed(4) })),
};

// ---------- 받침 ----------
// 손끝에서 바로 시작(손끝이 받침 가까운 가장자리 위). 받침 가운데는 어깨에서 팔 길이(어깨~팔꿈치 328 + 팔꿈치~손끝 469 = 797mm) 안이라
// 어깨·몸통을 쓰지 않고 팔만 뻗어 닿는다(Area B). 계산: 어깨(위팔 캡슐 꼭대기)~받침 가운데 0.658m (test/task_T2.test.js 가 검사)
// ref: Bosch Rexroth, 'Ergonomics Guidebook for Manual Production Systems' 3.0 (2012) p.8: Area A 'pure lower arm movements', 'workpiece support';
//      Area B 'Upper and lower arm movements without use of the shoulders', https://dr.ddn.upes.ac.in/bitstream/123456789/1847/1/3842525794_Ergonomic_Guidebook_1.2012.pdf
const trayBox = { min: r3([FINGER_X - TRAY, -TRAY / 2, 0]), max: r3([FINGER_X, TRAY / 2, TRAY_H]), kind: 'tray', color: '#b8bec6' };

// ---------- 토치 ----------
// Fronius Robacta 400 0°(곧은 목) 부품표 도면에서 잰 치수: 장착면~TCP L=250mm, 와이어 돌출(stick out) 12mm.
// 도면(400dpi)에서 L=250mm 가 1,246px(0.2006mm/px). 장착 너트 지름 51mm(장착면에서 9~40mm), 목 21mm(62~144mm), 노즐 홀더 25mm(153~185mm),
// 가스 노즐 22mm→끝 16mm(186~238mm). 장착면을 로봇 플랜지로 둔다(장착 브래킷·충돌 센서는 생략)
// ref: Fronius, 'Robacta 400 Spare parts list' 4204150189_01 (2007) p.2/5 ROBACTA 400 - Standard,
//      https://www.solik.sk/public/media/14175/roboticky-mig-mag-horak-robacta-400-fronius-en.pdf (pdftocairo 로 그려 픽셀로 잼)
// 곧은 목 로봇 토치가 실제 제품군에 있음: ref: ABICOR BINZEL ROBO 455 D 자료 'neck either straight or with a 22° or 45° bend',
//      https://www.solik.sk/public/media/9200/robo-standard-455-d-kvapalinou-chladeny-system-horakov-abicor-binzel-en.pdf
const TCP = 0.250;
const TORCH_SHAPES = [
  { type: 'cylinder', r: 0.0256, z0: 0, z1: 0.040, color: '#3a3f47' },               // 장착 너트
  { type: 'cylinder', r: 0.0105, z0: 0.040, z1: 0.153, color: '#5b616b' },           // 목
  { type: 'cylinder', r: 0.0126, z0: 0.153, z1: 0.186, color: '#3a3f47' },           // 노즐 홀더
  { type: 'cylinder', r: 0.0111, r1: 0.0079, z0: 0.186, z1: 0.238, color: '#b87333' }, // 가스 노즐(구리)
];
// 충돌 구: 도형을 모두 감싸게(test/tasks.test.js 가 도형 겉면이 구 밖으로 얼마나 나오는지 잼)
const TORCH_SPHERES = [
  [0, 0, 0.020, 0.033],
  ...[0.050, 0.071, 0.092, 0.113, 0.134].map((z) => [0, 0, z, 0.015]),
  [0, 0, 0.158, 0.017], [0, 0, 0.180, 0.017],
  ...[0.199, 0.217, 0.232].map((z) => [0, 0, z, 0.015]),
];

// ---------- 이음매(목적지)와 토치 방향 ----------
// T 이음 필릿 용접: 작업 각도 45°(두 판에서 같은 거리), 진행 각도 5~15° 중 가운데 10°(밀기, 토치 축이 진행 방향으로 기욺)
// ref: Miller Electric, 'Understanding the Basics of MIG Welding for Mild Steel' (T-joint ... Keep the gun at a 45-degree angle;
//      travel angle of 5 to 15 degrees), https://www.millerwelds.com/resources/article-library/understanding-the-basics-of-mig-welding-for-mild-steel
const WORK = 45 * deg, TRAVEL = 10 * deg;
// 각도는 이음매 기준. 부품은 이음매가 로봇을 향하게 놓는다: 이음매 축 = 로봇 받침 축에서 이음매로 가는 수평 방향에 수직(로봇 둘레 접선).
// 작업 각도는 이음매 축에 수직인 면(받침 축 방향 + 연직)에서 아래판과 45°, 토치 몸은 로봇 쪽(축 = 아래 cos45 + 로봇에서 먼 쪽 sin45).
// 진행 각도는 그 면에서 이음매 축 쪽으로 10°, 진행 방향은 로봇 둘레를 반시계로 도는 쪽(정의일 뿐, 모든 이음매에 같은 규칙).
// 측정(probe.mjs): 이음매 다섯 곳 모두 이 방향으로 목적지 자세가 있음. 이음매 축을 지그 직선(x)으로 둔 판(5차 계산)은 같은 지그 안
// W1↔W3 묶음 4개에서 세 카드의 '사람과 최소 거리'가 모두 34cm 로 같아져 쓰지 않았다
function weldDir(pos) {
  const out = unit([pos[0], pos[1], 0]), e = [-out[1], out[0], 0];   // 로봇에서 먼 쪽, 이음매 축(반시계 접선)
  const w = [out[0] * Math.sin(WORK), out[1] * Math.sin(WORK), -Math.cos(WORK)];   // 작업 면 성분(이음매 축에 수직, 단위)
  return w.map((v, i) => v * Math.cos(TRAVEL) + e[i] * Math.sin(TRAVEL));
}

// 지그 두 곳. 목적지(토치 끝 TCP)는 지그 윗면에서 SEAM_UP 위의 빈 공간이다. 공용 경로 계산이 목적지 자세를 장애물에서 3cm 넘게 떨어뜨리므로
// (scripts/make_paths.mjs poseFor 'c.clear > 0.03') 부품(T 이음 판)을 그 3cm 안에 장애물로 그릴 수 없어 그리지 않았다(계약 한계, 보고함).
// 측정: SEAM_UP 0.035 에서 목적지 자세의 장애물 여유 3.2~3.3cm. 실제 용접의 와이어 돌출은 12mm(위 Robacta 도면)라 이 높이만큼 실제보다 떠 있다
// 자리(측정으로 고름, 기준: 구간마다 후보들의 '사람과 최소 거리'가 서로 달라 카드 세 장의 숫자가 갈리는 것). φ 는 로봇에서 본 방향(+x 작업자 쪽 0°)
//   1차(오른쪽 지그 φ −107°·−84°·−63°, 왼쪽 φ 96°·68°): 오른쪽은 로봇 어깨 덮개(link 2, J1 과 함께 돌아 팔이 뻗는 방향의 오른쪽을 봄)가 작업자를 향해
//     같은 지그 안 구간은 모든 후보가 덮개 거리에 묶였다(W3>W2 후보 79개 32.6~33.7cm, 세 카드가 같은 숫자인 묶음 3개).
//   2차(왼쪽 φ 78°·104°·125°, 오른쪽 뒤 φ −138°·−158°): 작업자에서 먼 왼쪽 뒤 구간이 묶였다(W2>W3 후보 82개 53.8~53.9cm).
//   지금(왼쪽 φ 46°·67°·97°, 오른쪽 φ −48°·−80°): 두 지그를 작업자 쪽으로 당겼다. 최종 계산(m0609-4)의 카드 묶음 50개 모두 세 숫자가 서로 다르고,
//     묶음 안 '사람과 최소 거리' 범위는 최소 2·중앙값 13.5·최대 26cm(analyze.mjs public/data/tasks/T2.json)
const JIG_TOP = 0.06, SEAM_UP = 0.035, JIG_W = 0.16, JIG_END = 0.10;   // 지그 높이·너비·이음매 밖으로 남는 길이(m). UNVERIFIED(화면용 크기)
// 지그 하나 = 이음매(부품)들이 놓인 직선(u 축 방향, 다른 축의 좌표 at), 로봇에서 먼 쪽(side: 다른 축 부호), 이음매 좌표(u 축)
const JIGS = [
  { u: 0, at: 0.42, side: 1, seams: [0.40, 0.18, -0.05] },    // 왼쪽 지그(x 방향 직선): 이음매 셋
  { u: 0, at: -0.42, side: -1, seams: [0.38, 0.07] },         // 오른쪽 지그: 이음매 둘(받침 뒤 케이블 쪽 돌출(−y)과 1.5cm 넘게 떨어지게 x 0.07 부터)
];
const at3 = (u, a, b, z) => { const p = [0, 0, z]; p[u] = a; p[1 - u] = b; return p; };   // u 축 좌표 a, 다른 축 좌표 b
const goals = [], boxes = [trayBox], rods = [];
for (const j of JIGS) {
  const z = JIG_TOP + SEAM_UP, lo = Math.min(...j.seams), hi = Math.max(...j.seams);
  for (const s of j.seams) { const pos = at3(j.u, s, j.at, z); goals.push({ pos, dir: weldDir(pos), jig: j }); }
  const a = at3(j.u, lo - JIG_END, j.at - JIG_W / 2, 0), b = at3(j.u, hi + JIG_END, j.at + JIG_W / 2, JIG_TOP);
  boxes.push({ min: r3(a), max: r3(b), kind: 'jig', color: '#6d7580' });
  j.box = { a, b };
}

// 가림막: 용접 빛을 막는다. 지그의 작업자 쪽 끝에서 SCREEN_GAP 떨어진 x 평면에 세우고, 그 지그의 모든 이음매에서 작업자 머리 구 겉면의 점(피보나치 점 200개)으로
// 가는 직선이 그 면을 지나는 점을 모두 덮는 크기(계산, 눈은 머리 안에 있으므로 함께 막힘). 규정이 가림막 대신 보안경(goggles)도 허용하므로
// 막아야 할 최소 대상을 눈으로 보고 머리만 덮었다(어깨·몸까지 막는지는 규정 문장으로 정하지 못함: UNVERIFIED, 보고함)
// ref: 29 CFR 1910.252(b)(2)(iii) 'Workers or other persons adjacent to the welding areas shall be protected from the rays by noncombustible or
//      flameproof screens or shields', https://www.law.cornell.edu/cfr/text/29/1910.252
const SCREEN_GAP = 0.05, SCREEN_T = 0.02;   // 가림막과 지그 사이, 가림막 두께(m). UNVERIFIED(화면용)
const HEAD_C = [X_W, 0, Z_TOP - R_HEAD], HEAD_PTS = Array.from({ length: 200 }, (_, k) => {   // 머리 구 겉면의 고른 점(피보나치 구면 점)
  const z = 1 - (2 * k + 1) / 200, r = Math.sqrt(1 - z * z), a = k * Math.PI * (3 - Math.sqrt(5));
  return [HEAD_C[0] + R_HEAD * r * Math.cos(a), HEAD_C[1] + R_HEAD * r * Math.sin(a), HEAD_C[2] + R_HEAD * z];
});
for (const j of JIGS) {
  const x = Math.max(j.box.a[0], j.box.b[0]) + SCREEN_GAP, ys = [], zs = [];
  for (const g of goals.filter((g) => g.jig === j)) for (const h of HEAD_PTS) {
    const t = (x - g.pos[0]) / (h[0] - g.pos[0]);
    ys.push(g.pos[1] + t * (h[1] - g.pos[1])); zs.push(g.pos[2] + t * (h[2] - g.pos[2]));
  }
  boxes.push({ min: r3([x - SCREEN_T / 2, Math.min(...ys), 0]), max: r3([x + SCREEN_T / 2, Math.max(...ys), Math.max(...zs)]), kind: 'screen', color: '#3f8f87' });
}

// 흄 후드: 지그 바깥쪽에서 이음매를 향한 슬롯 후드. 이음매에서 후드 입구까지 6in(0.152m, 표의 가장 가까운 구간 4~6in 의 끝), 슬롯 너비 3in(7.6cm),
// 덕트 지름 3in(그 구간의 값). 풍량·포집 속도는 장면에 없다(모양만)
// ref: 29 CFR 1910.252(c)(3)(i) 'placed ... as near as practicable to the work', 표: 4 to 6 inches from arc → 150 cfm, duct 3 in;
//      '3-inch (7.6 cm) wide flanged suction opening', https://www.law.cornell.edu/cfr/text/29/1910.252
const IN = 0.0254, HOOD_D = 6 * IN, SLOT = 3 * IN, DUCT_R = 1.5 * IN, HOOD_END = 0.05;   // HOOD_END: 슬롯이 끝 이음매 밖으로 남는 길이(m). UNVERIFIED
for (const j of JIGS) {
  const z = JIG_TOP + SEAM_UP, lo = Math.min(...j.seams) - HOOD_END, hi = Math.max(...j.seams) + HOOD_END;
  const face = j.at + j.side * HOOD_D, back = face + j.side * 2 * DUCT_R;
  boxes.push({ min: r3(at3(j.u, lo, Math.min(face, back), z - SLOT / 2)), max: r3(at3(j.u, hi, Math.max(face, back), z + SLOT / 2)), kind: 'hood' });
  // 덕트: 후드 뒤에서 바깥쪽 작업대 끝까지 수평(배기 장치는 작업대 밖이라 그리지 않음). 위로 세우면 화면에서 장면을 가려 눕혔다(화면 확인)
  rods.push({ a: r3(at3(j.u, (lo + hi) / 2, back, z)), b: r3(at3(j.u, (lo + hi) / 2, j.side * HALF, z)), r: DUCT_R, kind: 'duct' });
}

const NAMES = { ko: ['가', '나', '다', '라', '마'], en: ['a', 'b', 'c', 'd', 'e'] };   // shelf 와 같은 규칙(영어는 카드 이름 A/B/C 와 겹치지 않게 소문자)
// 이음매에 토치 축을 따라 넣고 빼는 공통 직선(m). 측정(probe.mjs): 목적지 자세의 장애물 여유 3.3cm → 0.10m 빼낸 자세 5.8~10.2cm 라
// 옮기기 구간이 지그·후드에 붙어서 시작하지 않는다. 공통 구간은 지표에서 빠지고 모든 카드에 같은 시간만 더하므로 그 이상 늘리지 않음
const APPROACH = 0.10;

export default {
  id: 'T2',
  name: { ko: '용접 셀', en: 'Welding cell' },
  intro: {
    ko: '작업자가 맞은편에 서서 받침에 부품을 놓습니다. 로봇은 용접 토치를 양옆 지그의 이음매 다섯 곳에 차례로 가져갑니다. 이음매마다 토치를 넣고 빼는 직선은 모든 경로가 같고, 이음매 사이를 옮기는 길만 다릅니다.',
    en: 'A worker stands across the bench and places parts on the tray. The robot brings its welding torch to five seams on the jigs on both sides, one after another. Going into and out of each seam is the same straight line for every route; only the way between seams differs.',
  },
  robot: 'm0609',
  base: { surface: [2 * HALF, 2 * HALF] },
  tool: { tcp: TCP, shapes: TORCH_SHAPES, spheres: TORCH_SPHERES },
  obstacles: { rods, boxes },
  people: [WORKER],
  start: { pos: [0.25, 0, 0.30], dir: [0, 0, -1] },   // 로봇 앞에서 토치가 아래를 보는 대기 자세. 측정: 출발 구간 5개 모두 카드 3장 묶음 2판
  goals: goals.map((g, k) => ({ id: `W${k + 1}`, name: { ko: NAMES.ko[k], en: NAMES.en[k] }, pos: r3(g.pos), dir: g.dir.map((v) => Math.round(v * 1e6) / 1e6), approach: APPROACH })),
  practice: 'shelf',
  // 카드 숫자: 이동 시간(작업끼리 시간 가중치 비교, owner 결정), 사람과 최소 거리, 사람 쪽 최고 속도(정의와 출처는 lib/metrics.js).
  // 가까운 거리와 빠른 접근 속도가 작업자 스트레스를 높임: ref: Kato & Arai 2009, IJAT 3(5):569-579 'higher speeds of an approaching robot's motion
  //   and closer distances between human operator and industrial robot increase mental stress related to emotion', https://doi.org/10.20965/ijat.2009.p0569
  // 사람을 피해 떨어진 경로에서 더 안전·편안하다고 느낌: ref: Lasota & Shah 2015 (위, 'a 15.1% greater separation distance ... felt safer and more comfortable')
  // 빠른 움직임은 작업 부하·불안을 높임: ref: Koppenborg et al. 2017, HFEMSI 27(4):197-209, https://doi.org/10.1002/hfm.20703 (Crossref 초록)
  metrics: ['time_s', 'person_cm', 'approach_cms'],
  demo: ['start', 'W1'],   // 소개 애니메이션: 왼쪽 지그의 작업자 쪽(+x) 끝 이음매(가)로 가는 모습. 처음 화면(뒤에서)에서 토치와 작업자가 함께 보임(스크린샷 확인)
  views: {   // 카메라: 화면 확인(휴대폰 390×844 스크린샷)으로 작업자·가림막·이음매 다섯 곳이 처음 화면에 함께 보이게
    back: { pos: [-1.15, -0.8, 1.3], target: [0.35, 0, 0.15] },
    top: { pos: [0.3, 0, 2.8], target: [0.3, 0, 0.1] },
    side: { pos: [0.4, -2.3, 0.9], target: [0.4, 0, 0.25] },
  },
};
