// POST /api/submit: 게임 한 판의 응답을 검사해 Google 시트 submissions 탭에 한 행으로 저장한다 (Vercel 서버 함수).
// 정해진 필드만 골라 저장하고 IP 같은 접속 정보는 저장하지 않는다. 선택별 행은 분석할 때 payload 열을 펼쳐 만든다.
// ponytail: 시트에는 고유 키가 없어 같은 submission_id 를 막지 못한다(읽고 쓰기가 원자적이지 않음). 화면은 같은 내용만 재전송하므로
// 분석에서 submission_id 마다 첫 행만 쓰고, payload_hash 가 다른 행이 있으면 따로 확인한다.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { appendSheetRow, readJson, sheetConfigured } from './_shared.js';
import { validateSubmission, pickSubmission, submissionRow, CELL_MAX } from '../lib/validate.js';

// 작업 데이터 파일 전부(작업 목록 index.json 에 있는 것). 파일 이름이 실행 중에 정해져 배포 함수에 이 폴더가 들어가도록 vercel.json 의 includeFiles 에 적어 둠
// ref: https://vercel.com/docs/project-configuration/vercel-json (functions.includeFiles: 함수에 넣을 파일 glob)
const DIR = new URL('../public/data/tasks/', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));
export const DATAS = Object.fromEntries(read('index.json').tasks.map((t) => [t.id, read(t.file)]));

// 요청 크기 한도(UTF-8 바이트): 시트 두 칸(payload_1, payload_2)에 들어가는 글자 수. 검사를 통과하는 가장 큰 응답(작업 2개 × 목적지 5곳, 문항별 시간,
// 화면마다 재생·목적지 바꾸기 기록 MAX_PLAYS 개, 설문 글 500자, 가장 긴 참가자 정보와 게임 전 척도 문항 13개)가 80,198 바이트(C1,C4)라 그보다 크고, 이보다 큰 응답은 어차피 시트에 다 들어가지 않는다.
// 측정: test/api.test.js '가장 큰 응답' (node --test test/api.test.js)
// 1.4: 로컬 재설계 기록(기타 서술, 로봇 기대 6문항, 경로 다시 보기 답)을 넣은 가장 큰 응답 75,787 바이트(shelf 5구간 × 2작업으로 넉넉하게 잼)
export const MAX_BODY = 2 * CELL_MAX;
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  const { body: p, status, error } = readJson(req, MAX_BODY);
  if (status) return res.status(status).json({ ok: false, error });
  const errors = validateSubmission(p, DATAS);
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
