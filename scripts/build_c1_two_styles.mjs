// Two simulated handover styles with a shared horizontal start and grasp target.
import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash}from 'node:crypto';
import base from '../tasks/C1/scene.mjs';import extra from '../tasks/C1/metrics.mjs';
import {useTask,ik,check,measure,specHash,closestOnPart}from './make_paths.mjs';
import {LIMITS,toolTip}from '../lib/robot.js';import {shownValue}from '../lib/metrics.js';
import {timeProfile}from '../lib/timing.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C1.json',old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old);
const GRASP_TCP=.20,offset=d.tool.tcp-GRASP_TCP,S=[.45,-.05,.44];
const spec={...base,obstacles:{...base.obstacles,boxes:base.obstacles.boxes.filter(b=>b.kind!=='knife_block')},tool:{...base.tool,path_tcp:GRASP_TCP},goals:base.goals.map(g=>({...g,approach:0}))};
useTask(spec,extra);let randomState=23;const rand=()=>((randomState=randomState*16807%2147483647)/2147483647);
const seeds=[];for(let i=0;i<4000&&seeds.length<18;i++){
  const q=ik([S[0]+offset,S[1],S[2]],[1,0,0],LIMITS.map(v=>(rand()*2-1)*Math.min(v,2.5)),180);
  if(q&&check(q).ok&&!seeds.some(s=>Math.max(...s.map((v,k)=>Math.abs(v-q[k])))<.4))seeds.push(q);
}
console.error('Horizontal start poses',seeds.length,seeds.map(q=>[q[0],q[2],q[4]].map(v=>+v.toFixed(2))));assert.ok(seeds.length);
const randomHints=Array.from({length:50},()=>LIMITS.map(v=>(rand()*2-1)*Math.min(v,2.5)));
let debugged=false;
function pathFor(start,E,side,bow){
  let q=start,path=[q];const sign=E[1]<-.05?-1:1;
  if(side){
    const axis=[0,sign,0],endTip=E.map((v,k)=>v+axis[k]*offset);
    let best=null;
    for(const height of [.22,.28,.34,.40])for(const hint of [start,...seeds,...randomHints]){
      const grasp=[E[0]+.025,-.05+sign*bow,height],tip=grasp.map((v,k)=>v+axis[k]*offset);
      let mid=ik(tip,axis,hint,300);if(!mid)continue;
      if(mid[2]*start[2]<=0)continue;
      for(const k of [0,3,5])for(const shift of [-2*Math.PI,2*Math.PI])if(Math.abs(mid[k]+shift)<=LIMITS[k]&&Math.abs(mid[k]+shift-start[k])<Math.abs(mid[k]-start[k]))mid[k]+=shift;
      if(!check(mid).ok)continue;
      let end=ik(endTip,axis,mid,300);if(!end||!check(end).ok)continue;
      if(end[2]*start[2]<=0)continue;
      const tangent=end.map((v,k)=>(v-start[k])*.10),result=[];
      for(let i=0;i<=64;i++){
        const t=i/64,u=t<=.5?t*2:(t-.5)*2,v=1-u;
        const a=t<=.5?start:mid,b=t<=.5?start.map((v,k)=>v+(mid[k]-v)*.45):mid.map((v,k)=>v+tangent[k]),c=t<=.5?mid.map((v,k)=>v-tangent[k]):end.map((v,k)=>v-(v-mid[k])*.35),e=t<=.5?mid:end;
        result.push(a.map((p,k)=>v*v*v*p+3*v*v*u*b[k]+3*v*u*u*c[k]+u*u*u*e[k]));
      }
      const m=measure(result,[0,result.length-1]);if(!m||m.nat.flip>1||m.nat.rise>.50||m.nat.back>1.5)continue;
      const score=m.t.at(-1)+m.nat.back*2-m.values.C1_blade_cm*.1;
      if(!best||score<best.score)best={m,score};
    }
    return best?.m||null;
  }
  for(let i=1;i<=64;i++){
    const t=i/64,p=S.map((s,k)=>s+(E[k]-s)*t+(k===2?.10*Math.sin(Math.PI*t):0));
    const next=ik([p[0]+offset,p[1],p[2]],[1,0,0],q,220);if(!next||Math.max(...next.map((v,k)=>Math.abs(v-q[k])))>.35)return null;
    q=next;path.push(q);
  }
  return measure(path,[0,path.length-1]);
}
let result=null;
for(const seed of seeds){
  const entries=[];let ok=true;
  for(const g of spec.goals){
    const fast=pathFor(seed,g.pos,false,0);if(!fast){console.error('direct failed',g.id);ok=false;break;}
    let side=null;for(const bow of [.40,.44,.48,.36]){side=pathFor(seed,g.pos,true,bow);if(side)break;}
    if(!side){console.error('lateral failed',g.id);ok=false;break;}entries.push({g,fast,side});
  }
  if(ok){result={seed,entries};break;}
}
assert.ok(result,'No shared start with valid direct and lateral handovers at every target');
d.tool=spec.tool;d.obstacles=spec.obstacles;d.start={...d.start,pos:toolTip(result.seed,d.tool.tcp),dir:[1,0,0],q:result.seed.map(v=>+v.toFixed(4))};
d.goals=result.entries.map(({g,fast})=>({...g,q:fast.q.at(-1)}));d.segments={};d.cards=2;d.sets=1;d.demo=null;
for(const {g,fast,side}of result.entries){
  const fastT=+(Math.ceil(fast.t.at(-1)*1.05*10)/10),sideT=+Math.max(fastT+1.5,side.t.at(-1)*1.4).toFixed(1);
  const cards=[fast,side].map((m,i)=>{
    let duration=i?sideT:fastT,scale=duration/m.t.at(-1),values={...m.values,time_s:duration,C1_tip_approach_cms:m.values.C1_tip_approach_cms/scale},denseTimes;
    if(i){
      const prof=timeProfile(m.q),points=prof.dense.map(q=>toolTip(q,d.tool.tcp)),parts=spec.people.flatMap(p=>p.parts),cap=fast.values.C1_tip_approach_cms*fast.t.at(-1)/fastT*.008;
      const lengths=points.slice(0,-1).map((p,k)=>{
        const closest=parts.map(part=>closestOnPart(p,part)).sort((a,b)=>Math.hypot(...a.map((v,j)=>v-p[j]))-Math.hypot(...b.map((v,j)=>v-p[j])))[0],to=closest.map((v,j)=>v-p[j]),norm=Math.hypot(...to),delta=points[k+1].map((v,j)=>v-p[j]);
        const approach=Math.max(0,delta.reduce((s,v,j)=>s+v*to[j],0)/(norm||1));
        return Math.max(prof.denseT[k+1]-prof.denseT[k],approach/cap,Math.hypot(...delta)/.35);
      });
      // Smooth the slowdown envelope; never speed up the physical base profile.
      const scales=lengths.map((dt,k)=>dt/(prof.denseT[k+1]-prof.denseT[k]));
      denseTimes=[0];lengths.forEach((dt,k)=>denseTimes.push(denseTimes.at(-1)+(prof.denseT[k+1]-prof.denseT[k])*Math.max(...scales.slice(Math.max(0,k-4),k+5))));
      duration=Math.ceil(Math.max(denseTimes.at(-1),fastT+1.5)*10)/10;
      const stretch=duration/denseTimes.at(-1);denseTimes=denseTimes.map(t=>t*stretch);
      m=measure(m.q,m.common,{preserve:true,denseTimes});values=m.values;scale=1;
    }
    return {id:`start>${g.id}:${i}`,q:m.q,t:m.t.map(t=>t*scale),common:m.common,...Object.fromEntries(d.metrics.map(mt=>[mt.key,shownValue(mt,values[mt.key])])),playback_duration_s:duration,...(denseTimes?{playback_dense_t:denseTimes}:{}),nat:m.nat,clearance_all_cm:+(m.clearAll*100).toFixed(2),how:i?'horizontal lateral approach':'horizontal direct approach',design_role:i?'lateral-horizontal':'direct-fast',reason:i?['C1_blade_cm','C1_tip_approach_cms']:['time_s']};
  });d.segments['start>'+g.id]={cards,sets:[cards.map(c=>c.id)]};console.error(g.name.ko,cards.map(c=>[c.time_s,c.C1_blade_cm,c.C1_tip_approach_cms]));
}
d.intro={ko:'로봇이 칼을 건네줍니다. 건넬 위치와 이동 방식을 골라 주세요.',en:'The robot hands over a knife. Choose the handover location and motion.'};
d.spec_hash=await specHash('C1');d.design={criterion:'Two explicit styles: faster direct tip-forward approach versus slower lateral horizontal handover; shared start and grasp targets.',path_reference:'Exposed handle midpoint, 0.20 m from flange; metrics still use the actual knife tip.'};
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** End Patch');
