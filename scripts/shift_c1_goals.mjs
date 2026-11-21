// Small endpoint edits: preserve the selected curves rather than searching new ones.
// Emits an apply_patch; does not write source files.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import spec from '../tasks/C1/scene.mjs';
import extra from '../tasks/C1/metrics.mjs';
import {useTask,ik,measure,specHash} from './make_paths.mjs';
import {toolTip,linkFrames} from '../lib/robot.js';
import {shownValue} from '../lib/metrics.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C1.json';
const old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old);
useTask(spec,extra);
for(const g of d.goals){
  const next=spec.goals.find(s=>s.id===g.id),delta=next.pos.map((v,i)=>v-g.pos[i]);
  if(Math.hypot(...delta)<1e-9)continue;
  const entry=d.segments['start>'+g.id];
  const bases=entry.cards.map(c=>{
    const points=c.q.map(q=>toolTip(q,d.tool.tcp)),length=[0];
    for(let i=1;i<points.length;i++)length.push(length.at(-1)+Math.hypot(...points[i].map((v,k)=>v-points[i-1][k])));
    let seed=c.q[0];const path=c.q.map((q,i)=>{
      const u=length[i]/length.at(-1),w=u*u*(3-2*u);
      const bend=(g.id==='G1'&&c.design_role==='C1_tip_approach_cms')||(g.id==='G3'&&c.design_role==='time_s')?-.015:0;
      const p=points[i].map((v,k)=>v+delta[k]*w+(k===1?bend*Math.sin(Math.PI*u):0)),f=linkFrames(q)[6];
      const solved=i===0?q:ik(p,[f[2],f[6],f[10]],seed,500);
      assert.ok(solved,c.id+' shifted IK');seed=solved;return solved;
    });
    const measured=measure(path,c.common);assert.ok(measured,c.id+' shifted collision');
    return {c,m:measured};
  });
  const pools=bases.map(({c,m})=>{
    const durations=new Set([c.playback_duration_s,...Array.from({length:66},(_,i)=>+(1.5+i*.1).toFixed(1))]);
    return [...durations].filter(t=>t>=m.t.at(-1)&&t<=8).map(t=>{
      const scale=t/m.t.at(-1),values={...m.values,time_s:t,C1_tip_approach_cms:m.values.C1_tip_approach_cms/scale};
      return {t,scale,values:d.metrics.map(mt=>shownValue(mt,values[mt.key]))};
    });
  });
  let best=null;
  for(const a of pools[0])for(const b of pools[1])for(const c of pools[2]){
    const set=[a,b,c],ranks=set.map(()=>[]);let valid=true;
    for(let k=0;k<3;k++){
      const order=set.map((v,i)=>({i,value:v.values[k]})).sort((a,b)=>d.metrics[k].better==='desc'?b.value-a.value:a.value-b.value);
      if(new Set(order.map(v=>v.value)).size!==3){valid=false;break;}
      order.forEach((v,i)=>ranks[v.i][k]=i+1);
    }
    if(!valid||!ranks.every(r=>r.includes(1)&&r.reduce((s,v)=>s+v,0)===6))continue;
    const score=set.reduce((s,p,i)=>s+Math.abs(p.t-bases[i].c.playback_duration_s),0);
    if(!best||score<best.score)best={set,ranks,score};
  }
  assert.ok(best,g.id+' shifted balanced timings');
  entry.cards=bases.map(({c,m},i)=>{
    const p=best.set[i],r=best.ranks[i],reason=d.metrics.filter((mt,k)=>r[k]===1).map(mt=>mt.key);
    return {...c,q:m.q,t:m.t.map(t=>t*p.scale),common:m.common,...Object.fromEntries(d.metrics.map((mt,k)=>[mt.key,p.values[k]])),playback_duration_s:p.t,nat:m.nat,clearance_all_cm:+(m.clearAll*100).toFixed(2),metric_ranks:r,design_role:reason[0],reason};
  });
  Object.assign(g,{pos:next.pos,q:entry.cards[0].q.at(-1)});
  console.error(g.name.ko,next.pos,'shifted; original curves retained');
}
d.views.handover=spec.views.handover;d.spec_hash=await specHash('C1');
d.design={...d.design,report:[],edit:'Endpoint shift preserving original route shapes; IK/collision and displayed metrics recalculated.'};
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** End Patch');
