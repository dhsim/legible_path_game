import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/submit.js';
import { readFileSync } from 'node:fs';
import { setStoreForTest, signJwt } from '../api/_shared.js';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { SHEET_HEADERS, pickSubmission, submissionRow } from '../lib/validate.js';
import start from '../api/start.js';

function call(method, body) {
  const res = { code: 0, json: null, status(c) { this.code = c; return this; }, json(j) { this.json = j; return this; } };
  return handler({ method, body }, res).then(() => res);
}

test('GET 은 405', async () => assert.equal((await call('GET')).code, 405));
test('깨진 JSON 은 400', async () => assert.equal((await call('POST', '{')).code, 400));
test('형식이 틀린 응답은 저장 전에 400', async () => {
  const r = await call('POST', { nickname: '' });
  assert.equal(r.code, 400);
  assert.ok(r.json.errors.length > 0);
});
test('50KB 를 넘는 요청은 413', async () => assert.equal((await call('POST', { pad: 'x'.repeat(60000) })).code, 413));
test('구조가 깨진 요청도 500 이 아니라 400', async () => assert.equal((await call('POST', { segments: [null], order: ['G1'] })).code, 400));
test('글자 수는 작아도 바이트로 50KB 를 넘으면 413', async () => assert.equal((await call('POST', { pad: '가'.repeat(20000) })).code, 413));

// 가짜 시트 저장소로 저장 분기를 시험한다(실제 Google 시트 없이)

const data = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
const T = 1.79e12;
function fakeStore({ fail = false } = {}) {
  const rows = [];
  return { rows, appendRow: async (tab, row) => { if (fail) throw new Error('sheet down'); rows.push({ tab, row }); } };
}
function choice(entry, t) {   // 0번 카드 묶음을 위치 순서대로 보여 주고 첫 카드를 고름
  const ids = entry.sets[0], shown = ids.map((id, pos) => ({ cand_id: id, label: 'ABC'[pos], color: '#e4572e', pos }));
  return { set_index: 0, shown, chosen: ids[0], t_shown: t, t_confirm: t + 3000, decision_ms: 1500,
    play_events: [{ cand_id: ids[0], t_start: t + 500, t_end: t + 2000, full: true }], view_changes: 0, hidden_ms: 0 };
}
// 확인 문제(설문 뒤): A 를 가장 빠른 카드, C 를 가장 적게 움직이는 카드, B 를 가장 먼 카드로 답하고 정답 여부는 실제 카드 값으로 계산(서버도 다시 계산함)
function practiceCheck() {
  const cards = data.practice.sets[0].map((id) => data.practice.cards.find((c) => c.id === id));
  const isBest = (i, key, sign) => cards[i][key] === sign * Math.max(...cards.map((c) => sign * c[key]));
  return { fastest: 'A', fastest_ok: isBest(0, 'time_s', -1), least_motion: 'C', least_motion_ok: isBest(2, 'motion_cm', -1),
    farthest: 'B', farthest_ok: isBest(1, 'clearance_cm', 1), t_shown: T + 31000, t_answer: T + 35000 };
}
// 문항별 시간(item_times, q_times): 응답에 이미 있는 시각으로 만든다
const span = (item, t_start, t_end) => ({ item, t_start, t_end, ms: t_end - t_start });
const withTimes = (p) => ({ ...p,
  item_times: [span('intro', p.timestamps.start - 500, p.timestamps.start), span('practice', p.practice.t_shown, p.practice.t_confirm),
    ...p.segments.flatMap((s, i) => [span(`goal_${i + 1}`, s.t_goal_shown, s.t_goal_commit), span(`route_${i + 1}`, s.t_shown, s.t_confirm)]),
    span('survey', p.timestamps.survey_shown, p.timestamps.survey_submit), ...(p.practice.check ? [span('check', p.practice.check.t_shown, p.practice.check.t_answer)] : [])],
  q_times: { nickname: { t_first: p.timestamps.start - 400, t_last: p.timestamps.start - 300, ms: 200 }, clarity: { t_first: p.timestamps.survey_shown + 100, t_last: p.timestamps.survey_shown + 900, ms: 900 } },
});
function validSubmission() {
  const order = data.goals.map((g) => g.id);
  return withTimes({ submission_id: 'sub-db', browser_id: 'br', session_id: 'se', nickname: 'n', age_range: '19~29세', robot_exp: '조금', consent: true, condition: 'numbers_shown', lang: 'en',
    study_version: 'test', data_version: data.version, data_hash: data.hash, is_test: true, is_pilot: false, src: '', viewport: { w: 390, h: 844, dpr: 3 }, order,
    practice: { phase: 'practice', ...choice(data.practice, T - 9000), check: practiceCheck() },
    segments: order.map((to, i) => { const from = i ? order[i - 1] : 'start'; return { index: i, from, to, t_goal_shown: T + i * 4000 - 900, t_goal_commit: T + i * 4000 - 200, goal_view_changes: 0, goal_hidden_ms: 0, goal_events: [{ to, t: T + i * 4000 - 300 }], ...choice(data.segments[`${from}>${to}`], T + i * 4000) }; }),
    survey: { path_reason: '이동 시간', order_reason: '가까운 순서', look_at: '주로 숫자', clarity: 4, security: 5, frustration: null, free_text: '' },
    timestamps: { start: T - 10000, survey_shown: T + 20000, survey_submit: T + 30000 }, hidden_ms: 0 });
}
const SHEET_ENV = { GOOGLE_SHEET_ID: 'sheet', GOOGLE_SA_EMAIL: 'sa@example.iam.gserviceaccount.com', GOOGLE_SA_KEY: 'fake' };
async function withStore(store, fn) {
  Object.assign(process.env, SHEET_ENV); setStoreForTest(store);
  try { await fn(); } finally { for (const k of Object.keys(SHEET_ENV)) delete process.env[k]; setStoreForTest(null); }
}
const run = (h, body) => { const res = { code: 0, status(c) { this.code = c; return this; }, json() { return this; } }; return h({ method: 'POST', body }, res).then(() => res.code); };

test('제출: 시트 설정이 없으면 500', async () => assert.equal(await run(handler, validSubmission()), 500));
test('제출: submissions 탭에 한 행, 열 수는 머리글과 같고 payload 를 이으면 저장 문서', () => {
  const store = fakeStore();
  return withStore(store, async () => {
    const p = validSubmission();
    p.survey.free_text = '=HYPERLINK("x")';   // 수식처럼 보이는 글도 글자 그대로 들어가야 함(RAW)
    assert.equal(await run(handler, p), 200);
    assert.equal(store.rows.length, 1);
    const { tab, row } = store.rows[0], H = SHEET_HEADERS.submissions;
    assert.equal(tab, 'submissions');
    assert.equal(row.length, H.length);
    assert.ok(row.every((v) => v !== null && v !== undefined));
    assert.equal(row[H.indexOf('submission_id')], 'sub-db');
    assert.equal(row[H.indexOf('free_text')], '=HYPERLINK("x")');
    assert.deepEqual(JSON.parse(row[H.indexOf('payload_1')] + row[H.indexOf('payload_2')]), pickSubmission(p));
    assert.match(row[H.indexOf('payload_hash')], /^[0-9a-f]{64}$/);
  });
});
test('제출: 시트 오류는 500', () => withStore(fakeStore({ fail: true }), async () => assert.equal(await run(handler, validSubmission()), 500)));
test('시작 등록: sessions 탭에 한 행, 형식 오류 400, 시트 오류 500', async () => {
  const s = { session_id: 'se', browser_id: 'br', condition: 'numbers_shown', lang: 'ko', is_pilot: true, src: 'pilot', study_version: 'test', data_version: data.version, is_test: true, t_start: T };
  const store = fakeStore();
  await withStore(store, async () => {
    assert.equal(await run(start, s), 200);
    assert.equal(store.rows.length, 1);
    const { tab, row } = store.rows[0];
    assert.equal(tab, 'sessions');
    assert.equal(row.length, SHEET_HEADERS.sessions.length);
    assert.equal(row[SHEET_HEADERS.sessions.indexOf('lang')], 'ko');
    assert.equal(await run(start, { ...s, session_id: 'se2', lang: 'jp' }), 400);
    assert.equal(await run(start, { ...s, session_id: '' }), 400);
    assert.equal(store.rows.length, 1);
  });
  await withStore(fakeStore({ fail: true }), async () => assert.equal(await run(start, s), 500));
});
test('시트 API: 토큰 서명이 맞고, 행 추가는 RAW 로 보낸다', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const jwt = signJwt('sa@x', pem, 1000), [h, c, sig] = jwt.split('.');
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, sig, 'base64url'));
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  assert.deepEqual([claims.iss, claims.aud, claims.scope, claims.exp - claims.iat], ['sa@x', 'https://oauth2.googleapis.com/token', 'https://www.googleapis.com/auth/spreadsheets', 3600]);
  // 실제 저장 경로(가짜 fetch): 토큰을 받고 append 주소에 RAW 와 탭 이름이 들어가는지
  const calls = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opt) => { calls.push({ url, opt }); return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) }; };
  Object.assign(process.env, SHEET_ENV, { GOOGLE_SA_KEY: pem.replace(/\n/g, '\\n') }); setStoreForTest(null);
  try {
    assert.equal(await run(start, { session_id: 'se', browser_id: 'br', condition: 'numbers_shown', lang: 'ko', is_pilot: false, src: '', study_version: 'test', data_version: data.version, is_test: true, t_start: T }), 200);
  } finally { globalThis.fetch = realFetch; for (const k of Object.keys(SHEET_ENV)) delete process.env[k]; setStoreForTest(null); }
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
  assert.match(calls[1].url, /\/spreadsheets\/sheet\/values\/sessions!A1:append\?valueInputOption=RAW&insertDataOption=INSERT_ROWS$/);
  assert.equal(calls[1].opt.headers.authorization, 'Bearer tok');
});
test('시트 행: 45,000자 경계에 이모지가 걸려도 반으로 자르지 않고, 너무 길면 null', () => {
  const doc = pickSubmission(validSubmission()), H = SHEET_HEADERS.submissions;
  doc.survey.free_text = 'Z';
  const at = JSON.stringify(doc).indexOf('"free_text":"Z') + '"free_text":"'.length;
  doc.survey.free_text = 'x'.repeat(44_999 - at) + '😀😀';
  const json = JSON.stringify(doc);
  assert.ok(/[\uD800-\uDBFF]/.test(json[44_999]), 'boundary must fall inside the emoji');   // 시험이 실제로 경계를 건드리는지
  const row = submissionRow(doc, 'h', 'now'), p1 = row[H.indexOf('payload_1')], p2 = row[H.indexOf('payload_2')];
  assert.ok(!/[\uD800-\uDBFF]$/.test(p1));
  assert.deepEqual(JSON.parse(p1 + p2), doc);
  doc.survey.free_text = 'x'.repeat(95_000);
  assert.equal(submissionRow(doc, 'h', 'now'), null);
});

// Firebase Cloud Functions(Cloud Run 위): 키 없이 메타데이터 서버 토큰으로 시트에 붙인다. fetch 를 가짜로 바꿔 요청 내용만 확인.
test('Cloud Functions: 키가 없으면 실행 서비스 계정 토큰으로 시트에 행 추가, 문항별 시간 열도 채움', async () => {
  const realFetch = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('http://metadata.google.internal/')) return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    return { ok: true, json: async () => ({}) };
  };
  Object.assign(process.env, { K_SERVICE: 'apisubmit', GOOGLE_SHEET_ID: 'sheet-1' }); setStoreForTest(null);
  try {
    assert.equal(await run(handler, validSubmission()), 200);
    assert.equal(calls[0].init.headers['Metadata-Flavor'], 'Google');
    assert.ok(calls[1].url.startsWith('https://sheets.googleapis.com/v4/spreadsheets/sheet-1/values/submissions'), calls[1].url);
    assert.equal(calls[1].init.headers.authorization, 'Bearer tok');
    const row = JSON.parse(calls[1].init.body).values[0], H = SHEET_HEADERS.submissions;
    assert.equal(row.length, H.length);
    assert.equal(row[H.indexOf('ms_practice')], 3000);
    assert.equal(row[H.indexOf('ms_q_clarity')], 900);
  } finally {
    globalThis.fetch = realFetch; delete process.env.K_SERVICE; delete process.env.GOOGLE_SHEET_ID; setStoreForTest(null);
  }
});
