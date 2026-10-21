// T1 장면의 숫자를 고른 측정(scene.mjs 주석이 이 출력을 인용한다). 경로 계산과 같은 함수(scripts/make_paths.mjs)를 쓴다.
// usage: node tasks/T1/measure.mjs reach | goals | approach
import { useTask, ik, check, endpoint } from '../../scripts/make_paths.mjs';
import { loadTask } from '../index.mjs';
import { GOALS, APPROACH, lift } from './scene.mjs';

const { spec, metrics } = await loadTask('T1');
const deg = Math.PI / 180;
const polar = (r, th, z) => [r * Math.cos(th), r * Math.sin(th), z];
const radial = (th, tilt) => [Math.cos(th) * Math.cos(tilt), Math.sin(th) * Math.cos(tilt), -Math.sin(tilt)];
const goal = (r, th, z, tilt, approach = APPROACH) => ({ pos: polar(r, th * deg, z), dir: radial(th * deg, tilt * deg), approach });
// 끝점(자세 + 빠져나오기 직선)이 되면 'a/b' (cm): a = 그 직선의 역기구학 점(1cm 간격, make_paths.mjs toolLine)마다 잰 장애물 여유의 최솟값,
// b = 빠져나온 끝 자세의 여유(옮기기가 시작하는 곳. 이 값이 작으면 그 목적지를 지나는 모든 후보의 최소 여유 거리가 이 값에 묶인다).
// 자세나 직선이 없거나 직선 위 한 점이라도 충돌·여유 부족(check().ok 아님)이면 null. 경로 계산은 이 직선을 더 잘게 나눠 다시 검사한다
const cm = (m) => Math.round(m * 1000) / 10;
const tryEnd = (g) => {
  let e;
  try { e = endpoint(g, 'x'); } catch { return null; }
  const cs = e.depart.map(check);
  return cs.every((c) => c.ok) ? `${cm(Math.min(...cs.map((c) => c.clear)))}/${cm(cs[cs.length - 1].clear)}` : null;
};
const show = (v) => (v === null ? '     -     ' : String(v).padStart(11));

const mode = process.argv[2];
if (mode === 'reach') {
  // 장애물 없이(팔만) 툴을 아래로 향한 자세: 높이마다 역기구학 해가 있는 가장 먼 반지름(시드 300개)
  useTask({ ...spec, obstacles: { rods: [], boxes: [] } }, metrics);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const z of [0.30, 0.45, 0.60, 0.71]) {
    let best = null;
    for (let r = 0.20; r <= 0.95; r += 0.05) {
      for (let k = 0; k < 300; k++) {
        const q = ik([r, 0, z], [0, 0, -1], [(rnd() - 0.5) * 0.4, (rnd() - 0.5) * 3, (rnd() - 0.5) * 4, (rnd() - 0.5) * 6, rnd() * 2.2 + 0.05, 0], 120);
        if (q && q[4] > 0.05) { best = r; break; }
      }
    }
    console.log(`tool down, tip z=${z.toFixed(2)} m: farthest r with an IK solution = ${best === null ? 'none' : best.toFixed(2)} m`);
  }
} else if (mode === 'goals') {
  useTask(spec, metrics);
  console.log('cells: min obstacle clearance along the departure line / clearance at its end (cm); "-" = no collision-free pose or departure line');
  const sweep = (id, th, tilt, z, rs) => console.log(`${id.padEnd(6)} th=${th} tilt=${tilt} z=${z.toFixed(2)}  r ${rs.join(' / ')}:  ${rs.map((r) => show(tryEnd(goal(r, th, z, tilt)))).join(' ')}`);
  const [bed, desk, under, back, night] = ['bed', 'desk', 'under', 'back', 'night'].map((k) => GOALS[k]);
  for (const t of [30, 45, 60]) sweep('bed', -90, t, 0.43 + lift(t, 0.03), [0.56, 0.60, 0.64, 0.68, 0.72, 0.76]);
  for (const t of [30, 45, 60]) sweep('under', 90, t, lift(t, 0.01), [0.56, 0.60, 0.64, 0.68, 0.72, 0.76]);
  for (const t of [30, 45, 60]) sweep('night', 160, t, lift(t, 0.01), [0.38, 0.42, 0.44, 0.46, 0.48]);
  for (const z of [0.55, 0.60, 0.65]) sweep('desk', 0, 0, z, [0.46, 0.48, 0.50, 0.52]);
  for (const z of [0.60, 0.65, 0.70, 0.75, 0.80, 0.85]) sweep('back', 90, 0, z, [0.46, 0.48, 0.50, 0.52]);
  // 출발 자세(빠져나오기 없음): 높이마다 되는지와 장애물 여유
  for (const z of [0.35, 0.40, 0.42, 0.45]) console.log(`start  th=130 r=0.50 z=${z.toFixed(2)} (above basket rim ${((z - 0.264) * 100).toFixed(1)} cm): ${show(tryEnd({ pos: polar(0.5, 130 * deg, z), dir: [0, 0, -1] }))}`);
  console.log('chosen:', JSON.stringify({ bed, desk, under, back, night }));
} else if (mode === 'approach') {
  // 공통 직선 길이마다 목적지별 빠져나오기 직선이 되는지와 여유(cm, 칸 모양은 위 tryEnd)
  useTask(spec, metrics);
  for (const a of [0.10, 0.15, 0.20, 0.25]) console.log(`approach ${a.toFixed(2)} m:`, Object.entries(GOALS).map(([id, [r, th, z, t]]) => `${id} ${show(tryEnd(goal(r, th, z, t, a)))}`).join(' |'));
} else {
  console.log('usage: node tasks/T1/measure.mjs reach | goals | approach');
}
