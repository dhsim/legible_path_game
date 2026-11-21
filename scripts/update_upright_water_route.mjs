// Prints a narrowly scoped patch; source data is changed only by apply_patch.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {useTask, ik} from './make_paths.mjs';
import spec from '../tasks/C4/scene.mjs';
import extra from '../tasks/C4/metrics.mjs';
import {toolTip, linkFrames} from '../lib/robot.js';
import {timeProfile, poseAt} from '../lib/timing.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C4.json';
const old=fs.readFileSync(file,'utf8'), data=JSON.parse(old);
useTask({...spec,tool:{...spec.tool,tcp:data.tool.tcp}},extra);
const card=data.segments['start>WATER'].cards.find(c=>c.id==='start>WATER:2');
const other=data.segments['start>WATER'].cards.find(c=>c.id==='start>WATER:1');
const start=toolTip(card.q[0],data.tool.tcp), end=toolTip(other.q.at(-1),data.tool.tcp);
const height=Math.max(start[2],end[2])+.10;
const corners=[start,[start[0],start[1],height],[end[0],end[1],height],end];
let q=ik(start,[0,0,-1],card.q[0],300);
assert.ok(q,'upright start must be reachable');
const points=[q], breaks=[0];
for(let leg=1;leg<corners.length;leg++){
 const a=corners[leg-1], b=corners[leg], n=Math.ceil(Math.hypot(...b.map((v,i)=>v-a[i]))/.004);
 for(let k=1;k<=n;k++){
  const p=a.map((v,i)=>v+(b[i]-v)*k/n);
  const previous=q;
  q=ik(p,[0,0,-1],previous,500);assert.ok(q,`unreachable straight-line waypoint ${leg}:${k} ${JSON.stringify(p)}`);
  assert.ok(Math.hypot(...toolTip(q,data.tool.tcp).map((v,i)=>v-p[i]))<.0002);
  points.push(q.map(v=>+v.toFixed(8)));
 }
 breaks.push(points.length-1);
}
const profile=timeProfile(points), duration=profile.denseT.at(-1);
let maxTilt=0,peakAcc=0;
const dt=1/120, sample=t=>toolTip(poseAt(profile,t),data.tool.tcp);
for(let t=0;t<=duration;t+=dt){
 const F=linkFrames(poseAt(profile,t))[6];
 maxTilt=Math.max(maxTilt,Math.acos(Math.min(1,Math.max(-1,-F[10])))*180/Math.PI);
 if(t>=dt&&t+dt<=duration){
  const a=sample(t-dt),b=sample(t),c=sample(t+dt);
  peakAcc=Math.max(peakAcc,Math.hypot(...a.map((v,i)=>(v-2*b[i]+c[i])/(dt*dt))));
 }
}
assert.ok(maxTilt<.05,`cup tilt ${maxTilt} must round to zero`);
card.q=points;card.t=profile.t;card.common=[0,points.length-1];
card.time_s=+duration.toFixed(1);card.tilt_deg=0;card.C4_cup_acc=+peakAcc.toFixed(2);
card.motion_cm=+corners.slice(1).reduce((sum,p,i)=>sum+100*Math.hypot(...p.map((v,j)=>v-corners[i][j])),0).toFixed(1);
card.how='upright-axis-aligned lift-horizontal-lower';
card.cartesianCorners=corners;card.axisBreaks=breaks;
console.error(JSON.stringify({duration,peakAcc,maxTilt,breaks,corners}));
const fresh=JSON.stringify(data,null,2)+(old.endsWith('\n')?'\n':'');
const a=old.split('\n'),b=fresh.split('\n');let p=0;
while(a[p]===b[p]&&p<a.length)p++;
let x=a.length-1,y=b.length-1;while(x>p&&y>p&&a[x]===b[y]){x--;y--;}
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n'+a.slice(p-3,p).map(l=>' '+l).join('\n')+'\n'+a.slice(p,x+1).map(l=>'-'+l).join('\n')+'\n'+b.slice(p,y+1).map(l=>'+'+l).join('\n')+'\n'+a.slice(x+1,x+4).map(l=>' '+l).join('\n')+'\n*** End Patch');
