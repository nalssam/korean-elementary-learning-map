// 장 위에 뜨는 창: 학생 페이지 QR(Q), 그림 크게 보기(Z), 수업 순서(O).
//
// 한 번에 하나만 열린다. 열린 동안 뒤의 것(장, 조작 단추, 메모)은 inert 라서 누를 수도 초점을 받을 수도 없고, 다음·이전 글쇠도 장을 넘기지 않는다.
// 여는 글쇠를 다시 누르거나, Esc, [data-close] 단추, 창 바깥([data-panel] 이 아닌 자리) 누르기로 닫는다.

export interface Layer {
  el: HTMLElement;
  /** 여닫는 글쇠 (한글 자판의 같은 자리까지) */
  keys: string;
  /** 조작 단추 줄에서 이 창을 여는 단추 */
  button: HTMLElement;
  /** 열기 직전에 채운다. 보여 줄 것이 없으면 false 를 돌려주고, 그러면 열지 않는다 */
  opening?(): boolean;
  closed?(): void;
  /** 열린 동안 누른 다음(1)·이전(-1) 글쇠 */
  turn?(by: 1 | -1): void;
}

export function createLayers(behind: HTMLElement[]) {
  let now: Layer | undefined;
  /** 열기 전에 초점이 있던 곳 */
  let back: HTMLElement | null = null;

  const focused = () => document.activeElement as HTMLElement | null;
  const cover = (on: boolean) => { for (const el of behind) el.toggleAttribute('inert', on); };
  const focusIn = () => now?.el.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true });

  function open(layer: Layer) {
    if (now || layer.opening?.() === false) return;
    now = layer;
    back = focused();
    layer.el.hidden = false;
    layer.button.setAttribute('aria-pressed', 'true');
    focusIn();
    cover(true);
  }
  function close() {
    if (!now) return;
    const layer = now;
    now = undefined;
    layer.el.hidden = true;
    layer.button.setAttribute('aria-pressed', 'false');
    // inert 를 먼저 푼다. inert 인 것은 초점을 받지 못해 초점이 갈 곳을 잃는다
    cover(false);
    if (back && back !== document.body) back.focus({ preventScroll: true }); else focused()?.blur();
    back = null;
    layer.closed?.();
  }
  /** 창 하나를 맡는다: 바깥 누르기와 닫기 단추를 듣는다 */
  function add(layer: Layer): Layer {
    layer.el.addEventListener('click', (e) => {
      const at = e.target as HTMLElement;
      if (at.closest('[data-close]') || !at.closest('[data-panel]')) close();
    });
    return layer;
  }
  // inert 를 모르는 브라우저(iPadOS 15.4, Chromium 101 까지)에서 초점이 뒤로 새면 창으로 되돌린다
  document.addEventListener('focusin', (e) => { if (now && !now.el.contains(e.target as Node)) focusIn(); });

  return { add, open, close, /** 열린 창 */ get now() { return now; } };
}
