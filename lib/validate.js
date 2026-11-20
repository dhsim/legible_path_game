// 응답 검사와 저장용 정리. 화면과 API 가 같은 규칙을 쓴다.
import { AGE_RANGES, MAJORS, ACADEMIC_STATUS, ROBOT_MONTHS_MAX, ROBOT_EXPERIENCE_KINDS, ROBOT_USE_FREQ, ATI, ATTN, ATI_PAGE, PTT, PATH_REASONS, ORDER_REASONS, LOOK_AT, CONDITIONS, LANGS, SOURCES, MAX_PLAYS, MAX_TASKS,
  STUDY_TASKS, PRACTICE_TASK, taskOrderForRow, SHEET_SEGMENTS } from './config.js';
import { scaleMean } from './scoring.js';
import { validateItemTimes, pickItemTimes, timingCols } from './item_times.js';

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x, max) => typeof x === 'string' && x.length > 0 && x.length <= max;
const isTime = (x) => Number.isFinite(x) && x > 1.6e12 && x < 4.1e12;   // epoch ms
const isCount = (x) => Number.isInteger(x) && x >= 0 && x <= 10000;
const isScale = (x, n) => x === null || (Number.isInteger(x) && x >= 1 && x <= n);   // null = 답하지 않음
const isLikert = (x) => isScale(x, 5);
export const isMonths = (x) => x === null || (Number.isInteger(x) && x >= 0 && x <= ROBOT_MONTHS_MAX);   // 개월 수 정수, null = 답하지 않음
const PTT_PAGE = PTT.items.map((i) => i.key);
const isSrc = (x) => x === '' || SOURCES.includes(x);   // 정해 둔 모집 경로만(임의 글자 저장 방지)
const LABELS = ['A', 'B', 'C', 'D', 'E'];
const sameIds = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
const isTaskId = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(x);
const ORDERS = ['AB', 'BA'], SOURCES_ASSIGN = ['server', 'fallback'];
// 확인 문제 답의 키: 연습 카드 지표 key 마다 답(A/B/C 나 'unknown')과 정답 여부(key_ok), 그리고 시각 두 개
const checkKeys = (metrics) => [...metrics.flatMap((m) => [m.key, `${m.key}_ok`]), 't_shown', 't_answer'];
// 배정된 작업 순서: A, B 에 순서(AB/BA)를 적용. 작업이 하나면 그대로
export const orderTasks = (tasks, order) => (order === 'BA' ? [...tasks].reverse() : [...tasks]);
// 작업의 구간 [출발점, 도착점] 목록. order 는 참가자가 고른 목적지 순서. deliver(작업 데이터, tasks/index.mjs)가 있으면 물건마다 그곳으로 가져간다:
// 출발 → o1 → deliver → o2 → deliver … (구간 수 = 2 × 물건 수). 없으면 출발 → o1 → o2 …
export const legsOf = (order, deliver) => order.flatMap((to, i) => {
  const from = i === 0 ? 'start' : deliver || order[i - 1];
  return deliver ? [[from, to], [to, deliver]] : [[from, to]];
});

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

// 척도 한 화면: 정해진 문항 key 와 시각만 있고, 값은 1..points 나 null, 화면은 after 이후에 떴어야 한다
function checkScale(x, keys, points, after, name, e) {
  if (!isObj(x) || !sameIds(Object.keys(x), [...keys, 't_shown', 't_submit']) || !keys.every((k) => isScale(x[k], points)) ||
      !isTime(x.t_shown) || !isTime(x.t_submit) || x.t_submit < x.t_shown || !(x.t_shown >= after)) e.push(`${name} invalid`);
}

// 경로 데이터의 구간(또는 연습)에서 set_index 번째 카드 묶음의 id 목록
const setIds = (entry, i) => (entry && Array.isArray(entry.sets) && Number.isInteger(i) ? entry.sets[i] : undefined);

// 작업 하나(목적지 순서와 구간들)를 그 작업의 데이터 파일과 맞춰 본다
function checkTask(t, i, taskId, data, e) {
  const w = `task ${i}`;
  if (!isObj(t)) { e.push(`${w} invalid`); return; }
  if (t.task_id !== taskId || t.position !== i) e.push(`${w} does not follow task_order`);
  if (t.data_version !== data.version || t.data_hash !== data.hash) e.push(`${w} data_version does not match server data`);
  if (!isTime(t.t_intro_shown) || !isTime(t.t_intro_ack) || t.t_intro_ack < t.t_intro_shown || typeof t.intro_played_full !== 'boolean') e.push(`${w} intro invalid`);
  // 참가자가 고르는 목적지(picks): deliver 가 있으면 그곳을 뺀 물건들, 없으면 목적지 전부. order 는 picks 를 한 번씩
  const order = t.order, deliver = data.deliver, picks = data.goals.map((g) => g.id).filter((id) => id !== deliver);
  if (!Array.isArray(order) || order.length < 1 || new Set(order).size !== order.length || !order.every((x) => typeof x === 'string')) { e.push(`${w} order invalid`); return; }
  if (order.length !== picks.length || !order.every((id) => picks.includes(id))) e.push(`${w} order must visit every goal once`);
  const segs = t.segments, legs = legsOf(order, deliver);
  if (!Array.isArray(segs) || segs.length !== legs.length) { e.push(`${w} segments must match order`); return; }
  segs.forEach((s, j) => {
    const where = `${w} segment ${j}`;
    if (!isObj(s)) { e.push(`${where} invalid`); return; }
    const [from, to] = legs[j];
    if (s.index !== j || s.from !== from || s.to !== to) e.push(`${where} endpoints do not follow order`);
    // 눌러 본 목적지 기록: 아직 안 고른 목적지만, 마지막에 누른 곳이 확정한 도착점. deliver 로 가는 구간은 고르는 화면이 없어 기록이 비고, 고르는 시각 둘은 같다
    const ge = s.goal_events, visited = order.slice(0, order.indexOf(to));
    if (!isCount(s.goal_view_changes) || !Number.isFinite(s.goal_hidden_ms) || s.goal_hidden_ms < 0) e.push(`${where} goal view/hidden invalid`);
    if (!isTime(s.t_goal_shown) || !isTime(s.t_goal_commit) || s.t_goal_commit < s.t_goal_shown || !Array.isArray(ge) || ge.length > MAX_PLAYS ||
        (to === deliver ? ge.length !== 0 || s.t_goal_commit !== s.t_goal_shown :
          ge.length < 1 || !ge.every((g) => isObj(g) && isTime(g.t) && typeof g.to === 'string' && picks.includes(g.to) && !visited.includes(g.to)) || ge[ge.length - 1].to !== s.to)) e.push(`${where} goal events invalid`);
    const known = setIds(data.segments[`${from}>${to}`], s.set_index);
    if (!known) e.push(`${where} set_index invalid`);
    checkChoice(s, known, where, e);
  });
}

// datas: 작업 id → 데이터 파일(public/data/tasks/<id>.json). 작업마다 목적지, 카드 묶음, 데이터 판이 실제 데이터와 맞는지 확인한다.
export function validateSubmission(p, datas) {
  const e = [];
  if (!isObj(p)) return ['payload is not an object'];
  for (const k of ['submission_id', 'browser_id', 'session_id']) if (!isStr(p[k], 64)) e.push(`${k} missing`);
  if (!AGE_RANGES.includes(p.age_range)) e.push('age_range invalid');
  if (!MAJORS.includes(p.major)) e.push('major invalid');
  if (!ACADEMIC_STATUS.includes(p.academic_status)) e.push('academic_status invalid');
  if (!isMonths(p.robot_exp_months)) e.push('robot_exp_months invalid');
  if (!ROBOT_EXPERIENCE_KINDS.includes(p.robot_exp_kind)) e.push('robot_exp_kind invalid');
  else if (p.robot_exp_kind === '없음' && p.robot_exp_months !== 0) e.push('robot_exp_months must be 0 when robot_exp_kind is 없음');
  if (p.privacy_consent !== true) e.push('privacy_consent missing');
  if (!ROBOT_USE_FREQ.includes(p.robot_use_freq)) e.push('robot_use_freq invalid');
  // 게임 전 척도 두 화면: 문항마다 값과 화면 시각(시작 → ATI → 신뢰 성향 순서). 응답 시간은 지금 쓰지 않아도 남긴다(나중에 다시 얻을 수 없음)
  // ref: Curran 2016 JESP 66:4-19, 'If researchers can collect response time ... it should be collected', https://osf.io/n3wbc/download
  checkScale(p.ati, ATI_PAGE, ATI.points, isObj(p.timestamps) ? p.timestamps.start : NaN, 'ati', e);
  checkScale(p.ptt, PTT_PAGE, PTT.points, isObj(p.ati) ? p.ati.t_submit : NaN, 'ptt', e);
  if (p.consent !== true) e.push('consent missing');
  if (!CONDITIONS.includes(p.condition)) e.push('condition invalid');
  if (!LANGS.includes(p.lang)) e.push('lang invalid');
  if (!isStr(p.study_version, 32)) e.push('version missing');
  if (typeof p.is_test !== 'boolean' || !isSrc(p.src) || p.is_pilot !== (p.src === 'pilot')) e.push('is_test/is_pilot/src invalid');
  const v = p.viewport;
  if (!isObj(v) || !isCount(v.w) || !isCount(v.h) || !Number.isFinite(v.dpr) || v.dpr <= 0 || v.dpr > 10) e.push('viewport invalid');

  // 작업 순서와 배정: 배정한 A, B(본 실험은 STUDY_TASKS, 시험은 주소의 ?tasks=)에 서버(시트 행 번호) 또는 화면(무작위)이 고른 순서를 적용한 것.
  // 서버는 행 번호가 그 세션의 것인지는 모른다(시트를 다시 읽지 않음). 분석에서 sessions 탭 그 행의 session_id 와 맞춰 본다
  const to = p.task_order, a = p.assignment;
  const toOk = Array.isArray(to) && to.length >= 1 && to.length <= MAX_TASKS && new Set(to).size === to.length && to.every((id) => isTaskId(id) && Object.hasOwn(datas, id));
  if (!toOk) e.push('task_order invalid');
  if (!isObj(a) || !SOURCES_ASSIGN.includes(a.source) || !ORDERS.includes(a.order) || !Array.isArray(a.tasks) ||
      (a.source === 'server' ? taskOrderForRow(a.row) !== a.order : a.row !== null)) e.push('assignment invalid');
  else if (toOk && !sameList(to, orderTasks(a.tasks, a.order))) e.push('task_order does not follow assignment');
  else if (p.is_test === false && !sameList(a.tasks, STUDY_TASKS)) e.push('assignment must use the study tasks unless is_test');

  const prData = datas[PRACTICE_TASK], pr = p.practice;
  if (!isObj(pr)) e.push('practice missing');
  else if (!prData?.practice) e.push('practice data missing on server');
  else {
    if (pr.task_id !== PRACTICE_TASK || pr.data_version !== prData.version || pr.data_hash !== prData.hash) e.push('practice data_version does not match server data');
    const known = setIds(prData.practice, pr.set_index);
    if (!known) e.push('practice set_index invalid');
    checkChoice(pr, known, 'practice', e);
    if (isObj(p.ptt) && !(pr.t_shown >= p.ptt.t_submit)) e.push('ptt invalid');   // 게임 전 척도는 연습 카드가 뜨기 전에 끝나야 한다
    // 확인 문제(숫자를 보여 준 조건만, 설문을 낸 뒤): 연습 카드의 지표마다 가장 좋은 카드를 보여 준 이름(A/B/C)이나 'unknown' 으로 답한다.
    // 정답 여부는 서버가 연습 카드 숫자로 다시 계산해 맞춰 본다(동점이면 어느 쪽이든 정답).
    const c = pr.check, metrics = prData.metrics, shownLabels = Array.isArray(pr.shown) ? pr.shown.map((x) => isObj(x) && x.label) : [];
    const okAns = (x) => x === 'unknown' || shownLabels.includes(x);
    const surveyAt = isObj(p.timestamps) ? p.timestamps.survey_submit : NaN;
    if (p.condition !== 'numbers_shown') { if (c != null) e.push('practice check invalid'); }
    else if (!isObj(c) || !sameIds(Object.keys(c), checkKeys(metrics)) || !metrics.every((m) => okAns(c[m.key]) && typeof c[`${m.key}_ok`] === 'boolean') ||
      !isTime(c.t_shown) || !isTime(c.t_answer) || c.t_answer < c.t_shown || !(c.t_shown >= surveyAt)) e.push('practice check invalid');
    else if (known && Array.isArray(pr.shown)) {
      const cs = pr.shown.map((s) => isObj(s) && prData.practice.cards.find((k) => k.id === s.cand_id));
      const best = (m) => {
        if (!cs.every((k) => k && Number.isFinite(k[m.key]))) return null;
        const sign = m.better === 'asc' ? -1 : 1, top = sign * Math.max(...cs.map((k) => sign * k[m.key]));
        return pr.shown.filter((s, i) => cs[i][m.key] === top).map((s) => s.label);
      };
      // 카드 숫자가 빠져 정답을 다시 계산할 수 없으면 맞춰 볼 수 없으므로 받지 않는다
      if (metrics.some((m) => { const b = best(m); return !b || c[`${m.key}_ok`] !== b.includes(c[m.key]); })) e.push('practice check invalid');
    }
  }

  const tasks = p.tasks;
  if (!Array.isArray(tasks) || !toOk || tasks.length !== to.length) e.push('tasks must match task_order');
  else tasks.forEach((t, i) => checkTask(t, i, to[i], datas[to[i]], e));

  const sv = isObj(p.survey) ? p.survey : {};
  const metricKeys = toOk ? [...new Set(to.flatMap((id) => datas[id].metrics.map((m) => m.key)))] : [];   // 참가자가 본 카드 숫자
  if (!metricKeys.includes(sv.path_reason) && !PATH_REASONS.includes(sv.path_reason)) e.push('survey.path_reason invalid');
  if (!ORDER_REASONS.includes(sv.order_reason)) e.push('survey.order_reason invalid');
  if (!LOOK_AT.includes(sv.look_at)) e.push('survey.look_at invalid');
  for (const k of ['clarity', 'security', 'frustration']) if (!isLikert(sv[k])) e.push(`survey.${k} must be 1-5 or null`);
  if (sv.free_text != null && (typeof sv.free_text !== 'string' || sv.free_text.length > 500)) e.push('survey.free_text too long');

  const t = isObj(p.timestamps) ? p.timestamps : {};
  for (const k of ['start', 'survey_shown', 'survey_submit']) if (!isTime(t[k])) e.push(`timestamps.${k} invalid`);
  if (!Number.isFinite(p.hidden_ms) || p.hidden_ms < 0) e.push('hidden_ms invalid');
  if (p.user_agent != null && (typeof p.user_agent !== 'string' || p.user_agent.length > 300)) e.push('user_agent too long');
  // 문항별 걸린 시간(lib/item_times.js). 작업마다 구간별로 목적지를 고르는 화면이 있었는지(deliver 로 가는 구간은 없음)
  const hasGoalScreen = (k, i) => (Array.isArray(k?.segments) ? k.segments.map((s) => !(isObj(s) && toOk && s.to === datas[to[i]]?.deliver)) : []);
  validateItemTimes(p, Array.isArray(tasks) ? tasks.map(hasGoalScreen) : [], e);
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
const pickSegment = (s) => ({ index: s.index, from: s.from, to: s.to, t_goal_shown: s.t_goal_shown, t_goal_commit: s.t_goal_commit, goal_events: s.goal_events.map(({ to, t }) => ({ to, t })),
  goal_view_changes: s.goal_view_changes, goal_hidden_ms: s.goal_hidden_ms, ...pickChoice(s), played_full: !!s.played_full });
const pickScale = (x, keys) => ({ ...Object.fromEntries(keys.map((k) => [k, x[k]])), t_shown: x.t_shown, t_submit: x.t_submit });
export function pickSubmission(p) {
  const sv = p.survey, t = p.timestamps, c = p.practice.check, a = p.assignment;
  return {
    submission_id: p.submission_id, browser_id: p.browser_id, session_id: p.session_id,
    age_range: p.age_range, major: p.major, academic_status: p.academic_status, robot_exp_months: p.robot_exp_months, robot_exp_kind: p.robot_exp_kind, robot_use_freq: p.robot_use_freq,
    // 지시 응답 문항 통과 여부는 서버가 값으로 정한다(화면이 보낸 판정을 믿지 않음)
    ati: { ...pickScale(p.ati, ATI_PAGE), attn_pass: p.ati[ATTN.key] === ATTN.answer }, ptt: pickScale(p.ptt, PTT_PAGE),
    consent: true, privacy_consent: true, condition: p.condition, lang: p.lang,
    study_version: p.study_version, is_test: p.is_test, is_pilot: p.is_pilot, src: p.src,
    viewport: { w: p.viewport.w, h: p.viewport.h, dpr: p.viewport.dpr },
    assignment: { source: a.source, row: a.row, order: a.order, tasks: [...a.tasks] },
    task_order: [...p.task_order],
    // 확인 문제는 검사에서 키가 정확히 정해진 것만 있는지 봤으므로 그대로 옮긴다
    practice: { task_id: p.practice.task_id, data_version: p.practice.data_version, data_hash: p.practice.data_hash, ...pickChoice(p.practice), played_full: !!p.practice.played_full, check: c ? { ...c } : null },
    tasks: p.tasks.map((k) => ({ task_id: k.task_id, position: k.position, data_version: k.data_version, data_hash: k.data_hash,
      t_intro_shown: k.t_intro_shown, t_intro_ack: k.t_intro_ack, intro_played_full: k.intro_played_full, order: [...k.order], segments: k.segments.map(pickSegment) })),
    survey: { path_reason: sv.path_reason, order_reason: sv.order_reason, look_at: sv.look_at, clarity: sv.clarity, security: sv.security, frustration: sv.frustration, free_text: sv.free_text || '' },
    timestamps: { start: t.start, survey_shown: t.survey_shown, survey_submit: t.survey_submit },
    hidden_ms: p.hidden_ms,
    ...pickItemTimes(p),
    user_agent: p.user_agent || '',
  };
}

// 시작 등록(/api/start). 중도 이탈을 세려고 익명 번호와 버전, 모집 경로, 배정할 작업 A·B 만 받는다.
export function validateStart(p) {
  if (!isObj(p)) return ['payload is not an object'];
  const e = [];
  for (const k of ['browser_id', 'session_id']) if (!isStr(p[k], 64)) e.push(`${k} missing`);
  if (!CONDITIONS.includes(p.condition)) e.push('condition invalid');
  if (!LANGS.includes(p.lang)) e.push('lang invalid');
  if (!isStr(p.study_version, 32) || !isStr(p.data_version, 32)) e.push('version missing');
  if (typeof p.is_test !== 'boolean' || !isSrc(p.src) || p.is_pilot !== (p.src === 'pilot')) e.push('is_test/is_pilot/src invalid');
  if (!Array.isArray(p.tasks) || p.tasks.length < 1 || p.tasks.length > MAX_TASKS || !p.tasks.every(isTaskId)) e.push('tasks invalid');
  // 본 실험 세션만 배정 자리를 써야 제출 검사(assignment must use the study tasks)와 맞는다
  else if (p.is_test === false && !sameList(p.tasks, STUDY_TASKS)) e.push('tasks must be the study tasks unless is_test');
  if (!isTime(p.t_start)) e.push('t_start invalid');
  return e;
}
export const pickStart = (p) => ({
  session_id: p.session_id, browser_id: p.browser_id, condition: p.condition, lang: p.lang,
  study_version: p.study_version, data_version: p.data_version, tasks: [...p.tasks], is_test: p.is_test, is_pilot: p.is_pilot, src: p.src, t_start: p.t_start,
});

// Google 시트 행(열 순서 = SHEET_HEADERS). 시트 주인은 탭 첫 행에 이 이름을 넣는다(npm run sheet:headers).
// 한 셀은 50,000자까지라 응답 전체(payload)는 45,000자씩 나눠 payload_1, payload_2 에 넣고, 이어 붙여 JSON 으로 읽는다.
// ref: https://support.google.com/drive/answer/37603 (시트 한도)
export const CELL_MAX = 45_000;
const START_COLS = ['session_id', 'browser_id', 'condition', 'lang', 'study_version', 'data_version', 'tasks', 'is_test', 'is_pilot', 'src', 't_start'];
const SUB_COLS = [
  ['submission_id', (d) => d.submission_id], ['session_id', (d) => d.session_id], ['browser_id', (d) => d.browser_id],
  ['study_version', (d) => d.study_version],
  // 작업별 데이터 판: 연습 작업과 한 작업들, 'id:값' 을 | 로 이음
  ['data_versions', (d) => taskField(d, 'data_version')], ['data_hashes', (d) => taskField(d, 'data_hash')],
  ['condition', (d) => d.condition], ['lang', (d) => d.lang], ['is_test', (d) => d.is_test], ['is_pilot', (d) => d.is_pilot], ['src', (d) => d.src],
  ...['age_range', 'major', 'academic_status', 'robot_exp_months', 'robot_exp_kind', 'robot_use_freq', 'privacy_consent'].map((k) => [k, (d) => d[k]]),
  // 게임 전 척도: 문항마다 한 열(값 1..points, 빈칸 = 답하지 않음), 지시 응답 통과 여부, 역문항을 바꾼 평균(빈 문항이 있으면 빈칸)
  ...ATI_PAGE.map((k) => [k, (d) => d.ati[k]]), ['attn_pass', (d) => d.ati.attn_pass], ['ati_mean', (d) => scaleMean(d.ati, ATI.items, ATI.points)],
  ...PTT_PAGE.map((k) => [k, (d) => d.ptt[k]]), ['ptt_mean', (d) => scaleMean(d.ptt, PTT.items, PTT.points)],
  ['task_order', (d) => d.task_order.join('|')], ['assignment_source', (d) => d.assignment.source], ['assignment_row', (d) => d.assignment.row], ['assignment_order', (d) => d.assignment.order],
  ['goal_order', (d) => d.tasks.map((t) => t.order.join('|')).join(';')], ['n_segments', (d) => d.tasks.reduce((n, t) => n + t.segments.length, 0)],
  ...['path_reason', 'order_reason', 'look_at', 'clarity', 'security', 'frustration', 'free_text'].map((k) => [k, (d) => d.survey[k]]),
  ['t_start', (d) => d.timestamps.start], ['t_survey_submit', (d) => d.timestamps.survey_submit], ['hidden_ms', (d) => d.hidden_ms],
  ['viewport', (d) => `${d.viewport.w}x${d.viewport.h}@${d.viewport.dpr}`], ['user_agent', (d) => d.user_agent],
  ...timingCols(Array(MAX_TASKS).fill(SHEET_SEGMENTS)),   // 문항별 걸린 시간(ms)과 시작·끝 시각(epoch ms). 열 이름은 lib/item_times.js
];
export const SHEET_HEADERS = {
  sessions: ['received_at', ...START_COLS],
  submissions: ['received_at', 'payload_hash', ...SUB_COLS.map(([k]) => k), 'payload_1', 'payload_2'],
};
const taskField = (d, k) => [...new Map([d.practice, ...d.tasks].map((t) => [t.task_id, t[k]]))].map(([id, v]) => `${id}:${v}`).join('|');
const cell = (v) => (v == null ? '' : Array.isArray(v) ? v.join('|') : v);   // null 을 그대로 보내면 시트 API 가 그 칸을 건너뛴다
export const startRow = (doc, receivedAt) => [receivedAt, ...START_COLS.map((k) => cell(doc[k]))];
// 칸에 다 안 들어가면 null(호출한 쪽이 413 으로 거절)
export function submissionRow(doc, payloadHash, receivedAt) {
  const json = JSON.stringify(doc);
  const cut = /[\uD800-\uDBFF]/.test(json[CELL_MAX - 1] ?? '') ? CELL_MAX - 1 : CELL_MAX;   // 이모지(서로게이트 쌍)를 반으로 자르지 않게
  if (json.length - cut > CELL_MAX) return null;
  return [receivedAt, payloadHash, ...SUB_COLS.map(([, f]) => cell(f(doc))), json.slice(0, cut), json.slice(cut)];
}
