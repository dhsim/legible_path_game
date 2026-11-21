// Replay only the recorded C4 JSON transformations in memory. The historical
// programs cannot write another file, spawn a process, or access the network.
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
const target='public/data/tasks/C4.json';
let contents=readFileSync(target,'utf8');
const history=JSON.parse(readFileSync('C:/2026/HRI/log-recovery-2100/mutations.json','utf8')).map(e=>({...e,type:'mutation'}));
history.push(...JSON.parse(readFileSync('C:/2026/HRI/log-recovery-2100/observed-cards.json','utf8')).filter(e=>/^start>(MED|WATER|HAND):/.test(e.card.id)).map(e=>({...e,type:'observation'})));
history.sort((a,b)=>a.t.localeCompare(b.t));
const report=[];
const check=p=>{if(String(p).replaceAll('\\','/').replace(/^\.\//,'')!==target)throw Error('Historical operation outside C4.json');};
const virtualFs={readFileSync:p=>{check(p);return contents;},writeFileSync:(p,value)=>{check(p);JSON.parse(String(value));contents=String(value);}};
const gitBase=execFileSync('git',['show','0f76d06:public/data/tasks/C4.json'],{encoding:'utf8'});
for(const entry of history){
 if(entry.type==='observation'){
   const data=JSON.parse(contents),key=entry.card.id.split(':')[0];
   const existing=data.segments[key]?.cards.find(c=>c.id===entry.card.id);
   if(existing){Object.assign(existing,entry.card);contents=JSON.stringify(data);report.push({t:entry.t,status:'observed',id:entry.card.id});}
   continue;
 }
 const match=/^node -e "([\s\S]*?)"(?:;|$)/.exec(entry.command);
 if(!match){report.push({t:entry.t,status:'unparsed'});continue;}
 const prior=contents;
 try{
  vm.runInNewContext(match[1],{require:name=>{
   if(name==='fs')return virtualFs;
   if(name==='child_process')return {execFileSync:(command,args)=>{if(command==='git'&&args?.join(' ')==='show HEAD:public/data/tasks/C4.json')return gitBase;throw Error('Historical process execution refused');}};
   throw Error('Historical module refused: '+name);
  },console:{log(){},table(){}}},{timeout:1000});
  report.push({t:entry.t,status:'replayed'});
 }catch(error){contents=prior;report.push({t:entry.t,status:'failed',message:error.message});}
}
writeFileSync('C:/2026/HRI/log-recovery-2100/C4-replayed-2100.json',contents);
writeFileSync('C:/2026/HRI/log-recovery-2100/data-replay-report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report.filter(x=>!['replayed','observed'].includes(x.status)),null,2));
console.log('Replayed',report.filter(x=>x.status==='replayed').length,'of',report.length);
