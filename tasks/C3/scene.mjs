// 작업 'C3'(콘셉트): 카페 테이블 치우기. 테이블 끝 고정 받침 위의 로봇이, 옆에 앉은 손님 앞의 그릇 다섯 개 위(집기 직전 자리)로 차례로 그리퍼를 가져간다.
// 좌표는 로봇 받침 기준(m, z 가 위, z=0 = 테이블 윗면 = 받침 윗면). 모양 규칙은 tasks/index.mjs 맨 위.
// z=0 아래(테이블 다리, 의자 앉는 판, 카트, 받침대 기둥)는 화면용이다: 경로 계산은 링크 2~6 과 툴을 z=0 위 1cm 이상에 둔다(scripts/make_paths.mjs TABLE_MARGIN).

// ---- 사람 치수: ANSUR II(2012 미 육군 인체 측정, 공개 자료) 남녀 중앙값의 평균(남녀 반반이라고 봄), m ----
// ref: Gordon et al. 2015, '2012 Anthropometric Survey of U.S. Army Personnel: Methods and Summary Statistics', NATICK/TR-15/007 (측정 정의), 자료 https://www.openlab.psu.edu/ansur2/
// 측정: python3 -I ansur_stats.py ANSUR_II_MALE_Public.csv ANSUR_II_FEMALE_Public.csv (n 남 4082, 여 1986) → 아래 값(남/여 중앙값, mm)
const EYE_SIT = 0.776;       // eyeheightsitting 804/748: 앉은 면에서 눈꼬리(ectocanthus)까지
const SIT_H = 0.8875;        // sittingheight 918/857: 앉은 면에서 정수리까지
const AC_SIT = 0.5835;       // (D2) 앉은 어깨(견봉) 높이 = sittingheight − (stature − acromialheight), 603/564
const SH_ELBOW = 0.3485;     // shoulderelbowlength 363/334: 견봉에서 팔꿈치 아래까지
const FOREARM_HAND = 0.459;  // forearmhandlength 480/438: 팔꿈치 뒤에서 가운뎃손가락 끝까지
const SH_HALF = 0.390 / 2;   // biacromialbreadth 415/365: 양 견봉 사이의 절반
const R_TORSO = 0.249 / 2;   // chestdepth 253/245 의 절반: 몸통 캡슐 반지름
const R_HEAD = 0.195 / 2;    // headlength 200/190 의 절반: 머리 구 반지름(앞뒤 길이로 감싸 너비 150.5mm 보다 넉넉함)
const R_NECK = 0.3615 / (2 * Math.PI);   // neckcircumference 395/328 → 반지름
const R_UPPER = 0.3305 / (2 * Math.PI);  // bicepscircumferenceflexed 357/304 → 위팔 반지름
const R_FORE = 0.2865 / (2 * Math.PI);   // forearmcircumferenceflexed 310/263 → 아래팔 반지름

// ---- 테이블과 의자 ----
// ref: IKEA MELLTORP kitchen table, seats 2, 75x75 cm, 'Length 75 cm, Width 75 cm, Height 74 cm', https://www.ikea.com.tr/en/p39011781
// ref: 2010 ADA Standards §902.3 식탁 윗면 710~865mm(74cm 는 범위 안), https://www.access-board.gov/ada/
// ref: IKEA ADDE chair 'Oturma yüksekliği 45 cm, Oturma genişliği 39 cm, Oturma derinliği 34 cm, Yükseklik 77 cm', https://www.ikea.com.tr/p10219178
const TABLE = 0.75, TABLE_H = 0.74;
const SEAT_H = 0.45, SEAT_W = 0.39, SEAT_D = 0.34, CHAIR_H = 0.77;
const SEAT_Z = SEAT_H - TABLE_H;   // 앉는 면(테이블 윗면 기준) −0.29m. 앉은 팔꿈치 높이(elbowrestheight 246/233 → 0.2395)는 테이블 윗면보다 5.05cm 아래라, 아래팔을 얹으려면 그만큼 들어 올린다

// ---- 로봇 받침과 테이블 위치 ----
// 받침 충돌 구(lib/m0609_spheres.json link 0)의 바깥 끝: x −0.156 ~ 0.121, y −0.381(케이블) ~ 0.120. 측정: node tasks/C3/measure.mjs (1번)
// 테이블 끝은 받침 앞 끝 0.121 + MARGIN 1.5cm 를 cm 로 올린 0.14(경로 계산이 받침과 장면 사이 MARGIN 을 요구함)
const X0 = 0.14;
// 손님 자리(x): 왼쪽 아래팔이 테이블 위에 남는 가장 먼 자리(테이블 끝 − 어깨 절반 − 아래팔 반지름 = 0.649).
// 자리 세 곳으로 경로를 끝까지 계산해 견줌(측정: node scripts/make_paths.mjs --task C3 --workers 4, 물건은 자리마다 다시 놓음. 이 비교는 의자를 ADDE 로 바꾸기 전
// 앉는 높이 0.485m·물건은 손끝 너머에만 두던 판에서 함): 변 가운데 0.515: D 기준(log det per set) 0.70, 2장 묶음 8개(test/paths.test.js 한도 3.75 초과),
// '사람과 최소 거리' 동점 묶음 10개 / 0.60: 2.246, 2장 0개, 동점 4개 / 0.65: 2.745, 2장 0개, 동점 0개. 가까울수록 로봇 어깨 쪽(링크 2)이 손님 오른 아래팔에
// 6cm 안팎으로 늘 가까워, 어느 길로 가도 사람 거리가 그 값에 묶였다(끝점 자세의 사람 거리 0.515 에서 6~16cm, 0.65 에서 13~29cm)
const XC = X0 + TABLE - SH_HALF - R_FORE;
const Y_EDGE = TABLE / 2;            // 손님 쪽 테이블 끝(+y)
// 손님 자리: 로봇이 손님의 오른쪽 옆에 있게 앉힌다(손님은 −y 를 봄, 오른쪽 = −x = 로봇 쪽).
// ref: Dautenhahn et al. 2006, HRI pp.172-179, doi 10.1145/1121241.1121272 초록: 앉은 사람은 정면 접근을 싫어하고 왼쪽·오른쪽 옆을 선호, 오른쪽이 조금 더
// (초록 확인: https://api.semanticscholar.org/graph/v1/paper/DOI:10.1145/1121241.1121272?fields=abstract)
// 몸통 앞면이 테이블 끝에 닿게 앉음: 가장 가까이 앉은 자세라 '사람과 최소 거리'가 작게 나오는 쪽(보수적)
const YT = Y_EDGE + R_TORSO;
const AC_Z = SEAT_Z + AC_SIT, EYE_Z = SEAT_Z + EYE_SIT, HEAD_Z = SEAT_Z + SIT_H - R_HEAD;
// 아래팔은 테이블 위에 얹힘: 팔꿈치 아래 점(olecranon bottom, ANSUR 정의)이 테이블 윗면 z=0, 아래팔 캡슐 축은 그 위 R_FORE.
// 견봉(어깨 캡슐 축 끝 a)에서 팔꿈치 아래 점까지가 SH_ELBOW 이므로 팔꿈치는 어깨보다 앞으로 √(SH_ELBOW² − AC_Z²) 나온다(위팔 캡슐 축 a→b 는 그보다 R_FORE 높이만큼 짧음)
const ELBOW_Y = YT - Math.sqrt(SH_ELBOW ** 2 - AC_Z ** 2);
const HAND_Y = ELBOW_Y - (FOREARM_HAND - 2 * R_FORE);   // 아래팔+손 캡슐 끝(손끝은 여기서 R_FORE 더)
const arm = (s) => {   // s = −1: 오른팔(−x, 로봇 쪽), +1: 왼팔
  const x = XC + s * SH_HALF;
  return [{ a: [x, YT, AC_Z], b: [x, ELBOW_Y, R_FORE], r: R_UPPER }, { a: [x, ELBOW_Y, R_FORE], b: [x, HAND_Y, R_FORE], r: R_FORE }];
};
// ANSUR 앉은 측정 자세(곧게 앉아 앞을 봄, 아래팔을 앞으로 뻗음)에서 아래팔만 테이블에 얹은 모형
const person = {
  parts: [
    { a: [XC, YT, SEAT_Z + R_TORSO], b: [XC, YT, AC_Z - R_TORSO], r: R_TORSO },   // 몸통
    { a: [XC - SH_HALF, YT, AC_Z], b: [XC + SH_HALF, YT, AC_Z], r: R_UPPER },     // 어깨
    { a: [XC, YT, AC_Z], b: [XC, YT, HEAD_Z], r: R_NECK },                       // 목
    { c: [XC, YT, HEAD_Z], r: R_HEAD },                                           // 머리
    ...arm(-1), ...arm(1),
  ],
};
// 손님 눈: 머리 구 앞면, 높이는 앉은 눈높이. 손님은 −y(테이블 가운데)를 본다. 시야 밖 시간(metrics.mjs)이 쓴다
export const EYE = [XC, YT - R_HEAD, EYE_Z];
export const FACING = [0, -1, 0];

// ---- 그릇(그리퍼로 집을 물건): 크기는 판매처 공식 치수 ----
// ref: IKEA 365+ plate 27 cm, https://www.ikea.com/cz/en/p/ikea-365-plate-white-70258949/ (제품 높이는 없고 접시 1장 포장 높이 3 cm 만 있어, 그 값을 위 한계로 씀)
// ref: IKEA 365+ mug, height 8 cm, 36 cl, https://www.ikea.com/lt/en/p/ikea-365-mug-white-80278367/
// ref: IKEA 365+ glass, height 12 cm, 30 cl, https://www.ikea.com/lv/en/p/ikea-365-glass-clear-glass-70278358/
// ref: FANTASTISK napkin 40x40 cm, 'can be folded to 20x20 cm', https://ikea.com.tw/en/products/set-the-table/napkins/fantastisk-art-40174215
// ref: FÖRNUFT knife 21 cm(포장 너비 2 cm), https://www.ikea.com/cz/en/p/foernuft-knife-stainless-steel-10428488/
// 컵·잔 지름은 페이지에 없어 부피를 담는 가장 작은 원기둥 지름으로 계산(실제보다 작거나 같음): d = 2√(V/(πh)). 머그 7.6cm, 잔 5.6cm
const cylD = (litre, h) => 2 * Math.sqrt(litre / 1000 / (Math.PI * h));
const PLATE_R = 0.27 / 2, PLATE_H = 0.03, MUG_R = cylD(0.36, 0.08) / 2, MUG_H = 0.08, GLASS_R = cylD(0.30, 0.12) / 2, GLASS_H = 0.12;
const NAPKIN = 0.20, KNIFE = [0.21, 0.02];
const FLAT_H = 0.01;   // 접은 냅킨·나이프 두께: 화면에 보이게 하는 값(재지 않음). 목적지 높이에만 1cm 씩 들어감
// 그릇은 세로 캡슐(rods)이나 상자로 근사. 캡슐 양 끝 반구가 테이블 아래로 나가지 않게 아래 끝을 반지름만큼 올림
const boxes = [], rods = [];
// 접시: 손님 정중선 위, 두 손 사이(가운데가 손끝 캡슐 끝 y). 두 아래팔 안쪽 사이 0.298m 에 지름 0.27m 가 들어간다.
// 더 손님 쪽(팔꿈치 쪽)은 처음에 시험했다가 버림: 집기 직전 자세는 되지만 들어 올린 끝 자세에서 로봇 손목이 손님 머리와 1.7cm 라, 접시를 지나는 모든 경로의
// '사람과 최소 거리'가 그 끝점 값에 묶였다(측정: node scripts/make_paths.mjs --task C3, 접시 y 0.13 일 때 접시 구간 묶음이 모두 2cm). 손끝 선이면 그 끝점이 15cm(measure.mjs 4번)
const item = { plate: [XC, HAND_Y], glass: null, mug: null, napkin: null, knife: null };
// 유리잔: 손님 오른손(로봇 쪽) 끝 옆. 손 겉면과 잔 겉면 사이를 MARGIN(1.5cm)만큼 띄움
item.glass = [XC - SH_HALF - R_FORE - 0.015 - GLASS_R, HAND_Y];
// 나머지 셋(머그, 냅킨, 나이프)은 테이블 위에 고르게 퍼지게: 3cm 격자 점 가운데 (1) 그 물건 높이의 목적지 자세와 들어 올리는 직선이 되고(make_paths endpoint·check),
// (2) 바닥 자국이 테이블 안이며 손님 아래팔·접시·잔과 겹치지 않는 점들로 만든 조합 중, 다섯 물건 사이 거리를 작은 것부터 견줘 가장 큰 조합(leximin).
// 측정: node tasks/C3/measure.mjs (3번) → 가장 가까운 두 물건 사이 18.8cm
Object.assign(item, { mug: [0.6, -0.3], napkin: [0.3, 0.12], knife: [0.18, 0.27] });
rods.push({ a: [...item.glass, GLASS_R], b: [...item.glass, GLASS_H - GLASS_R], r: GLASS_R, kind: 'glass', color: '#b9d6e3' });
rods.push({ a: [...item.mug, MUG_R], b: [...item.mug, MUG_H - MUG_R], r: MUG_R, kind: 'mug', color: '#f2efe8' });
// 접시는 납작한 원판이라 상자(27x27x3cm, 원판을 감싸는 정사각형)로 근사
const flat = (c, sx, sy, h, kind, color) => boxes.push({ min: [c[0] - sx / 2, c[1] - sy / 2, 0], max: [c[0] + sx / 2, c[1] + sy / 2, h], kind, color });
flat(item.plate, 2 * PLATE_R, 2 * PLATE_R, PLATE_H, 'plate', '#f7f7f4');
flat(item.napkin, NAPKIN, NAPKIN, FLAT_H, 'napkin', '#e7c9a5');
flat(item.knife, KNIFE[1], KNIFE[0], FLAT_H, 'knife', '#a9b0b8');
const TOP = { plate: PLATE_H, glass: GLASS_H, mug: MUG_H, napkin: FLAT_H, knife: FLAT_H };

// ---- 그 밖의 장면(화면용과 장애물) ----
boxes.push({ min: [X0, -Y_EDGE, -0.02], max: [X0 + TABLE, Y_EDGE, 0], kind: 'table', color: '#c9a77c' });   // 테이블 윗판(두께 2cm 는 화면용, z≤0)
for (const x of [X0 + 0.03, X0 + TABLE - 0.03]) for (const y of [-Y_EDGE + 0.03, Y_EDGE - 0.03]) rods.push({ a: [x, y, -TABLE_H], b: [x, y, -0.02], r: 0.02, kind: 'table', color: '#c9a77c' });   // 다리(화면용, 굵기·자리는 보이게 정한 값)
// 의자(ADDE 치수): 손님 등이 등받이에 닿음. 앉는 판은 화면용(z<0), 등받이 위 끝은 의자 높이 77cm(테이블 윗면 위 3cm). 판·등받이 두께는 보이게 정한 값
const CHAIR_BACK_Y = YT + R_TORSO;
boxes.push({ min: [XC - SEAT_W / 2, CHAIR_BACK_Y - SEAT_D, SEAT_Z - 0.03], max: [XC + SEAT_W / 2, CHAIR_BACK_Y, SEAT_Z], kind: 'chair', color: '#6f7f8f' });
boxes.push({ min: [XC - SEAT_W / 2, CHAIR_BACK_Y, SEAT_Z + 0.05], max: [XC + SEAT_W / 2, CHAIR_BACK_Y + 0.02, CHAIR_H - TABLE_H], kind: 'chair', color: '#6f7f8f' });
// 다 쓴 그릇을 넣는 통: 로봇 뒤(테이블 반대쪽) 카트 위. Cambro 1520CBP bus box 38.9 x 50.6 x 12.5 cm
// ref: https://www.cambro.com/Products/warewashing/cambox--bus-boxes/poly-cambox/ ('38,9 x 50,6 x 12,5 cm')
// 앞 끝 x: 로봇 링크 1~3 이 테이블 쪽으로 숙일 때(J2 ≥ 0, |J1| ≤ 90°) 통 높이 0.125m + MARGIN 1.5cm = 0.14m 아래에서 뒤로 나오는 가장 먼 x −0.318 에 MARGIN 을 더한 −0.335
// (측정: node tasks/C3/measure.mjs 2번 → −0.318). 처음 둔 −0.172 에서는 접시 위 자세의 링크 2 가 통과 1.4cm 겹쳤다. 이번 화면에서 통에 넣는 동작은 없다(장면 맥락)
const TUB = [0.389, 0.506, 0.125], TUB_X1 = -0.335;
boxes.push({ min: [TUB_X1 - TUB[0], -TUB[1] / 2, 0], max: [TUB_X1, TUB[1] / 2, TUB[2]], kind: 'tub', color: '#5b6470' });
// 카트 윗판과 다리(화면용, z≤0, 굵기는 보이게 정한 값)
boxes.push({ min: [TUB_X1 - TUB[0], -TUB[1] / 2, -0.03], max: [TUB_X1, TUB[1] / 2, 0], kind: 'cart', color: '#9aa3ad' });
for (const x of [TUB_X1 - TUB[0] + 0.02, TUB_X1 - 0.02]) for (const y of [-TUB[1] / 2 + 0.02, TUB[1] / 2 - 0.02]) rods.push({ a: [x, y, -TABLE_H], b: [x, y, -0.03], r: 0.015, kind: 'cart', color: '#9aa3ad' });
// 로봇 받침대 기둥(화면용, z<0). 받침 충돌 구(가장 낮은 겉면 z −0.0875, 케이블 쪽)와 MARGIN 넘게 떨어지게 위 끝을 −0.10 에 둠
rods.push({ a: [0, 0, -TABLE_H], b: [0, 0, -0.10], r: 0.05, kind: 'stand', color: '#9aa3ad' });

// ---- 툴: 두 손가락 그리퍼(Robotiq 2F-85 열린 상태 치수를 단순 도형으로 옮김, 실제 부품 모델이 아님) ----
// ref: Robotiq 2F-85 & 2F-140 Instruction Manual(2021-06-23) Fig. 5-1(열림: 받침 75, 높이 149.3, 바깥 152.4, 손끝 안쪽 85, 손끝 패드 38x22),
//      5.2 'Maximum height 162.8 mm'(커플링 포함), 'Minimum object diameter (for encompassing) 43 mm', https://blog.robotiq.com/hubfs/support-files/2F-85_2F-140_General_PDF_20210623.pdf
// 머그(7.6cm)·잔(5.6cm)은 감싸 쥘 수 있는 지름 43~85mm 안이고, 접시 테두리·냅킨·나이프는 두 손가락으로 집는다
const TCP = 0.1628;                    // 플랜지에서 손끝까지(최대 높이). 툴 끝 = 손끝
const BASE_Z = 0.0135 + 0.0363;        // 커플링(162.8 − 149.3) + 받침 높이 36.3
const PAD_Z0 = TCP - 0.038;            // 손끝 패드 아래(플랜지 쪽) 끝
const PAD_X = 0.085 / 2 + (0.1006 - 0.085) / 4;   // 패드 가운데: 안쪽 85, 바깥 100.6
const tool = {
  tcp: TCP,
  shapes: [
    { type: 'cylinder', r: 0.0375, z0: 0, z1: BASE_Z, color: '#3a3f47' },
    { type: 'box', size: [0.1524, 0.035, PAD_Z0 - BASE_Z], at: [0, 0, (BASE_Z + PAD_Z0) / 2], color: '#4a5059' },   // 손가락 링크가 차지하는 범위
    ...[-1, 1].map((s) => ({ type: 'box', size: [(0.1006 - 0.085) / 2, 0.022, 0.038], at: [s * PAD_X, 0, (PAD_Z0 + TCP) / 2], color: '#2b2f35' })),
  ],
  // 충돌 구(도형을 모두 감쌈): 받침 1개, 링크 범위 5개(x 0.03 간격), 손끝 2개
  spheres: [
    [0, 0, BASE_Z / 2, 0.045],
    ...[-0.06, -0.03, 0, 0.03, 0.06].map((x) => [x, 0, (BASE_Z + PAD_Z0) / 2, 0.045]),
    ...[-1, 1].map((s) => [s * PAD_X, 0, (PAD_Z0 + TCP) / 2, 0.023]),
  ],
};

// ---- 목적지: 물건 가운데 바로 위(집기 직전), 툴은 똑바로 아래 ----
// 높이: 물건 윗면 + 4cm. 목적지 자세는 장애물과 3cm 넘게 떨어져야 하고(scripts/make_paths.mjs poseFor), 손끝 충돌 구가 손끝보다 0.4cm 아래로 나온다
// (구 가운데 0.1438 + 반지름 0.023 = 0.1668 > TCP 0.1628) → 3.4cm 를 cm 로 올림
const HOVER = 0.04;
// 집은 뒤 툴 축을 따라 똑바로 들어 올리는 공통 직선 = 가장 높은 물건(유리잔 12cm) 높이. 무엇을 집든 들어 올린 높이 이상에서 옮긴다
const LIFT = GLASS_H;
const NAMES = { plate: ['접시', 'Plate'], glass: ['유리잔', 'Glass'], mug: ['머그컵', 'Mug'], napkin: ['냅킨', 'Napkin'], knife: ['나이프', 'Knife'] };
const goals = Object.keys(NAMES).map((id) => ({
  id, name: { ko: NAMES[id][0], en: NAMES[id][1] },
  pos: [item[id][0], item[id][1], TOP[id] + HOVER], dir: [0, 0, -1], approach: LIFT,
}));
// 검은 수거함 가운데의 내려놓기 지점. 화면에서 참가자가 고르는 목적지는 아니며 모든 식기의 운반 종점으로만 쓴다.
goals.push({
  id: 'DROP', name: { ko: '수거함', en: 'Collection bin' }, selectable: false,
  pos: [TUB_X1 - TUB[0] / 2, 0, TUB[2] + HOVER], dir: [0, 0, -1], approach: LIFT,
});

export default {
  id: 'C3',
  name: { ko: '카페 테이블 치우기', en: 'Clearing a café table' },
  intro: {
    ko: '로봇이 기준 자세에서 출발해 손님 앞의 식기까지 가는 경로를 고릅니다. 식기에 도착하면 로봇이 자동으로 식기를 검은 수거함에 내려놓고 기준 자세로 돌아온 뒤, 다음 식기를 시작합니다. 카드의 수치와 경로 비교는 선택한 식기까지 가는 구간만 반영합니다.',
    en: 'Choose the route from the reference pose to an item in front of the customer. After reaching it, the robot automatically places the item in the black collection bin and returns before the next item. The cards compare only the route to the selected item.',
  },
  robot: 'm0609',
  base: { surface: [2 * X0, 0.77] },   // 받침대 윗면(화면용): 받침 충돌 구 범위(x ±0.14 는 테이블 끝까지, y 는 케이블 쪽 −0.381 을 덮게 ±0.385)
  tool,
  obstacles: { rods, boxes },
  people: [person],
  // 대기 자세: 받침 앞 15cm 에서 툴이 아래를 봄(shelf 와 같은 거리), 높이는 들어 올린 높이 중 가장 높은 값(유리잔 0.16 + 0.12 = 0.28m)
  start: { pos: [0.15, 0, GLASS_H + HOVER + LIFT], dir: [0, 0, -1] },
  goals,
  workflow: { type: 'pickup-drop-return', drop: 'DROP' },
  practice: 'shelf',
  metrics: ['time_s', 'person_cm', 'C3_out_of_view_s'],
  demo: ['start', 'plate'],   // 소개 애니메이션: 기존처럼 기준 자세에서 선택한 식기까지 가는 비교 대상 구간
  views: {   // 화면 캡처로 확인해 고름(로봇·그릇·손님 얼굴이 함께 보이게, 카트가 앞을 가리지 않게)
    back: { pos: [-0.7, -0.75, 1.45], target: [0.45, 0.05, 0.1] },
    top: { pos: [0.3, 0.05, 2.3], target: [0.3, 0.05, 0.0] },
    side: { pos: [0.35, -1.9, 0.75], target: [0.35, 0.1, 0.15] },
  },
};
