import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSubmission, pickSubmission, orderTasks } from '../lib/validate.js';
import { STUDY_TASKS } from '../lib/config.js';

const T = 1.79e12;
test('사전 확인·근접 놀람 문항을 포함한 6문항은 누락 없이 저장한다',()=>{
  const p=good();p.robot_trust={instrument:'task-expectations-v2',re_01:4,re_02:3,re_03:2,re_04:5,re_05:4,re_06:2,t_shown:T-9900,t_submit:T-9500};delete p.ati;delete p.ptt;
  assert.deepEqual(validateSubmission(p,datas),[]);assert.deepEqual(pickSubmission(p).robot_trust,p.robot_trust);
  delete p.robot_trust.re_06;assert.ok(validateSubmission(p,datas).includes('robot_trust invalid'));
});
test('독립 사전 기대 4문항은 버전을 보존하고 무응답을 거부한다',()=>{
  const p=good();p.robot_trust={instrument:'task-expectations-v1',re_01:4,re_02:3,re_03:2,re_04:5,t_shown:T-9900,t_submit:T-9500};delete p.ati;delete p.ptt;
  assert.deepEqual(validateSubmission(p,datas),[]);assert.deepEqual(pickSubmission(p).robot_trust,p.robot_trust);
  p.robot_trust.re_01=null;assert.ok(validateSubmission(p,datas).includes('robot_trust invalid'));
});
test('기타 서술 응답을 검사하고 제출 데이터에 보존한다',()=>{
  const p=good();p.major='전공 없음·기타';p.major_other='  디자인  ';p.academic_status='기타';p.academic_other='연구원';
  p.survey.route_reviews=p.tasks.flatMap(t=>t.segments.map((s,i)=>({task_id:t.task_id,segment_index:i,from:s.from,to:s.to,chosen:s.chosen,path_reason_ranking:['기타'],other_reason:'  편안한 움직임  ',look_at:p.survey.look_at,t_shown:T+50000,t_submit:T+51000})));
  assert.deepEqual(validateSubmission(p,datas),[]);
  const saved=pickSubmission(p);assert.equal(saved.major_other,'디자인');assert.equal(saved.academic_other,'연구원');assert.equal(saved.survey.route_reviews[0].other_reason,'편안한 움직임');
  p.major_other='x'.repeat(101);assert.ok(validateSubmission(p,datas).includes('major_other invalid'));
  p.major_other='';p.survey.route_reviews[0].other_reason=7;assert.ok(validateSubmission(p,datas).includes('survey.route_reviews invalid'));
});
test('직접 고른 1~5 순위의 숫자는 유지하고 중복 순위는 거부한다',()=>{
  const p=good();p.survey.route_reviews=p.tasks.flatMap(t=>t.segments.map((s,i)=>({task_id:t.task_id,segment_index:i,from:s.from,to:s.to,chosen:s.chosen,path_reason_ranking:['time_s'],reason_ranks:{time_s:5},look_at:p.survey.look_at,t_shown:T+50000,t_submit:T+51000})));
  assert.deepEqual(validateSubmission(p,datas),[]);
  assert.equal(pickSubmission(p).survey.route_reviews[0].reason_ranks.time_s,5);
  const r=p.survey.route_reviews[0];r.path_reason_ranking=['time_s','기타'];r.reason_ranks={time_s:1,'기타':1};
  assert.ok(validateSubmission(p,datas).includes('survey.route_reviews invalid'));
  r.reason_ranks={time_s:2,'기타':5};assert.deepEqual(validateSubmission(p,datas),[]);
  r.reason_ranks.time_s=6;assert.ok(validateSubmission(p,datas).includes('survey.route_reviews invalid'));
});
test('한 번 전달하는 작업은 후보 중 한 목적지만 선택하고 종료한다',()=>{
  const data=structuredClone(datas);data[TA].goalChoiceCount=1;
  const p=good();p.tasks[0].order=p.tasks[0].order.slice(0,1);p.tasks[0].segments=p.tasks[0].segments.slice(0,1);
  p.item_times=p.item_times.filter(t=>!['task1_goal_2','task1_route_2'].includes(t.item));
  assert.deepEqual(validateSubmission(p,data),[]);
  assert.ok(validateSubmission(good(),data).some(e=>e.includes('order must visit every goal once')));
  p.tasks[0].order=['not-a-goal'];assert.ok(validateSubmission(p,data).some(e=>e.includes('order must visit every goal once')));
});
test('회고 답변은 실제 선택 경로와 연결하고 누락·중복·다른 경로의 답변을 거부한다',()=>{
  const p=good();
  p.survey.route_reviews=p.tasks.flatMap(t=>t.segments.map((s,i)=>({task_id:t.task_id,segment_index:i,from:s.from,to:s.to,chosen:s.chosen,path_reason_ranking:['time_s'],look_at:p.survey.look_at,t_shown:T+50000,t_submit:T+51000})));
  assert.deepEqual(validateSubmission(p,datas),[]);
  assert.deepEqual(pickSubmission(p).survey.route_reviews,p.survey.route_reviews);
  const original=structuredClone(p.survey.route_reviews);
  for(const answers of [original.slice(1),[...original,original[0]],original.map((r,i)=>i? r:{...r,chosen:'wrong-card'}),original.map((r,i)=>i?r:{...r,path_reason_ranking:['clearance_cm']}),original.map((r,i)=>i?r:{...r,t_submit:T})]){
    p.survey.route_reviews=answers;
    assert.ok(validateSubmission(p,datas).includes('survey.route_reviews invalid'));
  }
});
test('경로 선택 기준은 최대 5순위까지 순서를 보존해 저장한다', () => {
  const p=good();p.survey.path_reason='time_s';
  p.survey.path_reason_ranking=['time_s','approach_cms','tilt_deg','자연스러워 보여서','기타'];
  assert.deepEqual(validateSubmission(p,datas),[]);
  assert.deepEqual(pickSubmission(p).survey.path_reason_ranking,p.survey.path_reason_ranking);
  for(const ranking of [[],['time_s','time_s'],['time_s','unknown'],['tilt_deg','time_s'],['time_s','답하지 않음'],['time_s','기준 없음'],['time_s','approach_cms','tilt_deg','자연스러워 보여서','기타','motion_cm'],null]){
    p.survey.path_reason_ranking=ranking;
    assert.ok(validateSubmission(p,datas).includes('survey.path_reason_ranking invalid'),JSON.stringify(ranking));
  }
  p.survey.path_reason='답하지 않음';p.survey.path_reason_ranking=['답하지 않음'];
  assert.deepEqual(validateSubmission(p,datas),[]);
});
test('목적지 선택을 묻지 않은 마지막 설문은 null로 저장하고 누락 응답과 구분한다', () => {
  const p = good(); p.survey.order_reason = null;
  assert.deepEqual(validateSubmission(p, datas), []);
  assert.equal(pickSubmission(p).survey.order_reason, null);
  p.survey.order_reason = undefined;
  assert.ok(validateSubmission(p, datas).includes('survey.order_reason invalid'));
});
const [TA, TB] = STUDY_TASKS;
// 작업 데이터(가짜): 구간마다 카드 후보(cards)와 카드 묶음 버전(sets). 화면은 묶음 하나를 골라 보여 주고 set_index 를 남긴다.
const entry = (key, names) => ({ cards: names.map((n) => ({ id: `${key}:${n}` })), sets: [[`${key}:${names[0]}`, `${key}:${names[1]}`], [`${key}:${names[0]}`, `${key}:${names[2]}`]] });
const M = (key, better) => ({ key, better });
function taskData(id, metrics) {
  const goals = [{ id: 'G1' }, { id: 'G2' }], segments = {};
  for (const a of ['start', 'G1', 'G2']) for (const b of ['G1', 'G2']) if (a !== b) segments[`${a}>${b}`] = entry(`${a}>${b}`, ['direct', 'over', 'under']);
  return { id, version: 'mock-1', hash: `h-${id}`, metrics, goals, segments };
}
const datas = {
  shelf: { ...taskData('shelf', [M('time_s', 'asc'), M('motion_cm', 'asc'), M('clearance_cm', 'desc')]),
    practice: { cards: [{ id: 'practice:direct', time_s: 3.1, motion_cm: 95, clearance_cm: 9 }, { id: 'practice:over', time_s: 4.0, motion_cm: 80, clearance_cm: 14 }], sets: [['practice:direct', 'practice:over']] } },
  [TA]: taskData(TA, [M('time_s', 'asc'), M('person_cm', 'desc'), M('tilt_deg', 'asc')]),
  [TB]: taskData(TB, [M('time_s', 'asc'), M('motion_cm', 'asc'), M('approach_cms', 'asc')]),
};
const shown = (a, b) => [{ cand_id: a, label: 'A', color: '#e4572e', pos: 0 }, { cand_id: b, label: 'B', color: '#2a9d8f', pos: 1 }];
const choice = (a, b, chosen, t) => ({ set_index: 0, shown: shown(a, b), chosen, t_shown: t, t_confirm: t + 3000, decision_ms: 1500,
  play_events: [{ cand_id: chosen, t_start: t + 500, t_end: t + 2000, full: true }], view_changes: 1, hidden_ms: 0 });
const taskRec = (id, position, t0) => ({
  task_id: id, position, data_version: 'mock-1', data_hash: `h-${id}`, t_intro_shown: t0 - 3000, t_intro_ack: t0 - 2500, intro_played_full: true, order: ['G1', 'G2'],
  segments: [
    { index: 0, from: 'start', to: 'G1', t_goal_shown: t0 - 2000, t_goal_commit: t0 - 400, goal_view_changes: 2, goal_hidden_ms: 0, goal_events: [{ to: 'G2', t: t0 - 1500 }, { to: 'G1', t: t0 - 500 }], ...choice('start>G1:direct', 'start>G1:over', 'start>G1:over', t0) },
    { index: 1, from: 'G1', to: 'G2', t_goal_shown: t0 + 3500, t_goal_commit: t0 + 3900, goal_view_changes: 0, goal_hidden_ms: 0, goal_events: [{ to: 'G2', t: t0 + 3800 }], ...choice('G1>G2:over', 'G1>G2:direct', 'G1>G2:direct', t0 + 4000) },
  ],
});
// 문항별 시간(item_times, q_times): 응답에 이미 있는 시각으로 만든다
const span = (item, t_start, t_end) => ({ item, t_start, t_end, ms: t_end - t_start });
const withTimes = (p) => ({ ...p,
  item_times: [span('intro', p.timestamps.start - 500, p.timestamps.start), span('ati', p.ati.t_shown, p.ati.t_submit), span('ptt', p.ptt.t_shown, p.ptt.t_submit),
    span('practice', p.practice.t_shown, p.practice.t_confirm),
    ...p.tasks.flatMap((k, j) => [span(`task${j + 1}_intro`, k.t_intro_shown, k.t_intro_ack),
      // deliver 로 가는 구간(goal_events 가 빔)은 목적지 정하기 화면이 없다
      ...k.segments.flatMap((s, i) => [...(s.goal_events.length ? [span(`task${j + 1}_goal_${i + 1}`, s.t_goal_shown, s.t_goal_commit)] : []), span(`task${j + 1}_route_${i + 1}`, s.t_shown, s.t_confirm)])]),
    span('survey', p.timestamps.survey_shown, p.timestamps.survey_submit), ...(p.practice.check ? [span('check', p.practice.check.t_shown, p.practice.check.t_answer)] : [])],
  q_times: { age_range: { t_first: p.timestamps.start - 400, t_last: p.timestamps.start - 300, ms: 200 }, clarity: { t_first: p.timestamps.survey_shown + 100, t_last: p.timestamps.survey_shown + 900, ms: 900 } },
});
// 시트 2행(첫 세션) → AB. 본 실험 응답(is_test false)
const good = () => withTimes({
  submission_id: 'sub-1', browser_id: 'br-1', session_id: 'se-1', age_range: '23~25세', major: '공학', academic_status: '석사과정', robot_exp_kind: '연구·실험', robot_exp_months: 18, robot_use_freq: '한 달에 여러 번', consent: true, privacy_consent: true,
  // 게임 전 척도(시작 T-10000 뒤, 연습 T-9000 전). 지시 응답 문항은 2(대체로 그렇지 않다)가 통과
  ati: { ati_01: 5, ati_02: 4, ati_03: 2, ati_04: 6, ati_05: 3, attn_01: 2, ati_06: null, ati_07: 1, ati_08: 6, ati_09: 4, t_shown: T - 9900, t_submit: T - 9600 },
  ptt: { ptt_01: 4, ptt_02: 3, ptt_03: null, t_shown: T - 9590, t_submit: T - 9500 },
  condition: 'numbers_shown', lang: 'ko', study_version: 'proto-0.8', is_test: false, is_pilot: false, src: 'class',
  viewport: { w: 390, h: 844, dpr: 3 },
  assignment: { source: 'server', row: 2, order: 'AB', tasks: [TA, TB] }, task_order: [TA, TB],
  practice: { task_id: 'shelf', data_version: 'mock-1', data_hash: 'h-shelf', phase: 'practice', ...choice('practice:direct', 'practice:over', 'practice:direct', T - 9000),
    // 확인 문제는 설문을 낸 뒤(T+30000 이후). A=direct 가 더 빠르고, B=over 가 더 적게 움직이고 더 멂
    check: { time_s: 'A', time_s_ok: true, motion_cm: 'A', motion_cm_ok: false, clearance_cm: 'unknown', clearance_cm_ok: false, t_shown: T + 31000, t_answer: T + 35000 } },
  tasks: [taskRec(TA, 0, T), taskRec(TB, 1, T + 12000)],
  survey: { path_reason: 'person_cm', order_reason: '가까운 순서', look_at: '둘 다 비슷하게', clarity: 4, security: null, frustration: 1, free_text: '' },
  timestamps: { start: T - 10000, survey_shown: T + 25000, survey_submit: T + 30000 },
  hidden_ms: 0,
});
const has = (p, s) => validateSubmission(p, datas).some((m) => m.includes(s));

test('정상 응답은 통과', () => assert.deepEqual(validateSubmission(good(), datas), []));

test('선택 전화번호는 비우거나 생략할 수 있고, 있으면 앞뒤 공백을 떼어 저장하며 형식이 아니면 거부한다', () => {
  const p = good();
  assert.deepEqual(validateSubmission(p, datas), []);
  assert.equal(pickSubmission(p).phone, '');
  p.phone = '';
  assert.deepEqual(validateSubmission(p, datas), []);
  assert.equal(pickSubmission(p).phone, '');
  p.phone = '  010-1234-5678  ';
  assert.deepEqual(validateSubmission(p, datas), []);
  assert.equal(pickSubmission(p).phone, '010-1234-5678');
  p.phone = 'x'.repeat(41);
  assert.ok(validateSubmission(p, datas).includes('phone invalid'));
  p.phone = 1012345678;
  assert.ok(validateSubmission(p, datas).includes('phone invalid'));
});

test('복구한 로봇 성향 6문항: 기존 ATI 없이 검사·저장이 가능하고 누락된 문항은 거부', () => {
  const p=good();
  p.robot_trust={rt_01:4,rt_02:2,rt_03:5,rt_04:4,rt_05:3,rt_06:null,t_shown:T-9900,t_submit:T-9500};
  delete p.ati;delete p.ptt;
  assert.deepEqual(validateSubmission(p,datas),[]);
  const saved=pickSubmission(p);
  assert.deepEqual(saved.robot_trust,p.robot_trust);
  assert.equal('ati' in saved,false);
  delete p.robot_trust.rt_06;
  assert.ok(has(p,'robot_trust invalid'));
});

test('보여 주지 않은 후보를 고르면 거부', () => {
  const p = good(); p.tasks[0].segments[0].chosen = 'start>G1:inside';
  assert.ok(has(p, 'chosen was not shown'));
});

test('방문 순서와 구간 끝점이 다르면 거부', () => {
  const p = good(); p.tasks[1].segments[1].from = 'start';
  assert.ok(has(p, 'task 1 segment 1 endpoints'));
});

test('목적지를 빠뜨린 순서, 중복 후보, 잘못된 배정은 거부', () => {
  const p = good(); p.tasks[0].order = ['G1']; p.tasks[0].segments = [p.tasks[0].segments[0]];
  assert.ok(has(p, 'every goal'));
  const q = good(); q.tasks[0].segments[0].shown[1].cand_id = 'start>G1:direct';
  assert.ok(has(q, 'duplicate'));
  const r = good(); r.tasks[0].segments[0].shown[1].label = 'A';
  assert.ok(has(r, 'labels'));
});

test('구조가 깨진 응답은 예외 없이 오류 목록을 돌려줌', () => {
  for (const mut of [(p) => { p.tasks[0].segments = [null, null]; }, (p) => { p.tasks = [null, 3]; }, (p) => { p.assignment = 'x'; }, (p) => { p.task_order = [{}]; }, (p) => { p.practice.check = []; }]) {
    const p = good(); mut(p);
    assert.doesNotThrow(() => validateSubmission(p, datas));
    assert.ok(validateSubmission(p, datas).length > 0);
  }
  const q = good(); q.tasks[0].segments[0].shown = [null, null];
  assert.ok(has(q, 'shown invalid'));
});

test('설문 점수 범위 밖은 거부', () => {
  const p = good(); p.survey.clarity = 6;
  assert.ok(validateSubmission(p, datas).some((m) => m.includes('clarity')));
});

test('참가자 정보: 정한 선택지만, 로봇 경험은 종류와 0~1188 개월 정수나 null(답하지 않음, 종류가 없음이면 0), 개인정보 동의 따로, 닉네임은 저장하지 않음', () => {
  for (const [k, v] of [['major', '컴퓨터공학'], ['academic_status', '학부 5학년'], ['robot_use_freq', '가끔'], ['age_range', undefined]]) {
    assert.ok(validateSubmission({ ...good(), [k]: v }, datas).includes(`${k} invalid`), `${k}=${v}`);
  }
  for (const y of [-1, 0.5, 1.5, 1189, '2', NaN, Infinity, undefined]) assert.ok(validateSubmission({ ...good(), robot_exp_months: y }, datas).includes('robot_exp_months invalid'), String(y));
  for (const y of [0, 1, 18, 1188, null]) assert.deepEqual(validateSubmission({ ...good(), robot_exp_months: y }, datas), [], String(y));
  // 경험 종류: 정한 선택지만, '없음'이면 기간은 0 만(화면도 0 으로 채워 막음)
  assert.ok(validateSubmission({ ...good(), robot_exp_kind: '로봇 대회' }, datas).includes('robot_exp_kind invalid'));
  assert.deepEqual(validateSubmission({ ...good(), robot_exp_kind: '없음', robot_exp_months: 0 }, datas), []);
  for (const y of [3, null]) assert.ok(validateSubmission({ ...good(), robot_exp_kind: '없음', robot_exp_months: y }, datas).some((m) => m.startsWith('robot_exp_months must be 0')), String(y));
  // 개인정보 동의는 참여 동의와 따로 반드시
  for (const v of [false, undefined, 'yes']) assert.ok(validateSubmission({ ...good(), privacy_consent: v }, datas).includes('privacy_consent missing'), String(v));
  const d = pickSubmission({ ...good(), nickname: '홍길동' });
  assert.equal(d.nickname, undefined);
  assert.deepEqual([d.major, d.academic_status, d.robot_exp_kind, d.robot_exp_months, d.robot_use_freq, d.privacy_consent], ['공학', '석사과정', '연구·실험', 18, '한 달에 여러 번', true]);
});

test('게임 전 척도: 문항 key 는 정확히, 값은 1..점수 수나 null, 시각은 시작 → ATI → 신뢰 성향 순서', () => {
  const bad = [
    (p) => { p.ati.ati_04 = 7; },                 // ATI 는 6점
    (p) => { p.ptt.ptt_02 = 6; },                 // 신뢰 성향은 5점
    (p) => { p.ati.ati_01 = 0; },
    (p) => { p.ati.ati_02 = 2.5; },
    (p) => { p.ati.ati_02 = '4'; },
    (p) => { delete p.ati.attn_01; },             // 지시 응답 문항 빠짐
    (p) => { delete p.ati.ati_09; },
    (p) => { p.ptt.extra = 1; },                  // 모르는 key
    (p) => { p.ati.attn_pass = true; },           // 판정은 화면이 보내지 않음(서버가 정함)
    (p) => { p.ati.t_submit = p.ati.t_shown - 1; },
    (p) => { p.ati.t_shown = p.timestamps.start - 1; },   // 시작 전에 뜬 화면
    (p) => { p.ptt.t_shown = p.ati.t_submit - 1; },       // ATI 를 내기 전에 뜬 화면
    (p) => { p.ptt.t_submit = p.practice.t_shown + 1; },  // 연습 카드가 뜬 뒤에 낸 척도(게임 전 측정이 아님)
    (p) => { p.ptt = null; },
    (p) => { p.ati = [1, 2]; },
  ];
  bad.forEach((mut, i) => {
    const p = good(); mut(p);
    assert.doesNotThrow(() => validateSubmission(p, datas));
    assert.ok(validateSubmission(p, datas).some((m) => m === 'ati invalid' || m === 'ptt invalid'), `case ${i}`);
  });
});

test('지시 응답 문항: 2(대체로 그렇지 않다)만 통과로 저장하고, 다른 답이나 답하지 않음도 받되 불통과로 남김', () => {
  assert.equal(pickSubmission(good()).ati.attn_pass, true);
  for (const v of [1, 3, 6, null]) {
    const p = good(); p.ati.attn_01 = v;
    assert.deepEqual(validateSubmission(p, datas), [], String(v));   // 화면과 서버는 막지 않음(제외는 분석에서)
    assert.equal(pickSubmission(p).ati.attn_pass, false, String(v));
  }
  const d = pickSubmission(good());
  assert.deepEqual(d.ati, { ...good().ati, attn_pass: true });
  assert.deepEqual(d.ptt, good().ptt);
});

test('화면 언어가 없거나 정해진 값이 아니면 거부하고, 저장 문서에 남김', () => {
  for (const lang of [undefined, 'jp', '']) assert.ok(validateSubmission({ ...good(), lang }, datas).includes('lang invalid'), String(lang));
  assert.deepEqual(validateSubmission({ ...good(), lang: 'en' }, datas), []);
  assert.equal(pickSubmission({ ...good(), lang: 'en' }).lang, 'en');
});

test('저장용 문서에는 정해진 필드만 남음', () => {
  const p = good(); p.ip = '1.2.3.4'; p.tasks[0].segments[0].extra = 'x'.repeat(1000); p.survey.secret = 'y'; p.tasks[1].secret = 1; p.assignment.extra = 2;
  const d = pickSubmission(p);
  assert.equal(d.ip, undefined);
  assert.equal(d.tasks[0].segments[0].extra, undefined);
  assert.equal(d.tasks[1].secret, undefined);
  assert.equal(d.assignment.extra, undefined);
  assert.equal(d.survey.secret, undefined);
  assert.equal(d.tasks[0].segments[1].chosen, 'G1>G2:direct');
  assert.deepEqual([d.task_order, d.assignment, d.tasks.map((t) => [t.task_id, t.position, t.data_hash, t.t_intro_ack])],
    [[TA, TB], { source: 'server', row: 2, order: 'AB', tasks: [TA, TB] }, [[TA, 0, `h-${TA}`, T - 2500], [TB, 1, `h-${TB}`, T + 9500]]]);
});

test('형식이 이상한 값과 보여 주지 않은 후보의 재생 기록은 예외 없이 거부', () => {
  const p = good(); p.tasks[0].segments[0].shown[0].color = { toString: null };
  assert.doesNotThrow(() => validateSubmission(p, datas));
  assert.ok(has(p, 'colors invalid'));
  const r = good(); r.tasks[0].segments[0].shown[0].pos = { toString: null };
  assert.doesNotThrow(() => validateSubmission(r, datas));
  assert.ok(has(r, 'positions invalid'));
  const q = good(); q.tasks[0].segments[0].play_events[0].cand_id = 'G1>G2:direct';
  assert.ok(has(q, 'play_events invalid'));
});

test('눌러 본 목적지 기록: 마지막이 도착점이어야 하고, 들른 곳은 안 되며, 저장 문서에 남음', () => {
  const a = good(); a.tasks[0].segments[0].goal_events.reverse();   // 마지막에 누른 곳이 도착점(G1)이 아님
  assert.ok(has(a, 'goal events'));
  const b = good(); b.tasks[0].segments[1].goal_events.unshift({ to: 'G1', t: T + 3600 });   // 이미 들른 G1
  assert.ok(has(b, 'goal events'));
  const c = good(); delete c.tasks[1].segments[1].goal_events;
  assert.ok(has(c, 'goal events'));
  assert.deepEqual(pickSubmission(good()).tasks[0].segments[0].goal_events, [{ to: 'G2', t: T - 1500 }, { to: 'G1', t: T - 500 }]);
});

test('카드 묶음 버전: 보여 준 카드가 고른 묶음과 다르거나 없는 버전이면 거부', () => {
  const p = good(); p.tasks[0].segments[0].set_index = 1;   // 1번 묶음은 direct·under 인데 direct·over 를 보여 줌
  assert.ok(has(p, 'does not match candidate set'));
  const q = good(); q.tasks[1].segments[1].set_index = 5;
  assert.ok(has(q, 'set_index invalid'));
  assert.equal(pickSubmission(good()).tasks[0].segments[0].set_index, 0);
});

test('동의, 작업·연습 데이터 해시, 모집 경로, 화면 크기를 검사하고 저장 문서에 남김', () => {
  assert.ok(validateSubmission({ ...good(), consent: false }, datas).includes('consent missing'));
  const h = good(); h.tasks[1].data_hash = 'other';
  assert.ok(has(h, 'task 1 data_version does not match server data'));
  const ph = good(); ph.practice.data_hash = 'other';
  assert.ok(has(ph, 'practice data_version does not match'));
  assert.ok(validateSubmission({ ...good(), src: 'bad src!' }, datas).includes('is_test/is_pilot/src invalid'));
  assert.ok(validateSubmission({ ...good(), src: '01012345678' }, datas).includes('is_test/is_pilot/src invalid'));   // 목록에 없는 값은 받지 않음
  assert.ok(validateSubmission({ ...good(), src: 'pilot' }, datas).includes('is_test/is_pilot/src invalid'));   // pilot 이면 is_pilot 도 true
  assert.deepEqual(validateSubmission({ ...good(), src: 'pilot', is_pilot: true }, datas), []);
  assert.ok(validateSubmission({ ...good(), viewport: { w: 390, h: 844 } }, datas).includes('viewport invalid'));
  const d = pickSubmission(good());
  assert.deepEqual([d.practice.data_hash, d.src, d.is_pilot, d.viewport.w], ['h-shelf', 'class', false, 390]);
});

test('작업 순서 배정: 서버 행 번호와 순서가 맞아야 하고, 작업 순서는 배정을 따라야 하며, 화면 배정은 행 번호가 없음', () => {
  const ba = good(); ba.assignment = { source: 'server', row: 3, order: 'BA', tasks: [TA, TB] }; ba.task_order = [TB, TA];
  ba.tasks = [taskRec(TB, 0, T), taskRec(TA, 1, T + 12000)];
  assert.deepEqual(validateSubmission(ba, datas), []);   // 3행 → BA
  const wrongRow = good(); wrongRow.assignment.row = 3;   // 3행은 BA 인데 AB 라고 함
  assert.ok(validateSubmission(wrongRow, datas).includes('assignment invalid'));
  const notFollow = good(); notFollow.task_order = [TB, TA];
  assert.ok(validateSubmission(notFollow, datas).includes('task_order does not follow assignment'));
  const fb = good(); fb.assignment = { source: 'fallback', row: null, order: 'AB', tasks: [TA, TB] };
  assert.deepEqual(validateSubmission(fb, datas), []);
  const fbRow = good(); fbRow.assignment = { source: 'fallback', row: 7, order: 'AB', tasks: [TA, TB] };
  assert.ok(validateSubmission(fbRow, datas).includes('assignment invalid'));
  const pos = good(); pos.tasks[1].position = 0;
  assert.ok(has(pos, 'task 1 does not follow task_order'));
  assert.deepEqual(orderTasks([TA, TB], 'BA'), [TB, TA]);
  assert.deepEqual(orderTasks(['shelf'], 'BA'), ['shelf']);
});

test('본 실험 응답은 STUDY_TASKS 만, 시험 응답(is_test)은 등록된 다른 작업도 됨, 모르는 작업은 거부', () => {
  const p = good(); p.assignment.tasks = ['shelf']; p.task_order = ['shelf']; p.tasks = [taskRec('shelf', 0, T)]; p.survey.path_reason = 'clearance_cm';
  Object.assign(p, withTimes(p));   // 작업이 하나로 줄었으니 문항별 시간도 그 화면들로
  assert.ok(validateSubmission(p, datas).includes('assignment must use the study tasks unless is_test'));
  assert.deepEqual(validateSubmission({ ...p, is_test: true }, datas), []);
  const u = { ...p, is_test: true, task_order: ['nope'], assignment: { ...p.assignment, tasks: ['nope'] } };
  assert.ok(validateSubmission(u, datas).includes('task_order invalid'));
  const proto = { ...p, is_test: true, task_order: ['__proto__'], assignment: { ...p.assignment, tasks: ['__proto__'] } };   // 객체 기본 속성 이름도 모르는 작업
  assert.ok(validateSubmission(proto, datas).includes('task_order invalid'));
});

test('작업 소개 시각: 확인이 소개보다 앞서거나 끝까지 봤는지가 없으면 거부', () => {
  const p = good(); p.tasks[0].t_intro_ack = p.tasks[0].t_intro_shown - 1;
  assert.ok(has(p, 'task 0 intro invalid'));
  const q = good(); delete q.tasks[1].intro_played_full;
  assert.ok(has(q, 'task 1 intro invalid'));
});

test('설문: 답하지 않음(null)은 받고, 빈칸과 범위 밖은 거부. 경로 이유는 참가자가 본 카드 숫자 key 나 정한 값만', () => {
  const p = good(); p.survey.clarity = null; p.survey.path_reason = '답하지 않음';
  assert.deepEqual(validateSubmission(p, datas), []);
  const q = good(); q.survey.frustration = undefined;
  assert.ok(has(q, 'frustration'));
  const r = good(); r.survey.look_at = '아무거나';
  assert.ok(validateSubmission(r, datas).includes('survey.look_at invalid'));
  for (const k of ['time_s', 'approach_cms', 'tilt_deg']) assert.deepEqual(validateSubmission({ ...good(), survey: { ...good().survey, path_reason: k } }, datas), [], k);
  assert.ok(validateSubmission({ ...good(), survey: { ...good().survey, path_reason: 'clearance_cm' } }, datas).includes('survey.path_reason invalid'));   // 이 참가자의 작업에는 없는 숫자(연습에만 있음)
  assert.ok(validateSubmission({ ...good(), survey: { ...good().survey, path_reason: '이동 시간' } }, datas).includes('survey.path_reason invalid'));   // 0.7 의 한국어 값은 이제 받지 않음
  assert.equal(pickSubmission(good()).survey.security, null);
});

test('확인 문제: 숫자를 보여 준 조건에서는 필수, 연습 카드의 세 숫자 모두 답하고 설문 뒤에 나와야 하며, 저장 문서에 남음', () => {
  const p = good(); delete p.practice.check;
  assert.ok(validateSubmission(p, datas).includes('practice check invalid'));
  assert.deepEqual(pickSubmission(good()).practice.check,
    { time_s: 'A', time_s_ok: true, motion_cm: 'A', motion_cm_ok: false, clearance_cm: 'unknown', clearance_cm_ok: false, t_shown: T + 31000, t_answer: T + 35000 });
  const m = good(); delete m.practice.check.motion_cm;   // 세 숫자 중 하나를 빠뜨림
  assert.ok(validateSubmission(m, datas).includes('practice check invalid'));
  const x = good(); x.practice.check.person_cm = 'A';   // 연습 카드에 없는 숫자
  assert.ok(validateSubmission(x, datas).includes('practice check invalid'));
  const o = good(); o.practice.check.motion_cm_ok = true;   // A 는 더 많이 움직이는데 정답 표시
  assert.ok(validateSubmission(o, datas).includes('practice check invalid'));
  const b = good(); b.practice.check.t_shown = T + 29000;   // 설문을 내기 전에 나온 확인 문제
  assert.ok(validateSubmission(b, datas).includes('practice check invalid'));
  const q = good(); q.practice.check.time_s = 'E';   // 보여 주지 않은 이름
  assert.ok(validateSubmission(q, datas).includes('practice check invalid'));
  const r = good(); r.practice.check.clearance_cm_ok = true;   // unknown 인데 정답 표시
  assert.ok(validateSubmission(r, datas).includes('practice check invalid'));
  const h = good(); h.condition = 'numbers_hidden';   // 숨김 조건에는 확인 문제가 없어야 함
  assert.ok(validateSubmission(h, datas).includes('practice check invalid'));
  const r2 = good(); r2.practice.check.t_answer = T + 30500;   // 화면이 뜨기 전에 답함
  assert.ok(validateSubmission(r2, datas).includes('practice check invalid'));
  const mp = structuredClone(datas); delete mp.shelf.practice.cards[0].motion_cm;   // 카드 숫자가 없어 정답을 다시 계산할 수 없음
  assert.ok(validateSubmission(good(), mp).includes('practice check invalid'));
});

test('재생 기록에 끝까지 봤는지(full)가 없으면 거부', () => {
  const p = good(); delete p.tasks[0].segments[0].play_events[0].full;
  assert.ok(has(p, 'play_events invalid'));
});

test('목적지 확정 시각이 목적지 화면보다 앞서면 거부', () => {
  const p = good(); p.tasks[0].segments[0].t_goal_commit = T - 3000;
  assert.ok(has(p, 'goal events'));
});

// deliver(tasks/index.mjs): 물건 G1, G2 를 하나씩 집어 H 로 가져간다. 참가자는 물건 순서만 고르고, 구간은 출발→G1, G1→H, H→G2, G2→H
function deliverData(id, metrics) {
  const d = taskData(id, metrics), ids = ['start', 'G1', 'G2', 'H'];
  d.goals = [{ id: 'G1' }, { id: 'G2' }, { id: 'H' }]; d.deliver = 'H';
  for (const a of ids) for (const b of ids.slice(1)) if (a !== b) d.segments[`${a}>${b}`] = entry(`${a}>${b}`, ['direct', 'over', 'under']);
  return d;
}
const leg = (index, from, to, t, picked) => ({ index, from, to, goal_view_changes: 0, goal_hidden_ms: 0,
  ...(picked ? { t_goal_shown: t - 900, t_goal_commit: t - 100, goal_events: [{ to, t: t - 200 }] } : { t_goal_shown: t - 50, t_goal_commit: t - 50, goal_events: [] }),
  ...choice(`${from}>${to}:direct`, `${from}>${to}:over`, `${from}>${to}:direct`, t) });
const dDatas = { ...datas, [TB]: deliverData(TB, datas[TB].metrics) };
const legs4 = (t0) => [leg(0, 'start', 'G1', t0, true), leg(1, 'G1', 'H', t0 + 3200), leg(2, 'H', 'G2', t0 + 6400, true), leg(3, 'G2', 'H', t0 + 9600)];
function deliverCase(segs = legs4, order = ['G1', 'G2']) {
  const p = good();
  p.tasks[1] = { ...p.tasks[1], order, segments: segs(T + 12000) };
  return withTimes(p);
}
const dHas = (p, s) => validateSubmission(p, dDatas).some((m) => m.includes(s));

test('deliver 작업: 물건마다 deliver 로 가는 구간이 이어지면 통과하고, 그 구간은 목적지 정하기 기록 없이 저장', () => {
  const p = deliverCase();
  assert.deepEqual(validateSubmission(p, dDatas), []);
  const d = pickSubmission(p).tasks[1];
  assert.deepEqual(d.order, ['G1', 'G2']);
  assert.deepEqual(d.segments.map((s) => `${s.from}>${s.to}`), ['start>G1', 'G1>H', 'H>G2', 'G2>H']);
  assert.deepEqual(d.segments[1].goal_events, []);
});

test('deliver 작업: deliver 를 고른 순서, deliver 구간을 건너뛴 구간, deliver 구간의 목적지 기록은 거부', () => {
  assert.ok(dHas(deliverCase(legs4, ['G1', 'H']), 'order must visit every goal once'));
  assert.ok(dHas(deliverCase((t0) => [leg(0, 'start', 'G1', t0, true), leg(1, 'G1', 'G2', t0 + 3200, true)]), 'segments must match order'));
  const p = deliverCase(); p.tasks[1].segments[1].goal_events = [{ to: 'H', t: p.tasks[1].segments[1].t_goal_shown }];
  assert.ok(dHas(p, 'task 1 segment 1 goal events invalid'));
  const q = deliverCase(); q.tasks[1].segments[2].goal_events = [{ to: 'H', t: q.tasks[1].segments[2].t_goal_shown + 1 }, { to: 'G2', t: q.tasks[1].segments[2].t_goal_commit - 1 }];
  assert.ok(dHas(q, 'task 1 segment 2 goal events invalid'));   // 물건을 고르는 화면에서 deliver 를 누른 기록은 남을 수 없음(화면이 막음)
  const r = deliverCase(); r.tasks[1].segments[3].t_goal_commit += 1;
  assert.ok(dHas(r, 'task 1 segment 3 goal events invalid'));   // 고르는 화면이 없으므로 두 시각이 같아야 함
});

// 1.4 로컬 재설계: 목적지마다 출발점에서 따로 가는 작업(구간 데이터가 'start>' 만). C4 처럼 목적지를 모두 들르면 순서가 정해져 있고(정의 순서)
// 목적지 정하기 화면이 없다(goal_events 가 비고 시각 둘이 같음). C1 처럼 goalChoiceCount 가 있으면 그 수만큼 고른다(정하기 화면 있음)
function independentData(id, metrics) {
  const d = taskData(id, metrics); d.segments = {};
  for (const b of ['G1', 'G2']) d.segments[`start>${b}`] = entry(`start>${b}`, ['direct', 'over', 'under']);
  return d;
}
const iDatas = { ...datas, [TB]: independentData(TB, datas[TB].metrics) };
const fixedLeg = (i, to, t0) => ({ index: i, from: 'start', to, t_goal_shown: t0 - 100, t_goal_commit: t0 - 100, goal_view_changes: 0, goal_hidden_ms: 0, goal_events: [],
  ...choice(`start>${to}:direct`, `start>${to}:over`, `start>${to}:over`, t0) });
function fixedCase(order = ['G1', 'G2']) {
  const p = good(), t0 = T + 12000;
  p.tasks[1].order = order; p.tasks[1].segments = order.map((to, i) => fixedLeg(i, to, t0 + i * 4000));
  return withTimes(p);
}
test('출발점에서 따로 가는 작업(C4): 정해진 순서로 구간마다 출발점에서 가고, 목적지 정하기 기록 없이 통과', () => {
  assert.deepEqual(validateSubmission(fixedCase(), iDatas), []);
  assert.ok(!fixedCase().item_times.some((x) => x.item.startsWith('task2_goal_')));
});
test('출발점에서 따로 가는 작업(C4): 순서를 바꾸거나, 앞 목적지에서 출발하거나, 정하기 기록이 있으면 거부', () => {
  const iHas = (p, s) => validateSubmission(p, iDatas).some((m) => m.includes(s));
  assert.ok(iHas(fixedCase(['G2', 'G1']), 'order must visit every goal once'));
  const p = fixedCase(); p.tasks[1].segments[1].from = 'G1';
  assert.ok(iHas(p, 'task 1 segment 1 endpoints do not follow order'));
  const q = fixedCase(); q.tasks[1].segments[0].goal_events = [{ to: 'G1', t: q.tasks[1].segments[0].t_goal_shown }];
  assert.ok(iHas(q, 'task 1 segment 0 goal events invalid'));
});
test('출발점에서 따로 가는 작업 중 goalChoiceCount 가 있는 작업(C1): 한 곳을 골라 출발점에서 가고, 정하기 기록이 필요', () => {
  const d = { ...iDatas, [TB]: { ...iDatas[TB], goalChoiceCount: 1 } };
  const p = good(), t0 = T + 12000;
  p.tasks[1].order = ['G2'];
  p.tasks[1].segments = [{ ...fixedLeg(0, 'G2', t0), t_goal_commit: t0 - 50, goal_events: [{ to: 'G1', t: t0 - 90 }, { to: 'G2', t: t0 - 60 }] }];
  assert.deepEqual(validateSubmission(withTimes(p), d), []);
  p.tasks[1].segments[0].goal_events = [];
  assert.ok(validateSubmission(withTimes(p), d).some((m) => m.includes('goal events invalid')));
});
