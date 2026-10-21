// POST /api/submit: 게임 한 판의 응답을 검사해 Google 시트 submissions 탭에 한 행으로 저장한다 (Vercel 서버 함수).
// 정해진 필드만 골라 저장하고 IP 같은 접속 정보는 저장하지 않는다. 선택별 행은 분석할 때 payload 열을 펼쳐 만든다.
// ponytail: 시트에는 고유 키가 없어 같은 submission_id 를 막지 못한다(읽고 쓰기가 원자적이지 않음). 화면은 같은 내용만 재전송하므로
// 분석에서 submission_id 마다 첫 행만 쓰고, payload_hash 가 다른 행이 있으면 따로 확인한다.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { appendSheetRow, readJson, sheetConfigured } from './_shared.js';
import { validateSubmission, pickSubmission, submissionRow } from '../lib/validate.js';

const paths = JSON.parse(readFileSync(new URL('../public/data/paths.json', import.meta.url), 'utf8'));

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  const { body: p, status, error } = readJson(req, 50_000);
  if (status) return res.status(status).json({ ok: false, error });
  const errors = validateSubmission(p, paths);
  if (errors.length) return res.status(400).json({ ok: false, errors });
  if (!sheetConfigured()) return res.status(500).json({ ok: false, error: 'server not configured' });

  const doc = pickSubmission(p);
  const payload_hash = createHash('sha256').update(JSON.stringify(doc)).digest('hex');
  const row = submissionRow(doc, payload_hash, new Date().toISOString());
  if (!row) return res.status(413).json({ ok: false, error: 'payload too large for the sheet' });
  try {
    await appendSheetRow('submissions', row);
  } catch (e) {
    console.error('save failed:', e?.message);
    return res.status(500).json({ ok: false, error: 'save failed' });
  }
  return res.status(200).json({ ok: true });
}
