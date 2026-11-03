// 서버 함수가 함께 쓰는 것: Google 시트에 행 추가와 요청 본문 읽기. 이름이 _ 로 시작해 Vercel 이 주소로 열지 않는다.
// 새 패키지 없이 서비스 계정 JWT(node:crypto)와 fetch 로 Sheets API 를 직접 부른다.
// ref: https://developers.google.com/identity/protocols/oauth2/service-account#httprest
// ref: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append
import { createSign } from 'node:crypto';

// 인증 두 가지: (1) 키 방식(Vercel, 로컬): GOOGLE_SA_EMAIL + GOOGLE_SA_KEY 로 JWT 서명
// (2) Firebase Cloud Functions(2세대, Cloud Run 위): 키 없이 함수의 실행 서비스 계정 토큰을 메타데이터 서버에서 받는다. K_SERVICE 가 있으면 Cloud Run 안이다.
// ref: https://cloud.google.com/run/docs/container-contract#metadata-server
const ENV = ['GOOGLE_SHEET_ID', 'GOOGLE_SA_EMAIL', 'GOOGLE_SA_KEY'];
const useKey = () => !!(process.env.GOOGLE_SA_EMAIL && process.env.GOOGLE_SA_KEY);
const onCloudRun = () => !!process.env.K_SERVICE;
export const sheetConfigured = () => ENV.every((k) => process.env[k]) || !!(process.env.GOOGLE_SHEET_ID && onCloudRun());
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const METADATA_TOKEN = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=${encodeURIComponent(SCOPE)}`;

const b64url = (s) => Buffer.from(s).toString('base64url');
// 구글 토큰 서버에 낼 서명된 요청(1시간 유효)
export function signJwt(email, key, now) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  return `${head}.${claims}.${createSign('RSA-SHA256').update(`${head}.${claims}`).sign(key, 'base64url')}`;
}

let token = null;   // { value, exp(초) }: 함수 인스턴스가 살아 있는 동안 재사용
async function getToken() {
  const now = Math.floor(Date.now() / 1000);
  if (token && token.exp - 60 > now) return token.value;
  if (!useKey()) {   // Cloud Functions: 실행 서비스 계정
    const r = await fetch(METADATA_TOKEN, { headers: { 'Metadata-Flavor': 'Google' } });
    if (!r.ok) throw new Error(`metadata token failed: ${r.status}`);
    const j = await r.json();
    token = { value: j.access_token, exp: now + (j.expires_in || 3600) };
    return token.value;
  }
  const key = process.env.GOOGLE_SA_KEY.replace(/\\n/g, '\n');   // 환경 변수에는 줄바꿈이 \n 글자로 들어간다
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signJwt(process.env.GOOGLE_SA_EMAIL, key, now) }),
  });
  if (!r.ok) throw new Error(`token request failed: ${r.status}`);
  const j = await r.json();
  token = { value: j.access_token, exp: now + (j.expires_in || 3600) };
  return token.value;
}

// tab 맨 아래에 행 하나를 붙인다. RAW 라서 '=' 로 시작하는 글도 수식이 아니라 글자로 저장된다.
// 돌려주는 값: 시트 API 응답(AppendValuesResponse). updates.updatedRange 가 붙인 행의 A1 주소(예: 'sessions!A7:L7')
// ref: https://developers.google.com/workspace/sheets/api/reference/rest/v4/UpdateValuesResponse
async function appendRow(tab, row) {
  const range = encodeURIComponent(`${tab}!A1`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${process.env.GOOGLE_SHEET_ID}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json' }, body: JSON.stringify({ values: [row] }) });
  if (!r.ok) throw new Error(`append to ${tab} failed: ${r.status}`);
  return r.json();
}

let store = { appendRow };
export const appendSheetRow = (tab, row) => store.appendRow(tab, row);
// 테스트에서 가짜 저장소를 넣을 때만 쓴다(null 이면 실제 시트로 되돌리고 토큰 캐시도 비움)
export function setStoreForTest(s) { store = s || { appendRow }; token = null; }

// 본문을 JSON 으로 읽는다. 크기는 UTF-8 바이트로 센다. 실패하면 { status, error }.
export function readJson(req, maxBytes) {
  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? null);
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) return { status: 413, error: 'payload too large' };
  try { return { body: JSON.parse(raw) }; } catch { return { status: 400, error: 'invalid json' }; }
}
