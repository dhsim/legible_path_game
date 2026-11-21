import { writeFileSync, mkdirSync } from 'node:fs';
const target=(await fetch('http://127.0.0.1:9237/json').then(r=>r.json())).find(t=>t.type==='page');
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
let n=0;const pending=new Map(),errors=[];
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){pending.get(m.id)(m.result);pending.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);};
const call=(method,params={})=>new Promise(r=>{const id=++n;pending.set(id,r);ws.send(JSON.stringify({id,method,params}));});
const js=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await call('Runtime.enable');await call('Page.enable');await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
mkdirSync('mobile-review',{recursive:true});
const shot=async name=>{await wait(900);const r=await call('Page.captureScreenshot',{format:'png'});writeFileSync(`mobile-review/${name}.png`,Buffer.from(r.data,'base64'));console.log(name,await js("({text:document.querySelector('#panel').innerText.slice(0,100),overflow:document.documentElement.scrollWidth>innerWidth,height:document.documentElement.scrollHeight})"));};
for(const step of (process.argv[2]?.split(',') || ['start','profile','trust','controls'])){
 await call('Page.navigate',{url:'http://127.0.0.1:5173/?test=1&reset=1'});await wait(1100);
 for(let retry=0;retry<20;retry++){if(await js("Boolean(document.querySelector('#testerMenuButton'))"))break;await wait(250);}
 if(step!=='start')await js(`document.querySelector('#testerMenuButton').click();document.querySelector('[data-screen="${['review-flow','review-stages','inter-task'].includes(step)?'survey':step}"]').click()`);
 await shot(step.replace(':','-'));
 if(step==='profile'){
   for(const [id,value,field]of [['major','전공 없음·기타','major_other'],['academic','기타','academic_other']]){
     if(!await js(`(()=>{const s=document.querySelector('#${id}');s.value='${value}';s.dispatchEvent(new Event('change',{bubbles:true}));const input=document.querySelector('#${field}');if(input.hidden||input.disabled)return false;input.value='테스트 응답';input.dispatchEvent(new Event('input',{bubbles:true}));s.value='답하지 않음';s.dispatchEvent(new Event('change',{bubbles:true}));if(!input.hidden)return false;s.value='${value}';s.dispatchEvent(new Event('change',{bubbles:true}));return !input.hidden&&input.value==='테스트 응답';})()`))throw Error('Other field toggle failed');
   }
   console.log('profile other fields open and retain text true');
   await js("for(const id of ['major','academic']){const s=document.querySelector('#'+id);s.value='답하지 않음';s.dispatchEvent(new Event('change',{bubbles:true}));}");
   for(const [width,height]of [[390,844],[360,640],[320,568]]){
     await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await wait(150);
     console.log('profile fits',width,height,await js("({noScroll:document.documentElement.scrollHeight<=innerHeight,height:document.documentElement.scrollHeight,nextBottom:document.querySelector('#go').getBoundingClientRect().bottom})"));
   }
   await shot('profile-small');
 }
 if(step==='start'){
   for(const [width,height]of [[390,844],[360,640],[320,568]]){
     await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await wait(150);
     const fit=await js("({noScroll:document.documentElement.scrollHeight<=innerHeight,nextVisible:document.querySelector('#go').getBoundingClientRect().bottom<=innerHeight})");
     console.log('start fits',width,height,fit);
     if(!fit.noScroll||!fit.nextVisible)throw Error('Start screen does not fit');
   }
   await js("document.querySelector('.study-info').open=true");
   console.log('expanded study information remains accessible',await js("getComputedStyle(document.body).overflow!=='hidden'&&document.querySelector('.study-info').innerText.includes('문의처')"));
 }
 if(step==='inter-task'){
   const seed=async(taskId)=>{
     await js(`(async()=>{
       const taskId='${taskId}';
       const key=Object.keys(localStorage).filter(k=>k.startsWith('lpg_draft_v5_')).sort((a,b)=>JSON.parse(localStorage.getItem(b)).saved_at-JSON.parse(localStorage.getItem(a)).saved_at)[0];
       const draft=JSON.parse(localStorage.getItem(key));
       const state=draft.state;state.task_order=['C1','C4'];
       state.tasks=[];
       for(const [position,id]of state.task_order.entries()){
         if(taskId==='C1'&&id!=='C1')break;
         const data=await fetch('/data/tasks/'+id+'.json').then(r=>r.json());
         const goals=data.goals.slice(0,id==='C1'?1:2);
         state.tasks.push({task_id:id,position,order:goals.map(g=>g.id),segments:goals.map((g,index)=>{
           const entry=data.segments['start>'+g.id],ids=entry.sets[0];
           return {index,from:'start',to:g.id,chosen:ids[0],shown:ids.map((cand_id,pos)=>({cand_id,label:['A','B','C'][pos],color:['#299d8f','#edaa5b','#687dd8'][pos],pos}))};
         })});
       }
       state.survey_task_id='${taskId}';state.survey_page=0;draft.stage='survey';localStorage.setItem(key,JSON.stringify(draft));
     })()`);
     await call('Page.navigate',{url:'http://127.0.0.1:5173/?test=1'});await wait(1800);
   };
   const completeReview=async()=>{
     await js("document.querySelector('#ok').click();document.querySelector('input[name=look_at]').click();document.querySelector('#ok').click();for(const [i,s]of [...document.querySelectorAll('[data-rank-select]')].entries()){s.value=String(i+1);s.dispatchEvent(new Event('change',{bubbles:true}));}document.querySelector('#ok').click()");
     await wait(500);
   };
   await seed('C1');await completeReview();
   if(!await js("document.querySelector('#panel').innerText.includes('작업 2')&&!document.querySelector('#reviewReplay')"))throw Error('Task review must lead to next task');
   console.log('C1 review leads to next task true');
   await seed('C4');await completeReview();
   if(!await js("Boolean(document.querySelector('#reviewReplay'))"))throw Error('C4 needs second object review');
   await completeReview();
   if(!await js("document.querySelector('#reviewQuestion')?.textContent==='전체 움직임은 어땠나요?'&&!document.querySelector('#reviewReplay')"))throw Error('Final evaluation should not repeat reviews');
   console.log('C4 reviews both objects then final evaluation true');
 }
 if(step==='review-stages'){
   for(const [width,height]of [[390,844],[360,640],[320,568]]){
     await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await wait(150);
     console.log('preview fits',width,height,await js("(()=>{const r=document.querySelector('#reviewReplay').getBoundingClientRect(),next=document.querySelector('#ok').getBoundingClientRect();return {noScroll:document.documentElement.scrollHeight<=innerHeight,buttonSquare:r.width===r.height,nextVisible:next.bottom<=innerHeight,sceneHeight:document.querySelector('#view').getBoundingClientRect().height};})()"));
   }
   await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   await shot('review-preview-compact');
   let count=0;
   while(await js("Boolean(document.querySelector('#reviewReplay'))")){
     console.log('preview has scene and no ranking',await js("getComputedStyle(document.querySelector('#view')).display==='block'&&!document.querySelector('[data-rank-select]')"));
     await js("document.querySelector('#ok').click()");
     console.log('look-at question on its own screen',await js("Boolean(document.querySelector('input[name=look_at]'))&&!document.querySelector('[data-rank-select]')&&getComputedStyle(document.querySelector('#view')).display==='none'"));
     if(count===0)await shot('review-look-at-only');
     await js("document.querySelector('input[name=look_at]').click();document.querySelector('#ok').click()");
     console.log('rank page has dropdowns and no scene',await js("Boolean(document.querySelector('[data-rank-select]'))&&getComputedStyle(document.querySelector('#view')).display==='none'&&!document.querySelector('[data-rank-grip]')"));
     console.log('no no-basis or decline options',await js("!document.querySelector('#panel').innerText.includes('기준 없음')&&!document.querySelector('#panel').innerText.includes('답하지 않음')&&!document.querySelector('input[name=look_at]')"));
     console.log('all dropdowns offer 1–5',await js("[...document.querySelectorAll('[data-rank-select]')].every(s=>[...s.options].map(o=>o.value).join(',')===',1,2,3,4,5')"));
     await js("document.querySelector('#ok').click()");
     if(!await js("Boolean(document.querySelector('[data-rank-select]'))&&document.querySelector('#err').textContent==='답하지 않은 항목이 있어요.'"))throw Error('Unranked items must block next');
     await js("(()=>{for(let i=0;i<5;i++){const select=[...document.querySelectorAll('[data-rank-select]')][i];select.value=String(i+1);select.dispatchEvent(new Event('change',{bubbles:true}));}const first=document.querySelector('[data-rank-select]');first.value='2';first.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#ok').click();})()");
     console.log('duplicate rank warning blocks next',await js("Boolean(document.querySelector('[data-rank-select]'))&&document.querySelector('#err').textContent.includes('같은 순위')&&[...document.querySelectorAll('[data-rank-select]')].filter(s=>s.value==='2').length===2"));
     await js("(()=>{const select=document.querySelector('[data-rank-select]');select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
     console.log('five unique ranks',await js("(()=>{const values=[...document.querySelectorAll('[data-rank-select]')].map(s=>s.value).filter(Boolean);return values.length===5&&new Set(values).size===5;})()"));
     if(!await js("(()=>{const input=document.querySelector('#reasonOther');if(!input)return false;input.value='기타 기준 테스트';input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#surveyBack').click();document.querySelector('#ok').click();return document.querySelector('#reasonOther')?.value==='기타 기준 테스트';})()"))throw Error('Other reason must persist');
     if(count===0)await shot('review-rank-selects');
     await js("document.querySelector('#ok').click()");
     if(++count>25)throw Error('Too many reviews');
   }
   console.log('all review pairs finished',count);
   await shot('review-stages-overall');
   await js("document.querySelector('#surveyBack').click()");
   console.log('back preserves ranks',await js("[...document.querySelectorAll('[data-rank-select]')].filter(s=>s.value).length===5"));
   await js("document.querySelector('#surveyBack').click()");
   console.log('back preserves look-at answer',await js("Boolean(document.querySelector('input[name=look_at]:checked'))&&!document.querySelector('[data-rank-select]')"));
   await js("document.querySelector('#surveyBack').click()");
   console.log('back to preview',await js("Boolean(document.querySelector('#reviewReplay'))&&getComputedStyle(document.querySelector('#view')).display==='block'"));
 }
 if(step==='review-flow'){
   let count=0,water=false;
   while(await js("Boolean(document.querySelector('#reviewReplay'))")){
     console.log('review',count,await js("({title:document.querySelector('#panel h2').textContent,options:[...document.querySelectorAll('.reason-option span')].map(e=>e.textContent),canvas:getComputedStyle(document.querySelector('#view')).display})"));
     if(await js("Boolean([...document.querySelectorAll('.reason-option span')].find(el=>el.textContent==='最大 기울기'||el.textContent==='최대 기울기'))")){water=true;await shot('review-water');}
     console.log('inline animation hidden',await js("getComputedStyle(document.querySelector('#view')).display==='none'"));
     await js("document.querySelector('#reviewReplay').click()");await wait(200);
     console.log('popup animation visible',await js("document.querySelector('.route-replay-dialog').open&&document.querySelector('.route-replay-dialog #view').getBoundingClientRect().height>200"));
     if(count===0)await shot('review-replay-popup');
     await js("document.querySelector('#routeReplayClose').click()");
     console.log('popup closed and inline hidden',await js("!document.querySelector('.route-replay-dialog')&&getComputedStyle(document.querySelector('#view')).display==='none'"));
     await js("document.querySelector('.reason-option').click();document.querySelector('input[name=look_at]').click();document.querySelector('#ok').click()");
     if(++count>25)throw Error('Review did not terminate');
   }
   await shot('review-overall');
   console.log('review sequence finished',{count,water});
   await js("document.querySelector('#surveyBack').click()");
   console.log('review saved on back',await js("document.querySelectorAll('[data-rank-key]').length===1&&Boolean(document.querySelector('input[name=look_at]:checked'))"));
   await js("document.querySelector('#ok').click()");
   console.log('overall has no rankings',await js("!document.querySelector('.reason-ranking')&&Boolean(document.querySelector('input[name=security]'))"));
 }
 if(step==='trust'){
   console.log('ATI visible',await js("document.querySelector('#panel').innerText.includes('technical system')"));
   const checkTrustFit=async()=>{for(const [width,height]of [[390,844],[360,640],[320,568]]){
     await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await wait(100);
     const fit=await js("({noScroll:document.documentElement.scrollHeight<=innerHeight,height:document.documentElement.scrollHeight,nextBottom:document.querySelector('#ok').getBoundingClientRect().bottom})");
     console.log('trust fits',width,height,fit);if(!fit.noScroll)throw Error('Trust screen must fit');
   }};
   await checkTrustFit();
   await js("document.querySelectorAll('.likert').forEach(el=>el.querySelector('input[value=\"4\"]').click());document.querySelector('#ok').click()");await shot('questions-2');
   await checkTrustFit();
   await js("document.querySelector('#back').click()");
   console.log('back preserves',await js("[...document.querySelectorAll('.likert')].every(el=>el.querySelector('input[value=\"4\"]').checked)"));
 }
 if(step==='controls'){
   console.log('next before',await js("document.querySelector('#controlNext').disabled"));
   await call('Input.dispatchMouseEvent',{type:'mousePressed',x:160,y:150,button:'left',clickCount:1});
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:250,y:180,button:'left',buttons:1});
   await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:250,y:180,button:'left',clickCount:1});await wait(150);
   console.log('after rotate',await js("({rotate:document.querySelector('#controlRotate').className,next:document.querySelector('#controlNext').disabled})"));
   await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:180,y:150,deltaX:0,deltaY:-260});await wait(250);
   console.log('after zoom',await js("({zoom:document.querySelector('#controlZoom').className,next:document.querySelector('#controlNext').disabled})"));
   await shot('controls-done');await js("document.querySelector('#controlNext').click()");await shot('practice-after-controls');
 }
 if(step==='task:C4'){
   await js("document.querySelector('#go').click()");await shot('C4-cards');
   await js("document.querySelector('.card').click();document.querySelector('#ok').click()");
   for(let retry=0;retry<40;retry++){await wait(250);if(await js("document.querySelector('#sceneTaskTitle')?.textContent.includes('물컵')"))break;}
   await shot('C4-water-start');
 }
 if(step==='task:C1'){
   await js("document.querySelector('#go').click()");await shot('C1-grid-goals');
   console.log('C1 has four goals and two routes each',await js("fetch('/data/tasks/C1.json',{cache:'no-store'}).then(r=>r.json()).then(d=>d.goals.length===4&&Object.keys(d.segments).length===4&&Object.values(d.segments).every(e=>e.cards.length===2))"));
   const points=await js("(async()=>{const T=await import('/node_modules/three/build/three.module.js'),d=await fetch('/data/tasks/C1.json',{cache:'no-store'}).then(r=>r.json()),r=document.querySelector('#view canvas').getBoundingClientRect(),v=d.views.goalSelection,vec=([x,y,z])=>new T.Vector3(x,z,-y),c=new T.PerspectiveCamera(45,r.width/r.height,.05,20);c.position.copy(vec(v.pos));c.lookAt(vec(v.target));c.zoom=Math.min(1,(r.width/r.height)/1.5)*(v.zoom||1);c.updateProjectionMatrix();c.updateMatrixWorld();return d.goals.map(g=>{const center=[0,1].map(k=>d.goals.reduce((s,item)=>s+item.pos[k],0)/d.goals.length);const p=vec([center[0]+(g.pos[0]-center[0])*2.4,center[1]+(g.pos[1]-center[1])*2.4,.065]).project(c);return {name:g.name.ko,x:r.left+(p.x+1)/2*r.width,y:r.top+(1-p.y)/2*r.height};});})()");
   for(const point of points){
     await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
     await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
     if(!await js(`document.querySelector('#picked').textContent.includes('${point.name}')`))throw Error('Goal tap failed '+point.name);
   }
   console.log('All four goals individually selectable true');
 }
 if(step==='survey'){
   console.log('no destination question',await js("!document.querySelector('input[name=order_reason]')"));
   console.log('ranking max four',await js("(()=>{const keys=[...document.querySelectorAll('.reason-option')].slice(0,5).map(b=>b.dataset.reason);for(const key of keys) [...document.querySelectorAll('.reason-option')].find(b=>b.dataset.reason===key).click();return document.querySelectorAll('.reason-ranking li').length===4&&!!document.querySelector('#rankLimit').textContent;})()"));
   await shot('survey-ranking');
   const drag=await js("(()=>{const rows=[...document.querySelectorAll('[data-rank-key]')],grip=rows[3].querySelector('[data-rank-grip]').getBoundingClientRect(),first=rows[0].getBoundingClientRect();return {x:grip.x+grip.width/2,y:grip.y+grip.height/2,end:first.top+5,key:rows[3].dataset.rankKey};})()");
   await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
   await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:drag.x,y:drag.y}]});
   for(let i=1;i<=12;i++){await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:drag.x,y:drag.y+(drag.end-drag.y)*i/12}]});await wait(20);}
   await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait(150);
   console.log('touch drag reordered',await js(`document.querySelector('[data-rank-key]').dataset.rankKey===${JSON.stringify(drag.key)}`));
   await shot('survey-ranking-dragged');
   await js("document.querySelector('input[name=look_at]').click();document.querySelector('#ok').click()");
   await shot('survey-page-2');
   await js("document.querySelector('input[name=security][value=\"4\"]').click();document.querySelector('#free').value='test draft';document.querySelector('#free').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#surveyBack').click()");
   console.log('survey back retained',await js("document.querySelectorAll('.reason-ranking li').length===4&&Boolean(document.querySelector('input[name=look_at]:checked'))"));
   await js("document.querySelector('#ok').click()");
   console.log('survey rating/text retained',await js("document.querySelector('input[name=security][value=\"4\"]').checked&&document.querySelector('#free').value==='test draft'"));
 }
}
console.log('exceptions',errors);ws.close();
