const VERSION="pilot-0.2.0";
const missions={
 basic:{name:"기본 배송",tag:"첫 번째 임무",icon:"01",brief:"로봇이 표시된 목적지에 도착하도록 경로를 선택해 주세요.",note:"경로마다 장단점이 있습니다. 선택에 정답은 없습니다."},
 fast:{name:"기다리는 고객",tag:"시간",icon:"02",brief:"고객이 기다리고 있습니다. 가능한 한 빨리 도착하도록 도와주세요.",note:"시간은 경로 길이와 이동 속도로 계산합니다."},
 space:{name:"여유 있는 이동",tag:"장애물 거리",icon:"03",brief:"로봇이 장애물에 바짝 붙지 않도록 경로를 선택해 주세요.",note:"여유 거리는 로봇 외곽과 장애물 사이의 최소 거리입니다."},
 energy:{name:"충전 전 마지막 배송",tag:"모의 에너지",icon:"04",brief:"배송 후에도 배터리를 남겨야 합니다. 에너지를 아끼며 이동해 주세요.",note:"에너지는 거리·속도·회전을 반영한 게임용 비용입니다. 실제 배터리 측정값이 아닙니다."},
 smooth:{name:"음료 운반",tag:"부드러운 움직임",icon:"05",brief:"뚜껑 없는 음료를 운반합니다. 급하게 꺾이는 움직임이 적은 경로를 선택해 주세요.",note:"이 시제품은 경로의 방향 전환을 비교합니다. 실제 액체나 급정지는 시뮬레이션하지 않습니다."},
 hidden:{name:"어디로 가려는 걸까요?",tag:"목적지 예상",icon:"06",brief:"로봇은 A·B·C 중 한 곳으로 가려고 합니다. 경로 후보를 보고 목적지를 예상하며, 그곳에 도착하도록 도와주세요.",note:"후보들의 진행 방향이 단서가 됩니다. 로봇이 제안한 후보도 틀릴 수 있습니다."}
};
function rng(seed){let a=seed>>>0;return function(){a+=0x6D2B79F5;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296}}
function shuffled(a,r){a=a.slice();for(let i=a.length-1;i>0;i--){let j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function distance(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1])}
function pathStats(points,speed,obs){
 let len=0,angle=0,min=Infinity;
 for(let i=1;i<points.length;i++){
  let a=points[i-1],b=points[i],d=distance(a,b);len+=d;
  obs.forEach(o=>{const den=d*d;const t=den?Math.max(0,Math.min(1,((o.x-a[0])*(b[0]-a[0])+(o.y-a[1])*(b[1]-a[1]))/den)):0;const x=a[0]+t*(b[0]-a[0]),y=a[1]+t*(b[1]-a[1]);min=Math.min(min,Math.hypot(x-o.x,y-o.y)-o.r-9)});
  if(i>1){let c=points[i-2],u=[a[0]-c[0],a[1]-c[1]],v=[b[0]-a[0],b[1]-a[1]];
   let n=Math.hypot(...u)*Math.hypot(...v);if(n>0)angle+=Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/n)));}
 }
 return {length:+len.toFixed(1),time:+(len/speed).toFixed(1),clearance:+Math.max(0,min).toFixed(1),turn:+(angle*180/Math.PI).toFixed(0),
 energy:+(len/40*(0.7+speed*speed/4000)+angle*0.7).toFixed(1)};
}

function routesFor(start,end,seed,finish=false){
 const r=rng(seed),d=distance(start,end);
 const obstacles=d>110?[{x:(start[0]+end[0])/2,y:(start[1]+end[1])/2,r:10}]:[];
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 const endpoints=finish?[end,[650,120],[650,320]]:[[end[0]-20,clamp(end[1]-65,55,385)],[end[0]+20,end[1]],[end[0]-5,clamp(end[1]+65,55,385)]];
 const speeds=shuffled([24,40,55],r);
 const routes=endpoints.map((to,i)=>{
  const mid=[(start[0]+to[0])/2,(start[1]+to[1])/2],len=Math.max(1,distance(start,to)),nx=-(to[1]-start[1])/len,ny=(to[0]-start[0])/len;
  let points,stats;
  for(const amp of [35+i*17,80,110,145]){
   for(const sign of [i===1?-1:1,i===1?1:-1]){
    points=[start,[clamp(mid[0]+nx*amp*sign,35,765),clamp(mid[1]+ny*amp*sign,35,405)],to];
    stats=pathStats(points,speeds[i],obstacles);
    if(!obstacles.length||stats.clearance>5)break;
   }
   if(!obstacles.length||stats.clearance>5)break;
  }
  return {id:"r"+i,points,speed:speeds[i],reachesGoal:finish&&i===0,...stats};
 });
 return {routes:shuffled(routes,r),obstacles};
}
function pathD(points){return points.map((p,i)=>(i?"L":"M")+p[0].toFixed(2)+","+p[1].toFixed(2)).join(" ")}

export { VERSION, missions, rng, shuffled, distance, pathStats, routesFor, pathD };
