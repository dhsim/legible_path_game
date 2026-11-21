import { resourceHistory, routeBatteryUse } from './emergency_resources.js';
// Match the metrics actually shown when choosing each route.
export function routeReviewMetrics(data, to) {
  if (data.id === 'E1') return data.metrics.map(m => m.key === 'E1_motor_temp_c' ? { ...m, decimals: 1, label: { ko: '도착 시 온도', en: 'Arrival temperature' } } : m.key === 'E1_battery_pct' ? { ...m, decimals: 2 } : m);
  if (data.id === 'C4' && to === 'WATER') return [
    {key:'time_s',label:{ko:'이동 시간',en:'Travel time'},unit:{ko:'초',en:'s'},decimals:1},
    {key:'tilt_deg',label:{ko:'최대 기울기',en:'Max tilt'},unit:{ko:'도',en:'deg'},decimals:1},
    {key:'C4_cup_acc',label:{ko:'최대 가속도',en:'Peak acceleration'},unit:{ko:'m/s²',en:'m/s²'},decimals:2},
  ];
  return data.metrics;
}
export function chosenRouteReviews(tasks, datas) {
  return tasks.flatMap(task=>(task.segments||[]).flatMap((segment,index)=>{
    const data=datas[task.task_id],entry=data?.segments[`${segment.from}>${segment.to}`];
    let card=entry?.cards.find(c=>c.id===segment.chosen);
    if(!card)return [];
    if(data.id==='E1')card={...card,E1_battery_pct:routeBatteryUse(data,card),E1_motor_temp_c:resourceHistory(data,task.segments.slice(0,index+1)).at(-1).after.temperature_c};
    return [{task_id:task.task_id,segment_index:index,data,segment,card,
      shown:segment.shown.find(c=>c.cand_id===segment.chosen),metrics:routeReviewMetrics(data,segment.to)}];
  }));
}
