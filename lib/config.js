// 회의(10/20)에서 확정하기 전의 제안값. 바꾸면 STUDY_VERSION 도 올린다.
export const STUDY_VERSION = 'proto-0.8';   // 0.3: 방문 순서를 구간마다 화면에서 고름, 0.4: 두산 M0609 와 선반 장면, 실제 경로 계산, 0.5: 한국어/영어 선택, 시작 안내 문구 변경,
                                            // 0.6: 카드 묶음 버전(정보량 기준 선별), 목적지 확정 뒤 카드, 연습 이해도 확인, 설문 선택지 정리, 동의·나이 확인
                                            // 0.7: 확인 문제를 설문 뒤로 옮기고 세 숫자를 같은 방식으로 물음(정답 안내 없음)
                                            // 0.8: 작업 2개(작업마다 목적지 5곳, 소개 화면), 작업 순서 배정, 작업마다 카드 숫자 3개(첫째는 이동 시간), 설문 이유 값은 지표 key

// 참가자마다 하는 작업(owner 결정 2026-10-21: 2개, 6개 후보 중 owner 가 고름). 등록되지 않은 id 가 있으면 화면은 ['shelf'] 로 대신하고 시험 응답으로 표시한다.
export const STUDY_TASKS = ['T1', 'T2'];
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
export const MAX_PLAYS = 50;            // 한 화면에서 기록하는 재생 횟수, 목적지 바꾸기 횟수 한도(화면과 서버 검사가 함께 씀)

export const AGE_RANGES = ['19~29세', '30대', '40대', '50대 이상', '답하지 않음'];   // 만 19세 이상만 참여(시작 화면 동의란)
export const ROBOT_EXP = ['없음', '조금', '업무로 다룸', '답하지 않음'];
// 설문 선택지. 저장 값은 언어와 관계없이 이 값이다(영어 화면 글은 src/i18n.js).
export const NO_ANSWER = '답하지 않음';
// 경로를 고른 이유: 참가자가 한 작업들의 카드 숫자(지표 key, 화면에는 지표 이름)가 앞에 오고, 그 뒤에 이 값들
export const PATH_REASONS = ['자연스러워 보여서', '구간마다 달랐음', '기준 없음', '기타', NO_ANSWER];
export const ORDER_REASONS = ['가까운 순서', '전체 이동이 짧아 보이는 순서', '눈에 들어온 순서', '기준 없음', '기타', NO_ANSWER];
export const LOOK_AT = ['주로 숫자', '주로 로봇 움직임', '둘 다 비슷하게', NO_ANSWER];   // 카드를 고를 때 주로 본 것
export const EST_MINUTES = 10;   // 시작 화면의 예상 시간(분). 예비시험에서 잰 값으로 고친다

// 시트의 문항별 시간 열을 만들 작업당 목적지 수(taskK_goal_1..N, taskK_route_1..N, 작업 MAX_TASKS 개). 등록된 작업의 가장 많은 목적지 수와 같게 둔다(테스트가 확인).
export const SHEET_GOALS = 5;
