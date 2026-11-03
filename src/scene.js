// three.js 장면: 작업 데이터 파일(public/data/tasks/<id>.json) 하나로 만든다. 작업대, 두산 M0609(공식 메시), 툴 도형, 장애물, 사람 모형, 목적지, 경로 후보 선.
// 장면 안의 좌표는 로봇 받침 기준(m, z 가 위). 루트 그룹을 돌려 three.js(y 가 위)에 맞춘다.
// 작업을 바꿀 때는 dispose() 로 그리기·이벤트·도형을 모두 정리하고 새로 만든다(로봇 메시는 한 번 내려받아 함께 씀).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { JOINTS, toolTip } from '../lib/robot.js';
import { timeProfile, poseAt } from '../lib/timing.js';

const MODEL_URL = '/models/m0609/m0609.glb';
const CIVILIAN_SEATED_URL = 'https://cdn.3dassets.dev/assets/36344/v1/model.glb'; // CC0 1.0, 3DAssets.dev Low Poly Character Figures
const CIVILIAN_STANDING_URL = 'https://cdn.3dassets.dev/assets/36337/v1/model.glb'; // CC0 1.0, same pack
const WELDER_WORKER_URL = 'https://cdn.3dassets.dev/assets/36355/v1/model.glb'; // CC0 1.0, hard hat + hi-vis workwear
// CC0 1.0, 3DAssets.dev.  The collision box remains in the task data; this is
// only its more recognisable visual counterpart.
const COFFEE_MACHINE_URL = 'https://cdn.3dassets.dev/assets/29963/v1/model.glb';
const DISH_RACK_URL = 'https://cdn.3dassets.dev/assets/17181/v1/model.glb';
const SERVING_TRAY_URL = 'https://cdn.3dassets.dev/assets/16168/v1/model.glb';
const CUP_AND_SAUCER_URL = 'https://cdn.3dassets.dev/assets/22230/v1/model.glb';
const SIDE_PLATE_URL = 'https://cdn.3dassets.dev/assets/22235/v1/model.glb';
const FOLDED_NAPKIN_URL = 'https://cdn.3dassets.dev/assets/16534/v1/model.glb';
let robotModel = null;   // 내려받은 GLB(장면마다 복제해 쓰고, 복제본의 도형·재질은 원본과 같은 것이라 dispose 하지 않음)
const loadRobot = () => (robotModel ??= new Promise((resolve, reject) => new GLTFLoader().load(MODEL_URL, resolve, undefined, reject)));
let seatedPersonModel = null;
const loadSeatedPerson = () => (seatedPersonModel ??= new Promise((resolve, reject) => new GLTFLoader().load(CIVILIAN_SEATED_URL, resolve, undefined, reject)));
let standingPersonModel = null;
const loadStandingPerson = () => (standingPersonModel ??= new Promise((resolve, reject) => new GLTFLoader().load(CIVILIAN_STANDING_URL, resolve, undefined, reject)));
let workerPersonModel = null;
const loadWorkerPerson = () => (workerPersonModel ??= new Promise((resolve, reject) => new GLTFLoader().load(WELDER_WORKER_URL, resolve, undefined, reject)));
let coffeeMachineModel = null;
const loadCoffeeMachine = () => (coffeeMachineModel ??= new Promise((resolve, reject) => new GLTFLoader().load(COFFEE_MACHINE_URL, resolve, undefined, reject)));
let dishRackModel = null;
const loadDishRack = () => (dishRackModel ??= new Promise((resolve, reject) => new GLTFLoader().load(DISH_RACK_URL, resolve, undefined, reject)));
let servingTrayModel = null;
const loadServingTray = () => (servingTrayModel ??= new Promise((resolve, reject) => new GLTFLoader().load(SERVING_TRAY_URL, resolve, undefined, reject)));
let cupAndSaucerModel = null;
const loadCupAndSaucer = () => (cupAndSaucerModel ??= new Promise((resolve, reject) => new GLTFLoader().load(CUP_AND_SAUCER_URL, resolve, undefined, reject)));
let sidePlateModel = null;
const loadSidePlate = () => (sidePlateModel ??= new Promise((resolve, reject) => new GLTFLoader().load(SIDE_PLATE_URL, resolve, undefined, reject)));
let foldedNapkinModel = null;
const loadFoldedNapkin = () => (foldedNapkinModel ??= new Promise((resolve, reject) => new GLTFLoader().load(FOLDED_NAPKIN_URL, resolve, undefined, reject)));
// 장애물 kind 별 색(데이터에 color 가 있으면 그 색). 없는 kind 는 회색
const KIND_COLORS = { post: '#c3cad2', beam: '#c3cad2', hanging: '#7a838e', crate: '#c8a26a', table: '#3d332e', machine: '#586573', rack: '#74858e', cart: '#6b8496', bed: '#8fa8bb', tray: '#c8a26a' };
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
  const c = document.createElement('canvas');
  const probe = c.getContext('2d'); probe.font = '600 25px sans-serif';
  c.width = Math.max(96, Math.ceil(probe.measureText(String(text)).width + 28)); c.height = 46;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.94)'; g.strokeStyle = '#cbd5df'; g.lineWidth = 2;
  g.beginPath(); g.roundRect(2, 2, c.width - 4, c.height - 4, 16); g.fill(); g.stroke();
  g.fillStyle = '#273444'; g.font = '600 25px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, c.width / 2, c.height / 2 + 1);
  // 화면 크기 기준으로 일정하게 보이게(멀리 있어도 읽히게)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }));
  s.scale.set(0.036 * (c.width / c.height), 0.036, 1); s.renderOrder = 10;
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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(1, 2.5, 1.5); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); scene.add(sun);

  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;   // 로봇 z(위) → three.js y(위)
  scene.add(root);

  // 받침이 놓인 면(로봇 좌표 z=0 이 윗면)
  const [sx, sy] = data.base.surface;
  const desk = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 0.04), new THREE.MeshStandardMaterial({ color: '#d9b98c', roughness: 0.82 }));
  desk.position.z = -0.02; desk.receiveShadow = true; root.add(desk);
  const grid = new THREE.GridHelper(Math.max(sx, sy), 12, '#c9aa7d', '#ead4b3'); grid.rotation.x = Math.PI / 2; grid.position.set(sx / 2, sy / 2, 0.003); root.add(grid);
  // 장애물(굵기와 크기는 충돌 계산 값 그대로)
  const colorOf = (o) => o.color || KIND_COLORS[o.kind] || OTHER_COLOR;
  const rodMeshesByKind = new Map();
  for (const o of data.obstacles.rods) {
    const mesh = rod(o.a, o.b, o.r, mat(colorOf(o))); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);
    const meshes = rodMeshesByKind.get(o.kind) || [];
    meshes.push(mesh); rodMeshesByKind.set(o.kind, meshes);
  }
  const boxMeshesByKind = new Map();
  for (const b of data.obstacles.boxes) {
    const size = b.max.map((v, i) => v - b.min[i]);
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), mat(colorOf(b)));
    m.position.set(...b.min.map((v, i) => v + size[i] / 2)); m.castShadow = true; m.receiveShadow = true; root.add(m);
    const meshes = boxMeshesByKind.get(b.kind) || [];
    meshes.push(m); boxMeshesByKind.set(b.kind, meshes);
  }

  // Object assets are deliberately attached *after* the collision geometry is
  // drawn.  If a CDN asset cannot be fetched, the simple collision proxy is
  // retained so the study never loses a visible obstacle.
  if (data.id === 'C2') {
    loadCoffeeMachine().then((gltf) => {
      if (disposed) return;
      const machine = gltf.scene.clone(true);
      // Asset is Y-up; task coordinates are Z-up inside `root`.
      machine.rotation.x = Math.PI / 2;
      machine.scale.setScalar(0.75);
      machine.position.set(0, 0.76, 0);
      machine.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      root.add(machine);
      boxMeshesByKind.get('machine')?.forEach((m) => { m.visible = false; });
    }, (e) => console.warn('coffee-machine model failed to load', e));
    // Keep each interaction region's collision proxy but replace its visible
    // wire-frame stand by a recognisable rack / tray once the CC0 mesh loads.
    loadDishRack().then((gltf) => {
      if (disposed) return;
      const rack = gltf.scene.clone(true);
      rack.rotation.x = Math.PI / 2;
      rack.scale.setScalar(0.48);
      rack.position.set(0, -0.50, 0.005);
      rack.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      root.add(rack);
      rodMeshesByKind.get('rack')?.forEach((m) => { m.visible = false; });
    }, (e) => console.warn('dish-rack model failed to load', e));
    loadServingTray().then((gltf) => {
      if (disposed) return;
      const tray = gltf.scene.clone(true);
      tray.rotation.x = Math.PI / 2;
      tray.scale.setScalar(0.34);
      tray.position.set(0.42, 0, 0.01);
      tray.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        // A light brushed-stainless serving tray; give each mesh a new
        // material so changing this scene cannot affect a cached GLB clone.
        o.material = new THREE.MeshStandardMaterial({
          color: '#fbfcfd', metalness: 0.28, roughness: 0.17,
          emissive: '#101418', emissiveIntensity: 0.10,
        });
      });
      root.add(tray);
      rodMeshesByKind.get('tray')?.forEach((m) => { m.visible = false; });
    }, (e) => console.warn('serving-tray model failed to load', e));
  }
  // 사람 모형: 충돌 계산과 같은 캡슐·구
  const collisionPeople = new THREE.Group();
  root.add(collisionPeople);
  for (const h of data.people) for (const o of h.parts) {
    if (o.c) {
      const head = new THREE.Mesh(new THREE.SphereGeometry(o.r, 20, 16), mat(PERSON_COLOR)); head.position.set(...o.c); head.castShadow = true; collisionPeople.add(head);
      const hair = new THREE.Mesh(new THREE.SphereGeometry(o.r * 1.02, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), mat('#3b2f2a')); hair.position.copy(head.position); hair.position.z += o.r * 0.08; collisionPeople.add(hair);
      const face = new THREE.Mesh(new THREE.SphereGeometry(o.r * 0.12, 12, 8), mat('#45342d')); face.position.copy(head.position).add(new THREE.Vector3(0, -o.r * 0.9, 0)); collisionPeople.add(face);
    } else {
      const limb = rod(o.a, o.b, o.r, mat('#516b86')); limb.castShadow = true; collisionPeople.add(limb);
    }
  }
  // 충돌 검사용 캡슐은 그대로 남기고, 카페·컵 장면에는 자세가 읽히는 저폴리 인체를 덧씌운다.
  // 원격 모델은 CC0 공개 CDN의 GLB이며, 불러오지 못해도 실험 장면/충돌 계산은 계속 동작한다.
  if (['C1', 'C2', 'C3', 'T2'].includes(data.id) && data.people.length) {
    const isStanding = data.id === 'T2';
    (isStanding ? loadWorkerPerson() : loadSeatedPerson()).then((gltf) => {
    if (disposed) return;
    data.people.forEach((person) => {
      const head = person.parts.find((p) => p.c);
      if (!head) return;
      const figure = gltf.scene.clone(true);
      // 부모 root가 X축으로 -90° 돌아간 상태다. 에셋의 Y-up을 장면 Z-up으로 세우되,
      // 앉은 자세의 앞뒤가 테이블 쪽으로 고꾸라지지 않도록 수직축 변환은 Z 180°로 한다.
      // GLB Y-up → 작업 좌표 Z-up. 그 뒤 작업 좌표의 Z축에서 +90° 돌려
      // C2/C3의 사람 정면이 테이블·로봇 쪽(-X)을 향하게 한다.
      // C3 손님은 C2의 카운터 손님과 마주 보는 방향이 반대다.
      figure.rotation.set(Math.PI / 2, isStanding ? -Math.PI / 2 : (data.id === 'C3' ? 0 : -Math.PI / 2), 0);
      figure.updateMatrixWorld(true);
      let bounds = new THREE.Box3().setFromObject(figure), size = bounds.getSize(new THREE.Vector3());
      const points = person.parts.flatMap((p) => p.c ? [p.c] : [p.a, p.b]);
      const floorZ = Math.min(...points.map((p) => p[2]));
      const topZ = Math.max(...person.parts.filter((p) => p.c).map((p) => p.c[2] + p.r));
      const scale = (topZ - floorZ) / Math.max(size.z, 0.01);
      figure.scale.setScalar(scale); figure.updateMatrixWorld(true);
      bounds = new THREE.Box3().setFromObject(figure);
      const torso = person.parts.find((p) => !p.c) || { a: head.c, b: head.c };
      const targetX = (torso.a[0] + torso.b[0]) / 2, targetY = (torso.a[1] + torso.b[1]) / 2;
      const center = bounds.getCenter(new THREE.Vector3());
      // 충돌 모델의 최저점은 의자 좌면 기준이라, 다리가 있는 시각 에셋은 더 낮춰야
      // 상판이 발목이 아니라 앉은 사람의 무릎/허벅지 높이에 온다.
      const visualFloorZ = isStanding ? floorZ : floorZ - 0.32;
      figure.position.set(targetX - center.x, targetY - center.y, visualFloorZ - bounds.min.z);
      figure.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      root.add(figure);
      collisionPeople.visible = false; // 에셋이 준비된 장면은 충돌용 캡슐을 중복 표시하지 않는다.
    });
    }, (e) => console.warn('person model failed to load', e));
  }

  // 로봇 팔: 관절 계층을 먼저 만들고 메시는 내려받는 대로 붙인다
  const arm = buildArm();
  root.add(arm.links[0]);
  data.tool.shapes.forEach((sh) => {
    const visual = toolShape(sh);
    visual.castShadow = true; visual.receiveShadow = true;
    arm.links[6].add(visual);
  });
  let disposed = false;
  const taskItems = new Map();
  // C3's goal dots describe item centres.  Render each table item as a
  // distinct object, while hiding only the matching collision proxy.
  if (data.id === 'C3') {
    const goal = (id) => data.goals.find((g) => g.id === id)?.pos;
    const plateCarrier = new THREE.Group();
    if (goal('plate')) {
      plateCarrier.position.set(goal('plate')[0], goal('plate')[1], 0);
      root.add(plateCarrier); taskItems.set('plate', plateCarrier);
    }
    loadSidePlate().then((gltf) => {
      if (disposed || !goal('plate')) return;
      const plate = gltf.scene.clone(true);
      plate.rotation.x = Math.PI / 2; plate.scale.setScalar(1.45);
      // Goal z is the robot approach height, not the object resting height.
      plate.position.set(0, 0, 0.006);
      plate.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      plateCarrier.add(plate);
      boxMeshesByKind.get('plate')?.forEach((m) => { m.visible = false; });
    }, (e) => console.warn('plate model failed to load', e));
    if (goal('glass')) {
      // A single tumbler: the previous imported wine-glass mesh included an
      // unsuitable silhouette at this scale.  This is deliberately one clean
      // transparent glass, grounded on the tabletop.
      const glass = new THREE.Group();
      const glassMat = new THREE.MeshPhysicalMaterial({ color: '#d9f2ff', transparent: true, opacity: 0.34, roughness: 0.08, metalness: 0, transmission: 0.15, side: THREE.DoubleSide, depthWrite: false });
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.046, 0.105, 32, 1, true), glassMat);
      wall.rotation.x = Math.PI / 2; wall.position.z = 0.057; glass.add(wall);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.006, 32), glassMat);
      base.rotation.x = Math.PI / 2; base.position.z = 0.004; glass.add(base);
      glass.position.set(goal('glass')[0], goal('glass')[1], 0.004);
      glass.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); root.add(glass); taskItems.set('glass', glass);
      rodMeshesByKind.get('glass')?.forEach((m) => { m.visible = false; });
    }
    const mugCarrier = new THREE.Group();
    if (goal('mug')) {
      mugCarrier.position.set(goal('mug')[0], goal('mug')[1], 0);
      root.add(mugCarrier); taskItems.set('mug', mugCarrier);
    }
    loadCupAndSaucer().then((gltf) => {
      if (disposed || !goal('mug')) return;
      const mug = gltf.scene.clone(true);
      mug.rotation.x = Math.PI / 2; mug.scale.setScalar(0.88);
      mug.position.set(0, 0, 0.008);
      mug.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      mugCarrier.add(mug);
      const coffee = new THREE.Mesh(
        new THREE.CylinderGeometry(0.029, 0.029, 0.003, 32),
        new THREE.MeshStandardMaterial({ color: '#4a2c1e', roughness: 0.34, metalness: 0.03 }),
      );
      coffee.rotation.x = Math.PI / 2; coffee.position.set(0, 0, 0.058);
      mugCarrier.add(coffee);
      rodMeshesByKind.get('mug')?.forEach((m) => { m.visible = false; });
    }, (e) => console.warn('mug model failed to load', e));
    const napkinCarrier = new THREE.Group();
    if (goal('napkin')) {
      napkinCarrier.position.set(goal('napkin')[0], goal('napkin')[1], 0);
      root.add(napkinCarrier); taskItems.set('napkin', napkinCarrier);
    }
    loadFoldedNapkin().then((gltf) => {
      if (disposed || !goal('napkin')) return;
      const napkin = gltf.scene.clone(true);
      napkin.rotation.x = Math.PI / 2;
      // Shorten the visually wide axis and slightly reduce the overall place
      // setting footprint so the folded napkin reads almost square.
      napkin.scale.set(0.95, 0.95, 1.10);
      napkin.position.set(0, 0, 0.008);
      napkin.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        // The source napkin includes a decorative brass ring; it reads as an
        // unrelated yellow disc in this tabletop task, so omit that part.
        const color = o.material?.color;
        if (color && color.r > 0.50 && color.g > 0.38 && color.b < 0.30) o.visible = false;
      });
      napkinCarrier.add(napkin);
      boxMeshesByKind.get('napkin')?.forEach((m) => { m.visible = false; });
    }, (e) => console.warn('napkin model failed to load', e));
    if (goal('knife')) {
      // One place knife only: a rounded handle and blunt-ended silver blade,
      // rather than importing a whole fork-and-spoon place setting.
      const knife = new THREE.Group();
      const handleMat = new THREE.MeshStandardMaterial({ color: '#fbfcfd', metalness: 0.55, roughness: 0.15, emissive: '#111417', emissiveIntensity: 0.08 });
      const bladeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.60, roughness: 0.12, emissive: '#111417', emissiveIntensity: 0.08 });
      const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.010, 0.082, 6, 12), handleMat);
      handle.position.set(0, 0.057, 0.008); knife.add(handle);
      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(-0.009, 0.010); bladeShape.lineTo(-0.008, -0.116); bladeShape.quadraticCurveTo(0, -0.126, 0.008, -0.116); bladeShape.lineTo(0.009, 0.010); bladeShape.closePath();
      const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(bladeShape, { depth: 0.003, bevelEnabled: true, bevelSize: 0.001, bevelThickness: 0.001, bevelSegments: 2 }), bladeMat);
      blade.position.z = 0.006; knife.add(blade);
      knife.position.set(goal('knife')[0], goal('knife')[1], 0.004);
      knife.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); root.add(knife); taskItems.set('knife', knife);
      boxMeshesByKind.get('knife')?.forEach((m) => { m.visible = false; });
    }
  }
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
  if (data.id === 'C3') {
    // C3 now has physical item meshes.  The old grey goal balls/leader rods
    // would read as extra objects under the dishes, so retain them only for
    // hit-testing and keep their labels as the task affordance.
    for (const { mesh, lane } of goalMeshes.values()) { mesh.visible = false; lane.visible = false; }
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
  let anim = null, current = null, finishTimer = null, paused = false;
  const profiles = new Map();
  const profile = (c) => { if (!profiles.has(c.id)) profiles.set(c.id, timeProfile(c.q)); return profiles.get(c.id); };
  function play(c, onDone, speed = 1) {   // c: { id, q } (카드나 소개 경로)
    const prof = profile(c), dur = prof.denseT[prof.denseT.length - 1] / speed, token = {};
    let t0 = performance.now(), pausedAt = null;
    clearTimeout(finishTimer); paused = false;
    current = token;
    opts.onPlaybackState?.('playing');
    const finish = () => {
      if (current !== token) return;   // 그 사이 다른 재생이 시작됨
      clearTimeout(finishTimer); current = null; anim = null; paused = false;
      arm.setPose(c.q[c.q.length - 1]); opts.onPlaybackState?.('idle'); onDone?.();
    };
    anim = (now) => {
      if (paused) return;
      const sec = Math.min(Math.max((now - t0) / 1000, 0), dur) * speed;
      arm.setPose(poseAt(prof, sec));
      if (sec >= dur * speed) finish();
    };
    finishTimer = setTimeout(finish, dur * 1000 + 300);
    token.pause = () => {
      if (paused) return;
      paused = true; pausedAt = performance.now(); clearTimeout(finishTimer); opts.onPlaybackState?.('paused');
    };
    token.resume = () => {
      if (!paused) return;
      const now = performance.now(); t0 += now - pausedAt; paused = false;
      finishTimer = setTimeout(finish, Math.max(0, dur * 1000 - (now - t0)) + 300); opts.onPlaybackState?.('playing');
    };
  }
  // 재생 중단: 남은 프레임과 완료 콜백을 무효로 한다(화면을 넘길 때 이전 재생이 팔을 끌고 가지 않게)
  function stop() { clearTimeout(finishTimer); current = null; anim = null; paused = false; opts.onPlaybackState?.('idle'); }
  function togglePause() {
    if (!current) return false;
    if (paused) current.resume(); else current.pause();
    return paused;
  }
  // 정리 작업의 실제 오브젝트를 그리퍼 링크에 붙여 로봇 경로를 그대로 따라가게 한다.
  function carryItem(id) {
    const item = taskItems.get(id);
    if (!item || !item.visible) return;
    arm.links[6].attach(item);   // 월드 자세를 유지한 채 부모만 그리퍼 링크로 변경
  }
  function stowItem(id) {
    const item = taskItems.get(id);
    if (!item) return;
    root.attach(item);
    item.visible = false;        // 수거함 안에 내려놓은 뒤에는 정리된 것으로 처리
  }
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

  return { setPose: arm.setPose, markOrder, showCandidates, highlight, play, stop, togglePause, isPaused: () => paused, carryItem, stowItem, setView, dispose };
}
