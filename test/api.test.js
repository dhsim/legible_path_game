import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { DATAS, MAX_BODY } from '../api/submit.js';
import { setStoreForTest, signJwt, readJson } from '../api/_shared.js';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { SHEET_HEADERS, pickSubmission, submissionRow, validateSubmission, legsOf } from '../lib/validate.js';
import { STUDY_TASKS, MAX_PLAYS, PRACTICE_TASK, AGE_RANGES, MAJORS, ACADEMIC_STATUS, ROBOT_EXPERIENCE_KINDS, ROBOT_MONTHS_MAX, ROBOT_USE_FREQ, ATI_PAGE, PTT, ROBOT_TRUST, PATH_REASONS, LOOK_AT } from '../lib/config.js';
import start, { appendedRow } from '../api/start.js';
import { itemNames, QUESTIONS } from '../lib/item_times.js';

function call(method, body) {
  const res = { code: 0, json: null, status(c) { this.code = c; return this; }, json(j) { this.json = j; return this; } };
  return handler({ method, body }, res).then(() => res);
}

test('GET 은 405', async () => assert.equal((await call('GET')).code, 405));
test('깨진 JSON 은 400', async () => assert.equal((await call('POST', '{')).code, 400));
test('형식이 틀린 응답은 저장 전에 400', async () => {
  const r = await call('POST', { age_range: '' });
  assert.equal(r.code, 400);
  assert.ok(r.json.errors.length > 0);
});
test('한도(시트 두 칸)를 넘는 요청은 413', async () => assert.equal((await call('POST', { pad: 'x'.repeat(MAX_BODY + 1) })).code, 413));
test('구조가 깨진 요청도 500 이 아니라 400', async () => assert.equal((await call('POST', { tasks: [null], task_order: ['shelf'] })).code, 400));
test('글자 수는 작아도 바이트로 한도를 넘으면 413', async () => assert.equal((await call('POST', { pad: '가'.repeat(Math.ceil(MAX_BODY / 3) + 1) })).code, 413));
test('서버가 읽는 작업 데이터에 연습 작업이 있음', () => assert.ok(DATAS[PRACTICE_TASK]?.practice));

// 가짜 시트 저장소로 저장 분기를 시험한다(실제 Google 시트 없이)
const data = DATAS[PRACTICE_TASK];
const T = 1.79e12;
function fakeStore({ fail = false, range = 'sessions!A2:L2' } = {}) {
  const rows = [];
  return { rows, appendRow: async (tab, row) => { if (fail) throw new Error('sheet down'); rows.push({ tab, row }); return { updates: { updatedRange: range } }; } };
}
function choice(entry, t) {   // 0번 카드 묶음을 위치 순서대로 보여 주고 첫 카드를 고름
  const ids = entry.sets[0], shown = ids.map((id, pos) => ({ cand_id: id, label: 'ABC'[pos], color: '#e4572e', pos }));
  return { set_index: 0, shown, chosen: ids[0], t_shown: t, t_confirm: t + 3000, decision_ms: 1500,
    play_events: [{ cand_id: ids[0], t_start: t + 500, t_end: t + 2000, full: true }], view_changes: 0, hidden_ms: 0 };
}
// 확인 문제(설문 뒤): 연습 카드의 숫자마다 A 라고 답하고 정답 여부는 실제 카드 값으로 계산(서버도 다시 계산함)
function practiceCheck(d) {
  const cards = d.practice.sets[0].map((id) => d.practice.cards.find((c) => c.id === id));
  const isBest = (i, m) => { const s = m.better === 'asc' ? -1 : 1; return cards[i][m.key] === s * Math.max(...cards.map((c) => s * c[m.key])); };
  return { ...Object.fromEntries(d.metrics.flatMap((m) => [[m.key, 'A'], [`${m.key}_ok`, isBest(0, m)]])), t_shown: T + 31000, t_answer: T + 35000 };
}
function taskRec(d, id, position) {
  const order = d.goals.map((g) => g.id);
  return { task_id: id, position, data_version: d.version, data_hash: d.hash, t_intro_shown: T - 1500, t_intro_ack: T - 1000, intro_played_full: true, order,
    segments: order.map((to, i) => { const from = i ? order[i - 1] : 'start'; return { index: i, from, to, t_goal_shown: T + i * 4000 - 900, t_goal_commit: T + i * 4000 - 200, goal_view_changes: 0, goal_hidden_ms: 0, goal_events: [{ to, t: T + i * 4000 - 300 }], ...choice(d.segments[`${from}>${to}`], T + i * 4000) }; }) };
}
// 문항별 시간(item_times, q_times): 응답에 이미 있는 시각으로 만든다
const span = (item, t_start, t_end) => ({ item, t_start, t_end, ms: t_end - t_start });
const withTimes = (p) => ({ ...p,
  item_times: [span('intro', p.timestamps.start - 500, p.timestamps.start), span('ati', p.ati.t_shown, p.ati.t_submit), span('ptt', p.ptt.t_shown, p.ptt.t_submit),
    span('practice', p.practice.t_shown, p.practice.t_confirm),
    ...p.tasks.flatMap((k, j) => [span(`task${j + 1}_intro`, k.t_intro_shown, k.t_intro_ack),
      ...k.segments.flatMap((s, i) => [span(`task${j + 1}_goal_${i + 1}`, s.t_goal_shown, s.t_goal_commit), span(`task${j + 1}_route_${i + 1}`, s.t_shown, s.t_confirm)])]),
    span('survey', p.timestamps.survey_shown, p.timestamps.survey_submit), ...(p.practice.check ? [span('check', p.practice.check.t_shown, p.practice.check.t_answer)] : [])],
  q_times: { age_range: { t_first: p.timestamps.start - 400, t_last: p.timestamps.start - 300, ms: 200 }, clarity: { t_first: p.timestamps.survey_shown + 100, t_last: p.timestamps.survey_shown + 900, ms: 900 } },
});
// 시험 응답(is_test)은 본 실험 작업이 아닌 등록 작업도 되므로, 연습 작업 shelf 한 작업으로 만든다
function validSubmission() {
  return withTimes({ submission_id: 'sub-db', browser_id: 'br', session_id: 'se', age_range: '19~22세', major: '공학', academic_status: '학부 3학년', robot_exp_kind: '직접 조작', robot_exp_months: null, robot_use_freq: '전혀 없음',
    ati: { ati_01: 6, ati_02: 6, ati_03: 1, ati_04: 6, ati_05: 6, attn_01: 3, ati_06: 1, ati_07: 6, ati_08: 1, ati_09: 6, t_shown: T - 9900, t_submit: T - 9600 },
    ptt: { ptt_01: 2, ptt_02: 3, ptt_03: null, t_shown: T - 9590, t_submit: T - 9500 }, consent: true, privacy_consent: true, condition: 'numbers_shown', lang: 'en',
    study_version: 'test', is_test: true, is_pilot: false, src: '', viewport: { w: 390, h: 844, dpr: 3 },
    assignment: { source: 'fallback', row: null, order: 'BA', tasks: [PRACTICE_TASK] }, task_order: [PRACTICE_TASK],
    practice: { task_id: PRACTICE_TASK, data_version: data.version, data_hash: data.hash, phase: 'practice', ...choice(data.practice, T - 9000), check: practiceCheck(data) },
    tasks: [taskRec(data, PRACTICE_TASK, 0)],
    survey: { path_reason: 'time_s', order_reason: '가까운 순서', look_at: '주로 숫자', clarity: 4, security: 5, frustration: null, free_text: '' },
    timestamps: { start: T - 10000, survey_shown: T + 20000, survey_submit: T + 30000 }, hidden_ms: 0 });
}
const SHEET_ENV = { GOOGLE_SHEET_ID: 'sheet', GOOGLE_SA_EMAIL: 'sa@example.iam.gserviceaccount.com', GOOGLE_SA_KEY: 'fake' };
async function withStore(store, fn) {
  Object.assign(process.env, SHEET_ENV); setStoreForTest(store);
  try { await fn(); } finally { for (const k of Object.keys(SHEET_ENV)) delete process.env[k]; setStoreForTest(null); }
}
const run = (h, body) => { const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(j) { this.body = j; return this; } }; return h({ method: 'POST', body }, res).then(() => res); };
const startBody = (o = {}) => ({ session_id: 'se', browser_id: 'br', condition: 'numbers_shown', lang: 'ko', is_pilot: true, src: 'pilot', study_version: 'test', data_version: data.version, tasks: STUDY_TASKS, is_test: true, t_start: T, ...o });

test('제출: 시트 설정이 없으면 500', async () => assert.equal((await run(handler, validSubmission())).code, 500));
test('제출: submissions 탭에 한 행, 열 수는 머리글과 같고 payload 를 이으면 저장 문서', () => {
  const store = fakeStore();
  return withStore(store, async () => {
    const p = validSubmission();
    p.survey.free_text = '=HYPERLINK("x")';   // 수식처럼 보이는 글도 글자 그대로 들어가야 함(RAW)
    const r = await run(handler, p);
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal(store.rows.length, 1);
    const { tab, row } = store.rows[0], H = SHEET_HEADERS.submissions;
    assert.equal(tab, 'submissions');
    assert.equal(row.length, H.length);
    assert.ok(row.every((v) => v !== null && v !== undefined));
    assert.equal(row[H.indexOf('submission_id')], 'sub-db');
    assert.equal(row[H.indexOf('free_text')], '=HYPERLINK("x")');
    assert.deepEqual([row[H.indexOf('task_order')], row[H.indexOf('assignment_source')], row[H.indexOf('assignment_row')], row[H.indexOf('assignment_order')]], [PRACTICE_TASK, 'fallback', '', 'BA']);
    assert.equal(row[H.indexOf('data_versions')], `${PRACTICE_TASK}:${data.version}`);
    assert.equal(row[H.indexOf('goal_order')], data.goals.map((g) => g.id).join('|'));
    assert.equal(row[H.indexOf('n_segments')], data.goals.length);
    // 참가자 정보와 게임 전 척도는 문항마다 한 열. 답하지 않음(null)은 빈칸, 평균은 역문항을 바꾼 값이고 빈 문항이 있으면 빈칸
    assert.deepEqual(['major', 'academic_status', 'robot_exp_kind', 'robot_exp_months', 'robot_use_freq', 'privacy_consent'].map((k) => row[H.indexOf(k)]), ['공학', '학부 3학년', '직접 조작', '', '전혀 없음', true]);
    assert.deepEqual(['ati_01', 'ati_03', 'attn_01', 'attn_pass', 'ati_mean', 'ptt_01', 'ptt_03', 'ptt_mean'].map((k) => row[H.indexOf(k)]), [6, 1, 3, false, 6, 2, '', '']);
    assert.ok(!H.includes('nickname'));
    assert.deepEqual(JSON.parse(row[H.indexOf('payload_1')] + row[H.indexOf('payload_2')]), pickSubmission(p));
    assert.equal(H.at(-1), 'phone');
    assert.equal(H.length, 285);
    assert.equal(H.indexOf('payload_2'), 283);
    assert.equal(row[H.indexOf('phone')], '');
    assert.match(row[H.indexOf('payload_hash')], /^[0-9a-f]{64}$/);
  });
});
test('제출: 시트 오류는 500', () => withStore(fakeStore({ fail: true }), async () => assert.equal((await run(handler, validSubmission())).code, 500)));

test('시작 등록: sessions 탭에 한 행, 붙인 행 번호와 그 번호의 작업 순서를 돌려줌, 형식 오류 400, 시트 오류 500', async () => {
  for (const [range, row, order] of [['sessions!A2:L2', 2, 'AB'], ['sessions!A3:L3', 3, 'BA'], ["'sessions'!A10:L10", 10, 'AB']]) {
    const store = fakeStore({ range });
    await withStore(store, async () => {
      const r = await run(start, startBody());
      assert.equal(r.code, 200);
      assert.deepEqual(r.body, { ok: true, row, order });
      const { tab, row: cells } = store.rows[0];
      assert.equal(tab, 'sessions');
      assert.equal(cells.length, SHEET_HEADERS.sessions.length);
      assert.equal(cells[SHEET_HEADERS.sessions.indexOf('lang')], 'ko');
      assert.equal(cells[SHEET_HEADERS.sessions.indexOf('tasks')], STUDY_TASKS.join('|'));
    });
  }
  const store = fakeStore({ range: '' });   // 시트가 행 주소를 주지 않으면 저장은 하고 순서는 화면에 맡김
  await withStore(store, async () => {
    assert.deepEqual((await run(start, startBody())).body, { ok: true, row: null, order: null });
    assert.equal((await run(start, startBody({ session_id: 'se2', lang: 'jp' }))).code, 400);
    assert.equal((await run(start, startBody({ session_id: '' }))).code, 400);
    assert.equal((await run(start, startBody({ tasks: ['bad id!'] }))).code, 400);   // 작업 id 형식만(임의 글자 저장 방지)
    assert.equal((await run(start, startBody({ is_test: false, is_pilot: false, src: '', tasks: ['shelf', 'shelf'] }))).code, 400);   // 본 실험 세션은 STUDY_TASKS 만(배정 자리를 헛되이 쓰지 않게)
    assert.equal((await run(start, startBody({ is_test: false, is_pilot: false, src: '', tasks: [...STUDY_TASKS].reverse() }))).code, 400);   // 배정 전 A, B 순서 그대로
    assert.equal(store.rows.length, 1);
    assert.equal((await run(start, startBody({ session_id: 'se3', is_test: false, is_pilot: false, src: '' }))).code, 200);
    assert.equal(store.rows.length, 2);
  });
  await withStore(fakeStore({ fail: true }), async () => assert.equal((await run(start, startBody())).code, 500));
  assert.deepEqual([appendedRow(null), appendedRow({}), appendedRow({ updates: { updatedRange: 'x' } })], [null, null, null]);
});

test('시트 API: 토큰 서명이 맞고, 행 추가는 RAW 로 보내고, 응답(updatedRange)을 돌려준다', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const jwt = signJwt('sa@x', pem, 1000), [h, c, sig] = jwt.split('.');
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, sig, 'base64url'));
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  assert.deepEqual([claims.iss, claims.aud, claims.scope, claims.exp - claims.iat], ['sa@x', 'https://oauth2.googleapis.com/token', 'https://www.googleapis.com/auth/spreadsheets', 3600]);
  // 실제 저장 경로(가짜 fetch): 토큰을 받고 append 주소에 RAW 와 탭 이름이 들어가는지. append 응답 모양은 시트 API 문서의 AppendValuesResponse
  const calls = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opt) => { calls.push({ url, opt }); return { ok: true, json: async () => (calls.length === 1 ? { access_token: 'tok', expires_in: 3600 } : { spreadsheetId: 'sheet', tableRange: 'sessions!A1:L6', updates: { updatedRange: 'sessions!A7:L7', updatedRows: 1 } }) }; };
  Object.assign(process.env, SHEET_ENV, { GOOGLE_SA_KEY: pem.replace(/\n/g, '\\n') }); setStoreForTest(null);
  let r;
  try {
    r = await run(start, startBody({ is_pilot: false, src: '' }));
  } finally { globalThis.fetch = realFetch; for (const k of Object.keys(SHEET_ENV)) delete process.env[k]; setStoreForTest(null); }
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { ok: true, row: 7, order: 'AB' });   // 7행 = 여섯 번째 세션 = 두 번째 묶음(BAAB)의 두 번째 자리 → AB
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

// 검사를 통과하는 가장 큰 응답: 본 실험 작업 2개(여기서는 shelf 데이터를 이름만 바꿔 씀) × 목적지 5곳, 화면마다 재생·목적지 바꾸기 기록 MAX_PLAYS 개,
// 모든 id 64자, 큰 숫자, 설문 글 500자(한국어, UTF-8 3바이트). 요청 한도(MAX_BODY)와 시트 두 칸 안에 들어가야 한다
// 본 실험 작업에 deliver 가 있으면(C4) 연습 데이터의 목적지 하나를 deliver 로 두어 같은 구간 수(물건마다 두 구간)로 만든다
// 1.4: 로컬 재설계의 기록(기타 서술 100자, 로봇 경험 여러 개, 로봇 기대 6문항, 구간마다 경로 다시 보기 답 5순위와 기타 이유 100자, 경로 이유 5순위)도 가장 길게 넣는다.
//      작업 구간은 실제(C1 1, C4 2)보다 많은 shelf 5구간 × 2작업이라 넉넉한 위쪽 한계
test('가장 큰 응답도 요청 한도와 시트 두 칸 안에 들어감', (t) => {
  const shortest = data.goals.map((g) => g.id).sort((a, b) => a.length - b.length)[0];
  const datas = { [PRACTICE_TASK]: data, ...Object.fromEntries(STUDY_TASKS.map((id) => [id, { ...data, id, hash: `h-${id}`, ...(DATAS[id].deliver ? { deliver: shortest } : {}) }])) };
  const TT = 4.0e12, id64 = (c) => c.repeat(64);
  const big = (entry) => {
    const ids = entry.sets[0];
    return { set_index: 0, shown: ids.map((id, pos) => ({ cand_id: id, label: 'ABC'[pos], color: '#e4572e', pos })), chosen: ids[0], t_shown: TT, t_confirm: TT + 1, decision_ms: 123456.789,
      view_changes: 10000, hidden_ms: 123456789.123, played_full: false, play_events: Array.from({ length: MAX_PLAYS }, (_, k) => ({ cand_id: ids[k % ids.length], t_start: TT + 0.123, t_end: TT + 0.456, full: false })) };
  };
  const orderOf = (d) => d.goals.map((g) => g.id).filter((g) => g !== d.deliver).sort((a, b) => b.length - a.length);   // 긴 id 먼저
  const task = (id, position) => {
    const d = datas[id], order = orderOf(d);
    return { task_id: id, position, data_version: data.version, data_hash: `h-${id}`, t_intro_shown: TT, t_intro_ack: TT + 1, intro_played_full: false, order,
      segments: legsOf(order, d.deliver).map(([from, to], i) => {
        const auto = to === d.deliver, left = order.slice(order.indexOf(to));   // deliver 로 가는 구간은 목적지를 고르지 않음(기록 없음, 시각 둘이 같음)
        return { index: i, from, to, t_goal_shown: TT, t_goal_commit: auto ? TT : TT + 1, goal_view_changes: 10000, goal_hidden_ms: 123456789.123,
          goal_events: auto ? [] : Array.from({ length: MAX_PLAYS }, (_, k) => ({ to: k === MAX_PLAYS - 1 ? to : left[k % left.length], t: TT + 0.5 })), ...big(d.segments[`${from}>${to}`]) };
      }) };
  };
  // 참가자 정보는 가장 긴 선택지(UTF-8 바이트), 경험 기간은 가장 긴 정수(ROBOT_MONTHS_MAX), 척도 문항은 가장 긴 값 null(답하지 않음, 4자), 척도 시각은 소수가 붙은 큰 숫자
  const longest = (xs) => xs.reduce((a, b) => (Buffer.byteLength(b) > Buffer.byteLength(a) ? b : a));
  const scale = (keys, t) => ({ ...Object.fromEntries(keys.map((k) => [k, null])), t_shown: t + 0.123, t_submit: t + 1.123 });
  const p = { submission_id: id64('s'), browser_id: id64('b'), session_id: id64('e'), age_range: longest(AGE_RANGES), major: longest(MAJORS), academic_status: longest(ACADEMIC_STATUS),
    major_other: '가'.repeat(100), academic_other: '가'.repeat(100), phone: '0'.repeat(40),
    robot_exp_kind: ROBOT_EXPERIENCE_KINDS.filter((k) => !['없음', '답하지 않음'].includes(k)), robot_exp_other: '가'.repeat(100), robot_exp_months: ROBOT_MONTHS_MAX, robot_use_freq: longest(ROBOT_USE_FREQ),
    robot_trust: { instrument: ROBOT_TRUST.version, ...Object.fromEntries(ROBOT_TRUST.items.map((i) => [i.key, 5])), t_shown: TT - 9 + 0.123, t_submit: TT - 8 + 0.123 }, consent: true, privacy_consent: true,
    condition: 'numbers_shown', lang: 'ko', study_version: 'x'.repeat(32), is_test: false, is_pilot: false, src: 'friend', viewport: { w: 10000, h: 10000, dpr: 2.625 },
    assignment: { source: 'server', row: 1000002, order: 'AB', tasks: [...STUDY_TASKS] }, task_order: [...STUDY_TASKS],
    practice: { task_id: PRACTICE_TASK, data_version: data.version, data_hash: data.hash, phase: 'practice', ...big(data.practice),
      check: { ...Object.fromEntries(data.metrics.flatMap((m) => [[m.key, 'unknown'], [`${m.key}_ok`, false]])), t_shown: TT + 2, t_answer: TT + 3 } },
    tasks: STUDY_TASKS.map(task),
    survey: { path_reason: 'clearance_cm', path_reason_ranking: ['clearance_cm', 'motion_cm', 'time_s', '자연스러워 보여서', '기타'], order_reason: '전체 이동이 짧아 보이는 순서', look_at: '둘 다 비슷하게', clarity: 5, security: 5, frustration: 5, free_text: '가'.repeat(500) },
    timestamps: { start: TT - 10, survey_shown: TT, survey_submit: TT + 1 }, hidden_ms: 123456789.123, user_agent: 'u'.repeat(300),
    // 문항별 시간: 모든 화면과 질문, 가장 긴 숫자(ms 는 하루 한도 바로 아래)
    item_times: itemNames(STUDY_TASKS.map((id) => legsOf(orderOf(datas[id]), datas[id].deliver).map(([, to]) => to !== datas[id].deliver))).map((item) => ({ item, t_start: TT - 86_399_999, t_end: TT, ms: 86_399_999 })),
    q_times: Object.fromEntries(Object.values(QUESTIONS).flat().map((k) => [k, { t_first: TT - 86_399_999, t_last: TT, ms: 86_399_999 }])) };
  const reasons = ['clearance_cm', 'motion_cm', 'time_s', '자연스러워 보여서', '기타'];
  p.survey.route_reviews = p.tasks.flatMap((t) => t.segments.map((s, i) => ({ task_id: t.task_id, segment_index: i, from: s.from, to: s.to, chosen: s.chosen,
    path_reason_ranking: reasons, reason_ranks: Object.fromEntries(reasons.map((k, r) => [k, r + 1])), other_reason: '가'.repeat(100), look_at: '둘 다 비슷하게', t_shown: TT + 0.123, t_submit: TT + 1.123 })));
  assert.deepEqual(validateSubmission(p, datas), []);   // 정말 받아들여지는 응답인지(공허하게 작은 응답으로 통과하지 않게)
  const body = JSON.stringify(p), bytes = Buffer.byteLength(body, 'utf8');
  t.diagnostic(`largest valid payload: ${bytes} bytes (limit ${MAX_BODY})`);
  assert.ok(bytes > 70_000, `${bytes} bytes: test payload is not near the maximum`);
  assert.ok(bytes <= MAX_BODY, `${bytes} bytes > ${MAX_BODY}`);
  assert.ok(!readJson({ body }, MAX_BODY).status);
  assert.ok(submissionRow(pickSubmission(p), 'h', 'now'), 'does not fit in two cells');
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
    assert.equal((await run(handler, validSubmission())).code, 200);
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
