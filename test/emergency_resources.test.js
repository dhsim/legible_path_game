import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initialResources,nextResources,currentResources,resourceHistory,interpolateResources,emergencyPlans,routeBatteryUse} from '../lib/emergency_resources.js';
const settings={battery_pct:28,temperature_c:42,ambient_c:25,cooling_seconds:120,heat_gain:1.1};
const card=(id,battery=2,temperature=45,time=4)=>({id,time_s:time,E1_battery_pct:battery,E1_motor_temp_c:temperature});
const mock={resources:settings,goals:['a','c','e'].map(id=>({id})),segments:{}};
for(const from of ['start','a','c','e'])for(const to of ['a','c','e'])if(from!==to){const cards=[card(`${from}>${to}:0`),card(`${from}>${to}:1`,3,50,3),card(`${from}>${to}:2`,1.5,43,6)];mock.segments[`${from}>${to}`]={cards,sets:[cards.map(c=>c.id)]};}
test('three destinations have six visit orders, nine directed legs and 162 three-card plans',()=>{
 const plans=emergencyPlans(mock);assert.equal(plans.length,6);assert.equal(Object.keys(mock.segments).length,9);
 assert.equal(plans.reduce((s,p)=>s+p.cases,0),162);
 assert.ok(plans.every(p=>p.order.length===3&&new Set(p.order).size===3));
});
test('battery depletes and heat accumulates according to chosen cards; preview is non-mutating',()=>{
 const before=initialResources(mock),snapshot={...before};
 const cool=nextResources(mock,before,card('cool',1,41,6)),hot=nextResources(mock,before,card('hot',3,53,3));
 assert.deepEqual(before,snapshot);assert.ok(cool.battery_pct>hot.battery_pct);assert.ok(cool.temperature_c<hot.temperature_c);
 assert.deepEqual(interpolateResources(before,hot,0),before);assert.deepEqual(interpolateResources(before,hot,1),hot);
 assert.deepEqual(interpolateResources(before,hot,.5),interpolateResources(before,hot,.5));
 assert.equal(nextResources(mock,{battery_pct:1,temperature_c:42},card('low',3)).battery_pct,0);
});
test('restoring confirmed choices produces exactly the same resources and no preview charges',()=>{
 const segments=[{from:'start',to:'a',chosen:'start>a:1'},{from:'a',to:'c',chosen:'a>c:0'}];
 const history=resourceHistory(mock,segments),restored=currentResources(mock,JSON.parse(JSON.stringify(segments)));
 assert.deepEqual(restored,history[1].after);assert.deepEqual(history[0].after,history[1].before);
 assert.equal(emergencyPlans(mock,['a'],history[0].after).length,2);
 assert.equal(emergencyPlans(mock,['a','c'],restored).length,1);
});
test('published E1 routes connect every visit order and preserve supply-box metadata',()=>{
 const d=JSON.parse(readFileSync(new URL('../public/data/tasks/E1.json',import.meta.url),'utf8'));
 assert.equal(d.independentGoals,false);assert.ok(d.resources);
 for(const from of ['start',...d.goals.map(g=>g.id)])for(const to of d.goals.map(g=>g.id))if(from!==to){const e=d.segments[`${from}>${to}`];assert.ok(e,`${from}>${to}`);assert.ok(e.sets.length&&e.sets.every(s=>s.length>=2));}
 const plans=emergencyPlans(d);assert.equal(plans.length,6);assert.ok(plans.every(p=>p.cases>0));
 for(const p of plans)assert.ok(p.battery_pct[0]>=0&&p.battery_pct[1]<=d.resources.battery_pct&&p.temperature_c.every(Number.isFinite));
 assert.ok(plans.every(p=>p.battery_pct[0]>0&&p.battery_pct[1]<2),'all 524 plans finish with a small positive battery reserve');
 assert.ok(Math.min(...plans.map(p=>p.battery_pct[0]))<.5);
});

test('emergency destinations have visibly different reaches',()=>{
 const d=JSON.parse(readFileSync(new URL('../public/data/tasks/E1.json',import.meta.url),'utf8'));
 const radii=d.goals.map(g=>Math.hypot(...g.pos.slice(0,2)));
 radii.forEach((r,i)=>assert.ok(Math.abs(r-[.30,.50,.70][i])<.001));
 assert.ok(radii[1]-radii[0]>.09);
 assert.ok(radii[2]-radii[1]>.09);
 for(const goal of d.goals)assert.ok(d.obstacles.boxes.some(b=>b.kind==='emergency-kit-bound'&&Math.hypot((b.min[0]+b.max[0])/2-goal.pos[0],(b.min[1]+b.max[1])/2-goal.pos[1])<.19));
});

test('each emergency leg offers one single arc and two joined double arcs',()=>{
 const d=JSON.parse(readFileSync(new URL('../public/data/tasks/E1.json',import.meta.url),'utf8'));
 for(const [key,e] of Object.entries(d.segments)){
  assert.deepEqual(e.cards.map(c=>c.arc_count),[1,2,2],key);
  for(const c of e.cards){
   assert.ok(c.q.length>=28,key);
   assert.ok(Math.abs(c.playback_duration_s-c.time_s)<=.051,key);
   for(let i=1;i<c.q.length;i++)assert.ok(Math.max(...c.q[i].map((v,j)=>Math.abs(v-c.q[i-1][j])))<.41,`${c.id}: discontinuity`);
  }
 }
});
test('display rounding preserves tradeoffs as the motor heats up',()=>{
 const d=JSON.parse(readFileSync(new URL('../public/data/tasks/E1.json',import.meta.url),'utf8'));
 for(const temperature_c of [35,42,50,55,65,75])for(const entry of Object.values(d.segments))for(const set of entry.sets){
  const cards=set.map(id=>entry.cards.find(c=>c.id===id)).map(c=>({id:c.id,values:[c.time_s,+routeBatteryUse(d,c).toFixed(2),+nextResources(d,{battery_pct:21,temperature_c},c).temperature_c.toFixed(1)]}));
  for(const a of cards)for(const b of cards)if(a!==b)assert.equal(a.values.every((v,k)=>v<=b.values[k])&&a.values.some((v,k)=>v<b.values[k]),false,`${temperature_c}: ${a.id} dominates ${b.id}`);
 }
});
