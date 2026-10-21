// 결과 화면 글(언어별) 중 지표 하나가 앞서지 않은 경우(mixed). 지표마다의 유형 글은 lib/metrics.js 의 text(작업 데이터 파일에 저장됨).
// 참가자에게 보여 주는 요약이며 성격 검사가 아니다. 점수 계산은 lib/scoring.js.
// 이번 판의 선택에서 실제로 잰 것(카드 숫자 중 어느 쪽을 좋게 고른 정도)만 말하고, 주의·성격·안전·에너지 같은 재지 않은 것은 단정하지 않는다.
export const TYPE_TEXT = {
  ko: {
    mixed: {
      title: '균형 잡힌 조율자',
      about: [
        '카드 숫자 가운데 어느 하나의 점수가 크게 앞서지 않았어요. 가장 높은 두 점수의 차이가 10점 이내예요.',
        '이 점수는 구간마다 고른 카드가 각 숫자에서 몇 등이었는지를 평균한 값이에요.',
      ],
    },
  },
  en: {
    mixed: {
      title: 'The Balanced Coordinator',
      about: [
        'None of the scores clearly came out on top: the two highest are within 10 points of each other.',
        'Each score averages how your chosen card ranked on that number in each segment.',
      ],
    },
  },
};
