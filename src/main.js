// 게임 진행: 시작 → 연습 1구간 → (화면에서 다음 목적지 누르기 → 그 구간 경로 선택)을 목적지 수만큼 → 설문 → 제출 → 성향 결과
import { createScene } from './scene.js';
import { STUDY_VERSION, CONDITIONS, METRICS, AGE_RANGES, ROBOT_EXP, PATH_REASONS, ORDER_REASONS, MAX_PLAYS } from '../lib/config.js';
import { tendency } from '../lib/scoring.js';
import { TYPE_TEXT } from './result_text.js';
import { validateSubmission } from '../lib/validate.js';

const API = '/api';   // 화면과 같은 곳에 배포되는 서버 함수
const qs = new URLSearchParams(location.search);
const DRY_RUN = qs.has('dryrun');               // 저장하지 않고 화면만 시험
const IS_TEST = DRY_RUN || qs.has('test');      // 분석에서 뺄 시험 응답 표시
const COLORS = ['#e4572e', '#2a9d8f', '#3a6ea5', '#9b5de5', '#f4a261'];   // 카드는 최대 5장(config.CARDS)
const LABELS = ['A', 'B', 'C', 'D', 'E'];
const GOAL_NAMES = ['가', '나', '다', '라', '마', '바', '사', '아', '자', '차'];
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

const S = { submission_id: uid(), session_id: uid(), browser_id: browserId(), condition: CONDITIONS[0], order: [], segments: [], timestamps: {}, hidden_ms: 0 };
let frozen = null;   // 처음 제출한 내용. 재시도 때 그대로 다시 보낸다
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = now();
  else if (hiddenAt) { S.hidden_ms += now() - hiddenAt; hiddenAt = null; }
});

const data = await fetch('/data/paths.json').then((r) => r.json());
data.goals.forEach((g, i) => { g.name = GOAL_NAMES[i]; });
const goalName = (id) => (id === 'start' ? '출발 위치' : data.goals.find((g) => g.id === id).name);
const goalQ = (id) => (id === 'start' ? data.start.q : data.goals.find((g) => g.id === id).q);
let goalTap = null;
const view = createScene($('view'), data, { onGoalTap: () => goalTap });
// 3D 화면 시점 버튼(틀에 가려 안 보일 때)
$('view').insertAdjacentHTML('beforeend', '<div class="views"><button data-v="back">뒤에서</button><button data-v="top">위에서</button><button data-v="side">옆에서</button></div>');
$('view').querySelectorAll('.views button').forEach((b) => { b.onclick = () => view.setView(b.dataset.v); });

const options = (list) => '<option value="">선택해 주세요</option>' + list.map((x) => `<option>${esc(x)}</option>`).join('');   // 기본값이 그대로 저장되지 않게 빈 칸부터
const radios = (name, list) => list.map((x) => `<label class="choice"><input type="radio" name="${name}" value="${esc(x)}"> ${esc(x)}</label>`).join('');
const likert = (name, q) => `<label>${q}</label><div class="likert">${[1, 2, 3, 4, 5].map((v) =>
  `<label><input type="radio" name="${name}" value="${v}"><span>${v}</span></label>`).join('')}</div><p class="muted">1 전혀 아니다 · 5 매우 그렇다</p>`;
const picked = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;

// 시작 등록: 제출이 없는 세션을 중도 이탈로 센다. 실패하면 2초 간격으로 다시 보내고, 게임 진행은 막지 않는다.
function registerStart(body, tries = 3) {
  fetch(`${API}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true, body })
    .then((r) => { if (!r.ok) throw new Error(`status ${r.status}`); })
    .catch((e) => (tries > 1 ? setTimeout(() => registerStart(body, tries - 1), 2000) : console.warn('start not recorded', e)));
}

function intro() {
  panel.innerHTML = `
    <h1>로봇 경로 고르기</h1>
    <p>로봇 팔이 갈 다음 목적지를 화면에서 눌러 고르고, 그곳까지 어떤 경로로 갈지 골라 주세요. 목적지 ${data.goals.length}곳을 모두 들르면 끝납니다. 약 3분 걸립니다.</p>
    <p class="note">HRI 수업 연구 설문입니다. 참여는 자유이고 언제든 그만둘 수 있습니다. 닉네임, 나이대, 로봇 경험, 고른 경로와 답, 단계별 시각, 브라우저 종류, 이 브라우저에 만든 무작위 번호를 저장합니다. 시작하면 끝까지 하지 않아도 시작했다는 기록이 남습니다. IP 주소는 저장하지 않습니다. 이름이나 연락처는 쓰지 마세요.${IS_TEST ? ' (시험 모드)' : ''}</p>
    <label for="nick">닉네임 (실명 말고)</label><input id="nick" type="text" maxlength="20" autocomplete="off">
    <label for="age">나이대</label><select id="age">${options(AGE_RANGES)}</select>
    <label for="exp">로봇을 다뤄 본 경험</label><select id="exp">${options(ROBOT_EXP)}</select>
    <p id="err" class="error"></p>
    <button class="primary" id="go">시작</button>`;
  $('go').onclick = () => {
    const nick = $('nick').value.trim();
    if (!nick || nick.length > 20) { $('err').textContent = '닉네임을 1~20자로 적어 주세요.'; return; }
    if (!$('age').value || !$('exp').value) { $('err').textContent = '나이대와 로봇 경험을 골라 주세요. 답하기 싫으면 "답하지 않음"을 고르면 됩니다.'; return; }
    Object.assign(S, { nickname: nick, age_range: $('age').value, robot_exp: $('exp').value });
    S.timestamps.start = now();
    if (!DRY_RUN) registerStart(JSON.stringify({ session_id: S.session_id, browser_id: S.browser_id, condition: S.condition, study_version: STUDY_VERSION, data_version: data.version, is_test: IS_TEST, t_start: S.timestamps.start }));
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
    return `<div class="card" data-id="${s.cand_id}"><div class="head"><span class="swatch" style="background:${s.color}"></span>경로 ${s.label}</div>
      <div class="nums">${METRICS.map((m) => `<div>${m.label}<b>${c[m.key]}${m.unit}</b></div>`).join('')}</div></div>`;
  }).join('') + `<p class="muted" id="hint">카드를 누르면 로봇이 그 경로로 움직입니다. 여러 번 봐도 됩니다.</p>
    <p class="note">툴 끝 이동 거리: 로봇 끝에 달린 막대가 움직인 길이. 최소 여유 거리: 옮기는 동안 로봇(받침 제외)과 틀·봉·상자 사이 가장 짧은 거리. 로봇을 조금 크게 감싼 근사 모양으로 재서 실제보다 약간 작게 나오고, 목적지에 넣고 빼는 ${data.common_cm}cm 는 모든 길이 같아서 뺌.</p><p id="err" class="error"></p><button class="primary" id="ok" disabled>이 경로로 결정</button>`;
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
        $('hint').textContent = '재생을 많이 해서 더는 재생하지 않아요. 카드를 눌러 고른 뒤 결정해 주세요.';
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
  choose({ title: '연습', sub: '조작에 익숙해지기 위한 연습입니다. 이 선택은 결과에 들어가지 않습니다.', cands: p.candidates, from: p.from.q }, (r) => {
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
  panel.innerHTML = `<h2>다음 목적지 고르기 (${i + 1} / ${data.goals.length})</h2>
    <p>위 화면에서 로봇이 다음에 갈 목적지를 눌러 주세요. 남은 곳: <b>${left}</b></p>
    <p class="muted">화면을 끌면 돌려 볼 수 있습니다. 숫자가 붙은 곳은 이미 들른 곳입니다. 경로를 결정하기 전까지는 다른 목적지로 바꿀 수 있습니다.</p><p id="err" class="error"></p>`;
  const t_goal_shown = now(), goal_events = [];
  goalTap = (id) => {
    if (S.order.includes(id)) { $('err').textContent = '이미 들른 곳이에요. 다른 목적지를 눌러 주세요.'; return; }
    if (goal_events.at(-1)?.to === id) return;   // 지금 보고 있는 목적지
    if (goal_events.length >= MAX_PLAYS) { $('err').textContent = '목적지를 많이 바꿔서 더는 바꿀 수 없어요. 지금 목적지의 경로를 골라 주세요.'; return; }
    goal_events.push({ to: id, t: now() });
    view.markOrder([...S.order, id]);
    segment(i, id, { t_goal_shown, goal_events });
  };
}

function segment(i, to, goalPick) {
  const from = i === 0 ? 'start' : S.order[i - 1];
  const cands = data.segments[`${from}>${to}`];
  choose({ title: `구간 ${i + 1} / ${data.goals.length}: ${goalName(from)} → ${goalName(to)}`, sub: '숫자와 움직임을 보고 마음에 드는 경로를 골라 주세요. 결정하기 전에 위 화면에서 다른 목적지를 누르면 그곳으로 바꿀 수 있습니다.', cands, from: goalQ(from) }, (r) => {
    goalTap = null; S.order.push(to);
    S.segments.push({ index: i, from, to, ...goalPick, ...r });
    const c = cands.find((x) => x.id === r.chosen);
    view.showCandidates([{ id: c.id, q: c.q, color: '#1f2430' }]);
    panel.innerHTML = '<p class="muted">로봇이 고른 경로로 움직이는 중…</p>';
    view.setPose(goalQ(from));
    view.play(c, () => (i + 1 < data.goals.length ? pickGoal(i + 1) : survey()));   // 고른 경로는 실제 속도로
  });
}

function survey() {
  S.timestamps.survey_shown = now();
  view.showCandidates([]);
  panel.innerHTML = `<h2>마지막 질문</h2>
    <label>경로를 고를 때 가장 중요하게 본 것</label>${radios('path_reason', PATH_REASONS)}
    <label>다음 목적지를 고른 기준</label>${radios('order_reason', ORDER_REASONS)}
    ${likert('clarity', '로봇이 무엇을 하려는지 알기 쉬웠나요?')}
    ${likert('security', '로봇 움직임이 안전하게 느껴졌나요?')}
    ${likert('frustration', '답답하거나 짜증이 났나요?')}
    <label for="free">고른 이유를 더 적고 싶다면 (선택)</label><textarea id="free" maxlength="500" rows="3"></textarea>
    <p id="err" class="error"></p><button class="primary" id="ok">제출하고 결과 보기</button>`;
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
    if (errors.length) { $('err').textContent = '답하지 않은 질문이 있어요. 모든 질문에 답해 주세요.'; console.warn('validation', errors); return; }
    frozen = payload;
    panel.querySelectorAll('input, textarea').forEach((x) => { x.disabled = true; });
    submit();
  };
}

async function submit() {
  if (DRY_RUN) { console.log('dry run payload', frozen); return result('시험 모드라 저장하지 않았습니다.'); }
  $('ok').disabled = true; $('err').textContent = '';
  try {
    const r = await fetch(`${API}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(frozen) });
    if (!r.ok) throw new Error(`status ${r.status}`);
    result('');
  } catch (e) {
    console.error('submit failed', e);
    $('err').textContent = '저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.';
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
    <li>방문 순서: ${esc(route)}</li>
    <li>${n}구간 중 가장 빠른 길 <b>${best.time_s}번</b>, 장애물과 가장 먼 길 <b>${best.clearance_cm}번</b>, 가장 적게 움직이는 길 <b>${best.motion_cm}번</b>을 골랐어요.</li>
    <li>${switches ? `목적지를 <b>${switches}번</b> 바꿔 보며 순서를 고민했어요.` : '목적지를 한 번도 바꾸지 않고 바로 정했어요.'}</li>
    <li>경로를 <b>${plays}번</b> 재생해 봤고, 가장 오래 고민한 구간은 ${esc(goalName(longest.from))} → ${esc(goalName(longest.to))} (${Math.round(longest.decision_ms / 100) / 10}초)였어요.</li>
  </ul>`;
}

function result(notice) {
  const chosen = S.segments.map((s) => data.segments[`${s.from}>${s.to}`].find((c) => c.id === s.chosen));
  const r = tendency(S.segments.map((s) => {
    const cands = data.segments[`${s.from}>${s.to}`], ids = s.shown.map((x) => x.cand_id);
    return { candidates: ids.map((id) => cands.find((c) => c.id === id)), chosenIdx: ids.indexOf(s.chosen) };
  }));
  const bars = [['빠름', 'time_s'], ['여유 거리', 'clearance_cm'], ['적은 움직임', 'motion_cm']].map(([name, k]) => {
    const v = r.scores[k];
    return `<label>${name} ${v == null ? '<span class="muted">(비교할 선택 부족)</span>' : Math.round(v)}</label><div class="bar"><i style="width:${v ?? 0}%"></i></div>`;
  }).join('');
  const total = (k) => Math.round(chosen.reduce((a, c) => a + c[k], 0) * 10) / 10;
  const text = TYPE_TEXT[r.type];
  panel.innerHTML = `<div class="result"><p class="muted">나의 경로 유형</p><h1>${esc(r.name)}${text ? `<br><small>${esc(text.title)}</small>` : ''}</h1><p>${esc(r.line)}</p>${bars}
    <h3>이번 판에서 이런 선택을 했어요</h3>${myChoices(chosen)}
    <p>내가 만든 최종 경로: 총 이동 시간 <b>${total('time_s')}초</b>, 툴 끝 이동 거리 <b>${total('motion_cm')}cm</b>, 가장 작았던 여유 거리 <b>${Math.min(...chosen.map((c) => c.clearance_cm))}cm</b></p>
    <button id="replay">최종 경로 다시 보기 (${REPLAY_SPEED}배속)</button>
    ${text ? `<h3>이 유형은요</h3>${text.about.map((t) => `<p>${esc(t)}</p>`).join('')}
    <h3>잘 맞는 일터</h3><p>${esc(text.match)}</p>
    <h3>다음 판에서 해 볼 것</h3><p>${esc(text.tip)}</p>` : ''}
    <p class="note">이번 경로 선택을 요약한 것이며, 성격이나 실제 안전성을 잰 검사는 아닙니다.</p></div>
    ${notice ? `<p class="muted">${esc(notice)}</p>` : '<p class="muted">참여해 주셔서 고맙습니다.</p>'}`;
  const replay = () => {
    view.showCandidates(chosen.map((c) => ({ id: c.id, q: c.q, color: '#1f2430' })));
    const step = (k) => { if (k < chosen.length) { view.setPose(chosen[k].q[0]); view.play(chosen[k], () => step(k + 1), REPLAY_SPEED); } };
    step(0);
  };
  $('replay').onclick = replay;
  replay();
}

intro();
