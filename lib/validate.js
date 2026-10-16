// 응답 검사와 저장용 정리. 화면과 API 가 같은 규칙을 쓴다.
import { AGE_RANGES, ROBOT_EXP, PATH_REASONS, ORDER_REASONS, CONDITIONS, LANGS, MAX_PLAYS } from './config.js';

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x, max) => typeof x === 'string' && x.length > 0 && x.length <= max;
const isTime = (x) => Number.isFinite(x) && x > 1.6e12 && x < 4.1e12;   // epoch ms
const isLikert = (x) => Number.isInteger(x) && x >= 1 && x <= 5;
const LABELS = ['A', 'B', 'C', 'D', 'E'];

function checkShown(shown, known, where, e) {
  if (!Array.isArray(shown) || shown.length < 2 || !shown.every(isObj)) { e.push(`${where} shown invalid`); return; }
  const ids = shown.map((c) => c.cand_id), pos = shown.map((c) => c.pos), labels = shown.map((c) => c.label);
  if (new Set(ids).size !== ids.length) e.push(`${where} shown has duplicate candidates`);
  if (known && (ids.length !== known.length || !ids.every((id) => known.some((k) => k.id === id)))) e.push(`${where} shown does not match candidate set`);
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
  const shownIds = Array.isArray(s.shown) ? s.shown.map((c) => isObj(c) && c.cand_id) : [];
  if (!Array.isArray(s.play_events) || s.play_events.length > MAX_PLAYS ||
      !s.play_events.every((p) => isObj(p) && isTime(p.t_start) && (p.t_end == null || isTime(p.t_end)) && shownIds.includes(p.cand_id))) e.push(`${where} play_events invalid`);
}

// paths: make_mock_paths 형식 데이터. 있으면 목적지와 후보가 실제 데이터와 맞는지도 확인한다.
export function validateSubmission(p, paths = null) {
  const e = [];
  if (!isObj(p)) return ['payload is not an object'];
  for (const k of ['submission_id', 'browser_id', 'session_id']) if (!isStr(p[k], 64)) e.push(`${k} missing`);
  if (!isStr(p.nickname, 20) || /[\r\n]/.test(p.nickname)) e.push('nickname must be 1-20 chars');
  if (!AGE_RANGES.includes(p.age_range)) e.push('age_range invalid');
  if (!ROBOT_EXP.includes(p.robot_exp)) e.push('robot_exp invalid');
  if (!CONDITIONS.includes(p.condition)) e.push('condition invalid');
  if (!LANGS.includes(p.lang)) e.push('lang invalid');
  if (!isStr(p.study_version, 32) || !isStr(p.data_version, 32)) e.push('version missing');
  if (paths && p.data_version !== paths.version) e.push('data_version does not match server data');
  if (typeof p.is_test !== 'boolean') e.push('is_test must be boolean');

  const order = p.order;
  const goalIds = paths ? paths.goals.map((g) => g.id) : null;
  if (!Array.isArray(order) || order.length < 1 || new Set(order).size !== order.length || !order.every((x) => typeof x === 'string')) e.push('order invalid');
  else if (goalIds && (order.length !== goalIds.length || !order.every((id) => goalIds.includes(id)))) e.push('order must visit every goal once');

  if (!isObj(p.practice)) e.push('practice missing');
  else checkChoice(p.practice, paths ? paths.practice.candidates : null, 'practice', e);

  const segs = p.segments;
  if (!Array.isArray(segs) || !Array.isArray(order) || segs.length !== order.length) e.push('segments must match order');
  else segs.forEach((s, i) => {
    if (!isObj(s)) { e.push(`segment ${i} invalid`); return; }
    const from = i === 0 ? 'start' : order[i - 1];
    if (s.index !== i || s.from !== from || s.to !== order[i]) e.push(`segment ${i} endpoints do not follow order`);
    // 눌러 본 목적지 기록: 아직 안 들른 목적지만, 마지막에 누른 곳이 이 구간의 도착점
    const ge = s.goal_events, visited = order.slice(0, i);
    if (!isTime(s.t_goal_shown) || !Array.isArray(ge) || ge.length < 1 || ge.length > MAX_PLAYS ||
        !ge.every((g) => isObj(g) && isTime(g.t) && typeof g.to === 'string' && (!goalIds || goalIds.includes(g.to)) && !visited.includes(g.to)) ||
        ge[ge.length - 1].to !== s.to) e.push(`segment ${i} goal events invalid`);
    checkChoice(s, paths ? paths.segments[`${from}>${order[i]}`] || [] : null, `segment ${i}`, e);
  });

  const sv = isObj(p.survey) ? p.survey : {};
  if (!PATH_REASONS.includes(sv.path_reason)) e.push('survey.path_reason invalid');
  if (!ORDER_REASONS.includes(sv.order_reason)) e.push('survey.order_reason invalid');
  for (const k of ['clarity', 'security', 'frustration']) if (!isLikert(sv[k])) e.push(`survey.${k} must be 1-5`);
  if (sv.free_text != null && (typeof sv.free_text !== 'string' || sv.free_text.length > 500)) e.push('survey.free_text too long');

  const t = isObj(p.timestamps) ? p.timestamps : {};
  for (const k of ['start', 'survey_shown', 'survey_submit']) if (!isTime(t[k])) e.push(`timestamps.${k} invalid`);
  if (!Number.isFinite(p.hidden_ms) || p.hidden_ms < 0) e.push('hidden_ms invalid');
  if (p.user_agent != null && (typeof p.user_agent !== 'string' || p.user_agent.length > 300)) e.push('user_agent too long');
  return e;
}

// 검사를 통과한 응답에서 정해진 필드만 골라 저장용 문서를 만든다(모르는 필드와 개인정보가 섞이지 않게).
const pickChoice = (s) => ({
  shown: s.shown.map(({ cand_id, label, color, pos }) => ({ cand_id, label, color, pos })),
  chosen: s.chosen, t_shown: s.t_shown, t_confirm: s.t_confirm, decision_ms: s.decision_ms,
  play_events: s.play_events.map(({ cand_id, t_start, t_end }) => ({ cand_id: String(cand_id), t_start, t_end: Number.isFinite(t_end) ? t_end : null })),
});
export function pickSubmission(p) {
  const sv = p.survey, t = p.timestamps;
  return {
    submission_id: p.submission_id, browser_id: p.browser_id, session_id: p.session_id,
    nickname: p.nickname, age_range: p.age_range, robot_exp: p.robot_exp, condition: p.condition, lang: p.lang,
    study_version: p.study_version, data_version: p.data_version, is_test: p.is_test,
    order: [...p.order],
    practice: pickChoice(p.practice),
    segments: p.segments.map((s) => ({ index: s.index, from: s.from, to: s.to, t_goal_shown: s.t_goal_shown, goal_events: s.goal_events.map(({ to, t }) => ({ to, t })), ...pickChoice(s), played_full: !!s.played_full })),
    survey: { path_reason: sv.path_reason, order_reason: sv.order_reason, clarity: sv.clarity, security: sv.security, frustration: sv.frustration, free_text: sv.free_text || '' },
    timestamps: { start: t.start, survey_shown: t.survey_shown, survey_submit: t.survey_submit },
    hidden_ms: p.hidden_ms,
    user_agent: p.user_agent || '',
  };
}

// 시작 등록(/api/start). 중도 이탈을 세려고 익명 번호와 버전만 받는다.
export function validateStart(p) {
  if (!isObj(p)) return ['payload is not an object'];
  const e = [];
  for (const k of ['browser_id', 'session_id']) if (!isStr(p[k], 64)) e.push(`${k} missing`);
  if (!CONDITIONS.includes(p.condition)) e.push('condition invalid');
  if (!LANGS.includes(p.lang)) e.push('lang invalid');
  if (!isStr(p.study_version, 32) || !isStr(p.data_version, 32)) e.push('version missing');
  if (typeof p.is_test !== 'boolean') e.push('is_test must be boolean');
  if (!isTime(p.t_start)) e.push('t_start invalid');
  return e;
}
export const pickStart = (p) => ({
  session_id: p.session_id, browser_id: p.browser_id, condition: p.condition, lang: p.lang,
  study_version: p.study_version, data_version: p.data_version, is_test: p.is_test, t_start: p.t_start,
});
