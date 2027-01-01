// 교사 화면 <live-host> 의 스크립트 (src/pages/live/host.astro).
// 하는 일: 통로를 열고, 준비한 물음으로 방을 만들고, 방의 자료(상태·사람·답·의견)를 들으며 지금 차례의 화면을 그린다.
// 셈과 검사는 lib/live/ 의 순수한 함수가 한다. 여기에서는 화면에 옮기기만 한다.
// 곁의 파일: host-guard.ts 잘못 누른 것 거르기 · host-fit.ts 긴 물음의 글씨 맞추기 · host-join.ts 참여 코드와 QR · host-people.ts 들어온 사람 · host-wall.ts 의견의 벽 · host-windows.ts 머리에서 여는 창
//
// 문제와 정답(RoomConfig)은 이 기기에만 둔다. 방을 연 뒤에 화면을 다시 열어도 이어 가도록 localStorage 에 적어 두고, 방을 닫을 때 지운다.
// 학생이 쓴 글(별명, 의견)은 textContent 로만 넣는다.
import { makeCode } from '#lib/live/code.ts';
import { boardCsv, csvName, pollCsv, quizCsv } from '#lib/live/csv.ts';
import { LIMIT, MODE_LABEL, isFresh, isMode, lobbyState, openState, roundKey } from '#lib/live/model.ts';
import type { Answer, Mode, Player, Post, QuizSet, RoomConfig, RoomState } from '#lib/live/model.ts';
import { readQuizSets } from '#lib/live/sets.ts';
import { accuracy, answeredCount, countChoices, standings, wall } from '#lib/live/tally.ts';
import { ConnectError } from '#lib/live/transport.ts';
import type { Transport, Unsubscribe } from '#lib/live/transport.ts';
import { POLL_PRESETS, checkPoll, checkPrompt, checkQuiz } from '#lib/live/validate.ts';
import type { Checked, DraftQuestion } from '#lib/live/validate.ts';
import { keepAwake } from '#src/lib/wake.ts';
import { connect } from './connect.ts';
import { closeDialog, download, h, openDialog, part, renderBars, showScreen } from './dom.ts';
import { fitScreen, unfitScreen } from './host-fit.ts';
import { StepGuard } from './host-guard.ts';
import { drawJoin } from './host-join.ts';
import { countText, renderPeople } from './host-people.ts';
import { Wall, sortCards } from './host-wall.ts';
import { bindWindows, closeWindows } from './host-windows.ts';

/** 열어 둔 방 (이 기기에만 적는다) */
const SAVED_KEY = 'nalssam-live:host:v1';
/** 쓰던 문제 (이 기기에만 적는다) */
const DRAFT_KEY = 'nalssam-live:draft:v1';

interface Saved {
  code: string;
  config: RoomConfig;
  /** 확인할 의견 가운데 교사가 벽에 올린 것의 id */
  opened?: string[];
}

function readJson<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* 저장소를 쓸 수 없는 브라우저: 다시 열었을 때 이어 가지 못할 뿐이다 */ }
}

const emptyDraft = (): DraftQuestion => ({ kind: 'choice', text: '', choices: Array.from({ length: LIMIT.choicesMax }, () => ''), answer: -1 });

/** 화면 → 머리의 차례 */
const STEP_OF: Record<string, string> = {
  pick: 'setup', resume: 'setup', 'setup-quiz': 'setup', 'setup-write': 'setup', 'setup-poll': 'setup', 'setup-board': 'setup',
  lobby: 'lobby', quiz: 'live', poll: 'live', board: 'live', end: 'end', closed: 'end',
};

class LiveHost extends HTMLElement {
  private transport!: Transport;
  private mode: Mode | undefined;
  private sets: QuizSet[] = [];
  private drafts: DraftQuestion[] = [];
  private draftSeq = 0;
  private code = '';
  private config: RoomConfig | undefined;
  /** undefined: 아직 듣지 못했다 · null: 방이 없다 */
  private state: RoomState | null | undefined;
  private players: Record<string, Player> = {};
  private answers: Record<string, Record<string, Answer>> = {};
  private posts: Record<string, Post> = {};
  /** 방의 자료 가운데 한 번이라도 들은 것. 이어 열면 하나씩 따로 닿는다. */
  private heard = new Set<'players' | 'posts'>();
  private stops: Unsubscribe[] = [];
  private busy = false;
  private closing = false;
  private everOnline = false;
  private guard!: StepGuard;
  private frame!: HTMLElement;
  private wall!: Wall;
  /** 확인할 의견 가운데 교사가 벽에 올린 것 */
  private opened = new Set<string>();
  /** '내보내기'가 나와 있는 사람 */
  private who: string | undefined;
  private awake: { stop(): void } | undefined;
  /** 글씨를 맞추어 둔 물음과 창의 크기 */
  private fitted = '';

  connectedCallback(): void {
    // 머리(참여 코드, 사람 수)의 단추는 이 요소의 바깥에 있다. 화면의 틀에서 함께 듣는다.
    const frame = this.frame = this.closest<HTMLElement>('.lv') ?? this;
    this.guard = new StepGuard(frame);
    this.wall = new Wall(this, () => this.render());
    bindWindows(frame);
    frame.addEventListener('click', (e) => void this.onClick(e));
    frame.addEventListener('input', (e) => this.onInput(e));
    frame.addEventListener('change', (e) => this.onInput(e));
    // 화면을 가득 채우는 기능이 없는 기기(아이폰)에는 단추를 두지 않는다
    const full = part(document, 'fullscreen');
    full.hidden = !document.fullscreenEnabled;
    addEventListener('resize', () => this.render());
    document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement ? '전체 화면 끝내기' : '전체 화면'; });
    void this.start();
  }

  // ───── 시작 ─────

  private async start(): Promise<void> {
    try {
      this.transport = await connect('host');
    } catch (error) {
      if (error instanceof ConnectError) part(this, 'error-text').textContent = error.message;
      this.screen('error');
      return;
    }
    this.transport.watchConnection((online) => {
      // 처음 이어지기 전의 '끊김'은 알리지 않는다 (막 여는 중이다)
      if (online) this.everOnline = true;
      part(document, 'offline').hidden = online || !this.everOnline;
    });
    const mode = new URLSearchParams(location.search).get('mode');
    this.mode = isMode(mode) ? mode : undefined;

    const saved = readJson<Saved>(SAVED_KEY);
    if (saved?.code && saved.config && isMode(saved.config.mode)) {
      const meta = await this.transport.readMeta(saved.code).catch(() => null);
      if (meta && meta.host === this.transport.uid && isFresh(meta.createdAt, Date.now())) {
        this.code = saved.code;
        this.config = saved.config;
        this.opened = new Set(Array.isArray(saved.opened) ? saved.opened : []);
        part(this, 'resume-text').textContent = `${MODE_LABEL[saved.config.mode]} · 참여 코드 ${saved.code}`;
        this.screen('resume');
        return;
      }
      // 12시간이 지났거나 이미 닫힌 방: 남은 자료가 있으면 지우고 흔적을 없앤다
      if (meta && meta.host === this.transport.uid) await this.transport.closeRoom(saved.code).catch(() => undefined);
      writeJson(SAVED_KEY, undefined);
    }
    await this.setup();
  }

  /** ① 준비 화면을 연다 */
  private async setup(): Promise<void> {
    if (!this.mode) {
      this.screen('pick');
      return;
    }
    const label = part(document, 'mode');
    label.textContent = MODE_LABEL[this.mode];
    label.hidden = false;
    if (this.mode === 'poll') this.screen('setup-poll');
    else if (this.mode === 'board') this.screen('setup-board');
    else {
      this.sets = await this.loadSets();
      this.renderSets();
      part(this, 'to-sets').hidden = this.sets.length === 0;
      part(this, 'no-sets').hidden = this.sets.length > 0;
      if (this.sets.length > 0) this.screen('setup-quiz');
      else this.openEditor();
    }
  }

  private async loadSets(): Promise<QuizSet[]> {
    try {
      const res = await fetch(this.dataset.sets!, { headers: { Accept: 'application/json' } });
      return res.ok ? readQuizSets(await res.json()) : [];
    } catch {
      return [];
    }
  }

  // ───── 화면 고르기 ─────

  private screen(name: string, focus = true): void {
    showScreen(this, name, focus);
    const step = STEP_OF[name];
    this.frame.dataset.step = step ?? 'setup';
    if (name !== 'quiz' && name !== 'poll') {
      this.fitted = '';
      unfitScreen(this.frame);
    }
    for (const li of part(document, 'steps').querySelectorAll<HTMLElement>('[data-step]')) {
      if (li.dataset.step === step) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    }
    const state = this.state;
    this.guard.at([name, state?.phase, state?.round, state?.revealed].join(' '));
  }

  private alert(name: string, message?: string): void {
    const box = part(this, `alert-${name}`);
    box.textContent = message ?? '';
    box.hidden = !message;
  }

  // ───── 누르기 ─────

  private async onClick(e: MouseEvent): Promise<void> {
    const target = (e.target as Element | null)?.closest<HTMLElement>('[data-act]');
    if (!target) return;
    const act = target.dataset.act!;
    if (!this.guard.accepts(act, e) || this.tap(act, target) || this.busy) return;
    this.busy = true;
    const trouble = part(document, 'trouble');
    // 연결이 끊긴 동안에는 쓰기가 끝나지 않고 기다린다. 그동안 단추가 모두 죽지 않게 4초 뒤에는 다음 누르기를 받는다.
    const done = this.act(act, target).then(() => { trouble.hidden = true; }, () => {
      // 쓰기가 막혔다 (방을 연 지 12시간이 지났거나, 이 기기가 방의 주인이 아니다)
      trouble.hidden = false;
      this.render();
    });
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 4000))]);
    this.busy = false;
  }

  /** 이 화면 안에서 끝나는 일. 방의 자료를 쓰지 않으므로 앞의 쓰기가 끝나기를 기다리지 않고 바로 한다. 여기에서 한 일이면 true. */
  private tap(act: string, target: HTMLElement): boolean {
    switch (act) {
      case 'fullscreen':
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => undefined);
        return true;
      case 'who':
        this.who = this.who === target.dataset.uid ? undefined : target.dataset.uid;
        this.render();
        return true;
      case 'wall-more': this.wall.flush(); return true;
      case 'post-open': this.wall.open(target.dataset.id!); return true;
      case 'post-prev': this.wall.move(-1); return true;
      case 'post-next': this.wall.move(1); return true;
      case 'post-close': this.wall.close(); return true;
      case 'post-allow':
        this.opened.add(target.dataset.id!);
        this.save();
        this.render();
        return true;
      default: return false;
    }
  }

  private async act(act: string, target: HTMLElement): Promise<void> {
    switch (act) {
      case 'resume': this.listen(); break;
      case 'discard':
        await this.transport.closeRoom(this.code).catch(() => undefined);
        writeJson(SAVED_KEY, undefined);
        this.code = '';
        this.config = undefined;
        await this.setup();
        break;
      case 'retry': location.reload(); break;

      // ① 준비
      case 'create-set': {
        const picked = this.querySelector<HTMLInputElement>('input[name="set"]:checked');
        const set = this.sets.find((s) => s.id === picked?.value);
        if (!set) {
          this.alert('quiz', '문제 묶음을 하나 골라 주세요.');
          break;
        }
        await this.create({ mode: 'quiz', title: `${set.course} ${set.title}`, scored: set.scored, questions: set.questions });
        break;
      }
      case 'write': this.openEditor(); break;
      case 'pick-set': this.screen('setup-quiz'); break;
      case 'add-question':
        if (this.drafts.length >= LIMIT.questions) {
          this.alert('write', `문제는 ${LIMIT.questions}개까지 씁니다.`);
          break;
        }
        this.drafts.push(emptyDraft());
        this.renderDrafts();
        this.querySelector<HTMLElement>('.lv-draft:last-child textarea')?.focus();
        break;
      case 'remove-question': {
        const items = [...part(this, 'drafts').children];
        const at = items.indexOf(target.closest('.lv-draft')!);
        if (at >= 0) this.drafts.splice(at, 1);
        if (this.drafts.length === 0) this.drafts.push(emptyDraft());
        writeJson(DRAFT_KEY, this.drafts);
        this.renderDrafts();
        break;
      }
      case 'create-quiz': {
        const checked = checkQuiz(this.drafts);
        if (this.rejected('write', checked)) break;
        await this.create({ mode: 'quiz', title: '직접 쓴 문제', scored: true, questions: checked.value });
        break;
      }
      case 'preset': {
        const preset = POLL_PRESETS[Number(target.dataset.preset)];
        const inputs = part(this, 'poll-options').querySelectorAll('input');
        inputs.forEach((input, i) => { input.value = preset?.options[i] ?? ''; });
        this.alert('poll');
        break;
      }
      case 'create-poll': {
        const options = [...part(this, 'poll-options').querySelectorAll('input')].map((i) => i.value);
        const checked = checkPoll(part<HTMLTextAreaElement>(this, 'poll-question').value, options);
        if (this.rejected('poll', checked)) break;
        await this.create({ mode: 'poll', ...checked.value });
        break;
      }
      case 'create-board': {
        const checked = checkPrompt(part<HTMLTextAreaElement>(this, 'board-prompt').value);
        if (this.rejected('board', checked)) break;
        await this.create({ mode: 'board', prompt: checked.value });
        break;
      }

      // ② 대기
      case 'start': await this.transport.writeState(this.code, openState(this.config!, 0)); break;
      case 'kick': {
        // 초점은 다음 사람의 이름으로 옮긴다. 다음 사람의 '내보내기'에 두면 엔터를 한 번 더 누른 것이 그 사람까지 내보낸다.
        const chip = target.closest('li')!;
        const next = (chip.nextElementSibling ?? chip.previousElementSibling)?.querySelector<HTMLElement>('.lv-chip-name');
        (next ?? chip.closest('ul')!.parentElement!.querySelector<HTMLElement>('h2'))?.focus();
        this.who = undefined;
        await this.transport.removePlayer(this.code, target.dataset.uid!);
        break;
      }

      // ③ 진행
      case 'quiz-next': await this.quizNext(); break;
      case 'finish':
        // 아무도 내지 않았는데 누른 것은 잘못 누른 것일 때가 많다. 그때만 묻는다.
        if (this.turnedIn() === 0) {
          openDialog(part<HTMLDialogElement>(this, 'finish-dialog'));
          break;
        }
        await this.finish();
        break;
      case 'finish-now':
        closeDialog(part<HTMLDialogElement>(this, 'finish-dialog'));
        await this.finish();
        break;
      case 'cancel-finish': closeDialog(part<HTMLDialogElement>(this, 'finish-dialog')); break;
      case 'hide': await this.transport.hidePost(this.code, target.dataset.id!, true); break;
      case 'unhide': {
        // 다시 보이기로 한 글은 교사가 읽은 글이다. '확인할 의견'으로 돌아가지 않게 벽에 올린 것으로 적는다.
        const id = target.dataset.id!;
        this.opened.add(id);
        this.save();
        await this.transport.hidePost(this.code, id, false);
        break;
      }
      case 'post-hide': {
        const id = this.wall.takeBig();
        if (id) await this.transport.hidePost(this.code, id, true);
        break;
      }
      case 'post-remove': await this.transport.removePost(this.code, target.dataset.id!); break;

      // ④ 마무리
      case 'csv': this.downloadCsv(); break;
      // 같은 회차로 다시 연다: 이미 낸 사람의 것은 그대로 두고, 아직 내지 않은 사람에게 물음이 다시 간다
      case 'reopen': await this.transport.writeState(this.code, openState(this.config!, 0)); break;
      case 'ask-close': openDialog(part<HTMLDialogElement>(this, 'close-dialog')); break;
      case 'cancel-close': closeDialog(part<HTMLDialogElement>(this, 'close-dialog')); break;
      case 'close': await this.close(); break;
    }
  }

  /** 검사에 걸렸으면 그 문장을 보여 주고 true */
  private rejected<T>(name: string, checked: Checked<T>): checked is { ok: false; message: string } {
    this.alert(name, checked.ok ? undefined : checked.message);
    return !checked.ok;
  }

  private onInput(e: Event): void {
    const target = e.target as HTMLElement;
    if (target.matches('[data-el="show-names"]')) {
      for (const name of ['wall', 'post-dialog']) part(this, name).dataset.names = String((target as HTMLInputElement).checked);
      return;
    }
    if (target.matches('input[name="set"]')) {
      this.alert('quiz');
      return;
    }
    if (target.closest('[data-el="drafts"]')) {
      this.readDrafts();
      writeJson(DRAFT_KEY, this.drafts);
      this.alert('write');
    }
  }

  // ───── ① 준비: 문제 묶음, 문제 쓰기 ─────

  private renderSets(): void {
    part(this, 'sets').replaceChildren(...this.sets.map((set) => {
      const sub = h('span', { class: 'lv-set-sub' }, `${set.course} · 문제 ${set.questions.length}개`);
      if (set.draft) sub.append(h('span', { class: 'lv-tag' }, '초안'));
      if (!set.scored) sub.append(h('span', { class: 'lv-tag' }, '순위 없음'));
      return h('li', {}, h('label', { class: 'lv-set' },
        h('input', { type: 'radio', name: 'set', value: set.id }),
        h('span', { class: 'lv-set-title' }, set.title),
        sub,
      ));
    }));
    // 차시 자료실에서 넘어왔으면(?set=<묶음 id>) 그 차시의 묶음을 골라 둔다. 두 차시 묶음이면 앞 차시의 것이다.
    const want = new URLSearchParams(location.search).get('set');
    const found = want ? this.sets.find((s) => s.id === want || s.id.startsWith(`${want}#`)) : undefined;
    if (found) {
      const input = [...this.querySelectorAll<HTMLInputElement>('input[name="set"]')].find((i) => i.value === found.id);
      if (input) input.checked = true;
    }
  }

  private openEditor(): void {
    if (this.drafts.length === 0) {
      const saved = readJson<DraftQuestion[]>(DRAFT_KEY);
      this.drafts = Array.isArray(saved) && saved.length > 0
        ? saved.slice(0, LIMIT.questions).map((d) => ({
          kind: d?.kind === 'ox' ? 'ox' : 'choice',
          text: typeof d?.text === 'string' ? d.text : '',
          choices: Array.from({ length: LIMIT.choicesMax }, (_, i) => (Array.isArray(d?.choices) && typeof d.choices[i] === 'string' ? d.choices[i] : '')),
          answer: Number.isInteger(d?.answer) ? d.answer : -1,
        }))
        : [emptyDraft()];
    }
    this.renderDrafts();
    this.screen('setup-write');
  }

  /** 쓰던 문제를 화면에 옮긴다 */
  private renderDrafts(): void {
    const template = part<HTMLTemplateElement>(this, 'draft-template');
    part(this, 'drafts').replaceChildren(...this.drafts.map((draft, i) => {
      const item = (template.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
      // 라디오 단추는 이름이 같은 것끼리 하나만 골라진다. 문제마다 다른 이름을 붙인다.
      const seq = ++this.draftSeq;
      const f = <T extends HTMLElement>(name: string) => [...item.querySelectorAll<T>(`[data-f="${name}"]`)];
      f('no')[0].textContent = `${i + 1}번 문제`;
      f<HTMLTextAreaElement>('text')[0].value = draft.text;
      for (const radio of f<HTMLInputElement>('kind')) {
        radio.name = `kind-${seq}`;
        radio.checked = radio.value === draft.kind;
      }
      f<HTMLInputElement>('choice').forEach((input, n) => { input.value = draft.choices[n] ?? ''; });
      for (const radio of f<HTMLInputElement>('answer')) {
        radio.name = `answer-${seq}`;
        radio.checked = draft.kind === 'choice' && Number(radio.value) === draft.answer;
      }
      for (const radio of f<HTMLInputElement>('ox-answer')) {
        radio.name = `ox-${seq}`;
        radio.checked = draft.kind === 'ox' && Number(radio.value) === draft.answer;
      }
      f('choices')[0].hidden = draft.kind === 'ox';
      f('ox')[0].hidden = draft.kind !== 'ox';
      return item;
    }));
  }

  /** 화면에 써넣은 것을 읽는다 */
  private readDrafts(): void {
    this.drafts = [...part(this, 'drafts').children].map((item) => {
      const f = <T extends HTMLElement>(name: string) => [...item.querySelectorAll<T>(`[data-f="${name}"]`)];
      const kind = f<HTMLInputElement>('kind').find((r) => r.checked)?.value === 'ox' ? 'ox' : 'choice';
      const picked = f<HTMLInputElement>(kind === 'ox' ? 'ox-answer' : 'answer').find((r) => r.checked);
      f('choices')[0].hidden = kind === 'ox';
      f('ox')[0].hidden = kind !== 'ox';
      return { kind, text: f<HTMLTextAreaElement>('text')[0].value, choices: f<HTMLInputElement>('choice').map((c) => c.value), answer: picked ? Number(picked.value) : -1 };
    });
  }

  // ───── 방 만들기, 듣기 ─────

  private async create(config: RoomConfig): Promise<void> {
    try {
      // 코드가 이미 쓰이고 있으면 다시 뽑는다
      for (let tries = 0; tries < 5; tries++) {
        const code = makeCode();
        if (!(await this.transport.createRoom(code, config.mode, lobbyState(config)))) continue;
        this.code = code;
        this.config = config;
        this.state = undefined;
        this.opened.clear();
        this.save();
        this.listen();
        return;
      }
    } catch { /* 아래에서 알린다 */ }
    this.alert((this.dataset.screen ?? '').replace('setup-', ''), '방을 만들지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
  }

  /** 이어 갈 때 쓸 것을 이 기기에 적는다 */
  private save(): void {
    writeJson(SAVED_KEY, { code: this.code, config: this.config!, opened: [...this.opened] } satisfies Saved);
  }

  /** 방의 자료를 듣기 시작한다. 들을 때마다 화면을 다시 그린다. */
  private listen(): void {
    const t = this.transport;
    // 모둠 활동을 하는 동안 교사는 컴퓨터를 만지지 않는다. 그사이 화면 보호기가 참여 코드와 결과를 덮지 않게 한다.
    this.awake = keepAwake();
    this.heard.clear();
    this.wall.reset();
    drawJoin(this, this.code);
    const label = part(document, 'mode');
    label.textContent = MODE_LABEL[this.config!.mode];
    label.hidden = false;
    this.stops.push(
      t.watchState(this.code, (state) => { this.state = state; this.render(); }),
      t.watchPlayers(this.code, (players) => { this.players = players; this.heard.add('players'); this.render(); }),
      t.watchAnswers(this.code, (answers) => { this.answers = answers; this.render(); }),
      t.watchPosts(this.code, (posts) => { this.posts = posts; this.heard.add('posts'); this.render(); }),
    );
  }

  private stop(): void {
    this.awake?.stop();
    for (const stop of this.stops.splice(0)) stop();
  }

  // ───── 그리기 ─────

  private render(): void {
    const config = this.config;
    if (!config || this.closing) return;
    const state = this.state;
    // 상태가 닿기 전에 사람이나 답이 먼저 닿을 수 있다. 그때는 기다린다.
    if (state === undefined) return;
    if (state === null) {
      // 듣는 중에 방이 사라졌다 (다른 탭에서 닫았다)
      this.closed();
      return;
    }
    const count = Object.keys(this.players).length;
    part(document, 'room').hidden = false;
    part(document, 'room-code').textContent = this.code;
    part(document, 'room-count').textContent = countText(this.players);
    this.renderRoom(count);

    if (state.phase === 'lobby') {
      this.screen('lobby');
    } else if (state.phase === 'ended') {
      this.renderEnd(config);
      this.screen('end');
    } else if (config.mode === 'quiz') {
      // 다음 문제로 넘어가면 같은 화면이어도 물음을 다시 읽게 초점을 옮긴다
      const moved = this.dataset.round !== state.round;
      this.dataset.round = state.round;
      this.screen('quiz');
      this.renderQuiz(config, state, count);
      if (moved) {
        const title = part(this, 'quiz-text');
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      }
    } else if (config.mode === 'poll') {
      const counts = countChoices(this.answers[state.round], config.options.length, this.players);
      part(this, 'poll-text').textContent = config.question;
      renderBars(part(this, 'poll-bars'), config.options.map((label, i) => ({ label, count: counts[i] })));
      part(this, 'poll-answered').textContent = `투표한 사람 ${counts.reduce((a, b) => a + b, 0)} / ${count}`;
      this.screen('poll');
      this.fit(state.round);
    } else {
      part(this, 'board-text').textContent = config.prompt;
      this.drawWall('board-live');
      part(this, 'board-count').textContent = `의견 ${wall(this.posts, this.players).length}개`;
      this.screen('board');
    }
  }

  private drawWall(box: string): void {
    this.wall.render(part(this, box), this.posts, this.players, this.opened, this.heard.size === 2);
  }

  /** 들어온 사람: 대기 화면의 목록과, 머리에서 여는 창의 목록 */
  private renderRoom(count: number): void {
    const title = `들어온 사람 ${countText(this.players)}`;
    part(this, 'lobby-count').textContent = title;
    part(this, 'people-title').textContent = title;
    part(this, 'lobby-empty').hidden = count > 0;
    for (const name of ['lobby-how', 'people-how']) part(this, name).hidden = count === 0;
    for (const name of ['chips', 'people']) renderPeople(part(this, name), this.players, this.who);
  }

  /** 물음이 바뀌었거나 창의 크기가 바뀌었을 때 글씨를 맞춘다. 화면이 보이고 있어야 잴 수 있다. full 은 가장 길어지는 모습을 그리는 함수다. */
  private fit(round: string, full: () => void = () => {}): void {
    const key = [this.config!.mode, round, innerWidth, innerHeight].join(' ');
    if (this.fitted === key) return;
    this.fitted = key;
    full();
    fitScreen(this.frame);
  }

  private renderQuiz(config: Extract<RoomConfig, { mode: 'quiz' }>, state: RoomState, count: number): void {
    const q = config.questions[state.index];
    if (!q) return;
    const round = this.answers[state.round];
    const counts = countChoices(round, q.choices.length, this.players);
    part(this, 'quiz-progress').textContent = `문제 ${state.index + 1} / ${config.questions.length}`;
    part(this, 'quiz-text').textContent = q.text;
    const bars = part(this, 'quiz-bars');
    // 보기가 셋이면 두 칸짜리 표에 빈칸이 남는다. 셋까지는 한 줄에 하나씩, 넷부터 두 줄 두 칸이다.
    bars.dataset.layout = q.choices.length <= 3 ? 'row' : 'grid';
    bars.dataset.kind = 'quiz';
    const explain = part(this, 'quiz-explain');
    explain.textContent = q.explain ?? '';
    const draw = (open: boolean): void => {
      bars.dataset.open = String(open);
      renderBars(bars, q.choices.map((label, i) => ({ label, count: open ? 0 : counts[i], tags: !open && i === q.answer ? ['정답'] : [], strong: !open && i === q.answer })), q.kind);
      explain.hidden = open || !q.explain;
    };
    // 글씨는 정답과 풀이까지 다 보이는 모습에 맞춘다. 그래야 정답을 공개할 때 물음의 크기가 바뀌지 않는다.
    this.fit(state.round, () => draw(false));
    draw(!state.revealed);
    part(this, 'quiz-answered').textContent = `답한 사람 ${answeredCount(round, q.choices.length, this.players)} / ${count}`;
    part(this, 'quiz-next').textContent = !state.revealed ? '정답 공개' : state.index + 1 < config.questions.length ? '다음 문제' : '결과 보기';
    // 공개한 뒤에 막 닿은 답이 있으면 학생 화면에 보낸 수를 맞춘다 (받기를 닫는 것과 답이 엇갈려 닿는 때)
    if (state.revealed && state.counts && state.counts.join() !== counts.join()) void this.transport.writeState(this.code, { ...state, counts }).catch(() => undefined);
  }

  private renderEnd(config: RoomConfig): void {
    const count = Object.keys(this.players).length;
    part(this, 'end-quiz').hidden = config.mode !== 'quiz';
    part(this, 'end-poll').hidden = config.mode !== 'poll';
    part(this, 'end-board').hidden = config.mode !== 'board';
    part(this, 'reopen').hidden = config.mode === 'quiz';
    const lead = part(this, 'end-lead');
    if (config.mode === 'quiz') {
      lead.textContent = `${config.title} · 함께한 사람 ${count}명`;
      part(this, 'end-quiz').dataset.columns = config.scored ? '2' : '1';
      part(this, 'end-rank-box').hidden = !config.scored;
      if (config.scored) {
        part(this, 'end-rank').replaceChildren(...standings(config.questions, this.players, this.answers).map((s) => h('li', { 'data-rank': String(s.rank) },
          h('span', { class: 'lv-rank-no' }, `${s.rank}위`),
          h('span', {}, s.name),
          h('span', {}, `${s.correct} / ${config.questions.length}`),
        )));
      }
      const acc = accuracy(config.questions, this.players, this.answers);
      part(this, 'end-acc').replaceChildren(...config.questions.map((q, i) => h('li', {},
        h('span', { class: 'lv-acc-q' }, `${i + 1}번 ${q.text}`),
        h('span', { class: 'lv-acc-rate' }, `정답률 ${acc[i].rate}%`),
        h('span', { class: 'lv-acc-answer' }, `정답: ${q.choices[q.answer]} · 답한 사람 ${acc[i].answered}명 가운데 ${acc[i].correct}명이 맞힘`),
      )));
    } else if (config.mode === 'poll') {
      const counts = countChoices(this.answers[roundKey(0)], config.options.length, this.players);
      lead.textContent = `${config.question} · 투표한 사람 ${counts.reduce((a, b) => a + b, 0)}명`;
      renderBars(part(this, 'end-poll'), config.options.map((label, i) => ({ label, count: counts[i] })));
    } else {
      lead.textContent = `${config.prompt} · 의견 ${wall(this.posts, this.players).length}개`;
      this.drawWall('end-board');
    }
  }

  // ───── ③ 진행 ─────

  private async quizNext(): Promise<void> {
    const config = this.config;
    const state = this.state;
    if (config?.mode !== 'quiz' || !state || state.phase !== 'live') return;
    const q = config.questions[state.index];
    if (!state.revealed) {
      // 정답 공개: 받기를 닫고, 정답과 보기마다의 사람 수를 학생 화면에 보낸다
      const counts = countChoices(this.answers[state.round], q.choices.length, this.players);
      await this.transport.writeState(this.code, { ...state, revealed: true, closed: true, answer: q.answer, counts });
    } else if (state.index + 1 < config.questions.length) {
      await this.transport.writeState(this.code, openState(config, state.index + 1));
    } else {
      await this.transport.writeState(this.code, { phase: 'ended', index: state.index, total: state.total, round: state.round, revealed: true, closed: true });
    }
  }

  /** 지금 투표나 의견 모으기에 낸 것의 수 */
  private turnedIn(): number {
    const config = this.config;
    if (!config || !this.state) return 0;
    if (config.mode === 'poll') return answeredCount(this.answers[this.state.round], config.options.length, this.players);
    return wall(this.posts, this.players).length;
  }

  /** 투표와 의견 모으기의 마감 */
  private async finish(): Promise<void> {
    const config = this.config;
    const state = this.state;
    if (!config || !state || state.phase !== 'live') return;
    if (config.mode === 'poll') {
      const counts = countChoices(this.answers[state.round], config.options.length, this.players);
      await this.transport.writeState(this.code, { ...state, phase: 'ended', closed: true, revealed: true, counts });
    } else {
      await this.transport.writeState(this.code, { ...state, phase: 'ended', closed: true });
    }
  }

  // ───── ④ 마무리 ─────

  private downloadCsv(): void {
    const config = this.config;
    if (!config) return;
    const text = config.mode === 'quiz' ? quizCsv(config.questions, this.players, this.answers, config.scored)
      : config.mode === 'poll' ? pollCsv(config.question, config.options, this.players, this.answers)
      : boardCsv(config.prompt, this.players, this.posts, new Set(sortCards(this.posts, this.players, this.opened).held.map((c) => c.id)));
    download(csvName(config.mode, this.code, new Date()), text);
  }

  private async close(): Promise<void> {
    this.closing = true;
    this.stop();
    try {
      await this.transport.closeRoom(this.code);
    } catch {
      // 지우지 못했다: 화면을 그대로 두고 다시 듣는다
      this.closing = false;
      closeDialog(part<HTMLDialogElement>(this, 'close-dialog'));
      this.listen();
      return;
    }
    this.closed();
  }

  private closed(): void {
    this.closing = true;
    this.stop();
    writeJson(SAVED_KEY, undefined);
    for (const dialog of this.querySelectorAll('dialog')) closeDialog(dialog);
    closeWindows(this);
    part(document, 'room').hidden = true;
    this.screen('closed');
  }
}

customElements.define('live-host', LiveHost);
