// 웹 활동의 브라우저 동작. PlayPage.astro 가 찍어 둔 카드와 자리를 움직인다.
//  <play-board>  : 분류하기(sort)·짝 맞추기(match)·그림에 이름표 놓기(place). 카드를 골라 상자나 빈칸에 놓는다.
//  <order-board> : 차례 맞추기(order). 줄을 골라 다른 자리로 옮긴다.
// 세 가지 손놀림이 모두 된다: 누르고 누르기(터치·마우스), 끌어 놓기, 키보드(Tab 으로 가서 Enter·Space, Esc 로 취소).
// 시간을 재지 않고, 아무것도 저장하거나 보내지 않는다 (docs/CONTRACT.md 9절).
// 점수(몇 개 가운데 몇 개)와 다 맞힌 뒤의 초록 상자는 data-scored 가 "true" 인 차시에서만 보여 준다. 움직이는 축하 효과는 어느 차시에도 없다.
// 다음에 누를 단추와 다음에 놓을 카드는 늘 화면 안에 있다: 다 놓으면 '확인하기'가 놓을 카드의 자리에 나오고,
// 확인한 뒤와 다시 할 때는 그 칸을 화면 위로 올린다 (휴대폰에서는 단추와 카드가 한 화면보다 멀리 떨어져 있다).

import { gradePlaced, nextOrder } from './logic.ts';
import { bring, inView } from './view.ts';

/** 키보드로 누른 클릭인가 (Enter·Space 로 누른 단추의 click 은 detail 이 0 이다). 그때만 초점을 다음 할 일로 옮긴다. */
const byKeyboard = (e: Event) => (e as MouseEvent).detail === 0;
const textOf = (el: Element) => (el.querySelector('.chip-btn, .row-btn')?.textContent ?? '').trim();
/** 아이에게 보이는 카드의 모습: 글, 그림이 있으면 그림까지. 이것이 같은 카드는 아이가 가릴 수 없다 (logic.ts 의 gradePlaced). */
const faceOf = (el: Element) => `${textOf(el)}\n${el.querySelector('img')?.getAttribute('src') ?? ''}`;

/** 이만큼(px) 안에서만 움직였으면 끈 것이 아니라 누른 것이다 */
const STILL = 6;
/** 끄는 동안 손가락이 화면의 위아래 끝에서 이만큼(px) 안에 있으면 화면이 저절로 밀린다. 끝에 가까울수록 빠르다. */
const EDGE = 80;
/** 저절로 밀리는 가장 빠른 빠르기 (밀리초마다 px) */
const CREEP = 0.9;

/**
 * 끌어 놓기. 마우스·펜은 바로 끌리고, 손가락은 잠깐(0.3초) 누르고 있어야 끌린다.
 * 손가락으로 바로 끌리게 하면 카드가 많은 휴대폰 화면에서 쓸어 넘기기(스크롤)를 할 수 없다. 누르고 누르기는 언제나 된다.
 * 꾹 눌렀다가 그대로 떼면 누른 것으로 친다 (tap). 꾹 누른 뒤에는 click 이 오지 않는 휴대폰이 있어 click 을 기다리지 않는다.
 */
function enableDrag(root: HTMLElement, opts: {
  grab: (t: HTMLElement) => HTMLElement | null;
  hover: (el: HTMLElement, under: HTMLElement | null) => void;
  drop: (el: HTMLElement, under: HTMLElement | null) => void;
  tap: (el: HTMLElement) => void;
}) {
  type S = { el: HTMLElement; id: number; x0: number; y0: number; x: number; y: number; dx: number; dy: number; touch: boolean; moved: boolean; timer?: number; ghost?: HTMLElement; frame?: number };
  let s: S | null = null;
  /** 이 시각까지 따라오는 click 하나를 버린다 (끌어 놓은 뒤, 꾹 누른 뒤). 버리지 않으면 방금 한 일을 되돌리거나 새로 나온 단추를 누른다. */
  let quietUntil = 0;

  const under = (x: number, y: number) => {
    const hit = document.elementFromPoint(x, y) as HTMLElement | null;
    return hit && root.contains(hit) ? hit : null;
  };
  const begin = () => {
    if (!s) return;
    const r = s.el.getBoundingClientRect();
    const ghost = s.el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('id');
    ghost.classList.add('ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${r.width}px`;
    // 그림 칸의 크기는 board 에 적혀 있다. body 로 옮긴 복사본도 같은 칸을 갖게 옮겨 적는다.
    const cs = getComputedStyle(s.el);
    for (const v of ['--box-w', '--box-h']) { const val = cs.getPropertyValue(v); if (val) ghost.style.setProperty(v, val); }
    s.dx = s.x0 - r.left;
    s.dy = s.y0 - r.top;
    ghost.style.left = `${r.left}px`;
    ghost.style.top = `${r.top}px`;
    document.body.append(ghost);
    s.ghost = ghost;
    s.el.classList.add('is-dragging');
    root.classList.add('is-dragging-any');
    s.frame = requestAnimationFrame((now) => creep(now, now));
  };
  /** 손가락이 화면 끝에 머무는 동안 화면을 민다. 손가락이 멈춰 있으면 pointermove 가 오지 않으므로, 밀 때마다 손가락 아래의 자리를 다시 잰다. */
  const creep = (now: number, before: number) => {
    if (!s?.ghost) return;
    const deep = s.y < EDGE ? s.y - EDGE : Math.max(0, s.y - (window.innerHeight - EDGE));
    if (deep && s.moved) {
      const from = window.scrollY;
      window.scrollBy(0, Math.max(-1, Math.min(1, deep / EDGE)) * CREEP * Math.min(now - before, 50));
      if (window.scrollY !== from) opts.hover(s.el, under(s.x, s.y));
    }
    s.frame = requestAnimationFrame((next) => creep(next, now));
  };
  const end = () => {
    if (!s) return;
    clearTimeout(s.timer);
    if (s.frame) cancelAnimationFrame(s.frame);
    s.ghost?.remove();
    s.el.classList.remove('is-dragging');
    root.classList.remove('is-dragging-any');
    opts.hover(s.el, null);
    s = null;
  };

  root.addEventListener('pointerdown', (e) => {
    quietUntil = 0;
    if (e.button !== 0 || s) return;
    const el = opts.grab(e.target as HTMLElement);
    if (!el) return;
    s = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: 0, dy: 0, touch: e.pointerType === 'touch', moved: false };
    if (s.touch) s.timer = window.setTimeout(begin, 300);
  });
  window.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    s.x = e.clientX;
    s.y = e.clientY;
    s.moved ||= Math.hypot(s.x - s.x0, s.y - s.y0) > STILL;
    if (!s.ghost) {
      if (!s.moved) return;
      // 손가락이 기다리기 전에 움직였으면 화면을 쓸어 넘기는 것이다
      if (s.touch) return end();
      begin();
    }
    s.ghost!.style.left = `${s.x - s.dx}px`;
    s.ghost!.style.top = `${s.y - s.dy}px`;
    opts.hover(s.el, under(s.x, s.y));
  });
  window.addEventListener('pointerup', (e) => {
    if (!s || e.pointerId !== s.id) return;
    const { el, ghost, moved } = s;
    const target = under(e.clientX, e.clientY);
    end();
    // 짧게 누른 것은 뒤따르는 click 이 다룬다 (키보드·화면 읽기의 누르기와 같은 길)
    if (!ghost) return;
    quietUntil = performance.now() + 500;
    if (moved) opts.drop(el, target);
    else opts.tap(el);
  });
  window.addEventListener('pointercancel', (e) => { if (s && e.pointerId === s.id) end(); });
  // 끄는 동안에는 화면이 함께 밀리지 않게 한다 (손가락)
  root.addEventListener('touchmove', (e) => { if (s?.ghost) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', (e) => { if (s) e.preventDefault(); });
  root.addEventListener('click', (e) => {
    if (byKeyboard(e) || performance.now() > quietUntil) return;
    quietUntil = 0;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}

/** 확인한 뒤에 하는 말. mark 는 화면 읽기에만 들리는 풀이(표를 붙였다는 것)다. */
interface Words { all: string; none: string; mark: string; next: string }

/**
 * 고른 카드 아래의 안내 칸, 확인하기·다시 해 보기, 결과. 두 판이 같이 쓴다.
 * 안내 칸(data-pickbar)은 화면에 떠 있지 않고 고른 카드 바로 다음 자리에 끼어든다. 그래서 어떤 카드도 가리지 않고,
 * 상자·빈칸이 화면 아래에 있어도 놓을 곳을 고른 카드 바로 아래에서 고를 수 있다 (휴대폰. docs/CONTRACT.md 9절).
 */
abstract class Board extends HTMLElement {
  protected picked: HTMLElement | null = null;
  /** 카드(줄)를 명세의 차례대로. data-item 이 그 번호다. */
  protected cards: HTMLElement[] = [];
  /** 이번 판에 늘어놓은 차례 (cards 의 번호) */
  private deal: number[] = [];
  /** 몇 번째 판인가 */
  private round = 1;
  /** 결과를 적는 자리에 처음 적혀 있던 글 ('넣을 카드') */
  private plain = '';
  /** 안내 칸을 담아 카드 목록 사이에 끼우는 줄. 목록(ul·ol)의 자식이어야 해서 li 로 감싼다. */
  private pickRow: HTMLLIElement | null = null;
  /** 안내 칸이 쉬는 자리 (고르지 않을 때) */
  private home: { parent: Node; next: Node | null } | null = null;
  protected get scored() { return this.dataset.scored === 'true'; }
  protected get total() { return Number(this.dataset.total); }
  protected $<T extends HTMLElement = HTMLElement>(sel: string) { return this.querySelector<T>(sel)!; }

  /** 화면 읽기가 듣는 결과 줄(role=status) */
  protected say(text: string) {
    this.classList.remove('is-told');
    this.$('[data-status]').textContent = text;
  }

  /** 카드를 세어 두고, 화면의 두 '확인하기'와 '다시 해 보기'를 듣는다. */
  protected setup(cards: HTMLElement[]) {
    this.deal = cards.map((c) => Number(c.dataset.item));
    this.cards = [...cards].sort((a, b) => Number(a.dataset.item) - Number(b.dataset.item));
    this.plain = this.$('[data-result]').textContent ?? '';
    for (const c of cards) c.querySelector('.chip-btn, .row-btn')!.setAttribute('aria-pressed', 'false');
    this.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.picked) { this.cancel(true); this.say('고르기를 취소했습니다.'); } });
    // 휴대폰을 돌리면 한 줄에 놓인 카드가 달라진다. 안내 칸을 고른 카드 아래로 다시 옮긴다.
    // (주소줄이 접혀 높이만 바뀐 것은 듣지 않는다. 밀고 있는 화면을 되돌리게 된다.)
    let width = window.innerWidth;
    window.addEventListener('resize', () => {
      if (width === window.innerWidth) return;
      width = window.innerWidth;
      if (!this.picked) return;
      const on = document.activeElement;
      this.pickbar(null);
      this.pickbar(this.picked);
      if (on instanceof HTMLElement && this.contains(on)) on.focus({ preventScroll: true });
    });
  }

  /** 다시 할 때의 카드. 판마다 새로 섞고, 붙었던 표를 뗀다. */
  protected redeal(): HTMLElement[] {
    this.deal = nextOrder(this.deal, this.dataset.seed!, ++this.round);
    this.headline(null);
    this.complete(false);
    for (const b of this.querySelectorAll<HTMLElement>('[data-again]')) b.hidden = true;
    return this.deal.map((k) => { this.setMark(this.cards[k], null); return this.cards[k]; });
  }

  /** 화면 위쪽의 제목 자리에 결과를 적는다. null 이면 처음 글로 돌린다. */
  protected headline(text: string | null) {
    const el = this.$('[data-result]');
    el.textContent = text ?? this.plain;
    el.classList.toggle('is-result', text !== null);
  }
  /** 다 맞혔으면 끝 상자(BoardEnd.astro)를 열고, 더 할 일이 없는 놓을 카드의 칸과 '확인하기'는 접는다. */
  private complete(on: boolean) {
    this.classList.toggle('is-complete', on);
    this.$('[data-end]').hidden = !on;
  }
  protected get isComplete() { return this.classList.contains('is-complete'); }

  /** 안내 칸을 고른 카드(after) 바로 다음에 펼치거나, 접어서 제자리로 돌려놓는다. */
  protected pickbar(after: HTMLElement | null) {
    const bar = this.$('[data-pickbar]');
    this.home ??= { parent: bar.parentNode!, next: bar.nextSibling };
    if (after) {
      if (!this.pickRow) {
        this.pickRow = document.createElement('li');
        this.pickRow.className = 'pick-slot';
        this.pickRow.setAttribute('role', 'none');
      }
      this.pickRow.append(bar);
      // 고른 카드와 같은 줄(눈에 보이는 줄)의 마지막 카드 뒤에 끼운다. 바로 뒤에 끼우면 옆 카드가 다음 줄로 밀려 자리가 바뀐다.
      let anchor = after;
      const top = after.getBoundingClientRect().top;
      for (let n = after.nextElementSibling; n instanceof HTMLElement && n !== this.pickRow; n = n.nextElementSibling) {
        if (Math.abs(n.getBoundingClientRect().top - top) > 2) break;
        anchor = n;
      }
      anchor.after(this.pickRow);
      bar.hidden = false;
      // 꼭지가 고른 카드의 가운데 아래를 가리키게 한다 (카드가 좁으면 왼쪽 끝 가까이)
      const a = after.getBoundingClientRect(), b = bar.getBoundingClientRect();
      bar.style.setProperty('--notch', `${Math.max(16, Math.min(a.left + Math.min(a.width / 2, 48) - b.left - 8, b.width - 32))}px`);
      // 고른 카드가 화면 맨 아래에 있었으면 안내 칸이 보이도록 조금 올린다
      bring(bar, 'near', 8);
    } else {
      bar.hidden = true;
      this.home.parent.insertBefore(bar, this.home.next);
      this.pickRow?.remove();
    }
    this.classList.toggle('is-picking', after !== null);
  }

  /** 고르기를 푼다. 고른 카드가 있었다면 결과 줄에 남은 '골랐습니다' 안내도 지운다. */
  protected unpick() {
    if (!this.picked) return this.pickbar(null);
    this.picked.querySelector('.chip-btn, .row-btn')?.setAttribute('aria-pressed', 'false');
    this.picked.classList.remove('is-picked');
    this.picked = null;
    this.pickbar(null);
    this.say('');
  }

  /**
   * 카드를 고른다. 눈에는 고른 카드 바로 아래 안내 칸이 보이고, 화면 읽기에는 결과 줄(role=status)이 읽힌다.
   * 고르는 동안 결과 줄은 눈에는 숨긴다 (안내 칸과 같은 일을 두 번 말하지 않게. play.css 의 .is-picking .board-status).
   */
  protected setPicked(el: HTMLElement, msg: string) {
    this.unpick();
    this.picked = el;
    el.classList.add('is-picked');
    el.querySelector('.chip-btn, .row-btn')?.setAttribute('aria-pressed', 'true');
    this.pickbar(el);
    this.say(msg);
  }

  /** '고르기 취소' 단추. 키보드로 눌렀으면 초점을 고른 카드로 돌려놓는다 (안내 칸이 접히면서 초점이 사라지지 않게). */
  protected cancel(key: boolean) {
    const btn = this.picked?.querySelector<HTMLElement>('.chip-btn, .row-btn');
    this.unpick();
    if (key) btn?.focus();
  }

  /** 다시 놓을 카드에 '다시'를 붙일까. 차례 맞추기는 줄마다 붙으면 어지러워서 맞은 줄에만 '맞음'을 붙이고 나머지는 점선으로만 둔다. */
  protected againTag = '다시';

  protected setMark(el: HTMLElement, state: 'ok' | 'again' | null) {
    el.classList.toggle('is-ok', state === 'ok');
    el.classList.toggle('is-again', state === 'again');
    const mark = el.querySelector('[data-mark]');
    if (mark) mark.textContent = state === 'ok' ? '맞음' : state === 'again' ? this.againTag : '';
    const why = el.querySelector<HTMLElement>('[data-why]');
    if (why) why.hidden = state !== 'ok' || !why.textContent;
  }

  /**
   * 확인한 결과를 알린다. 눈에는 화면 위쪽의 제목 자리에(다 맞혔으면 끝 상자에) 크게 보이고, 화면 읽기에는 결과 줄이 읽힌다.
   * 결과 줄은 눈에는 숨긴다 (같은 말이 화면에 두 번 보이지 않게. play.css 의 .is-told).
   * 몇 개 가운데 몇 개인지는 점수를 보여 주는 차시에서만 말한다.
   */
  protected report(ok: number, w: Words) {
    const done = ok === this.total;
    // 하나도 맞지 않았을 때 '0개가 맞았습니다'·'맞음 표시를 했습니다'는 어색하고 기를 꺾는다. 다시 해 볼 일만 말한다.
    const count = this.scored ? `${this.total}개 가운데 ${ok}개가 맞았습니다. ` : '';
    this.say(done ? w.all : ok === 0 ? w.none : `${count}${w.mark} ${w.next}`);
    this.headline(done ? null : ok === 0 ? w.none : `${count}${w.next}`);
    this.complete(done);
    for (const b of this.querySelectorAll<HTMLElement>('[data-again]')) b.hidden = false;
    this.classList.add('is-told');
  }

  /** 다 맞힌 뒤에 키보드의 초점이 갈 곳 */
  protected endButton() { return this.$('[data-end]').querySelector<HTMLElement>('a, button')!; }
}

class PlayBoard extends Board {
  private one = false;
  /** 카드마다 제 까닭 (cards 의 차례). 글이 같은 카드를 바꾸어 놓으면 놓은 자리의 까닭을 보여 준다. */
  private whys: string[] = [];

  connectedCallback() {
    // 짝 맞추기와 이름표 놓기는 한 자리에 하나만 들어간다. 분류하기의 상자에는 여럿이 들어간다.
    this.one = this.dataset.kind !== 'sort';
    this.setup(this.chips());
    this.whys = this.cards.map((c) => c.querySelector('[data-why]')?.textContent ?? '');
    this.addEventListener('click', (e) => this.onClick(e));
    enableDrag(this, {
      grab: (t) => { const c = t.closest<HTMLElement>('.chip'); return c && !c.classList.contains('is-ok') ? c : null; },
      hover: (_, under) => {
        const id = under ? this.targetAt(under) : null;
        for (const el of this.querySelectorAll<HTMLElement>('[data-target]')) el.classList.toggle('is-over', id !== null && el.dataset.target === id);
      },
      drop: (el, under) => {
        const id = under ? this.targetAt(under) : null;
        if (id !== null) this.place(el, id, false);
      },
      tap: (el) => this.press(el, false),
    });
    this.layoutPicture();
    this.update();
  }

  private drop(id: string) { return this.$(`[data-drop="${id}"]`); }
  private where(chip: HTMLElement) { return chip.parentElement!.dataset.drop!; }
  private chips() { return [...this.querySelectorAll<HTMLElement>('.chip')]; }
  /** 손가락·마우스 아래의 자리. 자리에 놓인 카드 위라면 그 카드의 자리다. */
  private targetAt(el: HTMLElement): string | null {
    const chip = el.closest<HTMLElement>('.chip');
    if (chip && !chip.classList.contains('ghost')) return this.where(chip);
    return el.closest<HTMLElement>('[data-target]')?.dataset.target ?? null;
  }

  private onClick(e: Event) {
    const t = e.target as HTMLElement;
    const key = byKeyboard(e);
    if (t.closest('[data-cancel]')) return this.cancel(key);
    if (t.closest('[data-check]')) return this.check(key);
    if (t.closest('[data-again]')) return this.again(key);
    // 안내 칸 안에서는 단추만 듣는다 (칸의 빈 곳을 누른 것을 그 칸이 끼어 있는 상자를 누른 것으로 읽지 않게)
    if (t.closest('[data-pickbar]') && !t.closest('button')) return;
    const chip = t.closest<HTMLElement>('.chip');
    if (chip) return this.press(chip, key);
    const target = t.closest<HTMLElement>('[data-target]');
    if (!target) return;
    const id = target.dataset.target!;
    if (this.picked) return this.place(this.picked, id, key);
    // 아무것도 고르지 않고 채워진 번호를 누르면 거기 놓인 이름표를 고른다
    const there = id !== 'tray' ? this.drop(id).querySelector<HTMLElement>('.chip') : null;
    if (there && !there.classList.contains('is-ok')) return this.pick(there);
    if (id !== 'tray') this.say(`먼저 ${this.dataset.noun}를 골라 봅시다.`);
  }

  /** 카드를 누른 것: 고르거나, 고른 것을 풀거나, 고른 카드가 있으면 이 카드가 놓인 자리에 놓는다. */
  private press(chip: HTMLElement, key: boolean) {
    if (this.picked && this.picked !== chip && this.where(chip) !== 'tray') return this.place(this.picked, this.where(chip), key);
    if (this.picked === chip) return this.unpick();
    this.pick(chip);
  }

  private pick(chip: HTMLElement) {
    if (chip.classList.contains('is-ok')) { this.say('이미 알맞게 놓은 것입니다.'); return; }
    this.setPicked(chip, `‘${textOf(chip)}’ ${this.dataset.noun}를 골랐습니다. ${this.dataset.prompt}`);
    for (const b of this.querySelectorAll<HTMLElement>('[data-back]')) b.hidden = this.where(chip) === 'tray';
  }

  protected unpick() {
    super.unpick();
    for (const b of this.querySelectorAll<HTMLElement>('[data-back]')) b.hidden = true;
  }

  private place(chip: HTMLElement, id: string, key: boolean) {
    if (id === this.where(chip)) { this.unpick(); return; }
    const noun = this.dataset.noun;
    // 놓은 일을 결과 줄(role=status)에 적는다. 화면 읽기는 이것으로 카드가 어디에 들어갔는지 듣는다.
    let said = `‘${textOf(chip)}’ ${noun}를 ${this.drop(id).dataset.said}.`;
    if (this.one && id !== 'tray') {
      const there = this.drop(id).querySelector<HTMLElement>('.chip');
      if (there?.classList.contains('is-ok')) { this.say('그 자리에는 이미 알맞은 것이 놓여 있습니다.'); return; }
      if (there) {
        this.setMark(there, null);
        this.drop('tray').append(there);
        said += ` 있던 ‘${textOf(there)}’ ${noun}는 처음 자리로 돌아갔습니다.`;
      }
    }
    this.setMark(chip, null);
    this.drop(id).append(chip);
    this.unpick();
    this.say(said);
    this.update();
    const next = this.drop('tray').querySelector<HTMLElement>('.chip-btn');
    // 키보드로 놓았으면 다음에 놓을 카드로, 다 놓았으면 확인하기로 초점을 옮긴다
    if (key) (next ?? this.$('[data-check]')).focus();
    if (!next) this.showCheck();
  }

  /** 다 놓았으면 '확인하기'가 보이게 한다. 위아래 두 단추가 모두 화면 밖이면 가까운 쪽으로 민다. */
  private showCheck() {
    const btns = [...this.querySelectorAll<HTMLElement>('[data-check]')];
    if (btns.some(inView)) return;
    const away = (b: HTMLElement) => { const r = b.getBoundingClientRect(); return r.top < 0 ? -r.top : r.bottom - window.innerHeight; };
    bring(btns.sort((a, b) => away(a) - away(b))[0], 'near');
  }

  private update() {
    const left = this.drop('tray').querySelectorAll('.chip').length;
    this.classList.toggle('tray-done', left === 0);
    for (const slot of this.querySelectorAll<HTMLElement>('.slot')) {
      const chip = slot.querySelector<HTMLElement>('.chip');
      slot.querySelector<HTMLElement>('.slot-empty')!.hidden = !!chip;
      slot.classList.toggle('is-filled', !!chip);
    }
    for (const m of this.querySelectorAll<HTMLElement>('.marker')) {
      const chip = this.drop(m.dataset.target!).querySelector<HTMLElement>('.chip');
      const no = Number(m.dataset.target) + 1;
      m.classList.toggle('is-filled', !!chip);
      m.classList.toggle('is-ok', !!chip?.classList.contains('is-ok'));
      m.setAttribute('aria-label', chip ? `${no}번 자리: ${textOf(chip)}` : `${no}번 자리에 놓기`);
    }
    const done = this.chips().every((c) => c.classList.contains('is-ok'));
    for (const b of this.querySelectorAll('[data-check]')) b.setAttribute('aria-disabled', String(left > 0 || done));
    // 남은 카드를 모두 놓았으면 '남은 카드를 다시 놓아 봅시다'는 지난 말이다
    if (left === 0) this.headline(null);
  }

  private check(key: boolean) {
    this.unpick();
    const noun = this.dataset.noun;
    if (this.drop('tray').querySelector('.chip')) return this.say(`${noun}를 모두 놓은 뒤에 확인해 봅시다.`);
    if (this.isComplete) return;
    const match = gradePlaced(this.cards.map((c) => ({ face: faceOf(c), answer: c.dataset.answer!, at: this.where(c), ok: c.classList.contains('is-ok') })));
    for (const chip of this.chips()) {
      const m = match[this.cards.indexOf(chip)];
      if (m >= 0) { this.setWhy(chip, this.whys[m]); this.setMark(chip, 'ok'); }
      else { this.setMark(chip, 'again'); this.drop('tray').append(chip); }
    }
    this.update();
    this.report(match.filter((m) => m >= 0).length, {
      all: '모두 알맞게 놓았습니다.',
      none: `아직 알맞은 자리에 놓인 것이 없습니다. ${noun}를 다시 놓아 봅시다.`,
      mark: '알맞게 놓은 것에 맞음 표시를 했습니다.',
      next: `남은 ${noun}를 다시 놓아 봅시다.`,
    });
    if (key) (this.drop('tray').querySelector<HTMLElement>('.chip-btn') ?? this.endButton()).focus({ preventScroll: true });
    this.raise();
  }

  /**
   * 다음에 볼 칸(놓을 카드, 다 맞혔으면 끝 상자)을 화면 맨 위로 올린다.
   * 그림에 이름표를 놓는 활동은 그림의 번호를 보아야 하므로, 그림과 첫 이름표가 한 화면에 들어오면 그림부터 보인다.
   */
  private raise() {
    const box = this.isComplete ? this.$('[data-end]') : this.$('.tray');
    const last = box.querySelector('.chip') ?? box;
    const pic = this.querySelector('.place-pic');
    const fits = pic && last.getBoundingClientRect().bottom - pic.getBoundingClientRect().top <= window.innerHeight - 32;
    bring(fits ? pic : box, 'top');
  }

  /** 카드에 붙일 까닭을 바꾼다. 까닭의 자리가 없던 카드에는 만든다. */
  private setWhy(chip: HTMLElement, text: string) {
    let el = chip.querySelector<HTMLElement>('[data-why]');
    if (!el) {
      if (!text) return;
      el = document.createElement('span');
      el.className = 'chip-why';
      el.dataset.why = '';
      chip.querySelector('.chip-state')!.append(el);
    }
    el.textContent = text;
  }

  private again(key: boolean) {
    this.unpick();
    this.drop('tray').append(...this.redeal());
    this.update();
    this.say(`${this.dataset.noun}를 섞어 처음 자리로 돌려놓았습니다.`);
    if (key) this.drop('tray').querySelector<HTMLElement>('.chip-btn')?.focus({ preventScroll: true });
    this.raise();
  }

  /**
   * 그림 위 번호 자리를 그림의 크기에 맞춘다. 번호는 그림의 왼쪽 위에서 잰 백분율(x, y)에 놓인다 (9절).
   * 그림은 Media.astro 가 출처 표시와 함께 찍으므로, 번호를 담은 판을 그림(img)의 상자에 겹친다.
   */
  private layoutPicture() {
    const img = this.querySelector<HTMLImageElement>('.place-pic img');
    const layer = this.querySelector<HTMLElement>('[data-layer]');
    if (!img || !layer) return;
    const fit = () => {
      layer.style.left = `${img.offsetLeft}px`;
      layer.style.top = `${img.offsetTop}px`;
      layer.style.width = `${img.offsetWidth}px`;
      layer.style.height = `${img.offsetHeight}px`;
      layer.classList.toggle('is-ready', img.offsetWidth > 0);
    };
    new ResizeObserver(fit).observe(img);
    img.addEventListener('load', fit);
    fit();
  }
}

class OrderBoard extends Board {
  protected againTag = '';

  connectedCallback() {
    this.setup(this.rows());
    this.addEventListener('click', (e) => this.onClick(e));
    enableDrag(this, {
      grab: (t) => (this.isComplete || t.closest('.row-arrow') ? null : t.closest<HTMLElement>('.row')),
      hover: (el, under) => {
        const row = under?.closest<HTMLElement>('.row') ?? null;
        for (const r of this.rows()) r.classList.toggle('is-over', r === row && r !== el);
      },
      drop: (el, under) => {
        const row = under?.closest<HTMLElement>('.row');
        if (row && row !== el) this.moveTo(el, this.rows().indexOf(row), false);
      },
      tap: (el) => this.press(el, false),
    });
    this.update();
  }

  private rows() { return [...this.querySelectorAll<HTMLElement>('.order-list .row')]; }
  private list() { return this.$('.order-list'); }

  private onClick(e: Event) {
    const t = e.target as HTMLElement;
    const key = byKeyboard(e);
    if (t.closest('[data-cancel]')) return this.cancel(key);
    if (t.closest('[data-check]')) return this.check(key);
    if (t.closest('[data-again]')) return this.again(key);
    const row = t.closest<HTMLElement>('.row');
    if (!row) return;
    // 다 맞힌 줄은 움직이지 않는다 (맞게 놓은 카드처럼). 다시 하려면 '다시 해 보기'를 누른다.
    if (this.isComplete) return this.say('이미 알맞은 차례로 놓은 것입니다.');
    const arrow = t.closest<HTMLElement>('.row-arrow');
    if (arrow) {
      if (arrow.getAttribute('aria-disabled') === 'true') return;
      this.unpick();
      const i = this.rows().indexOf(row);
      this.moveTo(row, i + (arrow.hasAttribute('data-up') ? -1 : 1), false);
      // 옮긴 줄의 같은 화살표에 초점을 남긴다 (끝에 닿았으면 반대쪽 화살표로)
      const same = row.querySelector<HTMLElement>(arrow.hasAttribute('data-up') ? '[data-up]' : '[data-down]')!;
      const other = row.querySelector<HTMLElement>(arrow.hasAttribute('data-up') ? '[data-down]' : '[data-up]')!;
      (same.getAttribute('aria-disabled') === 'true' ? other : same).focus();
      return;
    }
    this.press(row, key);
  }

  /** 줄을 누른 것: 고르거나, 고른 것을 풀거나, 고른 줄을 이 줄의 자리로 옮긴다. */
  private press(row: HTMLElement, key: boolean) {
    if (this.picked && this.picked !== row) return this.moveTo(this.picked, this.rows().indexOf(row), key);
    if (this.picked === row) return this.unpick();
    this.setPicked(row, `‘${textOf(row)}’ 카드를 골랐습니다. ${this.dataset.prompt}`);
  }

  private moveTo(row: HTMLElement, index: number, key: boolean) {
    const rows = this.rows();
    const from = rows.indexOf(row);
    if (index < 0 || index >= rows.length || index === from) { this.unpick(); return; }
    const ref = rows[index];
    // 아래로 옮기면 그 줄의 뒤에, 위로 옮기면 그 줄의 앞에 들어간다
    this.list().insertBefore(row, index > from ? ref.nextSibling : ref);
    for (const r of this.rows()) this.setMark(r, null);
    this.unpick();
    this.update();
    this.say(`‘${textOf(row)}’ 카드를 ${index + 1}번째 자리로 옮겼습니다.`);
    if (key) row.querySelector<HTMLElement>('.row-btn')!.focus();
  }

  private update() {
    const rows = this.rows();
    rows.forEach((r, i) => {
      r.querySelector('.row-no')!.textContent = String(i + 1);
      r.querySelector('[data-up]')!.setAttribute('aria-disabled', String(i === 0));
      r.querySelector('[data-down]')!.setAttribute('aria-disabled', String(i === rows.length - 1));
    });
  }

  private check(key: boolean) {
    this.unpick();
    if (this.isComplete) return;
    const rows = this.rows();
    const match = gradePlaced(rows.map((r, i) => ({ face: faceOf(r), answer: r.dataset.item!, at: String(i) })));
    rows.forEach((r, i) => this.setMark(r, match[i] >= 0 ? 'ok' : 'again'));
    this.report(match.filter((m) => m >= 0).length, {
      all: '모두 알맞은 차례로 놓았습니다.',
      none: '아직 알맞은 자리에 있는 카드가 없습니다. 카드의 자리를 바꿔 봅시다.',
      mark: '알맞은 자리에 있는 카드에 맞음 표시를 했습니다.',
      next: '나머지 카드의 자리를 바꿔 봅시다.',
    });
    if (key) (rows.find((r) => r.classList.contains('is-again'))?.querySelector<HTMLElement>('.row-btn') ?? this.endButton()).focus({ preventScroll: true });
    this.raise();
  }

  /** 결과와 첫 줄부터 보이게 화면을 올린다. */
  private raise() {
    bring(this.isComplete ? this.$('[data-end]') : this.$('[data-result]').textContent ? this.$('[data-result]') : this.$('.order-first'), 'top');
  }

  private again(key: boolean) {
    this.unpick();
    this.list().append(...this.redeal());
    this.update();
    this.say('카드를 다시 섞었습니다.');
    if (key) this.rows()[0].querySelector<HTMLElement>('.row-btn')!.focus({ preventScroll: true });
    this.raise();
  }
}

customElements.define('play-board', PlayBoard);
customElements.define('order-board', OrderBoard);
