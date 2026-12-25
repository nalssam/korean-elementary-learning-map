// 교사 화면과 학생 화면의 스크립트가 함께 쓰는 작은 도구.
// 화면에 넣는 글은 모두 textContent 로 넣는다. 별명과 의견은 학생이 쓴 글이라 HTML 로 읽히면 안 된다 (innerHTML 을 쓰지 않는다).
import { percent } from '#lib/live/tally.ts';

type Attrs = Record<string, string | boolean | undefined>;

/** 요소 하나. h('p', { class: 'lv-note' }, '글') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children);
  return node;
}

/** data-el="이름" 인 요소. 없으면 멈춘다 (페이지의 HTML 과 스크립트가 어긋난 것이다). */
export function part<T extends HTMLElement = HTMLElement>(root: ParentNode, name: string): T {
  const node = root.querySelector<T>(`[data-el="${name}"]`);
  if (!node) throw new Error(`화면에 data-el="${name}" 이 없습니다`);
  return node;
}

/**
 * 목록을 열쇠로 맞춘다. 이미 있는 요소는 그대로 두고 내용만 고친다.
 * 통째로 다시 그리면, 새 사람이 들어올 때마다 교사가 누르려던 단추의 초점이 사라진다.
 */
export function keyed<T>(parent: Element, items: readonly T[], key: (item: T) => string, make: (item: T) => HTMLElement, update: (node: HTMLElement, item: T) => void): void {
  const old = new Map<string, HTMLElement>();
  for (const child of parent.children) if (child instanceof HTMLElement && child.dataset.key !== undefined) old.set(child.dataset.key, child);
  let prev: Element | null = null;
  for (const item of items) {
    const k = key(item);
    let node = old.get(k);
    if (node) old.delete(k);
    else {
      node = make(item);
      node.dataset.key = k;
    }
    update(node, item);
    const want: Element | null = prev ? prev.nextElementSibling : parent.firstElementChild;
    if (want !== node) parent.insertBefore(node, want);
    prev = node;
  }
  for (const node of old.values()) node.remove();
}

export interface Bar {
  label: string;
  count: number;
  /** 줄 끝에 붙이는 꼬리표 ("정답", "내가 고른 것"). 색만으로 가리지 않으려고 글로 적는다. */
  tags?: string[];
  /** 굵은 테두리로 도드라지게 */
  strong?: boolean;
}

/** 보기마다 한 줄: 번호, 글, 막대, 사람 수와 비율. 교사 화면의 결과와 학생 화면의 투표 결과가 함께 쓴다. */
export function renderBars(list: HTMLElement, bars: readonly Bar[], unit = '명'): void {
  const total = bars.reduce((a, b) => a + b.count, 0);
  keyed(list, bars.map((bar, i) => ({ bar, i })), (x) => String(x.i), (x) => {
    const row = h('li', { class: 'lv-bar', 'data-tone': String(x.i % 6) },
      h('span', { class: 'lv-bar-no', 'aria-hidden': 'true' }, String(x.i + 1)),
      h('span', { class: 'lv-bar-label' }),
      h('span', { class: 'lv-bar-tags' }),
      h('span', { class: 'lv-bar-track', 'aria-hidden': 'true' }, h('span', { class: 'lv-bar-fill' })),
      h('span', { class: 'lv-bar-count' }),
    );
    return row;
  }, (row, x) => {
    const p = percent(x.bar.count, total);
    row.classList.toggle('is-strong', x.bar.strong === true);
    row.querySelector('.lv-bar-label')!.textContent = x.bar.label;
    row.querySelector('.lv-bar-count')!.textContent = `${x.bar.count}${unit} · ${p}%`;
    row.querySelector<HTMLElement>('.lv-bar-fill')!.style.width = `${p}%`;
    const tags = row.querySelector('.lv-bar-tags')!;
    const want = (x.bar.tags ?? []).join('|');
    if (tags.getAttribute('data-tags') !== want) {
      tags.setAttribute('data-tags', want);
      tags.replaceChildren(...(x.bar.tags ?? []).map((t) => h('span', { class: 'lv-tag' }, t)));
    }
  });
}

/** 화면 바꾸기: data-screen 이 name 인 것만 보이고, 그 화면의 제목으로 초점을 옮긴다 (화면 낭독기가 새 화면을 읽는다). */
export function showScreen(root: HTMLElement, name: string, focus = true): void {
  if (root.dataset.screen === name) return;
  root.dataset.screen = name;
  let shown: HTMLElement | undefined;
  for (const s of root.querySelectorAll<HTMLElement>('[data-screen-name]')) {
    const on = s.dataset.screenName === name;
    s.hidden = !on;
    if (on) shown = s;
  }
  if (!shown) throw new Error(`화면에 data-screen-name="${name}" 이 없습니다`);
  if (!focus) return;
  const title = shown.querySelector<HTMLElement>('h1, h2');
  if (title) {
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0 });
}

/** 묻는 창을 연다. 창을 띄우는 기능이 없는 브라우저(iPadOS 15.3 까지)에서는 그 자리에 펼친다. */
export function openDialog(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

/** 묻는 창을 닫는다 (열려 있지 않으면 아무 일도 하지 않는다) */
export function closeDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

/** 글을 파일로 내려 준다 (서버를 거치지 않는다) */
export function download(name: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
