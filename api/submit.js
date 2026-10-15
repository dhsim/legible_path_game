// POST /api/submit: 게임 한 판의 응답을 검사해 MongoDB 에 저장한다 (Vercel 서버 함수).
// 정해진 필드만 골라 저장하고 IP 같은 접속 정보는 저장하지 않는다.
// 같은 submission_id 는 한 번만 저장된다. 같은 번호로 다른 내용이 오면 409 로 거부한다.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { validateSubmission, pickSubmission } from '../lib/validate.js';

const MAX_BYTES = 50_000;
const paths = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));
let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = new MongoClient(process.env.MONGODB_URI).connect()
      .then((c) => c.db(process.env.MONGODB_DB || 'legible_path_game'))
      .catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? null);
  if (Buffer.byteLength(raw, 'utf8') > MAX_BYTES) return res.status(413).json({ ok: false, error: 'payload too large' });
  let p;
  try { p = JSON.parse(raw); } catch { return res.status(400).json({ ok: false, error: 'invalid json' }); }
  const errors = validateSubmission(p, paths);
  if (errors.length) return res.status(400).json({ ok: false, errors });
  if (!process.env.MONGODB_URI) return res.status(500).json({ ok: false, error: 'server not configured' });

  const doc = pickSubmission(p);
  const payload_hash = createHash('sha256').update(JSON.stringify(doc)).digest('hex');
  try {
    const col = (await getDb()).collection('submissions');
    try {
      await col.insertOne({ _id: doc.submission_id, ...doc, payload_hash, received_at: new Date() });
    } catch (e) {
      if (e?.code !== 11000) throw e;   // 11000 = 같은 submission_id 가 이미 있음
      const prev = await col.findOne({ _id: doc.submission_id }, { projection: { payload_hash: 1 } });
      if (prev?.payload_hash !== payload_hash) return res.status(409).json({ ok: false, error: 'different content for the same submission_id' });
    }
  } catch (e) {
    console.error('save failed:', e?.message);
    return res.status(500).json({ ok: false, error: 'save failed' });
  }
  return res.status(200).json({ ok: true });
}
