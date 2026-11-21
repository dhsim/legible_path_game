import fs from 'node:fs';
import assert from 'node:assert/strict';
import {useTask,ik} from './make_paths.mjs';
import spec from '../tasks/C4/scene.mjs';
import extra from '../tasks/C4/metrics.mjs';
import {linkFrames,toolTip} from '../lib/robot.js';
import {timeProfile,poseAt} from '../lib/timing.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C4.json';
const old=fs.readFileSync(file,'utf8'),d=JSON.parse(old);
useTask({...spec,tool:{...spec.tool,tcp:d.tool.tcp}},extra);
const cards=d.segments['start>WATER'].cards;
const a=cards.find(c=>c.id==='start>WATER:0'),b=cards.find(c=>c.id==='start>WATER:1');
const angle=q=>Math.acos(Math.max(-1,Math.min(1,-linkFrames(q)[6][10])));
for (const [card,targetTilt] of [[a,10],[b,2]]) {
const max=Math.max(...card.q.map(angle));
let seed=card.q[0];
card.q=card.q.map(q=>{
 const p=toolTip(q,d.tool.tcp),F=linkFrames(q)[6],xy=Math.hypot(F[2],F[6]);
 const tilt=angle(q)/max*targetTilt*Math.PI/180;
 const axis=xy>1e-8?[F[2]/xy*Math.sin(tilt),F[6]/xy*Math.sin(tilt),-Math.cos(tilt)]:[0,0,-1];
 const next=ik(p,axis,seed,400)||ik(p,axis,q,400);assert.ok(next,'IK failed');
 assert.ok(Math.hypot(...toolTip(next,d.tool.tcp).map((v,i)=>v-p[i]))<.0002);
 seed=next;return next.map(v=>+v.toFixed(8));
});
}
for(const [card,duration]of [[a,6.5],[b,3.5]]){
 const prof=timeProfile(card.q),natural=prof.denseT.at(-1),scale=natural/duration;
 const dt=duration/natural/120,sample=t=>toolTip(poseAt(prof,t*scale),d.tool.tcp);
 let peak=0,tilt=0;
 for(let t=0;t<=duration;t+=dt){
  tilt=Math.max(tilt,angle(poseAt(prof,t*scale))*180/Math.PI);
  if(t>=dt&&t+dt<=duration){const x=sample(t-dt),y=sample(t),z=sample(t+dt);peak=Math.max(peak,Math.hypot(...x.map((v,i)=>(v-2*y[i]+z[i])/(dt*dt))));}
 }
 card.t=prof.t.map(t=>t/scale);card.time_s=duration;card.playback_duration_s=duration;
 card.C4_cup_acc=+peak.toFixed(2);
 assert.ok(tilt<(card===a?10.05:2.05));card.tilt_deg=+tilt.toFixed(1);
 console.error(JSON.stringify({id:card.id,time:duration,acc:card.C4_cup_acc,actualTilt:tilt}));
}
const fresh=JSON.stringify(d,null,2)+(old.endsWith('\n')?'\n':'');
const x=old.split('\n'),y=fresh.split('\n');let p=0;while(x[p]===y[p]&&p<x.length)p++;
let i=x.length-1,j=y.length-1;while(i>p&&j>p&&x[i]===y[j]){i--;j--;}
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n'+x.slice(p-3,p).map(s=>' '+s).join('\n')+'\n'+x.slice(p,i+1).map(s=>'-'+s).join('\n')+'\n'+y.slice(p,j+1).map(s=>'+'+s).join('\n')+'\n'+x.slice(i+1,i+4).map(s=>' '+s).join('\n')+'\n*** End Patch');
