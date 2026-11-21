// Side-grasp a horizontal knife so the wrist can remain above the tabletop.
// Emit a patch; never overwrite participant data directly.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import spec from '../tasks/C1/scene.mjs';
import metrics from '../tasks/C1/metrics.mjs';
import {useTask,ik,check,measure,specHash} from './make_paths.mjs';
import {linkFrames,LIMITS,apply} from '../lib/robot.js';
import {shownValue} from '../lib/metrics.js';
const file='public/data/tasks/C1.json',old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old);
useTask(spec,metrics);
let seed=31;const rand=()=>((seed=seed*16807%2147483647)/2147483647);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function solve(p,yaw,hint){
 const q=ik(p,[0,0,-1],hint,250);if(!q)return null;
 const f=linkFrames(q)[6],angle=Math.atan2(f[4],f[0]);
 q[5]=wrap(q[5]+wrap(angle-yaw));
 return check(q).ok?q:null;
}
const S=[.25,-.05,.35],starts=[];
for(let i=0;i<1500&&starts.length<20;i++){
 const q=solve(S,0,LIMITS.map(v=>(rand()*2-1)*Math.min(v,2.5)));
 if(q&&!starts.some(a=>Math.max(...a.map((v,k)=>Math.abs(v-q[k])))<.3))starts.push(q);
}
console.error('valid starts',starts.length);
let result=null;
for(const start of starts){
 const entries=[];let valid=true;
 for(const g of spec.goals){
  const cards=[];
  for(let kind=0;kind<2;kind++){
   const E=g.pos,sign=E[1]<-.05?-1:1;let best=null;
   for(const bow of kind?[.34,.40,.46,.52]:[0]){
    const path=[start];let q=start,ok=true;
    for(let i=1;i<=100;i++){
     const t=i/100,ease=v=>v*v*(3-2*v),M=[.20,-.05+sign*bow,E[2]];
     let p,yaw=0;
     if(!kind){const u=ease(t);p=S.map((v,k)=>v+(E[k]-v)*u);}
     else if(t<=.65){
      // One lateral arc to a low, outer waypoint. No upward hump.
      const u=ease(t/.65),C=[S[0]-.06,M[1],S[2]*.45+E[2]*.55];
      p=S.map((v,k)=>(1-u)**2*v+2*(1-u)*u*C[k]+u*u*M[k]);
      yaw=sign*Math.PI*u;
     }else{
      // A straight, level sideways translation from the outer point to the desk target.
      const u=ease((t-.65)/.35);p=M.map((v,k)=>v+(E[k]-v)*u);
      yaw=sign*Math.PI;
     }
     let next=solve(p,yaw,q);if(!next){if(start===starts[0])console.error('step',g.id,kind,bow,i,p);ok=false;break;}
     for(const k of [0,3,5]){
      const delta=wrap(next[k]-q[k]);if(Math.abs(q[k]+delta)<=LIMITS[k])next[k]=q[k]+delta;
     }
     if(Math.max(...next.map((v,k)=>Math.abs(v-q[k])))>.35){ok=false;break;}
     path.push(q=next);
    }
    if(!ok)continue;
    if(!kind){
     // Arrive first, then turn the wrist in place to present the handle.
     // Turn inward through the open area between the person's forearms.
     for(let i=1;i<=50;i++){
      const t=i/50,u=t*t*(3-2*t),yaw=-sign*Math.PI*u;
      const next=solve(E,yaw,q);if(!next){if(start===starts[0])console.error('turn failed',g.id,i,yaw);ok=false;break;}
      for(const k of [0,3,5]){const delta=wrap(next[k]-q[k]);if(Math.abs(q[k]+delta)<=LIMITS[k])next[k]=q[k]+delta;}
      if(Math.max(...next.map((v,k)=>Math.abs(v-q[k])))>.35){ok=false;break;}
      path.push(q=next);
     }
    }
    if(!ok)continue;
    const m=measure(path,[0,path.length-1],{preserve:true});if(m){best=m;best.outer=kind?[.20,-.05+sign*bow,E[2]]:null;break;}
   }
   if(!best){valid=false;console.error('failed',g.id,kind);break;}
   cards.push(best);
  }
  if(!valid)break;entries.push({g,cards});
 }
 if(valid){result={start,entries};break;}
}
assert.ok(result,'No collision-free tabletop placement routes');
d.tool=spec.tool;d.views=spec.views;d.start={pos:S,dir:[0,0,-1],q:result.start.map(v=>+v.toFixed(4))};
d.goals=result.entries.map(({g,cards})=>({...g,dir:[0,0,-1],q:cards[0].q.at(-1)}));
d.segments={};
for(const {g,cards:measured}of result.entries){
 const durations=measured.map((m,i)=>Math.ceil(Math.max(m.t.at(-1)*1.15,i?measured[0].t.at(-1)*1.15+1.5:0)*10)/10);
 const cards=measured.map((m,i)=>{
  let duration=durations[i];
  // Preserve a genuine time/approach-speed tradeoff, derived from the new motion.
  if(i){const fastPeak=measured[0].values.C1_tip_approach_cms*measured[0].t.at(-1)/durations[0];duration=Math.ceil(Math.max(duration,m.values.C1_tip_approach_cms*m.t.at(-1)/(fastPeak*.65))*10)/10;}
  const scale=duration/m.t.at(-1),values={...m.values,time_s:duration,C1_tip_approach_cms:m.values.C1_tip_approach_cms/scale};
  return {id:`start>${g.id}:${i}`,q:m.q,t:m.t.map(t=>t*scale),common:m.common,...Object.fromEntries(d.metrics.map(mt=>[mt.key,shownValue(mt,values[mt.key])])),playback_duration_s:duration,nat:m.nat,clearance_all_cm:+(m.clearAll*100).toFixed(2),design_role:i?'lateral-horizontal':'direct-fast',route_shape:i?{kind:'single-arc-then-level-line',outer:m.outer,join_index:65}:{kind:'straight-then-wrist-turn',arrival_index:100,turn_degrees:180},reason:i?['C1_tip_approach_cms']:['time_s']};
 });
 d.segments['start>'+g.id]={cards,sets:[cards.map(c=>c.id)]};
 console.error(g.id,cards.map(c=>[c.time_s,c.C1_blade_cm,c.C1_tip_approach_cms]));
 for(const c of cards){const f=linkFrames(c.q.at(-1))[6],tip=apply(f,spec.tool.metric_tip);assert.ok(Math.abs(tip[2]-.012)<.0005);}
}
d.spec_hash=await specHash('C1');d.design={criterion:'Two tabletop placements: direct versus lateral approach, with a cross-grasp keeping the knife horizontal and its handle 1 mm above the desk.'};
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
const index='public/data/tasks/index.json',line=fs.readFileSync(index,'utf8').split('\n').find(l=>l.includes(hash));
console.log('*** Begin Patch\n*** Update File: C:/2026/HRI/legible_path_game_github/'+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** Update File: C:/2026/HRI/legible_path_game_github/'+index+'\n@@\n-'+line+'\n+'+line.replace(hash,d.hash)+'\n*** End Patch');
