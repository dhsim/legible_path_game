// 작업 'T1'(어질러진 방 정리): 방바닥에 고정한 로봇이 바구니 위에서 출발해, 방에 흩어진 옷 다섯 벌을 차례로 집으러 간다.
// 좌표는 로봇 받침 기준(m, z 가 위, z=0 이 방바닥). 모양 규칙은 tasks/index.mjs 맨 위. 가구는 모두 직접 만든 단순 도형.
// ref: 노인이 로봇 도움을 원한 집안일은 청소, 물건 가져오기·정리(fetching/organizing)였고, 단점으로 '로봇이 집 안 물건을 깨뜨릴 수 있음'을 들었다.
//      Beer et al. 2012, HRI pp.335-342, doi:10.1145/2157689.2157806, Table 3 'Damage to Environment', https://pmc.ncbi.nlm.nih.gov/articles/PMC6592031/
//
// 구간 구조: 게임은 '출발 → 목적지 → 목적지 …'를 참가자가 정한 순서로 잇는다(src/main.js pickGoal). 옷을 하나 집을 때마다 바구니로
// 돌아가는 고정 구간은 작업 규칙(tasks/index.mjs)에 없다. 그래서 집은 옷은 집게에 쥔 채 다음 옷으로 가고, 바구니에 넣는 마지막 동작은 생략한다(소개 글에 적음).
//
// 높이: 로봇을 바닥에 두면 팔이 닿는 높이가 낮다(측정: node tasks/T1/measure.mjs reach → 툴을 아래로 향하면 툴 끝 높이 0.45m 는 반지름 0.45m 까지,
// 0.60m 이상은 해 없음). 그래서 공식 범위가 있는 높이는 그 범위의 가장 낮은 값을 쓴다.
// ref: 2010 ADA Standards, https://www.access-board.gov/ada/ : 902.3 작업면 높이 28-34 in(710-865mm), 903.5 벤치 앉는 면 17-19 in(430-485mm),
//      903.4 등받이는 앉는 면 위 18 in(455mm) 이상까지, 306.3 무릎 공간 높이 27 in(685mm)
const deg = Math.PI / 180;
const polar = (r, th, z) => [r * Math.cos(th), r * Math.sin(th), z];
const radial = (th, tilt) => [Math.cos(th) * Math.cos(tilt), Math.sin(th) * Math.cos(tilt), -Math.sin(tilt)];
const box = (min, max, kind, color) => ({ min, max, kind, color });
const rod = (a, b, r, kind, color) => ({ a, b, r, kind, color });
const C = { bed: '#9fb3c8', wood: '#b08a62', glass: '#cfe8f3', laptop: '#5b6470', basket: '#e3d3a8' };
const rods = [], boxes = [];
// 가구 위치(로봇에서의 방향·거리)는 실제 방 배치 근거가 없다(UNVERIFIED). 다섯 옷이 모두 팔이 닿는 범위(위 측정) 안에 들고, 받침과 겹치지 않게
// (scripts/make_paths.mjs 가 시작할 때 받침과 장면 사이 MARGIN 을 검사) 고른 자극 배치다. 다리 굵기·판 두께처럼 화면용 작은 치수도 UNVERIFIED

// 앉는 면 높이(ADA 903.5 최솟값 430mm): 의자 앉는 판, 침대 윗면, 협탁 윗면이 함께 쓴다. 침대·협탁 높이의 표준은 찾지 못해(UNVERIFIED) 새 숫자를 만들지 않았다
export const SIT = 0.43;

// 침대(−y 쪽, 긴 변이 로봇을 봄), 97×195cm.
// ref: JIS S 1102:2017 싱글 97×195cm. Wikipedia 'Bed size' 표에서 읽음(JIS 원문은 못 읽음), https://en.wikipedia.org/wiki/Bed_size
// 로봇에서 50cm(UNVERIFIED 배치): 침대 위 옷에 팔이 닿는 깊이는 아래 GOALS.bed 측정
const BED = { x: [-1.0, 0.95], y: [-1.47, -0.50] };
boxes.push(box([BED.x[0], BED.y[0], 0], [BED.x[1], BED.y[1], SIT], 'bed', C.bed));

// 책상(+x 쪽, 앞 모서리가 로봇을 봄): 상판(윗면 710mm ADA 902.3, 아랫면 685mm ADA 306.3), 다리, 상판 위 닫힌 노트북.
// 상판 60×80cm·다리 굵기·노트북 자리(앞 모서리에서 4cm)는 UNVERIFIED(노트북이 놓이고 팔이 닿는 범위 안에 들게 고름)
const DESK_TOP = 0.71, KNEE = 0.685, DESK = { x: [0.55, 1.15], y: [-0.40, 0.40] }, DESK_LEG = 0.02;
boxes.push(box([DESK.x[0], DESK.y[0], KNEE], [DESK.x[1], DESK.y[1], DESK_TOP], 'desk', C.wood));
for (const x of [DESK.x[0] + DESK_LEG, DESK.x[1] - DESK_LEG]) for (const y of [DESK.y[0] + DESK_LEG, DESK.y[1] - DESK_LEG]) rods.push(rod([x, y, DESK_LEG], [x, y, KNEE], DESK_LEG, 'desk', C.wood));
// ref: MacBook Air (M2, 2022) 30.41 × 21.5 × 1.13 cm, https://support.apple.com/en-us/111867 (닫힌 모양이라 새 숫자가 없음)
const LAPTOP = { w: 0.3041, d: 0.215, h: 0.0113 }, LX = DESK.x[0] + 0.04;
boxes.push(box([LX, -0.30, DESK_TOP], [LX + LAPTOP.d, -0.30 + LAPTOP.w, DESK_TOP + LAPTOP.h], 'laptop', C.laptop));

// 의자(+y 쪽): 앉는 판, 다리 4개, 로봇 쪽 등받이(앉는 면 위 455mm 까지, ADA 903.4). 앉는 판 40×40cm·두께 3cm, 다리 굵기, 등받이 두께는 UNVERIFIED
const SEAT_T = 0.03, CH = { x: [-0.20, 0.20], y: [0.55, 0.95] }, BACK_TOP = SIT + 0.455, BACK_T = 0.02, LEG_R = 0.015;
boxes.push(box([CH.x[0], CH.y[0], SIT - SEAT_T], [CH.x[1], CH.y[1], SIT], 'chair', C.wood));
for (const x of [CH.x[0] + LEG_R, CH.x[1] - LEG_R]) for (const y of [CH.y[0] + LEG_R, CH.y[1] - LEG_R]) rods.push(rod([x, y, LEG_R], [x, y, SIT - SEAT_T], LEG_R, 'chair', C.wood));
boxes.push(box([CH.x[0], CH.y[0], SIT], [CH.x[1], CH.y[0] + BACK_T, BACK_TOP], 'chair', C.wood));

// 협탁(−x 쪽, 높이는 앉는 면과 같게)과 그 위 유리컵(깨지기 쉬운 물건). 협탁 40×40cm 와 유리컵 자리는 UNVERIFIED
// ref: Duralex Picardie 25cl 8.7 × 8.7 × 9 cm(판매처 표기), https://www.tingstad.com/se-en/table-setting/glassware/water--drinking-glasses/duralex-picardie-tumbler-25cl-dura1140c
const NS = { x: [-0.90, -0.50], y: [-0.20, 0.20] }, GLASS = { w: 0.087, h: 0.09 }, GC = [-0.58, -0.10];
boxes.push(box([NS.x[0], NS.y[0], 0], [NS.x[1], NS.y[1], SIT], 'nightstand', C.wood));
boxes.push(box([GC[0] - GLASS.w / 2, GC[1] - GLASS.w / 2, SIT], [GC[0] + GLASS.w / 2, GC[1] + GLASS.w / 2, SIT + GLASS.h], 'glass', C.glass));

// 빨래 바구니(위가 열린 상자: 바닥과 벽 4장, 두께 1cm 와 자리는 UNVERIFIED), 의자와 협탁 사이.
// ref: Sterilite 1.5 Bushel Laundry Basket 24 × 17 3/8 × 10 3/8 in(61.0 × 44.1 × 26.4 cm, 판매처 표기), https://www.doitbest.com/product/602538/sterilite-1-5-bushel-laundry-basket-602538/
const BK_L = 0.61, BK_W = 0.441, BK_H = 0.264, BK_T = 0.01, BK = { x: [-0.24 - BK_L, -0.24], y: [0.30, 0.30 + BK_W] };
boxes.push(box([BK.x[0], BK.y[0], 0], [BK.x[1], BK.y[1], BK_T], 'basket', C.basket));
boxes.push(box([BK.x[0], BK.y[0], 0], [BK.x[0] + BK_T, BK.y[1], BK_H], 'basket', C.basket));
boxes.push(box([BK.x[1] - BK_T, BK.y[0], 0], [BK.x[1], BK.y[1], BK_H], 'basket', C.basket));
boxes.push(box([BK.x[0], BK.y[0], 0], [BK.x[1], BK.y[0] + BK_T, BK_H], 'basket', C.basket));
boxes.push(box([BK.x[0], BK.y[1] - BK_T, 0], [BK.x[1], BK.y[1], BK_H], 'basket', C.basket));

// 툴: 두 손가락 집게(단순 도형, 실제 부품 아님). 플랜지에서 손가락 끝까지 16.3cm, 손가락 사이 8.5cm, 전체 폭 14.9cm.
// ref: Robotiq 2F-85 & 2F-140 Instruction Manual(2020-02-11) 5.2: Stroke 85 mm, Maximum height 162.8 mm, Maximum width 148.6 mm,
//      https://assets.robotiq.com/website-assets/support_documents/document/2F-85_2F-140_General_PDF_20200211.pdf
// 몸통 지름·손가락 굵기는 이 바깥 크기 안에서 고른 값(UNVERIFIED). 툴 끝 = 손가락 끝. 툴 축 둘레 방향(J6)은 역기구학이 정해서
// 손가락이 어느 쪽으로 벌어질지 모르므로, 아래 lift 는 가장 나쁜 방향으로 계산한다
const TCP = 0.163, FINGER = { x: 0.05, w: 0.015, d: 0.025, z0: 0.098 }, TIP_SPH = [0.11, 0.13, 0.15], TIP_R = 0.015;
const tool = {
  tcp: TCP,
  shapes: [
    { type: 'cylinder', r: 0.035, z0: 0, z1: 0.08, color: '#3a3f47' },
    { type: 'box', size: [0.149, 0.03, 0.02], at: [0, 0, 0.09], color: '#3a3f47' },
    ...[-1, 1].map((s) => ({ type: 'box', size: [FINGER.w, FINGER.d, TCP - FINGER.z0], at: [s * FINGER.x, 0, (FINGER.z0 + TCP) / 2], color: '#5b6470' })),
  ],
  spheres: [
    [0, 0, 0.02, 0.04], [0, 0, 0.06, 0.04], [0, 0, 0.09, 0.03], [-0.055, 0, 0.09, 0.025], [0.055, 0, 0.09, 0.025],
    ...[-1, 1].flatMap((s) => TIP_SPH.map((z) => [s * FINGER.x, 0, z, TIP_R])),
  ],
};

// 집기 직전 툴 끝 높이(옷이 놓인 면 위): 손가락 끝 구가 가장 나쁜 방향으로 놓여도 면에서 margin 이상 떨어지는 가장 낮은 높이(cm 올림).
// margin: 바닥은 작업대 여유 1cm(scripts/make_paths.mjs TABLE_MARGIN), 가구 윗면은 목적지 자세의 장애물 여유 3cm(make_paths.mjs poseFor)
export const lift = (tiltDeg, margin) => {
  const t = tiltDeg * deg, sph = TIP_SPH[TIP_SPH.length - 1];
  return Math.ceil((margin + TIP_R - (TCP - sph) * Math.sin(t) + FINGER.x * Math.cos(t)) * 100 - 1e-9) / 100;
};
// 목적지 [반지름 r(m), 방향 th(°), 높이 z(m), 툴 기울기 tilt(°, 0 = 수평으로 바깥, 90 = 아래)]. 툴 축은 로봇에서 바깥쪽(가구 쪽)을 본다.
// r·z·tilt 는 측정으로 고름: 자세와 빠져나오기 직선이 모두 되는 값 중 옷이 놓인 곳의 뜻에 맞는 끝 값(가장 안쪽, 가장 가까운 곳, 걸친 모서리에 가장 가까운 높이).
// 측정: node tasks/T1/measure.mjs goals → 목적지마다 바로 위 줄
export const GOALS = {
  // 45°: r 0.56~0.68 됨, 0.72 안 됨. 30° 는 직선 끝 여유가 r 0.68 에서 11.3cm 로 45°(14.5cm)보다 작고, 60° 는 안 됨
  bed: [0.68, -90, SIT + lift(45, 0.03), 45],   // 침대 위, 가장자리에서 18cm 안쪽
  // 수평: 잰 높이(0.55, 0.60, 0.65) 중 가장 높은 0.65(상판 아랫면 0.685 아래)에서 r 0.50 까지 됨, 0.52 안 됨. 늘어진 옷의 길이는 근거가 없어(UNVERIFIED)
  // 걸친 모서리에 가장 가까운 높이를 씀
  desk: [0.50, 0, 0.65, 0],                     // 책상 앞 모서리에 걸쳐 늘어진 옷(노트북 옆), 수평으로 집음
  // 30° 만 됨(45°·60° 는 안 됨), r 0.56~0.64 됨, 0.68 안 됨
  under: [0.64, 90, lift(30, 0.01), 30],        // 의자 밑 바닥, 앉는 판 가장자리에서 9cm 안쪽
  // 수평: z 0.60~0.85 모두 r 0.50 까지 됨, 0.52 안 됨. 등받이 위 끝(0.885)에 가장 가까운 0.85
  back: [0.50, 90, 0.85, 0],                    // 의자 등받이에 걸쳐 로봇 쪽으로 늘어진 옷, 수평으로 집음
  // 60° 만 됨(30°·45° 는 안 됨), r 0.38~0.44 됨, 0.46 안 됨 → 협탁에 가장 가까운 0.44
  night: [0.44, 160, lift(60, 0.01), 60],       // 협탁(유리컵) 옆 바닥
};
// 넣고 빼는 공통 직선(m): 다섯 곳 모두 되는 가장 긴 값. 길수록 옮기기가 가구에서 먼 곳에서 시작해, 목적지 옆 가구가 모든 후보의 최소 여유 거리를 정하는 일이 준다
// (tasks/shelf/scene.mjs DEPART 설명). 측정: node tasks/T1/measure.mjs approach → 0.20m 은 bed·desk·back 안 됨. 0.10 → 0.15m 에서 직선 끝 여유(cm)
// bed 11 → 14.5, under 13.9 → 15.6, back 14.8 → 17.5, night 8.5 → 10.8 로 커지고 desk 만 9.2 → 7.2 로 작아짐
export const APPROACH = 0.15;
const NAMES = { bed: ['가', 'a'], desk: ['나', 'b'], under: ['다', 'c'], back: ['라', 'd'], night: ['마', 'e'] };   // 영어는 카드 이름(A/B/C)과 겹치지 않게 소문자
const at = ([r, th, z, tilt]) => ({ pos: polar(r, th * deg, z), dir: radial(th * deg, tilt * deg), approach: APPROACH });

export default {
  id: 'T1',
  name: { ko: '방 정리', en: 'Tidying a room' },
  intro: {
    ko: '로봇이 바구니 위에서 출발해, 방에 흩어진 옷 다섯 벌을 차례로 집으러 갑니다. 집은 옷은 집게에 쥔 채 다음 옷으로 가고, 마지막에 바구니에 넣는 동작은 보여 주지 않습니다. 옷마다 집으러 들어가고 나오는 직선은 모든 경로가 같고, 옷과 옷 사이를 옮기는 길만 다릅니다.',
    en: 'Starting above the basket, the robot goes to pick up five pieces of clothing scattered around the room, one after another. It keeps each piece in its gripper on the way to the next one; putting them into the basket at the end is not shown. Going in to and out of each piece is the same straight line for every route; only the way between pieces differs.',
  },
  robot: 'm0609',
  base: { surface: [3.0, 3.0] },   // 방바닥(그림용 크기, 가구가 모두 들어가게)
  tool,
  obstacles: { rods, boxes },
  people: [],   // 이 작업에는 사람이 없고 사람 지표도 쓰지 않음
  // 출발: 바구니 위, 툴이 아래를 봄. 측정: node tasks/T1/measure.mjs goals → 높이 0.42m 가 되는 가장 높은 값(0.45 안 됨), 바구니 테두리 위 15.6cm,
  // 출발 자세의 장애물 여유 11.1cm(카드 최소 여유 거리의 중앙값 4cm 보다 커서 출발 구간 숫자를 묶지 않음)
  start: { pos: polar(0.50, 130 * deg, 0.42), dir: [0, 0, -1] },
  goals: Object.entries(GOALS).map(([id, g]) => ({ id, name: { ko: NAMES[id][0], en: NAMES[id][1] }, ...at(g) })),
  practice: 'shelf',
  // 카드 숫자: 이동 시간(첫째, 작업끼리 시간 가중치를 비교), 툴 끝 이동 거리, 최소 여유 거리(가구·물건과 가장 가깝게 지나는 거리).
  // ref: 경로 길이는 최적 경로 계획의 기본 목표('defaults to optimizing for path length')이고, 길이만 줄이면 장애물에 붙는다
  //      ('this path tends to steer very close to obstacles'): OMPL, https://ompl.kavrakilab.org/optimalPlanningTutorial.html ,
  //      https://ompl.kavrakilab.org/optimizationObjectivesTutorial.html . 물건을 깨뜨릴 걱정(Beer et al. 2012 Table 3, 위)이 여유 거리의 이유
  metrics: ['time_s', 'motion_cm', 'clearance_cm'],
  demo: ['start', 'night'],   // 소개 화면 반복 구간: 바구니에서 가장 가까운 옷(협탁 옆)
  views: {   // 카메라 시점(그림용): 스케치 화면에서 다섯 목적지가 모두 보이는지 눈으로 확인해 고름
    back: { pos: [-1.9, -1.2, 1.9], target: [0.0, 0.0, 0.3] },
    top: { pos: [0.0, 0, 3.0], target: [0.0, 0, 0.2] },
    side: { pos: [1.8, -1.9, 1.3], target: [0.0, 0.0, 0.3] },
  },
};
