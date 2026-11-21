import fs from 'node:fs';
import assert from 'node:assert/strict';
import {useTask,ik} from './make_paths.mjs';
import spec from '../tasks/C4/scene.mjs';
import extra,{headDistance,headApproach} from '../tasks/C4/metrics.mjs';
import {toolTip} from '../lib/robot.js';
import {timeProfile} from '../lib/timing.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C4.json';
const old=fs.readFileSync(file,'utf8'),d=JSON.parse(old);
useTask({...spec,tool:{...spec.tool,tcp:d.tool.tcp}},extra);
// Glasses model center is 0.158m along the flange axis; its height is 0.033m.
// Source model bottom rests at z=0.003m, hence center=0.0195m.
const start=[.09,-.63,.0195-(d.tool.tcp-.158)];
for(const c of d.segments['start>HAND'].cards){
 const first=ik(start,[0,0,-1],c.q[0],300);assert.ok(first);
 c.q[0]=first.map(v=>+v.toFixed(8));
 let wraps=0;
 for(let i=1;i<c.q.length;i++)for(let j=0;j<6;j++){
  while(c.q[i][j]-c.q[i-1][j]>Math.PI){c.q[i][j]-=Math.PI*2;wraps++;}
  while(c.q[i][j]-c.q[i-1][j]<-Math.PI){c.q[i][j]+=Math.PI*2;wraps++;}
 }
 const p=timeProfile(c.q),tips=p.dense.map(q=>toolTip(q,d.tool.tcp));
 const ctx={tip:tips,t:p.denseT,moving:[p.at[c.common[0]],p.at[c.common[1]]]};
 c.t=p.t;c.time_s=+p.denseT.at(-1).toFixed(1);
 c.motion_cm=Math.round(tips.slice(1).reduce((s,t,i)=>s+100*Math.hypot(...t.map((v,j)=>v-tips[i][j])),0));
 c.C4_head_cm=Math.round(headDistance(ctx));c.C4_head_approach_cms=Math.round(headApproach(ctx));
 console.error(JSON.stringify({id:c.id,wraps,time:c.time_s,motion:c.motion_cm,start:toolTip(c.q[0],d.tool.tcp)}));
}
const fresh=JSON.stringify(d,null,2)+(old.endsWith('\n')?'\n':'');
const a=old.split('\n'),b=fresh.split('\n');let p=0;while(a[p]===b[p]&&p<a.length)p++;
let x=a.length-1,y=b.length-1;while(x>p&&y>p&&a[x]===b[y]){x--;y--;}
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n'+a.slice(p-3,p).map(l=>' '+l).join('\n')+'\n'+a.slice(p,x+1).map(l=>'-'+l).join('\n')+'\n'+b.slice(p,y+1).map(l=>'+'+l).join('\n')+'\n'+a.slice(x+1,x+4).map(l=>' '+l).join('\n')+'\n*** End Patch');
