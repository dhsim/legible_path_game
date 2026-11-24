import shelf from '../shelf/scene.mjs';

// Different reaches make the visit order a meaningful spatial choice.
const goals = [shelf.goals[0], shelf.goals[2], shelf.goals[4]].map((g, i) => {
  const radius = [0.30, 0.50, 0.70][i];
  const angle = Math.atan2(g.pos[1], g.pos[0]);
  return { ...g, pos: [radius * Math.cos(angle), radius * Math.sin(angle), g.pos[2]], approach: 0 };
});
const kitBounds = goals.map(g => {
  const a = Math.atan2(g.pos[1], g.pos[0]);
  const x = g.pos[0] + Math.cos(a) * 0.18, y = g.pos[1] + Math.sin(a) * 0.18;
  const dx = Math.abs(Math.cos(a)) * 0.077 + Math.abs(Math.sin(a)) * 0.058;
  const dy = Math.abs(Math.sin(a)) * 0.077 + Math.abs(Math.cos(a)) * 0.058;
  return { min: [x-dx, y-dy, g.pos[2]-0.105], max: [x+dx, y+dy, g.pos[2]-0.013], kind: 'emergency-kit-bound' };
});

export default {
  ...shelf,
  id: 'E1',
  name: { ko: '응급 물품 보충하기', en: 'Restocking emergency supplies' },
  intro: {
    ko: '응급 물품 박스를 가·다·마 세 곳에 보충합니다.\n방문 순서와 이동 경로를 고르세요.',
    en: 'Restock the emergency supply boxes at a, c, and e.\nChoose the visit order and the routes.',
  },
  goals,
  obstacles: { ...shelf.obstacles, boxes: [...shelf.obstacles.boxes, ...kitBounds] },
  independentGoals: false,
  resources: { battery_pct: 15, temperature_c: 35, base_cost_pct: 4.072, battery_scale: 0.16, ambient_c: 25, cooling_seconds: 180, heat_gain: 0.65, low_battery_pct: 3, hot_c: 50 },
  practice: 'shelf',
  metrics: ['time_s', 'E1_battery_pct', 'E1_motor_temp_c'],
  demo: null,
};
