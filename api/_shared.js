// 서버 함수가 함께 쓰는 것: MongoDB 연결과 요청 본문 읽기. 이름이 _ 로 시작해 Vercel 이 주소로 열지 않는다.
import { MongoClient } from 'mongodb';

let dbPromise = null;

export function getDb() {
  if (!dbPromise) {
    dbPromise = new MongoClient(process.env.MONGODB_URI).connect()
      .then((c) => c.db(process.env.MONGODB_DB || 'legible_path_game'))
      .catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}

// 테스트에서 가짜 DB 를 넣을 때만 쓴다
export function setDbForTest(db) { dbPromise = db ? Promise.resolve(db) : null; }

// 본문을 JSON 으로 읽는다. 크기는 UTF-8 바이트로 센다. 실패하면 { status, error }.
export function readJson(req, maxBytes) {
  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? null);
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) return { status: 413, error: 'payload too large' };
  try { return { body: JSON.parse(raw) }; } catch { return { status: 400, error: 'invalid json' }; }
}
