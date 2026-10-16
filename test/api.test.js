import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/submit.js';
import { readFileSync } from 'node:fs';
import { setDbForTest } from '../api/_shared.js';
import start from '../api/start.js';

function call(method, body) {
  const res = { code: 0, json: null, status(c) { this.code = c; return this; }, json(j) { this.json = j; return this; } };
  return handler({ method, body }, res).then(() => res);
}

test('GET 은 405', async () => assert.equal((await call('GET')).code, 405));
test('깨진 JSON 은 400', async () => assert.equal((await call('POST', '{')).code, 400));
test('형식이 틀린 응답은 DB 전에 400', async () => {
  const r = await call('POST', { nickname: '' });
  assert.equal(r.code, 400);
  assert.ok(r.json.errors.length > 0);
});
test('50KB 를 넘는 요청은 413', async () => assert.equal((await call('POST', { pad: 'x'.repeat(60000) })).code, 413));
test('구조가 깨진 요청도 500 이 아니라 400', async () => assert.equal((await call('POST', { segments: [null], order: ['G1'] })).code, 400));
test('글자 수는 작아도 바이트로 50KB 를 넘으면 413', async () => assert.equal((await call('POST', { pad: '가'.repeat(20000) })).code, 413));

// 가짜 DB 로 저장 분기를 시험한다(실제 MongoDB 없이)

const data = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
const T = 1.79e12;
function fakeDb({ fail = false } = {}) {
  const rows = new Map();
  return { rows, collection: (name) => ({
    insertOne: async (d) => {
      if (fail) throw new Error('db down');
      if (rows.has(name + d._id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
      rows.set(name + d._id, d);
    },
    findOne: async (q) => rows.get(name + q._id) ?? null,
  }) };
}
function choice(cands, t) {
  const shown = cands.map((c, pos) => ({ cand_id: c.id, label: 'ABC'[pos], color: '#e4572e', pos }));
  return { shown, chosen: cands[0].id, t_shown: t, t_confirm: t + 3000, decision_ms: 1500, play_events: [{ cand_id: cands[0].id, t_start: t + 500, t_end: t + 2000 }] };
}
function validSubmission() {
  const order = data.goals.map((g) => g.id);
  return { submission_id: 'sub-db', browser_id: 'br', session_id: 'se', nickname: 'n', age_range: '20대', robot_exp: '조금', condition: 'numbers_shown', lang: 'en',
    study_version: 'test', data_version: data.version, is_test: true, order,
    practice: { phase: 'practice', ...choice(data.practice.candidates, T - 9000) },
    segments: order.map((to, i) => { const from = i ? order[i - 1] : 'start'; return { index: i, from, to, t_goal_shown: T + i * 4000 - 900, goal_events: [{ to, t: T + i * 4000 - 300 }], ...choice(data.segments[`${from}>${to}`], T + i * 4000) }; }),
    survey: { path_reason: '이동 시간', order_reason: '가까운 순서', clarity: 4, security: 5, frustration: 1, free_text: '' },
    timestamps: { start: T - 10000, survey_shown: T + 20000, survey_submit: T + 30000 }, hidden_ms: 0 };
}
async function withDb(db, fn) {
  process.env.MONGODB_URI = 'fake'; setDbForTest(db);
  try { await fn(); } finally { delete process.env.MONGODB_URI; setDbForTest(null); }
}
const run = (h, body) => { const res = { code: 0, status(c) { this.code = c; return this; }, json() { return this; } }; return h({ method: 'POST', body }, res).then(() => res.code); };

test('제출: 저장 200, 같은 내용 재전송 200, 다른 내용 409', () => withDb(fakeDb(), async () => {
  const p = validSubmission();
  assert.equal(await run(handler, p), 200);
  assert.equal(await run(handler, p), 200);
  p.survey.clarity = 1;
  assert.equal(await run(handler, p), 409);
}));
test('제출: DB 오류는 500', () => withDb(fakeDb({ fail: true }), async () => assert.equal(await run(handler, validSubmission()), 500)));
test('시작 등록: 저장 200, 재전송 200, 형식 오류 400, DB 오류 500', async () => {
  const s = { session_id: 'se', browser_id: 'br', condition: 'numbers_shown', lang: 'ko', study_version: 'test', data_version: data.version, is_test: true, t_start: T };
  const db = fakeDb();
  await withDb(db, async () => {
    assert.equal(await run(start, s), 200);
    assert.equal(await run(start, s), 200);
    assert.equal(db.rows.size, 1);
    assert.equal([...db.rows.values()][0].lang, 'ko');
    assert.equal(await run(start, { ...s, session_id: 'se2', lang: 'jp' }), 400);
    assert.equal(await run(start, { ...s, session_id: '' }), 400);
  });
  await withDb(fakeDb({ fail: true }), async () => assert.equal(await run(start, s), 500));
});
