// 결과 화면 글(유형별, 언어별). 참가자에게 보여 주는 요약이며 성격 검사가 아니다. 점수 계산은 lib/scoring.js.
export const TYPE_TEXT = {
  ko: {
    time_s: {
      title: '시간을 아끼는 지휘관',
      about: [
        '같은 일을 해도 더 빨리 끝나는 길을 먼저 봤어요. 카드의 숫자 중에서 "이동 시간"이 가장 먼저 눈에 들어오고, 조금 돌아가더라도 시간이 줄어드는 쪽을 믿는 편이에요.',
        '공장에서는 한 동작이 0.5초만 줄어도 하루에 수천 번 반복되면 큰 차이가 돼요. 이런 선택은 생산 현장에서 한 번 일하는 데 걸리는 시간을 가장 중요하게 보는 관점과 닮았어요.',
        '다만 빠른 길은 장애물 가까이 붙어 지나가는 경우가 많아요. 사람이 옆에서 함께 일하는 자리라면, 빠른 길이 보는 사람에게는 아슬아슬해 보일 수도 있어요.',
      ],
      match: '정해진 시간 안에 많은 일을 처리해야 하는 일터, 사람과 떨어져 혼자 일하는 로봇',
      tip: '다음에는 가장 빠른 길과 두 번째로 빠른 길의 시간 차이를 함께 보세요. 차이가 작다면 더 여유 있는 길이 나을 때도 있어요.',
    },
    clearance_cm: {
      title: '신중한 안전 관리자',
      about: [
        '로봇이 장애물에서 얼마나 떨어져 지나가는지를 가장 중요하게 봤어요. 시간이 조금 더 걸려도 부딪힐 걱정이 적은 길을 고르는 편이에요.',
        '사람과 로봇이 같은 공간에서 일할 때는 로봇이 여유 있게 움직이는 모습이 마음을 놓이게 해요. 이런 선택은 함께 일하는 사람의 안심을 먼저 생각하는 관점과 닮았어요.',
        '다만 장애물과 먼 길은 대개 크게 돌아가서 시간이 늘어나요. 그리고 화면의 거리가 멀다고 실제로 더 안전하다는 뜻은 아니에요.',
      ],
      match: '사람과 가까이에서 함께 일하는 협동 로봇, 좁고 복잡한 작업 공간',
      tip: '다음에는 여유 거리가 몇 cm 늘 때 시간이 몇 초 느는지 견주어 보세요. 거리 차이는 작은데 시간이 많이 늘면 다른 길이 나을 수도 있어요.',
    },
    motion_cm: {
      title: '군더더기 없는 효율가',
      about: [
        '로봇이 덜 움직이는 길, 곧 팔 끝이 짧게 이동하는 길을 자주 골랐어요. 크게 휘두르지 않고 필요한 만큼만 움직이는 모습을 좋아하는 편이에요.',
        '움직임이 적으면 보는 사람이 로봇의 다음 동작을 짐작하기 쉽고, 기계가 덜 닳고 에너지도 덜 들어요. 깔끔하고 단정한 동작을 중시하는 관점과 닮았어요.',
        '다만 가장 짧은 길이 늘 가장 빠르거나 가장 여유 있는 것은 아니에요. 짧게 가려다 장애물 사이를 비집고 지나가는 경우도 있어요.',
      ],
      match: '정밀하고 반복적인 작업, 보는 사람이 로봇 동작을 쉽게 읽어야 하는 자리',
      tip: '다음에는 움직임량이 조금 늘더라도 장애물 거리가 크게 늘어나는 길이 있는지 살펴보세요.',
    },
    mixed: {
      title: '균형 잡힌 조율자',
      about: [
        '한 가지 숫자만 보지 않고, 구간마다 상황에 맞춰 다른 기준을 썼어요. 시간, 거리, 움직임 중 어느 하나가 크게 앞서지 않았어요.',
        '실제 현장의 결정도 대부분 이렇게 이루어져요. 어떤 구간은 빨리, 어떤 구간은 조심스럽게 가야 하니까요. 상황을 읽고 기준을 바꾸는 유연함이 보여요.',
        '다만 기준이 섞이면 다른 사람에게 왜 그 길을 골랐는지 설명하기가 어려울 수 있어요. 마지막 질문에 적은 이유가 그 설명이 돼요.',
      ],
      match: '작업 종류가 자주 바뀌는 일터, 여러 사람의 의견을 맞춰야 하는 자리',
      tip: '다음에는 구간마다 어떤 숫자를 먼저 봤는지 의식하면서 골라 보세요. 나만의 규칙이 보일 거예요.',
    },
  },
  en: {
    time_s: {
      title: 'The Time-Saving Commander',
      about: [
        'You looked first for the route that gets the same job done sooner. Among the numbers on the cards, "travel time" caught your eye first, and you tend to trust the option that saves time even if it takes a small detour.',
        'In a factory, shaving just 0.5 seconds off one motion makes a big difference when it repeats thousands of times a day. Choices like yours resemble the view that puts the time per work cycle first on the production floor.',
        'Fast routes, however, often pass close to obstacles. Where people work right next to the robot, a fast route may look nerve-racking to those watching.',
      ],
      match: 'Workplaces that must get a lot done within a set time, and robots that work apart from people',
      tip: 'Next time, also compare the fastest and the second-fastest routes. If the time gap is small, a route with more room may be the better choice.',
    },
    clearance_cm: {
      title: 'The Careful Safety Manager',
      about: [
        'You cared most about how far the robot stays from obstacles. You tend to pick routes with less risk of bumping into anything, even if they take a little longer.',
        'When people and robots share a space, seeing the robot move with room to spare puts people at ease. Choices like yours resemble the view that puts the comfort of the people working nearby first.',
        'Routes far from obstacles, however, usually take a wide detour and add time. And a larger distance on screen does not mean the route is actually safer.',
      ],
      match: 'Collaborative robots working close to people, and tight, cluttered workspaces',
      tip: 'Next time, compare how many seconds a few extra centimeters of clearance cost. If the distance gain is small but the time grows a lot, another route may be better.',
    },
    motion_cm: {
      title: 'The No-Frills Optimizer',
      about: [
        'You often chose the route where the robot moves less, that is, where the tip of the arm travels a shorter distance. You like motion that does only what is needed, without big swings.',
        'Less motion makes it easier for onlookers to guess what the robot will do next, and it means less wear and less energy. Choices like yours resemble the view that values clean, tidy motion.',
        'The shortest route, however, is not always the fastest or the one with the most room. Going short sometimes means squeezing between obstacles.',
      ],
      match: "Precise, repetitive tasks, and places where people need to read the robot's motion easily",
      tip: 'Next time, look for routes where a little more motion buys a lot more distance from obstacles.',
    },
    mixed: {
      title: 'The Balanced Coordinator',
      about: [
        'Instead of looking at just one number, you used different criteria from segment to segment. None of time, distance or motion clearly came out on top.',
        'Most real decisions on the shop floor are made this way, since some segments call for speed and others for care. It shows flexibility in reading the situation and switching criteria.',
        'Mixing criteria, however, can make it harder to explain to others why you chose a route. The reasons you wrote in the last questions serve as that explanation.',
      ],
      match: "Workplaces where the kind of task changes often, and roles that need to bring several people's views together",
      tip: 'Next time, notice which number you look at first in each segment as you choose. Your own rule will start to show.',
    },
  },
};
