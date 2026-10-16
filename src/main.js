// 게임 진행: 시작 → 연습 1구간 → (화면에서 다음 목적지 누르기 → 그 구간 경로 선택)을 목적지 수만큼 → 설문 → 제출 → 성향 결과
import { createScene } from './scene.js';
import { STUDY_VERSION, CONDITIONS, LANGS, METRICS, AGE_RANGES, ROBOT_EXP, PATH_REASONS, ORDER_REASONS, MAX_PLAYS } from '../lib/config.js';
import { tendency } from '../lib/scoring.js';
import { TYPE_TEXT } from './result_text.js';
import { STR, GOAL_NAMES, EN_OPTIONS, EN_METRICS, EN_TYPES } from './i18n.js';
import { validateSubmission } from '../lib/validate.js';

const API = '/api';   // 화면과 같은 곳에 배포되는 서버 함수
const qs = new URLSearchParams(location.search);
const DRY_RUN = qs.has('dryrun');               // 저장하지 않고 화면만 시험
const IS_TEST = DRY_RUN || qs.has('test');      // 분석에서 뺄 시험 응답 표시
const COLORS = ['#e4572e', '#2a9d8f', '#3a6ea5', '#9b5de5', '#f4a261'];   // 카드는 최대 5장(config.CARDS)
const LABELS = ['A', 'B', 'C', 'D', 'E'];
const REPLAY_SPEED = 2;   // 마지막 '최종 경로 다시 보기'만 배속(화면에 표시)

const panel = document.getElementById('panel');
const now = () => Date.now();
const uid = () => crypto.randomUUID();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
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

const S = { submission_id: uid(), session_id: uid(), browser_id: browserId(), condition: CONDITIONS[0], lang, order: [], segments: [], timestamps: {}, hidden_ms: 0 };
let frozen = null;   // 처음 제출한 내용. 재시도 때 그대로 다시 보낸다
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = now();
  else if (hiddenAt) { S.hidden_ms += now() - hiddenAt; hiddenAt = null; }
});

const data = await fetch('/data/paths.json').then((r) => r.json());
const goalName = (id) => (id === 'start' ? L.startName : data.goals.find((g) => g.id === id).name);
const goalQ = (id) => (id === 'start' ? data.start.q : data.goals.find((g) => g.id === id).q);
let goalTap = null;
const view = createScene($('view'), data, { onGoalTap: () => goalTap });
// 3D 화면 시점 버튼(틀에 가려 안 보일 때)
$('view').insertAdjacentHTML('beforeend', '<div class="views"><button data-v="back"></button><button data-v="top"></button><button data-v="side"></button></div>');
$('view').querySelectorAll('.views button').forEach((b) => { b.onclick = () => view.setView(b.dataset.v); });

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
  `<label><input type="radio" name="${name}" value="${v}"><span>${v}</span></label>`).join('')}</div><p class="muted">${L.scale}</p>`;
const picked = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;

// 시작 등록: 제출이 없는 세션을 중도 이탈로 센다. 실패하면 2초 간격으로 다시 보내고, 게임 진행은 막지 않는다.
function registerStart(body, tries = 3) {
  fetch(`${API}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true, body })
    .then((r) => { if (!r.ok) throw new Error(`status ${r.status}`); })
    .catch((e) => (tries > 1 ? setTimeout(() => registerStart(body, tries - 1), 2000) : console.warn('start not recorded', e)));
}

function intro() {
  const keep = ['nick', 'age', 'exp'].map((id) => $(id)?.value ?? '');   // 언어를 바꿔 다시 그릴 때 입력을 남긴다
  panel.innerHTML = `
    <div class="lang">${LANGS.map((l) => `<button data-l="${l}" class="${l === lang ? 'on' : ''}">${l === 'ko' ? '한국어' : 'English'}</button>`).join('')}</div>
    <h1>${L.title}</h1>
    <p>${L.intro(data.goals.length)}</p>
    <p class="note">${L.note}${IS_TEST ? L.testMode : ''}</p>
    <label for="nick">${L.nick}</label><input id="nick" type="text" maxlength="20" autocomplete="off">
    <label for="age">${L.age}</label><select id="age">${options(AGE_RANGES)}</select>
    <label for="exp">${L.exp}</label><select id="exp">${options(ROBOT_EXP)}</select>
    <p id="err" class="error"></p>
    <button class="primary" id="go">${L.start}</button>`;
  ['nick', 'age', 'exp'].forEach((id, k) => { $(id).value = keep[k]; });
  panel.querySelectorAll('.lang button').forEach((b) => { b.onclick = () => { setLang(b.dataset.l); intro(); }; });
  $('go').onclick = () => {
    const nick = $('nick').value.trim();
    if (!nick || nick.length > 20) { $('err').textContent = L.errNick; return; }
    if (!$('age').value || !$('exp').value) { $('err').textContent = L.errProfile; return; }
    Object.assign(S, { nickname: nick, age_range: $('age').value, robot_exp: $('exp').value });
    S.timestamps.start = now();
    if (!DRY_RUN) registerStart(JSON.stringify({ session_id: S.session_id, browser_id: S.browser_id, condition: S.condition, lang: S.lang, study_version: STUDY_VERSION, data_version: data.version, is_test: IS_TEST, t_start: S.timestamps.start }));
    practice();
  };
}

// 후보 카드 화면. 이름(A/B/C), 색, 위치는 참가자마다 섞는다.
function choose({ title, sub, cands, from }, done) {
  view.stop(); view.setPose(from);   // 목적지를 바꿔 다시 그릴 때 이전 재생이 이어지지 않게
  const perm = shuffle(cands.map((_, i) => i)), colors = shuffle(COLORS);
  const shown = perm.map((ci, pos) => ({ cand_id: cands[ci].id, label: LABELS[pos], color: colors[pos], pos }));
  view.showCandidates(shown.map((s, k) => ({ id: s.cand_id, q: cands[perm[k]].q, color: s.color })));
  view.highlight(null);
  panel.innerHTML = `<h2>${title}</h2><p class="muted">${sub}</p>` + shown.map((s, k) => {
    const c = cands[perm[k]];
    return `<div class="card" data-id="${s.cand_id}"><div class="head"><span class="swatch" style="background:${s.color}"></span>${L.route(s.label)}</div>
      <div class="nums">${METRICS.map((m) => `<div>${metric(m)[0]}<b>${c[m.key]}${metric(m)[1]}</b></div>`).join('')}</div></div>`;
  }).join('') + `<p class="muted" id="hint">${L.cardHint}</p>
    <p class="note">${L.cardNote(data.common_cm)}</p><p id="err" class="error"></p><button class="primary" id="ok" disabled>${L.confirm}</button>`;
  const t_shown = now(), full = {}, play_events = [];   // play_events: 카드를 눌러 재생한 순서와 시각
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
      const ev = { cand_id: id, t_start: t, t_end: null };
      play_events.push(ev);
      view.highlight(id); view.setPose(from);
      view.play(c, () => { full[id] = true; if (ev.t_end == null) ev.t_end = now(); });
    };
  });
  $('ok').onclick = () => {
    const t_confirm = now();
    stopPlay(t_confirm); view.stop();
    const playing_ms = play_events.reduce((a, e) => a + (e.t_end - e.t_start), 0);
    // 고르는 데 걸린 시간에서 경로 재생 시간은 뺀다(GUIDELINES 4절)
    done({ shown, chosen, t_shown, t_confirm, decision_ms: Math.max(0, t_confirm - t_shown - playing_ms), play_events, played_full: !!full[chosen] });
  };
}

function practice() {
  const p = data.practice;
  choose({ title: L.practiceTitle, sub: L.practiceSub, cands: p.candidates, from: p.from.q }, (r) => {
    S.practice = { phase: 'practice', ...r };   // 연습은 결과 점수에 넣지 않지만 표시 배정과 시간은 남긴다
    view.setPose(data.start.q); pickGoal(0);
  });
}

// 다음 목적지 고르기: 순서를 미리 정하지 않고, 구간마다 위 화면에서 아직 안 들른 목적지를 누른다.
// 경로를 결정하기 전까지는 다른 목적지를 눌러 바꿀 수 있고, 눌러 본 목적지와 시각을 goal_events 에 남긴다.
function pickGoal(i) {
  const from = i === 0 ? 'start' : S.order[i - 1];
  view.stop(); view.showCandidates([]); view.markOrder(S.order); view.setPose(goalQ(from));
  const left = data.goals.filter((g) => !S.order.includes(g.id)).map((g) => g.name).join(', ');
  panel.innerHTML = `<h2>${L.goalTitle(i + 1, data.goals.length)}</h2>
    <p>${L.goalAsk(left)}</p>
    <p class="muted">${L.goalHelp}</p><p id="err" class="error"></p>`;
  const t_goal_shown = now(), goal_events = [];
  goalTap = (id) => {
    if (S.order.includes(id)) { $('err').textContent = L.errVisited; return; }
    if (goal_events.at(-1)?.to === id) return;   // 지금 보고 있는 목적지
    if (goal_events.length >= MAX_PLAYS) { $('err').textContent = L.errSwitchLimit; return; }
    goal_events.push({ to: id, t: now() });
    view.markOrder([...S.order, id]);
    segment(i, id, { t_goal_shown, goal_events });
  };
}

function segment(i, to, goalPick) {
  const from = i === 0 ? 'start' : S.order[i - 1];
  const cands = data.segments[`${from}>${to}`];
  choose({ title: L.segTitle(i + 1, data.goals.length, goalName(from), goalName(to)), sub: L.segSub, cands, from: goalQ(from) }, (r) => {
    goalTap = null; S.order.push(to);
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
  view.showCandidates([]);
  panel.innerHTML = `<h2>${L.surveyTitle}</h2>
    <label>${L.pathReason}</label>${radios('path_reason', PATH_REASONS)}
    <label>${L.orderReason}</label>${radios('order_reason', ORDER_REASONS)}
    ${likert('clarity', L.clarity)}
    ${likert('security', L.security)}
    ${likert('frustration', L.frustration)}
    <label for="free">${L.free}</label><textarea id="free" maxlength="500" rows="3"></textarea>
    <p id="err" class="error"></p><button class="primary" id="ok">${L.submit}</button>`;
  $('ok').onclick = () => {
    if (frozen) return submit();
    S.survey = {
      path_reason: picked('path_reason'), order_reason: picked('order_reason'),
      clarity: Number(picked('clarity')), security: Number(picked('security')), frustration: Number(picked('frustration')),
      free_text: $('free').value.trim(),
    };
    S.timestamps.survey_submit = now();
    const payload = { ...S, study_version: STUDY_VERSION, data_version: data.version, is_test: IS_TEST, user_agent: navigator.userAgent.slice(0, 300) };
    const errors = validateSubmission(payload, data);
    if (errors.length) { $('err').textContent = L.errSurvey; console.warn('validation', errors); return; }
    frozen = payload;
    panel.querySelectorAll('input, textarea').forEach((x) => { x.disabled = true; });
    submit();
  };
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

// 이번 판 기록으로 만든 개인 문단: 방문 순서, 기준별로 가장 좋은 후보를 고른 횟수, 목적지 바꾸기, 재생, 오래 고민한 구간
function myChoices(chosen) {
  const best = { time_s: 0, clearance_cm: 0, motion_cm: 0 };
  S.segments.forEach((s, k) => {
    const cands = data.segments[`${s.from}>${s.to}`];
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
  const chosen = S.segments.map((s) => data.segments[`${s.from}>${s.to}`].find((c) => c.id === s.chosen));
  const r = tendency(S.segments.map((s) => {
    const cands = data.segments[`${s.from}>${s.to}`], ids = s.shown.map((x) => x.cand_id);
    return { candidates: ids.map((id) => cands.find((c) => c.id === id)), chosenIdx: ids.indexOf(s.chosen) };
  }));
  const bars = ['time_s', 'clearance_cm', 'motion_cm'].map((k) => {
    const v = r.scores[k];
    return `<label>${L.bars[k]} ${v == null ? `<span class="muted">${L.noCompare}</span>` : Math.round(v)}</label><div class="bar"><i style="width:${v ?? 0}%"></i></div>`;
  }).join('');
  const total = (k) => Math.round(chosen.reduce((a, c) => a + c[k], 0) * 10) / 10;
  const text = TYPE_TEXT[lang][r.type], name = lang === 'en' ? EN_TYPES[r.type ?? 'none'] : r;   // 한국어 유형 이름은 scoring.js 가 돌려준 것
  panel.innerHTML = `<div class="result"><p class="muted">${L.myType}</p><h1>${esc(name.name)}${text ? `<br><small>${esc(text.title)}</small>` : ''}</h1><p>${esc(name.line)}</p>${bars}
    <h3>${L.choicesTitle}</h3>${myChoices(chosen)}
    <p>${L.finalRoute(total('time_s'), total('motion_cm'), Math.min(...chosen.map((c) => c.clearance_cm)))}</p>
    <button id="replay">${L.replay(REPLAY_SPEED)}</button>
    ${text ? `<h3>${L.aboutTitle}</h3>${text.about.map((t) => `<p>${esc(t)}</p>`).join('')}
    <h3>${L.matchTitle}</h3><p>${esc(text.match)}</p>
    <h3>${L.tipTitle}</h3><p>${esc(text.tip)}</p>` : ''}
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
