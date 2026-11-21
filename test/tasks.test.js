import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TASKS, loadTask } from '../tasks/index.mjs';
import { METRICS, metricMeta } from '../lib/metrics.js';
import { PRACTICE_TASK, LANGS } from '../lib/config.js';
import { VERSION, MARGIN, specHash } from '../scripts/make_paths.mjs';

// 작업 추가 규칙(tasks/index.mjs 맨 위)을 검사한다. 작업을 하나 더하면 이 파일이 그 작업도 함께 본다.
const DIR = new URL('../public/data/tasks/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8'));
const dataOf = (id) => JSON.parse(readFileSync(new URL(index.tasks.find((t) => t.id === id).file, DIR), 'utf8'));
const ids = Object.keys(TASKS);
const isVec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const isUnit = (v) => isVec(v) && Math.abs(Math.hypot(...v) - 1) < 1e-3;
const isText = (o) => LANGS.every((l) => typeof o?.[l] === 'string' && o[l].length > 0);
const TEXT_KEYS = ['note', 'ask', 'best', 'bar', 'type', 'line', 'title', 'about'];

test('등록된 작업마다 데이터 파일이 있고 작업 목록(index.json)과 같음, 연습 작업이 있음', () => {
  assert.ok(ids.includes(PRACTICE_TASK));
  assert.deepEqual(index.tasks.map((t) => t.id), [...ids].sort());
  for (const t of index.tasks) {
    const d = dataOf(t.id);
    assert.deepEqual([d.id, d.version, d.hash], [t.id, t.version, t.hash], t.id);
    assert.equal(t.file, `${t.id}.json`);
  }
});

for (const id of ids) {
  test(`[${id}] 작업 정의가 규칙을 따름`, async () => {
    const { spec, metrics } = await loadTask(id);
    assert.equal(spec.id, id);
    assert.match(id, /^[A-Za-z0-9_-]{1,32}$/);
    assert.ok(isText(spec.name) && isText(spec.intro), 'name/intro');
    assert.equal(spec.robot, 'm0609');
    assert.ok(Array.isArray(spec.base?.surface) && spec.base.surface.length === 2 && spec.base.surface.every((v) => v > 0), 'base.surface');
    // 툴
    const { tcp, shapes, spheres } = spec.tool;
    assert.ok(tcp > 0 && Array.isArray(shapes) && shapes.length > 0 && Array.isArray(spheres) && spheres.length > 0, 'tool');
    assert.ok(spheres.every((s) => s.length === 4 && s.every(Number.isFinite) && s[3] > 0), 'tool spheres');
    for (const sh of shapes) assert.ok(['cylinder', 'box', 'sphere'].includes(sh.type), sh.type);
    // 장애물, 사람
    assert.ok(spec.obstacles.rods.every((o) => isVec(o.a) && isVec(o.b) && o.r > 0 && typeof o.kind === 'string'), 'rods');
    assert.ok(spec.obstacles.boxes.every((b) => isVec(b.min) && isVec(b.max) && b.min.every((v, i) => v < b.max[i]) && typeof b.kind === 'string'), 'boxes');
    assert.ok(Array.isArray(spec.people) && spec.people.every((h) => h.parts.length > 0 && h.parts.every((o) => o.r > 0 && (o.c ? isVec(o.c) : isVec(o.a) && isVec(o.b)))), 'people');
    // 출발, 목적지(정확히 5곳), 연습
    assert.ok(isVec(spec.start.pos) && isUnit(spec.start.dir), 'start');
    // 목적지 수: E1 보급 3곳, C1 건넬 곳 4곳(A~D), C4 약 접시·컵 받침 2곳(1.4 로컬 재설계에서 손 건네기를 뺌), 나머지 5곳
    assert.equal(spec.goals.length, { E1: 3, C1: 4, C4: 2 }[id] ?? 5, `${id} destination count`);
    const gids = spec.goals.map((g) => g.id);
    assert.equal(new Set(gids).size, spec.goals.length);
    assert.ok(gids.every((g) => typeof g === 'string' && !['start', 'practice', 'practice-from', 'practice-to'].includes(g) && !g.includes('>') && !g.includes(':')), 'goal ids');
    for (const g of spec.goals) assert.ok(isVec(g.pos) && isUnit(g.dir) && (g.approach ?? 0) >= 0 && isText(g.name), g.id);   // approach 없음 = 0(scripts/make_paths.mjs g.approach || 0)
    for (const l of LANGS) assert.equal(new Set(spec.goals.map((g) => g.name[l])).size, spec.goals.length, `goal names (${l}) must differ`);
    assert.ok(spec.goals.every((g) => !/^[A-E]$/.test(g.name.en)), 'English goal names must not look like card labels A-E');
    if (spec.deliver !== undefined) assert.ok(gids.includes(spec.deliver), 'deliver must be a goal id');   // 물건마다 가져갈 목적지(선택)
    if (id === PRACTICE_TASK) assert.ok(isVec(spec.practice.from.pos) && isUnit(spec.practice.from.dir) && isVec(spec.practice.to.pos) && isUnit(spec.practice.to.dir));
    else assert.equal(spec.practice, PRACTICE_TASK);
    // 지표: 정확히 3개, 첫째는 이동 시간, 라이브러리나 이 작업 metrics.mjs 에 있는 것
    assert.equal(spec.metrics.length, 3);
    assert.equal(spec.metrics[0], 'time_s');
    assert.equal(new Set(spec.metrics).size, 3);
    for (const k of Object.keys(metrics)) assert.ok(!METRICS[k], `${k} duplicates a library metric`);
    for (const k of spec.metrics) assert.ok(METRICS[k] || metrics[k], `unknown metric ${k}`);
    if (spec.metrics.some((k) => ['person_cm', 'approach_cms'].includes(k))) assert.ok(spec.people.length > 0, 'person metrics need people');
    // 소개 구간, 카메라
    if(id==='E1')assert.equal(spec.demo,null);else assert.ok(Array.isArray(spec.demo) && spec.demo.length === 2 && ['start', ...gids].includes(spec.demo[0]) && gids.includes(spec.demo[1]) && spec.demo[0] !== spec.demo[1], 'demo');
    for (const v of ['back', 'top', 'side']) assert.ok(isVec(spec.views[v]?.pos) && isVec(spec.views[v]?.target), `views.${v}`);
  });

  // 화면에 그린 툴이 충돌 구 밖으로 MARGIN(1.5cm) 넘게 나오면, 경로 계산이 지킨 여유보다 화면의 툴이 장애물에 더 가까워 보인다
  test(`[${id}] 툴 도형 겉면이 충돌 구에서 MARGIN 안`, async () => {
    const { spec } = await loadTask(id), S = spec.tool.spheres;
    const outside = (p) => Math.min(...S.map((s) => Math.hypot(p[0] - s[0], p[1] - s[1], p[2] - s[2]) - s[3]));
    const pts = [];
    for (const sh of spec.tool.shapes) {
      if (sh.type === 'cylinder') {
        for (let i = 0; i <= 20; i++) for (let k = 0; k < 16; k++) {
          const f = i / 20, z = sh.z0 + (sh.z1 - sh.z0) * f, r = sh.r + ((sh.r1 ?? sh.r) - sh.r) * f, a = (2 * Math.PI * k) / 16;
          pts.push([r * Math.cos(a), r * Math.sin(a), z]);
          for (const rr of [0, 0.5]) pts.push([rr * r * Math.cos(a), rr * r * Math.sin(a), i === 0 ? sh.z0 : sh.z1]);   // 양 끝 면
        }
      } else if (sh.type === 'box') {
        for (let ax = 0; ax < 3; ax++) for (const side of [-0.5, 0.5]) for (let u = 0; u <= 6; u++) for (let v = 0; v <= 6; v++) {
          const p = [0, 0, 0], [b, c] = [0, 1, 2].filter((x) => x !== ax);
          p[ax] = side; p[b] = u / 6 - 0.5; p[c] = v / 6 - 0.5;
          pts.push(p.map((x, j) => sh.at[j] + x * sh.size[j]));
        }
      } else {
        for (let k = 0; k < 64; k++) {   // 피보나치 구면 점
          const z = 1 - (2 * k + 1) / 64, r = Math.sqrt(1 - z * z), a = k * Math.PI * (3 - Math.sqrt(5));
          pts.push([sh.at[0] + sh.r * r * Math.cos(a), sh.at[1] + sh.r * r * Math.sin(a), sh.at[2] + sh.r * z]);
        }
      }
    }
    const worst = Math.max(...pts.map(outside));
    assert.ok(worst <= MARGIN, `tool surface ${(worst * 100).toFixed(1)} cm outside its collision spheres`);
  });

  test(`[${id}] 데이터 파일이 지금 작업 정의와 경로 계산판으로 만든 것(spec_hash, version)`, async () => {
    const d = dataOf(id);
    assert.equal(d.version, VERSION, 'regenerate: node scripts/make_paths.mjs --task ' + id);
    assert.equal(d.spec_hash, await specHash(id), 'tasks/' + id + ' changed after the data file was made; regenerate it');
  });
}

test('작업 전용 지표도 라이브러리와 같은 모양이고, 같은 key 의 지표 정보는 모든 데이터 파일에서 같음', async () => {
  for (const id of ids) {
    const { metrics } = await loadTask(id);
    for (const [k, m] of Object.entries(metrics)) {
      assert.equal(m.key, k);
      assert.ok(k.startsWith(`${id}_`), `task metric ${k} must start with '${id}_'`);
      assert.ok(isText(m.label) && isText(m.unit) && ['asc', 'desc'].includes(m.better) && Number.isInteger(m.decimals) && m.minDiff > 0 && ['sum', 'min', 'max'].includes(m.total) && typeof m.compute === 'function', k);
      for (const l of LANGS) for (const t of TEXT_KEYS) assert.ok(t in (m.text?.[l] ?? {}), `${k}.text.${l}.${t}`);
    }
  }
  const seen = {};
  for (const t of index.tasks) for (const m of dataOf(t.id).metrics) {
    if (seen[m.key]) assert.deepEqual(m, seen[m.key], `${m.key} differs in ${t.id}`);
    else seen[m.key] = m;
    if (METRICS[m.key]) assert.deepEqual(m, metricMeta(METRICS[m.key]), `${m.key} in ${t.id} is stale`);
  }
});
