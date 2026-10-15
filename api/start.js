// POST /api/start: 게임을 시작한 세션을 등록한다. 제출(submissions)이 없는 세션이 중도 이탈이다.
// 익명 번호와 버전만 저장하고 IP 같은 접속 정보는 저장하지 않는다. 같은 session_id 는 한 번만 저장된다.
import { getDb, readJson } from './_shared.js';
import { validateStart, pickStart } from '../lib/validate.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  const { body: p, status, error } = readJson(req, 2_000);
  if (status) return res.status(status).json({ ok: false, error });
  const errors = validateStart(p);
  if (errors.length) return res.status(400).json({ ok: false, errors });
  if (!process.env.MONGODB_URI) return res.status(500).json({ ok: false, error: 'server not configured' });

  const doc = pickStart(p);
  try {
    await (await getDb()).collection('sessions').insertOne({ _id: doc.session_id, ...doc, received_at: new Date() });
  } catch (e) {
    if (e?.code !== 11000) {   // 11000 = 이미 등록된 세션(재시도), 성공으로 본다
      console.error('start save failed:', e?.message);
      return res.status(500).json({ ok: false, error: 'save failed' });
    }
  }
  return res.status(200).json({ ok: true });
}
