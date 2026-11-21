// Print a targeted patch; never write task data directly.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {useTask,ik} from './make_paths.mjs';
import spec from '../tasks/C4/scene.mjs';
import extra from '../tasks/C4/metrics.mjs';
import {toolTip,linkFrames} from '../lib/robot.js';
import {timeProfile,poseAt} from '../lib/timing.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C4.json';
const old=fs.readFileSync(file,'utf8'),data=JSON.parse(old);
useTask({...spec,tool:{...spec.tool,tcp:data.tool.tcp}},extra);
for(const card of data.segments['start>WATER'].cards){
  const original=card.q.map(q=>toolTip(q,data.tool.tcp));
  const lengths=[0];for(let i=1;i<original.length;i++)lengths.push(lengths.at(-1)+Math.hypot(...original[i].map((v,k)=>v-original[i-1][k])));
  const liftSpan=Math.min(.25,lengths.at(-1)*.4);
  let seed=card.q[0];
  card.q=card.q.map((q,i)=>{
    const u=Math.min(1,lengths[i]/liftSpan),lift=-.02*(1-u*u*(3-2*u));
    if(Math.abs(lift)<1e-8)return q;
    const target=[...original[i]];target[2]+=lift;
    const F=linkFrames(q)[6],axis=[F[2],F[6],F[10]];
    const next=ik(target,axis,seed,500)||ik(target,axis,q,500);assert.ok(next,'raised start must remain reachable');
    assert.ok(Math.hypot(...toolTip(next,data.tool.tcp).map((v,k)=>v-target[k]))<.0003);
    seed=next;return next.map(v=>+v.toFixed(8));
  });
  const profile=timeProfile(card.q),duration=card.playback_duration_s||card.time_s,scale=profile.denseT.at(-1)/duration;
  card.t=profile.t.map(t=>t/scale);
  const dt=1/240,sample=t=>toolTip(poseAt(profile,t*scale),data.tool.tcp);let acceleration=0,tilt=0;
  for(let t=dt;t+dt<duration;t+=dt){const a=sample(t-dt),b=sample(t),c=sample(t+dt);acceleration=Math.max(acceleration,Math.hypot(...a.map((v,k)=>(v-2*b[k]+c[k])/(dt*dt))));tilt=Math.max(tilt,Math.acos(Math.max(-1,Math.min(1,-linkFrames(poseAt(profile,t*scale))[6][10])))*180/Math.PI);}
  card.C4_cup_acc=+acceleration.toFixed(2);card.tilt_deg=+tilt.toFixed(1);
  console.error(card.id,'raised cm',(toolTip(card.q[0],data.tool.tcp)[2]-original[0][2])*100,'end unchanged',JSON.stringify(card.q.at(-1)));
}
const cup=data.obstacles.boxes.find(b=>b.kind==='source-cup');cup.min[0]=-.005;cup.max[0]=.085;
const a=old.split('\n'),b=(JSON.stringify(data,null,2)+(old.endsWith('\n')?'\n':'')).split('\n');
assert.equal(a.length,b.length);
const changed=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i])changed.push(i);
let out='*** Begin Patch\n*** Update File: '+file+'\n';
for(let k=0;k<changed.length;){let first=changed[k],last=first;while(k+1<changed.length&&changed[k+1]<=last+7)last=changed[++k];k++;
  out+='@@\n'+a.slice(Math.max(0,first-3),first).map(s=>' '+s).join('\n')+'\n'+a.slice(first,last+1).map(s=>'-'+s).join('\n')+'\n'+b.slice(first,last+1).map(s=>'+'+s).join('\n')+'\n'+a.slice(last+1,last+4).map(s=>' '+s).join('\n')+'\n';
}
console.log(out+'*** End Patch');
