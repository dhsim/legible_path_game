// three.js 장면: 작업 데이터 파일(public/data/tasks/<id>.json) 하나로 만든다. 작업대, 두산 M0609(공식 메시), 툴 도형, 장애물, 사람 모형, 목적지, 경로 후보 선.
// 장면 안의 좌표는 로봇 받침 기준(m, z 가 위). 루트 그룹을 돌려 three.js(y 가 위)에 맞춘다.
// 작업을 바꿀 때는 dispose() 로 그리기·이벤트·도형을 모두 정리하고 새로 만든다(로봇 메시는 한 번 내려받아 함께 씀).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { JOINTS, toolTip } from '../lib/robot.js';
import { timeProfile, poseAt } from '../lib/timing.js';

const MODEL_URL = '/models/m0609/m0609.glb';
let robotModel = null;   // 내려받은 GLB(장면마다 복제해 쓰고, 복제본의 도형·재질은 원본과 같은 것이라 dispose 하지 않음)
const loadRobot = () => (robotModel ??= new Promise((resolve, reject) => new GLTFLoader().load(MODEL_URL, resolve, undefined, reject)));
// 장애물 kind 별 색(데이터에 color 가 있으면 그 색). 없는 kind 는 회색
const KIND_COLORS = { post: '#c3cad2', beam: '#c3cad2', hanging: '#7a838e', crate: '#c8a26a' };
const OTHER_COLOR = '#9aa3ad', PERSON_COLOR = '#d8a47f', TOOL_COLOR = '#3a3f47';
const toThree = ([x, y, z]) => new THREE.Vector3(x, z, -y);   // 루트 그룹 회전과 같은 변환(카메라용)

// 로봇 팔 관절 계층. 관절 원점은 lib/robot.js 와 같은 값(테스트로 순기구학과 일치를 확인함)
export function buildArm() {
  const links = [new THREE.Group()], joints = [];
  for (const j of JOINTS) {
    const origin = new THREE.Group();
    origin.position.set(...j.xyz);
    origin.rotation.set(j.rpy[0], j.rpy[1], j.rpy[2], 'ZYX');   // URDF rpy: Rz(yaw)·Ry(pitch)·Rx(roll)
    const joint = new THREE.Group();
    origin.add(joint); links[links.length - 1].add(origin);
    joints.push(joint); links.push(joint);
  }
  return { links, setPose: (q) => q.forEach((v, i) => { joints[i].rotation.z = v; }) };
}

function label(text) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#222'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 32, 34);
  // 화면 크기 기준으로 일정하게 보이게(멀리 있어도 읽히게)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }));
  s.scale.set(0.055, 0.055, 1); s.renderOrder = 10;
  return s;
}
// a→b 를 잇는 봉(로봇 좌표). 충돌 계산과 같은 캡슐(양 끝이 반구) 모양
function rod(a, b, r, material) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = new THREE.Vector3().subVectors(B, A);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, d.length(), 4, 12), material);
  m.position.copy(A).addScaledVector(d, 0.5);
  if (d.lengthSq() > 0) m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
const mat = (color) => new THREE.MeshStandardMaterial({ color, metalness: 0.2, roughness: 0.6 });
// 툴 도형 하나(플랜지 좌표, z 가 툴 축). 모양은 tasks/index.mjs 맨 위
function toolShape(sh) {
  const m = mat(sh.color || TOOL_COLOR);
  if (sh.type === 'box') { const o = new THREE.Mesh(new THREE.BoxGeometry(...sh.size), m); o.position.set(...sh.at); return o; }
  if (sh.type === 'sphere') { const o = new THREE.Mesh(new THREE.SphereGeometry(sh.r, 16, 12), m); o.position.set(...sh.at); return o; }
  // cylinder: z0 에서 z1 까지, 반지름 r(z0 쪽) → r1(z1 쪽, 없으면 r)
  const o = new THREE.Mesh(new THREE.CylinderGeometry(sh.r1 ?? sh.r, sh.r, sh.z1 - sh.z0, 16), m);
  o.rotation.x = Math.PI / 2; o.position.z = (sh.z0 + sh.z1) / 2;   // three.js 원기둥은 y 축(+y 가 윗면) → 툴 축 z
  return o;
}

export function createScene(container, data, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e9edf2');
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 20);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false; controls.minDistance = 0.8; controls.maxDistance = 3.6; controls.maxPolarAngle = Math.PI * 0.49;
  // 화면을 끌어 시점을 바꾼 횟수 기록용: 누르기만 하고 카메라가 움직이지 않았으면 세지 않고, 한 번 끌면 한 번으로 센다
  const camAtStart = new THREE.Vector3();
  controls.addEventListener('start', () => camAtStart.copy(camera.position));
  controls.addEventListener('end', () => { if (camera.position.distanceTo(camAtStart) > 1e-3) opts.onViewChange?.(); });
  function setView(name) {
    const v = data.views[name] || data.views.back;
    camera.position.copy(toThree(v.pos)); controls.target.copy(toThree(v.target)); controls.update();
  }
  setView('back');
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7f70', 1.3));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(1, 2.5, 1.5); scene.add(sun);

  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;   // 로봇 z(위) → three.js y(위)
  scene.add(root);

  // 받침이 놓인 면(로봇 좌표 z=0 이 윗면)
  const [sx, sy] = data.base.surface;
  const desk = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 0.04), new THREE.MeshStandardMaterial({ color: '#d9b98c' }));
  desk.position.z = -0.02; root.add(desk);
  // 장애물(굵기와 크기는 충돌 계산 값 그대로)
  const colorOf = (o) => o.color || KIND_COLORS[o.kind] || OTHER_COLOR;
  for (const o of data.obstacles.rods) root.add(rod(o.a, o.b, o.r, mat(colorOf(o))));
  for (const b of data.obstacles.boxes) {
    const size = b.max.map((v, i) => v - b.min[i]);
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), mat(colorOf(b)));
    m.position.set(...b.min.map((v, i) => v + size[i] / 2)); root.add(m);
  }
  // 사람 모형: 충돌 계산과 같은 캡슐·구
  for (const h of data.people) for (const o of h.parts) {
    if (o.c) { const m = new THREE.Mesh(new THREE.SphereGeometry(o.r, 20, 16), mat(PERSON_COLOR)); m.position.set(...o.c); root.add(m); }
    else root.add(rod(o.a, o.b, o.r, mat(PERSON_COLOR)));
  }

  // 로봇 팔: 관절 계층을 먼저 만들고 메시는 내려받는 대로 붙인다
  const arm = buildArm();
  root.add(arm.links[0]);
  for (const sh of data.tool.shapes) arm.links[6].add(toolShape(sh));
  let disposed = false;
  loadRobot().then((gltf) => {
    if (disposed) return;
    const parts = [];
    gltf.scene.clone(true).traverse((o) => { if (o.isMesh) parts.push(o); });
    for (const o of parts) {
      const k = Number(/^link_(\d)/.exec(o.name)?.[1] ?? /link_(\d)/.exec(o.parent?.name || '')?.[1]);
      if (!(k >= 0 && k <= 6)) continue;
      o.removeFromParent(); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
      o.userData.shared = true;
      arm.links[k].add(o);
    }
  }, (e) => console.error('robot model failed to load', e));

  // 목적지: 점, 이름, 칸으로 들어가는 방향(모든 후보가 같은 진입 직선)
  const goalMeshes = new Map();
  for (const g of data.goals) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.022, 20, 16), new THREE.MeshStandardMaterial({ color: '#8a94a6' }));
    m.position.set(...g.pos); root.add(m);
    const back = g.pos.map((v, i) => v - g.dir[i] * 0.1);
    const lane = rod(back, g.pos, 0.004, new THREE.MeshBasicMaterial({ color: '#8a94a6' })); root.add(lane);
    const tag = label(g.label || g.id); tag.position.set(g.pos[0], g.pos[1], g.pos[2] + 0.07); root.add(tag);
    goalMeshes.set(g.id, { mesh: m, lane, tag, g });
  }
  function markOrder(order) {   // 이름은 그릴 때마다 g.label(화면 언어의 이름, main.js 가 넣음)에서 읽는다
    for (const [id, { mesh, lane, tag, g }] of goalMeshes) {
      const k = order.indexOf(id), color = k >= 0 ? '#f28c28' : '#8a94a6';
      mesh.material.color.set(color); lane.material.color.set(color);
      const fresh = label(k >= 0 ? String(k + 1) : g.label || g.id);
      tag.material.map.dispose(); tag.material.map = fresh.material.map; fresh.material.dispose();
    }
  }

  // 경로 선: 저장된 관절 경로를 따라가며 툴 끝 위치를 이어 그린다(재생과 같은 보간)
  const tipLine = (qs) => {
    const pts = [];
    for (let k = 1; k < qs.length; k++) for (let i = 0; i < 8; i++) pts.push(toolTip(qs[k - 1].map((v, j) => v + (qs[k][j] - v) * (i / 8)), data.tool.tcp));
    pts.push(toolTip(qs[qs.length - 1], data.tool.tcp));
    return pts.map((p) => new THREE.Vector3(...p));
  };
  let lines = [];
  function showCandidates(cands) {   // cands: [{id, q, color}]. 휴대폰에서도 보이게 지름 1cm 관으로 그린다
    lines.forEach((l) => { root.remove(l); l.geometry.dispose(); l.material.dispose(); }); lines = [];
    for (const c of cands) {
      const pts = tipLine(c.q);
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), pts.length * 2, 0.005, 6, false);
      const l = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.9 }));
      l.userData.id = c.id; root.add(l); lines.push(l);
    }
  }
  function highlight(id) {
    for (const l of lines) l.material.opacity = id == null || l.userData.id === id ? 0.95 : 0.18;
  }

  // 경로 재생: 경로 계산과 같은 시간 배분(lib/timing.js)으로 가감속까지 그대로 재생한다(speed 배속).
  // 화면이 가려져 프레임이 멈춰도 정해진 시간 뒤 타이머로 마무리한다.
  let anim = null, current = null;
  const profiles = new Map();
  const profile = (c) => { if (!profiles.has(c.id)) profiles.set(c.id, timeProfile(c.q)); return profiles.get(c.id); };
  function play(c, onDone, speed = 1) {   // c: { id, q } (카드나 소개 경로)
    const prof = profile(c), t0 = performance.now(), dur = prof.denseT[prof.denseT.length - 1] / speed, token = {};
    current = token;
    const finish = () => {
      if (current !== token) return;   // 그 사이 다른 재생이 시작됨
      current = null; anim = null; arm.setPose(c.q[c.q.length - 1]); onDone?.();
    };
    anim = (now) => {
      const sec = Math.min(Math.max((now - t0) / 1000, 0), dur) * speed;
      arm.setPose(poseAt(prof, sec));
      if (sec >= dur * speed) finish();
    };
    setTimeout(finish, dur * 1000 + 300);
  }
  // 재생 중단: 남은 프레임과 완료 콜백을 무효로 한다(화면을 넘길 때 이전 재생이 팔을 끌고 가지 않게)
  function stop() { current = null; anim = null; }
  arm.setPose(data.start.q);

  // 목적지 누르기: 누른 점에서 화면상 가장 가까운 목적지(TAP_PX 이내). 휴대폰 손가락 크기에 맞춤
  const TAP_PX = 30, v = new THREE.Vector3();
  let down = null;   // 화면을 돌린 뒤 손을 뗀 것은 누름으로 치지 않음
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {   // 캔버스와 함께 버려지므로 dispose 에서 따로 떼지 않음
    const onGoalTap = opts.onGoalTap?.();
    if (!onGoalTap || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect();
    camera.updateMatrixWorld();   // 그리기 전에 누른 경우(시점 버튼 직후, 화면이 가려졌다 돌아온 직후)에도 지금 카메라로 계산
    let best = null, bestD = TAP_PX;
    for (const [id, { mesh, tag }] of goalMeshes) for (const o of [mesh, tag]) {   // 점과 이름표 중 가까운 쪽
      o.getWorldPosition(v).project(camera);
      const d = Math.hypot(r.left + ((v.x + 1) / 2) * r.width - e.clientX, r.top + ((1 - v.y) / 2) * r.height - e.clientY);
      if (v.z < 1 && d < bestD) { bestD = d; best = id; }
    }
    if (best) onGoalTap(best);
  });

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;   // 숨긴 동안(첫 화면, src/main.js)은 크기가 0이라 건너뛴다. 다시 보이면 ResizeObserver 가 다시 부른다
    renderer.setSize(w, h); camera.aspect = w / h;
    camera.zoom = Math.min(1, camera.aspect / 1.5);   // 휴대폰 세로처럼 좁은 화면에서는 시야를 넓혀 양옆 목적지가 잘리지 않게
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  renderer.setAnimationLoop((now) => {
    try { anim?.(now); } catch (e) { console.error('path playback failed', e); anim = null; }   // 재생 오류가 화면 갱신을 멈추지 않게
    controls.update(); renderer.render(scene, camera);
  });

  // 장면 정리: 그리기 고리, 크기 감시, 시점 조작, 도형·재질·글자 그림, WebGL 문맥을 모두 놓고 캔버스를 뺀다
  function dispose() {
    disposed = true; stop();
    renderer.setAnimationLoop(null); ro.disconnect(); controls.dispose();
    scene.traverse((o) => {
      if (o.userData.shared) return;
      o.geometry?.dispose();
      for (const m of [o.material].flat()) { m?.map?.dispose(); m?.dispose(); }
    });
    renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
  }

  return { setPose: arm.setPose, markOrder, showCandidates, highlight, play, stop, setView, dispose };
}
