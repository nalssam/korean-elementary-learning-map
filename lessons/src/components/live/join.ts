// 학생 화면 <live-join> 의 스크립트 (src/pages/live/join.astro).
// 하는 일: 참여 코드로 방을 찾고, 별명으로 들어가고, 방의 상태를 들으며 지금 할 일의 화면을 보여 준다.
// 이 화면에 오는 것은 방의 상태(물음과 보기, 공개된 정답과 센 수)와 내 것(내 별명, 내 답, 내 의견)뿐이다.
// 다른 학생의 별명·답·의견은 오지 않는다 (서버의 규칙이 읽기를 막는다).
// 이 기기에 남기는 것은 없다. 화면을 다시 열면 주소의 ?code= 와 통로가 기억하는 익명 id 로 이어 간다.
// 한꺼번에 이어 둘 수 있는 화면의 수가 정해져 있다. 그래서 바른 코드를 넣은 뒤에 비로소 서버에 잇고, 방이 닫히면 곧바로 놓는다.
import { CODE_FIELD_LENGTH, codeProblem, normalizeCode } from '#lib/live/code.ts';
import { LIMIT, LIVE_COPY, freeSlot, isFresh, reviewRounds, toneOf } from '#lib/live/model.ts';
import type { MyPost, Player, RoomState, Shown } from '#lib/live/model.ts';
import { ConnectError, within } from '#lib/live/transport.ts';
import type { Transport, Unsubscribe } from '#lib/live/transport.ts';
import { checkNickname, checkPost, cleanText, textLength } from '#lib/live/validate.ts';
import { connect } from './connect.ts';
import { h, keyed, part, renderBars, showScreen } from './dom.ts';
import { SERVER } from './env.ts';

const NO_ROOM = '그 코드로 열린 방이 없습니다. 선생님 화면의 코드를 다시 봅시다.';
const SENDING = '보내는 중…';

/**
 * 문제가 열린 뒤 이만큼은 보기를 눌러도 받지 않는다 (ms).
 * 기다리는 화면이나 정답 화면을 두드리던 손이 새 문제의 보기를 눌러, 읽기도 전에 답이 들어간다. 0.7초로는 두 번째 두드림을 놓친다.
 */
const LOCK_MS = 1500;
/** 이어진 뒤 방을 읽을 때까지 기다리는 시간 (ms) */
const ROOM_WAIT_MS = 10_000;
/** 보내기가 이보다 오래 걸리면 보내는 중이라고 알린다 (ms) */
const SLOW_MS = 1000;
/** 내 답을 다시 읽느라 화면을 붙들어 두는 가장 긴 시간 (ms). 넘으면 먼저 보여 주고, 읽는 대로 고쳐 그린다. */
const RECALL_MS = 1500;

/** 오래 걸리면 tell(true) 를 부른다. 돌려준 것을 부르면 그치고 tell(false) 로 치운다. */
function whenSlow(tell: (slow: boolean) => void, ms = SLOW_MS): () => void {
  const timer = setTimeout(() => tell(true), ms);
  return () => {
    clearTimeout(timer);
    tell(false);
  };
}

/** 같은 별명인지 볼 때는 빈칸과 큰 글자를 가리지 않는다 */
const plain = (nickname: string): string => nickname.replace(/\s/g, '').toLowerCase();

class LiveJoin extends HTMLElement {
  /** 바른 코드를 넣은 뒤에 생긴다 */
  private transport!: Transport;
  private code = '';
  private me: Player | null = null;
  /** 들어간 적이 있는가 (그 뒤에 내가 사라지면 선생님이 내보낸 것이다) */
  private joined = false;
  /** 별명을 보내고 대답을 기다리는 중인가. SDK 는 서버가 받기 전에 내 별명부터 보여 주고, 막히면 도로 거둔다. */
  private joining = false;
  /** 대기 중에 별명을 바꾸고 있는가 */
  private renaming = false;
  /** 선생님이 내보낸 별명. 같은 별명으로 곧장 돌아오지 않게 한다. */
  private removed = new Set<string>();
  /** undefined: 아직 듣지 못했다 · null: 방이 없다 */
  private state: RoomState | null | undefined;

  /** 회차마다 내가 고른 보기. null 은 서버에 물어보니 답이 없던 회차다. */
  private mine = new Map<string, number | null>();
  /** 답을 보내고 대답을 기다리는 회차 */
  private sending = new Set<string>();
  /** 답이 늦어서 들어가지 않은 회차 */
  private missed = new Set<string>();
  /** 보기를 보여 준 회차, 그 보기를 아직 누를 수 없는가 */
  private opened = '';
  private locked = false;
  private unlock: ReturnType<typeof setTimeout> | undefined;

  private posts: MyPost[] = [];
  /** 내가 낸 의견을 듣고 있는가 */
  private postsHeard = false;
  /** 지금 의견을 모으는 회차 */
  private board = '';
  /** 보내고 있는 의견의 칸. 없으면 -1 */
  private posting = -1;
  private postSlow = false;
  /** 방금 의견을 냈고 그 뒤로 한 글자도 치지 않았는가 */
  private postSent = false;

  private stops: Unsubscribe[] = [];
  private unwatch: Unsubscribe | undefined;
  private busy = false;

  connectedCallback(): void {
    this.addEventListener('click', (e) => this.onClick(e));
    this.addEventListener('submit', (e) => void this.onSubmit(e));
    this.addEventListener('input', (e) => this.onInput(e));
    void this.start();
  }

  private async start(): Promise<void> {
    const raw = new URLSearchParams(location.search).get('code') ?? '';
    const problem = raw ? codeProblem(raw) : undefined;
    if (raw && !problem) {
      await this.enter(normalizeCode(raw));
      return;
    }
    part<HTMLInputElement>(this, 'code-input').value = normalizeCode(raw).slice(0, CODE_FIELD_LENGTH);
    this.alert('code', problem);
    showScreen(this, 'code');
  }

  private alert(name: string, message?: string): void {
    const box = part(this, `alert-${name}`);
    box.textContent = message ?? '';
    box.hidden = !message;
  }

  /** 기다리는 동안의 한 줄 (role="status"). 자리는 처음부터 문서에 있고 글만 바뀐다. */
  private waiting(name: string, text: string): (slow: boolean) => void {
    return (slow) => { part(this, `wait-${name}`).textContent = slow ? text : ''; };
  }

  // ───── 잇기와 놓기 ─────

  /** 코드의 방을 찾는다. 있으면 내가 이미 들어와 있는지부터 듣는다. */
  private async enter(code: string): Promise<void> {
    this.code = code;
    // 코드는 칸과 주소에 먼저 남긴다. 이어지지 않아 '다시 해 보기'를 눌러도(화면을 새로 연다) 다시 치지 않는다.
    part<HTMLInputElement>(this, 'code-input').value = code;
    history.replaceState(null, '', `${location.pathname}?code=${code}`);
    showScreen(this, 'loading');
    const done = whenSlow(this.waiting('loading', '아직 잇고 있습니다. 조금 더 기다려 봅시다.'), SLOW_MS * 3);
    try {
      if (!this.transport) this.transport = await this.link();
      if (await within(this.find(code), ROOM_WAIT_MS, 'crowded')) return;
      this.alert('code', SERVER ? NO_ROOM : LIVE_COPY.practiceNotFound);
      showScreen(this, 'code');
    } catch (error) {
      this.fail(error);
    } finally {
      done();
    }
  }

  private async link(): Promise<Transport> {
    const transport = await connect('join');
    let ever = false;
    this.unwatch = transport.watchConnection((online) => {
      ever ||= online;
      part(document, 'offline').hidden = online || !ever;
    });
    return transport;
  }

  /** 방이 있으면 내 자리를 듣기 시작하고, 처음 값을 들은 뒤에 true 를 준다 */
  private async find(code: string): Promise<boolean> {
    const meta = await this.transport.readMeta(code);
    if (!meta || !isFresh(meta.createdAt, Date.now())) return false;
    this.alert('code');
    await new Promise<void>((heard) => {
      this.stops.push(this.transport.watchMe(code, (me) => {
        this.onMe(me);
        heard();
      }));
    });
    return true;
  }

  /** 까닭을 말하고 '다시 해 보기'를 보인다. 까닭을 모르면 화면에 적힌 글(인터넷 연결을 확인하자는 말)을 그대로 둔다. */
  private fail(error: unknown): void {
    if (error instanceof ConnectError) part(this, 'error-text').textContent = error.message;
    this.leave();
    showScreen(this, 'error');
  }

  /** 듣던 것을 모두 그치고 서버의 자리를 내준다. 이어져 있는지부터 그만 듣는다 (놓은 것을 '연결이 끊겼습니다'로 알리지 않게). */
  private leave(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.unwatch?.();
    part(document, 'offline').hidden = true;
    this.transport?.release();
  }

  private closed(): void {
    this.leave();
    this.joined = false;
    part(document, 'me').hidden = true;
    showScreen(this, 'closed');
  }

  // ───── 별명 ─────

  private onMe(me: Player | null): void {
    const before = this.me;
    this.me = me;
    const chip = part(document, 'me');
    chip.textContent = me?.nickname ?? '';
    chip.hidden = !me;
    // 서버가 받아 줬는지는 sendName 이 안다
    if (this.joining) return;
    if (me) {
      if (this.joined) this.render();
      else this.arrive();
    } else if (this.joined) void this.gone(before?.nickname ?? '');
    else if (this.dataset.screen !== 'name') showScreen(this, 'name');
  }

  /** 들어왔다. 방의 상태를 듣고, 내가 이어져 있음을 적어 둔다. */
  private arrive(): void {
    this.joined = true;
    this.stops.push(
      this.transport.stayOnline(this.code),
      this.transport.watchState(this.code, (state) => void this.onState(state)),
    );
  }

  /** 들어와 있었는데 내가 사라졌다: 방이 닫혔거나 선생님이 내보냈다 */
  private async gone(nickname: string): Promise<void> {
    this.joined = false;
    const meta = await this.transport.readMeta(this.code).catch(() => null);
    if (!meta) {
      this.closed();
      return;
    }
    // 묻는 사이에 다시 들어왔다 (같은 사람의 다른 탭)
    if (this.me) return;
    // 내 자리(맨 앞의 것)만 계속 듣는다
    for (const stop of this.stops.splice(1)) stop();
    this.state = undefined;
    this.opened = '';
    this.postsHeard = false;
    this.renaming = false;
    this.removed.add(plain(nickname));
    part<HTMLInputElement>(this, 'name-input').value = '';
    this.alert('name', '선생님이 별명을 다시 정해 달라고 했습니다. 다른 별명을 써 봅시다.');
    showScreen(this, 'name');
  }

  private async sendName(): Promise<void> {
    const checked = checkNickname(part<HTMLInputElement>(this, 'name-input').value);
    if (!checked.ok || this.removed.has(plain(checked.value))) {
      this.alert('name', checked.ok ? '앞에서 쓴 별명입니다. 다른 별명을 써 봅시다.' : checked.message);
      return;
    }
    this.joining = true;
    const done = whenSlow(this.waiting('name', SENDING));
    let ok = false;
    try {
      ok = await this.transport.join(this.code, checked.value);
    } finally {
      done();
      this.joining = false;
    }
    if (!ok) {
      this.alert('name', '들어가지 못했습니다. 방이 닫혔을 수 있습니다. 선생님께 알려 주세요.');
      return;
    }
    this.alert('name');
    this.renaming = false;
    if (this.me && !this.joined) this.arrive();
    else this.render();
  }

  // ───── 누르기와 쓰기 ─────

  private async onSubmit(e: Event): Promise<void> {
    e.preventDefault();
    const form = (e.target as HTMLElement).dataset.form;
    if (this.busy) return;
    this.busy = true;
    try {
      if (form === 'code') {
        const input = part<HTMLInputElement>(this, 'code-input');
        const problem = codeProblem(input.value);
        if (problem) this.alert('code', problem);
        else await this.enter(normalizeCode(input.value));
        // 코드를 고쳐야 하면 바로 고칠 수 있게 칸으로 돌아간다
        if (this.dataset.screen === 'code') input.focus();
      } else if (form === 'name') await this.sendName();
      else if (form === 'post') await this.sendPost();
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy = false;
    }
  }

  private onClick(e: Event): void {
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
    } else if (act === 'answer') void this.sendAnswer(target);
  }

  private onInput(e: Event): void {
    const target = e.target as HTMLElement;
    if (target.matches('[data-el="post-input"]')) {
      // 새로 쓰기 시작하면 '의견을 냈습니다'를 치운다. 두면 지금 쓰는 글이 이미 간 것처럼 보인다.
      this.postSent = false;
      this.alert('post');
      this.render();
    } else if (target.matches('[data-el="code-input"]')) this.alert('code');
    else if (target.matches('[data-el="name-input"]')) this.alert('name');
  }

  // ───── 방의 상태 ─────

  private async onState(state: RoomState | null): Promise<void> {
    const first = this.state === undefined;
    this.state = state;
    if (state === null) {
      this.closed();
      return;
    }
    // 화면을 다시 열었으면 이 회차에 이미 낸 답이 있을 수 있다. 들어온 뒤 처음 한 번만 묻는다 (새 문제마다 물으면 그만큼 늦게 보인다).
    // 퀴즈가 끝나면 푼 회차를 모두 묻는다. 가운데에 화면을 다시 연 사람도 처음부터 센다.
    if (state.answers) await this.recall(reviewRounds(state));
    else if (first && state.q && state.q.kind !== 'board') await this.recall([state.round]);
    if (state.q?.kind === 'board' && !this.postsHeard) {
      this.postsHeard = true;
      this.stops.push(this.transport.watchMyPosts(this.code, (posts) => {
        this.posts = posts;
        this.render();
      }));
    }
    this.render();
  }

  /** 서버에 있는 내 답을 읽어 둔다. 읽지 못한 회차는 적지 않는다 (답이 없던 것과 다르다). */
  private async recall(rounds: readonly string[]): Promise<void> {
    const read = Promise.all(rounds.filter((round) => typeof this.mine.get(round) !== 'number').map(async (round) => {
      try {
        const answer = await this.transport.readMyAnswer(this.code, round);
        if (typeof this.mine.get(round) !== 'number') this.mine.set(round, answer?.choice ?? null);
      } catch { /* 모르는 채로 둔다 */ }
    }));
    const late = await Promise.race([read.then(() => false), new Promise<boolean>((r) => { setTimeout(r, RECALL_MS, true); })]);
    if (late) void read.then(() => this.render());
  }

  private render(): void {
    // 읽어 오는 사이에 상태가 바뀌었을 수 있다. 늘 가장 새 상태로 그린다.
    const state = this.state;
    if (!state || !this.joined) return;
    // 별명을 바꾸는 중이면 그 화면을 그대로 둔다. 선생님이 시작하면 바꾸기를 그만두고 따라간다.
    if (this.renaming && state.phase === 'lobby') return;
    this.renaming = false;
    const { q, round } = state;
    const my = this.mine.get(round) ?? undefined;
    if (state.phase === 'lobby') this.show('wait', round);
    else if (q?.kind === 'board') {
      this.renderBoard(state);
      this.show('board', round);
    } else if (state.phase === 'ended') {
      if (q?.kind === 'poll' && state.counts) {
        this.renderTally(q, state.counts, my);
        this.show('tally', round);
      } else {
        this.renderEnd(state);
        this.show('end', round);
      }
    } else if (!q) return;
    else if (state.revealed) {
      this.renderVerdict(state, q, my);
      this.show('result', round);
    } else if (my !== undefined || state.closed) {
      this.renderSent(state, q, my);
      this.show('sent', round);
    } else {
      this.renderAsk(state, q);
      this.show('ask', round);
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

  // ───── 문제와 답 ─────

  private renderAsk(state: RoomState, q: Shown): void {
    const progress = part(this, 'ask-progress');
    progress.textContent = q.kind === 'poll' ? '' : `문제 ${state.index + 1} / ${state.total}`;
    progress.hidden = q.kind === 'poll';
    part(this, 'ask-text').textContent = q.text;
    keyed(part(this, 'answers'), q.choices.map((label, i) => ({ label, i })), (c) => `${state.round}:${c.i}`, (c) => h('li', {},
      h('button', { type: 'button', class: 'lv-answer', 'data-act': 'answer', 'data-choice': String(c.i), 'data-tone': String(toneOf(q.kind, c.i)) },
        h('span', { class: 'lv-answer-no', 'aria-hidden': 'true' }, String(c.i + 1)),
        h('span', { class: 'lv-answer-text' }),
      ),
    ), (node, c) => { node.querySelector('.lv-answer-text')!.textContent = c.label; });
    if (this.opened !== state.round) {
      this.opened = state.round;
      this.alert('ask');
      this.waiting('ask', '')(false);
      this.locked = true;
      clearTimeout(this.unlock);
      this.unlock = setTimeout(() => {
        this.locked = false;
        this.syncAnswers();
      }, LOCK_MS);
    }
    this.syncAnswers();
  }

  /** 보기를 누를 수 있는지를 맞춘다. 문제가 막 열린 때와 답을 보내는 동안에는 누를 수 없다. */
  private syncAnswers(): void {
    const list = part(this, 'answers');
    // 막 열린 때에는 흐리게 하지 않는다. 물음과 보기를 읽는 때다.
    list.toggleAttribute('data-wait', this.locked);
    const off = this.locked || this.sending.has(this.state?.round ?? '');
    for (const b of list.querySelectorAll<HTMLButtonElement>('.lv-answer')) b.disabled = off;
  }

  private async sendAnswer(button: HTMLElement): Promise<void> {
    const state = this.state;
    if (!state?.q || this.locked || this.sending.has(state.round) || typeof this.mine.get(state.round) === 'number') return;
    const { round, q } = state;
    let choice = Number(button.dataset.choice);
    this.sending.add(round);
    this.alert('ask');
    button.toggleAttribute('data-picked', true);
    this.syncAnswers();
    const done = whenSlow((slow) => this.waiting('ask', SENDING)(slow && this.state?.round === round));
    let problem = '답을 받지 못했습니다. 선생님이 받기를 마쳤을 수 있습니다.';
    let sent = false;
    try {
      sent = await this.transport.answer(this.code, round, choice);
      if (!sent) {
        // 이미 낸 답이 있는지 본다 (다른 탭에서 냈다)
        const before = await this.transport.readMyAnswer(this.code, round).catch(() => null);
        if (before) {
          choice = before.choice;
          sent = true;
        }
      }
      if (!sent) this.missed.add(round);
    } catch {
      problem = '답이 닿지 않았습니다. 인터넷 연결을 확인하고 다시 눌러 봅시다.';
    }
    done();
    this.sending.delete(round);
    button.toggleAttribute('data-picked', false);
    if (sent) this.mine.set(round, choice);
    this.render();
    if (sent || this.dataset.screen !== 'ask') return;
    // 보내는 사이에 다음 문제가 열렸으면, 지금 보이는 문제가 아니라 앞의 답이 늦었다고 말한다
    const now = this.state;
    if (now && now.round !== round) {
      problem = `${q.kind === 'poll' ? '앞의' : `${state.index + 1}번`} 답은 늦어서 들어가지 않았습니다. 이 ${now.q?.kind === 'poll' ? '물음' : '문제'}에 답해 봅시다.`;
    }
    this.alert('ask', problem);
  }

  /** 고르기는 했는데 답이 되지 않은 까닭. 고르지 않았으면 undefined. */
  private lost(round: string): string | undefined {
    if (this.missed.has(round)) return '답이 늦어서 들어가지 않았습니다';
    return this.sending.has(round) ? '답이 아직 닿지 않았습니다' : undefined;
  }

  private renderSent(state: RoomState, q: Shown, my: number | undefined): void {
    const poll = q.kind === 'poll';
    part(this, 'sent-title').textContent = my !== undefined ? (poll ? '투표했습니다' : '답을 냈습니다') : this.lost(state.round) ?? '받기를 마쳤습니다';
    part(this, 'sent-mine').textContent = my === undefined ? '' : `내가 고른 것: ${q.choices[my] ?? ''}`;
    part(this, 'sent-next').textContent = !poll ? '선생님이 정답을 공개할 때까지 기다려 봅시다.' : state.closed ? '선생님이 결과를 보여 줄 때까지 기다려 봅시다.' : '선생님이 마감하면 결과가 나옵니다.';
  }

  /** 정답 공개 뒤: 맞았는지를 그림과 글로 함께 보여 준다 (그림은 data-verdict 가 고른다. join.css) */
  private renderVerdict(state: RoomState, q: Shown, my: number | undefined): void {
    const answer = state.answer ?? -1;
    const verdict = my === undefined ? 'none' : my === answer ? 'right' : 'wrong';
    part(this, 'result-progress').textContent = q.kind === 'poll' ? '' : `문제 ${state.index + 1} / ${state.total}`;
    part(this, 'verdict').dataset.verdict = verdict;
    part(this, 'verdict-text').textContent = verdict === 'right' ? '맞았습니다' : verdict === 'wrong' ? '아쉽습니다' : this.lost(state.round) ?? '이번에는 답을 내지 않았습니다';
    part(this, 'verdict-mine').textContent = verdict === 'wrong' ? `내가 고른 것: ${q.choices[my!] ?? ''}` : '';
    part(this, 'verdict-mine').hidden = verdict !== 'wrong';
    part(this, 'verdict-answer').textContent = `정답: ${q.choices[answer] ?? ''}`;
  }

  private renderTally(q: Shown, counts: readonly number[], my: number | undefined): void {
    part(this, 'tally-text').textContent = q.text;
    renderBars(part(this, 'tally-bars'), q.choices.map((label, i) => ({ label, count: counts[i] ?? 0, tags: i === my ? ['내가 고른 것'] : [], strong: i === my })));
    part(this, 'tally-total').textContent = `투표한 사람 ${counts.reduce((a, b) => a + b, 0)}명`;
  }

  /**
   * 퀴즈가 끝난 뒤: 내가 맞힌 수와, 틀렸거나 답을 내지 않은 문제의 정답. 순위는 보이지 않는다.
   * 수는 선생님이 점수를 보이기로 한 퀴즈에서, 내 답을 하나도 빠짐없이 읽었을 때만 적는다.
   */
  private renderEnd(state: RoomState): void {
    const answers = state.answers ?? [];
    const rounds = reviewRounds(state);
    const picks = rounds.map((round) => this.mine.get(round));
    const right = answers.filter((a, i) => picks[i] === a.answer).length;
    const counted = state.scored === true && answers.length > 0 && !picks.includes(undefined);
    part(this, 'end-title').textContent = !counted || right === 0 ? '끝났습니다'
      : right === answers.length && right > 1 ? `${right}문제를 모두 맞혔습니다`
      : right === answers.length ? '문제를 맞혔습니다' : `${answers.length}문제 가운데 ${right}문제를 맞혔습니다`;
    const again = answers.map((a, i) => ({ ...a, i })).filter((a) => picks[a.i] !== a.answer);
    part(this, 'review-title').hidden = part(this, 'review').hidden = again.length === 0;
    part(this, 'review').replaceChildren(...again.map((a) => h('li', {},
      h('p', { class: 'lv-review-no' }, `${a.i + 1}번 문제`),
      h('p', { class: 'lv-review-q' }, a.text),
      h('p', { class: 'lv-review-answer' }, h('span', { class: 'lv-tag' }, '정답'), h('b', {}, a.label)),
      ...(picks[a.i] === null ? [h('p', { class: 'lv-review-note' }, this.missed.has(rounds[a.i]) ? '답이 늦어서 들어가지 않았습니다.' : '답을 내지 않았습니다.')] : []),
    )));
    part(this, 'review-none').hidden = !counted || right > 0;
  }

  // ───── 의견 ─────

  private renderBoard(state: RoomState): void {
    const input = part<HTMLTextAreaElement>(this, 'post-input');
    if (this.board && this.board !== state.round) {
      // 다른 주제가 열렸다. 앞 주제에 쓰던 글과 알림을 치운다. '내가 낸 의견'은 선생님이 앞의 의견을 비울 때 함께 빈다 (서버의 것을 듣고 있다).
      input.value = '';
      this.postSent = false;
      this.alert('post');
    }
    this.board = state.round;
    // SDK 는 서버가 받기 전에 내 의견부터 보여 주고, 막히면 도로 거둔다. 보내는 중인 것은 받아 준 뒤에 적는다.
    const posts = this.posts.filter((p) => p.slot !== this.posting);
    const open = state.phase === 'live' && !state.closed;
    const full = posts.length >= LIMIT.postsEach;
    const writing = open && !full;
    const focused = this.querySelector('[data-form="post"]')!.contains(document.activeElement);
    part(this, 'board-text').textContent = state.q!.text;
    part(this, 'post-counter').textContent = `${textLength(input.value)} / ${LIMIT.post}`;
    part(this, 'post-form').hidden = !writing;
    part(this, 'post-send').hidden = !writing;

    const note = part(this, 'post-closed');
    const text = !open ? '선생님이 의견 받기를 마쳤습니다.'
      : full ? `의견을 ${LIMIT.postsEach}편 모두 냈습니다.`
      : this.postSlow ? SENDING
      : this.postSent ? `의견을 냈습니다. 하나 더 낼 수 있습니다. ${posts.length} / ${LIMIT.postsEach}` : '';
    // 같은 글을 다시 넣으면 화면 낭독기가 또 읽는다
    if (note.textContent !== text) note.textContent = text;
    // 쓰던 칸이 사라지면 초점이 문서 처음으로 떨어진다. 까닭을 적은 줄로 옮긴다.
    if (focused && !writing) note.focus();

    const left = !open && this.posting < 0 ? input.value.trim() : '';
    part(this, 'post-left').hidden = !cleanText(left);
    part(this, 'post-left-text').textContent = left;

    part(this, 'mine-title').hidden = posts.length === 0;
    part(this, 'mine-title').textContent = `내가 낸 의견 ${posts.length} / ${LIMIT.postsEach}`;
    part(this, 'mine').replaceChildren(...posts.map((p) => h('li', {}, p.text, ...(p.hidden ? [h('span', { class: 'lv-mine-note' }, '선생님이 가렸습니다')] : []))));
  }

  private async sendPost(): Promise<void> {
    const input = part<HTMLTextAreaElement>(this, 'post-input');
    const raw = input.value;
    const checked = checkPost(raw);
    if (!checked.ok) {
      // 방금 내고 한 글자도 치지 않았으면 단추를 두 번 누른 것이다. '의견을 냈습니다'를 '의견을 써 봅시다'로 덮지 않는다.
      if (!this.postSent) this.alert('post', checked.message);
      return;
    }
    const board = this.board;
    this.posting = freeSlot(this.posts);
    this.alert('post');
    const done = whenSlow((slow) => {
      this.postSlow = slow;
      this.render();
    });
    let problem: string | undefined;
    try {
      if (!(await this.transport.post(this.code, this.posting, checked.value))) problem = '의견을 받지 못했습니다. 선생님이 받기를 마쳤을 수 있습니다.';
    } catch {
      problem = '의견이 닿지 않았습니다. 인터넷 연결을 확인하고 다시 눌러 봅시다.';
    }
    this.posting = -1;
    // 보내는 사이에 고쳐 쓴 글은 지우지 않는다. 그 사이에 다른 주제가 열렸으면 앞 주제의 일은 알리지 않는다.
    if (!problem && input.value === raw) input.value = '';
    if (this.board === board) {
      this.postSent = !problem;
      this.alert('post', problem);
    }
    done();
  }
}

customElements.define('live-join', LiveJoin);
