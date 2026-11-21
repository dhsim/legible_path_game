import fs from 'node:fs';
import spec from '../tasks/C1/scene.mjs';
const file='C:/2026/HRI/legible_path_game_github/public/data/tasks/C1.json';
const old=fs.readFileSync(file,'utf8'),d=JSON.parse(old);
d.goalChoiceCount=1;d.intro=spec.intro;
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n'+old.trimEnd().split('\n').map(l=>'-'+l).join('\n')+'\n+'+JSON.stringify(d)+'\n*** End Patch');
