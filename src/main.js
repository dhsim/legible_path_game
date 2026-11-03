// 게임 진행: 시작(참가자 정보, 동의) → 게임 전 척도 두 화면(ATI + 지시 응답 문항, 자동화 신뢰 성향) → 연습 1구간(모든 작업이 shelf 의 연습을 함께 씀) → 작업 순서 배정 →
//   작업마다 [소개(장면 + 소개 애니메이션 + 글) → (화면에서 다음 목적지를 정하기 → 그 구간 경로 선택) × 목적지 5곳] →
//   설문 → 확인 문제(숫자를 보여 준 조건만, 연습 카드) → 제출 → 성향 결과(작업들을 합쳐 지표 key 마다)
import { createScene } from './scene.js';
import { STUDY_VERSION, CONDITIONS, LANGS, SOURCES, AGE_RANGES, MAJORS, ACADEMIC_STATUS, ROBOT_MONTHS_MAX, ROBOT_EXPERIENCE_KINDS, ROBOT_USE_FREQ, ATI_PAGE, PTT,
  PATH_REASONS, ORDER_REASONS, LOOK_AT, EST_MINUTES, MAX_PLAYS, STUDY_TASKS, MAX_TASKS, PRACTICE_TASK, START_WAIT_MS } from '../lib/config.js';
import { tendency } from '../lib/scoring.js';
import { TYPE_TEXT } from './result_text.js';
import { STR, EN_OPTIONS, TYPES } from './i18n.js';
import { validateSubmission, orderTasks, isMonths } from '../lib/validate.js';
import { createItemTimer } from '../lib/item_times.js';

const API = '/api';   // 화면과 같은 곳에 배포되는 서버 함수
const qs = new URLSearchParams(location.search);
// 저장하지 않고 화면만 시험. 브랜치·PR 미리보기 빌드(VITE_DRY_RUN=1, firebase-deploy.yml)는 늘 이 모드: 미리보기의 /api 는 main 의 실제 저장 서버로 가기 때문
const DRY_RUN = qs.has('dryrun') || import.meta.env.VITE_DRY_RUN === '1';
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
// 모바일에서 다음 단계가 이전 화면의 스크롤 위치를 이어받지 않게 한다.
const screenTop = () => requestAnimationFrame(() => {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  panel.scrollTop = 0;
});

function browserId() {
  try {
    let id = localStorage.getItem('lpg_browser_id');
    if (!id) { id = uid(); localStorage.setItem('lpg_browser_id', id); }
    return id;
  } catch { return `no-storage-${uid()}`; }
}

// 할 작업 A, B: 주소 ?tasks=a,b(등록된 작업, 시험 응답으로 표시) > config.STUDY_TASKS(모두 등록돼 있으면) > [연습 작업](아직 작업이 없을 때, 시험 응답)
const index = await fetch('/data/tasks/index.json').then((r) => r.json());
const fileOf = Object.fromEntries(index.tasks.map((t) => [t.id, t.file]));
// 개발 서버 전용 작업 고르기(?pick=1): 등록된 작업을 모두 보여 주고, 고른 작업(목록 순서가 A, B)으로 ?tasks= 주소를 연다. 다른 주소 값(dryrun, lang 등)은 그대로 둔다.
// ref: Vite 'Env Variables and Modes' (import.meta.env.DEV 는 개발 서버에서만 참, 빌드 때 상수로 바뀌어 배포 판에서는 이 코드가 빠짐), https://vite.dev/guide/env-and-mode
if (import.meta.env.DEV && qs.has('pick')) {
  panel.innerHTML = `<h2>Pick tasks (dev only)</h2><p>Check 1-${MAX_TASKS} tasks. Add dryrun=1 to the address to play without saving.</p>` +
    index.tasks.map((t) => `<label><input type="checkbox" value="${esc(t.id)}"> ${esc(t.id)} · ${esc(t.name.ko)} / ${esc(t.name.en)}</label><br>`).join('') +
    '<button id="pickGo" disabled>Start</button>';
  const picked = () => [...panel.querySelectorAll('input:checked')].map((c) => c.value);
  panel.onchange = () => { const n = picked().length; $('pickGo').disabled = n < 1 || n > MAX_TASKS; };
  $('pickGo').onclick = () => { const q = new URLSearchParams(location.search); q.delete('pick'); q.set('tasks', picked().join(',')); location.search = q.toString(); };
  await new Promise(() => {});   // 고르는 동안 게임을 시작하지 않는다(Start 가 새 주소를 연다)
}
const qsTasks = qs.has('tasks') ? qs.get('tasks').split(',').filter(Boolean) : null;
let TASK_IDS = STUDY_TASKS, forcedTest = false;
if (qsTasks) {
  if (!qsTasks.length || qsTasks.length > MAX_TASKS || new Set(qsTasks).size !== qsTasks.length || !qsTasks.every((id) => Object.hasOwn(fileOf, id))) {
    panel.textContent = `?tasks= must list 1-${MAX_TASKS} registered tasks: ${Object.keys(fileOf).join(', ')}`;
    throw new Error('invalid ?tasks=');
  }
  TASK_IDS = qsTasks; forcedTest = true;
} else if (!STUDY_TASKS.every((id) => Object.hasOwn(fileOf, id))) {
  console.warn(`study tasks ${STUDY_TASKS.join(',')} are not registered yet; running '${PRACTICE_TASK}' as a test session`);
  TASK_IDS = [PRACTICE_TASK]; forcedTest = true;
}
const IS_TEST = DRY_RUN || qs.has('test') || forcedTest;      // 분석에서 뺄 시험 응답 표시
const DATA = Object.fromEntries(await Promise.all([...new Set([PRACTICE_TASK, ...TASK_IDS])].map(async (id) => [id, await fetch(`/data/tasks/${fileOf[id]}`).then((r) => r.json())])));
const PR = DATA[PRACTICE_TASK];

// 화면 언어: 주소의 ?lang=ko|en, 없으면 브라우저 언어. 시작 화면에서만 바꿀 수 있고 응답에 저장한다.
const browserLang = (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
let lang = LANGS.includes(qs.get('lang')) ? qs.get('lang') : browserLang;
let L = STR[lang];
const opt = (v) => (lang === 'en' ? EN_OPTIONS[v] : v);   // 저장 값은 그대로, 보여 주는 글만 바꿈
const label = (m) => m.label[lang], unit = (m) => m.unit[lang], txt = (m) => m.text[lang];
const fmt = (m, v) => `${v.toFixed(m.decimals)}${unit(m)}`;   // 카드 숫자는 지표의 소수 자리 그대로(이동 시간은 늘 한 자리)

// 실험 조건은 참가자마다 무작위 배정(config.CONDITIONS 가 하나면 늘 그 조건)
const S = { submission_id: uid(), session_id: uid(), browser_id: browserId(), condition: randomOf(CONDITIONS), lang, src: SRC, is_pilot: SRC === 'pilot', tasks: [], timestamps: {}, hidden_ms: 0 };
const SHOW_NUMBERS = S.condition !== 'numbers_hidden';
// 문항(화면)별 걸린 시간과 질문별 답한 시각(lib/item_times.js). 입력이 바뀔 때마다 그 질문의 마지막 답 시각을 고친다.
const timer = createItemTimer(now);
const Q_OF = { age: 'age_range', major: 'major', academic: 'academic_status', months: 'robot_exp_months', months_na: 'robot_exp_months', exp_kind: 'robot_exp_kind', freq: 'robot_use_freq', consent: 'consent', privacy_consent: 'privacy_consent', free: 'free_text' };
const onAnswer = (ev) => { const el = ev.target, q = Q_OF[el.id] || (el.type === 'radio' ? el.name.replace(/^ck_/, '') : null); if (q) timer.answer(q); };
panel.addEventListener('input', onAnswer);
panel.addEventListener('change', (ev) => { if (ev.target.type === 'radio' || ev.target.type === 'checkbox' || ev.target.tagName === 'SELECT') onAnswer(ev); });
let frozen = null;   // 처음 제출한 내용. 재시도 때 그대로 다시 보낸다
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = now();
  else if (hiddenAt) { S.hidden_ms += now() - hiddenAt; hiddenAt = null; }
});

let cur = null;   // 지금 하는 작업 { data, rec(S.tasks 의 기록) }
const goalName = (data, id) => (id === 'start' ? L.startName : data.goals.find((g) => g.id === id).label);
const goalQ = (data, id) => (id === 'start' ? data.start.q : data.goals.find((g) => g.id === id).q);
const cardOf = (entry, id) => entry.cards.find((c) => c.id === id);
const selectableGoals = (data) => data.goals.filter((g) => g.selectable !== false);
const firstCard = (entry) => entry && entry.cards[0];
const reversedCard = (card) => {
  const duration = card.t.at(-1);
  return { ...card, id: `${card.id}:reverse`, q: [...card.q].reverse(), t: [...card.t].reverse().map((t) => duration - t) };
};

// 3D 화면: 작업이 바뀌면 이전 장면을 정리하고 새로 만든다. 시점 버튼(틀에 가려 안 보일 때)은 화면 칸에 한 번만 붙인다
let goalTap = null, viewChanges = 0;   // viewChanges: 지금 화면에서 시점을 바꾼 횟수(끌기, 시점 버튼)
let view = null, viewData = null;
function showScene(data) {
  if (viewData !== data) {
    view?.dispose();
    view = createScene($('view'), data, {
      onGoalTap: () => goalTap,
      onViewChange: () => { viewChanges += 1; },
      onPlaybackState: (state) => {
        const b = $('pauseMotion'); if (!b) return;
        b.disabled = state === 'idle'; b.textContent = state === 'paused' ? L.resumeMotion : L.pauseMotion;
      },
    });
    viewData = data;
  }
  return view;
}
$('view').insertAdjacentHTML('beforeend', '<div class="views"><button data-v="back"></button><button data-v="top"></button><button data-v="side"></button><button id="pauseMotion" class="pause-motion" disabled></button></div>');
$('view').querySelectorAll('.views button').forEach((b) => { b.onclick = () => { viewChanges += 1; view.setView(b.dataset.v); }; });
$('pauseMotion').onclick = () => view.togglePause();
// 첫 화면과 게임 전 질문의 3D: 작업이 하나면(시험 링크 ?tasks=X) 그 작업 장면. 둘이면 숨기고 연습부터 보인다.
// 작업 순서(AB/BA)는 동의하고 시작한 뒤에 정해지므로, 한 작업 장면을 미리 보여 주면 절반은 첫 작업과 다른 장면을 보게 된다.
const ONE_TASK = TASK_IDS.length === 1;
showScene(ONE_TASK ? DATA[TASK_IDS[0]] : PR);
$('view').hidden = true;   // 진입 화면은 모바일에서 설문이 잘리지 않도록 3D 장면을 숨긴다.

function setLang(l) {
  lang = l; L = STR[l]; S.lang = l;
  document.documentElement.lang = l;
  const taskNames = TASK_IDS.map((id) => DATA[id].name[l]);
  document.title = taskNames.length === 1 ? `${taskNames[0]} | ${L.title}` : `${taskNames.join(' + ')} | ${L.title}`;
  for (const d of Object.values(DATA)) d.goals.forEach((g) => { g.label = g.name[l]; });
  view.markOrder(cur ? cur.rec.order : []);
  $('view').querySelectorAll('.views button').forEach((b) => { b.textContent = L.views[b.dataset.v]; });
  $('pauseMotion').textContent = view.isPaused() ? L.resumeMotion : L.pauseMotion;
}
setLang(lang);

const options = (list) => `<option value="">${L.pick}</option>` + list.map((x) => `<option value="${esc(x)}">${esc(opt(x))}</option>`).join('');   // 기본값이 그대로 저장되지 않게 빈 칸부터
const radios = (name, list, show = opt) => list.map((x) => `<label class="choice"><input type="radio" name="${name}" value="${esc(x)}"> ${esc(show(x))}</label>`).join('');
const likert = (name, q) => `<label>${q}</label><div class="likert">${[1, 2, 3, 4, 5].map((v) =>
  `<label><input type="radio" name="${name}" value="${v}"><span>${v}</span></label>`).join('')}<label class="na"><input type="radio" name="${name}" value="na"><span>${L.na}</span></label></div><p class="muted">${L.scale}</p>`;
const picked = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
const likertValue = (name) => { const v = picked(name); return v === undefined ? undefined : v === 'na' ? null : Number(v); };   // null = 답하지 않음

// 시작 등록: 제출이 없는 세션을 중도 이탈로 센다. 서버가 붙인 시트 행 번호와 그 번호로 정한 작업 순서({ row, order })를 돌려준다.
// 실패하면 2초 간격으로 다시 보내고(최대 3번), 끝내 실패하면 null. 게임 진행은 막지 않는다(연습 화면 동안 진행됨).
// ponytail: 앞 요청이 시트에 저장됐는데 응답만 끊기면 재시도가 같은 session_id 행을 하나 더 만든다. 화면은 받은 응답의 행 번호를 응답에 남기므로
// 분석은 제출의 assignment.row 를 쓴다(api/start.js 설명). 기다리는 시간(START_WAIT_MS)이 지난 뒤 온 응답은 쓰지 않는다(그때는 assignment.source 가 fallback).
async function registerStart(body) {
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(`${API}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true, body });
      if (!r.ok) throw new Error(`status ${r.status}`);
      return await r.json();
    } catch (e) {
      if (k < 2) await sleep(2000); else console.warn('start not recorded', e);
    }
  }
  return null;
}
let assignP = Promise.resolve(null);

const PROFILE = ['age', 'major', 'academic', 'months', 'exp_kind', 'freq'], CHECKS = ['months_na', 'consent', 'privacy_consent'];
function intro() {
  screenTop();
  timer.start('intro');
  const keep = PROFILE.map((id) => $(id)?.value ?? ''), checked = CHECKS.map((id) => $(id)?.checked ?? false);   // 언어를 바꿔 다시 그릴 때 입력을 남긴다
  panel.innerHTML = `
    <div class="lang">${LANGS.map((l) => `<button data-l="${l}" class="${l === lang ? 'on' : ''}">${l === 'ko' ? '한국어' : 'English'}</button>`).join('')}</div>
    <h1>${L.title}</h1>
    <p class="intro-copy">${L.intro(TASK_IDS.length, DATA[TASK_IDS[0]].goals.length, EST_MINUTES)}</p>
    <p class="note">${L.note}</p>
    <p class="motion-warning">${L.simulationNotice}</p>
    <label for="age">${L.age}</label><select id="age">${options(AGE_RANGES)}</select>
    <label for="major">${L.major}</label><select id="major">${options(MAJORS)}</select>
    <label for="academic">${L.academic}</label><select id="academic">${options(ACADEMIC_STATUS)}</select>
    <label for="exp_kind">${L.expKind}</label><select id="exp_kind">${options(ROBOT_EXPERIENCE_KINDS)}</select>
    <label for="months">${L.months}</label><div class="years"><input id="months" type="number" inputmode="numeric" min="0" max="${ROBOT_MONTHS_MAX}" step="1"><span>${L.monthsUnit}</span></div>
    <label class="choice"><input type="checkbox" id="months_na"> ${L.na}</label>
    <label for="freq">${L.freq}</label><select id="freq">${options(ROBOT_USE_FREQ)}</select>
    <details class="study-info"><summary>${L.privacyInfo}</summary><p class="note">${L.privacyDetails}</p></details>
    <label class="choice"><input type="checkbox" id="consent"> ${L.consent}</label>
    <label class="choice"><input type="checkbox" id="privacy_consent"> ${L.privacyConsent}</label>
    <p id="err" class="error"></p>
    <button class="primary" id="go">${L.start}</button>${IS_TEST ? `<button id="testerSkip">${L.testerSkip}</button>` : ''}`;
  PROFILE.forEach((id, k) => { $(id).value = keep[k]; });
  CHECKS.forEach((id, k) => { $(id).checked = checked[k]; });
  const monthsNa = () => { $('months').disabled = $('months_na').checked || $('exp_kind').value === '없음'; if ($('exp_kind').value === '없음') $('months').value = 0; };
  $('months_na').onchange = monthsNa; $('exp_kind').onchange = monthsNa; monthsNa();
  panel.querySelectorAll('.lang button').forEach((b) => { b.onclick = () => { setLang(b.dataset.l); intro(); }; });
  $('go').onclick = () => {
    const months = $('months_na').checked ? null : $('months').valueAsNumber;
    if (['age', 'major', 'academic', 'exp_kind', 'freq'].some((id) => !$(id).value)) { $('err').textContent = L.errProfile; return; }
    if (!isMonths(months)) { $('err').textContent = L.errMonths(ROBOT_MONTHS_MAX); return; }
    if (!$('consent').checked || !$('privacy_consent').checked) { $('err').textContent = L.errConsent; return; }
    Object.assign(S, { age_range: $('age').value, major: $('major').value, academic_status: $('academic').value, robot_exp_months: months, robot_exp_kind: $('exp_kind').value, robot_use_freq: $('freq').value, consent: true, privacy_consent: true,
      viewport: { w: Math.round(window.innerWidth), h: Math.round(window.innerHeight), dpr: window.devicePixelRatio || 1 } });
    S.timestamps.start = now();
    timer.end('intro', S.timestamps.start);
    if (!DRY_RUN) assignP = registerStart(JSON.stringify({ session_id: S.session_id, browser_id: S.browser_id, condition: S.condition, lang: S.lang, study_version: STUDY_VERSION, data_version: PR.version, tasks: TASK_IDS, is_test: IS_TEST, is_pilot: S.is_pilot, src: S.src, t_start: S.timestamps.start }));
    scalePage(0);
  };
  if (IS_TEST) $('testerSkip').onclick = () => {
    // 미리보기에서만: 실제 참가자 화면에는 이 버튼이 없으며, 제출 없이 작업 장면만 빠르게 확인한다.
    const t0 = now(), t1 = t0 + 1, t2 = t0 + 2;
    Object.assign(S, {
      age_range: AGE_RANGES[0], major: MAJORS[0], academic_status: ACADEMIC_STATUS[0],
      robot_exp_months: 0, robot_exp_kind: '없음', robot_use_freq: '전혀 없음', consent: true, privacy_consent: true,
      viewport: { w: Math.round(window.innerWidth), h: Math.round(window.innerHeight), dpr: window.devicePixelRatio || 1 },
      ati: { ...Object.fromEntries(ATI_PAGE.map((key) => [key, null])), t_shown: t0, t_submit: t1 },
      ptt: { ...Object.fromEntries(PTT.items.map(({ key }) => [key, null])), t_shown: t1, t_submit: t2 },
    });
    S.timestamps.start = t0;
    timer.end('intro', t0); timer.start('ati', t0); timer.end('ati', t1); timer.start('ptt', t1); timer.end('ptt', t2);
    practice();
  };
}

// 게임 전 척도: 척도마다 한 화면(공식 설문지가 척도마다 안내 하나와 응답 단계 머리글 하나로 문항을 묶어 보여 줌, lib/config.js 의 ATI·PTT 출처).
// 응답 단계마다 이름을 붙여 보여 준다(공식 설문지처럼, 그리고 지시 응답 문항이 단계 이름으로 답을 정하므로). 답하지 않음도 고를 수 있고 화면을 막지 않는다.
const SCALE_PAGES = [{ id: 'ati', keys: ATI_PAGE, intro: 'atiIntro' }, { id: 'ptt', keys: PTT.items.map((x) => x.key), intro: 'pttIntro' }];
// 화면 읽기 도구가 선택지마다 어느 문항인지 읽도록 질문 글을 라디오 묶음의 이름으로 잇는다
const scaleItem = (name, q, sc) => `<label id="q_${name}">${esc(q)}</label><div class="likert labeled" role="radiogroup" aria-labelledby="q_${name}" style="--n:${sc.labels.length}">${sc.labels.map((l, i) =>
  `<label><input type="radio" name="${name}" value="${i + 1}"><span>${esc(l)}</span></label>`).join('')}<label class="na"><input type="radio" name="${name}" value="na"><span>${esc(sc.na)}</span></label></div>`;
function scalePage(k) {
  screenTop();
  const pg = SCALE_PAGES[k], sc = L.scales[pg.id];
  panel.innerHTML = `<h2>${L.scaleTitle(k + 1, SCALE_PAGES.length)}</h2><p class="muted">${esc(L[pg.intro])}</p>
    ${pg.keys.map((key) => scaleItem(key, L.items[key], sc)).join('')}
    <p id="err" class="error"></p><button class="primary" id="ok">${L.next}</button>`;
  window.scrollTo(0, 0);   // 앞 화면에서 내려 둔 위치로 열리면 안내와 첫 문항을 지나친다
  const t_shown = now();
  timer.start(pg.id, t_shown);
  $('ok').onclick = () => {
    const ans = Object.fromEntries(pg.keys.map((key) => [key, likertValue(key)]));
    if (Object.values(ans).includes(undefined)) { $('err').textContent = L.errScale(sc.na); return; }
    S[pg.id] = { ...ans, t_shown, t_submit: now() };
    timer.end(pg.id, S[pg.id].t_submit);
    if (k + 1 < SCALE_PAGES.length) scalePage(k + 1); else practice();
  };
}

// 카드 내용(이름 + 그 작업의 숫자 세 개). 숫자를 숨긴 조건이면 이름만.
const cardHtml = (s, c, metrics, extra = '') => `<div class="card${extra}" data-id="${s.cand_id}"><div class="head"><span class="swatch" style="background:${s.color}"></span>${L.route(s.label)}</div>
  ${SHOW_NUMBERS ? `<div class="nums">${metrics.map((m) => `<div>${esc(label(m))}<b>${fmt(m, c[m.key])}</b></div>`).join('')}</div>` : ''}</div>`;
const cardNote = (data) => [...data.metrics.map((m) => txt(m).note).filter(Boolean), ...(data.common_cm === 0 ? [] : [L.commonNote(data.common_cm)])].map(esc).join(' ');
const needsMotionWarning = (data, cand, cands) => {
  const burden = data.metrics.filter((m) => /acc|tilt|approach/i.test(m.key));
  return burden.some((m) => Number.isFinite(cand[m.key]) && cand[m.key] === Math.max(...cands.map((x) => x[m.key])));
};

// 후보 카드 화면. 구간의 카드 묶음(버전) 중 하나를 무작위로 고르고, 이름(A/B/C), 색, 위치도 참가자마다 섞는다.
function choose({ item, title, sub, data, entry, from }, done) {
  screenTop();
  view.stop(); view.setPose(from);
  const set_index = Math.floor(Math.random() * entry.sets.length);
  const cands = entry.sets[set_index].map((id) => cardOf(entry, id));
  const perm = shuffle(cands.map((_, i) => i)), colors = shuffle(COLORS);
  const shown = perm.map((ci, pos) => ({ cand_id: cands[ci].id, label: LABELS[pos], color: colors[pos], pos }));
  view.showCandidates(shown.map((s, k) => ({ id: s.cand_id, q: cands[perm[k]].q, color: s.color })));
  view.highlight(null);
  panel.innerHTML = `<h2>${title}</h2><p class="muted">${sub}</p>` + shown.map((s, k) => cardHtml(s, cands[perm[k]], data.metrics)).join('') +
    `<p class="muted" id="hint">${L.cardHint}</p><p class="motion-warning" id="motionWarning" hidden role="alert"></p>${SHOW_NUMBERS ? `<p class="note">${cardNote(data)}</p>` : ''}<p id="err" class="error"></p><button class="primary" id="ok" disabled>${L.confirm}</button>`;
  const t_shown = now(), hidden0 = S.hidden_ms, full = {}, play_events = [];   // play_events: 카드를 눌러 재생한 순서, 시각, 끝까지 봤는지
  timer.start(item, t_shown);
  viewChanges = 0;
  let chosen = null;
  const stopPlay = (t) => { const last = play_events[play_events.length - 1]; if (last && last.t_end == null) last.t_end = t; };
  panel.querySelectorAll('.card').forEach((el) => {
    el.onclick = () => {
      chosen = el.dataset.id;
      panel.querySelectorAll('.card').forEach((x) => x.classList.toggle('selected', x === el));
      $('ok').disabled = false;
      const c = cands.find((x) => x.id === chosen), id = chosen, t = now();
      $('motionWarning').hidden = !needsMotionWarning(data, c, cands);
      if (!$('motionWarning').hidden) $('motionWarning').textContent = L.motionWarning;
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
  $('view').hidden = false;
  showScene(PR);
  choose({ item: 'practice', title: L.practiceTitle, sub: L.practiceSub, data: PR, entry: PR.practice, from: PR.practice.from.q }, (r) => {
    S.practice = { task_id: PRACTICE_TASK, data_version: PR.version, data_hash: PR.hash, phase: 'practice', ...r };   // 연습은 결과 점수에 넣지 않지만 표시 배정과 시간은 남긴다
    assign();
  });
}

// 작업 순서: 서버가 시트 행 번호로 정한 AB/BA(4명씩 ABBA/BAAB, lib/config.js). 연습을 마친 뒤 START_WAIT_MS 까지 기다리고, 그때까지 없으면 화면이 무작위로 정한다.
async function assign() {
  screenTop();
  view.stop(); view.showCandidates([]);
  panel.innerHTML = `<p class="muted">${L.preparing}</p>`;
  const r = await Promise.race([assignP, sleep(START_WAIT_MS).then(() => null)]);
  const server = r && ['AB', 'BA'].includes(r.order) && Number.isInteger(r.row);
  S.assignment = server ? { source: 'server', row: r.row, order: r.order, tasks: [...TASK_IDS] } : { source: 'fallback', row: null, order: randomOf(['AB', 'BA']), tasks: [...TASK_IDS] };
  S.task_order = orderTasks(TASK_IDS, S.assignment.order);
  startTask(0);
}

function startTask(i) {
  const id = S.task_order[i], data = DATA[id];
  cur = { data, rec: { task_id: id, position: i, data_version: data.version, data_hash: data.hash, order: [], segments: [] } };
  S.tasks.push(cur.rec);
  taskIntro();
}

// 작업 소개: 장면을 그 작업으로 바꾸고, 소개 구간(demo)을 반복 재생하면서 글을 함께 보여 준다. 시작 버튼은 바로 누를 수 있고
// (카드 화면이 끝까지 보기를 강제하지 않고 played_full 만 남기는 것과 같게) 소개 경로를 한 번이라도 끝까지 봤는지 intro_played_full 로 남긴다.
function taskIntro() {
  screenTop();
  const { data, rec } = cur, v = showScene(data);
  v.stop(); v.showCandidates([]); v.markOrder([]); v.setPose(data.start.q);
  panel.innerHTML = `<h2>${L.taskTitle(rec.position + 1, S.task_order.length, esc(data.name[lang]))}</h2><p class="intro-copy">${esc(L.taskIntro?.[data.id] || data.intro[lang])}</p>
    <p class="camera-tip">${L.cameraHelp}</p><p class="muted">${L.introHint}</p><button class="primary" id="go">${L.introGo}</button>`;
  rec.t_intro_shown = now(); rec.intro_played_full = false;
  timer.start(`task${rec.position + 1}_intro`, rec.t_intro_shown);
  const demo = data.demo && { id: 'demo', q: data.demo.q };
  const loop = () => { v.setPose(demo.q[0]); v.play(demo, () => { rec.intro_played_full = true; loop(); }); };
  if (demo) loop();
  $('go').onclick = () => { rec.t_intro_ack = now(); timer.end(`task${rec.position + 1}_intro`, rec.t_intro_ack); v.stop(); pickGoal(0); };
}

// 다음 목적지 정하기: 위 화면에서 아직 안 들른 목적지를 누르고 "이 목적지로 가기"로 확정하면 그 구간의 카드가 나온다.
// 확정 전에는 다른 목적지로 바꿀 수 있고(순서를 고민할 수 있게), 눌러 본 목적지와 시각을 goal_events 에 남긴다.
// 카드는 확정한 뒤에만 보이므로, 카드를 보고 목적지를 바꾸는 일(보여 줄 카드 묶음을 스스로 고르는 일)은 생기지 않는다.
function pickGoal(i) {
  screenTop();
  const { data, rec } = cur, goals = selectableGoals(data), from = data.workflow ? 'start' : i === 0 ? 'start' : rec.order[i - 1];
  view.stop(); view.showCandidates([]); view.markOrder(rec.order); view.setPose(goalQ(data, from));
  const left = goals.filter((g) => !rec.order.includes(g.id)).map((g) => esc(g.label)).join(', ');
  panel.innerHTML = `<h2>${L.goalTitle(i + 1, goals.length)}</h2>
    <p>${L.goalAsk(left)}</p>
    <p class="camera-tip">${L.cameraHelp}</p><p class="muted">${L.goalHelp}</p><p id="picked"></p><p id="err" class="error"></p>
    <button class="primary" id="go" disabled>${L.goalGo}</button>`;
  const t_goal_shown = now(), hidden0 = S.hidden_ms, goal_events = [];
  timer.start(`task${rec.position + 1}_goal_${i + 1}`, t_goal_shown);
  viewChanges = 0;
  goalTap = (id) => {
    if (!goals.some((g) => g.id === id)) return;
    if (rec.order.includes(id)) { $('err').textContent = L.errVisited; return; }
    if (goal_events.at(-1)?.to === id) return;   // 지금 고른 목적지
    if (goal_events.length >= MAX_PLAYS) { $('err').textContent = L.errSwitchLimit; return; }
    $('err').textContent = '';
    goal_events.push({ to: id, t: now() });
    view.markOrder([...rec.order, id]);
    $('picked').innerHTML = L.goalPicked(esc(goalName(data, id)));
    $('go').disabled = false;
  };
  $('go').onclick = () => {
    const to = goal_events.at(-1)?.to;
    if (!to) return;
    goalTap = null;
    const t_goal_commit = now();
    timer.end(`task${rec.position + 1}_goal_${i + 1}`, t_goal_commit);
    segment(i, to, { t_goal_shown, t_goal_commit, goal_events, goal_view_changes: viewChanges, goal_hidden_ms: S.hidden_ms - hidden0 });
  };
}

function segment(i, to, goalPick) {
  const { data, rec } = cur, goals = selectableGoals(data);
  const workflow = data.workflow?.type === 'pickup-drop-return' ? data.workflow : null;
  const from = workflow ? 'start' : i === 0 ? 'start' : rec.order[i - 1];
  const routeTo = to;
  const entry = data.segments[`${from}>${routeTo}`];
  const chooseRoute = () => choose({ item: `task${rec.position + 1}_route_${i + 1}`, title: L.segTitle(i + 1, goals.length, esc(goalName(data, from)), esc(goalName(data, routeTo))), sub: SHOW_NUMBERS ? L.segSub : L.segSubHidden, data, entry, from: goalQ(data, from) }, (r, cands) => {
    rec.order.push(to);
    rec.segments.push({ index: i, from, to: routeTo, selected_item: to, ...goalPick, ...r });
    const c = cands.find((x) => x.id === r.chosen);
    view.showCandidates([{ id: c.id, q: c.q, color: '#1f2430' }]);
    panel.innerHTML = `<p class="muted">${L.moving}</p>`;
    view.setPose(goalQ(data, from));
    const next = () => (i + 1 < goals.length ? pickGoal(i + 1) : rec.position + 1 < S.task_order.length ? startTask(rec.position + 1) : survey());
    // 참가자가 고른 목적지까지 간 뒤, 후속 처리와 복귀는 자동 재생한다. 이 구간은 카드와 분석값에 포함하지 않는다.
    view.play(c, () => {
      if (!workflow) return next();
      const delivery = firstCard(data.segments[`${to}>${workflow.drop}`]);
      const returnHome = firstCard(data.segments[`start>${workflow.drop}`]);
      if (!delivery || !returnHome) return next();
      view.showCandidates([]);
      view.carryItem(to);
      view.play(delivery, () => {
        view.stowItem(to);
        view.play(reversedCard(returnHome), next);
      });
    });
  });

  chooseRoute();
}

// 참가자가 본 카드 숫자(작업 순서대로, 같은 key 는 한 번)
const seenMetrics = () => [...new Map(S.task_order.flatMap((id) => DATA[id].metrics).map((m) => [m.key, m])).values()];

function survey() {
  screenTop();
  S.timestamps.survey_shown = now();
  timer.start('survey', S.timestamps.survey_shown);
  view.showCandidates([]);
  const reasons = seenMetrics(), byKey = Object.fromEntries(reasons.map((m) => [m.key, m]));
  panel.innerHTML = `<h2>${L.surveyTitle}</h2>
    <label>${L.pathReason}</label>${radios('path_reason', [...reasons.map((m) => m.key), ...PATH_REASONS], (x) => (byKey[x] ? label(byKey[x]) : opt(x)))}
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
    const missing = [
      ['path_reason', sv.path_reason], ['order_reason', sv.order_reason], ['look_at', sv.look_at],
      ['clarity', sv.clarity], ['security', sv.security], ['frustration', sv.frustration],
    ].filter(([, v]) => v === undefined).map(([k]) => k);
    if (missing.length) {
      $('err').textContent = `${L.errSurvey} (${missing.join(', ')})`;
      panel.querySelector(`input[name="${missing[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const t = now();
    // 설문 화면에서 응답 전체를 검사한다(아직 풀지 않은 확인 문제만 빼고). 확인 문제 화면으로 넘어간 뒤에는 설문으로 돌아갈 수 없기 때문
    const errors = validateSubmission(payloadOf({ ...S, survey: sv, timestamps: { ...S.timestamps, survey_submit: t } }, { survey: t }), DATA).filter((m) => m !== 'practice check invalid');
    if (errors.length) { $('err').textContent = `${L.errSurvey} ${errors.join(', ')}`; console.warn('validation', errors); return; }
    S.survey = sv;
    S.timestamps.survey_submit = t;
    timer.end('survey', t);
    if (SHOW_NUMBERS) check(); else finish();
  };
}

// 확인 문제(숫자를 보여 준 조건만): 본 게임과 설문을 마친 뒤에 연습 카드를 다시 보여 주고 연습 카드의 숫자마다 같은 방식으로 묻는다.
// 본 게임 앞에 두면 묻는 숫자에 주의가 쏠리고 "숫자를 읽으라"는 신호가 되어 선택에 영향을 줄 수 있어서, 선택이 다 끝난 뒤에 둔다. 정답은 알려 주지 않는다.
function check() {
  screenTop();
  view.showCandidates([]);
  const pr = S.practice, ordered = [...pr.shown].sort((a, b) => a.pos - b.pos), card = (s) => cardOf(PR.practice, s.cand_id);
  const bestLabels = (m) => {
    const vals = ordered.map((s) => card(s)[m.key]), top = m.better === 'asc' ? Math.min(...vals) : Math.max(...vals);
    return ordered.filter((s) => card(s)[m.key] === top).map((s) => s.label);
  };
  const ask = (name) => ordered.map((s) => `<label class="choice"><input type="radio" name="${name}" value="${s.label}"> ${L.route(s.label)}</label>`).join('') +
    `<label class="choice"><input type="radio" name="${name}" value="unknown"> ${L.checkUnknown}</label>`;
  panel.innerHTML = `<h2>${L.checkTitle}</h2><p class="muted">${L.checkIntro}</p>${ordered.map((s) => cardHtml(s, card(s), PR.metrics, ' static')).join('')}
    ${PR.metrics.map((m) => `<label>${esc(txt(m).ask)}</label>${ask(`ck_${m.key}`)}`).join('')}
    <p id="err" class="error"></p><button class="primary" id="ok">${L.submit}</button>`;
  const t_shown = now();
  timer.start('check', t_shown);
  $('ok').onclick = () => {
    if (frozen) return submit();
    const ans = Object.fromEntries(PR.metrics.map((m) => [m.key, picked(`ck_${m.key}`)]));
    if (Object.values(ans).includes(undefined)) { $('err').textContent = L.errCheck; return; }
    S.practice.check = { ...ans, ...Object.fromEntries(PR.metrics.map((m) => [`${m.key}_ok`, bestLabels(m).includes(ans[m.key])])), t_shown, t_answer: now() };
    timer.end('check', S.practice.check.t_answer);
    finish();
  };
}

// 응답을 묶어 검사하고 고정한 뒤 보낸다(설문 또는 확인 문제의 제출 버튼)
const payloadOf = (s, ended) => ({ ...s, ...timer.snapshot(ended), study_version: STUDY_VERSION, is_test: IS_TEST, user_agent: navigator.userAgent.slice(0, 300) });
function finish() {
  const payload = payloadOf(S);
  const errors = validateSubmission(payload, DATA);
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

// 구간마다 실제로 보여 준 카드 묶음(위치 순서)과 고른 카드
const shownCards = (data, s) => s.shown.map((x) => cardOf(data.segments[`${s.from}>${s.to}`], x.cand_id));
const chosenCards = (t) => t.segments.map((s) => cardOf(DATA[t.task_id].segments[`${s.from}>${s.to}`], s.chosen));

// 이번 판 기록으로 만든 개인 문단: 작업별 방문 순서, 지표별로 가장 좋은 후보를 고른 횟수, 목적지 바꾸기, 재생, 오래 고민한 구간
function myChoices(metrics) {
  const segs = S.tasks.flatMap((t) => t.segments.map((s) => ({ s, data: DATA[t.task_id] })));
  const best = metrics.map((m) => {
    const withM = segs.filter(({ data }) => data.metrics.some((x) => x.key === m.key));
    const k = withM.filter(({ s, data }) => {
      const vals = shownCards(data, s).map((c) => c[m.key]), top = m.better === 'asc' ? Math.min(...vals) : Math.max(...vals);
      return cardOf(data.segments[`${s.from}>${s.to}`], s.chosen)[m.key] === top;
    }).length;
    return { best: esc(txt(m).best), k, n: withM.length };
  });
  const switches = segs.reduce((a, { s }) => a + s.goal_events.length - 1, 0);
  const plays = segs.reduce((a, { s }) => a + s.play_events.length, 0);
  const longest = segs.reduce((a, x) => (x.s.decision_ms > a.s.decision_ms ? x : a), segs[0]);
  return `<ul>
    ${S.tasks.map((t) => { const d = DATA[t.task_id]; return `<li>${L.myRoute(esc(d.name[lang]), esc(['start', ...t.order].map((id) => goalName(d, id)).join(' → ')))}</li>`; }).join('')}
    <li>${L.myBest(best)}</li>
    <li>${L.mySwitch(switches)}</li>
    <li>${L.myPlays(plays, esc(goalName(longest.data, longest.s.from)), esc(goalName(longest.data, longest.s.to)), Math.round(longest.s.decision_ms / 100) / 10)}</li>
  </ul>`;
}

// 작업마다 고른 경로들을 지표의 total(sum|min|max)로 합친 값
const AGG = { sum: (xs) => xs.reduce((a, b) => a + b, 0), min: (xs) => Math.min(...xs), max: (xs) => Math.max(...xs) };
function finalRoute(t) {
  const d = DATA[t.task_id], chosen = chosenCards(t);
  return L.finalRoute(esc(d.name[lang]), d.metrics.map((m) => [esc(L.total[m.total](label(m))), fmt(m, AGG[m.total](chosen.map((c) => c[m.key])))]));
}

function result(notice) {
  screenTop();
  const metrics = seenMetrics();
  const segs = S.tasks.flatMap((t) => t.segments.map((s) => ({ candidates: shownCards(DATA[t.task_id], s), chosenIdx: s.shown.findIndex((x) => x.cand_id === s.chosen) })));
  const r = tendency(segs, metrics), top = metrics.find((m) => m.key === r.type);
  const bars = metrics.map((m) => {
    const v = r.scores[m.key];
    return `<label>${esc(txt(m).bar)} ${v == null ? `<span class="muted">${L.noCompare}</span>` : Math.round(v)}</label><div class="bar"><i style="width:${v ?? 0}%"></i></div>`;
  }).join('');
  const name = top ? { name: txt(top).type, line: txt(top).line } : TYPES[lang][r.type ?? 'none'];
  const text = top ? { title: txt(top).title, about: txt(top).about } : TYPE_TEXT[lang][r.type];
  panel.innerHTML = `<div class="result"><p class="muted">${L.myType}</p><h1>${esc(name.name)}${text ? `<br><small>${esc(text.title)}</small>` : ''}</h1><p>${esc(name.line)}</p>${bars}
    <h3>${L.choicesTitle}</h3>${myChoices(metrics)}
    ${S.tasks.map((t) => `<p>${finalRoute(t)}</p>`).join('')}
    ${S.tasks.map((t, i) => `<button class="replay" data-i="${i}">${L.replay(esc(DATA[t.task_id].name[lang]), REPLAY_SPEED)}</button>`).join(' ')}
    ${text ? `<h3>${L.aboutTitle}</h3>${text.about.map((p) => `<p>${esc(p)}</p>`).join('')}` : ''}
    <h3>${L.debriefTitle}</h3><div class="debrief">${L.debrief.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
    <p class="note">${L.disclaimer}</p></div>
    <p class="muted">${esc(notice || L.thanks)}</p>`;
  // 최종 경로 다시 보기: 그 작업 장면으로 바꿔 고른 경로를 이어서 재생
  const replay = (t) => {
    const v = showScene(DATA[t.task_id]), chosen = chosenCards(t);
    v.stop(); v.markOrder(t.order);
    v.showCandidates(chosen.map((c) => ({ id: c.id, q: c.q, color: '#1f2430' })));
    const step = (k) => { if (k < chosen.length) { v.setPose(chosen[k].q[0]); v.play(chosen[k], () => step(k + 1), REPLAY_SPEED); } };
    step(0);
  };
  panel.querySelectorAll('button.replay').forEach((b) => { b.onclick = () => replay(S.tasks[Number(b.dataset.i)]); });
  replay(S.tasks[S.tasks.length - 1]);
}

intro();
