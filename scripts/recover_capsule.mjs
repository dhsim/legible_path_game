// Reconstruct the capsule task from the recorded requirements. This creates a
// new local stimulus, not an exact recovery of an unavailable old snapshot.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import spec from '../tasks/C4/scene.mjs';
import extra from '../tasks/C4/metrics.mjs';
import { useTask, ik } from './make_paths.mjs';
import { toolTip } from '../lib/robot.js';
useTask(spec, extra);
const d = JSON.parse(readFileSync('public/data/tasks/C4.json', 'utf8'));
const start = [0.50, -0.35, 0.032], end = [0.32, 0.38, 0.032];
const cup = [0.49, -0.20, 0];
const lerp = (a,b,t) => a.map((x,i)=>x+(b[i]-x)*t);
function bezier(a,b,c,e,t) {
  return a.map((_,i)=>(1-t)**3*a[i]+3*(1-t)**2*t*b[i]+3*(1-t)*t*t*c[i]+t**3*e[i]);
}
const shapes = [
  { duration: 5.5, control: [[0.76,-0.30,0.10], [0.68,0.33,0.22]] },
  { duration: 4.2, control: [[0.38,-0.25,0.075], [0.25,0.18,0.17]] },
  { duration: 3.2, control: [[0.63,-0.31,0.12], [0.53,0.24,0.13]] },
];
const cards = shapes.map((shape,k)=> {
  const q = []; let seed = d.start.q;
  for(let i=0;i<=100;i++) {
    const p = bezier(start, ...shape.control, end, i/100);
    const solved = ik(p, [0,0,-1], seed, 200);
    if(!solved) throw new Error(`IK failed route ${k}, point ${i}`);
    q.push(solved); seed = solved;
  }
  let length = 0, clearance = Infinity;
  for(let i=0;i<q.length;i++) {
    const p = toolTip(q[i], d.tool.tcp);
    if(i) length += Math.hypot(...p.map((v,j)=>v-toolTip(q[i-1],d.tool.tcp)[j]));
    const horizontal = Math.hypot(p[0]-cup[0],p[1]-cup[1]) - 0.045;
    const vertical = Math.max(-p[2],p[2]-0.13,0);
    clearance = Math.min(clearance, Math.hypot(Math.max(0,horizontal),vertical)-0.014);
  }
  if(clearance < 0.005) throw new Error(`Cup clearance below 0.5cm: ${clearance}`);
  const t = q.map((_,i)=>shape.duration*i/(q.length-1));
  return {id:`start>PLATE:${k}`,q,t,time_s:shape.duration,motion_cm:Math.round(length*100),cup_cm:Math.round(clearance*100),common:[0,q.length-1],how:'reconstructed cubic arc',hold_s:1};
});
const meta=(key,label,unit,better,decimals,note)=>({key,label:{ko:label,en:label},unit:{ko:unit,en:unit},better,decimals,minDiff:1,total:better==='asc'?'sum':'min',text:{ko:{note,ask:`${label}가 ${better==='asc'?'작은':'큰'} 경로는?`,best:label,bar:label,type:label,line:'선택한 경로를 요약했어요.',title:label,about:[]},en:{note,ask:label,best:label,bar:label,type:label,line:'Your route choices.',title:label,about:[]}}});
d.name={ko:'환자의 복약 돕기',en:'Helping a patient take medicine'};
d.intro={ko:'약 캡슐을 환자 옆 접시로 옮길 경로를 고르세요.',en:'Choose a route to move the capsule to the bedside plate.'};
d.capsuleTask=true; d.workflow=null; d.demo=null; d.common_cm=0;
d.start={pos:start,dir:[0,0,-1],q:cards[0].q[0]};
d.goals=[{id:'PLATE',name:{ko:'도착',en:'End'},pos:end,dir:[0,0,-1],q:cards[0].q.at(-1),selectable:true}];
d.segments={'start>PLATE':{cards,sets:[cards.map(c=>c.id)]}};
d.metrics=[meta('time_s','이동 시간','초','asc',1,''),meta('motion_cm','이동 거리','cm','asc',0,''),meta('cup_cm','컵과의 최소 거리','cm','desc',0,'이동 중 로봇과 컵 사이의 최소 거리.')];
d.visual={supply:[0.48,-0.36,0],destination:[0.31,0.32,0],cup,glasses:[0.63,-0.37,0],plate:end};
// The bedside surface must have room for the robot; keep the bed and patient
// behind its far edge instead of intersecting the robot's reach envelope.
const shift = p => [p[0],p[1]+0.30,p[2]];
d.obstacles.rods=d.obstacles.rods.filter(o=>o.kind==='bed').map(o=>({...o,a:shift(o.a),b:shift(o.b)}));
d.obstacles.boxes=d.obstacles.boxes.filter(o=>o.kind==='bed').map(o=>({...o,min:shift(o.min),max:shift(o.max)}));
d.people=d.people.map(h=>({parts:h.parts.map(p=>p.c?{...p,c:shift(p.c)}:{...p,a:shift(p.a),b:shift(p.b)})}));
d.views={back:{pos:[-1.25,-1.45,0.65],target:[0.32,0.15,0.16]},side:{pos:[1.65,-0.7,0.75],target:[0.32,0.15,0.15]},top:{pos:[0.32,0.15,2.2],target:[0.32,0.15,0]}};
d.version='capsule-reconstruction-1'; d.hash=createHash('sha256').update(JSON.stringify(d)).digest('hex');
writeFileSync('public/data/tasks/C4.json',JSON.stringify(d));
console.log(cards.map(c=>({id:c.id,time:c.time_s,length:c.motion_cm,cup:c.cup_cm})));
