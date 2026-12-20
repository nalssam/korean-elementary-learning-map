// 학생 화면 <live-join> 의 스크립트 (src/pages/live/join.astro).
// 하는 일: 참여 코드로 방을 찾고, 별명으로 들어가고, 방의 상태를 들으며 지금 할 일의 화면을 보여 준다.
// 이 화면에 오는 것은 방의 상태(물음과 보기, 공개된 정답과 센 수)와 내 것(내 별명, 내 답, 내 의견)뿐이다.
// 다른 학생의 별명·답·의견은 오지 않는다 (서버의 규칙이 읽기를 막는다).
// 이 기기에 남기는 것은 없다. 화면을 다시 열면 주소의 ?code= 와 통로가 기억하는 익명 id 로 이어 간다.
import { CODE_LENGTH, codeProblem, normalizeCode } from '#lib/live/code.ts';
import { LIMIT, isFresh } from '#lib/live/model.ts';
import type { Player, Post, RoomMeta, RoomState } from '#lib/live/model.ts';
import type { Transport, Unsubscribe } from '#lib/live/transport.ts';
import { checkNickname, checkPost, textLength } from '#lib/live/validate.ts';
import { MARK } from '#lib/site.ts';
import { connect } from './connect.ts';
import { h, keyed, part, renderBars, showScreen } from './dom.ts';

const NO_ROOM = '그 코드로 열린 방이 없습니다. 선생님 화면의 코드를 다시 봅시다.';

class LiveJoin extends HTMLElement {
  private transport!: Transport;
  private code = '';
  private me: Player | null = null;
  /** 들어간 적이 있는가 (그 뒤에 내가 사라지면 선생님이 내보낸 것이다) */
  private joined = false;
  /** undefined: 아직 듣지 못했다 · null: 방이 없다 */
  private state: RoomState | null | undefined;
  /** 회차마다 내가 고른 보기 */
  private mine = new Map<string, number>();
  /** 내 답을 서버에서 읽어 본 회차 (화면을 다시 열었을 때 한 번씩) */
  private asked = new Set<string>();
  private posts: Post[] = [];
  private postsRead = false;
  private stops: Unsubscribe[] = [];
  private busy = false;
  /** 대기 중에 별명을 바꾸고 있는가 */
  private renaming = false;
  private everOnline = false;

  connectedCallback(): void {
    this.addEventListener('click', (e) => void this.onClick(e));
    this.addEventListener('submit', (e) => void this.onSubmit(e));
    this.addEventListener('input', (e) => this.onInput(e));
    void this.start();
  }

  private async start(): Promise<void> {
    try {
      this.transport = await connect('join');
    } catch {
      showScreen(this, 'error');
      return;
    }
    this.transport.watchConnection((online) => {
      if (online) this.everOnline = true;
      part(document, 'offline').hidden = online || !this.everOnline;
    });
    const raw = new URLSearchParams(location.search).get('code') ?? '';
    const input = part<HTMLInputElement>(this, 'code-input');
    input.value = normalizeCode(raw).slice(0, CODE_LENGTH);
    if (raw && !codeProblem(raw)) await this.enter(normalizeCode(raw));
    else showScreen(this, 'code');
  }

  private alert(name: string, message?: string): void {
    const box = part(this, `alert-${name}`);
    box.textContent = message ?? '';
    box.hidden = !message;
  }

  // ───── 코드와 별명 ─────

  /** 코드의 방을 찾는다. 있으면 내가 이미 들어와 있는지부터 듣는다. */
  private async enter(code: string): Promise<void> {
    let meta: RoomMeta | null;
    try {
      meta = await this.transport.readMeta(code);
    } catch {
      showScreen(this, 'error');
      return;
    }
    if (!meta || !isFresh(meta.createdAt, Date.now())) {
      this.alert('code', NO_ROOM);
      showScreen(this, 'code');
      return;
    }
    this.code = code;
    this.alert('code');
    // 주소에 코드를 남긴다 (화면을 다시 열어도 같은 방으로 온다)
    history.replaceState(null, '', `${location.pathname}?code=${code}`);
    this.stops.push(this.transport.watchMe(code, (me) => void this.onMe(me)));
  }

  private async onMe(me: Player | null): Promise<void> {
    const was = this.joined;
    this.me = me;
    const chip = part(document, 'me');
    chip.textContent = me?.nickname ?? '';
    chip.hidden = !me;
    if (me) {
      if (!was) {
        this.joined = true;
        this.stops.push(this.transport.watchState(this.code, (state) => void this.onState(state)));
      } else this.render();
      return;
    }
    if (!was) {
      // 처음 온 사람: 별명을 정한다
      if (this.dataset.screen !== 'name') showScreen(this, 'name');
      return;
    }
    // 들어와 있었는데 내가 사라졌다: 방이 닫혔거나 선생님이 내보냈다
    this.joined = false;
    const meta = await this.transport.readMeta(this.code).catch(() => null);
    if (!meta) {
      this.closed();
      return;
    }
    this.stopState();
    this.alert('name', '선생님이 별명을 다시 정해 달라고 했습니다. 번호나 모둠 이름으로 다시 들어가 봅시다.');
    showScreen(this, 'name');
  }

  /** 상태 듣기만 멈춘다 (내가 방에 있는지는 계속 듣는다) */
  private stopState(): void {
    for (const stop of this.stops.splice(1)) stop();
    this.state = undefined;
  }

  private async onSubmit(e: Event): Promise<void> {
    e.preventDefault();
    const form = (e.target as HTMLElement).dataset.form;
    if (this.busy) return;
    this.busy = true;
    try {
      if (form === 'code') {
        const raw = part<HTMLInputElement>(this, 'code-input').value;
        const problem = codeProblem(raw);
        if (problem) this.alert('code', problem);
        else await this.enter(normalizeCode(raw));
      } else if (form === 'name') {
        const checked = checkNickname(part<HTMLInputElement>(this, 'name-input').value);
        if (!checked.ok) this.alert('name', checked.message);
        else if (await this.transport.join(this.code, checked.value)) {
          // 처음 들어가면 onMe 가 화면을 바꾼다. 별명을 바꾼 것이면 여기에서 돌아간다.
          this.alert('name');
          this.renaming = false;
          this.render();
        } else this.alert('name', '들어가지 못했습니다. 방이 닫혔을 수 있습니다. 선생님께 알려 주세요.');
      } else if (form === 'post') {
        await this.sendPost();
      }
    } catch {
      showScreen(this, 'error');
    } finally {
      this.busy = false;
    }
  }

  private async onClick(e: Event): Promise<void> {
    const target = (e.target as Element | null)?.closest<HTMLElement>('[data-act]');
    if (!target) return;
    const act = target.dataset.act;
    if (act === 'retry') location.reload();
    else if (act === 'other') location.assign(location.pathname);
    else if (act === 'rename') {
      part<HTMLInputElement>(this, 'name-input').value = this.me?.nickname ?? '';
      this.alert('name');
      this.renaming = true;
      showScreen(this, 'name');
    } else if (act === 'answer') await this.sendAnswer(Number(target.dataset.choice));
  }

  private onInput(e: Event): void {
    const target = e.target as HTMLElement;
    if (target.matches('[data-el="post-input"]')) {
      part(this, 'post-counter').textContent = `${textLength((target as HTMLTextAreaElement).value)} / ${LIMIT.post}`;
      this.alert('post');
    } else if (target.matches('[data-el="code-input"]')) this.alert('code');
    else if (target.matches('[data-el="name-input"]')) this.alert('name');
  }

  // ───── 방의 상태 ─────

  private async onState(state: RoomState | null): Promise<void> {
    this.state = state;
    if (state === null) {
      this.closed();
      return;
    }
    // 화면을 다시 열었을 때: 이 회차에 이미 낸 답과 내가 낸 의견을 한 번 읽어 온다
    if (state.q && state.q.kind !== 'board' && !this.mine.has(state.round) && !this.asked.has(state.round)) {
      this.asked.add(state.round);
      const answer = await this.transport.readMyAnswer(this.code, state.round).catch(() => null);
      if (answer && !this.mine.has(state.round)) this.mine.set(state.round, answer.choice);
    }
    if (state.q?.kind === 'board' && !this.postsRead) {
      this.postsRead = true;
      const posts = await this.transport.readMyPosts(this.code).catch(() => []);
      if (posts.length > this.posts.length) this.posts = posts;
    }
    this.render();
  }

  private render(): void {
    // 읽어 오는 사이에 상태가 바뀌었을 수 있다. 늘 가장 새 상태로 그린다.
    const state = this.state;
    if (!state || !this.joined) return;
    // 별명을 바꾸는 중이면 그 화면을 그대로 둔다. 선생님이 시작하면 바꾸기를 그만두고 따라간다.
    if (this.renaming && state.phase === 'lobby') return;
    this.renaming = false;
    if (state.phase === 'lobby') {
      showScreen(this, 'wait');
      return;
    }
    const q = state.q;
    if (q?.kind === 'board') {
      this.renderBoard(state);
      showScreen(this, 'board');
      return;
    }
    if (state.phase === 'ended') {
      if (q?.kind === 'poll' && state.counts) {
        const my = this.mine.get(state.round);
        part(this, 'tally-text').textContent = q.text;
        renderBars(part(this, 'tally-bars'), q.choices.map((label, i) => ({ label, count: state.counts![i] ?? 0, tags: i === my ? ['내가 고른 것'] : [], strong: i === my })));
        part(this, 'tally-total').textContent = `투표한 사람 ${state.counts.reduce((a, b) => a + b, 0)}명`;
        showScreen(this, 'tally');
      } else showScreen(this, 'end');
      return;
    }
    if (!q) return;
    const my = this.mine.get(state.round);
    const progress = q.kind === 'poll' ? '' : `문제 ${state.index + 1} / ${state.total}`;
    if (state.revealed) {
      this.renderVerdict(state, my, progress);
      this.show('result', state.round);
    } else if (my !== undefined || state.closed) {
      const poll = q.kind === 'poll';
      part(this, 'sent-title').textContent = my === undefined ? '받기를 마쳤습니다' : poll ? '투표했습니다' : '답을 냈습니다';
      part(this, 'sent-mine').textContent = my === undefined ? '' : `내가 고른 것: ${q.choices[my] ?? ''}`;
      part(this, 'sent-next').textContent = poll ? '선생님이 마감하면 결과가 나옵니다.' : '선생님이 정답을 공개할 때까지 기다려 봅시다.';
      this.show('sent', state.round);
    } else {
      if (this.dataset.round !== state.round) this.alert('ask');
      part(this, 'ask-progress').textContent = progress;
      part(this, 'ask-progress').hidden = !progress;
      part(this, 'ask-text').textContent = q.text;
      keyed(part(this, 'answers'), q.choices.map((label, i) => ({ label, i })), (c) => `${state.round}:${c.i}`, (c) => h('li', {},
        h('button', { type: 'button', class: 'lv-answer', 'data-act': 'answer', 'data-choice': String(c.i), 'data-tone': String(c.i % 6) },
          h('span', { class: 'lv-answer-no', 'aria-hidden': 'true' }, String(c.i + 1)),
          h('span', { class: 'lv-answer-text' }),
        ),
      ), (node, c) => { node.querySelector('.lv-answer-text')!.textContent = c.label; });
      this.show('ask', state.round);
    }
  }

  /** 화면을 보여 준다. 같은 화면이어도 회차가 바뀌었으면 제목으로 초점을 다시 옮긴다 (새 문제를 읽어 준다). */
  private show(name: string, round: string): void {
    const moved = this.dataset.screen === name && this.dataset.round !== round;
    this.dataset.round = round;
    showScreen(this, name);
    if (!moved) return;
    const title = this.querySelector<HTMLElement>(`[data-screen-name="${name}"] h1`);
    if (title) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
    window.scrollTo({ top: 0 });
  }

  /** 정답 공개 뒤: 맞았는지를 큰 기호와 글로 함께 보여 준다 */
  private renderVerdict(state: RoomState, my: number | undefined, progress: string): void {
    const q = state.q!;
    const answer = state.answer ?? -1;
    const verdict = my === undefined ? 'none' : my === answer ? 'right' : 'wrong';
    part(this, 'result-progress').textContent = progress;
    part(this, 'verdict').dataset.verdict = verdict;
    part(this, 'verdict-mark').textContent = verdict === 'right' ? MARK.yes : verdict === 'wrong' ? MARK.no : '';
    part(this, 'verdict-mark').hidden = verdict === 'none';
    part(this, 'verdict-text').textContent = verdict === 'right' ? '맞았습니다' : verdict === 'wrong' ? '아쉽습니다' : '이번에는 답을 내지 않았습니다';
    part(this, 'verdict-mine').textContent = verdict === 'wrong' ? `내가 고른 것: ${q.choices[my!] ?? ''}` : '';
    part(this, 'verdict-mine').hidden = verdict !== 'wrong';
    part(this, 'verdict-answer').textContent = `정답: ${q.choices[answer] ?? ''}`;
  }

  private renderBoard(state: RoomState): void {
    const open = state.phase === 'live' && !state.closed;
    const full = this.posts.length >= LIMIT.postsEach;
    part(this, 'board-text').textContent = state.q!.text;
    part(this, 'post-form').hidden = !open || full;
    const note = part(this, 'post-closed');
    note.hidden = open && !full;
    note.textContent = !open ? '의견 받기를 마쳤습니다.' : `의견을 ${LIMIT.postsEach}편 모두 냈습니다.`;
    const title = part(this, 'mine-title');
    title.hidden = this.posts.length === 0;
    title.textContent = `내가 낸 의견 ${this.posts.length} / ${LIMIT.postsEach}`;
    part(this, 'mine').replaceChildren(...this.posts.map((p) => h('li', {}, p.text)));
  }

  // ───── 내기 ─────

  private async sendAnswer(choice: number): Promise<void> {
    const state = this.state;
    if (!state || this.busy || this.mine.has(state.round)) return;
    this.busy = true;
    const buttons = [...this.querySelectorAll<HTMLButtonElement>('.lv-answer')];
    for (const b of buttons) b.disabled = true;
    try {
      let sent = await this.transport.answer(this.code, state.round, choice);
      if (!sent) {
        // 이미 낸 답이 있는지 본다 (화면을 두 번 눌렀거나, 다른 탭에서 냈다)
        const before = await this.transport.readMyAnswer(this.code, state.round).catch(() => null);
        if (before) {
          choice = before.choice;
          sent = true;
        }
      }
      if (sent) this.mine.set(state.round, choice);
      else this.alert('ask', '답을 받지 못했습니다. 선생님이 받기를 마쳤을 수 있습니다.');
    } catch {
      this.alert('ask', '답이 닿지 않았습니다. 인터넷 연결을 확인하고 다시 눌러 봅시다.');
    } finally {
      this.busy = false;
      for (const b of buttons) b.disabled = false;
    }
    this.render();
  }

  private async sendPost(): Promise<void> {
    const input = part<HTMLTextAreaElement>(this, 'post-input');
    const checked = checkPost(input.value);
    if (!checked.ok) {
      this.alert('post', checked.message);
      return;
    }
    if (await this.transport.post(this.code, this.posts.length, checked.value)) {
      this.posts = [...this.posts, { uid: this.transport.uid, text: checked.value, at: Date.now(), hidden: false }];
      input.value = '';
      part(this, 'post-counter').textContent = `0 / ${LIMIT.post}`;
      this.alert('post');
    } else {
      // 그 칸을 이미 썼을 수 있다 (다른 탭에서 냈다). 서버의 것을 다시 읽는다.
      const posts = await this.transport.readMyPosts(this.code).catch(() => this.posts);
      if (posts.length > this.posts.length) this.posts = posts;
      this.alert('post', '의견을 받지 못했습니다. 선생님이 받기를 마쳤을 수 있습니다.');
    }
    this.render();
  }

  private closed(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.joined = false;
    part(document, 'me').hidden = true;
    showScreen(this, 'closed');
  }
}

customElements.define('live-join', LiveJoin);
