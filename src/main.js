// 게임 진행: 시작(참가자 정보, 동의) → 로봇 신뢰 성향 6문항(두 화면) → 연습 1구간(모든 작업이 shelf 의 연습을 함께 씀) → 작업 순서 배정 →
//   작업마다 [소개(장면 + 소개 애니메이션 + 글) → (화면에서 다음 목적지를 정하기 → 그 구간 경로 선택) × 목적지 5곳] →
//   설문 → 확인 문제(숫자를 보여 준 조건만, 연습 카드) → 제출 → 성향 결과(작업들을 합쳐 지표 key 마다)
import { createScene } from './scene.js';
import { STUDY_VERSION, CONDITIONS, LANGS, SOURCES, AGE_RANGES, MAJORS, ACADEMIC_STATUS, ROBOT_MONTHS_MAX, ROBOT_EXPERIENCE_KINDS, ROBOT_USE_FREQ, ROBOT_TRUST,
  NO_ANSWER, PATH_REASONS, ORDER_REASONS, LOOK_AT, EST_MINUTES, MAX_PLAYS, STUDY_TASKS, MAX_TASKS, PRACTICE_TASK, START_WAIT_MS } from '../lib/config.js';
import { tendency, bestCounts } from '../lib/scoring.js';
import { pauseButton } from '../lib/playback.js';
import { TYPE_TEXT } from './result_text.js';
import { STR, EN_OPTIONS, TYPES } from './i18n.js';
import { validateSubmission, orderTasks, isMonths } from '../lib/validate.js';
import { createItemTimer } from '../lib/item_times.js';
import { chosenRouteReviews, routeReviewMetrics } from '../lib/route_review.js';
import { taskStepCount } from '../lib/task_flow.js';
import { currentResources, nextResources, interpolateResources, routeBatteryUse, RESOURCE_MODEL } from '../lib/emergency_resources.js';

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

function browserId() {
  try {
    let id = localStorage.getItem('lpg_browser_id');
    if (!id) { id = uid(); localStorage.setItem('lpg_browser_id', id); }
    return id;
  } catch { return `no-storage-${uid()}`; }
}

// 할 작업 A, B: 주소 ?tasks=a,b(등록된 작업, 시험 응답으로 표시) > config.STUDY_TASKS(모두 등록돼 있으면) > [연습 작업](아직 작업이 없을 때, 시험 응답)
const index = await fetch('/data/tasks/index.json', { cache: 'no-store' }).then((r) => r.json());
const fileOf = Object.fromEntries(index.tasks.map((t) => [t.id, t.file]));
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
const previewTaskIds = IS_TEST ? Object.keys(fileOf) : TASK_IDS;
const DATA = Object.fromEntries(await Promise.all([...new Set([PRACTICE_TASK, ...previewTaskIds])].map(async (id) => [id, await fetch(`/data/tasks/${fileOf[id]}`, { cache: 'no-store' }).then((r) => r.json())])));
// 생성된 작업 JSON에는 생성 당시 지표 문구가 복사되어 있다. 화면에서는 최신 용어인 '이동 거리'로 통일한다.
for (const data of Object.values(DATA)) for (const metric of data.metrics) if (metric.key === 'motion_cm') {
  metric.label.ko = '이동 거리';
  const ko = metric.text.ko;
  ko.note = '';
  ko.ask = '이동 거리가 가장 짧은 경로는?';
  ko.about = ko.about.map((s) => s.replaceAll('툴 끝 이동 거리', '이동 거리'));
}
if (DATA.C1) DATA.C1.intro = {
  ko: '로봇이 칼을 건네줍니다. 건넬 위치와 이동 방식을 골라 주세요.',
  en: 'The robot hands over a knife. Choose the handover location and motion.',
};
if (DATA.C1) {
  DATA.C1.goalChoiceCount=1;
  DATA.C1.goals=DATA.C1.goals.filter(g=>!['G4','G5','G6'].includes(g.id));
  DATA.C1.goals.forEach((g,i)=>{const name=String.fromCharCode(65+i);g.name={ko:name,en:name};});
  // Use the task's shared overview for introduction, selection and comparison.
  DATA.C1.views.intro={...(DATA.C1.views.intro || DATA.C1.views.handover)};
}
if (DATA.C4) {
  DATA.C4.intro = {
    ko: '약과 물이 가득 찬 컵을 환자 옆으로 옮기는 작업입니다.\n이동 경로를 골라 주세요.',
    en: 'Move a medicine capsule and a full cup of water to the bedside table. Choose a route for each item.',
  };
  DATA.C4.payloads = ['capsule', 'cup'];
  // Older open tabs may still have three-goal task JSON cached.
  DATA.C4.goals = DATA.C4.goals.filter((g) => ['MED', 'WATER'].includes(g.id));
  delete DATA.C4.segments['start>HAND'];
  // 약 캡슐 카드 화면: 뒤쪽에서 수평에 가깝게 보고, 기본 뒤 시점보다 왼쪽으로 옮긴 구도.
  DATA.C4.views.capsule = { pos: [0.34, -1.22, 0.02], target: [-0.31, 0.08, 0.14] };
  // 물컵 경로 화면만 같은 중심·높이·줌을 유지하며 반시계 방향 20° 회전.
  const cupAngle=20*Math.PI/180, cupBase=DATA.C4.views.capsule;
  const cupDx=cupBase.pos[0]-cupBase.target[0],cupDy=cupBase.pos[1]-cupBase.target[1];
  DATA.C4.views.cup={pos:[cupBase.target[0]+cupDx*Math.cos(cupAngle)-cupDy*Math.sin(cupAngle),cupBase.target[1]+cupDx*Math.sin(cupAngle)+cupDy*Math.cos(cupAngle),cupBase.pos[2]],target:[...cupBase.target]};
  // 화면 오른쪽으로 4cm 평행 이동하며 방향·높이·줌은 유지한다.
  const cupView=DATA.C4.views.cup,dx=cupView.pos[0]-cupView.target[0],dy=cupView.pos[1]-cupView.target[1],radius=Math.hypot(dx,dy);
  for(const point of [cupView.pos,cupView.target]){point[0]+=-dy/radius*.04;point[1]+=dx/radius*.04;}
  // Task explanation: roughly three wheel notches farther out than the card view.
  DATA.C4.views.intro = { pos: [0.64, -1.81, 0.02], target: [-0.31, 0.08, 0.14] };
  // C4의 세 시점은 약 캡슐 기본 구도와 같은 중심·거리를 공유한다.
  DATA.C4.views.back = DATA.C4.views.capsule;
  DATA.C4.views.side = { pos: [0.69, 1.14, 0.02], target: [-0.31, 0.08, 0.14] };
  DATA.C4.views.top = { pos: [-0.31, 0.08, 1.60], target: [-0.31, 0.08, 0.14] };
  // 기존 옆 시점을 장면 중심 기준으로 시계방향 약 80° 회전한 기본 시점.
DATA.C4.views.side = { pos: [-0.72, 1.42, 0.9], target: [0.3, 0.3, 0.15] };
  DATA.C4.defaultView = 'back';
}
const PR = DATA[PRACTICE_TASK];
// 경로 재생성 결과에 전용 연습 세트가 비어 있으면, 같은 장면의 첫 유효 구간을 연습에 사용한다.
// 테스터 화면 건너뛰기와 일반 연습 화면이 모두 빈 배열 때문에 멈추지 않도록 한다.
if (!PR.practice?.sets?.length) {
  const fallback = Object.entries(PR.segments || {}).find(([, entry]) => entry.sets?.length && entry.cards?.length);
  if (fallback) {
    const [key, entry] = fallback, [fromId, toId] = key.split('>');
    const endpoint = (id) => id === 'start' ? PR.start : PR.goals.find((goal) => goal.id === id);
    PR.practice = { ...entry, from: endpoint(fromId), to: endpoint(toId) };
  }
}

// 화면 언어: 주소의 ?lang=ko|en을 우선하고, 지정하지 않으면 한국어로 시작한다.
let lang = LANGS.includes(qs.get('lang')) ? qs.get('lang') : 'ko';
let L = STR[lang];
const opt = (v) => (lang === 'en' ? EN_OPTIONS[v] : v === '실험·데이터 수집' ? '데이터 수집' : v);   // 저장 값은 그대로, 보여 주는 글만 바꿈
const label = (m) => m.label[lang], unit = (m) => m.unit[lang], txt = (m) => m.text[lang];
const fmt = (m, v) => `${v.toFixed(m.decimals)}${unit(m)}`;   // 카드 숫자는 지표의 소수 자리 그대로(이동 시간은 늘 한 자리)

// 실험 조건은 참가자마다 무작위 배정(config.CONDITIONS 가 하나면 늘 그 조건)
const DRAFT_KEY = `lpg_draft_v5_${TASK_IDS.join('-')}_${lang}`;   // v5: 경로 선택 연습 전에 3D 조작 연습 추가
let restoredDraft = null;
if (qs.has('reset')) { try { localStorage.removeItem(DRAFT_KEY); } catch {} }
try { restoredDraft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { restoredDraft = null; }
const freshState = { submission_id: uid(), session_id: uid(), browser_id: browserId(), condition: randomOf(CONDITIONS), lang, src: SRC, is_pilot: SRC === 'pilot', tasks: [], timestamps: {}, hidden_ms: 0 };
const S = restoredDraft?.study_version === STUDY_VERSION && restoredDraft?.tasks_key === TASK_IDS.join(',') ? { ...freshState, ...restoredDraft.state } : freshState;
for(const rec of S.tasks) if(rec.task_id==='C1'){
  rec.order=(rec.order||[]).slice(0,1);rec.segments=(rec.segments||[]).slice(0,1);
}
if(Array.isArray(S.survey?.route_reviews))S.survey.route_reviews=S.survey.route_reviews.filter(r=>r.task_id!=='C1'||r.segment_index===0);
// Preserve answers while removing progress records for the retired glasses step.
for (const rec of S.tasks) if (rec.task_id === 'C4') {
  rec.order = (rec.order || []).filter((id) => ['MED', 'WATER'].includes(id));
  rec.segments = (rec.segments || []).filter((segment) => ['MED', 'WATER'].includes(segment.to));
}
const SHOW_NUMBERS = S.condition !== 'numbers_hidden';
// 문항(화면)별 걸린 시간과 질문별 답한 시각(lib/item_times.js). 입력이 바뀔 때마다 그 질문의 마지막 답 시각을 고친다.
const timer = createItemTimer(now);
if (restoredDraft?.timing && S !== freshState) {
  const timing=restoredDraft.timing;
  timer.restore({...timing,item_times:(timing.item_times||[]).filter(item=>{
    const match=/^task(\d+)_(?:goal|route)_(\d+)$/.exec(item.item);
    if(!match)return true;
    const task=S.tasks.find(t=>t.position===Number(match[1])-1),data=task&&DATA[task.task_id];
    return !data||Number(match[2])<=taskStepCount(data);
  })});
}
const saveDraft = (stage) => {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ study_version: STUDY_VERSION, tasks_key: TASK_IDS.join(','), stage, state: S, timing: timer.snapshot(), saved_at: now() })); } catch (e) { console.warn('draft not saved', e); }
};
const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch {} };
const Q_OF = { age: 'age_range', major: 'major', academic: 'academic_status', exp_other: 'robot_exp_kind', months: 'robot_exp_months', months_na: 'robot_exp_months', privacy_consent: 'privacy_consent', freq: 'robot_use_freq', consent: 'consent', free: 'free_text' };
const onAnswer = (ev) => { const el = ev.target, q = Q_OF[el.id] || ((el.type === 'radio' || el.type === 'checkbox') && el.name ? el.name.replace(/^ck_/, '') : null); if (q) timer.answer(q); };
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

// 3D 화면: 작업이 바뀌면 이전 장면을 정리하고 새로 만든다. 시점 버튼(틀에 가려 안 보일 때)은 화면 칸에 한 번만 붙인다
let goalTap = null, viewChanges = 0, controlAction = null;   // controlAction: 조작 연습에서 회전·확대축소를 실제 카메라 변화로 확인
let view = null, viewData = null, resourcePlayback = null;
function updateEmergencyResources(data, rec) {
  resourcePlayback = null;
  if (data.id === 'E1') view.setResources(currentResources(data, rec?.segments), { lang });
}
function showScene(data) {
  $('sceneTaskTitle')?.remove();
  document.body.classList.remove('final-survey-mode', 'route-review-mode', 'route-review-preview', 'route-review-look', 'route-review-rank');
  panel.classList.remove('final-survey');
  if (viewData !== data) {
    view?.dispose();
    view = createScene($('view'), data, {
      onPlaybackProgress: ({ progress }) => {
        // Keep the current state still during comparisons; update once on arrival.
        if (data.id === 'E1' && resourcePlayback && !resourcePlayback.preview && progress >= 1) view.setResources(resourcePlayback.after, { lang });
      },
      onGoalTap: () => goalTap,
      onViewChange: (type) => {
        viewChanges += 1;
        $('view').querySelectorAll('.camera-views button').forEach((b) => b.classList.remove('on'));
        controlAction?.(type);
      },
      onPlaybackState: (state) => {   // 참가자가 시작한 재생 중일 때만 일시정지 버튼을 보인다(lib/playback.js). 소개의 반복 시연과 결과 화면의 첫 재생에는 없음
        const b = $('pauseMotion'); if (!b) return;
        const u = pauseButton(state);
        b.disabled = !u.visible; b.textContent = u.paused ? L.resumeMotion : L.pauseMotion;
      },
    });
    viewData = data;
  }
  return view;
}
$('view').insertAdjacentHTML('beforeend', '<div class="camera-views"><button data-v="back"></button><button data-v="side"></button><button data-v="top"></button></div><div class="playback-controls"><button id="pauseMotion" class="pause-motion" disabled></button></div>');
$('view').querySelectorAll('.camera-views button').forEach((b) => { b.onclick = () => {
  viewChanges += 1; view.setView(b.dataset.v);
  $('view').querySelectorAll('.camera-views button').forEach((x) => x.classList.toggle('on', x === b));
}; });
$('pauseMotion').onclick = () => view.togglePause();
// 첫 화면과 게임 전 질문에는 3D 를 숨기고 연습부터 보여 준다(휴대폰에서 설문 글이 3D 에 가려 잘리지 않게, 팀 의견 2026-11-03).
// 작업 순서(AB/BA)도 동의하고 시작한 뒤에 정해지므로 첫 화면에 한 작업 장면을 미리 보여 주지 않는다.
showScene(PR);
$('view').hidden = true;

function setLang(l) {
  lang = l; L = STR[l]; S.lang = l;
  document.documentElement.lang = l; document.title = L.title;
  for (const d of Object.values(DATA)) d.goals.forEach((g) => { g.label = g.name[l]; });
  view.markOrder(cur ? cur.rec.order : []);
  $('view').querySelectorAll('.camera-views button[data-v]').forEach((b) => { b.textContent = L.views[b.dataset.v]; b.setAttribute('aria-label', L.views[b.dataset.v]); });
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

const PROFILE = ['age', 'major', 'academic', 'months', 'freq'], CHECKS = ['consent', 'privacy_consent'];
function intro() {
  timer.start('intro');
  document.body.classList.add('prestudy');
  panel.className = 'intro-screen';
  window.scrollTo(0, 0);
  panel.innerHTML = `
    ${IS_TEST ? `<button id="testerMenuButton" class="tester-menu-button">${esc(L.testerSkip)}</button>` : ''}
    <div class="lang">${LANGS.map((l) => `<button data-l="${l}" class="${l === lang ? 'on' : ''}">${l === 'ko' ? '한국어' : 'English'}</button>`).join('')}</div>
    <h1>${L.title} <span class="survey-duration">(${lang === 'ko' ? `약 ${EST_MINUTES}분` : `about ${EST_MINUTES} min`})</span></h1>
    <p class="muted">${L.studyPurpose}${IS_TEST ? L.testMode : ''}</p>
    <ol class="survey-steps"><li>${L.stepGoal}</li><li>${L.stepWatch}</li><li>${L.stepChoose}</li></ol>
    <p class="simulation-notice">${L.simulationNotice}</p>
    <details class="study-info"><summary>${L.privacyInfo}</summary><p class="note">${L.privacyDetails}</p></details>
    <label class="choice"><input type="checkbox" id="consent"${S.consent && S.privacy_consent ? ' checked' : ''}> ${L.consent}</label>
    <p id="err" class="error"></p>
    <button class="primary" id="go">${L.agreeStart}</button>
    ${IS_TEST ? `<dialog id="testerDialog" class="tester-dialog"><form method="dialog"><div class="tester-dialog-head"><h2>${esc(L.testerMenuTitle)}</h2><button value="cancel" aria-label="${esc(L.testerMenuClose)}">×</button></div>
      <p class="tester-group-title">${esc(L.testerFlowTitle)}</p><div class="tester-screen-list">${Object.entries(L.testerScreens).map(([key, text]) => `<button type="button" data-screen="${key}">${esc(text)}<span>›</span></button>`).join('')}</div>
      <p class="tester-group-title">${esc(L.testerScenarioTitle)}</p><div class="tester-screen-list">${Object.values(DATA).filter((d) => d.id !== PRACTICE_TASK).map((d) => `<button type="button" data-screen="task:${esc(d.id)}">${esc(d.name[lang])}<span>›</span></button>`).join('')}</div>
      <button value="cancel" class="tester-close">${esc(L.testerMenuClose)}</button></form></dialog>` : ''}`;
  panel.querySelectorAll('.lang button').forEach((b) => { b.onclick = () => { setLang(b.dataset.l); intro(); }; });
  $('go').onclick = () => {
    if (!$('consent').checked) { $('err').textContent = L.errConsent; return; }
    S.consent = true; S.privacy_consent = true;
    profile();
  };
  if (IS_TEST) {
    $('testerMenuButton').onclick = () => $('testerDialog').showModal();
    document.querySelectorAll('[data-screen]').forEach((b) => { b.onclick = () => { $('testerDialog').close(); goTesterScreen(b.dataset.screen); }; });
  }
}

function seedTester(completeTrust = false) {
  const t2 = now(), t1 = t2 - 1, t0 = t2 - 2;
  Object.assign(S, { age_range: NO_ANSWER, major: NO_ANSWER, academic_status: NO_ANSWER, robot_exp_kind: ['없음'], robot_exp_other: '', robot_exp_months: 0, robot_use_freq: NO_ANSWER,
    consent: true, privacy_consent: true, viewport: { w: Math.round(window.innerWidth), h: Math.round(window.innerHeight), dpr: window.devicePixelRatio || 1 } });
  S.timestamps.start = t0;
  timer.end('intro', t0);
  if (completeTrust) {
    S.robot_trust = { ...Object.fromEntries(ROBOT_TRUST.items.map(({ key }) => [key, 3])), instrument:ROBOT_TRUST.version, t_shown: t0, t_submit: t2 };
    timer.start('ati', t0); timer.end('ati', t1); timer.start('ptt', t1); timer.end('ptt', t2);
  }
}

function seedPractice() {
  const ids = PR.practice.sets[0], t = now() - 1;
  S.practice = { task_id: PRACTICE_TASK, data_version: PR.version, data_hash: PR.hash, phase: 'practice', set_index: 0,
    shown: ids.map((cand_id, pos) => ({ cand_id, label: LABELS[pos], color: COLORS[pos], pos })), chosen: ids[0],
    t_shown: t - 1, t_confirm: t, decision_ms: 1, play_events: [], played_full: false, view_changes: 0, hidden_ms: 0 };
  timer.start('practice', t - 1); timer.end('practice', t);
}

function goTesterScreen(screen) {
  if (screen === 'profile') return profile();
  if (screen === 'trust') { seedTester(false); return scalePage(0); }
  seedTester(true);
  if (screen === 'controls') return controlPractice();
  if (screen === 'practice') return practice();
  if (screen === 'survey') {
    seedPractice();
    S.task_order = Object.keys(DATA).filter((id) => id !== PRACTICE_TASK);
    return survey();
  }
  if (screen.startsWith('task:')) {
    const id = screen.slice(5);
    if (!DATA[id] || id === PRACTICE_TASK) return;
    seedPractice();
    S.tasks = [];
    S.assignment = { source: 'fallback', row: null, order: 'AB', tasks: [id] };
    S.task_order = [id];
    return startTask(0);
  }
}

function profile() {
  timer.start('intro');
  document.body.classList.add('prestudy');
  panel.className = 'profile-screen';
  window.scrollTo(0, 0);
  const savedProfile = { age: S.age_range, major: S.major, academic: S.academic_status, months: S.robot_exp_months, freq: S.robot_use_freq };
  const keep = PROFILE.map((id) => $(id)?.value ?? savedProfile[id] ?? ''), checked = CHECKS.map((id) => $(id)?.checked ?? true);
  // 동의에 필요한 안내(목적, 자발 참여, 이름·연락처 쓰지 않기)는 그대로 보이고, 저장 항목 전체 목록만 접는다(휴대폰 첫 화면 글이 길다는 팀 의견 2026-11-03)
  panel.innerHTML = `
    <p class="step-kicker">${L.stepOf(2, 3)}</p>
    <p class="muted">${L.basicIntro}</p>
    <div class="profile-row"><div><label for="age">${L.age}</label><select id="age">${options(AGE_RANGES)}</select></div><div><label for="academic">${L.academic}</label><select id="academic">${options(ACADEMIC_STATUS)}</select></div></div>
    <label for="major">${L.major}</label><select id="major">${options(MAJORS)}</select>
    <fieldset id="exp_kind"><legend>${lang === 'ko' ? `<span class="robot-context">로봇으로</span> 해본 활동을 모두 골라주세요` : esc(L.expKind)}</legend>${ROBOT_EXPERIENCE_KINDS.map((x) => `<label class="choice"><input type="checkbox" name="robot_exp_kind" value="${esc(x)}"> ${esc(opt(x))}</label>`).join('')}<input id="exp_other" type="text" maxlength="100" placeholder="${esc(L.expOther)}" hidden disabled></fieldset>
    <div class="profile-row profile-details-row"><div><label for="months">${L.months}<span class="label-hint">${L.monthsHint}</span></label><div class="years"><input id="months" type="number" inputmode="numeric" min="0" max="${ROBOT_MONTHS_MAX}" step="1" placeholder="${L.monthsExample}"><span>${L.monthsUnit}</span></div></div><div><label for="freq">${L.freq}</label><select id="freq">${options(ROBOT_USE_FREQ)}</select></div></div>
    <input type="hidden" id="consent" checked><input type="hidden" id="privacy_consent" checked>
    <p id="err" class="error"></p><div class="form-actions"><button id="back">${L.back}</button><button class="primary" id="go">${L.next}</button></div>`;
  PROFILE.forEach((id, k) => { $(id).value = keep[k]; });
  for(const [id,field,other] of [['major','major_other','전공 없음·기타'],['academic','academic_other','기타']]){
    const input=document.createElement('input');input.type='text';input.id=field;input.maxLength=100;
    input.placeholder=lang==='ko'?'기타 내용을 적어 주세요':'Please specify';input.setAttribute('aria-label',input.placeholder);
    input.value=S[field]||'';$(id).after(input);
    const toggle=()=>{input.hidden=$(id).value!==other;input.disabled=input.hidden;};
    $(id).addEventListener('change',toggle);toggle();
  }
  const captureProfile=()=>{
    Object.assign(S,{age_range:$('age').value,major:$('major').value,academic_status:$('academic').value,
      major_other:$('major_other').value,academic_other:$('academic_other').value,
      robot_exp_kind:[...panel.querySelectorAll('input[name="robot_exp_kind"]:checked')].map(x=>x.value),robot_exp_other:$('exp_other').value.trim(),
      robot_exp_months:$('months').value===''?undefined:$('months').valueAsNumber,robot_use_freq:$('freq').value});
    saveDraft('profile');
  };
  panel.oninput=captureProfile;panel.onchange=captureProfile;
  CHECKS.forEach((id, k) => { $(id).checked = checked[k]; });
  for (const value of Array.isArray(S.robot_exp_kind) ? S.robot_exp_kind : S.robot_exp_kind ? [S.robot_exp_kind] : []) {
    const box = [...document.querySelectorAll('input[name="robot_exp_kind"]')].find((x) => x.value === value); if (box) box.checked = true;
  }
  $('exp_other').value = S.robot_exp_other || '';
  // 답하지 않음이면 숫자 칸을 막고, 경험 '없음'이면 0개월로 채워 막는다(둘이 어긋난 응답이 생기지 않게, 서버도 같은 규칙)
  // 자동으로 채운 0 은 '없음'에서 다른 종류로 바꾸면 지운다(1개월 미만도 1로 쓰라는 안내와 어긋나지 않게)
  const monthsNa = () => {
    const none = !!document.querySelector('input[name="robot_exp_kind"][value="없음"]:checked'), m = $('months');
    if (none) { m.value = 0; m.dataset.auto = '1'; } else if (m.dataset.auto) { m.value = ''; delete m.dataset.auto; }
    m.disabled = none;
  };
  const exclusive = new Set(['없음', NO_ANSWER]);
  const updateOther = () => {
    const active = !!document.querySelector('input[name="robot_exp_kind"][value="기타"]:checked');
    $('exp_other').hidden = !active; $('exp_other').disabled = !active;
    if (!active) $('exp_other').value = '';
  };
  document.querySelectorAll('input[name="robot_exp_kind"]').forEach((box) => { box.onchange = () => {
    if (box.checked && exclusive.has(box.value)) document.querySelectorAll('input[name="robot_exp_kind"]').forEach((x) => { if (x !== box) x.checked = false; });
    else if (box.checked) document.querySelectorAll('input[name="robot_exp_kind"]').forEach((x) => { if (exclusive.has(x.value)) x.checked = false; });
    monthsNa(); updateOther();
  }; });
  monthsNa(); updateOther();
  $('back').onclick = () => {
    captureProfile();panel.oninput=null;panel.onchange=null;
    Object.assign(S, { age_range: $('age').value, major: $('major').value, academic_status: $('academic').value,
      robot_exp_kind: [...document.querySelectorAll('input[name="robot_exp_kind"]:checked')].map((x) => x.value), robot_exp_other: $('exp_other').value.trim(),
      robot_exp_months: $('months').value === '' ? undefined : $('months').valueAsNumber, robot_use_freq: $('freq').value });
    intro();
  };
  panel.querySelectorAll('.lang button').forEach((b) => { b.onclick = () => { setLang(b.dataset.l); intro(); }; });
  $('go').onclick = () => {
    captureProfile();
    const expKinds = [...document.querySelectorAll('input[name="robot_exp_kind"]:checked')].map((x) => x.value);
    const months = expKinds.includes('없음') ? 0 : $('months').valueAsNumber;
    const expOther = $('exp_other').value.trim();
    if (['age', 'major', 'academic', 'freq'].some((id) => !$(id).value) || !expKinds.length || (expKinds.includes('기타') && !expOther)) { $('err').textContent = L.errProfile; return; }
    if (!isMonths(months)) { $('err').textContent = L.errMonths(ROBOT_MONTHS_MAX); return; }
    if (!$('consent').checked || !$('privacy_consent').checked) { $('err').textContent = L.errConsent; return; }
    Object.assign(S, { age_range: $('age').value, major: $('major').value, academic_status: $('academic').value, robot_exp_kind: expKinds, robot_exp_other: expOther, robot_exp_months: months,
      robot_use_freq: $('freq').value, consent: true, privacy_consent: true,
      viewport: { w: Math.round(window.innerWidth), h: Math.round(window.innerHeight), dpr: window.devicePixelRatio || 1 } });
    S.timestamps.start = now();
    timer.end('intro', S.timestamps.start);
    if (!DRY_RUN) assignP = registerStart(JSON.stringify({ session_id: S.session_id, browser_id: S.browser_id, condition: S.condition, lang: S.lang, study_version: STUDY_VERSION, data_version: PR.version, tasks: TASK_IDS, is_test: IS_TEST, is_pilot: S.is_pilot, src: S.src, t_start: S.timestamps.start }));
    saveDraft('trust1');
    panel.oninput=null;panel.onchange=null;
    scalePage(0);
  };
}

// 연구팀 작성 사전 기대·성향 문항을 세 개씩 제시한다. 각 문항은 별도로 분석한다.
const RT_KEYS = ROBOT_TRUST.items.map((x) => x.key);
const SCALE_PAGES = [{ id: 'trust1', timer: 'ati', keys: RT_KEYS.slice(0, 3) }, { id: 'trust2', timer: 'ptt', keys: RT_KEYS.slice(3) }];
const scaleDraft = Object.fromEntries(SCALE_PAGES.map(({ id, keys }) => [id, Object.fromEntries(keys.map((key) => [key, S.robot_trust?.[key]]))]));
// 화면 읽기 도구가 선택지마다 어느 문항인지 읽도록 질문 글을 라디오 묶음의 이름으로 잇는다
const scaleItem = (name, q, sc) => `<label id="q_${name}">${esc(q)}</label><div class="likert labeled" role="radiogroup" aria-labelledby="q_${name}" style="--n:${sc.labels.length};--nm:${sc.labels.length > 5 ? Math.ceil(sc.labels.length / 2) : sc.labels.length}">${sc.labels.map((l, i) =>
  `<label><input type="radio" name="${name}" value="${i + 1}"><span>${esc(l)}</span></label>`).join('')}</div>`;
function scalePage(k) {
  panel.className = 'trust-screen';
  const pg = SCALE_PAGES[k], sc = L.scales.robotTrust;
  panel.innerHTML = `<h2>${L.trustTitle(k + 1, SCALE_PAGES.length)}</h2><p class="muted">${esc(L.robotTrustIntro)}</p>
    <div class="trust-items">${pg.keys.map((key) => `<section class="trust-item">${scaleItem(key, L.items[key], sc)}</section>`).join('')}</div>
    <p id="err" class="error"></p><div class="form-actions"><button id="back">${L.back}</button><button class="primary" id="ok">${L.next}</button></div>`;
  window.scrollTo(0, 0);   // 앞 화면에서 내려 둔 위치로 열리면 안내와 첫 문항을 지나친다
  for (const key of pg.keys) {
    const value = scaleDraft[pg.id][key];
    if (value !== undefined) document.querySelector(`input[name="${key}"][value="${value === null ? 'na' : value}"]`)?.click();
  }
  const t_shown = now();
  timer.start(pg.timer, t_shown);
  const remember = () => { for (const key of pg.keys) scaleDraft[pg.id][key] = likertValue(key); };
  $('back').onclick = () => { remember(); if (k === 0) profile(); else scalePage(k - 1); };
  $('ok').onclick = () => {
    remember();
    const ans = { ...scaleDraft[pg.id] };
    if (Object.values(ans).some(v=>!Number.isInteger(v)||v<1||v>5)) { $('err').textContent = L.errScale(sc.na); return; }
    S.robot_trust = { ...Object.fromEntries(RT_KEYS.filter(key=>S.robot_trust?.[key]!==undefined).map(key=>[key,S.robot_trust[key]])), ...ans, instrument: ROBOT_TRUST.version, t_shown: S.robot_trust?.t_shown || t_shown, t_submit: now() };
    timer.end(pg.timer, S.robot_trust.t_submit);
    if (k + 1 < SCALE_PAGES.length) { saveDraft('trust2'); scalePage(k + 1); } else { saveDraft('controls'); controlPractice(); }
  };
}

// 카드 내용(이름 + 그 작업의 숫자 세 개). 숫자를 숨긴 조건이면 이름만.
const cardHtml = (s, c, metrics, extra = '') => `<div class="card${extra}" data-id="${s.cand_id}"><div class="head"><span class="swatch" style="background:${s.color}"></span>${L.route(s.label)}</div>
  ${SHOW_NUMBERS ? `<div class="nums">${metrics.map((m) => `<div>${esc(label(m))}<b>${fmt(m, c[m.key])}</b></div>`).join('')}</div>` : ''}</div>`;
const cardNote = (data) => data.id === 'C1' ? '' : [...data.metrics.map((m) => txt(m).note).filter(Boolean), ...(data.common_cm === 0 ? [] : [L.commonNote(data.common_cm)])].map(esc).join(' ');

let resourceWarningTimer = null;
function showEmergencyNotice(rec) {
  if (rec.resource_warning_seen) return;
  rec.resource_warning_seen = true;
  document.querySelector('.resource-warning')?.remove();
  clearTimeout(resourceWarningTimer);
  const box = document.createElement('aside'); box.className = 'resource-warning'; box.setAttribute('role', 'status');
  box.innerHTML = lang === 'ko'
    ? '<div><b><span>🔋</span>배터리가 부족합니다</b></div><div><b><span>🌡️</span>모터 과열에 주의하세요</b></div><button class="resource-warning-close" type="button" aria-label="닫기">×</button>'
    : '<div><b>🔋 Limited battery</b><p>Visit all three locations. Battery use depends on the route.</p></div><div><b>🌡️ Monitor motor temperature</b><p>Repeated movement raises the temperature. Check the current reading.</p></div><button class="resource-warning-close" type="button" aria-label="Close">×</button>';
  document.body.appendChild(box);
  box.querySelector('button').onclick = () => { clearTimeout(resourceWarningTimer); box.remove(); };
  resourceWarningTimer = setTimeout(() => box.remove(), 7000);
}

// 후보 카드 화면. 구간의 카드 묶음(버전) 중 하나를 무작위로 고르고, 이름(A/B/C), 색, 위치도 참가자마다 섞는다.
let waterNoticeTimer;
function showWaterNotice(visible) {
  clearTimeout(waterNoticeTimer);
  document.querySelector('.water-notice')?.remove();
  if (!visible) return;
  const notice = document.createElement('aside');
  notice.className = 'water-notice';
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  notice.textContent = lang === 'ko'
    ? '물이 가득 차 있어요.\n흘리지 않도록 조심해 주세요.'
    : 'The cup is full.\nPlease take care not to spill the water.';
  document.body.appendChild(notice);
  waterNoticeTimer = setTimeout(() => notice.remove(), 4500);
}
function choose({ item, title, sub, data, entry, from, endpointName = '' }, done) {
  $('sceneTaskTitle')?.remove();
  if(item!=='practice'){
    const heading=document.createElement('h2');heading.id='sceneTaskTitle';heading.className='scene-task-title';
    heading.innerHTML=title;$('view').appendChild(heading);
  }
  view.stop(); view.setPose(from);
  view.setCollisionWarning?.(false);
  showWaterNotice(data.id === 'C4' && entry === data.segments['start>WATER']);
  const set_index = Math.floor(Math.random() * entry.sets.length);
  const waterChoice = data.id === 'C4' && entry === data.segments['start>WATER'];
  const choiceMetrics = waterChoice ? [
    { key: 'time_s', label: { ko: '이동 시간', en: 'Travel time' }, unit: { ko: '초', en: 's' }, decimals: 1 },
    { key: 'tilt_deg', label: { ko: '최대 기울기', en: 'Max tilt' }, unit: { ko: '도', en: 'deg' }, decimals: 1 },
    { key: 'C4_cup_acc', label: { ko: '최대 가속도', en: 'Peak acceleration' }, unit: { ko: 'm/s²', en: 'm/s²' }, decimals: 2 },
  ] : data.metrics;
  const cands = entry.sets[set_index].map((id) => cardOf(entry, id));
  const resourceBaseline = data.id === 'E1' ? currentResources(data, cur.rec.segments) : null;
  if (resourceBaseline) {
    updateEmergencyResources(data, cur.rec);
    // Display arrival temperature from the accumulated current temperature, not 38°C every time.
    const temperature = choiceMetrics.find(m => m.key === 'E1_motor_temp_c');
    if (temperature) { temperature.label = { ko: '도착 시 온도', en: 'Arrival temperature' }; temperature.decimals = 1; }
    const battery = choiceMetrics.find(m => m.key === 'E1_battery_pct');
    if (battery) battery.decimals = 2;
  }
  const displayCard = c => resourceBaseline ? { ...c, E1_battery_pct: routeBatteryUse(data, c), E1_motor_temp_c: nextResources(data, resourceBaseline, c).temperature_c } : c;
  const perm = shuffle(cands.map((_, i) => i)), colors = shuffle(COLORS);
  const shown = perm.map((ci, pos) => ({ cand_id: cands[ci].id, label: LABELS[pos], color: colors[pos], pos }));
  if (resourceBaseline) for (const row of shown) row.resources_after = nextResources(data, resourceBaseline, cands.find(c => c.id === row.cand_id));
  const endpointPath = cands[0].q;
  // 표시된 출발 경로와 컵을 든 로봇의 초기 자세를 일치시킨다.
  view.setPose(endpointPath[0]);
  const endpointLabels = data.id === 'C4'
    ? { start: lang === 'ko' ? '출발' : 'Start', end: lang === 'ko' ? '도착' : 'End' }
    : { start: L.endpointStart, end: L.endpointEnd(endpointName) };
  view.showEndpoints(endpointPath[0], endpointPath.at(-1), endpointLabels);
  view.showCandidates(shown.map((s, k) => ({ id: s.cand_id, q: cands[perm[k]].q, common: cands[perm[k]].common, color: s.color })));
  view.highlight(null);
  const practiceGuide = item === 'practice' ? `<div class="practice-progress" aria-label="${esc(L.practiceTitle)}">${L.practiceSteps.map((step, i) => `<div><b>${i + 1}</b><span>${esc(step)}</span></div>`).join('')}</div>
    ${SHOW_NUMBERS ? `<section class="practice-terms"><h3>${esc(L.practiceTermsTitle)}</h3>${data.metrics.map((m) => `<p><b>${esc(label(m))}</b><span>${esc(L.practiceTerms[m.key])}</span></p>`).join('')}</section>` : ''}` : '';
  panel.innerHTML = `<div class="choice-heading">${item === 'practice' ? `<p class="step-kicker">${esc(L.practiceKicker)}</p><h2>${title}</h2>` : ''}<p class="muted">${sub}</p></div>${practiceGuide}` + shown.map((s, k) => cardHtml(s, displayCard(cands[perm[k]]), choiceMetrics)).join('') +
    `<p class="muted" id="hint">${L.cardHint}</p>${SHOW_NUMBERS && item !== 'practice' && cardNote(data) ? `<p class="note">${cardNote(data)}</p>` : ''}<p id="err" class="error"></p><button class="primary" id="ok" disabled>${L.confirm}</button>`;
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
      if (item === 'practice') $('hint').textContent = L.practiceTip;
      const c = cands.find((x) => x.id === chosen), id = chosen, t = now();
      if (data.id === 'E1') {
        const before = currentResources(data, cur.rec.segments);
        resourcePlayback = { before, after: nextResources(data, before, c), preview: true };
      }
      stopPlay(t);
      if (play_events.length >= MAX_PLAYS) {   // 기록 한도를 넘으면 고르기만 하고 재생하지 않는다(서버 검사와 같은 한도)
        view.stop(); view.highlight(id); view.setPose(from);
        $('hint').textContent = L.playLimit;
        return;
      }
      const ev = { cand_id: id, t_start: t, t_end: null, full: false };
      play_events.push(ev);
      view.highlight(id); view.setPose(from);
      const playbackSpeed = /^start>MED:[01]$/.test(id) ? 0.55 : 1;
      view.play(c, () => { full[id] = true; ev.full = true; if (ev.t_end == null) ev.t_end = now(); }, playbackSpeed);
    };
  });
  $('ok').onclick = () => {
    const t_confirm = now();
    showWaterNotice(false);
    stopPlay(t_confirm); view.stop();
    timer.end(item, t_confirm);
    const playing_ms = play_events.reduce((a, e) => a + (e.t_end - e.t_start), 0);
    // 고르는 데 걸린 시간에서 경로 재생 시간은 뺀다(GUIDELINES 4절)
    done({ set_index, shown, chosen, t_shown, t_confirm, decision_ms: Math.max(0, t_confirm - t_shown - playing_ms), play_events, played_full: !!full[chosen],
      view_changes: viewChanges, hidden_ms: S.hidden_ms - hidden0 }, cands);
  };
}

function practice() {
  controlAction = null;
  document.body.classList.remove('prestudy');
  document.body.classList.add('practice-mode');
  panel.className = 'practice-screen';
  window.scrollTo(0, 0);
  $('view').hidden = false;
  showScene(PR);
  choose({ item: 'practice', title: L.practiceTitle, sub: L.practiceSub, data: PR, entry: PR.practice, from: PR.practice.from.q }, (r) => {
    S.practice = { task_id: PRACTICE_TASK, data_version: PR.version, data_hash: PR.hash, phase: 'practice', ...r };   // 연습은 결과 점수에 넣지 않지만 표시 배정과 시간은 남긴다
    saveDraft('assign');
    assign();
  });
}

// 경로 후보를 고르기 전에 3D 화면 회전과 확대·축소를 각각 직접 해 보게 한다.
// 고정 시점 버튼은 완료 조건에 포함하지 않고 OrbitControls가 보고한 실제 카메라 변화만 사용한다.
function controlPractice() {
  document.body.classList.remove('prestudy');
  document.body.classList.add('practice-mode');
  panel.className = 'control-practice-screen';
  window.scrollTo(0, 0);
  $('view').hidden = false;
  const v = showScene(PR);
  v.stop(); v.showCandidates([]); v.showEndpoints(null); v.setPose(PR.practice.from.q);
  const done = { rotate: false, zoom: false };
  panel.innerHTML = `<div class="choice-heading"><p class="step-kicker">${esc(L.controlsKicker)}</p><h2>${esc(L.controlsTitle)}</h2><p class="muted">${esc(L.controlsSub)}</p></div>
    <div class="control-checks">
      <div id="controlRotate"><span class="control-icon">↔</span><div><b>${esc(L.controlsRotate)}</b><p>${esc(L.controlsRotateHelp)}</p></div><em>${esc(L.controlsWaiting)}</em></div>
      <div id="controlZoom"><span class="control-icon">＋−</span><div><b>${esc(L.controlsZoom)}</b><p>${esc(L.controlsZoomHelp)}</p></div><em>${esc(L.controlsWaiting)}</em></div>
    </div>
    <button class="primary" id="controlNext" disabled>${esc(L.controlsNext)}</button>`;
  const mark = (key) => {
    if (done[key]) return;
    done[key] = true;
    const el = $(key === 'rotate' ? 'controlRotate' : 'controlZoom');
    el.classList.add('done'); el.querySelector('em').textContent = `✓ ${L.controlsDone}`;
    $('controlNext').disabled = !(done.rotate && done.zoom);
  };
  controlAction = (type) => {
    if (type === 'rotate') mark('rotate');
    if (type === 'zoom') mark('zoom');
  };
  $('controlNext').onclick = () => { controlAction = null; saveDraft('practice'); practice(); };
}

// 작업 순서: 서버가 시트 행 번호로 정한 AB/BA(4명씩 ABBA/BAAB, lib/config.js). 연습을 마친 뒤 START_WAIT_MS 까지 기다리고, 그때까지 없으면 화면이 무작위로 정한다.
async function assign() {
  view.stop(); view.showCandidates([]); view.showEndpoints(null);
  panel.innerHTML = `<p class="muted">${L.preparing}</p>`;
  const r = await Promise.race([assignP, sleep(START_WAIT_MS).then(() => null)]);
  const server = r && ['AB', 'BA'].includes(r.order) && Number.isInteger(r.row);
  S.assignment = server ? { source: 'server', row: r.row, order: r.order, tasks: [...TASK_IDS] } : { source: 'fallback', row: null, order: randomOf(['AB', 'BA']), tasks: [...TASK_IDS] };
  S.task_order = orderTasks(TASK_IDS, S.assignment.order);
  saveDraft('tasks');
  startTask(0);
}

function startTask(i) {
  const id = S.task_order[i], data = DATA[id];
  cur = { data, rec: { task_id: id, position: i, data_version: data.version, data_hash: data.hash, order: [], segments: [] } };
  S.tasks.push(cur.rec);
  taskIntro();
}

// 작업 소개에서는 특정 경로를 먼저 보여 주지 않는다. 예시 경로가 이후 선택의 기준점이 되는
// 앵커링을 피하기 위해 정지 장면과 첫 이동의 출발·도착 위치만 보여 준다.
function taskIntro() {
  document.body.classList.remove('prestudy', 'practice-mode');
  panel.className = '';
  $('view').hidden = false;
  window.scrollTo(0, 0);
  const { data, rec } = cur, v = showScene(data);
  updateEmergencyResources(data, rec);
  if (data.id === 'E1') showEmergencyNotice(rec);
  if (data.id === 'C4') v.setView('intro');
  if (data.id === 'C1') v.setView('intro');
  v.stop(); v.showCandidates([]); v.markOrder([]); v.setPayload?.(data.payloads?.[0] || null); v.setPose(data.start.q);
  const demo = data.demo && { id: 'demo', q: data.demo.q };
  if (demo) v.showEndpoints(demo.q[0], demo.q.at(-1), data.id === 'C4'
    ? { start: lang === 'ko' ? '출발' : 'Start', end: lang === 'ko' ? '도착' : 'End' }
    : { start: L.endpointStart, end: L.endpointEnd(data.goals[0]?.name?.[lang] || '') });
  else v.showEndpoints(null);
  panel.innerHTML = `<h2>${L.taskTitle(rec.position + 1, S.task_order.length, esc(data.name[lang]))}</h2><p class="task-intro-copy">${esc(data.intro[lang])}</p>
    ${data.id === 'C4' ? '' : `<p class="muted">${data.id === 'C1' ? L.c1IntroHint : L.introHint}</p>`}<button class="primary" id="go">${data.id === 'C1' ? L.c1IntroGo : L.introGo}</button>`;
  rec.t_intro_shown = now(); rec.intro_played_full = false;
  timer.start(`task${rec.position + 1}_intro`, rec.t_intro_shown);
  $('go').onclick = () => { clearTimeout(resourceWarningTimer); document.querySelector('.resource-warning')?.remove(); rec.t_intro_ack = now(); timer.end(`task${rec.position + 1}_intro`, rec.t_intro_ack); v.stop(); pickGoal(0); };
}

// 다음 목적지 정하기: 위 화면에서 아직 안 들른 목적지를 누르고 "이 목적지로 가기"로 확정하면 그 구간의 카드가 나온다.
// 확정 전에는 다른 목적지로 바꿀 수 있고(순서를 고민할 수 있게), 눌러 본 목적지와 시각을 goal_events 에 남긴다.
// 카드는 확정한 뒤에만 보이므로, 카드를 보고 목적지를 바꾸는 일(보여 줄 카드 묶음을 스스로 고르는 일)은 생기지 않는다.
function pickGoal(i) {
  if (i >= taskStepCount(cur.data)) return finishCurrentTask();
  const { data, rec } = cur, from = i === 0 ? 'start' : rec.order[i - 1];
  const payload = data.payloads?.[i];
  const payloadKo = { capsule: '약 캡슐', cup: '가득 찬 물컵' }[payload];
  const payloadStory = {
    capsule: '환자가 복용할 약을 요청했습니다. 로봇이 작은 캡슐을 환자의 손 가까이 가져갑니다.',
    cup: '환자가 약을 삼킬 물을 요청했습니다. 로봇이 물이 가득 찬 컵을 흘리지 않게 가져갑니다.',
  }[payload];
  view.stop(); view.showCandidates([]); view.showEndpoints(null); view.markOrder(rec.order); view.setPayload?.(payload || null); view.setPose(goalQ(data, from));
  updateEmergencyResources(data, rec);
  if (data.id === 'C4') view.setView(payload === 'capsule' ? 'capsule' : payload === 'cup' ? 'cup' : data.defaultView || 'back');
  if (data.id === 'C1' && data.views.handover) { view.setGoalFocus(); view.setView('goalSelection'); }
  // 환자 복약 작업은 물체마다 출발점·도착점이 미리 정해져 있다. 목적지를 다시 고르게 하지 않고 곧바로 경로 비교로 간다.
  if (data.id === 'C4') {
    const t = now(), to = data.goals[i].id;
    return segment(i, to, { t_goal_shown: t, t_goal_commit: t, goal_events: [], goal_view_changes: 0, goal_hidden_ms: 0 });
  }
  const left = data.goals.filter((g) => !rec.order.includes(g.id)).map((g) => esc(g.label)).join(', ');
  panel.innerHTML = `<h2>${data.id === 'C4' && payloadKo ? `${i + 1}. ${payloadKo} 옮기기` : data.id === 'C1' ? L.c1GoalTitle(i + 1, data.goals.length) : L.goalTitle(i + 1, data.goals.length)}</h2>
    ${payloadStory ? `<p>${esc(payloadStory)}</p>` : ''}
    <p>${data.id === 'C1' ? L.c1GoalAsk(left) : L.goalAsk(left)}</p>
    <p class="muted">${data.id === 'C1' ? L.c1GoalHelp : L.goalHelp}</p><div class="goal-status"><p id="picked"></p><p id="err" class="error"></p></div>
    <button class="primary" id="go" disabled>${L.goalGo}</button>`;
  const t_goal_shown = now(), hidden0 = S.hidden_ms, goal_events = [];
  timer.start(`task${rec.position + 1}_goal_${i + 1}`, t_goal_shown);
  viewChanges = 0;
  goalTap = (id) => {
    if (id === data.deliver) { $('err').textContent = L.errDeliver(esc(goalName(data, id))); return; }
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

function finishCurrentTask() {
  S.survey_task_id=cur.rec.task_id;
  S.survey_page=0;
  return survey();
}
function segment(i, to, goalPick) {
  if (i >= taskStepCount(cur.data)) return finishCurrentTask();
  const { data, rec } = cur, from = data.id === 'C4' ? 'start' : i === 0 ? 'start' : rec.order[i - 1];
  const resourceBefore = data.id === 'E1' ? currentResources(data, rec.segments) : null;
  const entry = data.segments[`${from}>${to}`];
  if (data.id === 'C1') { view.setGoalFocus(to); view.setRouteView(entry.cards); }
  const payload = data.payloads?.[i], payloadKo = { capsule: '약 캡슐', cup: '가득 찬 물컵' }[payload];
  const fixedSub = payload === 'capsule' ? '약을 환자 옆 약 접시로 옮기는 경로입니다.\n' : payload === 'cup' ? '준비 테이블의 가득 찬 물컵을 환자 옆 컵 받침으로 옮기는 경로입니다.\n' : '';
  choose({ item: `task${rec.position + 1}_route_${i + 1}`, title: data.id === 'C4' ? `${payloadKo} 가져가기` : data.id === 'C1' ? L.c1SegTitle(esc(goalName(data, from)), esc(goalName(data, to))) : L.segTitle(i + 1, data.goals.length, esc(goalName(data, from)), esc(goalName(data, to))), sub: data.id === 'C4' ? `${fixedSub} A·B·C 중 가장 적절한 경로를 골라 주세요.` : data.id === 'C1' ? L.c1SegSub : SHOW_NUMBERS ? L.segSub : L.segSubHidden, data, entry, from: goalQ(data, from), endpointName: goalName(data, to) }, (r, cands) => {
    rec.order.push(to);
    const selected = cands.find(x => x.id === r.chosen);
    const resourceAfter = resourceBefore ? nextResources(data, resourceBefore, selected) : null;
    rec.segments.push({ index: i, from, to, ...goalPick, ...r, ...(resourceBefore ? { resources: { model: RESOURCE_MODEL, before: resourceBefore, after: resourceAfter } } : {}) });
    saveDraft('tasks');
    const c = cands.find((x) => x.id === r.chosen);
    view.showCandidates([{ id: c.id, q: c.q, common: c.common, color: '#1f2430' }]);
    panel.innerHTML = `<p class="muted">${L.moving}</p>`;
    view.setPose(goalQ(data, from));
    if (resourceBefore) resourcePlayback = { before: resourceBefore, after: resourceAfter, preview: false };
    // 고른 경로는 실제 속도로. 목적지를 다 들르면 다음 작업, 마지막 작업이면 설문
    view.play(c, () => (i + 1 < taskStepCount(data) ? pickGoal(i + 1) : finishCurrentTask()));
  });
}

// 참가자가 본 카드 숫자(작업 순서대로, 같은 key 는 한 번)
const seenMetrics = () => [...new Map(S.task_order.flatMap((id) => DATA[id].metrics).map((m) => [m.key, m])).values()];
let closeReviewReplay = null;
function openReviewReplay(review) {
  closeReviewReplay?.();
  const container=$('view'),parent=container.parentNode,next=container.nextSibling;
  const dialog=document.createElement('dialog');
  dialog.className='route-replay-dialog';dialog.setAttribute('aria-labelledby','routeReplayTitle');
  dialog.innerHTML=`<header class="route-replay-header"><h2 id="routeReplayTitle">${lang==='ko'?'선택한 경로 다시 보기':'Replay your chosen route'}</h2><button id="routeReplayClose" type="button">${lang==='ko'?'닫기':'Close'} ×</button></header><div class="route-replay-footer"><button id="routeReplayRestart" type="button">▶ ${lang==='ko'?'처음부터 다시 보기':'Play again'}</button></div>`;
  document.body.appendChild(dialog);dialog.insertBefore(container,dialog.querySelector('.route-replay-footer'));
  const previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
  let closed=false;
  const cleanup=()=>{
    if(closed)return;closed=true;view.stop();
    parent.insertBefore(container,next?.parentNode===parent?next:null);
    document.body.style.overflow=previousOverflow;
    dialog.remove();closeReviewReplay=null;
  };
  const close=()=>{if(dialog.open)dialog.close();cleanup();};
  closeReviewReplay=close;
  dialog.addEventListener('close',cleanup);
  dialog.addEventListener('click',event=>{if(event.target===dialog)close();});
  dialog.querySelector('#routeReplayClose').onclick=close;
  dialog.querySelector('#routeReplayRestart').onclick=()=>{view.stop();view.play(review.card);};
  dialog.showModal();
  requestAnimationFrame(()=>{if(!closed){view.stop();view.play(review.card);}});
}

function survey() {
  S.timestamps.survey_shown ||= now();
  timer.start('survey', S.timestamps.survey_shown);
  view.showCandidates([]); view.showEndpoints(null);
  showWaterNotice(false);
  document.body.classList.add('final-survey-mode');
  panel.classList.add('final-survey');
  S.survey = { free_text: '', ...S.survey, order_reason: null };
  let reviews=chosenRouteReviews(S.tasks,DATA);
  // The tester menu previews sample selections without altering research responses.
  if(!reviews.length && IS_TEST) reviews=chosenRouteReviews(S.task_order.map(task_id=>({task_id,segments:DATA[task_id].goals.slice(0,taskStepCount(DATA[task_id])).flatMap((g,index)=>{
    const entry=DATA[task_id].segments[`start>${g.id}`];if(!entry)return [];
    const ids=entry.sets[0];return [{from:'start',to:g.id,chosen:ids[0],shown:ids.map((cand_id,pos)=>({cand_id,label:LABELS[pos],color:COLORS[pos],pos}))}];
  })})),DATA);
  S.survey.route_reviews ||= [];
  const taskReviewId=S.survey_task_id;
  if(taskReviewId) reviews=reviews.filter(review=>review.task_id===taskReviewId);
  else if(S.tasks.length) reviews=reviews.filter(review=>!S.survey.route_reviews.some(answer=>answer.task_id===review.task_id&&answer.segment_index===review.segment_index&&answer.chosen===review.card.id&&answer.t_submit));
  if(S.survey.review_ui_version!==3){S.survey_page=0;S.survey.review_ui_version=3;}
  let answer,options,byKey,activeReviewIndex=-1;
  const exclusive = ['기준 없음', '구간마다 달랐음', NO_ANSWER];
  const reasonLabel = key => byKey[key] ? label(byKey[key]) : opt(key);
  const rankingMarkup = () => {
    const ranked=answer.path_reason_ranking,normal=options.filter(key=>!exclusive.includes(key));
    const ko=lang==='ko';
    const selected=Object.keys(answer.reason_ranks);
    return `<p class="ranking-help">${ko?'같은 순위는 중복선택할 수 없어요.':'Each rank can be used once.'}</p><div class="rank-select-list">${normal.map(key=>{
      const rank=answer.reason_ranks[key];
      return `<label class="rank-select-row" data-selected="${Boolean(rank)}"><span>${esc(reasonLabel(key))}</span><select data-rank-select="${esc(key)}" aria-label="${esc(reasonLabel(key))} ${ko?'중요도 순위':'priority rank'}"><option value="">${ko?'선택 안 함':'Not ranked'}</option>${Array.from({length:5},(_,i)=>`<option value="${i+1}" ${rank===i+1?'selected':''}>${i+1}</option>`).join('')}</select></label>`;
    }).join('')}</div>${answer.reason_ranks['기타']?`<input id="reasonOther" type="text" maxlength="100" aria-label="${ko?'기타 기준':'Other criterion'}" placeholder="${ko?'기타 기준을 적어 주세요':'Please specify'}" value="${esc(answer.other_reason||'')}">`:''}`;
  };
  const render = (page, resetScroll = true) => {
    closeReviewReplay?.();
    $('reviewReplay')?.remove();
    if(taskReviewId&&page>=reviews.length*3){
      const completed=S.tasks.find(task=>task.task_id===taskReviewId);
      S.survey_task_id=null;S.survey_page=0;
      panel.oninput=null;panel.onchange=null;
      if(completed&&completed.position+1<S.task_order.length)return startTask(completed.position+1);
      return survey();
    }
    page=Math.max(0,Math.min(page,reviews.length*3));
    document.body.classList.remove('prestudy');$('view').hidden=false;
    const evaluation=page===reviews.length*3,preview=!evaluation&&page%3===0,lookPage=!evaluation&&page%3===1,reviewIndex=Math.floor(page/3),review=reviews[reviewIndex];
    document.body.classList.toggle('route-review-look',lookPage);
    if(!evaluation){
      answer=S.survey.route_reviews.find(r=>r.task_id===review.task_id&&r.segment_index===review.segment_index&&r.chosen===review.card.id);
      if(!answer){answer={task_id:review.task_id,segment_index:review.segment_index,from:review.segment.from,to:review.segment.to,chosen:review.card.id,path_reason_ranking:[],t_shown:now()};S.survey.route_reviews.push(answer);}
      answer.reason_ranks ||= Object.fromEntries(answer.path_reason_ranking.filter(k=>!exclusive.includes(k)).map((key,i)=>[key,i+1]));
      answer.path_reason_ranking=answer.path_reason_ranking.filter(k=>!exclusive.includes(k));
      if(answer.look_at===NO_ANSWER)delete answer.look_at;
      byKey=Object.fromEntries(review.metrics.map(m=>[m.key,m]));
      options=[...review.metrics.map(m=>m.key),...PATH_REASONS.filter(key=>!exclusive.includes(key))];
      if(preview){
        const v=showScene(review.data);v.stop();v.setPayload?.(review.data.payloads?.[review.data.goals.findIndex(g=>g.id===review.segment.to)]||null);
        v.setCollisionWarning?.(false);v.setPose(review.card.q[0]);
        if (review.data.id === 'E1') {
          const task = S.tasks.find(t => t.task_id === 'E1');
          const before = currentResources(review.data, task?.segments.slice(0, review.segment_index));
          const raw = review.data.segments[`${review.segment.from}>${review.segment.to}`].cards.find(c => c.id === review.card.id);
          resourcePlayback = { before, after: nextResources(review.data, before, raw), preview: true };
          v.setResources(before, { preview: true, lang });
        }
        const entry=review.data.segments[`${review.segment.from}>${review.segment.to}`];
        v.showCandidates(review.segment.shown.flatMap(shown=>{
          const card=entry.cards.find(c=>c.id===shown.cand_id);
          return card?[{id:card.id,q:card.q,common:card.common,color:shown.color}]:[];
        }));
        v.highlight(review.card.id);
        v.showEndpoints(review.card.q[0],review.card.q.at(-1),{start:lang==='ko'?'출발':'Start',end:lang==='ko'?'도착':'End'});
        if(review.data.id==='C4')v.setView(review.segment.to==='MED'?'capsule':review.segment.to==='WATER'?'cup':review.data.defaultView||'back');
        if(review.data.id==='C1'){v.setGoalFocus(review.segment.to);v.setRouteView(entry.cards);}
      }
      document.body.classList.toggle('final-survey-mode',!preview);document.body.classList.add('route-review-mode');document.body.classList.toggle('route-review-preview',preview);
      if(!preview)view.stop();
    }else{
      view.stop();document.body.classList.remove('route-review-mode','route-review-preview');document.body.classList.add('final-survey-mode');
    }
    document.body.classList.toggle('route-review-rank',!evaluation&&!preview&&!lookPage);
    panel.classList.add('final-survey');activeReviewIndex=page;
    S.survey_page = page;
    saveDraft('survey');
    const section = (title, content) => `<fieldset class="survey-question"><legend>${esc(title)}</legend>${content}</fieldset>`;
    const rating = (key, title) => section(title, `<div class="survey-scale-labels"><span>${lang === 'ko' ? '전혀 그렇지 않다' : 'Not at all'}</span><span>${lang === 'ko' ? '매우 그렇다' : 'Very much'}</span></div><div class="likert">${[1,2,3,4,5].map(v=>`<label><input type="radio" name="${key}" value="${v}"><span>${v}</span></label>`).join('')}<label class="na"><input type="radio" name="${key}" value="na"><span>${L.na}</span></label></div>`);
    panel.innerHTML = `<h2 id="reviewQuestion">${lang === 'ko' ? (evaluation ? '전체 움직임은 어땠나요?' : preview ? '당신이 고른 경로예요' : lookPage ? '카드를 고를 때 주로 본 것은?' : '중요하게 고려한 순서를 정해주세요.') : (evaluation ? 'How did the overall motion feel?' : preview ? 'This is the route you chose' : lookPage ? 'What did you mostly look at?' : 'Rank what mattered in this choice')}</h2>` +
      (!evaluation?`${preview?`<button id="reviewReplay" class="review-replay" type="button">▶ ${lang==='ko'?'다시 재생':'Play again'}</button>${SHOW_NUMBERS?cardHtml({...review.shown,cand_id:review.card.id,label:review.shown?.label||'A',color:review.shown?.color||COLORS[0]},review.card,review.metrics,' static'):''}`:''}`:`<p class="survey-description">${lang==='ko'?'모든 작업에서 본 움직임을 떠올리며 답해 주세요.':'Think about the motion across all tasks.'}</p>`)+
      (!evaluation
        ? preview ? '' : lookPage ? `<fieldset class="survey-question look-at-options" aria-labelledby="reviewQuestion">${radios('look_at',LOOK_AT.filter(key=>key!==NO_ANSWER))}</fieldset>` : `<div class="survey-question" aria-labelledby="reviewQuestion">${rankingMarkup()}</div>`
        : rating('clarity',L.clarity) + rating('security',L.security) + rating('frustration',L.frustration) + section(L.free, '<textarea id="free" maxlength="500" rows="3"></textarea>')) +
      `<p id="err" class="error" role="alert"></p><div class="survey-navigation">${page ? `<button id="surveyBack" type="button">${L.back}</button>` : ''}<button class="primary" id="ok" type="button">${evaluation && !SHOW_NUMBERS ? L.submit : L.next}</button></div>`;
    for (const input of panel.querySelectorAll('input[type="radio"]')) {
      const value=(evaluation?S.survey:answer)[input.name];
      input.checked=value !== undefined && input.value === (value === null ? 'na' : String(value));
    }
    if ($('free')) $('free').value=S.survey.free_text || '';
    const capture = () => {
      for (const name of evaluation ? ['clarity','security','frustration'] : ['look_at']) {
        const value=evaluation ? likertValue(name) : picked(name);
        if (value !== undefined) (evaluation?S.survey:answer)[name]=value;
      }
      if ($('free')) S.survey.free_text=$('free').value;
      if (!evaluation && $('reasonOther')) answer.other_reason=$('reasonOther').value;
      // Compatibility fields reflect only the first review; per-route answers
      // retain their own selected card and full ranking in route_reviews.
      const first=S.survey.route_reviews[0];
      S.survey.path_reason=first?.path_reason_ranking[0];
      S.survey.path_reason_ranking=first?.path_reason_ranking;
      S.survey.look_at=first?.look_at;
      saveDraft('survey');
    };
    panel.oninput=capture;
    panel.onchange=capture;
    for(const select of panel.querySelectorAll('[data-rank-select]'))select.onchange=()=>{
      capture();const key=select.dataset.rankSelect;
      if(select.value)answer.reason_ranks[key]=Number(select.value);else delete answer.reason_ranks[key];
      answer.path_reason_ranking=Object.keys(answer.reason_ranks).sort((a,b)=>answer.reason_ranks[a]-answer.reason_ranks[b]);
      capture();timer.answer('path_reason');render(page,false);
    };
    for (const button of panel.querySelectorAll('[data-reason]')) button.onclick=()=>{
      capture();
      const key=button.dataset.reason;
      answer.path_reason_ranking=answer.path_reason_ranking.includes(key)?[]:[key];
      answer.reason_ranks={};
      capture();timer.answer('path_reason');render(page,false);
    };
    if ($('reviewReplay')) {
      const replay=$('reviewReplay');
      replay.classList.add('review-replay-square');
      replay.textContent='↻';
      replay.setAttribute('aria-label',lang==='ko'?'선택한 경로 다시 재생':'Replay your chosen route');
      replay.title=lang==='ko'?'다시 재생':'Play again';
      $('view').appendChild(replay);
      replay.onclick=()=>{view.stop();view.play(review.card);};
    }
    if ($('surveyBack')) $('surveyBack').onclick=()=>{capture();render(page-1);};
    if(resetScroll)window.scrollTo(0,0);
    $('ok').onclick = () => {
    if (frozen) return submit();
    capture();
    if(preview){view.stop();return render(page+1);}
    if(lookPage){if(!answer.look_at){$('err').textContent=L.errSurvey;return;}saveDraft('survey');return render(page+1);}
    if (!evaluation) {
      if([...panel.querySelectorAll('[data-rank-select]')].some(select=>select.dataset.rankSelect!=='기타'&&!select.value)) { $('err').textContent=L.errSurvey; return; }
      const ranks=Object.values(answer.reason_ranks);
      if(new Set(ranks).size!==ranks.length){$('err').textContent=lang==='ko'?'같은 순위는 중복선택할 수 없어요.':'Each rank can be used once.';return;}
      if (!answer.path_reason_ranking.length || !answer.look_at) { $('err').textContent=L.errSurvey; return; }
      answer.t_submit=now();saveDraft('survey');return render(page+1);
    }
    const sv = { ...S.survey, order_reason: null, free_text: S.survey.free_text.trim() };
    const t = now();
    // 설문 화면에서 응답 전체를 검사한다(아직 풀지 않은 확인 문제만 빼고). 확인 문제 화면으로 넘어간 뒤에는 설문으로 돌아갈 수 없기 때문
    const errors = validateSubmission(payloadOf({ ...S, survey: sv, timestamps: { ...S.timestamps, survey_submit: t } }, { survey: t }), DATA).filter((m) => m !== 'practice check invalid');
    if (errors.length) { $('err').textContent = L.errSurvey; console.warn('validation', errors); return; }
    S.survey = sv;
    S.timestamps.survey_submit = t;
    timer.end('survey', t);
    panel.oninput=null;panel.onchange=null;
    if (SHOW_NUMBERS) check(); else finish();
  };
  if(preview)requestAnimationFrame(()=>{if(S.survey_page===page)view.play(review.card);});
  };
  render(Number.isInteger(S.survey_page) ? S.survey_page : 0);
}

// 확인 문제(숫자를 보여 준 조건만): 본 게임과 설문을 마친 뒤에 연습 카드를 다시 보여 주고 연습 카드의 숫자마다 같은 방식으로 묻는다.
// 본 게임 앞에 두면 묻는 숫자에 주의가 쏠리고 "숫자를 읽으라"는 신호가 되어 선택에 영향을 줄 수 있어서, 선택이 다 끝난 뒤에 둔다. 정답은 알려 주지 않는다.
function check() {
  saveDraft('check');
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

// 점수와 결과 문장이 함께 쓰는 구간 목록: 구간마다 보여 준 카드들(위치 순서)과 고른 카드의 위치
const segsForScore = () => S.tasks.flatMap((t) => t.segments.map((s) => ({ candidates: shownCards(DATA[t.task_id], s), chosenIdx: s.shown.findIndex((x) => x.cand_id === s.chosen) })));

// 이번 판 기록으로 만든 개인 문단: 작업별 방문 순서, 지표별로 가장 좋은 후보를 고른 횟수, 목적지 바꾸기, 재생, 오래 고민한 구간
function myChoices(metrics) {
  const segs = S.tasks.flatMap((t) => t.segments.map((s) => ({ s, data: DATA[t.task_id] })));
  // 점수 막대와 같은 기준: 카드 사이 숫자 차이가 있던 구간만 세고, 막대가 "비교할 선택 부족"인 지표는 문장에서 뺀다(lib/scoring.js bestCounts)
  const counts = bestCounts(segsForScore(), metrics);
  const best = metrics.flatMap((m, i) => (counts[i].enough ? [{ best: esc(txt(m).best), k: counts[i].k, n: counts[i].n }] : []));
  const switches = segs.reduce((a, { s }) => a + Math.max(0, s.goal_events.length - 1), 0);   // deliver 로 가는 구간은 기록이 비어 있음
  const plays = segs.reduce((a, { s }) => a + s.play_events.length, 0);
  const longest = segs.reduce((a, x) => (x.s.decision_ms > a.s.decision_ms ? x : a), segs[0]);
  return `<ul>
    ${S.tasks.map((t) => { const d = DATA[t.task_id]; return `<li>${L.myRoute(esc(d.name[lang]), esc(['start', ...t.segments.map((s) => s.to)].map((id) => goalName(d, id)).join(' → ')))}</li>`; }).join('')}
    ${best.length ? `<li>${L.myBest(best)}</li>` : ''}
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
  clearDraft();
  const metrics = seenMetrics();
  const segs = segsForScore();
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
  const replay = (t, auto = false) => {   // auto: 결과 화면이 열릴 때 처음 한 번 보여 주는 재생(일시정지 버튼 없음). '다시 보기' 단추로 시작한 재생은 일시정지할 수 있다
    const v = showScene(DATA[t.task_id]), chosen = chosenCards(t);
    v.stop(); v.markOrder(t.order);
    v.showCandidates(chosen.map((c) => ({ id: c.id, q: c.q, common: c.common, color: '#1f2430' })));
    const step = (k) => { if (k < chosen.length) { v.setPose(chosen[k].q[0]); v.play(chosen[k], () => step(k + 1), REPLAY_SPEED, !auto); } };
    step(0);
  };
  panel.querySelectorAll('button.replay').forEach((b) => { b.onclick = () => replay(S.tasks[Number(b.dataset.i)]); });
  replay(S.tasks[S.tasks.length - 1], true);
}

function resumeDraft() {
  const stage = restoredDraft?.stage;
  if (!stage || S === freshState) return intro();
  if (stage === 'profile') return profile();
  if (stage === 'trust1') return scalePage(0);
  if (stage === 'trust2') return scalePage(1);
  if (stage === 'controls') return controlPractice();
  if (stage === 'practice') return practice();
  if (stage === 'assign') return assign();
  document.body.classList.remove('prestudy');
  $('view').hidden = false;
  const last = S.tasks.at(-1);
  if (last) { cur = { data: DATA[last.task_id], rec: last }; showScene(cur.data); }
  if (stage === 'survey') return survey();
  if (stage === 'check') return check();
  if (stage === 'tasks') {
    if (!last) return startTask(0);
    if (last.segments.length < taskStepCount(cur.data)) return last.segments.length ? pickGoal(last.segments.length) : taskIntro();
    return finishCurrentTask();
  }
  intro();
}

resumeDraft();
