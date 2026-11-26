// 문항(화면)별 걸린 시간. 화면이 열린 시각(t_start), 넘어간 시각(t_end), 걸린 시간(ms = t_end - t_start)을 남긴다.
// 화면 흐름과 질문은 그대로이고 기록만 더한다. 화면(src/main.js), 서버 검사(validate.js), 시트 열이 같은 이름을 쓴다.
//   intro: 시작 화면(나이, 전공, 신분, 로봇 경험, 동의) / ati, ptt: 게임 전 척도 화면(src/main.js SCALE_PAGES) / practice: 연습 경로 고르기
//   taskK_intro: K번째 작업 소개 / taskK_goal_N: K번째 작업 N번째 구간의 목적지 정하기(deliver 로 가는 구간은 없음) / taskK_route_N: 그 구간 경로 고르기
//   survey: 설문 / check: 확인 문제(숫자를 보여 준 조건만). K 는 작업 이름이 아니라 한 순서(1, 2)이고, 작업 id 는 응답의 tasks[K-1].task_id
// 한 화면 안의 질문마다 처음 답한 시각(t_first)과 마지막으로 바꾼 시각(t_last)도 남긴다(q_times). ms 는 화면이 열린 뒤 마지막 답까지.
// 화면을 가린 시간(탭 전환)은 빼지 않는다. 이미 있는 hidden_ms 열로 따로 본다.

import { ATI_PAGE, PTT, ROBOT_TRUST } from './config.js';

export const QUESTIONS = {
  intro: ['age_range', 'major', 'academic_status', 'robot_exp_kind', 'robot_exp_months', 'robot_use_freq', 'consent', 'privacy_consent'],   // robot_exp_months 는 숫자 칸과 답하지 않음 칸을 함께 센다
  ati: ATI_PAGE,   // 지시 응답 문항(attn_01) 포함, 화면 순서
  ptt: PTT.items.map((x) => x.key),
  robot_trust: [...ROBOT_TRUST.items.map((x) => x.key), ...Array.from({length:6},(_,i)=>`rt_0${i+1}`)], // 이전 초안 기록도 읽을 수 있도록 유지
  survey: ['path_reason', 'order_reason', 'look_at', 'clarity', 'security', 'frustration', 'free_text'],
  check: ['time_s', 'motion_cm', 'clearance_cm'],   // 연습 작업(config.PRACTICE_TASK) 카드의 지표 key. 화면의 ck_<key> 문항(테스트가 데이터와 맞춰 봄)
};
const Q_SCREEN = Object.fromEntries(Object.entries(QUESTIONS).flatMap(([s, qs]) => qs.map((q) => [q, s])));

// 화면이 지나가는 순서. goals[K-1] 은 K번째 작업의 구간 수(구간마다 목적지 정하기 + 경로 고르기), 또는 구간마다 목적지 정하기 화면이 있었는지의 배열
// (deliver 로 가는 구간은 목적지를 고르지 않아 taskK_route_N 만 있다, tasks/index.mjs). N 은 구간 번호라 goal_N 과 route_N 이 같은 구간이다
const legs = (g) => (Array.isArray(g) ? g : Array(g).fill(true));
export const itemNames = (goals) => ['intro', 'ati', 'ptt', 'practice',
  ...goals.flatMap((g, k) => [`task${k + 1}_intro`, ...legs(g).flatMap((hasGoal, i) => [...(hasGoal ? [`task${k + 1}_goal_${i + 1}`] : []), `task${k + 1}_route_${i + 1}`])]), 'survey', 'check'];

// 화면용 기록기. now 는 Date.now 같은 함수(테스트에서 바꿔 넣음)
export function createItemTimer(now) {
  const items = new Map(), q = {};
  return {
    // 같은 화면을 다시 그려도(언어 바꾸기, 검사 실패 뒤 재시도) 처음 연 시각을 유지한다
    start(item, t = now()) { if (!items.has(item)) items.set(item, { t_start: t, t_end: null }); },
    end(item, t = now()) { const it = items.get(item); if (it) it.t_end = t; },
    answer(name, t = now()) { if (!q[name]) q[name] = { t_first: t, t_last: t }; else q[name].t_last = t; },
    restore(saved = {}) {
      for (const x of saved.item_times || []) items.set(x.item, { t_start: x.t_start, t_end: x.t_end });
      for (const [name, value] of Object.entries(saved.q_times || {})) q[name] = { t_first: value.t_first, t_last: value.t_last };
    },
    // 저장용. ended 를 주면 그 화면이 그 시각에 끝난 것으로 본 사본(기록 자체는 바꾸지 않음)
    snapshot(ended = {}) {
      const item_times = [...items].map(([item, it]) => {
        const t_end = ended[item] ?? it.t_end;
        return { item, t_start: it.t_start, t_end, ms: t_end == null ? null : t_end - it.t_start };
      }).filter((x) => x.t_end != null);
      // 검사(validateItemTimes)가 받는 질문만 내보낸다. 전화번호처럼 시간 열이 없는 칸이나 옛 임시 저장분의 이름이 섞이면 제출이 막힌다
      const q_times = Object.fromEntries(Object.entries(q).filter(([k]) => Q_SCREEN[k]).map(([k, v]) => {
        const s = items.get(Q_SCREEN[k]);
        return [k, { ...v, ms: s ? v.t_last - s.t_start : null }];
      }));
      return { item_times, q_times };
    },
  };
}

export const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
export const isTime = (x) => Number.isFinite(x) && x > 1.6e12 && x < 4.1e12;   // epoch ms
const DAY = 864e5;

// 검사: 정해진 이름만, 겹치지 않게, 끝 >= 시작, ms 가 차이와 같게. 작업마다 goals[K-1] 개 구간의 goal/route 와 작업 소개, intro, practice, survey 는 꼭 있어야 한다.
export function validateItemTimes(p, goals, e) {
  const names = itemNames(goals), it = p.item_times, q = p.q_times;
  if (!Array.isArray(it) || it.length > names.length) { e.push('item_times invalid'); return; }
  const seen = new Set();
  for (const x of it) {
    if (!isObj(x) || !names.includes(x.item) || seen.has(x.item) || !isTime(x.t_start) || !isTime(x.t_end) ||
        x.t_end < x.t_start || x.t_end - x.t_start > DAY || x.ms !== x.t_end - x.t_start) { e.push('item_times entry invalid'); return; }
    seen.add(x.item);
  }
  for (const k of names.filter((n) => n !== 'check')) if (!seen.has(k)) { e.push(`item_times.${k} missing`); return; }
  if (!isObj(q) || Object.keys(q).length > Object.keys(Q_SCREEN).length) { e.push('q_times invalid'); return; }
  for (const [k, v] of Object.entries(q)) {
    if (!Q_SCREEN[k] || !isObj(v) || !isTime(v.t_first) || !isTime(v.t_last) || v.t_last < v.t_first ||
        !(v.ms === null || (Number.isFinite(v.ms) && v.ms >= 0 && v.ms <= DAY))) { e.push('q_times entry invalid'); return; }
  }
}

export const pickItemTimes = (p) => ({
  item_times: p.item_times.map(({ item, t_start, t_end, ms }) => ({ item, t_start, t_end, ms })),
  q_times: Object.fromEntries(Object.entries(p.q_times).map(([k, { t_first, t_last, ms }]) => [k, { t_first, t_last, ms }])),
});

// 시트 열: 화면마다 ms_<화면>, t_<화면>_start, t_<화면>_end, 질문마다 ms_q_<질문>, t_q_<질문>_first, t_q_<질문>_last. 없으면 빈 칸.
export function timingCols(goals) {
  const items = itemNames(goals).flatMap((n) => [
    [`ms_${n}`, (d) => d.item_times?.find((x) => x.item === n)?.ms],
    [`t_${n}_start`, (d) => d.item_times?.find((x) => x.item === n)?.t_start],
    [`t_${n}_end`, (d) => d.item_times?.find((x) => x.item === n)?.t_end],
  ]);
  const qs = Object.keys(Q_SCREEN).flatMap((k) => [
    [`ms_q_${k}`, (d) => d.q_times?.[k]?.ms], [`t_q_${k}_first`, (d) => d.q_times?.[k]?.t_first], [`t_q_${k}_last`, (d) => d.q_times?.[k]?.t_last],
  ]);
  return [...items, ...qs];
}
