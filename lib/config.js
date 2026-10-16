// 회의(10/20)에서 확정하기 전의 제안값. 바꾸면 STUDY_VERSION 도 올린다.
export const STUDY_VERSION = 'proto-0.5';   // 0.3: 방문 순서를 구간마다 화면에서 고름, 0.4: 두산 M0609 와 선반 장면, 실제 경로 계산, 0.5: 한국어/영어 선택, 시작 안내 문구 변경

// 실험 조건. 지금은 숫자를 보여 주는 조건 하나뿐이지만 응답마다 명시해 저장한다.
export const CONDITIONS = ['numbers_shown'];

// 화면 언어. 참가자가 시작 화면에서 고르고 응답마다 저장한다. 화면 글은 src/i18n.js
export const LANGS = ['ko', 'en'];

// 구간마다 보여 주는 경로 후보 수. 기본은 CARDS 장이고, 서로 지배하지 않으면서 눈으로 구별되는 길이 실제로 그보다 적은 구간만
// MIN_CARDS 장까지 줄인다(억지로 채우지 않음). 보여 준 카드 묶음은 응답마다 저장되므로 분석에서 반영한다. 바꾸면 경로를 다시 계산.
export const CARDS = 3;
export const MIN_CARDS = 2;

export const METRICS = [
  // key, 화면 이름, 단위, 좋은 방향(asc: 작을수록 좋음, desc: 클수록 좋음), 차이가 이보다 작으면 성향 점수에서 뺌
  { key: 'time_s', label: '이동 시간', unit: '초', better: 'asc', minDiff: 0.2 },
  { key: 'motion_cm', label: '툴 끝 이동 거리', unit: 'cm', better: 'asc', minDiff: 2 },
  { key: 'clearance_cm', label: '최소 여유 거리', unit: 'cm', better: 'desc', minDiff: 1 },
];

export const TENDENCY = {
  time_s: { name: '빠른 경로형', line: '이번에는 빠른 경로를 자주 골랐어요' },
  clearance_cm: { name: '여유 거리형', line: '이번에는 장애물에서 멀리 떨어진 경로를 자주 골랐어요' },
  motion_cm: { name: '적은 움직임형', line: '이번에는 덜 움직이는 경로를 자주 골랐어요' },
};
export const MIXED_GAP = 10;            // 최고 점수끼리 이 이내면 복합형
export const MIN_VALID_SEGMENTS = 3;    // 지표마다 비교 가능한 구간이 이보다 적으면 유형을 정하지 않음
export const MAX_PLAYS = 50;            // 한 화면에서 기록하는 재생 횟수, 목적지 바꾸기 횟수 한도(화면과 서버 검사가 함께 씀)

export const AGE_RANGES = ['10대', '20대', '30대', '40대', '50대 이상', '답하지 않음'];
export const ROBOT_EXP = ['없음', '조금', '업무로 다룸', '답하지 않음'];
export const PATH_REASONS = ['이동 시간', '장애물 거리', '움직임량', '자연스러워 보여서', '구간마다 달랐음', '기타'];
export const ORDER_REASONS = ['가까운 순서', '전체 이동이 짧아 보이는 순서', '눈에 들어온 순서', '기준 없음', '기타'];
