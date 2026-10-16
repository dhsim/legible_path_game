// 두산 M0609 기구학. 값은 두산 공식 공개 모델에서 옮겼다(라이선스와 출처는 public/models/m0609/LICENSE.txt).
// ref: https://github.com/DoosanRobotics/doosan-robot2/blob/6c5f3ba622bfa9d6f9cffebf21fa44f57db55b48/dsr_description2/xacro/macro.m0609.white.xacro
// ref: https://github.com/DoosanRobotics/doosan-robot2/blob/6c5f3ba622bfa9d6f9cffebf21fa44f57db55b48/dsr_moveit2/dsr_moveit_config_m0609/config/joint_limits.yaml
// 좌표: 로봇 받침 기준, 단위 m, z 가 위. 관절은 모두 자기 좌표계의 z 축 회전(rad).

// 관절마다 부모 링크 기준 원점 xyz 와 rpy(URDF 규칙: R = Rz(yaw)·Ry(pitch)·Rx(roll)). 1.571 은 원본 표기 그대로.
export const JOINTS = [
  { xyz: [0, 0, 0.1345], rpy: [0, 0, 0] },
  { xyz: [0, 0.0062, 0], rpy: [0, -1.571, -1.571] },
  { xyz: [0.411, 0, 0], rpy: [0, 0, 1.571] },
  { xyz: [0, -0.368, 0], rpy: [1.571, 0, 0] },
  { xyz: [0, 0, 0], rpy: [-1.571, 0, 0] },
  { xyz: [0, -0.121, 0], rpy: [1.571, 0, 0] },
];
// 관절 한계(rad). J1·J3·J4·J6 은 실제 로봇 사양(공식 URDF, 회사 기구학 표와 같음: J3 ±150°, 나머지 ±360°).
// J2(±95°)·J5(±135°) 는 몸 뒤로 넘어가거나 손목이 팔뚝 쪽으로 접히는 자세를 막도록 MoveIt 설정값을 쓴다.
// MoveIt 의 J1·J4·J6 ±180°, J3 ±125° 는 계획 편의값이라 칸에서 빠져나오며 팔꿈치를 접는 경로가 막혀 쓰지 않는다.
export const LIMITS = [6.2832, 1.6581, 2.618, 6.2832, 2.3562, 6.2832];
// 최대 속도(rad/s)는 MoveIt 설정. 가속도는 같은 설정에서 속도와 같은 값을 쓴다.
export const VEL = [2.618, 2.618, 3.14, 3.927, 3.927, 3.927];
export const ACC = VEL;
// 게임용 단순 툴: 플랜지(link_6 원점)에서 z 방향으로 나온 막대. 실제 두산 부품이 아닌 콘셉트.
export const TOOL_LEN = 0.10;
export const TOOL_R = 0.012;   // 툴 막대 반지름(화면과 충돌 계산이 같이 씀)

// 4x4 행렬은 길이 16 배열(행 우선)
const mul = (a, b) => {
  const r = new Array(16).fill(0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j];
  return r;
};
function origin({ xyz: [x, y, z], rpy: [r, p, w] }) {
  const cr = Math.cos(r), sr = Math.sin(r), cp = Math.cos(p), sp = Math.sin(p), cw = Math.cos(w), sw = Math.sin(w);
  return [
    cw * cp, cw * sp * sr - sw * cr, cw * sp * cr + sw * sr, x,
    sw * cp, sw * sp * sr + cw * cr, sw * sp * cr - cw * sr, y,
    -sp, cp * sr, cp * cr, z,
    0, 0, 0, 1,
  ];
}
const ORIGINS = JOINTS.map(origin);
const rotZ = (q) => { const c = Math.cos(q), s = Math.sin(q); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };

// 링크 좌표계 7개(받침, link_1..link_6)를 받침 기준으로 돌려준다.
export function linkFrames(q) {
  const frames = [[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]];
  for (let i = 0; i < 6; i++) frames.push(mul(mul(frames[i], ORIGINS[i]), rotZ(q[i])));
  return frames;
}
// 좌표계 T 에서 본 점 p 를 받침 기준으로
export const apply = (T, [x, y, z]) => [T[0] * x + T[1] * y + T[2] * z + T[3], T[4] * x + T[5] * y + T[6] * z + T[7], T[8] * x + T[9] * y + T[10] * z + T[11]];

export const flange = (q) => apply(linkFrames(q)[6], [0, 0, 0]);
export const toolTip = (q) => apply(linkFrames(q)[6], [0, 0, TOOL_LEN]);
export const withinLimits = (q) => q.every((v, i) => Math.abs(v) <= LIMITS[i]);
