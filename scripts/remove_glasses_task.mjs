import fs from 'node:fs';
const path='C:/2026/HRI/legible_path_game_github/public/data/tasks/C4.json';
const old=fs.readFileSync(path,'utf8'),d=JSON.parse(old);
d.goals=d.goals.filter(g=>g.id!=='HAND');if(d.payloads)d.payloads=['capsule','cup'];
delete d.segments['start>HAND'];
if(d.metricsByGoal)delete d.metricsByGoal.HAND;
if(d.planByGoal)delete d.planByGoal.HAND;
d.obstacles.boxes=d.obstacles.boxes.filter(b=>b.kind!=='source-glasses');
d.intro={ko:'약 캡슐과 물이 가득 찬 컵을 환자 옆 테이블로 옮기는 작업입니다. 이동 경로를 골라 주세요.',en:'Move a medicine capsule and a full cup of water to the bedside table. Choose a route for each item.'};
const a=old.split('\n'),b=JSON.stringify(d,null,2).split('\n');
let patch='*** Begin Patch\n*** Update File: '+path+'\n';
for(const key of ['goals','payloads','segments','metricsByGoal','planByGoal','obstacles','intro'].sort((x,y)=>a.findIndex(l=>l.startsWith('  '+JSON.stringify(x)+':'))-a.findIndex(l=>l.startsWith('  '+JSON.stringify(y)+':')))){
 const range=lines=>{const start=lines.findIndex(l=>l.startsWith('  '+JSON.stringify(key)+':'));if(start<0)return [];let end=start+1;while(end<lines.length&&!/^  "[^"]+":|^}/.test(lines[end]))end++;return lines.slice(start,end);};
 const x=range(a),y=range(b);if(JSON.stringify(x)===JSON.stringify(y))continue;
 let p=0;while(x[p]===y[p]&&p<x.length)p++;
 let i=x.length-1,j=y.length-1;while(i>p&&j>p&&x[i]===y[j]){i--;j--;}
 patch+=['@@',...x.slice(Math.max(0,p-3),p).map(l=>' '+l),...x.slice(p,i+1).map(l=>'-'+l),...y.slice(p,j+1).map(l=>'+'+l),...x.slice(i+1,i+4).map(l=>' '+l)].join('\n')+'\n';
}
console.log(patch+'*** End Patch');
