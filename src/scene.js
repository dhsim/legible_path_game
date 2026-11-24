// three.js 장면: 작업 데이터 파일(public/data/tasks/<id>.json) 하나로 만든다. 작업대, 두산 M0609(공식 메시), 툴 도형, 장애물, 사람 모형, 목적지, 경로 후보 선.
// 장면 안의 좌표는 로봇 받침 기준(m, z 가 위). 루트 그룹을 돌려 three.js(y 가 위)에 맞춘다.
// 작업을 바꿀 때는 dispose() 로 그리기·이벤트·도형을 모두 정리하고 새로 만든다(로봇 메시는 한 번 내려받아 함께 씀).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { JOINTS, toolTip, linkFrames } from '../lib/robot.js';
import { timeProfile, poseAt } from '../lib/timing.js';
import { isSoftwareRenderer } from '../lib/gpu.js';

const MODEL_URL = '/models/m0609/m0609.glb';
const C1_SEATED_PERSON_URL = '/models/people/civilian-seated.glb';
const C4_ITEM_ASSETS = [
  { key: 'cup', url: '/models/medical/cup.glb', size: [0.091, 0.091, 0.13], center: [0, 0, 0.109] },
];
let robotModel = null;   // 내려받은 GLB(장면마다 복제해 쓰고, 복제본의 도형·재질은 원본과 같은 것이라 dispose 하지 않음)
const loadRobot = () => (robotModel ??= new Promise((resolve, reject) => new GLTFLoader().load(MODEL_URL, resolve, undefined, reject)));
let c1SeatedPersonModel = null;
const loadC1SeatedPerson = () => (c1SeatedPersonModel ??= new Promise((resolve, reject) => new GLTFLoader().load(C1_SEATED_PERSON_URL, resolve, undefined, reject)));
const itemAssetModels = new Map();
const loadItemAsset = (url) => {
  if (!itemAssetModels.has(url)) itemAssetModels.set(url, new Promise((resolve, reject) => new GLTFLoader().load(url, resolve, undefined, reject)));
  return itemAssetModels.get(url);
};
// 장애물 kind 별 색(데이터에 color 가 있으면 그 색). 없는 kind 는 회색
const KIND_COLORS = { post: '#c3cad2', beam: '#c3cad2', hanging: '#7a838e', crate: '#c8a26a' };
const OTHER_COLOR = '#8a939d', PERSON_COLOR = '#b98f6b', TOOL_COLOR = '#3a3f47';   // 사람 모형은 나무 마네킹처럼 차분한 색(실제 사람처럼 보이려 하지 않음)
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
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 57, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#aeb6c2'; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#171b22'; g.font = '800 70px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 68);
  // 화면 크기 기준으로 일정하게 보이게(멀리 있어도 읽히게)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }));
  s.scale.set(0.082, 0.082, 1); s.renderOrder = 10;
  return s;
}

function endpointLabel(text, kind) {
  const c = document.createElement('canvas'); c.width = 280; c.height = 112;
  const g = c.getContext('2d'), start = kind === 'start';
  g.fillStyle = start ? '#2563a6' : '#d96518';
  g.strokeStyle = '#ffffff'; g.lineWidth = 6;
  g.beginPath(); g.roundRect(5, 5, 270, 102, 36); g.fill(); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '800 52px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(`${start ? '▶' : '⚑'} ${text}`, 140, 59);
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, sizeAttenuation: false }));
  s.scale.set(0.112, 0.0448, 1); s.renderOrder = 12;
  return s;
}
function warningTriangle() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffcf18'; g.strokeStyle = '#111111'; g.lineWidth = 10;
  g.beginPath(); g.moveTo(64, 7); g.lineTo(121, 113); g.lineTo(7, 113); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#111111'; g.font = '900 78px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 64, 78);
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, sizeAttenuation: false, transparent: true }));
  s.scale.set(0.06, 0.06, 1); s.renderOrder = 14;
  return s;
}
function warningBadge(text) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 112;
  const g = c.getContext('2d');
  g.fillStyle = '#ffcf18'; g.strokeStyle = '#111111'; g.lineWidth = 9;
  g.beginPath(); g.roundRect(6, 6, 372, 100, 25); g.fill(); g.stroke();
  g.fillStyle = '#111111'; g.font = '900 74px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 192, 60);
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, sizeAttenuation: false, transparent: true }));
  s.scale.set(0.15, 0.052, 1); s.renderOrder = 14;
  return s;
}
// a→b 를 잇는 봉(로봇 좌표). 충돌 계산과 같은 캡슐(양 끝이 반구) 모양
function rod(a, b, r, material) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = new THREE.Vector3().subVectors(B, A);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, d.length(), 8, 24), material);
  m.position.copy(A).addScaledVector(d, 0.5);
  if (d.lengthSq() > 0) m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.55, ...o });
// 그림자를 드리우고 받게(작업대·장애물·사람·로봇·툴). 휴대폰 성능을 위해 그림자 지도는 하나(SHADOW_PX)만
const shade = (o) => { o.traverse((x) => { if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; } }); return o; };
const SHADOW_PX = 1024;
// 툴 도형 하나(플랜지 좌표, z 가 툴 축). 모양은 tasks/index.mjs 맨 위
function toolShape(sh) {
  const m = mat(sh.color || TOOL_COLOR);
  if (sh.type === 'box') { const o = new THREE.Mesh(new RoundedBoxGeometry(...sh.size, 2, Math.min(0.004, Math.min(...sh.size) / 3)), m); o.position.set(...sh.at); return o; }
  if (sh.type === 'sphere') { const o = new THREE.Mesh(new THREE.SphereGeometry(sh.r, 16, 12), m); o.position.set(...sh.at); return o; }
  // cylinder: z0 에서 z1 까지, 반지름 r(z0 쪽) → r1(z1 쪽, 없으면 r)
  const o = new THREE.Mesh(new THREE.CylinderGeometry(sh.r1 ?? sh.r, sh.r, sh.z1 - sh.z0, 32), m);
  o.rotation.x = Math.PI / 2;
  o.position.set(sh.at?.[0] ?? 0, sh.at?.[1] ?? 0, (sh.z0 + sh.z1) / 2 + (sh.at?.[2] ?? 0));   // three.js 원기둥은 y 축(+y 가 윗면) → 툴 축 z
  return o;
}

// ---- 장식: 그리기만 하고 충돌·경로·숫자 계산과는 무관(데이터 파일에 없음). 바닥, 작업대 다리, 침대 다리, 앉은 사람의 의자와 다리 ----
// 치수는 보기 좋게 정한 대략값이라 근거 문헌이 없다(작업대 높이 72cm, 의자 앉는 면 45cm 정도가 되게)
const FLOOR_Z = -0.72;
function decorate(root, data) {
  const wood = mat('#8d6744', { roughness: 0.7 }), metal = mat('#9aa1a8', { metalness: 0.5, roughness: 0.4 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), mat('#d5d9de', { roughness: 0.95 }));
  floor.position.z = FLOOR_Z; floor.receiveShadow = true; root.add(floor);
  const leg = (x, y, z0, z1, r, m) => root.add(shade(rod([x, y, z0], [x, y, z1], r, m)));
  const [sx, sy] = data.base.surface, ix = sx / 2 - 0.06, iy = sy / 2 - 0.06;
  for (const [x, y] of [[ix, iy], [ix, -iy], [-ix, iy], [-ix, -iy]]) leg(x, y, -0.04, FLOOR_Z, 0.02, metal);   // 작업대 다리
  for (const b of data.obstacles.boxes) if (b.kind === 'bed') {   // 침대 다리
    for (const x of [b.min[0] + 0.05, b.max[0] - 0.05]) for (const y of [b.min[1] + 0.05, b.max[1] - 0.05]) leg(x, y, b.min[2], FLOOR_Z, 0.025, metal);
  }
  for (const b of data.obstacles.boxes) if (b.kind === 'supply-table') {   // 준비 테이블 다리
    for (const x of [b.min[0] + 0.035, b.max[0] - 0.035]) for (const y of [b.min[1] + 0.035, b.max[1] - 0.035]) leg(x, y, b.min[2], FLOOR_Z, 0.018, metal);
  }
  if (data.obstacles.boxes.some((b) => b.kind === 'bed')) return;   // 누운 사람은 침대 위
  for (const h of data.people) {   // 앉은 사람: 머리 아래(몸통 가운데)에서 로봇 받침 쪽을 앞으로 보고 앉음
    const head = h.parts.find((o) => o.c);
    const low = Math.min(...h.parts.map((o) => (o.c ? o.c[2] - o.r : Math.min(o.a[2], o.b[2]) - o.r)));
    if (!head || low - FLOOR_Z < 0.25) continue;
    const c = [head.c[0], head.c[1]], f = (() => { const n = Math.hypot(c[0], c[1]) || 1; return [-c[0] / n, -c[1] / n]; })(), side = [-f[1], f[0]];
    const skin = mat(PERSON_COLOR, { roughness: 0.8, metalness: 0 }), hipZ = low + 0.07;
    if (data.id !== 'C1') for (const s of [-1, 1]) {
      const hip = [c[0] + side[0] * s * 0.09, c[1] + side[1] * s * 0.09, hipZ], knee = [hip[0] + f[0] * 0.5, hip[1] + f[1] * 0.5, hipZ];
      root.add(shade(rod(hip, knee, 0.07, skin)));                                     // 허벅지
      root.add(shade(rod(knee, [knee[0], knee[1], FLOOR_Z + 0.05], 0.05, skin)));      // 종아리
    }
    const seatC = [c[0] + f[0] * 0.15, c[1] + f[1] * 0.15], seat = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.46, 0.04, 2, 0.01), wood);
    seat.position.set(seatC[0], seatC[1], low - 0.02); seat.rotation.z = Math.atan2(f[1], f[0]); root.add(shade(seat));
    for (const a of [-1, 1]) for (const bb of [-1, 1]) leg(seatC[0] + f[0] * a * 0.19 + side[0] * bb * 0.19, seatC[1] + f[1] * a * 0.19 + side[1] * bb * 0.19, low - 0.04, FLOOR_Z, 0.015, wood);
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.42, 0.4, 2, 0.01), wood);
    back.position.set(c[0] - f[0] * 0.2, c[1] - f[1] * 0.2, low + 0.22); back.rotation.z = Math.atan2(f[1], f[0]); root.add(shade(back));
  }
}

// 가볍게 그릴 환경인지: (1) 소프트웨어 그리기(SwiftShader, llvmpipe 등)면 처음부터 그림자, 환경 조명, 안티앨리어싱을 끄고 화소 배율 1 로 그린다.
// (2) 한 장면이 느리다고 판정되면(아래 adapt) 이후 장면은 처음부터 그림자 없이 화소 배율 1 로 시작한다. 장면마다 다시 재고 재컴파일하지 않게 모듈에 기억한다.
let softwareGL = null, slowDevice = false;
function detectSoftwareGL() {
  if (softwareGL === null) {
    try {
      const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl'), d = gl?.getExtension('WEBGL_debug_renderer_info');
      softwareGL = isSoftwareRenderer(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { softwareGL = false; }
    if (softwareGL) console.warn('software WebGL renderer: lite rendering (no shadows, no environment light, no antialiasing)');
  }
  return softwareGL;
}

export function createScene(container, data, opts = {}) {
  const pathTcp=data.tool.path_tcp??data.tool.tcp;
  const lite = detectSoftwareGL(), low = lite || slowDevice;
  const renderer = new THREE.WebGLRenderer({ antialias: !lite });
  renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 2));
  // 사실적인 밝기와 반사: 영화식 톤 매핑 + 방 환경 조명(three.js 에 들어 있는 절차적 환경, 외부 파일 없음) + 부드러운 그림자
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = !low; renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  let resourceHud = null;
  if (data.id === 'E1') {
    resourceHud = document.createElement('aside'); resourceHud.className = 'robot-resource-hud';
    resourceHud.setAttribute('aria-label', 'Robot battery and motor temperature');
    container.appendChild(resourceHud);
  }
  function setResources(state, { preview = false, lang = 'ko' } = {}) {
    if (!resourceHud || !state) return;
    const low = state.battery_pct <= (data.resources?.low_battery_pct ?? 12), hot = state.temperature_c >= (data.resources?.hot_c ?? 60);
    resourceHud.classList.toggle('resource-alert', low || hot);
    const charge = Math.max(0, Math.min(100, state.battery_pct));
    const batteryLabel = lang === 'ko' ? `배터리${low ? ' 부족' : ''}` : `Battery${low ? ' low' : ''}`;
    const temperatureLabel = lang === 'ko' ? `온도${hot ? ' 높음' : ''}` : `Temperature${hot ? ' high' : ''}`;
    resourceHud.innerHTML = `<span class="resource-caption">${preview ? (lang === 'ko' ? '경로 미리보기' : 'Route preview') : (lang === 'ko' ? '현재 상태' : 'Current state')}</span><div class="resource-readings"><strong class="resource-battery${low ? ' is-critical' : ''}" aria-label="${batteryLabel} ${state.battery_pct.toFixed(1)}%"><svg viewBox="0 0 28 16" aria-hidden="true"><rect x="1" y="2" width="23" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M26 6v4" stroke="currentColor" stroke-width="2"/><rect class="battery-charge" x="3" y="4" width="${20 * charge / 100}" height="8" rx="0.5" fill="currentColor"/></svg>${state.battery_pct.toFixed(1)}%</strong><strong class="resource-temperature${hot ? ' is-critical' : ''}" aria-label="${temperatureLabel} ${state.temperature_c.toFixed(1)}°C"><svg viewBox="0 0 16 20" aria-hidden="true"><path d="M6 12V4a2 2 0 0 1 4 0v8a4 4 0 1 1-4 0Z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 7v8" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="15" r="2" fill="currentColor"/></svg>${state.temperature_c.toFixed(1)}°C</strong></div><small>${lang === 'ko' ? '시뮬레이션 추정값' : 'Simulated estimates'}${low || hot ? ` · ${[low ? batteryLabel : '', hot ? temperatureLabel : ''].filter(Boolean).join(' / ')}` : ''}</small>`;
  }
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e6eaf0');
  scene.fog = new THREE.Fog('#e6eaf0', 3.2, 7.5);   // 바닥 끝이 배경으로 흐려지게(카메라는 최대 3.6m)
  let envRT = null;   // 소프트웨어 그리기에서는 환경 조명을 만들지 않는다(만드는 데 가장 오래 걸림)
  if (!lite) {
    const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    envRT = pmrem.fromScene(room, 0.04);
    scene.environment = envRT.texture; scene.environmentIntensity = 0.35; pmrem.dispose(); room.dispose();
  }
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 20);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false; controls.zoomSpeed = 2.5; controls.minDistance = 0.8; controls.maxDistance = 3.6; controls.maxPolarAngle = Math.PI * 0.49;
  // 화면을 끌어 시점을 바꾼 횟수 기록용: 누르기만 하고 카메라가 움직이지 않았으면 세지 않고, 한 번 끌면 한 번으로 센다
  const camAtStart = new THREE.Vector3();
  const targetAtStart = new THREE.Vector3();
  controls.addEventListener('start', () => { camAtStart.copy(camera.position); targetAtStart.copy(controls.target); });
  controls.addEventListener('end', () => {
    if (camera.position.distanceTo(camAtStart) <= 1e-3) return;
    const before = camAtStart.clone().sub(targetAtStart), after = camera.position.clone().sub(controls.target);
    const zoomed = Math.abs(before.length() - after.length()) > 1e-2;
    const rotated = before.normalize().angleTo(after.normalize()) > 1e-3;
    // 핀치에는 작은 회전 변화가 함께 생길 수 있으므로 거리 변화가 있으면 확대·축소로 우선 분류한다.
    if (zoomed) opts.onViewChange?.('zoom');
    else if (rotated) opts.onViewChange?.('rotate');
  });
  let viewZoom=1;
  function setRouteView(cards) {
    // Frame the union, not the selected card: comparisons keep the same camera.
    if (data.id === 'C1' && data.tool.path_tcp) {
      const v = data.views.handover || data.views.back;
      const centerY = data.goals.reduce((sum, g) => sum + g.pos[1], 0) / data.goals.length;
      const end = toolTip(cards[0].q.at(-1), pathTcp);
      const side = end[1] < centerY ? -1 : 1;
      // Center the robot, and view the selected side from outside that side.
      // Mirror camera placement, never the robot/world or the candidate paths.
      const target = [0.28, centerY, 0.22];
      const pos = [target[0] + v.pos[0] - v.target[0], centerY + side * Math.abs(v.pos[1] - v.target[1]), target[2] + v.pos[2] - v.target[2]];
      viewZoom = v.zoom || 1;
      camera.zoom = Math.min(1, camera.aspect / 1.5) * viewZoom;
      camera.updateProjectionMatrix(); camera.position.copy(toThree(pos));
      controls.target.copy(toThree(target)); controls.update();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      return { pos, target, screenRight: [right.x, -right.z, right.y] };
    }
    const points = cards.flatMap(c => c.q.map(q => toolTip(q, pathTcp)));
    if (!points.length) return;
    const horizontalHandover=data.id==='C1'&&data.tool.path_tcp;
    if(horizontalHandover){
      for(const person of data.people){
        const head=person.parts.find(p=>p.c);
        if(head){points.push([head.c[0]+head.r,head.c[1],head.c[2]+head.r],[head.c[0],head.c[1]-.24,.30],[head.c[0],head.c[1]+.24,.30]);}
      }
      points.push([.15,0,.15]);
    }
    const lo = [0, 1, 2].map(i => Math.min(...points.map(p => p[i])));
    const hi = [0, 1, 2].map(i => Math.max(...points.map(p => p[i])));
    const target = lo.map((v, i) => (v + hi[i]) / 2);
    const span = Math.max(...hi.map((v, i) => v - lo[i]), 0.24);
    const distance = Math.max(0.85, span * 2.1);
    const curves=cards.map(c=>{
      const p=c.q.map(q=>toThree(toolTip(q,pathTcp))),length=[0];
      for(let i=1;i<p.length;i++)length.push(length.at(-1)+p[i].distanceTo(p[i-1]));
      return Array.from({length:25},(_,i)=>{
        const s=length.at(-1)*i/24;let k=1;while(k<length.length-1&&length[k]<s)k++;
        return p[k-1].clone().lerp(p[k],(s-length[k-1])/(length[k]-length[k-1]||1));
      });
    });
    const joints=linkFrames(cards[0].q[0]).map(f=>toThree([f[3],f[7],f[11]]));
    const blockers=joints.flatMap((p,i)=>i?[p,p.clone().lerp(joints[i-1],.5)]:[p]);
    // Choose a view using the separation of all candidates in screen space.
    // Frame every route together; never change angle on a card click.
    let best=null;
    const rightExcursion=cards.some(c=>c.design_intent==='right-excursion-return');
    for(const yaw of [-160,-125,-90,-55,-20,20,55,90,125,160])for(const elevation of [30,45,60,75]){
      if(horizontalHandover&&elevation>45)continue;
      if(rightExcursion&&yaw!==20)continue; // Keep the requested excursion on screen-right.
      const a=yaw*Math.PI/180,e=elevation*Math.PI/180;
      const pos=target.map((v,i)=>v+[Math.cos(a)*Math.cos(e),Math.sin(a)*Math.cos(e),Math.sin(e)][i]*distance);
      if(pos[0]>.78)continue; // Do not put the camera behind the seated person.
      const probe=new THREE.PerspectiveCamera(45,camera.aspect,.05,20);
      probe.position.copy(toThree(pos));probe.lookAt(toThree(target));
      probe.zoom=Math.min(1,camera.aspect/1.5)*1.55;probe.updateProjectionMatrix();probe.updateMatrixWorld();
      const projected=curves.map(c=>c.map(p=>p.clone().project(probe)));
      const context=points.map(p=>toThree(p).project(probe));
      const extent=Math.max(...[...projected.flat(),...context].flatMap(p=>[Math.abs(p.x),Math.abs(p.y)/.78]));
      probe.zoom*=.84/Math.max(extent,.25);probe.updateProjectionMatrix();
      const screen=curves.map(c=>c.map(p=>p.clone().project(probe)));
      const gaps=[];
      for(let i=0;i<screen.length;i++)for(let j=i+1;j<screen.length;j++)gaps.push(screen[i].slice(2,-2).reduce((s,p,k)=>s+Math.hypot(p.x-screen[j][k+2].x,p.y-screen[j][k+2].y),0)/21);
      const hiddenByCurve=[];
      for(const curve of curves){let hidden=0,total=0;for(const p of curve.slice(2,-2)){
        const ray=p.clone().sub(probe.position),length=ray.length();ray.normalize();total++;
        if(blockers.some(b=>{
          const along=b.clone().sub(probe.position).dot(ray);
          return along>0&&along<length-.09&&probe.position.clone().addScaledVector(ray,along).distanceTo(b)<.105;
        }))hidden++;
      }hiddenByCurve.push(hidden/total);}
      const score=Math.min(...gaps)+gaps.reduce((s,v)=>s+v,0)*.15-Math.max(...hiddenByCurve)*2;
      if(!best||score>best.score)best={pos,zoom:probe.zoom,score};
    }
    viewZoom=best.zoom/Math.min(1,camera.aspect/1.5);
    camera.zoom=best.zoom;camera.updateProjectionMatrix();
    camera.position.copy(toThree(best.pos));
    controls.target.copy(toThree(target));
    controls.update();
    const right=new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);
    return {pos:best.pos,target,screenRight:[right.x,-right.z,right.y]};
  }
  function setView(name) {
    const v = data.views[name] || data.views.back;
    viewZoom=v.zoom||1;camera.zoom=Math.min(1,camera.aspect/1.5)*viewZoom;camera.updateProjectionMatrix();
    camera.position.copy(toThree(v.pos)); controls.target.copy(toThree(v.target)); controls.update();
  }
  setView(data.defaultView || 'back');
  scene.add(new THREE.HemisphereLight('#ffffff', '#6f6658', 0.5));
  // 위쪽 비스듬한 빛 하나가 그림자를 드리운다. 그림자 범위는 작업대 크기에 맞춤(아래에서 정함)
  const sun = new THREE.DirectionalLight('#fff6ea', 1.7); sun.position.set(1.2, 2.6, 1.0);
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_PX, SHADOW_PX); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01;
  scene.add(sun, sun.target);

  const root = new THREE.Group();
  const pulsingWarnings = [];
  const collisionWarnings = [];
  root.rotation.x = -Math.PI / 2;   // 로봇 z(위) → three.js y(위)
  scene.add(root);

  // 받침이 놓인 면(로봇 좌표 z=0 이 윗면)
  const [sx, sy] = data.base.surface;
  const desk = new THREE.Mesh(new RoundedBoxGeometry(sx, sy, 0.04, 2, 0.01), mat('#b48a5c', { roughness: 0.75 }));
  desk.position.z = -0.02; desk.receiveShadow = true; root.add(desk);
  // 그림자 범위: 작업대와 그 위 사람·장애물이 들어가게(로봇 좌표 xy 반폭 + 여유, 높이 2m)
  const half = Math.max(sx, sy) / 2 + 0.6, sc = sun.shadow.camera;
  sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 0.1; sc.far = 8; sc.updateProjectionMatrix();
  decorate(root, data);
  if (data.id === 'E1') for (const g of data.goals) {
    const kit = new THREE.Group();
    const heading = Math.atan2(g.pos[1], g.pos[0]);
    kit.position.set(g.pos[0] + Math.cos(heading) * 0.18, g.pos[1] + Math.sin(heading) * 0.18, g.pos[2] - 0.065);
    kit.rotation.z = Math.atan2(g.pos[1], g.pos[0]);
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.11, 0.08, 2, 0.008), mat('#f4f5f3', { roughness: 0.65 }));
    kit.add(shade(body));
    const lid = new THREE.Mesh(new RoundedBoxGeometry(0.145, 0.115, 0.015, 2, 0.004), mat('#c6423d'));
    lid.position.z = 0.044; kit.add(shade(lid));
    for (const size of [[0.003, 0.050, 0.016], [0.003, 0.016, 0.050]]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(...size), mat('#c73131'));
      cross.position.x = -0.0715; kit.add(cross);
    }
    for (const y of [-0.035, 0.035]) {
      const latch = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.012, 0.022), mat('#7c858b', { metalness: 0.6 }));
      latch.position.set(-0.073, y, 0.022); kit.add(latch);
    }
    root.add(kit);
  }
  // 장애물(굵기와 크기는 충돌 계산 값 그대로)
  const colorOf = (o) => o.color || KIND_COLORS[o.kind] || OTHER_COLOR;
  for (const o of data.obstacles.rods) root.add(shade(rod(o.a, o.b, o.r, mat(colorOf(o), { metalness: 0.3, roughness: 0.45 }))));
  for (const b of data.obstacles.boxes) {
    if (b.kind === 'emergency-kit-bound') continue;
    // C4의 준비 물체는 경로 충돌 계산용 경계 상자이며 실제 화면에는 GLB 에셋을 그린다.
    if (b.kind === 'source-cup' || b.kind === 'source-glasses') continue;
    const size = b.max.map((v, i) => v - b.min[i]);
    const m = new THREE.Mesh(new RoundedBoxGeometry(...size, 2, Math.min(0.01, Math.min(...size) / 4)), mat(colorOf(b), { roughness: 0.65 }));
    m.position.set(...b.min.map((v, i) => v + size[i] / 2)); root.add(shade(m));
  }
  // 사람 모형: 충돌 계산과 같은 캡슐·구(모양은 그대로, 매끈한 곡면과 무광 재질만)
  const skin = mat(PERSON_COLOR, { roughness: 0.8, metalness: 0 });
  const collisionPeople = new THREE.Group(); root.add(collisionPeople);
  for (const h of data.people) for (const o of h.parts) {
    if (o.c) { const m = new THREE.Mesh(new THREE.SphereGeometry(o.r, 32, 24), skin); m.position.set(...o.c); collisionPeople.add(shade(m)); }
    else collisionPeople.add(shade(rod(o.a, o.b, o.r, skin)));
  }

  // 로봇 팔: 관절 계층을 먼저 만들고 메시는 내려받는 대로 붙인다
  const arm = buildArm();
  root.add(arm.links[0]);
  for (const sh of data.tool.shapes) arm.links[6].add(shade(toolShape(sh)));
  let disposed = false;
  const payloadGroups = new Map();
  const sourceItemGroups = new Map();
  let activePayload = null;
  const setPayload = (key) => {
    activePayload = key;
    for (const [name, group] of payloadGroups) group.visible = name === key;
    for (const [name, group] of sourceItemGroups) {
      if (name === 'capsule' && group.userData.pickedCapsule) {
        group.visible = true;
        const picked = group.userData.pickedCapsule;
        picked.visible = key !== 'capsule';
        const delivered = key === 'cup';
        for (const item of group.children) item.visible = delivered ? item === picked : item !== picked || key !== 'capsule';
        const dish = data.goals.find((g) => g.id === 'MED');
        if (delivered && dish) picked.position.set(dish.pos[0], dish.pos[1], -0.147);
        else if (picked.userData.sourcePosition) picked.position.copy(picked.userData.sourcePosition);
      } else group.visible = name !== key;
    }
  };
  if (data.id === 'C4') {
    const cupWarning = warningTriangle();
    cupWarning.position.set(-0.03, -0.63, 0.18);
    const cupWarningText = warningBadge('충돌 주의');
    cupWarningText.position.set(-0.03, -0.63, 0.132);
    cupWarning.visible = false; cupWarningText.visible = false;
    root.add(cupWarning, cupWarningText); pulsingWarnings.push(cupWarningText); collisionWarnings.push(cupWarning, cupWarningText);
    // 실제 캡슐보다 약간 크게(길이 3cm) 그려 휴대폰 화면에서도 약임을 알아볼 수 있게 한다.
    const capsule = new THREE.Group(), half = (color, x) => {
      // 기존 캡슐보다 정확히 1.5배 크게 표시한다(길이와 두께 모두 동일 배율).
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.0135, 8, 16), mat(color, { roughness: 0.35 }));
      m.rotation.z = Math.PI / 2; m.position.set(x, 0, 0.165); capsule.add(shade(m));
    };
    half('#f7f8fa', -0.00675); half('#e65050', 0.00675);
    capsule.visible = false; arm.links[6].add(capsule); payloadGroups.set('capsule', capsule);
    const sourceCapsules = new THREE.Group();
    const capsuleOffsets = [[0, 0, 0], [-0.042, 0.030, 0], [0.042, 0.030, 0], [-0.042, -0.030, 0], [0.042, -0.030, 0]];
    for (const [i, offset] of capsuleOffsets.entries()) {
      const item = capsule.clone(true);
      item.visible = true;
      item.rotation.z = (i - 2) * 0.32;
      item.position.set(-0.16 + offset[0], -0.63 + offset[1], -0.15 + offset[2]);
      item.userData.sourcePosition = item.position.clone();
      sourceCapsules.add(item);
      if (i === 0) sourceCapsules.userData.pickedCapsule = item;
    }
    root.add(sourceCapsules); sourceItemGroups.set('capsule', sourceCapsules);
  }
  if (data.id === 'C4') for (const asset of C4_ITEM_ASSETS) loadItemAsset(asset.url).then((gltf) => {
    if (disposed) return;
    const model = gltf.scene.clone(true);
    // 내려받은 에셋은 Y-up이다. 툴의 Z축에 세운 뒤 실제 물체 치수 안에 균일 비율로 맞춘다.
    model.rotation.x = Math.PI / 2;
    model.updateMatrixWorld(true);
    let bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3());
    const scale = Math.min(...asset.size.map((v, i) => v / Math.max([size.x, size.y, size.z][i], 1e-4)));
    model.scale.setScalar(scale); model.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.set(asset.center[0] - center.x, asset.center[1] - center.y, asset.center[2] - center.z);
    model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const payload = new THREE.Group();
    payload.add(model);
    // 컵은 그리퍼 안쪽에 파묻혀 보이지 않도록 손끝 방향으로 조금 내민다.
    if (asset.key === 'cup') payload.position.z = 0.12;
    if (asset.key === 'cup') {
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.002, 40),
        mat('#62bce5', { roughness: 0.12, metalness: 0, transparent: true, opacity: 0.82 }),
      );
      water.rotation.x = Math.PI / 2;
      water.position.set(asset.center[0], asset.center[1], asset.center[2] - 0.046);
      payload.add(water);
    }
    payload.visible = activePayload === asset.key;
    arm.links[6].add(payload); payloadGroups.set(asset.key, payload);
    const source = model.clone(true);
    const sourceCenter = asset.key === 'cup' ? [0.04, -0.63, 0.05]
      : asset.key === 'capsule' ? [0.18, 0.12, 0.018]
      : [0.09, -0.63, 0.018];
    source.updateMatrixWorld(true);
    let sourceBounds = new THREE.Box3().setFromObject(source);
    const sourceBoundsCenter = sourceBounds.getCenter(new THREE.Vector3());
    source.position.x += sourceCenter[0] - sourceBoundsCenter.x;
    source.position.y += sourceCenter[1] - sourceBoundsCenter.y;
    source.updateMatrixWorld(true);
    sourceBounds = new THREE.Box3().setFromObject(source);
    source.position.z += 0.003 - sourceBounds.min.z;
    source.updateMatrixWorld(true);
    const sourceGroup = new THREE.Group();
    sourceGroup.add(source);
    if (asset.key === 'cup') {
      sourceBounds = new THREE.Box3().setFromObject(source);
      const cupCenter = sourceBounds.getCenter(new THREE.Vector3());
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.002, 40),
        mat('#62bce5', { roughness: 0.12, metalness: 0, transparent: true, opacity: 0.82 }),
      );
      water.rotation.x = Math.PI / 2;
      water.position.set(cupCenter.x, cupCenter.y, sourceBounds.max.z - 0.016);
      sourceGroup.add(water);
    }
    sourceGroup.visible = activePayload !== asset.key;
    root.add(sourceGroup); sourceItemGroups.set(asset.key, sourceGroup);
  }, (e) => console.warn(`C4 item asset failed to load: ${asset.url}`, e));
  if (data.id === 'C1' && data.people.length) loadC1SeatedPerson().then((gltf) => {
    if (disposed) return;
    data.people.forEach((person) => {
      const head = person.parts.find((p) => p.c);
      if (!head) return;
      const figure = gltf.scene.clone(true);
      // 이전 C1 시각 에셋의 검증된 방향: Y-up GLB를 작업 좌표 Z-up으로 세우고 사람을 로봇 쪽으로 향하게 한다.
      figure.rotation.set(Math.PI / 2, -Math.PI / 2, 0);
      figure.updateMatrixWorld(true);
      let bounds = new THREE.Box3().setFromObject(figure), size = bounds.getSize(new THREE.Vector3());
      const points = person.parts.flatMap((p) => p.c ? [p.c] : [p.a, p.b]);
      const floorZ = Math.min(...points.map((p) => p[2]));
      const topZ = Math.max(...person.parts.filter((p) => p.c).map((p) => p.c[2] + p.r));
      figure.scale.setScalar((topZ - floorZ) / Math.max(size.z, 0.01));
      figure.updateMatrixWorld(true); bounds = new THREE.Box3().setFromObject(figure);
      const torso = person.parts.find((p) => !p.c) || { a: head.c, b: head.c };
      const targetX = (torso.a[0] + torso.b[0]) / 2, targetY = (torso.a[1] + torso.b[1]) / 2;
      const center = bounds.getCenter(new THREE.Vector3());
      figure.position.set(targetX - center.x, targetY - center.y, floorZ - 0.32 - bounds.min.z);
      figure.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      root.add(figure);
    });
    collisionPeople.visible = false;
  }, (e) => console.warn('C1 seated-person model failed to load', e));
  loadRobot().then((gltf) => {
    if (disposed) return;
    const parts = [];
    gltf.scene.clone(true).traverse((o) => { if (o.isMesh) parts.push(o); });
    for (const o of parts) {
      const k = Number(/^link_(\d)/.exec(o.name)?.[1] ?? /link_(\d)/.exec(o.parent?.name || '')?.[1]);
      if (!(k >= 0 && k <= 6)) continue;
      o.removeFromParent(); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
      o.userData.shared = true; o.castShadow = true; o.receiveShadow = true;
      arm.links[k].add(o);
    }
  }, (e) => console.error('robot model failed to load', e));

  // 목적지: 점, 이름, 칸으로 들어가는 방향(모든 후보가 같은 진입 직선)
  const goalMeshes = new Map();
  for (const g of data.goals) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.022, 20, 16), new THREE.MeshStandardMaterial({ color: '#8a94a6' }));
    m.position.set(...g.pos); if (data.id !== 'C4') root.add(m);
    const back = g.pos.map((v, i) => v - g.dir[i] * 0.1);
    const lane = rod(back, g.pos, 0.004, new THREE.MeshBasicMaterial({ color: '#8a94a6' })); if (data.id !== 'C4') root.add(lane);
    const tag = label(g.label || g.id); tag.position.set(g.pos[0], g.pos[1], g.pos[2] + 0.07); if (data.id !== 'C4') root.add(tag);
    if (data.id === 'C1') {
      tag.scale.x *= 0.8; tag.scale.y *= 0.8;
      // Small spheres resting on the tabletop, without approach/height rods.
      m.position.z = 0.022;
      lane.visible = false;
      tag.position.z = 0.065;
      const center = [0, 1].map(k => data.goals.reduce((s, item) => s + item.pos[k], 0) / data.goals.length);
      tag.position.x = center[0] + (g.pos[0] - center[0]) * 2.4;
      tag.position.y = center[1] + (g.pos[1] - center[1]) * 2.4;
    }
    goalMeshes.set(g.id, { mesh: m, lane, tag, g });
  }
  function setGoalFocus(id=null){
    for(const [key,{mesh,lane,tag}]of goalMeshes){
      mesh.visible=tag.visible=id===null||key===id;
      lane.visible=data.id!=='C1'&&(id===null||key===id);
      if(id!==null)tag.visible=false; // The start/end badge identifies the destination.
    }
  }
  if (data.id === 'C4') {
    const med = data.goals.find((g) => g.id === 'MED'), water = data.goals.find((g) => g.id === 'WATER');
    if (med) {
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.009, 48), mat('#e8f1f7', { roughness: 0.28 }));
      dish.rotation.x = Math.PI / 2; dish.position.set(med.pos[0], med.pos[1], 0.006); root.add(shade(dish));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.069, 0.006, 12, 48), mat('#6d91aa', { roughness: 0.35 }));
      rim.position.set(med.pos[0], med.pos[1], 0.013); root.add(shade(rim));
    }
    if (water) {
      const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.006, 40), mat('#6c8fa3', { roughness: 0.65 }));
      coaster.rotation.x = Math.PI / 2; coaster.position.set(water.pos[0], water.pos[1], 0.004); root.add(shade(coaster));
    }
  }
  let endpointTags = [];
  function showEndpoints(fromQ, toQ, names) {
    for (const tag of endpointTags) { root.remove(tag); tag.material.map.dispose(); tag.material.dispose(); }
    endpointTags = [];
    if (!fromQ || !toQ || !names) return;
    const from = toolTip(fromQ, pathTcp), to = toolTip(toQ, pathTcp);
    const dx = to[0] - from[0], dy = to[1] - from[1], n = Math.hypot(dx, dy) || 1;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const side = data.id === 'C1' ? [-right.x, right.z] : [-dy / n, dx / n], offset = data.id === 'C1' ? 0.12 : 0.15;
    for (const [p, text, kind, sign] of [[from, names.start, 'start', 1], [to, names.end, 'end', -1]]) {
      if (data.id === 'C1' && kind === 'end') continue;
      const tag = endpointLabel(text, kind);
      tag.position.set(p[0] + side[0] * offset * sign, p[1] + side[1] * offset * sign, p[2] + 0.025);
      root.add(tag); endpointTags.push(tag);
    }
  }
  function markOrder(order) {   // 이름은 그릴 때마다 g.label(화면 언어의 이름, main.js 가 넣음)에서 읽는다
    for (const [id, { mesh, lane, tag, g }] of goalMeshes) {
      const k = order.indexOf(id), color = k >= 0 ? (data.id === 'C1' ? '#f6cd35' : '#f28c28') : '#8a94a6';
      mesh.material.color.set(color); lane.material.color.set(color);
      if(data.id==='C1'){
        tag.visible=k<0;
        mesh.scale.setScalar(k>=0?1.3:1);
        mesh.position.z = 0.022 * (k>=0?1.3:1);
        if(k>=0)continue;
      }
      const fresh = label(k >= 0 ? String(k + 1) : g.label || g.id);
      tag.material.map.dispose(); tag.material.map = fresh.material.map; fresh.material.dispose();
    }
  }

  // 경로 선: 저장된 관절 경로를 따라가며 툴 끝 위치를 이어 그린다(재생과 같은 보간)
  const tipLine = (qs) => {
    const pts = [];
    for (let k = 1; k < qs.length; k++) for (let i = 0; i < 8; i++) pts.push(toolTip(qs[k - 1].map((v, j) => v + (qs[k][j] - v) * (i / 8)), pathTcp));
    pts.push(toolTip(qs[qs.length - 1], pathTcp));
    return pts.map((p) => new THREE.Vector3(...p));
  };
  let lines = [];
  // cands: [{id, q, common, color}]. 휴대폰에서도 보이게 지름 1.2cm 관으로 그리고, 진행 방향 화살표를 카드마다 다른 옮기기 구간(common 사이)의 가운데에 둔다
  // (모든 카드가 같은 이탈·진입 직선 위에 두면 카드끼리 다른 부분처럼 보이고 목적지 점과 겹침)
  function showCandidates(cands) {
    lines.forEach((l) => { root.remove(l); l.geometry.dispose(); l.material.dispose(); l.children.forEach((x) => x.geometry.dispose()); }); lines = [];
    for (const c of cands) {
      // A repeated first point produces a zero tangent and collapses the tube's
      // entire cross-section. Remove duplicates only in the display geometry.
      const pts = tipLine(c.q).filter((p, i, all) => !i || p.distanceToSquared(all[i - 1]) > 1e-12);
      if (pts.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 2, 0.006, 8, false), new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.9 }));
      const [k0, k1] = c.common || [0, c.q.length - 1], i = Math.min(pts.length - 2, Math.round(((k0 + k1) / 2) * 8));   // tipLine 은 저장 점 사이를 8 조각
      const dir = new THREE.Vector3().subVectors(pts[i + 1], pts[i]).normalize();
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.04, 16), tube.material);   // 재질은 관과 함께 씀(흐리게 할 때 같이 흐려짐)
      head.position.copy(pts[i]); head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      tube.add(head); tube.userData.id = c.id; root.add(tube); lines.push(tube);
    }
  }
  function highlight(id) {
    for (const l of lines) l.material.opacity = id == null || l.userData.id === id ? 0.95 : 0.18;
  }

  // 경로 재생: 경로 계산과 같은 시간 배분(lib/timing.js)으로 가감속까지 그대로 재생한다(speed 배속).
  // 화면이 가려져 프레임이 멈춰도 정해진 시간 뒤 타이머로 마무리한다.
  let anim = null, current = null, finishTimer = null, paused = false;
  const profiles = new Map();
  const profile = (c) => {
    if(!profiles.has(c.id)){
      const p=timeProfile(c.q);
      if(c.playback_dense_t?.length===p.denseT.length){p.denseT=[...c.playback_dense_t];p.t=p.at.map(index=>p.denseT[index]);}
      profiles.set(c.id,p);
    }
    return profiles.get(c.id);
  };
  function play(c, onDone, speed = 1, pausable = true) {   // c: { id, q } (카드나 소개 경로). pausable=false: 참가자가 시작하지 않은 자동 재생(일시정지 버튼을 보이지 않음)
    const prof = profile(c), naturalDuration = prof.denseT[prof.denseT.length - 1];
    if (Number.isFinite(c.playback_duration_s) && c.playback_duration_s > 0) speed *= naturalDuration / c.playback_duration_s;
    const dur = naturalDuration / speed, token = { pausable };
    const START_HOLD_MS = 1000;
    let t0 = performance.now() + START_HOLD_MS, pausedAt = null;
    clearTimeout(finishTimer); paused = false;
    current = token;
    arm.setPose(c.q[0]);
    opts.onPlaybackProgress?.({ card: c, progress: 0 });
    opts.onPlaybackState?.(pausable ? 'playing' : 'auto');
    const finish = () => {
      if (current !== token) return;   // 그 사이 다른 재생이 시작됨
      clearTimeout(finishTimer); current = null; anim = null; paused = false;
      arm.setPose(c.q[c.q.length - 1]); opts.onPlaybackProgress?.({ card: c, progress: 1 }); opts.onPlaybackState?.('idle'); onDone?.();
    };
    anim = (now) => {
      if (paused) return;   // 일시정지 중에는 팔을 그 자리에 둔다
      const sec = Math.min(Math.max((now - t0) / 1000, 0), dur) * speed;
      arm.setPose(poseAt(prof, sec));
      opts.onPlaybackProgress?.({ card: c, progress: sec / (dur * speed) });
      if (sec >= dur * speed) finish();
    };
    finishTimer = setTimeout(finish, START_HOLD_MS + dur * 1000 + 300);
    // 일시정지: 멈춘 시간만큼 시작 시각을 뒤로 밀어, 계속하면 멈춘 자리부터 이어서 재생한다.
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
    if (!current?.pausable) return false;
    if (paused) current.resume(); else current.pause();
    return paused;
  }
  arm.setPose(data.start.q);

  // 목적지 누르기: 누른 점에서 화면상 가장 가까운 목적지(TAP_PX 이내). 휴대폰 손가락 크기에 맞춤
  const TAP_PX = 42, v = new THREE.Vector3();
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
    camera.zoom = Math.min(1, camera.aspect / 1.5)*viewZoom;   // 전용 시점의 줌을 크기 변경 후에도 유지한다.
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  // 느린 기기 대비: 3D 가 보이기 시작한 뒤 LOW_N 프레임이나 LOW_WAIT ms 중 먼저 오는 때까지 프레임 간격을 모아, 중간값이 LOW_MS 를 넘으면
  // (약 30fps 아래) 그림자를 끄고 화소 배율을 1로 낮춰 가볍게 그린다(한 번만 판정)
  const LOW_N = 30, LOW_WAIT = 2000, LOW_MS = 34, gaps = [];
  let last = null, seen = 0, decided = false;
  const adapt = (now) => {
    if (decided || low) return;   // 이미 가볍게 그리는 중이면 다시 재지 않는다
    if (!container.clientWidth) { last = null; return; }   // 숨긴 동안(첫 화면)은 그리는 비용이 없어 재지 않는다
    if (last !== null) { gaps.push(now - last); seen += now - last; }
    last = now;
    if (gaps.length < LOW_N && seen < LOW_WAIT) return;
    decided = true;
    if (gaps.length && [...gaps].sort((a, b) => a - b)[gaps.length >> 1] > LOW_MS) {
      slowDevice = true;
      renderer.shadowMap.enabled = false; renderer.setPixelRatio(1); resize();
      scene.traverse((o) => { for (const m of [o.material].flat()) if (m) m.needsUpdate = true; });
      console.warn('slow device: shadows off, pixel ratio 1');
    }
  };
  renderer.setAnimationLoop((now) => {
    try { anim?.(now); } catch (e) { console.error('path playback failed', e); anim = null; }   // 재생 오류가 화면 갱신을 멈추지 않게
    for (const warning of pulsingWarnings) warning.material.opacity = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(now * 0.005));
    adapt(now); controls.update(); renderer.render(scene, camera);
  });

  // 장면 정리: 그리기 고리, 크기 감시, 시점 조작, 도형·재질·글자 그림, WebGL 문맥을 모두 놓고 캔버스를 뺀다
  function dispose() {
    disposed = true; stop();
    renderer.setAnimationLoop(null); ro.disconnect(); controls.dispose();
    const done = new Set();   // 같은 재질·도형을 여러 물체가 함께 쓰므로 한 번씩만 정리
    const once = (x) => { if (x && !done.has(x)) { done.add(x); x.map?.dispose(); x.dispose(); } };
    scene.traverse((o) => {
      if (o.userData.shared) return;
      once(o.geometry);
      for (const m of [o.material].flat()) once(m);
    });
    resourceHud?.remove(); envRT?.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
  }

  return { setPose: arm.setPose, setResources, setPayload, markOrder, setGoalFocus, showCandidates, showEndpoints, highlight, play, stop, togglePause, isPaused: () => paused, setView, setRouteView, setCollisionWarning: (visible) => collisionWarnings.forEach((x) => { x.visible = visible; }), dispose };
}
