// 배포 전에(firebase.json predeploy) 저장소의 api/, lib/, public/data/paths.json 을 functions/app/ 으로 복사한다.
// Firebase 는 functions/ 폴더만 올리므로 화면과 같은 검사 코드(lib/validate.js)를 그대로 쓰려면 복사본이 필요하다. app/ 은 커밋하지 않는다.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
const root = new URL('../', import.meta.url), app = new URL('./app/', import.meta.url);
rmSync(app, { recursive: true, force: true });
for (const d of ['api', 'lib']) cpSync(new URL(d, root), new URL(d, app), { recursive: true });
mkdirSync(new URL('public/data/', app), { recursive: true });
cpSync(new URL('public/data/paths.json', root), new URL('public/data/paths.json', app));
console.log('copied api/, lib/, public/data/paths.json to functions/app/');
