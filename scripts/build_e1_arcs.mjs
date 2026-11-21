// Cartesian cubic arcs; output a patch only, never overwrite a user's data.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import spec from '../tasks/E1/scene.mjs';
import extra from '../tasks/E1/metrics.mjs';
import {useTask,endpoint,ik,check,measure,specHash} from './make_paths.mjs';
import {shownValue} from '../lib/metrics.js';
import {emergencyPlans} from '../lib/emergency_resources.js';
import {timeProfile} from '../lib/timing.js';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/E1.json';
const old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old),oldHash=d.hash;
useTask(spec,extra);
const ends=[endpoint(spec.start,'start'),...spec.goals.map(g=>endpoint(g,g.id))];
const norm=v=>{const n=Math.hypot(...v);return v.map(x=>x/n);};
const mix=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
const bez=(a,b,c,e,t)=>a.map((v,k)=>(1-t)**3*v+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*e[k]);
const rounded=q=>q.map(v=>+v.toFixed(4));
const pose=e=>({pos:e.pos.map(v=>+v.toFixed(3)),dir:e.dir,q:rounded(e.q)});
const debug={};const fail=k=>{debug[k]=(debug[k]||0)+1;return null;};
d.start=pose(ends[0]);d.goals=ends.slice(1).map(e=>({id:e.id,name:e.name,...pose(e),approach_cm:0}));
d.resources={...spec.resources};d.obstacles=spec.obstacles;d.common_cm=0;if(!process.argv.includes('--repair'))d.segments={};d.demo=null;d.cards=3;d.sets=1;
function curve(A,B,count,bow,height){
 const a=A.pos,b=B.pos,thetaA=Math.atan2(a[1],a[0]),thetaB=Math.atan2(b[1],b[0]);
 // Pass through the open front of the robot, never take the rear cable-side shortcut.
 const angle=(thetaA+thetaB)/2,radial=[Math.cos(angle),Math.sin(angle),0];
 const control=mix(a,b,.5).map((v,k)=>v+radial[k]*bow+(k===2?height:0));
 let pieces;
 if(count===1)pieces=[[a,mix(a,control,2/3),mix(b,control,2/3),b]];
 else{
  const m=control,delta=b.map((v,k)=>v-a[k]),length=Math.hypot(...delta);
  const tangent=delta.map(v=>v/length*.13);
  const c1=mix(a,m,.45),c4=mix(m,b,.55);
  // Matching derivatives at the join: no stop or sharp corner between arcs.
  pieces=[[a,c1,m.map((v,k)=>v-tangent[k]),m],[m,m.map((v,k)=>v+tangent[k]),c4,b]];
 }
 let q=A.q,path=[q];const N=count*48;
 for(let i=1;i<N;i++){
  const t=i/N,part=Math.min(count-1,Math.floor(t*count)),u=t*count-part;
  let p=bez(...pieces[part],u);
  if(Math.abs(thetaB-thetaA)>Math.PI){
   // A wide sweep must stay outside the robot's inner folded-arm region.
   // A Cartesian chord can cut inward when the two reaches are unequal.
   const rA=Math.hypot(a[0],a[1]),rB=Math.hypot(b[0],b[1]);
   let r=rA+(rB-rA)*t;
   if(count===1)r+=bow*.08*Math.sin(Math.PI*t);
   else{
    const mid=(rA+rB)/2+(bow-.9)*.35,slope=(rB-rA)/6;
    r=part===0?bez([rA],[rA+(mid-rA)*.5],[mid-slope],[mid],u)[0]:bez([mid],[mid+slope],[rB-(rB-mid)*.5],[rB],u)[0];
   }
   const theta=thetaA+(thetaB-thetaA)*t;
   p=[r*Math.cos(theta),r*Math.sin(theta),a[2]+(b[2]-a[2])*t+height*Math.sin(Math.PI*t)];
  }
  let dir;
  if(A.id==='start')dir=norm(mix(A.dir,B.dir,t));
  else {const angle=Math.atan2(p[1],p[0]);dir=[Math.cos(angle)*Math.cos(Math.PI/9),Math.sin(angle)*Math.cos(Math.PI/9),-Math.sin(Math.PI/9)];}
  const next=ik(p,dir,q,200);
  if(!next)return fail('ik');
  if(Math.max(...next.map((v,k)=>Math.abs(v-q[k])))>.4)return fail('jump');
  if(!check(next).ok)return fail('collision');
  path.push(next);q=next;
 }
 if(Math.max(...q.map((v,k)=>Math.abs(v-B.q[k])))>.4)return fail('end-branch');
 path.push(B.q);const m=measure(path,[0,path.length-1],{preserve:true});return m||fail('sweep');
}
for(const A of ends)for(const B of ends.slice(1))if(A.id!==B.id){
 const key=`${A.id}>${B.id}`,pool=[];
 if(process.argv.includes('--repair')&&!['G6>G10','G10>G6'].includes(key))continue;
 if(process.env.ARC_DEBUG&&key!==process.env.ARC_DEBUG)continue;
 for(const count of [1,2])for(const bow of (Math.abs(Math.atan2(A.pos[1],A.pos[0])-Math.atan2(B.pos[1],B.pos[0]))>Math.PI?[.52,.75,1,1.25,1.5]:[.16,.28,.40,.04,-.08,.52]))for(const height of [0,.10,-.10,.20,-.20]){
  const m=curve(A,B,count,bow,height);if(!m)continue;
  if(process.env.ARC_DEBUG)console.error(count,bow,height,m.nat);
  if(m.nat.back>2.5||m.nat.detour>3.5||m.clearAll<.01)continue;
  pool.push({m,count,bow,height});
 }
 console.error(key,'arc candidates',pool.length,debug);
 const one=pool.filter(c=>c.count===1),two=pool.filter(c=>c.count===2);
 assert.ok(one.length&&two.length>=2,`${key}: need one single-arc and two double-arc candidates`);
 // Choose distinct spatial profiles, rather than nearly identical copies.
 const first=one.sort((a,b)=>a.m.values.time_s-b.m.values.time_s)[0];
 const second=two.sort((a,b)=>Math.abs(b.height-first.height)+Math.abs(b.bow-first.bow)-Math.abs(a.height-first.height)-Math.abs(a.bow-first.bow))[0];
 const third=two.filter(c=>c!==second).sort((a,b)=>Math.abs(b.height-second.height)+Math.abs(b.bow-second.bow)-Math.abs(a.height-second.height)-Math.abs(a.bow-second.bow))[0];
 const cards=[first,second,third].map(({m,count,bow,height},i)=>{
  const duration=m.t.at(-1)/1.3;
  return {id:`${key}:${i}`,q:m.q,t:m.t.map(t=>+(t/1.3).toFixed(3)),common:m.common,...Object.fromEntries(d.metrics.map(mt=>[mt.key,shownValue(mt,m.values[mt.key])])),time_s:+duration.toFixed(1),playback_duration_s:duration,clearance_all_cm:+(m.clearAll*100).toFixed(2),nat:m.nat,how:`${count} connected Cartesian arcs`,arc_count:count,arc_bow:bow,arc_height:height,reason:[]};
 });
 d.segments[key]={cards,sets:[cards.map(c=>c.id)]};
}
// Time-versus-work tradeoffs: the longer joint-travel alternative runs faster,
// while the economical alternative takes longer. Recompute thermal load using
// those exact playback times, not manually assigned card values.
for(const e of Object.values(d.segments)){
 const ranked=[...e.cards].sort((a,b)=>b.E1_battery_pct-a.E1_battery_pct);
 const base=Math.max(...e.cards.map(c=>timeProfile(c.q).denseT.at(-1)))/1.3;
 for(const c of e.cards){
  const profile=timeProfile(c.q),duration=base*[.65,.82,1][ranked.indexOf(c)],scale=duration/profile.denseT.at(-1);
  const denseTimes=profile.denseT.map(t=>t*scale),m=measure(c.q,c.common,{preserve:true,denseTimes});assert.ok(m,c.id);
  c.t=m.t;c.playback_duration_s=duration;delete c.playback_dense_t;
  for(const mt of d.metrics)c[mt.key]=shownValue(mt,m.values[mt.key]);
 }
}
// Keep the final reserve tight across all six visit orders, with no route running out.
d.resources.base_cost_pct=0;d.resources.battery_scale=1;
const plans=emergencyPlans(d),maxUse=Math.max(...plans.map(p=>15-p.battery_pct[0])),minUse=Math.min(...plans.map(p=>15-p.battery_pct[1]));
const scale=Math.min(.5,1.2/Math.max(.01,maxUse-minUse));
d.resources.battery_scale=scale;d.resources.base_cost_pct=(14.6-maxUse*scale)/3;
assert.ok(d.resources.base_cost_pct>0);
d.planning={visit_orders:6,directed_legs:9,unique_route_plans:162};
d.spec_hash=await specHash('E1');d.design={criterion:'One single cubic arc and two tangent-connected double cubic arcs per directed leg; unequal destination reaches; collision checked after IK.',speed_multiplier:1.3};
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
const idx='C:/2026/HRI/legible_path_game_github/public/data/tasks/index.json',line=fs.readFileSync(idx,'utf8').split(/\r?\n/).find(l=>l.includes(oldHash));
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** Update File: '+idx+'\n@@\n-'+line+'\n+'+line.replace(oldHash,d.hash)+'\n*** End Patch');
