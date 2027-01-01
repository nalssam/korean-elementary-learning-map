// 물음·보기·풀이가 단추 줄 위에 다 보이게 한다. 물음은 80자, 풀이는 200자까지 쓸 수 있어서 host.css 의 글씨로는 넘칠 때가 있다.
// 넘칠 때만 글씨를 한 단계씩 줄인다 (--live-fit). 보기의 글은 줄여도 28px 아래로 내려가지 않는다.

const STEPS = ['1', '0.9', '0.8', '0.7'];

/** 글씨를 처음 크기로 되돌린다 (의견의 벽, 마무리: 내용이 화면보다 길어도 되는 화면) */
export function unfitScreen(frame: HTMLElement): void {
  frame.style.removeProperty('--live-fit');
}

/** frame 은 화면의 틀이다. 틀의 높이는 적어도 창의 높이이고, 내용이 넘치면 그만큼 커진다. */
export function fitScreen(frame: HTMLElement): void {
  for (const step of STEPS) {
    frame.style.setProperty('--live-fit', step);
    if (frame.offsetHeight <= window.innerHeight) return;
  }
}
