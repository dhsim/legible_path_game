// POST /api/start: 게임을 시작한 세션을 Google 시트 sessions 탭에 한 행으로 남긴다. 제출(submissions)이 없는 세션이 중도 이탈이다.
// 익명 번호와 버전만 저장하고 IP 같은 접속 정보는 저장하지 않는다.
// 붙인 행 번호(row)와 그 번호로 정한 작업 순서(order: 'AB'|'BA', lib/config.js taskOrderForRow)를 돌려준다. 화면은 이 순서로 작업을 하고 응답에 함께 저장한다.
// ponytail: 시트에는 고유 키가 없어 재시도하면 같은 session_id 행이 여러 개 생길 수 있다(앞 요청이 저장됐는데 응답만 끊긴 경우). 그때 화면은
// 마지막으로 받은 행의 순서를 쓰고 그 행 번호를 응답에 남기므로, 분석은 제출의 assignment.row 를 기준으로 하고 sessions 는 session_id 마다 첫 행만 센다.
// 중복 행도 배정 칸 하나를 차지해 4명 묶음의 균형이 조금 어긋날 수 있다. sessions 탭은 행 번호가 배정이므로 정렬하거나 행을 지우지 않는다.
import { appendSheetRow, readJson, sheetConfigured } from './_shared.js';
import { validateStart, pickStart, startRow } from '../lib/validate.js';
import { taskOrderForRow } from '../lib/config.js';

// 'sessions!A7:L7' → 7. 못 읽으면 null(화면이 무작위 순서로 대신함)
export const appendedRow = (resp) => { const m = /![A-Z]+(\d+)/.exec(resp?.updates?.updatedRange ?? ''); return m ? Number(m[1]) : null; };

// 시작 본문 한도(UTF-8 바이트): 받아들이는 가장 큰 본문(id 64자, 판 32자, 작업 id 32자 두 개)도 이 안에 든다. 측정: test/api.test.js '가장 큰 응답' (node --test test/api.test.js)
export const MAX_START_BODY = 2_000;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  const { body: p, status, error } = readJson(req, MAX_START_BODY);
  if (status) return res.status(status).json({ ok: false, error });
  const errors = validateStart(p);
  if (errors.length) return res.status(400).json({ ok: false, errors });
  if (!sheetConfigured()) return res.status(500).json({ ok: false, error: 'server not configured' });

  let row;
  try {
    row = appendedRow(await appendSheetRow('sessions', startRow(pickStart(p), new Date().toISOString())));
  } catch (e) {
    console.error('start save failed:', e?.message);
    return res.status(500).json({ ok: false, error: 'save failed' });
  }
  const order = taskOrderForRow(row);
  if (!order) console.warn('start saved but row number unreadable');
  return res.status(200).json(order ? { ok: true, row, order } : { ok: true, row: null, order: null });
}
