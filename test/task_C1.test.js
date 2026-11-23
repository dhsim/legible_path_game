import { test } from 'node:test';
import assert from 'node:assert/strict';
import metrics from '../tasks/C1/metrics.mjs';
import { METRICS } from '../lib/metrics.js';
import scene, { D, HAND_X, BODY, SHOULDERS, REACH, GRASP_Z, TOOL, HANDOVER_ARC } from '../tasks/C1/scene.mjs';
import { readFileSync } from 'node:fs';
import { MARGIN, useTask, measure, tipCurve } from '../scripts/make_paths.mjs';
import { shownValue } from '../lib/metrics.js';
import {timeProfile} from '../lib/timing.js';
import {toolTip,linkFrames} from '../lib/robot.js';
test('Tabletop placement ends with a horizontal knife just above the desk',()=>{
  const d=JSON.parse(readFileSync(new URL('../public/data/tasks/C1.json',import.meta.url),'utf8'));
  assert.equal(d.cards,2);assert.equal(d.tool.path_tcp,.163);
  const axis=q=>{const f=linkFrames(q)[6];return [f[0],f[4],f[8]];};
  assert.ok(axis(d.start.q)[0]>.999);
  for(const g of d.goals){
    const e=d.segments['start>'+g.id];assert.equal(e.cards.length,2);
    const fast=e.cards.find(c=>c.design_role==='direct-fast'),side=e.cards.find(c=>c.design_role==='lateral-horizontal');
    assert.ok(fast.time_s<side.time_s);assert.ok(fast.C1_tip_approach_cms>side.C1_tip_approach_cms);
    const point=q=>toolTip(q,d.tool.path_tcp),A=point(fast.q[0]),B=point(fast.q.at(-1));
    const lineError=(p,a,b)=>{const v=b.map((x,k)=>x-a[k]),w=p.map((x,k)=>x-a[k]),u=w.reduce((s,x,k)=>s+x*v[k],0)/v.reduce((s,x)=>s+x*x,0);return Math.hypot(...w.map((x,k)=>x-u*v[k]));};
    for(const q of fast.q)assert.ok(lineError(point(q),A,B)<.0004,'direct route is straight');
    const arrival=fast.route_shape.arrival_index,at=point(fast.q[arrival]);
    assert.equal(fast.route_shape.kind,'straight-then-wrist-turn');
    for(const q of fast.q.slice(0,arrival+1))assert.ok(axis(q)[0]>.999,'no wrist turn before arrival');
    for(const q of fast.q.slice(arrival))assert.ok(Math.hypot(...point(q).map((v,k)=>v-at[k]))<.0004,'wrist turns in place');
    assert.ok(axis(fast.q.at(-1))[0]<-.999,'handle faces person after arrival');
    const join=side.route_shape.join_index,M=point(side.q[join]),E=point(side.q.at(-1));
    assert.ok(Math.abs(M[1]+.05)>=.34-.0002,'outer point is well outside A/D');
    assert.ok(Math.abs(M[2]-.012)<.0002);
    for(const q of side.q.slice(join)){const p=point(q);assert.ok(Math.abs(p[2]-.012)<.0002,'last leg stays level');assert.ok(lineError(p,M,E)<.0004,'last leg is straight');}
    for(const c of e.cards){
      assert.deepEqual(c.q[0],d.start.q);
      const end=toolTip(c.q.at(-1),d.tool.path_tcp),f=linkFrames(c.q.at(-1))[6];
      assert.ok(Math.hypot(...end.map((v,i)=>v-g.pos[i]))<.0005);
      assert.ok(Math.abs(end[2]-.012)<.0002);
      assert.ok(Math.abs(axis(c.q.at(-1))[2])<.0002);
      assert.ok(f[10]<-.999,'gripper points down while knife stays horizontal');
      // A 21 mm handle at z=12 mm has 1.5 mm of visible tabletop clearance.
      assert.ok(end[2]-.0105>=0&&end[2]-.0105<.002);
      assert.equal(c.time_s,c.playback_duration_s);
      for(const q of c.q)assert.ok(Math.abs(axis(q)[2])<.001);
    }
  }
});
// 작업 C1 의 지표 계산과 장면 치수 규칙을 손으로 셀 수 있는 값으로 검사한다
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
const ctx = (o) => ({ t: [], q: [], tip: [], axis: [], moving: [0, 0], sweep: [], spheres: () => [], personPoint: () => null, ...o });
test('네 도착점마다 유효한 경로 묶음이 있고 지배적인 카드는 없다',()=>{
  const d=JSON.parse(readFileSync(new URL('../public/data/tasks/C1.json',import.meta.url),'utf8'));
  assert.deepEqual(d.goals.map(g=>g.name.ko),['가','나','다','라']);assert.deepEqual(d.goals.map(g=>g.name.en),['a','b','c','d']);assert.equal(d.goalChoiceCount,1);
  useTask(scene,metrics);
  for(const goal of d.goals){
    const entry=d.segments[`start>${goal.id}`];assert.ok(entry,goal.id);
    for(const set of entry.sets){assert.ok(set.length>=2&&set.length<=3);const cards=set.map(id=>entry.cards.find(c=>c.id===id));
      for(const a of cards)for(const b of cards)if(a!==b){
        const dominate=d.metrics.every(m=>m.better==='asc'?a[m.key]<=b[m.key]:a[m.key]>=b[m.key])&&d.metrics.some(m=>a[m.key]!==b[m.key]);
        assert.equal(dominate,false,`${a.id} dominates ${b.id}`);
      }
    }
    for(const c of entry.cards){
      const m=measure(c.q,c.common,{preserve:true,denseTimes:c.playback_dense_t});assert.ok(m,`${c.id} collision`);
      const scale=c.playback_duration_s?c.playback_duration_s/m.t.at(-1):1;
      const values={...m.values,...(c.playback_duration_s?{time_s:c.playback_duration_s,C1_tip_approach_cms:m.values.C1_tip_approach_cms/scale}:{})};
      for(const metric of d.metrics)assert.ok(Math.abs(shownValue(metric,values[metric.key])-c[metric.key])<=10**-metric.decimals+1e-9,`${c.id} ${metric.key} playback mismatch`);
    }
  }
});

test('C1_blade_cm: 옮기는 동안 칼끝과 사람 겉면 최소 거리(cm), 옮기기 밖은 뺌', () => {
  const personPoint = (p) => [1, p[1], p[2]];   // x = 1 인 벽
  const tip = [[0.95, 0, 0], [0.7, 0, 0], [0.8, 0, 0], [0.6, 0, 0]];
  assert.ok(near(metrics.C1_blade_cm.compute(ctx({ tip, moving: [1, 3], personPoint })), 20));   // 0번(5cm)은 공통 구간
});

test('C1_tip_approach_cms: 칼끝이 가장 가까운 사람 쪽으로 다가가는 속도의 최댓값(cm/s), 멀어지면 0, 옮기기 밖은 뺌', () => {
  const personPoint = (p) => [1, p[1], p[2]];   // x = 1 인 벽
  const t = [0, 1, 2, 3], tip = [[0.5, 0, 0], [0.6, 0, 0], [0.4, 0, 0], [0.7, 0, 0]];   // 다가감 10cm/s, 멀어짐, 다가감 30cm/s
  assert.ok(near(metrics.C1_tip_approach_cms.compute(ctx({ t, tip, moving: [0, 3], personPoint })), 30));
  assert.ok(near(metrics.C1_tip_approach_cms.compute(ctx({ t, tip, moving: [0, 2], personPoint })), 10));   // 마지막 30cm/s 는 옮기기 밖
  assert.ok(near(metrics.C1_tip_approach_cms.compute(ctx({ t, tip, moving: [0, 3], personPoint })), METRICS.approach_cms.compute(ctx({ t, tip, moving: [0, 3], personPoint }))));
});

test('장면: 작은 반원에 가~라(a~d) 네 지점을 같은 간격으로 배치한다', () => {
  assert.equal(scene.goals.length,4);
  assert.equal(HANDOVER_ARC.radius,.08);
  const {center,radius}=HANDOVER_ARC;
  const angles=scene.goals.map(g=>Math.atan2(g.pos[1]-center[1],center[0]-g.pos[0]));
  for(let i=1;i<angles.length;i++)assert.ok(near(angles[i]-angles[i-1],Math.PI/3));
  assert.ok(near(angles.at(-1)-angles[0],Math.PI));
  for (const g of scene.goals) {
    assert.ok(near(Math.hypot(g.pos[0]-center[0],g.pos[1]-center[1]),radius),g.id);
    const grasp = [g.pos[0], g.pos[1], GRASP_Z];
    // 최대 12cm 상체 전진을 허용한 설계 범위이며 검증된 인체공학 기준이 아니다.
    const forwardLean=g.pos[0]<.32?.12:0;
    assert.ok(g.pos[2] >= 0 && g.pos[2] < .015, 'destination lies just above tabletop');
    assert.ok(Math.abs(g.pos[0])+.16<scene.base.surface[0]/2 && Math.abs(g.pos[1])+.02<scene.base.surface[1]/2);
  }
});

test('장면: D 는 손 앞 건네는 곳의 칼날 구가 손끝과 MARGIN 이상 떨어지는 가장 작은 5cm 단위', () => {
  const rF = BODY.forearmCirc / (2 * Math.PI), rBlade = Math.max(...TOOL.spheres.slice(-6).map((s) => s[3]));
  const dMin = 2 * (BODY.forearmHand - 2 * rF + rF + rBlade + MARGIN);   // D/2 − (손끝 캡슐 끝 중심까지) − rF − rBlade ≥ MARGIN
  assert.ok(D >= dMin && D - 0.05 < dMin, `D ${D}, minimum ${dMin.toFixed(3)}`);
});

// 저장된 카드 숫자가 지금 지표 정의로 잰 값인지: 저장된 경로를 다시 재서 대조한다(한 묶음, 약 5초). 저장된 관절은 소수 4자리로 반올림돼 있고
// 다시 잴 때 점 줄이기를 한 번 더 하므로 보이는 자리 한 칸까지 차이를 허용한다(측정: 117장 중 115장 같음, 2장은 한 칸 차이)
test('C1.json: 저장된 경로를 다시 재면 카드의 세 숫자와 보이는 자리 한 칸 안에서 같음', () => {
  const d = JSON.parse(readFileSync(new URL('../public/data/tasks/C1.json', import.meta.url), 'utf8')), g = d.segments['start>G3'];
  useTask(scene, metrics);
  for (const id of g.sets[0]) {
    const c = g.cards.find((x) => x.id === id), m = measure(c.q, c.common,{preserve:true,denseTimes:c.playback_dense_t});
    const scale=c.playback_duration_s?c.playback_duration_s/m.t.at(-1):1;
    const values={...m.values,...(c.playback_duration_s?{time_s:c.playback_duration_s,C1_tip_approach_cms:m.values.C1_tip_approach_cms/scale}:{})};
    for (const mt of d.metrics) assert.ok(Math.abs(shownValue(mt, values[mt.key]) - c[mt.key]) <= 10 ** -mt.decimals + 1e-9, `${id} ${mt.key}: ${values[mt.key]} vs ${c[mt.key]}`);
  }
});
