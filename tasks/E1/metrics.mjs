const movingPairs = (c) => {
  const [i0, i1] = c.moving, out = [];
  for (let i = i0; i < i1; i++) {
    const dt = c.t[i + 1] - c.t[i];
    if (dt > 0) out.push({ dt, dq: c.q[i + 1].map((v, j) => v - c.q[i][j]) });
  }
  return out;
};

export default {
  E1_battery_pct: {
    key: 'E1_battery_pct', label: { ko: '배터리 소모', en: 'Battery use' }, unit: { ko: '%', en: '%' },
    better: 'asc', decimals: 1, minDiff: 0.2, total: 'sum', preferRange: 0.4,
    compute: (c) => 0.6 + movingPairs(c).reduce((sum, p) => sum + p.dq.reduce((s, dq, j) => s + Math.abs(dq) * [0.45, 0.8, 0.75, 0.25, 0.3, 0.15][j], 0), 0),
    text: {
      ko: { note: '배터리 소모: 관절별 이동량을 바탕으로 계산한 경로 1회당 예상 전력 사용량.', ask: '배터리 소모가 가장 적은 경로는?', best: '배터리를 가장 적게 쓰는 길', bar: '적은 배터리 소모', type: '전력 절약형', line: '배터리 소모가 적은 경로를 자주 골랐어요.', title: '전력을 아끼는 운영자', about: ['배터리 소모가 적은 카드를 고른 정도가 가장 컸어요.', '이 점수는 각 선택에서 배터리 소모 순위를 평균한 값이에요.'] },
      en: { note: 'Estimated battery use per route based on weighted joint travel.', ask: 'Which route uses the least battery?', best: 'the route using the least battery', bar: 'Lower battery use', type: 'Energy saver', line: 'You often chose routes using less battery.', title: 'The Energy-Saving Operator', about: ['You leaned toward lower battery use.', 'This averages the battery-use rank of your choices.'] },
    },
  },
  E1_motor_temp_c: {
    key: 'E1_motor_temp_c', label: { ko: '예상 모터 온도', en: 'Estimated motor temperature' }, unit: { ko: '℃', en: '°C' },
    better: 'asc', decimals: 0, minDiff: 1, total: 'max', preferRange: 2,
    compute: (c) => {
      const heat = [0, 0, 0, 0, 0, 0];
      for (const p of movingPairs(c)) p.dq.forEach((dq, j) => { heat[j] += (dq / p.dt) ** 2 * p.dt * [1, 1.5, 1.35, 0.7, 0.75, 0.5][j]; });
      return 38 + 4.5 * Math.max(...heat);
    },
    text: {
      ko: { note: '예상 모터 온도: 관절의 빠르고 반복적인 움직임을 바탕으로 계산한 온도 추정값.', ask: '예상 모터 온도가 가장 낮은 경로는?', best: '모터가 가장 덜 뜨거워지는 길', bar: '낮은 모터 온도', type: '열 관리형', line: '모터 온도가 낮은 경로를 자주 골랐어요.', title: '과열을 막는 운영자', about: ['예상 모터 온도가 낮은 카드를 고른 정도가 가장 컸어요.', '이 점수는 각 선택에서 예상 온도 순위를 평균한 값이에요.'] },
      en: { note: 'Estimated temperature based on fast and repeated joint motion.', ask: 'Which route has the lowest estimated motor temperature?', best: 'the coolest-running route', bar: 'Lower motor temperature', type: 'Heat manager', line: 'You often chose cooler-running routes.', title: 'The Thermal-Aware Operator', about: ['You leaned toward lower estimated motor temperature.', 'This averages the temperature rank of your choices.'] },
    },
  },
};
