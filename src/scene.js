// three.js 장면: 작업대, 단순화한 로봇 팔(시제품용 도형), 철골 기둥, 목적지, 경로 후보 선.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SHOULDER = new THREE.Vector3(0, 0.18, 0);
const L1 = 0.4, L2 = 0.37;   // 시제품용 팔 길이(m), 실제 로봇 값 아님

function label(text) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#222'; g.font = 'bold 36px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(0.06, 0.06, 1);
  return s;
}

function link(radius, color) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 20), new THREE.MeshStandardMaterial({ color }));
  return m;
}
function placeLink(mesh, a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.scale.set(1, d.length(), 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
}

export function createScene(container, data, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e9edf2');
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 20);
  camera.position.set(1.05, 1.0, 1.15);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.25, 0); controls.enablePan = false; controls.minDistance = 0.8; controls.maxDistance = 2.6;
  controls.maxPolarAngle = Math.PI * 0.48; controls.update();
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7f70', 1.2));
  const sun = new THREE.DirectionalLight('#ffffff', 1.2); sun.position.set(1, 2, 1); scene.add(sun);

  const desk = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 1.5), new THREE.MeshStandardMaterial({ color: '#d9b98c' }));
  desk.position.y = -0.02; scene.add(desk);
  const towerMat = new THREE.MeshStandardMaterial({ color: '#b9c0c8', transparent: true, opacity: 0.55 });
  for (const t of data.towers) {
    const size = t.max.map((v, i) => v - t.min[i]);
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), towerMat);
    m.position.set(...t.min.map((v, i) => v + size[i] / 2)); scene.add(m);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: '#7d8691' }));
    e.position.copy(m.position); scene.add(e);
  }

  // 로봇 팔
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.18, 24), new THREE.MeshStandardMaterial({ color: '#f4f4f4' }));
  base.position.y = 0.09; scene.add(base);
  const upper = link(0.035, '#f4f4f4'), fore = link(0.03, '#f4f4f4');
  const tool = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 16), new THREE.MeshStandardMaterial({ color: '#3a3f47' }));
  scene.add(upper, fore, tool);
  function setTip(p) {
    const t = new THREE.Vector3(...p);
    const yaw = Math.atan2(t.z, t.x), r = Math.hypot(t.x, t.z), h = t.y - SHOULDER.y;
    const d = Math.min(Math.max(Math.hypot(r, h), Math.abs(L1 - L2) + 1e-3), L1 + L2 - 1e-3);
    const a1 = Math.atan2(h, r) + Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
    const elbow = new THREE.Vector3(Math.cos(yaw) * L1 * Math.cos(a1), L1 * Math.sin(a1), Math.sin(yaw) * L1 * Math.cos(a1)).add(SHOULDER);
    placeLink(upper, SHOULDER, elbow); placeLink(fore, elbow, t); tool.position.copy(t);
  }
  setTip(data.start);

  // 목적지
  const goalMeshes = new Map();
  for (const g of data.goals) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.028, 20, 16), new THREE.MeshStandardMaterial({ color: '#8a94a6' }));
    m.position.set(...g.pos); m.userData.goalId = g.id; scene.add(m);
    const tag = label(g.name || g.id); tag.position.set(g.pos[0], g.pos[1] + 0.07, g.pos[2]); scene.add(tag);
    // 휴대폰에서 누르기 쉽게 보이는 점보다 큰, 보이지 않는 누름 영역
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.copy(m.position); hit.userData.goalId = g.id; scene.add(hit);
    goalMeshes.set(g.id, { mesh: m, hit, tag, name: g.name || g.id });
  }
  function markOrder(order) {
    for (const [id, { mesh, tag, name }] of goalMeshes) {
      const k = order.indexOf(id);
      mesh.material.color.set(k >= 0 ? '#f28c28' : '#8a94a6');
      tag.material.map.dispose(); tag.material.map = label(k >= 0 ? String(k + 1) : name).material.map;
    }
  }

  // 경로 선
  let lines = [];
  function showCandidates(cands) {   // cands: [{id, points, color}]
    lines.forEach((l) => scene.remove(l)); lines = [];
    for (const c of cands) {
      const g = new THREE.BufferGeometry().setFromPoints(c.points.map((p) => new THREE.Vector3(...p)));
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: c.color, transparent: true, opacity: 0.85 }));
      l.userData.id = c.id; scene.add(l); lines.push(l);
    }
  }
  function highlight(id) {
    for (const l of lines) l.material.opacity = id == null || l.userData.id === id ? 0.95 : 0.2;
  }

  // 경로 재생. 화면이 가려져 프레임이 멈춰도 정해진 시간 뒤에는 타이머로 마무리해 진행이 멈추지 않게 한다.
  let anim = null, current = null;
  function play(points, seconds, onDone) {
    const t0 = performance.now(), n = points.length - 1, token = {};
    current = token;
    const finish = () => {
      if (current !== token) return;   // 그 사이 다른 재생이 시작됨
      current = null; anim = null; setTip(points[n]); onDone?.();
    };
    anim = (now) => {
      // 첫 프레임 시각이 t0 보다 앞설 수 있어 0~1 로 묶는다
      const u = Math.min(Math.max((now - t0) / (seconds * 1000 || 1), 0), 1), f = u * n, i = Math.min(Math.max(Math.floor(f), 0), n - 1), w = f - i;
      setTip(points[i].map((v, k) => v + (points[i + 1][k] - v) * w));
      if (u >= 1) finish();
    };
    setTimeout(finish, seconds * 1000 + 300);
  }
  // 재생 중단: 남은 프레임과 완료 콜백을 무효로 한다(화면을 넘길 때 이전 재생이 팔을 끌고 가지 않게)
  function stop() { current = null; anim = null; }

  // 목적지 누르기
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;   // 화면을 돌린 뒤 손을 뗀 것은 누름으로 치지 않음
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    const onGoalTap = opts.onGoalTap?.();
    if (!onGoalTap || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([...goalMeshes.values()].map((g) => g.hit))[0];
    if (hit) onGoalTap(hit.object.userData.goalId);
  });

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container); resize();
  renderer.setAnimationLoop((now) => {
    try { anim?.(now); } catch (e) { console.error('path playback failed', e); anim = null; }   // 재생 오류가 화면 갱신을 멈추지 않게
    controls.update(); renderer.render(scene, camera);
  });

  return { setTip, markOrder, showCandidates, highlight, play, stop };
}
