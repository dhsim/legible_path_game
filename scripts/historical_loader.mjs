import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,relative} from 'node:path';
const root=resolve('.');
const historical='C:/2026/HRI/log-recovery-generator-base';
registerHooks({load(url,context,nextLoad){
 if(url.startsWith('file:')){
  const path=relative(root,fileURLToPath(url)).replaceAll('\\','/');
  if(/^(src|lib|tasks|scripts)\//.test(path)&&!path.includes('..')&&path!=='scripts/historical_loader.mjs'){
   const alternate=resolve(historical,path);
   if(existsSync(alternate))return {...nextLoad(url,context),source:readFileSync(alternate,'utf8')};
  }
 }
 return nextLoad(url,context);
}});
