// 화면 꺼짐 막기. 모둠 활동을 하는 동안 교사는 컴퓨터를 만지지 않는다. 그사이 화면 보호기가 켜지면 TV 의 활동 안내나 참여 코드가 사라진다.
//
//   const awake = keepAwake();      수업 화면을 열 때, 함께하기 방을 열거나 이어 열 때
//   awake.stop();                   방을 닫을 때. 창을 닫거나 다른 페이지로 가면 브라우저가 알아서 놓는다
//
// 교사 화면에만 쓴다. 학생 화면에는 배터리 때문에 넣지 않는다.
// 이 기능이 없는 브라우저(iPadOS 16.3 까지), 배터리가 적은 기기, 정책으로 막은 학교 컴퓨터에서는 아무 일도 하지 않는다: 화면이 평소처럼 꺼진다.

let wanted = false;
let asking = false;
let lock: WakeLockSentinel | undefined;

/** 화면이 꺼지지 않게 붙든다. 한 페이지에 하나만 건다: 두 번 불러도 하나이고, 어느 것으로든 stop() 하면 놓는다. */
export function keepAwake(): { stop(): void } {
  wanted = true;
  // 창을 내리거나 다른 탭으로 가면 브라우저가 놓아 버린다. 돌아오면 다시 건다. (같은 함수는 여러 번 달아도 하나다)
  document.addEventListener('visibilitychange', ask);
  void ask();
  return { stop };
}

function stop(): void {
  wanted = false;
  document.removeEventListener('visibilitychange', ask);
  drop();
}

function drop(): void {
  lock?.release().catch(() => {});
  lock = undefined;
}

async function ask(): Promise<void> {
  if (asking || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  asking = true;
  try {
    lock = await navigator.wakeLock?.request('screen');
  } catch { /* 배터리가 적거나 막혀 있다. 수업 중인 화면에 알릴 일이 아니다. 화면이 다시 보일 때 또 해 본다 */ }
  asking = false;
  // 기다리는 사이에 stop() 을 불렀으면 받자마자 놓는다
  if (!wanted) drop();
}
