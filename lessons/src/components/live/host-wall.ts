// 의견의 벽 (교사 화면). 진행 화면과 마무리 화면이 같은 요소를 옮겨 가며 쓴다.
//
// 이 화면은 교실 TV 에 떠 있다. 그래서 의견을 셋으로 가른다.
//   벽에 붙는 것   새것이 맨 위. 누르면 한 편씩 크게 본다.
//   확인할 의견    거친 말이나 전화번호의 꼴이 있는 것(flagText). 거절하지 않고 붙잡아 두었다가 교사가 펴 보고 올리거나 지운다. 바른 글도 걸릴 수 있다.
//   가린 의견      교사가 가린 것. 벽에서 빼고 별명 없이 맨 아래에 접어 둔다.
//
// 자리를 지키는 때: 마우스나 키보드 초점이 벽 위에 있거나, 한 편을 크게 보거나, 벽을 아래로 내려 읽는 동안에는 새 의견을 끼워 넣지 않는다.
// 카드가 밀리면 교사가 누르려던 것이 아닌 의견을 가리게 된다. 기다리는 것은 '새 의견 n개' 단추로 알린다.
import type { Post } from '#lib/live/model.ts';
import { wall, wordCounts } from '#lib/live/tally.ts';
import type { Players, Posts } from '#lib/live/tally.ts';
import { flagText } from '#lib/live/validate.ts';
import { closeDialog, h, keyed, openDialog, part } from './dom.ts';

export interface Card {
  id: string;
  post: Post;
  name: string;
  /** 들어온 차례 (0부터). 카드의 색을 정한다: 새 의견이 위에 붙어도 있던 카드의 색이 바뀌지 않는다. */
  no: number;
}

export interface Sorted { shown: Card[]; held: Card[]; hidden: Card[] }

/** 의견을 가른다. opened 는 확인할 의견 가운데 교사가 벽에 올린 것의 id 다. 저마다 들어온 차례다. */
export function sortCards(posts: Posts, players: Players, opened: ReadonlySet<string>): Sorted {
  const out: Sorted = { shown: [], held: [], hidden: [] };
  wall(posts, players).forEach((w, no) => {
    const to = w.post.hidden ? out.hidden : !opened.has(w.id) && !flagText(w.post.text).ok ? out.held : out.shown;
    to.push({ ...w, no });
  });
  return out;
}

/** 새로 붙은 카드에 굵은 테두리를 두는 시간 (ms) */
const NEW_MS = 2000;
/** 화면 낭독기에 읽어 주는 의견의 첫머리 (글자 수) */
const HEAD = 15;

const head = (text: string): string => ([...text].length > HEAD ? `${[...text].slice(0, HEAD).join('')}…` : text);
// :focus-visible 을 모르는 브라우저(iPadOS 15.3 까지)에서는 초점이 있기만 하면 자리를 지킨다
const byKeyboard = (node: Element): boolean => {
  try { return node.matches(':focus-visible'); } catch { return true; }
};

export class Wall {
  #root: HTMLElement;
  #again: () => void;
  /** 벽과 '새 의견 n개' 단추를 싼 자리. 마우스가 이 안에 있는 동안 벽이 움직이지 않는다. */
  #area: HTMLElement;
  #list: HTMLElement;
  #dialog: HTMLDialogElement;
  /** 지금 벽에 붙은 것의 id. 보이는 차례(새것이 앞)다. */
  #order: string[] = [];
  #cards = new Map<string, Card>();
  #drawn = false;
  /** 기다리는 새 의견의 수 */
  #waiting = 0;
  #hover = false;
  /** 크게 보는 의견의 id */
  #big: string | undefined;

  /** again 은 벽을 다시 그리게 하는 함수다. 기다리던 의견을 붙일 때 부른다. */
  constructor(root: HTMLElement, again: () => void) {
    this.#root = root;
    this.#again = again;
    this.#area = part(root, 'wall-area');
    this.#list = part(root, 'wall');
    this.#dialog = part<HTMLDialogElement>(root, 'post-dialog');
    // 손가락은 떼고 나면 어디에도 있지 않다. 마우스일 때만 센다.
    this.#area.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.#hover = true; });
    this.#area.addEventListener('pointerleave', () => { this.#hover = false; again(); });
    this.#area.addEventListener('focusout', () => setTimeout(again));
    // 확인할 의견을 펴거나 창의 크기가 바뀌면 붙들어 둔 높이를 풀어 다시 잰다
    const loosen = (): void => { part(root, 'wall-tools').style.height = ''; };
    part(root, 'held-fold').addEventListener('toggle', loosen);
    window.addEventListener('resize', loosen);
    // 아래로 내려 읽다가 벽의 맨 위로 돌아오면 기다리던 것을 붙인다
    document.addEventListener('scroll', () => { if (this.#waiting > 0 && !this.#scrolled()) again(); }, { passive: true });
    this.#dialog.addEventListener('close', () => { this.#big = undefined; again(); });
    this.#dialog.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (step) this.move(step);
    });
  }

  /** 다른 방, 다른 물음의 벽을 새로 시작한다 */
  reset(): void {
    this.#order = [];
    this.#cards.clear();
    this.#drawn = false;
    this.#waiting = 0;
    this.#hover = false;
    this.#big = undefined;
    closeDialog(this.#dialog);
    this.#list.replaceChildren();
  }

  /** ready 는 방의 사람과 의견을 처음 들었는가다. 그때까지 그린 것은 치지 않는다: 이어 연 방의 의견이 모두 새것으로 보인다. */
  render(box: HTMLElement, posts: Posts, players: Players, opened: ReadonlySet<string>, ready: boolean): Sorted {
    const wallBox = part(this.#root, 'wall-box');
    if (wallBox.parentElement !== box) {
      // 다른 화면으로 옮기면 마우스가 떠났다는 소식이 오지 않는다
      box.append(wallBox);
      this.#hover = false;
    }
    wallBox.hidden = false;
    const sorted = sortCards(posts, players, opened);
    this.#cards = new Map(sorted.shown.map((c) => [c.id, c]));

    // 벽
    const still = this.#order.filter((id) => this.#cards.has(id));
    const next = sorted.shown.map((c) => c.id).reverse();
    const frozen = still.length > 0 && this.#frozen();
    this.#waiting = frozen ? next.length - still.length : 0;
    const fresh = this.#drawn ? new Set(next.filter((id) => !still.includes(id))) : new Set<string>();
    this.#order = frozen ? still : next;
    this.#drawn = ready;
    // 벽 위의 줄(낱말, 확인할 의견)이 늘거나 줄어도 벽이 밀린다. 자리를 지키는 동안에는 그 줄의 높이도 붙들어 둔다.
    const tools = part(this.#root, 'wall-tools');
    if (!frozen) tools.style.height = '';
    else if (!tools.style.height) tools.style.height = `${tools.offsetHeight}px`;
    tools.toggleAttribute('data-still', frozen);
    // 편수가 늘면 열을 늘린다: 3 → 4 → 5
    this.#list.dataset.columns = String(this.#order.length > 20 ? 5 : this.#order.length > 9 ? 4 : 3);
    keyed(this.#list, this.#order, (id) => id, (id) => h('li', { class: 'lv-card' },
      h('button', { type: 'button', class: 'lv-card-text', 'data-act': 'post-open', 'data-id': id, 'aria-haspopup': 'dialog' }),
      h('div', { class: 'lv-card-foot' },
        h('span', { class: 'lv-card-name' }),
        h('button', { type: 'button', class: 'lv-card-hide', 'data-act': 'hide', 'data-id': id }, '가리기'),
      ),
    ), (node, id) => {
      const card = this.#cards.get(id)!;
      const text = card.post.text;
      node.dataset.tone = String(card.no % 6);
      node.querySelector('.lv-card-text')!.textContent = text;
      node.querySelector('.lv-card-name')!.textContent = card.name;
      node.querySelector('.lv-card-hide')!.setAttribute('aria-label', `가리기: ${head(text)}`);
      if (fresh.has(id) && !node.classList.contains('is-new')) {
        node.classList.add('is-new');
        setTimeout(() => node.classList.remove('is-new'), NEW_MS);
      }
    });
    const more = part(this.#root, 'wall-more');
    more.hidden = this.#waiting === 0;
    more.textContent = `새 의견 ${this.#waiting}개`;
    part(this.#root, 'wall-empty').hidden = sorted.shown.length + sorted.held.length + sorted.hidden.length > 0;

    // 접어 둔 것 둘
    this.#fold('held', '확인할 의견', sorted.held, [['post-allow', '벽에 올리기'], ['post-remove', '지우기']]);
    this.#fold('hidden', '가린 의견', sorted.hidden, [['unhide', '다시 보이기'], ['post-remove', '지우기']]);

    // 낱말: 벽에 붙은 것에서만 센다
    const words = wordCounts(Object.fromEntries(this.#order.map((id) => [id, this.#cards.get(id)!.post])), players);
    part(this.#root, 'words').replaceChildren(...words.map((w) => h('li', {}, w.word, h('span', { class: 'visually-hidden' }, ', '), h('b', {}, `${w.count}`), h('span', { class: 'visually-hidden' }, '번'))));
    part(this.#root, 'words-box').hidden = words.length === 0;
    this.#drawBig();
    return sorted;
  }

  /** 접어 둔 목록 하나. 글은 폈을 때만 보인다. 별명은 적지 않는다. 단추의 이름에는 글을 옮기지 않고 몇 번째인지만 적는다. */
  #fold(name: string, title: string, cards: readonly Card[], acts: readonly (readonly [string, string])[]): void {
    const fold = part<HTMLDetailsElement>(this.#root, `${name}-fold`);
    fold.hidden = cards.length === 0;
    if (cards.length === 0) fold.open = false;
    part(this.#root, `${name}-count`).textContent = `${title} ${cards.length}개`;
    keyed(part(this.#root, `${name}-list`), cards, (c) => c.id, (c) => h('li', {},
      h('p', {}),
      h('div', { class: 'lv-fold-acts' }, ...acts.map(([act, label]) => h('button', { type: 'button', class: 'lv-btn lv-btn-small', 'data-act': act, 'data-id': c.id }, label))),
    ), (node, c) => {
      node.querySelector('p')!.textContent = c.post.text;
      for (const button of node.querySelectorAll('button')) button.setAttribute('aria-label', `${button.textContent}: ${cards.indexOf(c) + 1}번째 ${title}`);
    });
  }

  /** 벽의 맨 윗줄이 화면 밖으로 올라가 있는가 (전자칠판에서 손가락으로 내려 읽는 때) */
  #scrolled(): boolean {
    return this.#list.getBoundingClientRect().top < 0;
  }

  /** 새 의견을 끼워 넣지 않고 자리를 지킬 때인가 */
  #frozen(): boolean {
    const at = document.activeElement;
    return this.#hover || this.#big !== undefined || this.#scrolled() || (!!at && this.#area.contains(at) && byKeyboard(at));
  }

  /** 기다리던 새 의견을 붙이고 벽의 맨 위를 보인다. 키보드로 눌렀으면 초점은 맨 위의 새 의견으로 간다 (누른 단추는 사라진다). */
  flush(): void {
    const at = document.activeElement;
    const keys = at instanceof HTMLElement && this.#area.contains(at) && byKeyboard(at);
    if (at instanceof HTMLElement && this.#area.contains(at)) at.blur();
    this.#hover = false;
    window.scrollTo({ top: 0 });
    this.#again();
    if (keys) this.#list.querySelector<HTMLElement>('.lv-card-text')?.focus({ preventScroll: true });
  }

  // ───── 한 편 크게 보기 ─────

  open(id: string): void {
    if (!this.#cards.has(id)) return;
    this.#big = id;
    this.#drawBig();
    openDialog(this.#dialog);
  }

  /** 앞(-1)이나 다음(1) 의견으로 */
  move(step: number): void {
    const id = this.#big && this.#order[this.#order.indexOf(this.#big) + step];
    if (!id) return;
    this.#big = id;
    this.#drawBig();
  }

  /** 지금 크게 보는 의견. 가리려고 누르면 그다음 것으로 넘긴다 (TV 에서 곧바로 사라진다). */
  takeBig(): string | undefined {
    const id = this.#big;
    if (!id) return undefined;
    const at = this.#order.indexOf(id);
    this.#big = this.#order[at + 1] ?? this.#order[at - 1];
    if (this.#big) this.#drawBig();
    else this.close();
    return id;
  }

  close(): void {
    closeDialog(this.#dialog);
    // 창을 띄우는 기능이 없는 브라우저에서는 close 이벤트가 오지 않는다
    this.#big = undefined;
  }

  #drawBig(): void {
    const card = this.#big ? this.#cards.get(this.#big) : undefined;
    if (!card) {
      if (this.#big) this.close();
      return;
    }
    const at = this.#order.indexOf(card.id);
    this.#dialog.dataset.tone = String(card.no % 6);
    part(this.#dialog, 'post-no').textContent = `의견 ${at + 1} / ${this.#order.length}`;
    part(this.#dialog, 'post-text').textContent = card.post.text;
    part(this.#dialog, 'post-name').textContent = card.name;
    for (const [name, step] of [['post-prev', -1], ['post-next', 1]] as const) {
      const button = part(this.#dialog, name);
      if (this.#order[at + step]) button.removeAttribute('aria-disabled');
      else button.setAttribute('aria-disabled', 'true');
    }
  }
}
