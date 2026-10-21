// 결과 화면 글(유형별, 언어별). 참가자에게 보여 주는 요약이며 성격 검사가 아니다. 점수 계산은 lib/scoring.js.
// 이번 판의 선택에서 실제로 잰 것(세 숫자 중 어느 쪽을 좋게 고른 정도)만 말하고, 주의·성격·안전·에너지 같은 재지 않은 것은 단정하지 않는다.
export const TYPE_TEXT = {
  ko: {
    time_s: {
      title: '시간을 아끼는 지휘관',
      about: [
        '세 숫자 가운데 이동 시간이 짧은 쪽을 고른 정도가 가장 컸어요.',
        '이 점수는 구간마다 고른 카드가 이동 시간에서 몇 등이었는지를 평균한 값이에요.',
      ],
    },
    clearance_cm: {
      title: '신중한 안전 관리자',
      about: [
        '세 숫자 가운데 최소 여유 거리가 큰 쪽을 고른 정도가 가장 컸어요.',
        '이 점수는 구간마다 고른 카드가 최소 여유 거리에서 몇 등이었는지를 평균한 값이에요. 화면의 거리가 멀다고 실제로 더 안전하다는 뜻은 아니에요.',
      ],
    },
    motion_cm: {
      title: '군더더기 없는 효율가',
      about: [
        '세 숫자 가운데 툴 끝 이동 거리가 짧은 쪽을 고른 정도가 가장 컸어요.',
        '이 점수는 구간마다 고른 카드가 툴 끝 이동 거리에서 몇 등이었는지를 평균한 값이에요.',
      ],
    },
    mixed: {
      title: '균형 잡힌 조율자',
      about: [
        '세 숫자 가운데 어느 하나의 점수가 크게 앞서지 않았어요. 가장 높은 두 점수의 차이가 10점 이내예요.',
        '이 점수는 구간마다 고른 카드가 세 숫자에서 몇 등이었는지를 평균한 값이에요.',
      ],
    },
  },
  en: {
    time_s: {
      title: 'The Time-Saving Commander',
      about: [
        'Of the three numbers, you leaned most toward shorter travel time.',
        'This score averages how your chosen card ranked on travel time in each segment.',
      ],
    },
    clearance_cm: {
      title: 'The Careful Safety Manager',
      about: [
        'Of the three numbers, you leaned most toward larger minimum clearance.',
        'This score averages how your chosen card ranked on min. clearance in each segment. A larger distance on screen does not mean the route is actually safer.',
      ],
    },
    motion_cm: {
      title: 'The No-Frills Optimizer',
      about: [
        'Of the three numbers, you leaned most toward shorter tool-tip travel.',
        'This score averages how your chosen card ranked on tool-tip travel in each segment.',
      ],
    },
    mixed: {
      title: 'The Balanced Coordinator',
      about: [
        'None of the three scores clearly came out on top: the two highest are within 10 points of each other.',
        'Each score averages how your chosen card ranked on that number in each segment.',
      ],
    },
  },
};
