// Firebase Cloud Functions(2세대): 기존 서버 함수 api/start.js, api/submit.js 를 그대로 감싼다.
// Hosting 이 /api/start, /api/submit 을 이 함수로 넘긴다(firebase.json rewrites). 응답은 Google 시트에 행으로 붙는다.
// 시트 인증은 함수의 실행 서비스 계정(키 파일 없음). 시트를 그 계정 이메일에 편집자로 공유해야 한다(DEPLOY.md).
// ref: https://firebase.google.com/docs/functions/http-events , https://firebase.google.com/docs/functions/config-env
import { onRequest } from 'firebase-functions/v2/https';
import { defineString } from 'firebase-functions/params';
import start from './app/api/start.js';
import submit from './app/api/submit.js';

// 시트 ID(주소의 /d/ 와 /edit 사이). 배포할 때 functions/.env 의 GOOGLE_SHEET_ID 로 들어간다(GitHub Actions 가 저장소 변수로 만듦).
defineString('GOOGLE_SHEET_ID', { description: 'Google 스프레드시트 ID' });

const opts = { region: 'asia-northeast3', maxInstances: 10, memory: '256MiB', timeoutSeconds: 30, invoker: 'public' };
export const apiStart = onRequest(opts, start);
export const apiSubmit = onRequest(opts, submit);
