// Retime only the translation phase. Geometry, wrist turn and lateral cards stay unchanged.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import spec from '../tasks/C1/scene.mjs';
import metrics from '../tasks/C1/metrics.mjs';
import {timeProfile} from '../lib/timing.js';
import {useTask,measure} from './make_paths.mjs';
import {shownValue} from '../lib/metrics.js';
const file='public/data/tasks/C1.json',old=fs.readFileSync(file,'utf8').trimEnd(),d=JSON.parse(old);
useTask(spec,metrics);
for(const entry of Object.values(d.segments)){
 const c=entry.cards.find(c=>c.design_role==='direct-fast');
 const p=timeProfile(c.q),scale=c.playback_duration_s/p.denseT.at(-1);
 const before=c.playback_dense_t||p.denseT.map(t=>t*scale);
 const join=p.at[c.route_shape.arrival_index],move=before[join],wrist=before.at(-1)-move;
 const duration=Math.ceil((move*.65+wrist)*10)/10,ratio=(duration-wrist)/move;
 const denseTimes=before.map((t,i)=>i<=join?t*ratio:move*ratio+t-move);
 const m=measure(c.q,c.common,{preserve:true,denseTimes});assert.ok(m,'retimed route must remain collision-free');
 for(const metric of d.metrics)c[metric.key]=shownValue(metric,m.values[metric.key]);
 c.playback_duration_s=duration;c.playback_dense_t=denseTimes;c.t=p.at.map(i=>denseTimes[i]);
 c.route_shape.movement_time_scale=ratio;c.route_shape.wrist_duration_s=wrist;
 assert.ok(Math.abs(denseTimes.at(-1)-denseTimes[join]-wrist)<1e-8);
 for(let i=join+1;i<before.length;i++)assert.ok(Math.abs((denseTimes[i]-denseTimes[i-1])-(before[i]-before[i-1]))<1e-8);
 console.error(c.id,{moveBefore:move,moveAfter:denseTimes[join],wrist,total:duration});
}
const {version,hash,spec_hash,design,...body}=d;d.hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
const ix='public/data/tasks/index.json',line=fs.readFileSync(ix,'utf8').split('\n').find(l=>l.includes(hash));
console.log('*** Begin Patch\n*** Update File: C:/2026/HRI/legible_path_game_github/'+file+'\n@@\n-'+old+'\n+'+JSON.stringify(d)+'\n*** Update File: C:/2026/HRI/legible_path_game_github/'+ix+'\n@@\n-'+line+'\n+'+line.replace(hash,d.hash)+'\n*** End Patch');
