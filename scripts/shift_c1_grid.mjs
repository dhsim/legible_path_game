import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import spec from '../tasks/C1/scene.mjs';
import extra from '../tasks/C1/metrics.mjs';
import {useTask,ik,measure,endpoint,specHash} from './make_paths.mjs';
import {toolTip,linkFrames} from '../lib/robot.js';
import {shownValue} from '../lib/metrics.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C1.json';
const old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old);
useTask(spec,extra);
const beats=(a,b)=>d.metrics.every(m=>m.better==='asc'?a[m.key]<=b[m.key]:a[m.key]>=b[m.key])&&d.metrics.some(m=>a[m.key]!==b[m.key]);
for(const g of d.goals){
  const next=spec.goals.find(x=>x.id===g.id),end=endpoint(next,g.id),delta=next.pos.map((v,i)=>v-g.pos[i]);
  const entry=d.segments['start>'+g.id];
  entry.cards=entry.cards.flatMap(c=>{
    const pts=c.q.map(q=>toolTip(q,d.tool.tcp)),length=[0];for(let i=1;i<pts.length;i++)length.push(length.at(-1)+Math.hypot(...pts[i].map((v,k)=>v-pts[i-1][k])));
    let seed=c.q[0],path=[];
    for(let i=0;i<c.q.length;i++){
      const q=c.q[i],u=length[i]/length.at(-1),w=u*u*(3-2*u),p=pts[i].map((v,k)=>v+delta[k]*w),F=linkFrames(q)[6];
      const out=i===0?q:ik(p,[F[2],F[6],F[10]],seed,500)||ik(p,[F[2],F[6],F[10]],q,500);
      if(!out)return [];seed=out;path.push(out);
    }
    const m=measure(path,c.common);if(!m){console.error('discard collision',c.id);return [];}
    return [{...c,q:m.q,t:m.t,common:m.common,...Object.fromEntries(d.metrics.map(mt=>[mt.key,shownValue(mt,m.values[mt.key])])),clearance_all_cm:Math.round(m.clearAll*100),nat:m.nat}];
  });
  const cards=entry.cards,sets=[];
  for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++)for(let k=j+1;k<cards.length;k++){
    const set=[cards[i],cards[j],cards[k]];if(!set.some(a=>set.some(b=>a!==b&&beats(a,b))))sets.push(set.map(c=>c.id));
  }
  if(!sets.length)for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++)if(!beats(cards[i],cards[j])&&!beats(cards[j],cards[i]))sets.push([cards[i].id,cards[j].id]);
  assert.ok(sets.length,'no balanced route set '+g.id);entry.sets=sets.slice(0,2);
  Object.assign(g,{name:next.name,pos:next.pos,dir:next.dir,q:end.q.map(v=>+v.toFixed(4))});
  console.error(g.id,g.name.ko,g.pos,'cards',cards.length,'sets',entry.sets.map(s=>s.length));
}
d.people=spec.people;d.views=spec.views;d.demo=null;
d.spec_hash=await specHash('C1');
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
d.design={...d.design,search:'Translated existing route geometry; re-solved IK, collision checks and displayed metrics; removed dominated sets.'};
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** End Patch');
