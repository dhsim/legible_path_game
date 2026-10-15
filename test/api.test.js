import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/submit.js';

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
