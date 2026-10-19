import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { routesFor, pathStats, rng, shuffled, VERSION, distance } from "../public/pilot/core.js";
test("seeded routes are repeatable, continuous and collision free across public and hidden segments",()=>{
 const targets=[[690,85],[690,220],[690,355]],pairs=[[[100,220],[285,220]],[[285,175],[480,265]],[[480,265],[690,220]]];
 for(const t of targets){const a=[285,220+(t[1]-220)*.26],b=[480,220+(t[1]-220)*.68];pairs.push([[100,220],a],[a,b]);}
 for(let seed=0;seed<100;seed++)for(const [start,end] of pairs){
  const a=routesFor(start,end,seed),b=routesFor(start,end,seed);
  assert.deepEqual(a,b);assert.equal(a.routes.length,3);
  assert.equal(new Set(a.routes.map(x=>x.id)).size,3);assert.equal(new Set(a.routes.map(x=>JSON.stringify(x.points.at(-1)))).size,3);
  for(const route of a.routes){assert.deepEqual(route.points[0],start);assert.ok(distance(route.points.at(-1),end)<90);assert.ok(route.clearance>0);assert.ok(route.energy>0);assert.ok(route.time>0);for(const [x,y] of route.points){assert.ok(x>0&&x<800&&y>0&&y<440)}}
 }
});
test("clearance uses robot radius and exact projection",()=>{
 const s=pathStats([[0,0],[100,0]],10,[{x:50,y:30,r:10}]);
 assert.equal(s.clearance,11);assert.equal(s.time,10);assert.equal(s.turn,0);
 assert.ok(pathStats([[0,0],[50,50],[100,0]],10,[{x:200,y:200,r:10}]).turn>0);
});
test("randomized assignments are stable permutations",()=>{
 const a=shuffled(["fast","space","energy","smooth"],rng(12));
 assert.deepEqual(a,shuffled(["fast","space","energy","smooth"],rng(12)));
 assert.deepEqual([...a].sort(),["energy","fast","smooth","space"]);
});
function harness(){
 let clock=0;const els=new Map(),handlers=new Map(),stored=new Map();
 const el=key=>{if(!els.has(key))els.set(key,{innerHTML:"",textContent:"",style:{},disabled:false,hidden:false,checked:true,focus(){},getBoundingClientRect(){return {left:0,top:0,width:1000,height:600}},setAttribute(){},insertAdjacentHTML(where,s){this.innerHTML+=s},getTotalLength(){return 100},getPointAtLength(v){return{x:v,y:220}},classList:{toggle(){}},click(){}});return els.get(key)};
 const document={hidden:false,querySelector:s=>s==="#storageWarning"?null:el(s),querySelectorAll:()=>[],createElement:()=>el("link"),addEventListener:(type,fn)=>handlers.set(type,fn)};
 const context=vm.createContext({document,innerWidth:1280,innerHeight:800,performance:{now:()=>clock},crypto:{getRandomValues:a=>(a[0]=231,a),randomUUID:()=>"test-session"},localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)},confirm:()=>true,alert:()=>{},Blob,URL:{createObjectURL:()=>"blob:test",revokeObjectURL(){}},setTimeout:()=>{},requestAnimationFrame:fn=>{clock+=1000;fn(clock)},FormData:class{*[Symbol.iterator](){yield ["test","value"]}},console});
 const core=readFileSync(new URL("../public/pilot/core.js",import.meta.url),"utf8").replace(/export \{[^}]+\};?/g,"");
 const app=readFileSync(new URL("../public/pilot/app.js",import.meta.url),"utf8").replace(/import \{[^}]+\} from "\.\/core\.js";/,"");
 vm.runInContext(core+"\n"+app,context);
 return {context,els,stored,run:code=>vm.runInContext(code,context),advance:n=>{clock+=n}};
}
test("complete session: training, all missions, hidden wrong arrival, review and export",async()=>{
 const h=harness();
 h.run('S.consent={at:"test"};S.stage="training";render();choose(0)');
 await h.run("commit()");assert.equal(h.run("S.stage"),"trainingCheck");
 h.run('S.trainingDone=true;S.stage="intro";render()');
 for(let round=0;round<6;round++){
  h.run('S.stage="game";render()');
  while(h.run('S.stage==="game"')){
   if(h.run('scene.hidden&&S.turn===2&&S.anticipated===null')){
    assert.equal(h.els.get(".game-layout").style.display,"none");
    h.run('S.anticipated={response:S.goal};render()');
   }
   if(h.run("scene.final&&S.visited.length===0")){
    h.run("choose(scene.routes.findIndex(r=>r.target!==S.goal))");await h.run("commit()");
    assert.equal(h.run("S.visited.length"),1);assert.equal(h.run("S.stage"),"game");
   }
   h.run("choose(scene.final?scene.routes.findIndex(r=>r.target===S.goal):Math.max(0,scene.routes.findIndex(r=>r.reachesGoal)))");
   h.advance(1200);await h.run("commit()");
  }
  assert.equal(h.run("S.stage"),"difficulty");h.run("nextRound(2)");
 }
 assert.equal(h.run("S.stage"),"review");
 assert.equal(h.run("S.choices.filter(x=>!x.training).length"),19);
 assert.equal(h.run("S.is_test&&S.is_pilot"),true);
 for(let i=0;i<3;i++)h.run('S.reviews.push({choiceIndex:S.reviewIds[S.reviewIndex]});S.reviewIndex++;if(S.reviewIndex<3)render()');
 h.run('S.stage="feedback";render();S.stage="done";render();download()');
 const data=JSON.parse(h.stored.get("route-lab-pilot-v2"));
 assert.equal(data.stage,"done");assert.equal(data.version,VERSION);assert.equal(data.reviews.length,3);
 assert.ok(data.choices.every(x=>x.candidates.length>=2&&x.decisionMs>=0));
});
test("active decision time excludes preview animation and hidden-tab time",async()=>{
 const h=harness();h.run('S.stage="game";render();choose(0)');
 h.advance(600);await h.run("preview()");
 h.advance(400);h.run("pauseDecision();document.hidden=true");h.advance(5000);h.run("document.hidden=false;resumeDecision()");
 h.advance(500);await h.run("commit()");
 assert.equal(h.run("S.choices[0].decisionMs"),1500);
 assert.ok(h.run("S.choices[0].elapsedMs")>6500);
});
test("local storage failure does not prevent rendering or export",()=>{
 const h=harness();h.run('localStorage.setItem=()=>{throw Error("disabled")};render();download()');
 assert.equal(h.run("S.storageAvailable"),false);
});
test("static page references only local assets",()=>{
 const html=readFileSync(new URL("../public/pilot/index.html",import.meta.url),"utf8");
 assert.match(html,/lang="ko"/);assert.match(html,/\.\/style\.css/);assert.match(html,/\.\/app\.js/);
 assert.doesNotMatch(html,/<script[^>]+src="https?:/);
});

test("choosing a branch changes the next scene origin; only arrival completes public mission",async()=>{
 const h=harness();h.run('S.stage="game";render();choose(0)');
 const endpoint=h.run("JSON.stringify(scene.routes[0].points.at(-1))");
 await h.run("commit()");
 assert.equal(h.run("JSON.stringify(scene.start)"),endpoint);
 h.run('S.turn=2;render();choose(scene.routes.findIndex(r=>!r.reachesGoal))');
 await h.run("commit()");
 assert.equal(h.run("S.stage"),"game");
 h.run("choose(scene.routes.findIndex(r=>r.reachesGoal))");await h.run("commit()");
 assert.equal(h.run("S.stage"),"difficulty");
});
test("map routes expose keyboard targets and no separate candidate cards",()=>{
 const h=harness();h.run('S.stage="game";render()');
 const html=h.els.get("#app").innerHTML;
 assert.match(html,/class="route-hit"/);assert.match(html,/tabindex="0"/);
 assert.match(html,/role="tooltip"/);assert.doesNotMatch(html,/class="route-card"/);
});
