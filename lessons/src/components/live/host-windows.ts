// 교사 화면의 머리에서 여는 작은 창 둘: 참여 방법(QR·코드·주소)과 들어온 사람.
// 단추에는 popovertarget 을, 창에는 popover 를 달아 두면 브라우저가 여닫는다: Esc 나 바깥 누르기로 닫히고, 닫히면 초점이 연 단추로 돌아온다.
// 그 기능이 없는 브라우저(iPadOS 16까지, 크롬 113까지)에서만 아래의 것이 같은 일을 한다. 창에 data-open 을 달면 live.css 가 보여 준다.

const NATIVE = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

const windows = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[popover]')];

function show(root: ParentNode, win: HTMLElement, open: boolean): void {
  win.toggleAttribute('data-open', open);
  const opener = root.querySelector<HTMLElement>(`[popovertarget="${win.id}"]:not([popovertargetaction])`);
  opener?.setAttribute('aria-expanded', String(open));
  if (open) win.querySelector<HTMLElement>('[autofocus]')?.focus({ preventScroll: true });
  else opener?.focus({ preventScroll: true });
}

/** root(화면의 틀) 안의 창과 단추를 잇는다 */
export function bindWindows(root: HTMLElement): void {
  if (NATIVE) return;
  const opened = () => windows(root).find((win) => win.hasAttribute('data-open'));
  root.addEventListener('click', (e) => {
    const target = e.target as Element;
    const button = target.closest<HTMLElement>('[popovertarget]');
    const now = opened();
    const next = button ? windows(root).find((win) => win.id === button.getAttribute('popovertarget')) : undefined;
    // 바깥을 눌렀으면 닫는다. 창 안을 누른 것은 그대로 둔다.
    if (now && (now === next || !now.contains(target))) show(root, now, false);
    if (next && next !== now) show(root, next, true);
  });
  document.addEventListener('keydown', (e) => {
    const now = opened();
    if (e.key === 'Escape' && now) show(root, now, false);
  });
}

/** 열려 있는 창을 닫는다 (방을 닫을 때) */
export function closeWindows(root: ParentNode): void {
  for (const win of windows(root)) {
    if (!NATIVE) win.removeAttribute('data-open');
    else if (win.matches(':popover-open')) win.hidePopover();
  }
}
