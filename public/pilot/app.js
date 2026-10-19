
import { VERSION, missions, rng, shuffled, distance, pathStats, routesFor, pathD } from "./core.js";
const KEY="route-lab-pilot-v1";
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const labels=["A","B","C"],colors=["#397bdb","#c26738","#7a60ba"];
let S=null,choice=null,busy=false,token=0,openedAt=performance.now(),scene=null,notice="";
let decisionActive=0,decisionSince=null;
function pauseDecision(){if(decisionSince!==null){decisionActive+=performance.now()-decisionSince;decisionSince=null;}}
function resumeDecision(){if(!document.hidden&&!busy&&scene&&(S.stage==="game"||S.stage==="training")&&!(scene.hidden&&S.turn===2&&S.anticipated===null)&&decisionSince===null)decisionSince=performance.now();}
function newSession(){
 const seed=crypto.getRandomValues(new Uint32Array(1))[0],r=rng(seed);
 return {version:VERSION,is_test:true,is_pilot:true,id:(crypto.randomUUID?crypto.randomUUID():"p-"+seed),seed,created:new Date().toISOString(),stage:"welcome",
 order:["basic",...shuffled(["fast","space","energy","smooth"],r),"hidden"],sceneOrder:shuffled([0,1,2,3,4],r),round:0,turn:0,
 position:[100,220],goal:Math.floor(r()*3),visited:[],background:{},choices:[],events:[],difficulty:{},reviews:[],reviewIndex:0,
 anticipated:null,trainingDone:false,viewport:{width:innerWidth,height:innerHeight},storageAvailable:true};
}
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){S.storageAvailable=false;}}
function event(type,data={}){if(!S)return;S.events.push({type,at:new Date().toISOString(),...data});save()}
function clearHost(){pauseDecision();token++;busy=false;choice=null;scene=null;decisionActive=0;decisionSince=null;openedAt=performance.now();$("#app").innerHTML="";}
function header(title,sub=""){
 $("#heading").textContent=title;$("#subheading").textContent=sub;
 let completed=S.choices.filter(x=>!x.training).length;
 $("#progressText").textContent=S.stage==="welcome"?"파일럿 · 6개 임무":S.stage==="done"?"플레이 완료":completed+"회 선택 기록";
 $("#progress").style.width=(S.stage==="done"?100:Math.min(95,completed/20*90))+"%";
 $("#export").hidden=S.stage==="welcome";$("#stop").hidden=S.stage==="welcome"||S.stage==="done";
}
function field(name,label,options,help=""){
 return '<label class="field"><span>'+label+'</span><select name="'+name+'"><option value="">선택하지 않음</option>'+options.map(x=>'<option>'+esc(x)+'</option>').join("")+'</select>'+(help?'<small>'+help+'</small>':"")+'</label>';
}
function button(text,action,cls="primary"){return '<button type="button" class="'+cls+'" data-action="'+action+'">'+text+'</button>'}
function render(){
 clearHost();
 if(S.stage==="welcome")welcome();
 else if(S.stage==="background")background();
 else if(S.stage==="intro")intro();
 else if(S.stage==="training"||S.stage==="game")game();
 else if(S.stage==="trainingCheck")trainingCheck();
 else if(S.stage==="difficulty")difficulty();
 else if(S.stage==="review")review();
 else if(S.stage==="feedback")feedback();
 else if(S.stage==="done")done();
 save();
 if(!S.storageAvailable&&!$("#storageWarning"))$("#app").insertAdjacentHTML("afterbegin",'<div id="storageWarning" class="storage-note">이 브라우저에서 임시 저장을 사용할 수 없습니다. 창을 닫기 전에 응답을 내려받아 주세요.</div>');
}
function welcome(){
 header("로봇의 다음 길을 골라주세요.","같은 로봇, 다른 임무. 당신은 어떤 길을 선택할까요?");
 $("#app").innerHTML='<section class="hero"><div><div class="eyebrow">ROUTE LAB / INTERACTIVE PILOT</div><h2>목적지는 하나.<br>길을 고르는 이유는<br><em>여러 가지.</em></h2><p>세 개의 경로를 비교하고 배송 로봇을 도와주세요. 빠른 배송부터 음료 운반까지, 임무가 달라지면 선택도 달라질까요?</p><div class="chips"><span>약 12–18분 · 예상</span><span>6개의 짧은 임무</span><span>정답 없는 경로 선택</span></div></div><div class="hero-art"><svg viewBox="0 0 400 300" aria-label="세 갈래의 배송 경로"><path d="M45 250 Q80 20 340 55" stroke="#397bdb"/><path d="M45 250 L170 230 L210 100 L340 55" stroke="#c26738"/><path d="M45 250 Q300 280 340 55" stroke="#7a60ba"/><rect x="21" y="223" width="48" height="40" rx="13" fill="#173e48"/><circle cx="35" cy="240" r="4" fill="white"/><circle cx="55" cy="240" r="4" fill="white"/><circle cx="340" cy="55" r="18" fill="#e9b955"/><text x="340" y="61" text-anchor="middle" font-size="17">✓</text></svg></div></section>'+
 '<section class="panel consent"><h3>시작하기 전에</h3><p>이 파일은 연구 설계를 점검하는 <strong>내부 파일럿 시제품</strong>입니다. 이름·연락처를 요청하지 않습니다. 선택과 응답은 이 브라우저에 임시 저장되며, 서버로 전송되지 않습니다. 종료 후 JSON 파일을 직접 내려받아 팀에 전달할 수 있습니다.</p><p>질문은 건너뛸 수 있고 언제든 중단하거나 기록을 지울 수 있습니다. 실제 배터리·안전·액체 물리 실험은 아닙니다. 외부 연구 참여자 모집 전에는 연구 담당자·보관 기간·기관 절차를 반영한 동의 안내가 필요합니다.</p><label class="check"><input type="checkbox" id="consent"> 성인이며 위 내용을 확인했고, 내부 파일럿 체험과 로컬 기록에 동의합니다.</label><div class="actions">'+button("파일럿 시작 →","start")+'</div></section>';
}
function background(){
 header("먼저, 짧게 소개해 주세요.","답하고 싶지 않은 항목은 비워두어도 됩니다.");
 $("#app").innerHTML='<form id="bg" class="panel"><div class="form-grid">'+
 field("education","학업·활동 단계",["학부생","대학원생","직장인 / 연구원","기타"])+
 field("major","전공·활동 분야",["로보틱스 / 컴퓨터 / 전기전자","기타 공학","인문 / 사회","자연 / 생명과학","예술 / 디자인","기타"])+
 field("experience","로봇 관련 경험 중 가장 가까운 것",["경험 없음","수업·강의에서 접함","직접 사용·조작","개발·연구·업무 수행"])+
 field("duration","관련 경험 기간",["경험 없음","6개월 미만","6개월–2년 미만","2년 이상"])+
 field("frequency","실제 로봇 사용 빈도",["사용한 적 없음","연 몇 회 이하","월 몇 회","주 1회 이상"])+
 field("knowledge","로봇 이동에 대한 본인의 이해",["1 · 거의 모름","2","3 · 보통","4","5 · 매우 잘 앎"])+
 field("games","경로 계획·퍼즐·전략 게임 경험",["거의 없음","가끔","자주"])+
 field("expectation","화면의 로봇이 선택한 경로를 정확히 실행할 것이라는 기대",["1 · 매우 낮음","2","3","4","5 · 매우 높음"],"정식 신뢰 척도가 아닌 파일럿용 기대 질문입니다.")+
 field("fatigue","지금 느끼는 피로",["1 · 전혀 피곤하지 않음","2","3","4","5 · 매우 피곤함"])+
 '</div><div class="actions">'+button("연습 시작 →","bg-next")+'</div></form>';
}
function intro(){
 const m=missions[S.order[S.round]];
 header("임무 "+(S.round+1)+" / 6",m.tag);
 $("#app").innerHTML='<section class="panel intro"><div class="mission-number">'+m.icon+'</div><div class="eyebrow">DELIVERY BRIEF</div><h2>'+m.name+'</h2><p class="brief">'+m.brief+'</p><p class="muted">'+m.note+'</p><div class="callout">'+(S.order[S.round]==="hidden"?'A·B·C를 모두 방문하는 것이 목표가 아닙니다. 후보를 보고 추론해 주세요. 마지막 구간 전 예상 목적지를 한 번 묻습니다.':'세 번의 경로 선택으로 배송을 마칩니다. 후보를 미리 보고 선택을 확정하세요.')+'</div><div class="actions">'+button("준비됐어요 · 시작","mission-start")+'</div><small>필요하면 지금 잠시 쉬어도 좋아요. 결정 시간은 다음 화면부터 기록됩니다.</small></section>';
}
function getScene(){
 let training=S.stage==="training",mission=training?"basic":S.order[S.round],seed=S.seed+(S.round+1)*181+S.turn*43;
 let start=training?[100,220]:S.position,hidden=mission==="hidden",target=[690,220],end;
 const dests=[[690,85],[690,220],[690,355]];
 if(hidden){
  target=dests[S.goal];
  if(S.turn<2){end=S.turn===0?[285,220+(target[1]-220)*.26]:[480,220+(target[1]-220)*.68];}
  else{
   let routes=labels.map((label,i)=>({id:"dest"+i,points:[start,dests[i]],speed:40,target:i,...pathStats([start,dests[i]],40,[])})).filter(x=>!S.visited.includes(x.target));
   return {mission,training,start,target:null,dests,hidden:true,final:true,obstacles:[],routes:shuffled(routes,rng(seed)),sceneId:"hidden-final-"+S.visited.length};
  }
 }else{
  const map=S.sceneOrder[S.round]??0;
  const ys=[[220,220,220],[175,265,220],[270,175,220],[180,185,220],[265,265,220]][map];
  end=[[285,ys[0]],[480,ys[1]],[690,ys[2]]][training?0:S.turn];
 }
 let result=routesFor(start,end,seed);
 return {...result,mission,training,start,target:hidden?null:target,dests:hidden?dests:null,hidden,final:false,sceneId:(training?"practice":mission)+"-"+S.turn+"-"+seed};
}
function svgMap(sc,selected=null,markSelected=true){
 let dest=sc.hidden?sc.dests:[[690,220]];
 return '<svg class="map" viewBox="0 0 800 440" role="img" aria-label="로봇 경로 후보 지도"><defs><pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M 28 0 L 0 0 0 28" fill="none" stroke="#dce6e5" stroke-width=".7"/></pattern></defs><rect width="800" height="440" rx="18" fill="#f1f6f4"/><rect x="18" y="18" width="764" height="404" rx="12" fill="url(#grid)"/>'+
 dest.map((p,i)=>'<g><circle cx="'+p[0]+'" cy="'+p[1]+'" r="24" fill="#fff3d4" stroke="#c6a45a" stroke-width="2"/><text x="'+p[0]+'" y="'+(p[1]+5)+'" text-anchor="middle" fill="#765d29" font-size="15" font-weight="700">'+(sc.hidden?labels[i]:"도착")+'</text>'+(sc.hidden&&S.visited.includes(i)?'<text x="'+p[0]+'" y="'+(p[1]+42)+'" text-anchor="middle" fill="#9a6557" font-size="12">목적지 아님</text>':"")+'</g>').join("")+
 sc.obstacles.map(o=>'<g><circle cx="'+o.x+'" cy="'+o.y+'" r="'+o.r+'" fill="#8c9c9b"/><text x="'+o.x+'" y="'+(o.y+o.r+22)+'" text-anchor="middle" font-size="12" fill="#586c70">장애물</text></g>').join("")+
 sc.routes.map((r,i)=>'<path id="path-'+i+'" d="'+pathD(r.points)+'" fill="none" stroke="'+colors[i]+'" stroke-width="'+(selected===i?6:3)+'" opacity="'+(selected===null||selected===i?1:.3)+'" stroke-linejoin="round" stroke-linecap="round"/><text x="'+r.points[Math.min(1,r.points.length-1)][0]+'" y="'+(r.points[Math.min(1,r.points.length-1)][1]-13-i*4)+'" fill="'+colors[i]+'" font-size="14" font-weight="800">'+(sc.final?"후보 "+(i+1):"경로 "+(i+1))+'</text>').join("")+
 '<g id="robot" transform="translate('+sc.start.join(" ")+')"><circle r="21" fill="#fff" opacity=".8"/><rect x="-15" y="-13" width="30" height="26" rx="8" fill="#173e48"/><circle cx="-6" cy="-3" r="3" fill="#baf4df"/><circle cx="6" cy="-3" r="3" fill="#baf4df"/><path d="M-5 6 L5 6" stroke="#baf4df" stroke-width="2"/></g></svg>';
}
function game(){
 scene=getScene();
 const m=missions[scene.mission],training=scene.training;
 header(training?"먼저 한 번 연습해 볼까요?":m.name,training?"후보를 선택하면 강조됩니다. 미리 본 뒤 ‘이 경로로 이동’을 눌러주세요.":m.brief);
 let totals=S.choices.filter(x=>!x.training&&x.round===S.round).reduce((a,x)=>({time:a.time+x.selected.time,energy:a.energy+x.selected.energy}),{time:0,energy:0});
 $("#app").innerHTML='<div class="game-layout"><section class="map-panel"><div class="map-top"><span class="badge">'+(training?"PRACTICE":scene.hidden?"목적지 비공개":"목적지 공개")+'</span><span>'+(training?"연습 1회":scene.final?"마지막 경로 선택":(S.turn+1)+" / 3 구간")+'</span></div><div id="mapbox">'+svgMap(scene)+'</div><div class="map-bottom"><span>누적 모의 이동 <b>'+totals.time.toFixed(1)+'초</b></span><span>누적 에너지 <b>'+totals.energy.toFixed(1)+'</b></span><span>애니메이션 8배속</span></div></section><aside><div class="eyebrow">CHOOSE YOUR ROUTE</div><h3>어떤 길로 갈까요?</h3><div class="route-list">'+scene.routes.map((r,i)=>'<button class="route-card" data-route="'+i+'" aria-pressed="false"><span class="route-title"><i style="background:'+colors[i]+'"></i>경로 '+(i+1)+'<span class="select-dot"></span></span><span class="metrics"><span><small>이동 시간</small><b>'+r.time+'<em>초</em></b></span><span><small>여유 거리</small><b>'+(scene.obstacles.length?r.clearance:"—")+'<em>'+(scene.obstacles.length?"지도단위":"")+'</em></b></span><span><small>모의 에너지</small><b>'+r.energy+'</b></span></span><span class="turns">방향 전환량 '+r.turn+'° · 낮을수록 적게 꺾임</span></button>').join("")+'</div><div class="route-actions">'+button("움직임 미리보기","preview","secondary") +button("이 경로로 이동 →","commit")+'</div><p id="status" class="status" role="status" aria-live="polite">'+esc(notice||"경로를 선택해 주세요. 선택 후에도 바꿀 수 있습니다.")+'</p></aside></div><div class="footnote">시간·여유 거리·에너지는 현재 짧은 구간의 값입니다. 모의 에너지는 거리·속도·방향 전환으로 계산하며 실제 배터리 단위가 아닙니다. 여유 거리는 도식화한 장애물 기준입니다.</div>';
 notice="";$("#app [data-action=preview]").disabled=true;$("#app [data-action=commit]").disabled=true;
 if(scene.hidden&&S.turn===2&&S.anticipated===null){
  $("#app").insertAdjacentHTML("afterbegin",'<section class="panel guess"><b>마지막 경로를 보기 전에 떠오른 목적지는?</b><p>현재 지도는 그대로 보입니다. 가장 가능성 높은 곳을 선택해 주세요. 정답은 알려주지 않습니다.</p><div class="actions">'+["A","B","C","아직 모르겠음","답하지 않음"].map((x,i)=>'<button data-guess="'+i+'" class="secondary">'+x+'</button>').join("")+'</div></section>');
  // Final candidate cards are withheld until the one-time guess is recorded.
  $(".game-layout").style.display="none";
 $(".guess").insertAdjacentHTML("afterbegin",svgMap({...scene,routes:[]}));
 }
 resumeDecision();
}
function choose(i){if(busy)return;choice=i;event("candidate_selected",{round:S.round,turn:S.turn,candidate:scene.routes[i].id,training:scene.training});
 $("#mapbox").innerHTML=svgMap(scene,i);
 document.querySelectorAll(".route-card").forEach((b,j)=>{b.classList.toggle("selected",i===j);b.setAttribute("aria-pressed",String(i===j))});
 $("#app [data-action=preview]").disabled=false;$("#app [data-action=commit]").disabled=false;
 $("#status").textContent="경로 "+" "+(i+1)+" 선택됨 · 미리 보거나 이동을 확정하세요.";
}
async function animateRoute(i){
 busy=true;let myToken=++token;
 $("#app [data-action=preview]").disabled=true;$("#app [data-action=commit]").disabled=true;
 const path=$("#path-"+i),robot=$("#robot"),len=path.getTotalLength(),duration=scene.routes[i].time/8*1000,start=performance.now();
 await new Promise(resolve=>{
 function frame(now){if(myToken!==token){resolve();return}
  let t=Math.min(1,(now-start)/duration),p=path.getPointAtLength(len*t);robot.setAttribute("transform","translate("+p.x+" "+p.y+")");
  if(t<1)requestAnimationFrame(frame);else resolve();
 }requestAnimationFrame(frame);
 });
 if(myToken!==token)return false;
 busy=false;return true;
}
async function preview(){
 if(choice===null||busy)return;
 pauseDecision();
 event("preview_start",{round:S.round,turn:S.turn,candidate:scene.routes[choice].id});
 $("#status").textContent="8배속 미리보기 중…";
 if(!await animateRoute(choice))return;
 event("preview_end",{round:S.round,turn:S.turn,candidate:scene.routes[choice].id});resumeDecision();
 $("#mapbox").innerHTML=svgMap(scene,choice);$("#app [data-action=preview]").disabled=false;$("#app [data-action=commit]").disabled=false;
 $("#status").textContent="미리보기가 끝났습니다. 다른 경로도 확인할 수 있어요.";
}
async function commit(){
 if(choice===null||busy)return;
 pauseDecision();
 const chosen=scene.routes[choice],snapshot=JSON.parse(JSON.stringify(scene)),index=choice,decisionMs=decisionActive,elapsedMs=performance.now()-openedAt;
 $("#status").textContent="선택한 경로로 이동 중…";
 if(!await animateRoute(index))return;
 S.choices.push({round:S.round,turn:S.turn,mission:scene.mission,training:scene.training,scene:snapshot,candidates:snapshot.routes,selected:chosen,displayPosition:index,decisionMs,elapsedMs,at:new Date().toISOString()});
 if(scene.training){S.stage="trainingCheck";render();return}
 S.position=chosen.points[chosen.points.length-1].slice();
 if(scene.hidden&&scene.final){
  if(chosen.target===S.goal){S.stage="difficulty";notice="목적지 "+labels[S.goal]+"에 도착했습니다!";render()}
  else{S.visited.push(chosen.target);notice="여기는 로봇의 실제 목적지가 아닙니다. 남은 후보에서 다시 선택해 주세요.";render()}
 }else{S.turn++;if(S.turn>=3){S.stage="difficulty";notice="배송을 완료했습니다.";render()}else render()}
}
function trainingCheck(){
 header("연습 완료","세 숫자의 의미를 확인하고 시작해요.");
 $("#app").innerHTML='<section class="panel intro"><h2>여유 거리가 크다는 것은?</h2><p>지도에서 로봇과 장애물 사이의 최소 거리를 뜻합니다.</p><div class="stack">'+button("장애물에서 더 멀리 떨어져 이동한다","check-ok")+button("목적지까지 남은 거리가 길다","check-no","secondary")+'</div><p id="checkMessage" role="status"></p></section>';
}
function difficulty(){
 header("임무 완료",missions[S.order[S.round]].name);
 $("#app").innerHTML='<section class="panel intro"><div class="success-icon">✓</div><h2>'+esc(notice||"배송을 마쳤어요.")+'</h2><p>이번 판에서 경로를 선택하기가 얼마나 어려웠나요?</p><div class="scale">'+["1 · 매우 쉬움","2","3","4","5 · 매우 어려움"].map((x,i)=>'<button class="secondary" data-difficulty="'+(i+1)+'">'+x+'</button>').join("")+'</div><div class="actions">'+button("답하지 않고 계속","difficulty-skip","text-button")+'</div><p class="muted">다음 화면에서 쉬어가도 됩니다.</p></section>';
 notice="";
}
function nextRound(value){
 S.difficulty[S.order[S.round]]=value;S.round++;S.turn=0;S.position=[100,220];S.visited=[];
 if(S.round>=S.order.length){S.stage="review";S.reviewIndex=0;S.reviewIds=[S.choices.findIndex(x=>!x.training&&x.mission==="basic"),S.choices.findIndex(x=>!x.training&&x.mission===S.order[1]),S.choices.findIndex(x=>!x.training&&x.mission==="hidden")]}
 else S.stage="intro";render();
}
function review(){
 const c=S.choices[S.reviewIds[S.reviewIndex]];
 header("잠깐, 그 선택을 돌아볼까요?",(S.reviewIndex+1)+" / 3 장면 · "+missions[c.mission].name);
 $("#app").innerHTML='<section class="panel"><p>당시 선택한 것은 <strong>경로 '+(c.displayPosition+1)+'</strong>입니다. 기억이 나지 않으면 넘어가도 좋아요.</p><div class="review-map">'+svgMap(c.scene,c.displayPosition)+'</div><form id="reviewForm"><div class="form-grid">'+c.candidates.map((r,i)=>field("ease"+i,"경로 "+(i+1)+"의 움직임을 예상하기 쉬웠나요?",["1 · 매우 어려움","2","3","4","5 · 매우 쉬움","기억나지 않음"])).join("")+
 field("reason","가장 큰 선택 이유",["이동 시간","장애물 여유 거리","에너지","부드러운 움직임","목적지를 향하는 방향","움직임을 예상하기 쉬움","임무 안내를 따름","기타","기억나지 않음"])+
 field("again","다시 선택해도 같은 경로를 고르겠나요?",["예","아니요","모르겠음"])+
 (S.reviewIndex===2?field("cue","목적지를 예상할 때 본 단서",["후보들의 공통 진행 방향","목적지와의 거리","경로 모양","특별한 단서 없이 추측","기타","기억나지 않음"]):"")+
 '</div>'+(S.reviewIndex===0?'<label class="field"><span>목록에 없는 이유나 떠오른 생각이 있나요? · 선택</span><textarea name="other" maxlength="600" placeholder="짧게 적어도 괜찮아요."></textarea></label>':"")+'<div class="actions">'+button("다음 →","review-next")+'</div></form></section>';
}
function feedback(){
 header("마지막으로, 게임은 어땠나요?","파일럿 개선을 위한 짧은 질문입니다.");
 $("#app").innerHTML='<form id="feedbackForm" class="panel"><div class="form-grid">'+field("instruction","안내와 조작을 이해하기 쉬웠나요?",["1 · 매우 어려움","2","3","4","5 · 매우 쉬움"])+field("burden","전체적으로 얼마나 부담스러웠나요?",["1 · 전혀 부담 없음","2","3","4","5 · 매우 부담"])+field("interruption","진행 중 방해나 기술 문제가 있었나요?",["없음","주변 방해 / 자리 비움","화면 / 재생 오류","둘 다"])+field("expectationAfter","이 로봇이 선택한 경로를 정확히 실행할 것이라는 기대",["1 · 매우 낮음","2","3","4","5 · 매우 높음"])+'</div><label class="field"><span>헷갈리거나 바꾸고 싶은 부분 · 선택</span><textarea name="comments" maxlength="1200" placeholder="규칙, 화면, 후보, 길이 등 무엇이든"></textarea></label><div class="actions">'+button("파일럿 마치기 →","finish")+'</div></form>';
}
function done(){
 header("플레이를 마쳤어요. 고맙습니다.","응답은 아직 연구팀에 전송되지 않았습니다.");
 const n=S.choices.filter(x=>!x.training).length;
 $("#app").innerHTML='<section class="panel intro"><div class="success-icon">✓</div><h2>당신의 선택 '+n+'개를 기록했어요.</h2><p>이 기록은 성격 유형이나 능력 점수가 아닙니다.<br>설정에 따른 선택과 화면의 이해도를 살펴보는 자료입니다.</p><div class="callout">아래 버튼으로 응답 파일을 내려받은 뒤 연구팀에 직접 전달하세요. 자동 업로드는 없습니다. 파일에는 선택 경로, 설문 응답, 시각과 기기 화면 크기가 포함됩니다.</div><div class="actions">'+button("응답 JSON 내려받기","download")+button("처음부터 새로 하기","restart","secondary")+'</div><p class="muted">현재 기록은 이 브라우저에 남아 있습니다. 상단의 ‘기록 지우기’로 삭제할 수 있습니다.</p></section>';
}
function download(){
 const data={...S,exportedAt:new Date().toISOString(),complete:S.stage==="done",model:{energy:"length/40*(0.7+speed^2/4000)+angleRadians*0.7",time:"length/speed",clearance:"exact line-segment distance to circle boundary minus robot radius",animationSpeed:8,hiddenCue:"first two route endpoints biased toward preassigned target",limitations:["not validated energy/physics/trust scale","non-optimized stimuli","fixed basic-first hidden-last","self-selected motion and retrospective ratings are not standard legibility test"]}};
 const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="route-pilot-"+S.id.slice(0,8)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b)return;
 if(b.dataset.route!==undefined){choose(+b.dataset.route);return}
 if(b.dataset.guess!==undefined){S.anticipated={response:+b.dataset.guess,at:new Date().toISOString()};event("goal_guess",S.anticipated);render();return}
 if(b.dataset.difficulty!==undefined){nextRound(+b.dataset.difficulty);return}
 const a=b.dataset.action;
 if(a==="start"){if(!$("#consent").checked){$("#consent").focus();alert("시작하려면 안내 확인과 동의가 필요합니다.");return}S.consent={at:new Date().toISOString(),scope:"internal prototype; local storage; voluntary download"};S.stage="background";render()}
 if(a==="bg-next"){S.background=Object.fromEntries(new FormData($("#bg")));S.stage="training";render()}
 if(a==="mission-start"){S.stage="game";render()}
 if(a==="preview")await preview();
 if(a==="commit")await commit();
 if(a==="check-ok"){S.trainingDone=true;S.stage="intro";event("training_comprehension",{correct:true});render()}
 if(a==="check-no"){event("training_comprehension",{correct:false});$("#checkMessage").textContent="여유 거리는 목적지까지의 거리가 아니라 장애물과 떨어진 거리입니다. 첫 번째 답을 선택해 주세요.";}
 if(a==="difficulty-skip")nextRound(null);
 if(a==="review-next"){S.reviews.push({choiceIndex:S.reviewIds[S.reviewIndex],...Object.fromEntries(new FormData($("#reviewForm")))});S.reviewIndex++;if(S.reviewIndex>=3)S.stage="feedback";render()}
 if(a==="finish"){S.feedback=Object.fromEntries(new FormData($("#feedbackForm")));S.finishedAt=new Date().toISOString();S.stage="done";render()}
 if(a==="download")download();
 if(a==="restart"){if(confirm("현재 브라우저 기록을 지우고 새로 시작할까요? 필요한 응답은 먼저 내려받으세요.")){S=newSession();render()}}
 if(a==="stop"){if(confirm("진행을 중단할까요? 현재까지 기록을 내려받을 수 있고, 브라우저를 다시 열면 이어갈 수 있습니다.")){download();notice="중단했습니다. 이어하려면 아래 버튼을 누르세요.";pauseDecision();token++;busy=false;$("#app").innerHTML='<section class="panel intro"><h2>잠시 멈췄어요.</h2><p>기록은 로컬에 저장되었습니다.</p>'+button("이어서 진행","resume")+'</section>';save()}}
 if(a==="resume")render();
 if(a==="erase"){if(confirm("이 브라우저에 저장된 파일럿 기록을 모두 지울까요? 이미 내려받은 파일은 별도로 삭제해야 합니다.")){try{localStorage.removeItem(KEY)}catch(e){}S=newSession();render()}}
});
document.addEventListener("visibilitychange",()=>{if(document.hidden)pauseDecision();else resumeDecision();if(S.consent)event("visibility",{hidden:document.hidden});});
document.addEventListener("submit",e=>e.preventDefault());
try{let old=JSON.parse(localStorage.getItem(KEY)||"null");if(old&&old.version===VERSION&&confirm("이 브라우저의 이전 파일럿 기록을 이어서 열까요? 취소하면 새로 시작합니다."))S=old}catch(e){}
if(!S)S=newSession();
render();
