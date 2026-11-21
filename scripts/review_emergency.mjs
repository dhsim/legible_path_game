import fs from 'node:fs';
import assert from 'node:assert/strict';
import {currentResources} from '../lib/emergency_resources.js';
const page=(await fetch('http://127.0.0.1:9237/json').then(r=>r.json())).find(t=>t.type==='page');
const ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
let n=0;const pending=new Map(),errors=[];
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){pending.get(m.id)(m.result);pending.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);};
const call=(method,params={})=>new Promise(r=>{const id=++n;pending.set(id,r);ws.send(JSON.stringify({id,method,params}));});
const js=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const draft=()=>js(`(()=>{const key=Object.keys(localStorage).filter(k=>k.startsWith('lpg_draft_v5_E1_')).sort((a,b)=>JSON.parse(localStorage.getItem(b)).saved_at-JSON.parse(localStorage.getItem(a)).saved_at)[0];return key?JSON.parse(localStorage.getItem(key)).state:null;})()`);
const shot=async name=>{const s=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(`mobile-review/${name}.png`,Buffer.from(s.data,'base64'));};
await call('Runtime.enable');await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
await call('Page.navigate',{url:'http://127.0.0.1:5173/?test=1&reset=1&tasks=E1'});await wait(1800);
for(let tries=0;tries<40;tries++){if(await js(`Boolean(document.querySelector('#testerMenuButton'))`))break;await wait(250);}
await js(`document.querySelector('#testerMenuButton').click();document.querySelector('[data-screen="task:E1"]').click()`);await wait(1200);
console.log('intro',await js(`({hud:document.querySelector('.robot-resource-hud').innerText,overflow:document.documentElement.scrollWidth>innerWidth})`));
assert.equal(await js(`document.querySelectorAll('.resource-warning').length`),1,'one initial battery/heat notice');
await shot('E1-intro');await js(`document.querySelector('#go').click()`);await wait(600);
assert.equal(await js(`document.querySelectorAll('.emergency-planning,.card').length`),0,'no candidate paths or predicted outcomes before destination confirmation');await shot('E1-destinations');
const d=JSON.parse(fs.readFileSync('public/data/tasks/E1.json','utf8'));
for(const [index,g]of d.goals.entries()){
 const point=await js(`(async()=>{const T=await import('/node_modules/three/build/three.module.js'),d=await fetch('/data/tasks/E1.json').then(r=>r.json()),g=d.goals[${index}],r=document.querySelector('#view canvas').getBoundingClientRect(),v=d.views.back,c=new T.PerspectiveCamera(45,r.width/r.height,.05,20),vec=([x,y,z])=>new T.Vector3(x,z,-y);c.position.copy(vec(v.pos));c.lookAt(vec(v.target));c.zoom=Math.min(1,c.aspect/1.5)*(v.zoom||1);c.updateProjectionMatrix();c.updateMatrixWorld();const p=vec([g.pos[0],g.pos[1],g.pos[2]+.07]).project(c);return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2};})()`);
 await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
 assert.ok(await js(`!document.querySelector('#go').disabled`),'destination is selectable');
 await js(`document.querySelector('#go').click()`);await wait(250);await shot(`E1-cards-${index}`);
 const beforePreview=await js(`document.querySelector('.robot-resource-hud').innerText`);
 await js(`document.querySelector('.card').click()`);await wait(1750);
 assert.equal(await js(`document.querySelectorAll('.resource-warning').length`),0,'no per-card warnings');
 assert.equal(await js(`document.querySelector('.robot-resource-hud').innerText`),beforePreview,'comparison keeps current resources stationary');
 assert.equal((await draft())?.tasks.find(t=>t.task_id==='E1')?.segments.length||0,index,'preview must not commit a segment');
 if(index===0){await js(`document.querySelector('#pauseMotion').click()`);const frozen=await js(`document.querySelector('.robot-resource-hud').innerText`);await wait(600);assert.equal(await js(`document.querySelector('.robot-resource-hud').innerText`),frozen,'paused readings remain unchanged');}
 await js(`document.querySelector('#ok').click()`);
 const state=await draft(),record=state.tasks.find(t=>t.task_id==='E1'),expected=currentResources(d,record.segments);
 assert.equal(record.segments.length,index+1);assert.deepEqual(record.segments.at(-1).resources.after,expected);
 for(let tries=0;tries<100;tries++){await wait(250);if(await js(`Boolean(document.querySelector('#go')||document.querySelector('#reviewReplay'))`))break;}
 const hud=await js(`document.querySelector('.robot-resource-hud').innerText`);if(index<d.goals.length-1){assert.ok(hud.includes(expected.battery_pct.toFixed(1)));assert.ok(hud.includes(expected.temperature_c.toFixed(1)));}
 console.log('committed',g.id,expected);await shot(`E1-after-${index}`);
}
assert.deepEqual(errors,[]);console.log('mobile sequential visit, preview isolation, pause, and resource persistence passed');ws.close();
