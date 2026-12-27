// 배움 지도(/map/, R67)의 화면 동작: 고른 단원의 안내만 보이고, 지도에서 앞뒤로 이어진 단원에 표와 선을 단다.
// 이어진 단원은 안내 안의 링크에서 읽는다 (자료를 두 번 싣지 않는다). 브라우저에 저장하거나 밖으로 보내는 것은 없다.

const MARK = { before: '앞에서 배운 것', after: '다음에 배울 것' } as const;
type Side = keyof typeof MARK;

export function wireMap(root: HTMLElement): void {
  const boxes = [...root.querySelectorAll<HTMLAnchorElement>('.mp-unit')];
  const panels = [...root.querySelectorAll<HTMLElement>('.mp-panel')];
  const board = root.querySelector<HTMLElement>('.mp-board')!;
  const svg = root.querySelector<SVGSVGElement>('.mp-lines')!;
  const known = (id: string) => panels.some((p) => p.id === id);
  if (panels.length === 0) return;
  let now = '';

  const boxOf = (id: string) => boxes.find((b) => b.dataset.unit === id);
  const linked = (id: string, side: Side): string[] =>
    [...document.querySelectorAll<HTMLAnchorElement>(`#${id} [data-side="${side}"] a[href^="#u-"]`)].map((a) => a.hash.slice(1));
  /** 안내가 지도 옆에 있는가 (넓은 화면). 아래에 있으면 고른 다음 그리로 내려간다. */
  const beside = () => root.querySelector<HTMLElement>('.mp-panels')!.getBoundingClientRect().left > board.getBoundingClientRect().right - 1;

  /** 안내가 화면보다 길면 위로 밀려 올라가 끝까지 보이게 한다 (안쪽에 스크롤을 두지 않는다) */
  function settle(): void {
    const side = root.querySelector<HTMLElement>('.mp-panels')!;
    const gap = 16;
    side.style.setProperty('--mp-top', `${Math.min(gap, window.innerHeight - side.scrollHeight - gap)}px`);
  }

  function draw(): void {
    settle();
    svg.replaceChildren();
    const from = boxOf(now);
    if (!from || !beside()) return;
    const base = board.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${base.width} ${base.height}`);
    for (const side of ['before', 'after'] as const) {
      for (const id of linked(now, side)) {
        const other = boxOf(id);
        if (!other) continue;
        const [a, b] = (side === 'before' ? [other, from] : [from, other]).map((el) => el.getBoundingClientRect());
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const y = (r: DOMRect) => r.top - base.top + r.height / 2;
        // 같은 학년 안이면 상자의 왼쪽으로 돌아 나가고, 학년이 다르면 오른쪽 끝에서 왼쪽 끝으로 잇는다
        const same = Math.abs(a.left - b.left) < 4;
        const x1 = (same ? a.left : a.right) - base.left;
        const x2 = b.left - base.left;
        const bend = same ? -Math.min(28, x1) : Math.max(24, (x2 - x1) / 2);
        path.setAttribute('d', `M${x1} ${y(a)} C${x1 + bend} ${y(a)} ${same ? x2 + bend : x2 - bend} ${y(b)} ${x2} ${y(b)}`);
        path.dataset.side = side;
        svg.append(path);
      }
    }
  }

  function pick(id: string): void {
    now = id;
    for (const p of panels) p.hidden = p.id !== id;
    const sides = new Map<string, Side>([...linked(id, 'before').map((x) => [x, 'before'] as const), ...linked(id, 'after').map((x) => [x, 'after'] as const)]);
    for (const b of boxes) {
      const key = b.dataset.unit!;
      const side = sides.get(key);
      const state = key === id ? 'on' : side ?? 'off';
      b.dataset.state = state;
      if (key === id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
      b.querySelector('.mp-unit-mark')!.textContent = key === id ? '고른 단원' : side ? MARK[side] : '';
    }
    draw();
  }

  root.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#u-"]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = a.hash.slice(1);
    if (!known(id)) return;
    e.preventDefault();
    history.replaceState(history.state, '', a.hash);
    const inside = !!a.closest('.mp-panel');
    pick(id);
    const panel = document.getElementById(id)!;
    if (!beside()) panel.scrollIntoView({ block: 'start' });
    // 안내 안의 링크를 누르면 그 링크가 사라지므로 새 안내로 초점을 옮긴다. 지도에서 누르면 초점을 그 상자에 두고, 아래로 내려간 때만 옮긴다.
    if (inside || !beside()) panel.focus({ preventScroll: true });
  });
  window.addEventListener('hashchange', () => { if (known(location.hash.slice(1))) pick(location.hash.slice(1)); });
  new ResizeObserver(() => draw()).observe(board);
  window.addEventListener('resize', settle);
  void document.fonts?.ready.then(draw);

  root.dataset.ready = '';
  const asked = location.hash.slice(1);
  // 안내가 옆에 있는 화면에서는 첫 단원을 골라 두고, 아래에 있는 화면에서는 고를 때까지 지도만 보인다
  const first = () => { if (!now && beside()) pick(panels[0].id); };
  for (const p of panels) p.hidden = true;
  if (known(asked)) pick(asked);
  first();
  window.addEventListener('resize', first);
  if (known(asked) && !beside()) document.getElementById(asked)!.scrollIntoView({ block: 'start' });
}
