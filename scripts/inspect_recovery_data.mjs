import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
const root='C:/Users/user/.codex/sessions/2026';
const files=[`${root}/10/19/rollout-2026-10-19T12-52-22-01a15249-fc40-7421-9858-ad4776a0d8e7.jsonl`,...readdirSync(`${root}/11/16`).filter(f=>f.startsWith('rollout-2026-11-16T19-48-23-01a15249')).map(f=>`${root}/11/16/${f}`)];
const snapshots=[],mutations=[],observedCards=[];
for(const f of files){
 const rows=readFileSync(f,'utf8').trim().split('\n').map(JSON.parse);
 for(const r of rows){
  const it=r.payload?.item;if(it?.type!=='CommandExecution')continue;
  const command=it.command?.at(-1)||'', output=it.aggregated_output||'';
  if(r.timestamp>='2026-11-16T09:30:00Z'&&r.timestamp<='2026-11-16T12:00:00Z'&&output.includes('"q"')){
    // A sliced tail may begin inside an earlier object. Start at each card's
    // own opening brace so an unmatched quote in that tail cannot hide it.
    for(const match of output.matchAll(/\{\s*"id"\s*:\s*"start>(?:MED|WATER|HAND):\d+"/g)){
      let depth=0,inside=false,escape=false;
      for(let i=match.index;i<output.length;i++){
        const ch=output[i];if(inside){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')inside=false;continue;}
        if(ch==='"')inside=true;else if(ch==='{')depth++;else if(ch==='}'&&!--depth){try{const card=JSON.parse(output.slice(match.index,i+1));if(card.q)observedCards.push({t:r.timestamp,card});}catch{}break;}
      }
    }
    const stack=[];let inside=false,escape=false;
    for(let i=0;i<output.length;i++){
      const ch=output[i];
      if(inside){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')inside=false;continue;}
      if(ch==='"'){inside=true;continue;}if(ch==='{')stack.push(i);
      if(ch==='}'&&stack.length){const start=stack.pop();try{const card=JSON.parse(output.slice(start,i+1));
        if(Array.isArray(card.q)&&Array.isArray(card.q[0])){
          const implied=/id==='([^']+)'/.exec(command)?.[1];if(card.id||implied)observedCards.push({t:r.timestamp,card:{...card,id:card.id||implied}});
        }
      }catch{}}
    }
  }
  if(r.timestamp>='2026-11-16T09:30:00Z'&&r.timestamp<='2026-11-16T12:00:00Z'&&output.includes('"q"')&&output.length>600){
    const stamp=r.timestamp.replaceAll(':','-');writeFileSync(`C:/2026/HRI/log-recovery-2100/raw-${stamp}.txt`,output);
    console.log('CARD OUTPUT',r.timestamp,output.length,command.slice(0,220));
    if(r.timestamp==='2026-11-16T10:56:21.052Z')console.log('PREVIEW',output.slice(0,250),output.indexOf('start>MED'),output.indexOf('"version"'));
  }
  if(r.timestamp>='2026-11-12T06:12:20Z'&&r.timestamp<='2026-11-16T12:00:00Z'&&/writeFile|Set-Content/.test(command))mutations.push({t:r.timestamp,command});
  const starts=[];for(const pattern of ['{"version"','{\n  "version"','{\r\n  "version"']){let at=output.indexOf(pattern);if(at>=0)starts.push(at);}
  for(const start of starts){
    let depth=0,inString=false,escaped=false,end=-1;
    for(let i=start;i<output.length;i++){const ch=output[i];if(inString){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')inString=false;}else if(ch==='"')inString=true;else if(ch==='{')depth++;else if(ch==='}'&&!--depth){end=i+1;break;}}
    if(end<0)continue;
    try{const obj=JSON.parse(output.slice(start,end));if(obj.id==='C4'&&obj.segments){const name=`C:/2026/HRI/log-recovery-2100/C4-snapshot-${snapshots.length}.json`;writeFileSync(name,JSON.stringify(obj));snapshots.push({t:r.timestamp,path:name,size:end-start,segments:Object.keys(obj.segments),command:command.slice(0,100)});}}catch{}
  }
 }
}
writeFileSync('C:/2026/HRI/log-recovery-2100/mutations.json',JSON.stringify(mutations,null,2));
writeFileSync('C:/2026/HRI/log-recovery-2100/observed-cards.json',JSON.stringify(observedCards,null,2));
console.log('OBSERVED',observedCards.map(x=>[x.t,x.card.id,x.card.q.length]));
console.log(JSON.stringify({snapshots,mutations:mutations.length},null,2));
