// 배포 전에(firebase.json predeploy) 저장소의 api/, lib/, public/data/tasks/ 를 functions/app/ 으로 복사한다.
// Firebase 는 functions/ 폴더만 올리므로 화면과 같은 검사 코드(lib/validate.js)를 그대로 쓰려면 복사본이 필요하다. app/ 은 커밋하지 않는다.
import { cpSync, rmSync } from 'node:fs';
const root = new URL('../', import.meta.url), app = new URL('./app/', import.meta.url);
rmSync(app, { recursive: true, force: true });
for (const d of ['api', 'lib']) cpSync(new URL(d, root), new URL(d, app), { recursive: true });
cpSync(new URL('public/data/tasks/', root), new URL('public/data/tasks/', app), { recursive: true });   // api/submit.js 가 작업 데이터 파일을 모두 읽는다
console.log('copied api/, lib/, public/data/tasks/ to functions/app/');
