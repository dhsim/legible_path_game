// 게임 진행: 시작(동의) → 연습 1구간 → (화면에서 다음 목적지를 정하기 → 그 구간 경로 선택)을 목적지 수만큼 → 설문 → 확인 문제(숫자를 보여 준 조건만) → 제출 → 성향 결과
import { createScene } from './scene.js';
import { STUDY_VERSION, CONDITIONS, LANGS, SOURCES, METRICS, AGE_RANGES, ROBOT_EXP, PATH_REASONS, ORDER_REASONS, LOOK_AT, EST_MINUTES, MAX_PLAYS } from '../lib/config.js';
import { tendency } from '../lib/scoring.js';
import { TYPE_TEXT } from './result_text.js';
import { STR, GOAL_NAMES, EN_OPTIONS, EN_METRICS, EN_TYPES } from './i18n.js';
import { validateSubmission } from '../lib/validate.js';
import { createItemTimer } from '../lib/item_times.js';

const API = '/api';   // 화면과 같은 곳에 배포되는 서버 함수
const qs = new URLSearchParams(location.search);
const DRY_RUN = qs.has('dryrun');               // 저장하지 않고 화면만 시험
const IS_TEST = DRY_RUN || qs.has('test');      // 분석에서 뺄 시험 응답 표시
const SRC_RAW = (qs.get('src') || '').toLowerCase(), SRC = SRC_RAW === '' ? '' : SOURCES.includes(SRC_RAW) ? SRC_RAW : 'other';   // 모집 경로(?src=class 등, config.SOURCES 만). 예비시험은 ?src=pilot
const COLORS = ['#e4572e', '#2a9d8f', '#3a6ea5', '#9b5de5', '#f4a261'];   // 카드는 최대 5장(config.CARDS)
const LABELS = ['A', 'B', 'C', 'D', 'E'];
const REPLAY_SPEED = 2;   // 마지막 '최종 경로 다시 보기'만 배속(화면에 표시)

const panel = document.getElementById('panel');
const now = () => Date.now();
const uid = () => crypto.randomUUID();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const randomOf = (a) => a[Math.floor(Math.random() * a.length)];
const $ = (id) => document.getElementById(id);

function browserId() {
  try {
    let id = localStorage.getItem('lpg_browser_id');
    if (!id) { id = uid(); localStorage.setItem('lpg_browser_id', id); }
    return id;
  } catch { return `no-storage-${uid()}`; }
}

// 화면 언어: 주소의 ?lang=ko|en, 없으면 브라우저 언어. 시작 화면에서만 바꿀 수 있고 응답에 저장한다.
const browserLang = (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
let lang = LANGS.includes(qs.get('lang')) ? qs.get('lang') : browserLang;
let L = STR[lang];
const opt = (v) => (lang === 'en' ? EN_OPTIONS[v] : v);   // 저장 값은 그대로, 보여 주는 글만 바꿈
const metric = (m) => (lang === 'en' ? EN_METRICS[m.key] : [m.label, m.unit]);

// 실험 조건은 참가자마다 무작위 배정(config.CONDITIONS 가 하나면 늘 그 조건)
const S = { submission_id: uid(), session_id: uid(), browser_id: browserId(), condition: randomOf(CONDITIONS), lang, src: SRC, is_pilot: SRC === 'pilot', order: [], segments: [], timestamps: {}, hidden_ms: 0 };
const SHOW_NUMBERS = S.condition !== 'numbers_hidden';
// 문항(화면)별 걸린 시간과 질문별 답한 시각(lib/item_times.js). 입력이 바뀔 때마다 그 질문의 마지막 답 시각을 고친다.
const timer = createItemTimer(now);
const Q_OF = { nick: 'nickname', age: 'age_range', exp: 'robot_exp', consent: 'consent', free: 'free_text' };
const onAnswer = (ev) => { const el = ev.target, q = Q_OF[el.id] || (el.type === 'radio' ? el.name.replace(/^ck_/, '') : null); if (q) timer.answer(q); };
panel.addEventListener('input', onAnswer);
panel.addEventListener('change', (ev) => { if (ev.target.type === 'radio' || ev.target.type === 'checkbox' || ev.target.tagName === 'SELECT') onAnswer(ev); });
let frozen = null;   // 처음 제출한 내용. 재시도 때 그대로 다시 보낸다
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = now();
  else if (hiddenAt) { S.hidden_ms += now() - hiddenAt; hiddenAt = null; }
});

const data = await fetch('/data/paths.json').then((r) => r.json());
const goalName = (id) => (id === 'start' ? L.startName : data.goals.find((g) => g.id === id).name);
const goalQ = (id) => (id === 'start' ? data.start.q : data.goals.find((g) => g.id === id).q);
const cardOf = (entry, id) => entry.cards.find((c) => c.id === id);
let goalTap = null, viewChanges = 0;   // viewChanges: 지금 카드 화면에서 시점을 바꾼 횟수(끌기, 시점 버튼)
const view = createScene($('view'), data, { onGoalTap: () => goalTap, onViewChange: () => { viewChanges += 1; } });
// 3D 화면 시점 버튼(틀에 가려 안 보일 때)
$('view').insertAdjacentHTML('beforeend', '<div class="views"><button data-v="back"></button><button data-v="top"></button><button data-v="side"></button></div>');
$('view').querySelectorAll('.views button').forEach((b) => { b.onclick = () => { viewChanges += 1; view.setView(b.dataset.v); }; });

function setLang(l) {
  lang = l; L = STR[l]; S.lang = l;
  document.documentElement.lang = l; document.title = L.title;
  data.goals.forEach((g, i) => { g.name = GOAL_NAMES[l][i]; });
  view.markOrder(S.order);
  $('view').querySelectorAll('.views button').forEach((b) => { b.textContent = L.views[b.dataset.v]; });
}
setLang(lang);

const options = (list) => `<option value="">${L.pick}</option>` + list.map((x) => `<option value="${esc(x)}">${esc(opt(x))}</option>`).join('');   // 기본값이 그대로 저장되지 않게 빈 칸부터
const radios = (name, list) => list.map((x) => `<label class="choice"><input type="radio" name="${name}" value="${esc(x)}"> ${esc(opt(x))}</label>`).join('');
const likert = (name, q) => `<label>${q}</label><div class="likert">${[1, 2, 3, 4, 5].map((v) =>
  `<label><input type="radio" name="${name}" value="${v}"><span>${v}</span></label>`).join('')}<label class="na"><input type="radio" name="${name}" value="na"><span>${L.na}</span></label></div><p class="muted">${L.scale}</p>`;
const picked = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
const likertValue = (name) => { const v = picked(name); return v === undefined ? undefined : v === 'na' ? null : Number(v); };   // null = 답하지 않음

// 시작 등록: 제출이 없는 세션을 중도 이탈로 센다. 실패하면 2초 간격으로 다시 보내고, 게임 진행은 막지 않는다.
function registerStart(body, tries = 3) {
  fetch(`${API}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true, body })
    .then((r) => { if (!r.ok) throw new Error(`status ${r.status}`); })
    .catch((e) => (tries > 1 ? setTimeout(() => registerStart(body, tries - 1), 2000) : console.warn('start not recorded', e)));
}

function intro() {
  timer.start('intro');
  const keep = ['nick', 'age', 'exp'].map((id) => $(id)?.value ?? ''), agreed = $('consent')?.checked ?? false;   // 언어를 바꿔 다시 그릴 때 입력을 남긴다
  panel.innerHTML = `
    <div class="lang">${LANGS.map((l) => `<button data-l="${l}" class="${l === lang ? 'on' : ''}">${l === 'ko' ? '한국어' : 'English'}</button>`).join('')}</div>
    <h1>${L.title}</h1>
    <p>${L.intro(data.goals.length, EST_MINUTES)}</p>
    <p class="note">${L.note}${IS_TEST ? L.testMode : ''}</p>
    <label for="nick">${L.nick}</label><input id="nick" type="text" maxlength="20" autocomplete="off">
    <label for="age">${L.age}</label><select id="age">${options(AGE_RANGES)}</select>
    <label for="exp">${L.exp}</label><select id="exp">${options(ROBOT_EXP)}</select>
    <label class="choice"><input type="checkbox" id="consent"> ${L.consent}</label>
    <p id="err" class="error"></p>
    <button class="primary" id="go">${L.start}</button>`;
  ['nick', 'age', 'exp'].forEach((id, k) => { $(id).value = keep[k]; });
  $('consent').checked = agreed;
  panel.querySelectorAll('.lang button').forEach((b) => { b.onclick = () => { setLang(b.dataset.l); intro(); }; });
  $('go').onclick = () => {
    const nick = $('nick').value.trim();
    if (!nick || nick.length > 20) { $('err').textContent = L.errNick; return; }
    if (!$('age').value || !$('exp').value) { $('err').textContent = L.errProfile; return; }
    if (!$('consent').checked) { $('err').textContent = L.errConsent; return; }
    Object.assign(S, { nickname: nick, age_range: $('age').value, robot_exp: $('exp').value, consent: true,
      viewport: { w: Math.round(window.innerWidth), h: Math.round(window.innerHeight), dpr: window.devicePixelRatio || 1 } });
    S.timestamps.start = now();
    timer.end('intro', S.timestamps.start);
    if (!DRY_RUN) registerStart(JSON.stringify({ session_id: S.session_id, browser_id: S.browser_id, condition: S.condition, lang: S.lang, study_version: STUDY_VERSION, data_version: data.version, is_test: IS_TEST, is_pilot: S.is_pilot, src: S.src, t_start: S.timestamps.start }));
    practice();
  };
}

// 카드 내용(이름 + 숫자 세 개). 숫자를 숨긴 조건이면 이름만.
const cardHtml = (s, c, extra = '') => `<div class="card${extra}" data-id="${s.cand_id}"><div class="head"><span class="swatch" style="background:${s.color}"></span>${L.route(s.label)}</div>
  ${SHOW_NUMBERS ? `<div class="nums">${METRICS.map((m) => `<div>${metric(m)[0]}<b>${m.key === 'time_s' ? c[m.key].toFixed(1) : c[m.key]}${metric(m)[1]}</b></div>`).join('')}</div>` : ''}</div>`;

// 후보 카드 화면. 구간의 카드 묶음(버전) 중 하나를 무작위로 고르고, 이름(A/B/C), 색, 위치도 참가자마다 섞는다.
function choose({ item, title, sub, entry, from }, done) {
  view.stop(); view.setPose(from);
  const set_index = Math.floor(Math.random() * entry.sets.length);
  const cands = entry.sets[set_index].map((id) => cardOf(entry, id));
  const perm = shuffle(cands.map((_, i) => i)), colors = shuffle(COLORS);
  const shown = perm.map((ci, pos) => ({ cand_id: cands[ci].id, label: LABELS[pos], color: colors[pos], pos }));
  view.showCandidates(shown.map((s, k) => ({ id: s.cand_id, q: cands[perm[k]].q, color: s.color })));
  view.highlight(null);
  panel.innerHTML = `<h2>${title}</h2><p class="muted">${sub}</p>` + shown.map((s, k) => cardHtml(s, cands[perm[k]])).join('') +
    `<p class="muted" id="hint">${L.cardHint}</p>${SHOW_NUMBERS ? `<p class="note">${L.cardNote(data.common_cm)}</p>` : ''}<p id="err" class="error"></p><button class="primary" id="ok" disabled>${L.confirm}</button>`;
  const t_shown = now(), hidden0 = S.hidden_ms, full = {}, play_events = [];
  timer.start(item, t_shown);   // play_events: 카드를 눌러 재생한 순서, 시각, 끝까지 봤는지
  viewChanges = 0;
  let chosen = null;
  const stopPlay = (t) => { const last = play_events[play_events.length - 1]; if (last && last.t_end == null) last.t_end = t; };
  panel.querySelectorAll('.card').forEach((el) => {
    el.onclick = () => {
      chosen = el.dataset.id;
      panel.querySelectorAll('.card').forEach((x) => x.classList.toggle('selected', x === el));
      $('ok').disabled = false;
      const c = cands.find((x) => x.id === chosen), id = chosen, t = now();
      stopPlay(t);
      if (play_events.length >= MAX_PLAYS) {   // 기록 한도를 넘으면 고르기만 하고 재생하지 않는다(서버 검사와 같은 한도)
        view.stop(); view.highlight(id); view.setPose(from);
        $('hint').textContent = L.playLimit;
        return;
      }
      const ev = { cand_id: id, t_start: t, t_end: null, full: false };
      play_events.push(ev);
      view.highlight(id); view.setPose(from);
      view.play(c, () => { full[id] = true; ev.full = true; if (ev.t_end == null) ev.t_end = now(); });
    };
  });
  $('ok').onclick = () => {
    const t_confirm = now();
    stopPlay(t_confirm); view.stop();
    timer.end(item, t_confirm);
    const playing_ms = play_events.reduce((a, e) => a + (e.t_end - e.t_start), 0);
    // 고르는 데 걸린 시간에서 경로 재생 시간은 뺀다(GUIDELINES 4절)
    done({ set_index, shown, chosen, t_shown, t_confirm, decision_ms: Math.max(0, t_confirm - t_shown - playing_ms), play_events, played_full: !!full[chosen],
      view_changes: viewChanges, hidden_ms: S.hidden_ms - hidden0 }, cands);
  };
}

function practice() {
  const p = data.practice;
  choose({ item: 'practice', title: L.practiceTitle, sub: L.practiceSub, entry: p, from: p.from.q }, (r) => {
    S.practice = { phase: 'practice', ...r };   // 연습은 결과 점수에 넣지 않지만 표시 배정과 시간은 남긴다
    view.setPose(data.start.q); pickGoal(0);
  });
}

// 다음 목적지 정하기: 위 화면에서 아직 안 들른 목적지를 누르고 "이 목적지로 가기"로 확정하면 그 구간의 카드가 나온다.
// 확정 전에는 다른 목적지로 바꿀 수 있고(순서를 고민할 수 있게), 눌러 본 목적지와 시각을 goal_events 에 남긴다.
// 카드는 확정한 뒤에만 보이므로, 카드를 보고 목적지를 바꾸는 일(보여 줄 카드 묶음을 스스로 고르는 일)은 생기지 않는다.
function pickGoal(i) {
  const from = i === 0 ? 'start' : S.order[i - 1];
  view.stop(); view.showCandidates([]); view.markOrder(S.order); view.setPose(goalQ(from));
  const left = data.goals.filter((g) => !S.order.includes(g.id)).map((g) => g.name).join(', ');
  panel.innerHTML = `<h2>${L.goalTitle(i + 1, data.goals.length)}</h2>
    <p>${L.goalAsk(left)}</p>
    <p class="muted">${L.goalHelp}</p><p id="picked"></p><p id="err" class="error"></p>
    <button class="primary" id="go" disabled>${L.goalGo}</button>`;
  const t_goal_shown = now(), hidden0 = S.hidden_ms, goal_events = [];
  timer.start(`goal_${i + 1}`, t_goal_shown);
  viewChanges = 0;
  goalTap = (id) => {
    if (S.order.includes(id)) { $('err').textContent = L.errVisited; return; }
    if (goal_events.at(-1)?.to === id) return;   // 지금 고른 목적지
    if (goal_events.length >= MAX_PLAYS) { $('err').textContent = L.errSwitchLimit; return; }
    $('err').textContent = '';
    goal_events.push({ to: id, t: now() });
    view.markOrder([...S.order, id]);
    $('picked').innerHTML = L.goalPicked(esc(goalName(id)));
    $('go').disabled = false;
  };
  $('go').onclick = () => {
    const to = goal_events.at(-1)?.to;
    if (!to) return;
    goalTap = null;
    const t_goal_commit = now();
    timer.end(`goal_${i + 1}`, t_goal_commit);
    segment(i, to, { t_goal_shown, t_goal_commit, goal_events, goal_view_changes: viewChanges, goal_hidden_ms: S.hidden_ms - hidden0 });
  };
}

function segment(i, to, goalPick) {
  const from = i === 0 ? 'start' : S.order[i - 1];
  const entry = data.segments[`${from}>${to}`];
  choose({ item: `route_${i + 1}`, title: L.segTitle(i + 1, data.goals.length, goalName(from), goalName(to)), sub: SHOW_NUMBERS ? L.segSub : L.segSubHidden, entry, from: goalQ(from) }, (r, cands) => {
    S.order.push(to);
    S.segments.push({ index: i, from, to, ...goalPick, ...r });
    const c = cands.find((x) => x.id === r.chosen);
    view.showCandidates([{ id: c.id, q: c.q, color: '#1f2430' }]);
    panel.innerHTML = `<p class="muted">${L.moving}</p>`;
    view.setPose(goalQ(from));
    view.play(c, () => (i + 1 < data.goals.length ? pickGoal(i + 1) : survey()));   // 고른 경로는 실제 속도로
  });
}

function survey() {
  S.timestamps.survey_shown = now();
  timer.start('survey', S.timestamps.survey_shown);
  view.showCandidates([]);
  panel.innerHTML = `<h2>${L.surveyTitle}</h2>
    <label>${L.pathReason}</label>${radios('path_reason', PATH_REASONS)}
    <label>${L.orderReason}</label>${radios('order_reason', ORDER_REASONS)}
    <label>${L.lookAt}</label>${radios('look_at', LOOK_AT)}
    ${likert('clarity', L.clarity)}
    ${likert('security', L.security)}
    ${likert('frustration', L.frustration)}
    <label for="free">${L.free}</label><textarea id="free" maxlength="500" rows="3"></textarea>
    <p id="err" class="error"></p><button class="primary" id="ok">${SHOW_NUMBERS ? L.next : L.submit}</button>`;
  $('ok').onclick = () => {
    if (frozen) return submit();
    const sv = {
      path_reason: picked('path_reason'), order_reason: picked('order_reason'), look_at: picked('look_at'),
      clarity: likertValue('clarity'), security: likertValue('security'), frustration: likertValue('frustration'),
      free_text: $('free').value.trim(),
    };
    const t = now();
    // 설문 화면에서 응답 전체를 검사한다(아직 풀지 않은 확인 문제만 빼고). 확인 문제 화면으로 넘어간 뒤에는 설문으로 돌아갈 수 없기 때문
    const errors = validateSubmission(payloadOf({ ...S, survey: sv, timestamps: { ...S.timestamps, survey_submit: t } }, { survey: t }), data).filter((m) => m !== 'practice check invalid');
    if (errors.length) { $('err').textContent = L.errSurvey; console.warn('validation', errors); return; }
    S.survey = sv;
    S.timestamps.survey_submit = t;
    timer.end('survey', t);
    if (SHOW_NUMBERS) check(); else finish();
  };
}

// 확인 문제(숫자를 보여 준 조건만): 본 게임과 설문을 마친 뒤에 연습 카드를 다시 보여 주고 세 숫자를 같은 방식으로 묻는다.
// 본 게임 앞에 두면 묻는 숫자에 주의가 쏠리고 "숫자를 읽으라"는 신호가 되어 선택에 영향을 줄 수 있어서, 선택이 다 끝난 뒤에 둔다. 정답은 알려 주지 않는다.
const CHECK = [['fastest', 'time_s', 'asc'], ['least_motion', 'motion_cm', 'asc'], ['farthest', 'clearance_cm', 'desc']];
function check() {
  view.showCandidates([]);
  const pr = S.practice, ordered = [...pr.shown].sort((a, b) => a.pos - b.pos), card = (s) => cardOf(data.practice, s.cand_id);
  const bestLabels = (key, better) => {
    const vals = ordered.map((s) => card(s)[key]), top = better === 'asc' ? Math.min(...vals) : Math.max(...vals);
    return ordered.filter((s) => card(s)[key] === top).map((s) => s.label);
  };
  const ask = (name) => ordered.map((s) => `<label class="choice"><input type="radio" name="${name}" value="${s.label}"> ${L.route(s.label)}</label>`).join('') +
    `<label class="choice"><input type="radio" name="${name}" value="unknown"> ${L.checkUnknown}</label>`;
  const q = { fastest: L.checkFastest, least_motion: L.checkLeastMotion, farthest: L.checkFarthest };
  panel.innerHTML = `<h2>${L.checkTitle}</h2><p class="muted">${L.checkIntro}</p>${ordered.map((s) => cardHtml(s, card(s), ' static')).join('')}
    ${CHECK.map(([k]) => `<label>${q[k]}</label>${ask(`ck_${k}`)}`).join('')}
    <p id="err" class="error"></p><button class="primary" id="ok">${L.submit}</button>`;
  const t_shown = now();
  timer.start('check', t_shown);
  $('ok').onclick = () => {
    if (frozen) return submit();
    const ans = Object.fromEntries(CHECK.map(([k]) => [k, picked(`ck_${k}`)]));
    if (Object.values(ans).includes(undefined)) { $('err').textContent = L.errCheck; return; }
    S.practice.check = { ...ans, ...Object.fromEntries(CHECK.map(([k, key, better]) => [`${k}_ok`, bestLabels(key, better).includes(ans[k])])), t_shown, t_answer: now() };
    timer.end('check', S.practice.check.t_answer);
    finish();
  };
}

// 응답을 묶어 검사하고 고정한 뒤 보낸다(설문 또는 확인 문제의 제출 버튼)
const payloadOf = (s, ended) => ({ ...s, ...timer.snapshot(ended), study_version: STUDY_VERSION, data_version: data.version, data_hash: data.hash, is_test: IS_TEST, user_agent: navigator.userAgent.slice(0, 300) });
function finish() {
  const payload = payloadOf(S);
  const errors = validateSubmission(payload, data);
  if (errors.length) { $('err').textContent = errors.includes('practice check invalid') ? L.errCheck : L.errSurvey; console.warn('validation', errors); return; }
  frozen = payload;
  panel.querySelectorAll('input, textarea').forEach((x) => { x.disabled = true; });
  submit();
}

async function submit() {
  if (DRY_RUN) { console.log('dry run payload', frozen); return result(L.dryRun); }
  $('ok').disabled = true; $('err').textContent = '';
  try {
    const r = await fetch(`${API}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(frozen) });
    if (!r.ok) throw new Error(`status ${r.status}`);
    result('');
  } catch (e) {
    console.error('submit failed', e);
    $('err').textContent = L.errSave;
    $('ok').disabled = false;   // 같은 submission_id 로 다시 보내므로 두 번 저장되지 않음
  }
}

// 구간마다 실제로 보여 준 카드 묶음(위치 순서)
const shownCards = (s) => s.shown.map((x) => cardOf(data.segments[`${s.from}>${s.to}`], x.cand_id));

// 이번 판 기록으로 만든 개인 문단: 방문 순서, 기준별로 가장 좋은 후보를 고른 횟수, 목적지 바꾸기, 재생, 오래 고민한 구간
function myChoices(chosen) {
  const best = { time_s: 0, clearance_cm: 0, motion_cm: 0 };
  S.segments.forEach((s, k) => {
    const cands = shownCards(s);
    for (const m of METRICS) {
      const vals = cands.map((c) => c[m.key]), top = m.better === 'asc' ? Math.min(...vals) : Math.max(...vals);
      if (chosen[k][m.key] === top) best[m.key] += 1;
    }
  });
  const n = S.segments.length;
  const switches = S.segments.reduce((a, s) => a + s.goal_events.length - 1, 0);
  const plays = S.segments.reduce((a, s) => a + s.play_events.length, 0);
  const longest = S.segments.reduce((a, s) => (s.decision_ms > a.decision_ms ? s : a), S.segments[0]);
  const route = ['start', ...S.order].map(goalName).join(' → ');
  return `<ul>
    <li>${L.myRoute(esc(route))}</li>
    <li>${L.myBest(n, best.time_s, best.clearance_cm, best.motion_cm)}</li>
    <li>${L.mySwitch(switches)}</li>
    <li>${L.myPlays(plays, esc(goalName(longest.from)), esc(goalName(longest.to)), Math.round(longest.decision_ms / 100) / 10)}</li>
  </ul>`;
}

function result(notice) {
  const chosen = S.segments.map((s) => cardOf(data.segments[`${s.from}>${s.to}`], s.chosen));
  const r = tendency(S.segments.map((s) => ({ candidates: shownCards(s), chosenIdx: s.shown.findIndex((x) => x.cand_id === s.chosen) })));
  const bars = ['time_s', 'clearance_cm', 'motion_cm'].map((k) => {
    const v = r.scores[k];
    return `<label>${L.bars[k]} ${v == null ? `<span class="muted">${L.noCompare}</span>` : Math.round(v)}</label><div class="bar"><i style="width:${v ?? 0}%"></i></div>`;
  }).join('');
  const total = (k) => Math.round(chosen.reduce((a, c) => a + c[k], 0) * 10) / 10;
  const text = TYPE_TEXT[lang][r.type], name = lang === 'en' ? EN_TYPES[r.type ?? 'none'] : r;   // 한국어 유형 이름은 scoring.js 가 돌려준 것
  panel.innerHTML = `<div class="result"><p class="muted">${L.myType}</p><h1>${esc(name.name)}${text ? `<br><small>${esc(text.title)}</small>` : ''}</h1><p>${esc(name.line)}</p>${bars}
    <h3>${L.choicesTitle}</h3>${myChoices(chosen)}
    <p>${L.finalRoute(total('time_s').toFixed(1), total('motion_cm'), Math.min(...chosen.map((c) => c.clearance_cm)))}</p>
    <button id="replay">${L.replay(REPLAY_SPEED)}</button>
    ${text ? `<h3>${L.aboutTitle}</h3>${text.about.map((t) => `<p>${esc(t)}</p>`).join('')}` : ''}
    <p class="note">${L.disclaimer}</p></div>
    <p class="muted">${esc(notice || L.thanks)}</p>`;
  const replay = () => {
    view.showCandidates(chosen.map((c) => ({ id: c.id, q: c.q, color: '#1f2430' })));
    const step = (k) => { if (k < chosen.length) { view.setPose(chosen[k].q[0]); view.play(chosen[k], () => step(k + 1), REPLAY_SPEED); } };
    step(0);
  };
  $('replay').onclick = replay;
  replay();
}

intro();
