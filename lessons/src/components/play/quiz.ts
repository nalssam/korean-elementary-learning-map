// 확인 퀴즈의 브라우저 동작. QuizPage.astro 가 찍어 둔 문항을 한 문제씩 보여 주고 맞고 틀림과 풀이를 보여 준다.
// 아무것도 저장하지 않고 아무 데도 보내지 않는다 (docs/CONTRACT.md 9절). 새로 고치면 처음부터다.
// 점수와 맞고 틀림 칸은 data-scored 가 "true" 인 차시(scored(lesson))에서만 끝 화면에 보여 준다 (그 밖의 차시에는 그 자리가 찍혀 있지 않다).
// 별·시간 재기·움직이는 축하 효과는 어느 차시에도 없다.
// 한 판에 문항마다 한 번 답한다. 끝나면 틀린 문제만, 또는 처음부터 다시 풀 수 있다. 다시 풀 때는 보기를 섞는다
// (첫 판은 섞지 않는다: 교사 안내, 수업 화면, PPTX 가 같은 번호를 쓴다).
import { judgeShort, nextOrder } from './logic.ts';
import { bring } from './view.ts';

/** 단추에 적힌 답을 풀이에 옮겨 적을 글로: OX 는 표시와 읽는 말, 보기는 지금 화면의 번호와 글("2번 …") */
function answerOf(btn: Element): HTMLElement {
  const b = document.createElement('b');
  const mark = btn.querySelector('.ox-mark');
  if (!mark) { b.textContent = btn.querySelector('.choice-text')!.textContent; return b; }
  const glyph = document.createElement('span');
  glyph.className = 'answer-mark';
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = mark.textContent;
  const say = document.createElement('span');
  say.className = 'answer-say';
  say.textContent = btn.querySelector('.ox-say')!.textContent;
  b.append(glyph, ' ', say);
  return b;
}
const plain = (text: string) => { const b = document.createElement('b'); b.textContent = text; return b; };

class QuizRunner extends HTMLElement {
  private group = 0;
  /** 이번 판에 풀 문제와, 그 가운데 지금 몇 번째인지 */
  private run: HTMLElement[] = [];
  private at = 0;
  /** 문제마다 가장 나중에 푼 결과. 틀린 문제만 다시 풀면 그 문제의 것만 바뀐다. 끝 화면에 보여 줄 때만 쓰고 어디에도 남기지 않는다. */
  private results = new Map<HTMLElement, boolean>();
  /** 문제마다 지금까지 몇 번 물었는지 (두 번째부터 보기를 섞는다) */
  private asked = new Map<HTMLElement, number>();

  connectedCallback() {
    this.addEventListener('click', (e) => this.onClick(e));
    this.addEventListener('submit', (e) => this.onSubmit(e));
    const groups = this.groups();
    // 안내 페이지가 "#3" 처럼 차시를 붙여 열면 그 차시 문제로 바로 간다
    const fromHash = Number(location.hash.slice(1));
    if (groups.includes(fromHash)) this.start(fromHash, false);
    else if (this.querySelector('[data-screen="pick"]')) this.show(this.querySelector('[data-screen="pick"]')!, false);
    else this.start(groups[0], false);
  }

  private groups(): number[] {
    return [...new Set([...this.querySelectorAll<HTMLElement>('.q')].map((q) => Number(q.dataset.group)))];
  }
  /** 지금 푸는 차시의 문제 전부 */
  private questions(): HTMLElement[] {
    return [...this.querySelectorAll<HTMLElement>(`.q[data-group="${this.group}"]`)];
  }

  /** 화면 하나만 보인다. 키보드·화면 읽기 사용자가 새 화면의 처음을 듣도록 제목으로 초점을 옮긴다 (처음 열 때는 옮기지 않는다). */
  private show(screen: HTMLElement, focus = true) {
    for (const s of this.querySelectorAll<HTMLElement>('[data-screen]')) s.classList.toggle('is-current', s === screen);
    if (focus) {
      const title = screen.querySelector<HTMLElement>('.q-text, .quiz-screen-title');
      title?.focus({ preventScroll: true });
      bring(screen, 'top');
    }
  }

  /** 차시 하나를 처음부터 푼다. */
  private start(group: number, focus = true) {
    this.group = group;
    this.results.clear();
    this.play(this.questions(), focus);
  }

  private play(run: HTMLElement[], focus = true) {
    this.run = run;
    this.at = 0;
    for (const q of run) this.reset(q);
    this.ask(focus);
  }

  /** 이번 판의 at 번째 문제를 보인다. 틀린 문제만 풀 때는 몇 문제 가운데 몇 번째인지가 처음과 다르므로 머리를 다시 적는다. */
  private ask(focus = true) {
    const q = this.run[this.at], no = this.at + 1, all = this.run.length;
    q.querySelector('[data-at]')!.replaceChildren(plain(String(no)), ` / ${all}`);
    q.querySelector('[data-at-say]')!.textContent = `${all}문제 가운데 ${no}번 문제`;
    q.querySelector('[data-steps]')!.replaceChildren(...this.run.map((_, k) => {
      const li = document.createElement('li');
      li.className = k < this.at ? 'done' : k === this.at ? 'now' : '';
      return li;
    }));
    q.querySelector('[data-next]')!.textContent = no < all ? '다음 문제' : '끝내기';
    this.show(q, focus);
  }

  private reset(q: HTMLElement) {
    delete q.dataset.done;
    delete q.dataset.near;
    for (const b of q.querySelectorAll<HTMLButtonElement>('.ans')) {
      b.disabled = false;
      b.classList.remove('is-right', 'is-wrong', 'is-dim');
      b.removeAttribute('aria-pressed');
      b.querySelector('[data-tag]')!.textContent = '';
    }
    const input = q.querySelector<HTMLInputElement>('.short-input');
    if (input) {
      input.value = '';
      input.readOnly = false;
      input.classList.remove('is-right', 'is-wrong');
      q.querySelector<HTMLButtonElement>('.short-submit')!.hidden = false;
      q.querySelector('[data-hint]')!.textContent = '';
    }
    q.querySelector<HTMLElement>('[data-feedback]')!.hidden = true;
    const times = (this.asked.get(q) ?? 0) + 1;
    this.asked.set(q, times);
    if (times > 1) this.shuffle(q, times);
  }

  /** 보기를 새로 섞고 화면의 차례대로 번호를 다시 매긴다 (자리를 외워 맞히지 않게). 정답은 data-value 로 가리므로 채점은 그대로다. */
  private shuffle(q: HTMLElement, times: number) {
    const list = q.querySelector('.choices');
    if (!list) return;
    const now = [...list.children];
    const no = (li: Element) => Number(li.querySelector<HTMLElement>('.ans')!.dataset.value) - 1;
    const byValue = [...now].sort((a, b) => no(a) - no(b));
    const order = nextOrder(now.map(no), `${this.dataset.seed}#${q.dataset.group}-${q.dataset.index}`, times);
    list.append(...order.map((k) => byValue[k]));
    [...list.children].forEach((li, i) => {
      li.querySelector('.choice-no')!.textContent = String(i + 1);
      li.querySelector('[data-no-say]')!.textContent = `${i + 1}번 `;
    });
  }

  private onClick(e: Event) {
    const t = e.target as HTMLElement;
    const start = t.closest<HTMLElement>('[data-start]');
    if (start) return this.start(Number(start.dataset.start));
    if (t.closest('[data-restart]')) return this.start(this.group);
    if (t.closest('[data-retry]')) return this.play(this.missed());
    if (t.closest('[data-next]')) return this.next();
    const ans = t.closest<HTMLButtonElement>('.ans');
    if (ans && !ans.disabled) this.answer(ans.closest<HTMLElement>('.q')!, ans);
  }

  private onSubmit(e: Event) {
    e.preventDefault();
    const q = (e.target as HTMLElement).closest<HTMLElement>('.q')!;
    if (q.dataset.done) return;
    const input = q.querySelector<HTMLInputElement>('.short-input')!;
    // 채점하지 않고 한 줄로 알려 준 뒤 다시 쓰게 한다
    const hint = (text: string) => { q.querySelector('[data-hint]')!.textContent = text; input.focus(); };
    if (!input.value.trim()) return hint('답을 써넣은 뒤에 확인해 봅시다.');
    const verdict = judgeShort(input.value, q.dataset.answer!, JSON.parse(q.dataset.accept || '[]') as string[]);
    if (verdict === 'latin') {
      hint('한글 글자판으로 바꾸어 다시 써 봅시다.');
      return input.select();
    }
    // 낱자 하나만 다른 답은 잘못 눌렀을 수 있다. 한 문제에 한 번만 알려 주고, 그대로 다시 내면 채점한다.
    if (verdict === 'near' && !q.dataset.near) {
      q.dataset.near = '1';
      return hint('글자를 다시 봅시다.');
    }
    const ok = verdict === 'right';
    input.readOnly = true;
    input.classList.add(ok ? 'is-right' : 'is-wrong');
    q.querySelector<HTMLButtonElement>('.short-submit')!.hidden = true;
    q.querySelector('[data-hint]')!.textContent = '';
    this.finish(q, ok, () => plain(input.value.trim()));
  }

  private answer(q: HTMLElement, chosen: HTMLButtonElement) {
    if (q.dataset.done) return;
    const ok = chosen.dataset.value === q.dataset.answer;
    let right = chosen;
    for (const b of q.querySelectorAll<HTMLButtonElement>('.ans')) {
      const isAnswer = b.dataset.value === q.dataset.answer;
      if (isAnswer) right = b;
      b.disabled = true;
      // 고른 답과 정답에는 글자로도 표시한다 (색으로만 가리지 않는다)
      if (b === chosen) {
        b.setAttribute('aria-pressed', 'true');
        b.classList.add(ok ? 'is-right' : 'is-wrong');
        b.querySelector('[data-tag]')!.textContent = ok ? '고른 답 · 정답' : '고른 답';
      } else if (isAnswer) {
        b.classList.add('is-right');
        b.querySelector('[data-tag]')!.textContent = '정답';
      } else {
        b.classList.add('is-dim');
      }
    }
    this.finish(q, ok, () => answerOf(chosen), () => answerOf(right));
  }

  /** 답한 문제의 풀이를 펼친다. mine 은 아이의 답, correct 는 정답을 적을 글 (단답의 정답은 찍힌 그대로 둔다). */
  private finish(q: HTMLElement, ok: boolean, mine: () => HTMLElement, correct?: () => HTMLElement) {
    q.dataset.done = '1';
    this.results.set(q, ok);
    const fb = q.querySelector<HTMLElement>('[data-feedback]')!;
    fb.classList.toggle('is-right', ok);
    fb.classList.toggle('is-wrong', !ok);
    fb.querySelector('[data-verdict]')!.textContent = ok ? '맞았습니다.' : '정답과 풀이를 읽어 봅시다.';
    // 고른 답과 정답을 글로 적는다. 끝 화면의 '다시 읽어 볼 문제'에도 같은 글을 적어 둔다 (번호는 이번 판의 화면 차례다).
    for (const box of [fb, this.review(q)]) {
      box.querySelector('[data-mine] b')!.replaceWith(mine());
      if (correct) box.querySelector('[data-correct] b')!.replaceWith(correct());
    }
    for (const row of fb.querySelectorAll<HTMLElement>('[data-mine], [data-correct]')) row.hidden = ok;
    fb.hidden = false;
    // 풀이의 머리로 초점을 옮겨 화면 읽기가 결과를 바로 읽게 하고, 풀이와 '다음 문제'가 보이게 한다
    const head = fb.querySelector<HTMLElement>('.feedback-head')!;
    head.focus({ preventScroll: true });
    bring(fb, 'near', 0);
  }

  /** 끝 화면의 '다시 읽어 볼 문제'에서 이 문제의 줄 */
  private review(q: HTMLElement) { return this.querySelector<HTMLElement>(`[data-review-for="${q.dataset.group}-${q.dataset.index}"]`)!; }
  private missed() { return this.questions().filter((q) => !this.results.get(q)); }

  private next() {
    this.at++;
    if (this.at < this.run.length) return this.ask();
    const end = this.querySelector<HTMLElement>('[data-screen="end"]')!;
    const qs = this.questions(), missed = this.missed();
    const right = qs.length - missed.length;
    const score = end.querySelector('[data-score]');
    // 하나도 맞히지 못했을 때 '0문제를 맞혔습니다'는 기를 꺾는다. 맞힌 것이 없다는 것과 다음에 할 일만 말한다.
    if (score) {
      score.textContent = right === qs.length ? `${this.run.length < qs.length ? '이제 ' : ''}${qs.length}문제를 모두 맞혔습니다.`
        : right === 0 ? '아직 맞힌 문제가 없습니다. 아래 풀이를 읽고 다시 풀어 봅시다.'
        : `${qs.length}문제 가운데 ${right}문제를 맞혔습니다.`;
    }
    end.querySelector('[data-result]')!.classList.toggle('is-all', missed.length === 0);
    for (const list of end.querySelectorAll<HTMLElement>('[data-marks]')) list.hidden = list.dataset.marks !== String(this.group);
    for (const q of qs) end.querySelector(`[data-mark-for="${q.dataset.group}-${q.dataset.index}"]`)?.classList.toggle('is-wrong', !this.results.get(q));
    // 틀린 문제의 정답과 풀이 (지금 푼 차시의 것만)
    const again = new Set(missed.map((q) => this.review(q)));
    for (const li of end.querySelectorAll<HTMLElement>('[data-review-for]')) li.hidden = !again.has(li);
    end.querySelector<HTMLElement>('[data-review]')!.hidden = missed.length === 0;
    // 다른 차시 문제로 가는 단추는 지금 푼 차시의 것만 숨긴다
    for (const b of end.querySelectorAll<HTMLElement>('[data-other]')) b.hidden = Number(b.dataset.start) === this.group;
    end.querySelector<HTMLElement>('[data-retry]')!.hidden = missed.length === 0;
    // 맨 앞에 보이는 것 하나만 큰 단추로 둔다
    const actions = [...end.querySelectorAll<HTMLElement>('[data-actions] > *')].filter((b) => !b.hidden);
    for (const [i, b] of actions.entries()) { b.classList.toggle('btn-primary', i === 0); b.classList.toggle('btn-quiet', i > 0); }
    this.show(end);
  }
}

customElements.define('quiz-runner', QuizRunner);
