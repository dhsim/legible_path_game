// POST /api/submit: 게임 한 판의 응답을 검사해 MongoDB 에 저장한다 (Vercel 서버 함수).
// 정해진 필드만 골라 저장하고 IP 같은 접속 정보는 저장하지 않는다.
// 같은 submission_id 는 한 번만 저장된다. 같은 번호로 다른 내용이 오면 409 로 거부한다.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getDb, readJson } from './_shared.js';
import { validateSubmission, pickSubmission } from '../lib/validate.js';

const paths = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  const { body: p, status, error } = readJson(req, 50_000);
  if (status) return res.status(status).json({ ok: false, error });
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
