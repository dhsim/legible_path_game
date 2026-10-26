// 응답 검사와 저장용 정리. 화면과 API 가 같은 규칙을 쓴다.
import { AGE_RANGES, ROBOT_EXP, PATH_REASONS, ORDER_REASONS, LOOK_AT, CONDITIONS, LANGS, SOURCES, MAX_PLAYS, SHEET_GOALS } from './config.js';
import { validateItemTimes, pickItemTimes, timingCols } from './item_times.js';

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x, max) => typeof x === 'string' && x.length > 0 && x.length <= max;
const isTime = (x) => Number.isFinite(x) && x > 1.6e12 && x < 4.1e12;   // epoch ms
const isCount = (x) => Number.isInteger(x) && x >= 0 && x <= 10000;
const isLikert = (x) => x === null || (Number.isInteger(x) && x >= 1 && x <= 5);   // null = 답하지 않음
const isSrc = (x) => x === '' || SOURCES.includes(x);   // 정해 둔 모집 경로만(임의 글자 저장 방지)
const LABELS = ['A', 'B', 'C', 'D', 'E'];
const sameIds = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const CHECK = [['fastest', 'time_s', -1], ['least_motion', 'motion_cm', -1], ['farthest', 'clearance_cm', 1]];   // 확인 문제: [답 이름, 카드 숫자, 좋은 방향]

// known: 이 화면에 보여야 했던 카드 id 목록(경로 데이터의 해당 묶음). 없으면 데이터 대조 없이 형식만 본다.
function checkShown(shown, known, where, e) {
  if (!Array.isArray(shown) || shown.length < 2 || !shown.every(isObj)) { e.push(`${where} shown invalid`); return; }
  const ids = shown.map((c) => c.cand_id), pos = shown.map((c) => c.pos), labels = shown.map((c) => c.label);
  if (new Set(ids).size !== ids.length) e.push(`${where} shown has duplicate candidates`);
  if (known && !sameIds(ids, known)) e.push(`${where} shown does not match candidate set`);
  // 위치가 0..n-1 정수일 때만 이름(A/B/C)을 위치로 찾는다(이상한 값이 문자열 변환 중 예외를 내지 않게)
  if (!pos.every(Number.isInteger) || [...pos].sort((a, b) => a - b).some((p, i) => p !== i)) e.push(`${where} shown positions invalid`);
  else if (!labels.every((l, i) => l === LABELS[pos[i]])) e.push(`${where} shown labels invalid`);
  if (!shown.every((c) => typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color))) e.push(`${where} shown colors invalid`);
}

function checkChoice(s, known, where, e) {
  checkShown(s.shown, known, where, e);
  if (!Array.isArray(s.shown) || !s.shown.some((c) => isObj(c) && c.cand_id === s.chosen)) e.push(`${where} chosen was not shown`);
  if (!isTime(s.t_shown) || !isTime(s.t_confirm) || s.t_confirm < s.t_shown) e.push(`${where} times invalid`);
  if (!Number.isFinite(s.decision_ms) || s.decision_ms < 0) e.push(`${where} decision_ms invalid`);
  if (!isCount(s.view_changes) || !Number.isFinite(s.hidden_ms) || s.hidden_ms < 0) e.push(`${where} view/hidden invalid`);
  const shownIds = Array.isArray(s.shown) ? s.shown.map((c) => isObj(c) && c.cand_id) : [];
  if (!Array.isArray(s.play_events) || s.play_events.length > MAX_PLAYS ||
      !s.play_events.every((p) => isObj(p) && isTime(p.t_start) && (p.t_end == null || isTime(p.t_end)) && typeof p.full === 'boolean' && shownIds.includes(p.cand_id))) e.push(`${where} play_events invalid`);
}

// 경로 데이터의 구간(또는 연습)에서 set_index 번째 카드 묶음의 id 목록
const setIds = (entry, i) => (entry && Array.isArray(entry.sets) && Number.isInteger(i) ? entry.sets[i] : undefined);

// paths: public/data/paths.json 형식. 있으면 목적지, 카드 묶음, 데이터 판이 실제 데이터와 맞는지도 확인한다.
export function validateSubmission(p, paths = null) {
  const e = [];
  if (!isObj(p)) return ['payload is not an object'];
  for (const k of ['submission_id', 'browser_id', 'session_id']) if (!isStr(p[k], 64)) e.push(`${k} missing`);
  if (!isStr(p.nickname, 20) || /[\r\n]/.test(p.nickname)) e.push('nickname must be 1-20 chars');
  if (!AGE_RANGES.includes(p.age_range)) e.push('age_range invalid');
  if (!ROBOT_EXP.includes(p.robot_exp)) e.push('robot_exp invalid');
  if (p.consent !== true) e.push('consent missing');
  if (!CONDITIONS.includes(p.condition)) e.push('condition invalid');
  if (!LANGS.includes(p.lang)) e.push('lang invalid');
  if (!isStr(p.study_version, 32) || !isStr(p.data_version, 32) || !isStr(p.data_hash, 64)) e.push('version missing');
  if (paths && (p.data_version !== paths.version || p.data_hash !== paths.hash)) e.push('data_version does not match server data');
  if (typeof p.is_test !== 'boolean' || !isSrc(p.src) || p.is_pilot !== (p.src === 'pilot')) e.push('is_test/is_pilot/src invalid');
  const v = p.viewport;
  if (!isObj(v) || !isCount(v.w) || !isCount(v.h) || !Number.isFinite(v.dpr) || v.dpr <= 0 || v.dpr > 10) e.push('viewport invalid');

  const order = p.order;
  const goalIds = paths ? paths.goals.map((g) => g.id) : null;
  if (!Array.isArray(order) || order.length < 1 || new Set(order).size !== order.length || !order.every((x) => typeof x === 'string')) e.push('order invalid');
  else if (goalIds && (order.length !== goalIds.length || !order.every((id) => goalIds.includes(id)))) e.push('order must visit every goal once');

  const pr = p.practice;
  if (!isObj(pr)) e.push('practice missing');
  else {
    const known = paths ? setIds(paths.practice, pr.set_index) : null;
    if (paths && !known) e.push('practice set_index invalid');
    checkChoice(pr, known, 'practice', e);
    // 확인 문제(숫자를 보여 준 조건만, 설문을 낸 뒤): 연습 카드에서 이동 시간이 가장 짧은, 툴 끝 이동 거리가 가장 짧은, 최소 여유 거리가 가장 큰
    // 카드를 보여 준 이름(A/B/C)이나 'unknown' 으로 답한다. 경로 데이터가 있으면 정답 여부를 서버에서 다시 계산해 맞춰 본다(동점이면 어느 쪽이든 정답).
    const c = pr.check, shownLabels = Array.isArray(pr.shown) ? pr.shown.map((x) => isObj(x) && x.label) : [];
    const okAns = (x) => x === 'unknown' || shownLabels.includes(x);
    const surveyAt = isObj(p.timestamps) ? p.timestamps.survey_submit : NaN;
    if (p.condition !== 'numbers_shown') { if (c != null) e.push('practice check invalid'); }
    else if (!isObj(c) || !CHECK.every(([k]) => okAns(c[k]) && typeof c[`${k}_ok`] === 'boolean') ||
      !isTime(c.t_shown) || !isTime(c.t_answer) || c.t_answer < c.t_shown || !(c.t_shown >= surveyAt)) e.push('practice check invalid');
    else if (paths && known && Array.isArray(pr.shown)) {
      const cs = pr.shown.map((s) => isObj(s) && paths.practice.cards.find((k) => k.id === s.cand_id));
      const best = (key, sign) => {
        if (!cs.every((k) => k && Number.isFinite(k[key]))) return null;
        const top = sign * Math.max(...cs.map((k) => sign * k[key]));
        return pr.shown.filter((s, i) => cs[i][key] === top).map((s) => s.label);
      };
      // 카드 숫자가 빠져 정답을 다시 계산할 수 없으면 맞춰 볼 수 없으므로 받지 않는다
      if (CHECK.some(([k, key, sign]) => { const b = best(key, sign); return !b || c[`${k}_ok`] !== b.includes(c[k]); })) e.push('practice check invalid');
    }
  }

  const segs = p.segments;
  if (!Array.isArray(segs) || !Array.isArray(order) || segs.length !== order.length) e.push('segments must match order');
  else segs.forEach((s, i) => {
    if (!isObj(s)) { e.push(`segment ${i} invalid`); return; }
    const from = i === 0 ? 'start' : order[i - 1];
    if (s.index !== i || s.from !== from || s.to !== order[i]) e.push(`segment ${i} endpoints do not follow order`);
    // 눌러 본 목적지 기록: 아직 안 들른 목적지만, 마지막에 누른 곳이 확정한 도착점
    const ge = s.goal_events, visited = order.slice(0, i);
    if (!isCount(s.goal_view_changes) || !Number.isFinite(s.goal_hidden_ms) || s.goal_hidden_ms < 0) e.push(`segment ${i} goal view/hidden invalid`);
    if (!isTime(s.t_goal_shown) || !isTime(s.t_goal_commit) || s.t_goal_commit < s.t_goal_shown || !Array.isArray(ge) || ge.length < 1 || ge.length > MAX_PLAYS ||
        !ge.every((g) => isObj(g) && isTime(g.t) && typeof g.to === 'string' && (!goalIds || goalIds.includes(g.to)) && !visited.includes(g.to)) ||
        ge[ge.length - 1].to !== s.to) e.push(`segment ${i} goal events invalid`);
    const known = paths ? setIds(paths.segments[`${from}>${order[i]}`], s.set_index) : null;
    if (paths && !known) e.push(`segment ${i} set_index invalid`);
    checkChoice(s, known, `segment ${i}`, e);
  });

  const sv = isObj(p.survey) ? p.survey : {};
  if (!PATH_REASONS.includes(sv.path_reason)) e.push('survey.path_reason invalid');
  if (!ORDER_REASONS.includes(sv.order_reason)) e.push('survey.order_reason invalid');
  if (!LOOK_AT.includes(sv.look_at)) e.push('survey.look_at invalid');
  for (const k of ['clarity', 'security', 'frustration']) if (!isLikert(sv[k])) e.push(`survey.${k} must be 1-5 or null`);
  if (sv.free_text != null && (typeof sv.free_text !== 'string' || sv.free_text.length > 500)) e.push('survey.free_text too long');

  const t = isObj(p.timestamps) ? p.timestamps : {};
  for (const k of ['start', 'survey_shown', 'survey_submit']) if (!isTime(t[k])) e.push(`timestamps.${k} invalid`);
  if (!Number.isFinite(p.hidden_ms) || p.hidden_ms < 0) e.push('hidden_ms invalid');
  if (p.user_agent != null && (typeof p.user_agent !== 'string' || p.user_agent.length > 300)) e.push('user_agent too long');
  validateItemTimes(p, Array.isArray(p.segments) ? p.segments.length : 0, e);   // 문항별 걸린 시간(lib/item_times.js)
  return e;
}

// 검사를 통과한 응답에서 정해진 필드만 골라 저장용 문서를 만든다(모르는 필드와 개인정보가 섞이지 않게).
const pickChoice = (s) => ({
  set_index: s.set_index,
  shown: s.shown.map(({ cand_id, label, color, pos }) => ({ cand_id, label, color, pos })),
  chosen: s.chosen, t_shown: s.t_shown, t_confirm: s.t_confirm, decision_ms: s.decision_ms,
  play_events: s.play_events.map(({ cand_id, t_start, t_end, full }) => ({ cand_id: String(cand_id), t_start, t_end: Number.isFinite(t_end) ? t_end : null, full: !!full })),
  view_changes: s.view_changes, hidden_ms: s.hidden_ms,
});
export function pickSubmission(p) {
  const sv = p.survey, t = p.timestamps, c = p.practice.check;
  return {
    submission_id: p.submission_id, browser_id: p.browser_id, session_id: p.session_id,
    nickname: p.nickname, age_range: p.age_range, robot_exp: p.robot_exp, consent: true, condition: p.condition, lang: p.lang,
    study_version: p.study_version, data_version: p.data_version, data_hash: p.data_hash, is_test: p.is_test, is_pilot: p.is_pilot, src: p.src,
    viewport: { w: p.viewport.w, h: p.viewport.h, dpr: p.viewport.dpr },
    order: [...p.order],
    practice: { ...pickChoice(p.practice), played_full: !!p.practice.played_full, check: c ? { ...Object.fromEntries(CHECK.flatMap(([k]) => [[k, c[k]], [`${k}_ok`, c[`${k}_ok`]]])), t_shown: c.t_shown, t_answer: c.t_answer } : null },
    segments: p.segments.map((s) => ({ index: s.index, from: s.from, to: s.to, t_goal_shown: s.t_goal_shown, t_goal_commit: s.t_goal_commit, goal_events: s.goal_events.map(({ to, t }) => ({ to, t })),
      goal_view_changes: s.goal_view_changes, goal_hidden_ms: s.goal_hidden_ms, ...pickChoice(s), played_full: !!s.played_full })),
    survey: { path_reason: sv.path_reason, order_reason: sv.order_reason, look_at: sv.look_at, clarity: sv.clarity, security: sv.security, frustration: sv.frustration, free_text: sv.free_text || '' },
    timestamps: { start: t.start, survey_shown: t.survey_shown, survey_submit: t.survey_submit },
    hidden_ms: p.hidden_ms,
    ...pickItemTimes(p),
    user_agent: p.user_agent || '',
  };
}

// 시작 등록(/api/start). 중도 이탈을 세려고 익명 번호와 버전, 모집 경로만 받는다.
export function validateStart(p) {
  if (!isObj(p)) return ['payload is not an object'];
  const e = [];
  for (const k of ['browser_id', 'session_id']) if (!isStr(p[k], 64)) e.push(`${k} missing`);
  if (!CONDITIONS.includes(p.condition)) e.push('condition invalid');
  if (!LANGS.includes(p.lang)) e.push('lang invalid');
  if (!isStr(p.study_version, 32) || !isStr(p.data_version, 32)) e.push('version missing');
  if (typeof p.is_test !== 'boolean' || !isSrc(p.src) || p.is_pilot !== (p.src === 'pilot')) e.push('is_test/is_pilot/src invalid');
  if (!isTime(p.t_start)) e.push('t_start invalid');
  return e;
}
export const pickStart = (p) => ({
  session_id: p.session_id, browser_id: p.browser_id, condition: p.condition, lang: p.lang,
  study_version: p.study_version, data_version: p.data_version, is_test: p.is_test, is_pilot: p.is_pilot, src: p.src, t_start: p.t_start,
});

// Google 시트 행(열 순서 = SHEET_HEADERS). 시트 주인은 탭 첫 행에 이 이름을 넣는다(npm run sheet:headers).
// 한 셀은 50,000자까지라 응답 전체(payload)는 45,000자씩 나눠 payload_1, payload_2 에 넣고, 이어 붙여 JSON 으로 읽는다.
// ref: https://support.google.com/drive/answer/37603 (시트 한도)
const CELL_MAX = 45_000;
const START_COLS = ['session_id', 'browser_id', 'condition', 'lang', 'study_version', 'data_version', 'is_test', 'is_pilot', 'src', 't_start'];
const SUB_COLS = [
  ['submission_id', (d) => d.submission_id], ['session_id', (d) => d.session_id], ['browser_id', (d) => d.browser_id],
  ['study_version', (d) => d.study_version], ['data_version', (d) => d.data_version], ['data_hash', (d) => d.data_hash],
  ['condition', (d) => d.condition], ['lang', (d) => d.lang], ['is_test', (d) => d.is_test], ['is_pilot', (d) => d.is_pilot], ['src', (d) => d.src],
  ['nickname', (d) => d.nickname], ['age_range', (d) => d.age_range], ['robot_exp', (d) => d.robot_exp],
  ['order', (d) => d.order.join('|')], ['n_segments', (d) => d.segments.length],
  ...['path_reason', 'order_reason', 'look_at', 'clarity', 'security', 'frustration', 'free_text'].map((k) => [k, (d) => d.survey[k]]),
  ['t_start', (d) => d.timestamps.start], ['t_survey_submit', (d) => d.timestamps.survey_submit], ['hidden_ms', (d) => d.hidden_ms],
  ['viewport', (d) => `${d.viewport.w}x${d.viewport.h}@${d.viewport.dpr}`], ['user_agent', (d) => d.user_agent],
  ...timingCols(SHEET_GOALS),   // 문항별 걸린 시간(ms)과 시작·끝 시각(epoch ms). 열 이름은 lib/item_times.js
];
export const SHEET_HEADERS = {
  sessions: ['received_at', ...START_COLS],
  submissions: ['received_at', 'payload_hash', ...SUB_COLS.map(([k]) => k), 'payload_1', 'payload_2'],
};
const cell = (v) => (v == null ? '' : v);   // null 을 그대로 보내면 시트 API 가 그 칸을 건너뛴다
export const startRow = (doc, receivedAt) => [receivedAt, ...START_COLS.map((k) => cell(doc[k]))];
// 칸에 다 안 들어가면 null(호출한 쪽이 413 으로 거절)
export function submissionRow(doc, payloadHash, receivedAt) {
  const json = JSON.stringify(doc);
  const cut = /[\uD800-\uDBFF]/.test(json[CELL_MAX - 1] ?? '') ? CELL_MAX - 1 : CELL_MAX;   // 이모지(서로게이트 쌍)를 반으로 자르지 않게
  if (json.length - cut > CELL_MAX) return null;
  return [receivedAt, payloadHash, ...SUB_COLS.map(([, f]) => cell(f(doc))), json.slice(0, cut), json.slice(cut)];
}
