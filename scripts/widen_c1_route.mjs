// Targeted edit of the participant's 3.8 s / 6 cm / 19 cm/s route only.
import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash}from 'node:crypto';
import spec from '../tasks/C1/scene.mjs';import extra from '../tasks/C1/metrics.mjs';
import {useTask,ik,measure,tipCurve,check}from './make_paths.mjs';
import {toolTip}from '../lib/robot.js';import {timeProfile}from '../lib/timing.js';
import {shownValue}from '../lib/metrics.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C1.json',old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old);
useTask(spec,extra);const entry=d.segments['start>G1'],original=entry.cards.find(c=>c.time_s===3.8&&c.C1_blade_cm===6&&c.C1_tip_approach_cms===19);
assert.ok(original,'Exact original card not found; do not modify a different route');
const S=toolTip(original.q[0],d.tool.tcp),E=toolTip(original.q.at(-1),d.tool.tcp),other=entry.cards.filter(c=>c!==original);
const norm=p=>Math.hypot(...p),sub=(a,b)=>a.map((v,i)=>v-b[i]);let best=null,feasible=0;const stats={ik:0,collision:0,natural:0,timing:0,metrics:0,right:0};
for(const x of [.24,.30,.36])for(const y of [.18,.26,.34,.42])for(const z of [.10,.18,.26])for(const h of [.06,.12]){
  const J=[x,y,z],T=[h,.025,-.025],P=J.map((v,i)=>v-T[i]),Q=J.map((v,i)=>v+T[i]);
  const launch=[S[0]+.10,S[1]+.03,S[2]+.045],arrival=[E[0]-.08,E[1]+.04,E[2]+.045];
  let seed=original.q[0],path=[seed],ok=true;
  for(let i=1;i<=48;i++){
    const t=i/48,u=t<=.5?t*2:(t-.5)*2,v=1-u,a=t<=.5?S:J,b=t<=.5?launch:Q,c=t<=.5?P:arrival,e=t<=.5?J:E;
    const p=a.map((p,k)=>v*v*v*p+3*v*v*u*b[k]+3*v*u*u*c[k]+u*u*u*e[k]);
    const q=ik(p,[0,0,-1],seed,180);if(!q){ok=false;break;}path.push(q);seed=q;
  }
  if(!ok){stats.ik++;continue;}
  let end=path.length-1;while(end>1&&norm(sub(toolTip(path[end],d.tool.tcp),E))<.10)end--;
  const m=measure(path,[0,end]);if(!m){stats.collision++;continue;}if(m.nat.flip||m.nat.back>2.5){stats.natural++;continue;}
  const duration=+Math.max(5.8,m.t.at(-1)*1.25).toFixed(1),scale=duration/m.t.at(-1);
  if(duration>8){stats.timing++;continue;}
  const values={...m.values,time_s:duration,C1_tip_approach_cms:m.values.C1_tip_approach_cms/scale};
  const shown=Object.fromEntries(d.metrics.map(mt=>[mt.key,shownValue(mt,values[mt.key])]));
  // A remains fastest, B keeps greatest clearance, C is the slow-approach route.
  if(shown.C1_blade_cm>=8||shown.C1_tip_approach_cms>=20){stats.metrics++;continue;}
  const points=timeProfile(m.q).dense.map(q=>toolTip(q,d.tool.tcp));
  const minX=Math.min(...points.map(p=>p[0]));
  const curve=tipCurve(m);
  if(Math.max(...tipCurve(original).map((p,i)=>curve[i][1]-p[1]))<.12){stats.right++;continue;}
  if(other.some(c=>Math.max(...tipCurve(c).map((p,i)=>norm(sub(p,curve[i]))))<.075))continue;
  feasible++;
  const score=Math.abs(x-.30)*3+duration*.05+Math.abs(y-.34);
  if(!best||score<best.score)best={m,shown,duration,scale,score,J,h,minX};
}
console.error(stats);assert.ok(best,'No collision-free right excursion / return found');
const {m,shown,duration,scale,J,h,minX}=best;
Object.assign(original,{q:m.q,t:m.t.map(t=>t*scale),common:m.common,...shown,playback_duration_s:duration,nat:m.nat,clearance_all_cm:+(m.clearAll*100).toFixed(2),how:`two-arcs right-excursion join=${J.join(',')} tangent=${h}`,design_intent:'right-excursion-return',reason:['C1_tip_approach_cms'],design_role:'C1_tip_approach_cms'});
const ranks=entry.cards.map(()=>[]);for(let k=0;k<d.metrics.length;k++){const mt=d.metrics[k];entry.cards.map((c,i)=>({i,v:c[mt.key]})).sort((a,b)=>mt.better==='desc'?b.v-a.v:a.v-b.v).forEach((c,i)=>ranks[c.i][k]=i+1);}
entry.cards.forEach((c,i)=>c.metric_ranks=ranks[i]);d.design={...d.design,manual_tradeoff_goals:['G1'],edit:'Only the requested 3.8-second route: larger screen-right excursion and curved return, slower playback; other two cards unchanged.'};
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
console.error({feasible,duration,shown,J,minX});console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** End Patch');
