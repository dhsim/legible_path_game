// 재생 상태 → 일시정지 버튼 모양. 상태는 src/scene.js 가 알려 준다.
//   idle: 재생 없음 / auto: 참가자가 시작하지 않은 자동 재생(작업 소개의 반복 시연, 결과 화면이 열릴 때 처음 한 번 보여 주는 재생) /
//   playing: 참가자가 시작한 재생 중 / paused: 일시정지 중
// 버튼은 참가자가 시작한 재생(카드 미리 보기, 고른 경로 이동, 결과 화면의 '다시 보기' 단추)에서만 보인다. 소개와 결과 화면에서 그냥 돌아가는 동작에는 두지 않는다.
export const PLAYBACK_STATES = ['idle', 'auto', 'playing', 'paused'];

export function pauseButton(state) {
  if (!PLAYBACK_STATES.includes(state)) throw new Error(`unknown playback state: ${state}`);
  return { visible: state === 'playing' || state === 'paused', paused: state === 'paused' };
}
