// Generate smooth, collision-checked C1 candidates; emit an apply_patch, never write source data.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import spec from '../tasks/C1/scene.mjs';
import extra from '../tasks/C1/metrics.mjs';
import {useTask,endpoint,ik,measure,tipCurve,specHash} from './make_paths.mjs';
import {toolTip} from '../lib/robot.js';
import {timeProfile} from '../lib/timing.js';
import {shownValue} from '../lib/metrics.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C1.json';
const old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old);
d.goals=d.goals.filter(g=>spec.goals.some(s=>s.id===g.id));d.views.handover=spec.views.handover;
useTask(spec,extra);
const norm=a=>Math.hypot(...a),sub=(a,b)=>a.map((v,i)=>v-b[i]);
function quality(c){
  const profile=timeProfile(c.q),p=profile.dense.slice(profile.at[c.common[0]],profile.at[c.common[1]]+1).map(q=>toolTip(q,d.tool.tcp));
  const delta=sub(p.at(-1),p[0]),chord=norm(delta),dir=delta.map(v=>v/chord);let peak=0,retreat=0,back=0,prev=0;
  const coarse=[p[0]];
  for(const point of p){const s=sub(point,p[0]).reduce((sum,v,i)=>sum+v*dir[i],0);peak=Math.max(peak,s);retreat=Math.max(retreat,peak-s);back+=Math.max(0,prev-s);prev=s;if(norm(sub(point,coarse.at(-1)))>=.025)coarse.push(point);}
  let turn=0;for(let i=1;i<coarse.length-1;i++){const a=sub(coarse[i],coarse[i-1]),b=sub(coarse[i+1],coarse[i]);turn=Math.max(turn,Math.acos(Math.max(-1,Math.min(1,a.reduce((s,v,k)=>s+v*b[k],0)/norm(a)/norm(b))))*180/Math.PI);}
  return {retreat_cm:retreat*100,total_back_cm:back*100,max_turn_deg:turn};
}
const selected=process.argv[2]?.split(',');
const segments=selected?{...d.segments}:{},reports=selected?(d.design?.report||[]).filter(r=>!selected.includes(r.goal)):[];
for(const goal of spec.goals){
  if(selected&&!selected.includes(goal.name.ko))continue;
  const B=endpoint(goal,goal.id),start=d.start.q,S=toolTip(start,d.tool.tcp),E=toolTip(B.q,d.tool.tcp),delta=sub(E,S),xy=Math.hypot(delta[0],delta[1]),side=[-delta[1]/xy,delta[0]/xy,0];
  Object.assign(d.goals.find(g=>g.id===goal.id),{name:goal.name,pos:goal.pos,dir:goal.dir,q:B.q.map(v=>+v.toFixed(4))});
  const bases=[];
  const accept=(path,common,how)=>{
    const m=measure(path,common);if(!m)return;
    const arrival=toolTip(m.q.at(-1),d.tool.tcp),previous=toolTip(m.q.at(-2),d.tool.tcp);
    if(Math.hypot(arrival[0]-previous[0],arrival[1]-previous[1])<=Math.abs(arrival[2]-previous[2])*.2) return;
    const ql=quality(m);
    if(ql.retreat_cm>4||ql.total_back_cm>6||ql.max_turn_deg>75||m.nat.back>1.4||m.nat.rise>.24||m.nat.flip||m.nat.detour>3.5)return;
    const curve=tipCurve(m);
    if(bases.some(c=>Math.max(...curve.map((p,i)=>norm(sub(p,c.curve[i]))))<.015))return;
    bases.push({...m,how,quality:ql,curve});
  };
  for(const lateral of [-.24,-.16,-.08,0,.08,.16,.24])for(const height of [-.06,.06,.16])for(const tilt of [0,25])for(const bend of [-.20,-.12,.12,.20]){
    const fraction=bend<0?.42:bend>0?.58:.5;
    const join=S.map((v,k)=>v+delta[k]*fraction+side[k]*lateral+(k===2?height:0));
    const tangent=delta.map((v,k)=>v*.22+side[k]*bend+(k===2?.025:0));
    const p1=join.map((v,k)=>v-tangent[k]),p2=join.map((v,k)=>v+tangent[k]);
    // Two quadratic arcs with a shared tangent at the join (C1 continuity).
    // Offset joins and tilted tangents produce distinct bends, not sharp corners.
    if(norm(sub(p1,S))<.035||norm(sub(p2,E))<.035)continue;
    let seed=start,path=[start],ok=true;
    for(let i=1;i<=40;i++){
      const t=i/40,local=t<=.5?t*2:(t-.5)*2,u=1-local;
      const a=t<=.5?S:join,b=t<=.5?p1:p2,c=t<=.5?join:E;
      const p=a.map((v,k)=>u*u*v+2*u*local*b[k]+local*local*c[k]);
      const angle=tilt*Math.PI/180*Math.sin(Math.PI*t),axis=[Math.sin(angle),0,-Math.cos(angle)];
      const q=ik(p,axis,seed,180);if(!q){ok=false;break;}path.push(q);seed=q;
    }
    if(!ok||Math.max(...sub(path.at(-1),B.q).map(Math.abs))>.15)continue;
    path[path.length-1]=B.q;
    // Retain the existing metric convention: exclude the final 10 cm handover
    // approach, now curved rather than a separate vertical insertion.
    let end=path.length-1;
    while(end>1&&norm(sub(toolTip(path[end],d.tool.tcp),E))<goal.approach)end--;
    accept(path,[0,end],`two-arcs join=${fraction} lateral=${lateral} rise=${height} bend=${bend} tilt=${tilt}`);
  }
  // Keep good existing routes as additional options, never the loops/reversals.
  // Do not retain old candidates with a separate vertical arrival leg.
  console.error(goal.name.ko,'smooth feasible geometries',bases.length);
  console.error('clearance range',Math.min(...bases.map(c=>c.values.C1_blade_cm)),Math.max(...bases.map(c=>c.values.C1_blade_cm)));
  const pool=[];
  for(const [baseIndex,base]of bases.entries())for(const factor of [1,1.15,1.35,1.6,1.9,2.2]){
    const duration=+(Math.max(2,base.t.at(-1)*factor)).toFixed(1),scale=duration/base.t.at(-1);
    if(duration>6.5||scale<1-1e-5)continue;
    const values={...base.values,time_s:duration,C1_tip_approach_cms:base.values.C1_tip_approach_cms/scale};
    pool.push({baseIndex,base,duration,scale,values,shown:d.metrics.map(mt=>shownValue(mt,values[mt.key]))});
  }
  const separation=(a,b)=>a.base.curve.map((p,i)=>norm(sub(p,b.base.curve[i])));
  const apart=(a,b)=>{
    if(a.baseIndex===b.baseIndex)return false;
    const distances=separation(a,b);
    return Math.max(...distances)>=.075&&distances.reduce((s,v)=>s+v,0)/distances.length>=.025;
  };
  let best=null,bestScore=Infinity;
  // One unique winner per metric; exact equal rank sums preferred.
  for(let i=0;i<pool.length;i++)for(let j=i+1;j<pool.length;j++){
    const a=pool[i],b=pool[j];if(!apart(a,b))continue;
    for(let k=j+1;k<pool.length;k++){
      const c=pool[k],set=[a,b,c];if(!apart(a,c)||!apart(b,c))continue;
      const ranks=set.map(()=>[]);let valid=true;
      for(let metric=0;metric<3;metric++){
        const order=set.map((p,index)=>({v:p.shown[metric],index})).sort((a,b)=>metric===1?b.v-a.v:a.v-b.v);
        if(order[0].v===order[1].v||order[1].v===order[2].v){valid=false;break;}
        order.forEach((v,rank)=>ranks[v.index][metric]=rank+1);
      }
      if(!valid||!ranks.every(r=>r.includes(1)))continue;
      const spans=[0,1,2].map(m=>Math.max(...set.map(p=>p.shown[m]))-Math.min(...set.map(p=>p.shown[m])));
      if(spans[0]<.5||spans[1]<2||spans[2]<5)continue;
      const sums=ranks.map(r=>r.reduce((s,v)=>s+v,0)),imbalance=Math.max(...sums)-Math.min(...sums);
      const diversity=Math.max(...separation(a,b))+Math.max(...separation(a,c))+Math.max(...separation(b,c));
      const score=imbalance*100+set.reduce((s,p)=>s+p.duration,0)+set.reduce((s,p)=>s+p.base.quality.max_turn_deg*.01,0)-diversity*12;
      if(score<bestScore){best={set,ranks,imbalance};bestScore=score;}
    }
  }
  assert.ok(best,'No balanced triple for '+goal.name.ko);
  assert.equal(best.imbalance,0,'Unequal rank sums for '+goal.name.ko);
  const cards=best.set.map((p,i)=>{
    const reason=d.metrics.filter((mt,m)=>best.ranks[i][m]===1).map(mt=>mt.key);
    return {id:`start>${goal.id}:${i}`,how:p.base.how,q:p.base.q,t:p.base.t.map(t=>t*p.scale),common:p.base.common,
      ...Object.fromEntries(d.metrics.map((mt,m)=>[mt.key,p.shown[m]])),playback_duration_s:p.duration,
      clearance_all_cm:+(p.base.clearAll*100).toFixed(2),reason,nat:p.base.nat,quality:p.base.quality,
      design_role:reason[0],metric_ranks:best.ranks[i]};
  });
  segments['start>'+goal.id]={cards,sets:[cards.map(c=>c.id)]};
  reports.push({goal:goal.name.ko,geometries:bases.length,cards:cards.map(c=>({id:c.id,role:c.design_role,values:[c.time_s,c.C1_blade_cm,c.C1_tip_approach_cms],ranks:c.metric_ranks,quality:c.quality}))});
  console.error(JSON.stringify(reports.at(-1)));
}
d.segments=segments;d.cards=3;d.sets=1;d.demo=null;d.spec_hash=await specHash('C1');
d.design={criterion:'Unique winner and loser per metric; equal per-card rank sum 6; actual collision-checked smooth curves; timing scales only slow down physical profile.',quality_limits:{retreat_cm:4,total_back_cm:6,max_turn_deg:75,joint_back_rad:1.4,rise_m:.24},report:reports};
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** End Patch');
