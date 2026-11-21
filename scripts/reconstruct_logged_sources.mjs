// Mechanical recovery into an isolated directory only. Never executes logged commands.
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname,resolve} from 'node:path';
const out=process.argv[2]||'C:/2026/HRI/log-recovery-2100';
const cutoff=process.argv[3]||'2026-11-16T12:00:00.000Z';
const original='C:/Users/user/.codex/sessions/2026/10/19/rollout-2026-10-19T12-52-22-01a15249-fc40-7421-9858-ad4776a0d8e7.jsonl';
const nextDir='C:/Users/user/.codex/sessions/2026/11/16';
const next=readdirSync(nextDir).find(f=>f.startsWith('rollout-2026-11-16T19-48-23-01a15249'));
const read=f=>readFileSync(f,'utf8').trim().split('\n').map(JSON.parse);
const rows=[...read(original).slice(5016),...read(`${nextDir}/${next}`)].filter(r=>r.timestamp<=cutoff);
const files=new Map(),failures=[],events=[],reconciled=[];
function base(path){
 for(const ref of ['0f76d06','feat/ui-improvements'])try{return execFileSync('git',['show',`${ref}:${path}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).replace(/\r/g,'').split('\n');}catch{}
 if(existsSync(path))return readFileSync(path,'utf8').replace(/\r/g,'').split('\n');
 return [];
}
for(const r of rows){
 const item=r.payload?.item;if(item?.type!=='FileChange'||item.status!=='completed')continue;
 for(const [absolute,change]of Object.entries(item.changes||{})){
  const normalized=absolute.replace(/\\+/g,'/');
  const marker='/legible_path_game_github/';if(!normalized.includes(marker))continue;
  const path=normalized.split(marker)[1];
  if(!/^(src|lib|tasks|scripts|test)\//.test(path)||path.includes('..')||/reconstruct_logged/.test(path))continue;
  let lines=files.get(path)||base(path);
  if(change.type==='add'){lines=change.content.replace(/\r/g,'').split('\n');}
  else if(change.type==='update'){
   const parts=change.unified_diff.replace(/\r/g,'').split('\n');
   let offset=0;
   for(let j=0;j<parts.length;){
    const match=/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(parts[j]);
    if(!match){j++;continue;}j++;
    const old=[],fresh=[];
    while(j<parts.length&&!parts[j].startsWith('@@ ')){
     const line=parts[j++];if(line[0]===' '){old.push(line.slice(1));fresh.push(line.slice(1));}
     else if(line[0]==='-')old.push(line.slice(1));else if(line[0]==='+')fresh.push(line.slice(1));
    }
    const expected=Number(match[1])-1+offset;
    const matches=i=>i>=0&&old.every((line,k)=>lines[i+k]===line);
    let at=matches(expected)?expected:-1;
    if(at<0&&old.length){const found=[];for(let i=0;i<=lines.length-old.length;i++)if(matches(i))found.push(i);if(found.length===1)at=found[0];}
    if(at<0&&old.length>1){
      // Compaction can omit a prior edit. Retained, unique surrounding source
      // lines locate the recorded preimage; keep every such reconciliation
      // explicit for review instead of silently treating it as exact replay.
      const votes=new Map();
      for(let k=0;k<old.length;k++)if(old[k].trim().length>25){
        const found=[];for(let p=0;p<lines.length;p++)if(lines[p]===old[k])found.push(p);
        if(found.length===1){const candidate=found[0]-k;if(candidate>=0)votes.set(candidate,(votes.get(candidate)||0)+1);}
      }
      const ranked=[...votes].map(([p,v])=>({p,v,score:old.filter((line,k)=>lines[p+k]===line).length})).sort((a,b)=>b.score-a.score||Math.abs(a.p-expected)-Math.abs(b.p-expected));
      if(ranked[0]&&ranked[0].score>=Math.max(1,Math.floor(old.length*0.3))&&Math.abs(ranked[0].p-expected)<150){at=ranked[0].p;reconciled.push({path,t:r.timestamp,expected,at,old,fresh});}
    }
    if(at<0){failures.push({path,t:r.timestamp,expected,old,fresh});continue;}
    lines.splice(at,old.length,...fresh);offset+=fresh.length-old.length;
   }
  }else continue;
  files.set(path,lines);events.push({path,t:r.timestamp,type:change.type});
 }
}
mkdirSync(out,{recursive:true});
for(const[path,lines]of files){const target=resolve(out,path);if(!target.startsWith(resolve(out)))throw Error('Invalid recovery path');mkdirSync(dirname(target),{recursive:true});writeFileSync(target,lines.join('\n'));}
writeFileSync(`${out}/report.json`,JSON.stringify({failures,reconciled,events},null,2));
console.log(JSON.stringify({out,files:[...files.keys()],reconciled:reconciled.length,failures:failures.length,firstFailures:failures.slice(0,4)},null,2));
