// 회의(10/20)에서 확정하기 전의 제안값. 바꾸면 STUDY_VERSION 도 올린다.
export const STUDY_VERSION = 'proto-1.4';   // 0.3: 방문 순서를 구간마다 화면에서 고름, 0.4: 두산 M0609 와 선반 장면, 실제 경로 계산, 0.5: 한국어/영어 선택, 시작 안내 문구 변경,
                                            // 0.6: 카드 묶음 버전(정보량 기준 선별), 목적지 확정 뒤 카드, 연습 이해도 확인, 설문 선택지 정리, 동의·나이 확인
                                            // 0.7: 확인 문제를 설문 뒤로 옮기고 세 숫자를 같은 방식으로 물음(정답 안내 없음)
                                            // 0.8: 작업 2개(작업마다 목적지 5곳, 소개 화면), 작업 순서 배정, 작업마다 카드 숫자 3개(첫째는 이동 시간), 설문 이유 값은 지표 key
                                            // 0.9: 닉네임과 로봇 경험(3단계) 대신 전공 계열, 학적, 로봇 경험 기간·빈도, 게임 전 ATI 9문항(+지시 응답 1문항), 자동화 신뢰 성향 3문항
                                            // 1.0: 본 실험 작업을 칼 건네기(C1)와 침대에 약 가져다주기(C4)로, 참가자에게 전체 작업 수를 알리지 않음
                                            // 1.1: 나이대 세분화, 지금 배우거나 일하는 분야, 로봇 경험 종류와 개월 수, 개인정보 동의 따로, 첫 화면 3D 숨김, 확대 안내
                                            // 1.2: 경로 카드를 자연스러운 후보 중 이유 있는 것으로(그런 묶음이 없는 짧은 구간만 완화, 경로 계산판 m0609-5), C1 셋째 숫자를 칼끝 접근 최고 속도로, C1·C4 기본 시점
                                            // 1.3: C4 는 물건을 하나씩 집어 손에 가져다줌(참가자는 물건 4개 순서만 고르고, 물건 → 손 구간도 경로를 고름, 구간 8개)
                                            // 1.4: 로컬 재설계(의서) 위에 main 의 시트·검사·분석을 합침: C1 목적지 하나 고르기, C4 '환자의 복약 돕기'(약 접시 MED·컵 받침 WATER 를 출발점에서 따로, 목적지별 지표 metricsByGoal),
                                            //      E1 등록(시험용, ?tasks=), 동의·기본 정보·로봇 기대 6문항·조작 연습·경로 다시 보기 설문 흐름

// 참가자마다 하는 작업: 칼 건네기(C1), 침대에 약 가져다주기(C4)(owner 결정 2026-11-06, 6개 후보를 팀원이 해 보고 고름. 2026-10-21 결정: 2개). 등록되지 않은 id 가 있으면 화면은 ['shelf'] 로 대신하고 시험 응답으로 표시한다.
export const STUDY_TASKS = ['C1', 'C4'];
export const MAX_TASKS = STUDY_TASKS.length;   // 한 판의 작업 수 한도(주소 ?tasks= 시험 포함, 서버 검사와 응답 크기 한도가 이 값을 씀)
export const PRACTICE_TASK = 'shelf';    // 연습 한 화면은 모든 작업이 이 작업의 연습 카드를 함께 쓴다(확인 문제도 이 카드의 세 숫자)

// 작업 순서 배정: /api/start 가 sessions 탭에 붙인 행 번호(머리글이 1행이라 첫 세션은 2행)로 정한다. 4명씩 묶어 ABBA, BAAB 를 번갈아 쓰면
// 4명마다 AB·BA 가 2명씩이고, 묶음 안 자리(1~4번째)마다도 두 묶음에 걸쳐 AB·BA 가 1명씩이다(test/config.test.js).
// ref: owner 결정 2026-10-21(Day et al. 2012 JEEM 63(1):73-91 순서 효과, 4명 묶음 ABBA/BAAB). A = STUDY_TASKS[0], B = STUDY_TASKS[1]
export function taskOrderForRow(row) {
  if (!Number.isInteger(row) || row < 2) return null;
  const i = row - 2;
  return (Math.floor(i / 4) % 2 ? 'BAAB' : 'ABBA')[i % 4] === 'A' ? 'AB' : 'BA';
}
// 화면이 서버 배정을 기다리는 시간: 시작 요청은 연습 화면 동안 이미 진행되므로, 연습을 마친 뒤 더 기다리는 시간만 정한다.
// ref: Nielsen, 'Response Times: The 3 Important Limits' (1.0 s 는 생각의 흐름이 끊기지 않는 한계), https://www.nngroup.com/articles/response-times-3-important-limits/
export const START_WAIT_MS = 1000;

// 실험 조건. 참가자마다 이 중 하나를 같은 확률로 무작위 배정하고 응답에 저장한다(서버도 이 목록만 받음).
// 숫자를 숨긴 조건을 비교하려면 ['numbers_shown', 'numbers_hidden'] 으로 바꾼다(회의에서 결정, 표본이 조건마다 절반이 됨).
export const CONDITIONS = ['numbers_shown'];
export const ALL_CONDITIONS = ['numbers_shown', 'numbers_hidden'];   // 화면이 처리할 수 있는 조건

// 화면 언어. 참가자가 시작 화면에서 고르고 응답마다 저장한다. 화면 글은 src/i18n.js
export const LANGS = ['ko', 'en'];

// 모집 경로(주소의 ?src=). 목록에 없는 값은 'other' 로 저장한다(임의 글자에 개인정보가 섞이지 않게). pilot 은 예비시험.
export const SOURCES = ['class', 'club', 'friend', 'sns', 'pilot', 'other'];

// 구간마다 보여 주는 경로 후보 수. 기본은 CARDS 장이고, 서로 지배하지 않으면서 눈으로 구별되는 길이 실제로 그보다 적은 구간만
// MIN_CARDS 장까지 줄인다(억지로 채우지 않음). 보여 준 카드 묶음은 응답마다 저장되므로 분석에서 반영한다. 바꾸면 경로를 다시 계산.
export const CARDS = 3;
export const MIN_CARDS = 2;

// 카드 숫자(지표)의 이름, 단위, 좋은 방향, 성향 점수에서 빼는 차이(minDiff), 결과 글은 lib/metrics.js 에 있고 작업 데이터 파일에 함께 저장된다.
export const MIXED_GAP = 10;            // 최고 점수끼리 이 이내면 복합형
export const MIN_VALID_SEGMENTS = 3;    // 지표마다 비교 가능한 구간이 이보다 적으면 유형을 정하지 않음
export const MAX_PLAYS = 40;            // 한 화면에서 기록하는 재생 횟수, 목적지 바꾸기 횟수 한도(화면과 서버 검사가 함께 씀)
                                        // 1.3 에서 50 → 40: C4 구간이 8개로 늘어 한도까지 채운 응답이 시트 두 칸(MAX_BODY 90,000)을 넘었음(test/api.test.js 가장 큰 응답 93,762 → 78,287바이트)
                                        // 1.4: 구간은 3개로 줄었지만 경로 다시 보기·로봇 기대 문항 기록이 늘어 40 을 그대로 둠(test/api.test.js 가 한도를 확인)

// 만 19세 이상만 참여(시작 화면 동의란). 참가자 대부분이 20대 대학생이라 20대를 셋으로 나눔(팀 의견 2026-11-03: 10년 단위면 한 칸에 몰림)
export const AGE_RANGES = ['19~22세', '23~25세', '26~29세', '30~34세', '35~39세', '40~49세', '50세 이상', '답하지 않음'];
// 설문 선택지. 저장 값은 언어와 관계없이 이 값이다(영어 화면 글은 src/i18n.js).
export const NO_ANSWER = '답하지 않음';

// 시작 화면의 참가자 정보(닉네임은 받지 않음: 분석에 쓰지 않고 이름 같은 식별 정보가 섞일 수 있어서, GUIDELINES 3절).
// 분야는 전공과 일하는 분야를 함께 묻는다(지금 배우거나 일하는 주된 분야, 팀 의견 2026-11-03). 선택지는 같은 7대 계열
// ref: 7대 계열 = 한국교육개발원 학과분류 대분류(Shim & Kim 2007 정보관리학회지 24(4):153-171, doi 10.3743/KOSIM.2007.24.4.153, https://koreascience.kr/article/JAKO200701804458228.pdf),
//      계열 이름은 커리어넷 학과정보 https://www.career.go.kr/cloud/w/major/uList (인문·사회·교육·공학·자연·의약·예체능계열)
export const MAJORS = ['인문', '사회', '교육', '공학', '자연', '의약', '예체능', '전공 없음·기타', NO_ANSWER];
// ref: 학위 단계 ISCED 2011 level 6 Bachelor's, 7 Master's, 8 Doctoral (Eurostat, https://ec.europa.eu/eurostat/statistics-explained/SEPDF/cache/44322.pdf).
//      학부 학년은 '4학년 이상'으로 묶어 과정 연한(4년, 5년 등)에 대한 확인 안 된 가정을 피한다
export const ACADEMIC_STATUS = ['학부 1학년', '학부 2학년', '학부 3학년', '학부 4학년 이상', '석사과정', '박사과정', '학생 아님(졸업, 재직 등)', '기타', NO_ANSWER];
// 로봇 경험 기간은 구간 대신 개월 수로 받는다(정수, null = 답하지 않음, 팀 의견 2026-11-03: 1년 미만 경험이 많아 연 단위는 너무 거침, 분석에서 묶을 수 있음).
// 상한(99년)은 형식 검사용이고 이상값 판단은 분석에서 한다.
// ref: Altman & Royston 2006 BMJ 332:1080 (중앙값으로 둘로 나누면 자료 1/3 을 버린 만큼 검정력이 줄어듦), https://pmc.ncbi.nlm.nih.gov/articles/PMC1458573/
// ref: 로봇 = 'a programmed actuated mechanism with a degree of autonomy to perform locomotion, manipulation or positioning' (ISO 8373, IFR https://ifr.org/standardisation)
export const ROBOT_MONTHS_MAX = 1188;
// 로봇과 관련해 해 본 활동(복수 선택). '없음'·'답하지 않음'은 다른 활동과 함께 고를 수 없고, '없음'이면 기간은 0
export const ROBOT_EXPERIENCE_KINDS = ['직접 조작·운용', '프로그래밍', '경로·동작 설계', '실험·데이터 수집', '시연·결과 관찰', '없음', '기타', NO_ANSWER];
// ref: 응답 단계와 '지난 12개월' 기준은 ISSP 2024 Digital Societies 원문 설문지 Q8(Can't choose 자리는 앱 관례 '답하지 않음'),
//      https://issp.org/wp-content/uploads/2023/12/ISSP2024_final-source-questionnaire.pdf
export const ROBOT_USE_FREQ = ['매일 또는 거의 매일', '일주일에 여러 번', '한 달에 여러 번', '일 년에 여러 번', '그보다 드물게', '전혀 없음', NO_ANSWER];

// 게임 전 척도. 화면 순서대로이고, 값은 1..points 정수(null = 답하지 않음). 문항 글은 src/i18n.js, 점수는 lib/scoring.js scaleMean
// ATI(기술 상호작용 친화성) 9문항, 6점(1 전혀 그렇지 않다 ~ 6 매우 그렇다), 역문항 3·6·8, 9문항 평균.
// ref: Franke, Attig & Wessel 2019 IJHCI 35(6):456-467, doi 10.1080/10447318.2018.1456150. 문항·채점 https://ati-scale.org/assets/scales/ati-scale_english_2022-02-25.pdf ,
//      한국어판 https://ati-scale.org/assets/scales/ati-scale%20korean.pdf ('역문항: 3, 6, 8')
// 지시 응답 문항(attn_01)은 ATI 5번과 6번 사이에 두고 '대체로 그렇지 않다'(2)를 고르면 통과. ATI 점수에는 넣지 않고, 통과 여부만 남긴다(제외는 분석에서 정함, 화면은 막지 않음).
// ref: Meade & Craig 2012 Psychological Methods 17(3):437-455, doi 10.1037/a0028085 (초록: 'incorporating instructed response items'), PMID 22506584
// ref: Curran 2016 JESP 66:4-19 ('Please select Moderately Inaccurate for this item', 지시한 답을 고르면 정답, 다른 답은 모두 오답), https://osf.io/n3wbc/download
const item = (key, reverse = false) => ({ key, reverse });
export const ATI = { points: 6, items: [item('ati_01'), item('ati_02'), item('ati_03', true), item('ati_04'), item('ati_05'), item('ati_06', true), item('ati_07'), item('ati_08', true), item('ati_09')] };
export const ATTN = { key: 'attn_01', after: 'ati_05', answer: 2 };
export const ATI_PAGE = ATI.items.flatMap(({ key }) => (key === ATTN.after ? [key, ATTN.key] : [key]));   // 화면 순서(지시 응답 문항 포함)
// 자동화 신뢰 성향(TiA Propensity to Trust) 3문항, 5점(1 Strongly disagree ~ 5 Strongly agree, No response = 결측), Pro1 역문항, 하위척도 따로 분석.
// ref: Körber 2019 IEA 2018 Proc. Vol VI pp.13-30. 문항·채점 https://github.com/moritzkoerber/TiA_Trust_in_Automation_Questionnaire (1_manual/TiA_Manual_Eng.pdf: 'Pro1* inverse item', CC BY-SA 4.0)
export const PTT = { points: 5, items: [item('ptt_01', true), item('ptt_02'), item('ptt_03')] };
// 태스크 관련 사전 기대·성향 6문항. 연구팀 작성 탐색 문항이며 검증된 PTT-A 척도가 아니다.
// 수행·예측·문제 대처·위임 의향은 문항별 분석하며 단일 신뢰 점수로 합산하지 않는다.
export const ROBOT_TRUST = { version: 'task-expectations-v2', points: 5, items: [item('re_01'), item('re_02'), item('re_03'), item('re_04'), item('re_05'), item('re_06')] };
// 경로를 고른 이유: 참가자가 한 작업들의 카드 숫자(지표 key, 화면에는 지표 이름)가 앞에 오고, 그 뒤에 이 값들
export const PATH_REASONS = ['자연스러워 보여서', '구간마다 달랐음', '기준 없음', '기타', NO_ANSWER];
export const ORDER_REASONS = ['가까운 순서', '전체 이동이 짧아 보이는 순서', '눈에 들어온 순서', '기준 없음', '기타', NO_ANSWER];
export const LOOK_AT = ['주로 숫자', '주로 로봇 움직임', '둘 다 비슷하게', NO_ANSWER];   // 카드를 고를 때 주로 본 것
// 시작 화면의 예상 시간(분). 예비시험에서 잰 값으로 고친다. 0.8 까지의 10분(게임, 근거 미확인)에 0.9 에서 늘어난 문항 15개(17개 추가, 닉네임·로봇 경험 2개 뺌)의
// 시간을 더함: 10분 + 15 × 9.28초(139초, 2.3분) = 12.3분을 올려 13분(짧게 안내하지 않게).
// ref: 문항당 9.28초 = ATI 공개 MTurk 자료(n=234, 최대 58문항 영어 웹 설문)의 (제출 - 시작 시각) / 답한 문항 수 중앙값(사분위 7.03~12.33초), https://ati-scale.org/assets/scales/ATI-MTurk-Data.zip
//      미국 MTurk 응답이라 휴대폰·한국어 응답 시간과 다를 수 있다
// 1.4: 게임 구간이 C1 1개 + C4 2개 = 3개로 줄고(1.3 은 13개), 대신 동의·로봇 기대 6문항·조작 연습·지표 설명·경로 다시 보기가 늘어 로컬 재설계의 12분을 그대로 둠.
//      예비시험에서 잰 값으로 고친다
export const EST_MINUTES = 12;

// 시트의 문항별 시간 열을 만들 작업당 구간 수(taskK_goal_1..N, taskK_route_1..N, 작업 MAX_TASKS 개). 등록된 작업의 가장 많은 구간 수와 같게 둔다(테스트가 확인).
// 구간 수는 고르는 목적지 수(goalChoiceCount, 없으면 목적지 수), deliver 가 있는 작업은 2 × 물건 수(lib/task_flow.js segmentCount).
// 1.4: C1 1, C4 2(MED, WATER), E1 3, 연습 작업 shelf 5(작업이 등록되지 않았을 때와 ?tasks= 시험으로 열 수 있어 함께 셈) → 5.
//      본 실험(C1, C4)이 채우는 열은 작업당 2구간까지이고 나머지는 빈칸
export const SHEET_SEGMENTS = 5;
