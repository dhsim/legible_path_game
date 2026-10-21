// POST /api/start: 게임을 시작한 세션을 Google 시트 sessions 탭에 한 행으로 남긴다. 제출(submissions)이 없는 세션이 중도 이탈이다.
// 익명 번호와 버전만 저장하고 IP 같은 접속 정보는 저장하지 않는다.
// ponytail: 시트에는 고유 키가 없어 재시도하면 같은 session_id 행이 여러 개 생길 수 있다. 분석에서 session_id 마다 첫 행만 쓴다.
import { appendSheetRow, readJson, sheetConfigured } from './_shared.js';
import { validateStart, pickStart, startRow } from '../lib/validate.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  const { body: p, status, error } = readJson(req, 2_000);
  if (status) return res.status(status).json({ ok: false, error });
  const errors = validateStart(p);
  if (errors.length) return res.status(400).json({ ok: false, errors });
  if (!sheetConfigured()) return res.status(500).json({ ok: false, error: 'server not configured' });

  try {
    await appendSheetRow('sessions', startRow(pickStart(p), new Date().toISOString()));
  } catch (e) {
    console.error('start save failed:', e?.message);
    return res.status(500).json({ ok: false, error: 'save failed' });
  }
  return res.status(200).json({ ok: true });
}
