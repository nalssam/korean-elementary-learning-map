// 연습 모드의 통로. 서버 없이, 한 브라우저의 탭끼리만 이어진다.
// 자료는 localStorage 에 두고(늦게 연 탭도 지금 상태를 읽는다), 바뀌었다는 것만 BroadcastChannel 로 다른 탭에 알린다.
// 알림이 저장소보다 먼저 닿을 수 있다 (브라우저는 탭마다 저장소의 사본을 두고 조금 늦게 맞춘다). 그때 읽으면 옛 값이 나온다.
// 그래서 알림을 받는 쪽(connect.ts)은 저장소가 바뀌었다는 브라우저의 알림(storage 이벤트)도 같은 통로로 넣어 준다.
// 여러 열쇠를 지우는 일(방 닫기)은 meta 부터 지운다. 반쯤 지워진 것을 읽은 탭도 '방이 없다'로 읽는다.
// 실시간 서버의 설정이 없을 때 저절로 쓰이고, 그때 두 화면은 '연습 모드'라고 알린다. 시험(tests/live/)도 이 통로로 돈다.
//
// 값마다 열쇠를 따로 둔다 ("nalssam-live:v1:<코드>:a:<회차>:<id>"). 방 전체를 한 값으로 두면 두 탭이 같은 때에 읽고 고쳐 쓰다가
// 한쪽의 답이 사라진다. 열쇠가 따로면 쓰기가 값 하나를 놓는 일이라 서로 덮어쓰지 않는다.
//
// 서버 규칙이 막는 것을 여기에서도 똑같이 막는다 (transport.ts 의 약속). 연습해 본 것과 실제 수업이 다르게 굴지 않게 하려는 것이다.
// 저장소와 알림 통로는 밖에서 받는다. 브라우저에서는 localStorage 와 BroadcastChannel 을, 시험에서는 가짜를 넣는다.
import { LIMIT, isFresh, isMode, postKey } from './model.ts';
import type { Answer, Mode, MyPost, Player, Post, RoomMeta, RoomState } from './model.ts';
import { readState } from './read.ts';
import type { Transport, Unsubscribe } from './transport.ts';
import { checkNickname, checkPost } from './validate.ts';

/** localStorage 에서 쓰는 것만 */
export interface KeyStore {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
/** BroadcastChannel 에서 쓰는 것만. 받는 값은 { code } (그 방이 바뀌었다) 또는 { all: true } (무엇이 바뀌었는지 모른다) 이다. */
export interface Signal {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}
export interface LocalOptions {
  store: KeyStore;
  signal: Signal;
  /** 이 탭의 익명 id */
  uid: string;
  /** 이 탭이 떠나거나(false) 다시 보일(true) 때 알려 주는 것. 브라우저에서는 pagehide 와 pageshow 다. */
  presence?: (cb: (here: boolean) => void) => Unsubscribe;
  /** 지금 시각 (ms). 시험에서 시간을 옮겨 본다. */
  now?: () => number;
}

export const LOCAL_PREFIX = 'nalssam-live:v1:';
/** 알림 통로의 이름 */
export const LOCAL_CHANNEL = 'nalssam-live';

interface Listener { code: string; read: () => unknown; cb: (value: never) => void; last?: string }

export class LocalTransport implements Transport {
  readonly kind = 'local';
  readonly uid: string;
  private store: KeyStore;
  private signal: Signal;
  private presence: NonNullable<LocalOptions['presence']>;
  private now: () => number;
  private listeners = new Set<Listener>();

  constructor(options: LocalOptions) {
    this.store = options.store;
    this.signal = options.signal;
    this.uid = options.uid;
    this.presence = options.presence ?? (() => () => {});
    this.now = options.now ?? Date.now;
    // 다른 탭이 무엇을 바꿨다고 알리면 그 방을 듣는 것들을 다시 읽는다
    this.signal.onmessage = (event) => {
      const data = event.data as { code?: unknown; all?: unknown } | null;
      if (typeof data?.code === 'string') this.refresh(data.code);
      else if (data?.all === true) for (const code of new Set([...this.listeners].map((l) => l.code))) this.refresh(code);
    };
    this.sweep();
  }

  // ───── 열쇠와 값 ─────

  private key(code: string, ...parts: string[]): string {
    return `${LOCAL_PREFIX}${code}:${parts.join(':')}`;
  }
  private read<T>(key: string): T | null {
    const raw = this.store.getItem(key);
    if (raw === null) return null;
    try { return JSON.parse(raw) as T; } catch { return null; }
  }
  private write(key: string, value: unknown): void {
    this.store.setItem(key, JSON.stringify(value));
  }
  /** 그 머리로 시작하는 열쇠들. 지우면서 돌 수 있게 먼저 모아 둔다. */
  private keys(prefix: string): string[] {
    const out: string[] = [];
    for (let i = 0; i < this.store.length; i++) {
      const k = this.store.key(i);
      if (k?.startsWith(prefix)) out.push(k);
    }
    return out;
  }
  /** 머리 아래의 값들을 열쇠의 꼬리 → 값으로 */
  private under<T>(prefix: string): Record<string, T> {
    const out: Record<string, T> = {};
    for (const k of this.keys(prefix).sort()) {
      const v = this.read<T>(k);
      if (v !== null) out[k.slice(prefix.length)] = v;
    }
    return out;
  }

  private meta(code: string): RoomMeta | null {
    const m = this.read<RoomMeta>(this.key(code, 'meta'));
    return m && typeof m.host === 'string' && isMode(m.mode) && typeof m.createdAt === 'number' ? m : null;
  }
  private state(code: string): RoomState | null {
    return readState(this.read<unknown>(this.key(code, 'state')));
  }
  /** 쓸 수 있는 방인가: 있고, 연 지 12시간이 지나지 않았다 */
  private open(code: string): RoomMeta | null {
    const m = this.meta(code);
    return m && isFresh(m.createdAt, this.now()) ? m : null;
  }
  /** 방을 연 교사만 하는 일 앞에서 부른다. 그 방의 meta 를 준다. */
  private asHost(code: string): RoomMeta {
    const m = this.open(code);
    if (m?.host !== this.uid) throw new Error('이 방을 연 화면에서만 할 수 있습니다.');
    return m;
  }
  private removeRoom(code: string): void {
    // meta 부터: 지우는 도중의 모습을 읽은 다른 탭이 '사람만 사라졌다'가 아니라 '방이 없다'로 읽게 한다
    this.store.removeItem(this.key(code, 'meta'));
    for (const k of this.keys(this.key(code, ''))) this.store.removeItem(k);
  }

  /** 닫지 않고 남은 방 치우기: 연 지 12시간이 지났거나 meta 가 없는 방의 열쇠를 모두 지운다. 통로를 만들 때 한 번 돈다. */
  sweep(): void {
    const codes = new Set(this.keys(LOCAL_PREFIX).map((k) => k.slice(LOCAL_PREFIX.length).split(':')[0]));
    for (const code of codes) if (!this.open(code)) this.removeRoom(code);
  }

  // ───── 듣기 ─────

  private watch<T>(code: string, read: () => T, cb: (value: T) => void): Unsubscribe {
    const l: Listener = { code, read, cb: cb as (value: never) => void };
    this.listeners.add(l);
    // 처음 값은 곧바로가 아니라 이 일이 끝난 뒤에 준다 (서버 통로와 같게: 부른 쪽이 돌려받은 '그만 듣기'를 먼저 손에 쥔다)
    queueMicrotask(() => this.fire(l));
    return () => { this.listeners.delete(l); };
  }
  /** 값이 앞의 것과 다를 때만 부른다 */
  private fire(l: Listener): void {
    if (!this.listeners.has(l)) return;
    const value = l.read();
    const text = JSON.stringify(value) ?? 'null';
    if (text === l.last) return;
    l.last = text;
    (l.cb as (value: unknown) => void)(value);
  }
  private refresh(code: string): void {
    for (const l of [...this.listeners]) if (l.code === code) this.fire(l);
  }
  /** 이 탭이 무엇을 바꾼 뒤: 이 탭의 듣는 것들을 다시 읽고 다른 탭에 알린다 */
  private changed(code: string): void {
    this.refresh(code);
    this.signal.postMessage({ code });
  }

  // ───── 함께 쓰는 것 ─────

  async readMeta(code: string): Promise<RoomMeta | null> {
    return this.meta(code);
  }
  watchState(code: string, cb: (state: RoomState | null) => void): Unsubscribe {
    return this.watch(code, () => (this.meta(code) ? this.state(code) : null), cb);
  }
  watchConnection(cb: (online: boolean) => void): Unsubscribe {
    let on = true;
    queueMicrotask(() => { if (on) cb(true); });
    return () => { on = false; };
  }
  release(): void {
    // 놓을 연결이 없다
  }

  // ───── 교사 ─────

  async createRoom(code: string, mode: Mode, state: RoomState): Promise<boolean> {
    if (this.open(code)) return false;
    // 낡은 방이 그 코드를 쥐고 있었으면 통째로 갈아 치운다
    this.removeRoom(code);
    this.write(this.key(code, 'meta'), { host: this.uid, mode, createdAt: this.now() } satisfies RoomMeta);
    this.write(this.key(code, 'state'), state);
    this.changed(code);
    return true;
  }
  async writeState(code: string, state: RoomState): Promise<void> {
    this.asHost(code);
    this.write(this.key(code, 'state'), state);
    this.changed(code);
  }
  async writeMode(code: string, mode: Mode): Promise<void> {
    this.write(this.key(code, 'meta'), { ...this.asHost(code), mode } satisfies RoomMeta);
    this.changed(code);
  }
  async removePlayer(code: string, uid: string): Promise<void> {
    this.asHost(code);
    this.store.removeItem(this.key(code, 'p', uid));
    this.changed(code);
  }
  async renamePlayer(code: string, uid: string, nickname: string): Promise<boolean> {
    this.asHost(code);
    const name = checkNickname(nickname);
    const key = this.key(code, 'p', uid);
    const player = this.read<Player>(key);
    if (!name.ok || !player) return false;
    this.write(key, { ...player, nickname: name.value } satisfies Player);
    this.changed(code);
    return true;
  }
  async hidePost(code: string, id: string, hidden: boolean): Promise<void> {
    this.asHost(code);
    const key = this.key(code, 'post', id);
    const post = this.read<Post>(key);
    if (!post) return;
    this.write(key, { ...post, hidden });
    this.changed(code);
  }
  async removePost(code: string, id: string): Promise<void> {
    this.asHost(code);
    this.store.removeItem(this.key(code, 'post', id));
    this.changed(code);
  }
  async clearPosts(code: string): Promise<void> {
    this.asHost(code);
    for (const k of this.keys(this.key(code, 'post', ''))) this.store.removeItem(k);
    this.changed(code);
  }
  async closeRoom(code: string): Promise<void> {
    // 닫기는 12시간이 지난 방에도 된다 (지우는 일이다). 그때는 방을 연 화면이 아니어도 된다.
    const m = this.open(code);
    if (m && m.host !== this.uid) throw new Error('이 방을 연 화면에서만 할 수 있습니다.');
    this.removeRoom(code);
    this.changed(code);
  }
  watchPlayers(code: string, cb: (players: Record<string, Player>) => void): Unsubscribe {
    return this.watch(code, () => this.under<Player>(this.key(code, 'p', '')), cb);
  }
  watchAnswers(code: string, cb: (answers: Record<string, Record<string, Answer>>) => void): Unsubscribe {
    return this.watch(code, () => {
      const out: Record<string, Record<string, Answer>> = {};
      for (const [tail, a] of Object.entries(this.under<Answer>(this.key(code, 'a', '')))) {
        const [round, uid] = tail.split(':');
        (out[round] ??= {})[uid] = a;
      }
      return out;
    }, cb);
  }
  watchPosts(code: string, cb: (posts: Record<string, Post>) => void): Unsubscribe {
    return this.watch(code, () => this.under<Post>(this.key(code, 'post', '')), cb);
  }

  // ───── 학생 ─────

  async join(code: string, nickname: string): Promise<boolean> {
    const name = checkNickname(nickname);
    if (!this.open(code) || !name.ok) return false;
    const key = this.key(code, 'p', this.uid);
    // 다시 들어오면 별명만 바꾸고 들어온 시각은 그대로 둔다 (이름 목록의 차례가 흔들리지 않게)
    this.write(key, { ...(this.read<Player>(key) ?? { joinedAt: this.now() }), nickname: name.value } satisfies Player);
    this.changed(code);
    return true;
  }
  watchMe(code: string, cb: (me: Player | null) => void): Unsubscribe {
    return this.watch(code, () => (this.meta(code) ? this.read<Player>(this.key(code, 'p', this.uid)) : null), cb);
  }
  stayOnline(code: string): Unsubscribe {
    const key = this.key(code, 'p', this.uid);
    const write = (here: boolean) => {
      const me = this.open(code) && this.read<Player>(key);
      if (!me || (me.online !== false) === here) return;
      this.write(key, { nickname: me.nickname, joinedAt: me.joinedAt, ...(here ? {} : { online: false }) } satisfies Player);
      this.changed(code);
    };
    write(true);
    return this.presence(write);
  }
  async answer(code: string, round: string, choice: number): Promise<boolean> {
    const state = this.state(code);
    const key = this.key(code, 'a', round, this.uid);
    if (!this.open(code) || !this.read(this.key(code, 'p', this.uid))) return false;
    if (!state || state.phase !== 'live' || state.closed || state.round !== round) return false;
    if (!Number.isInteger(choice) || choice < 0 || choice >= (state.q?.choices.length ?? 0)) return false;
    if (this.store.getItem(key) !== null) return false;
    this.write(key, { choice, at: this.now() } satisfies Answer);
    this.changed(code);
    return true;
  }
  async readMyAnswer(code: string, round: string): Promise<Answer | null> {
    return this.read<Answer>(this.key(code, 'a', round, this.uid));
  }
  async post(code: string, slot: number, text: string): Promise<boolean> {
    const state = this.state(code);
    const body = checkPost(text);
    const key = this.key(code, 'post', postKey(this.uid, slot));
    if (!this.open(code) || !this.read(this.key(code, 'p', this.uid)) || !body.ok) return false;
    if (!state || state.phase !== 'live' || state.closed || state.q?.kind !== 'board') return false;
    if (!Number.isInteger(slot) || slot < 0 || slot >= LIMIT.postsEach) return false;
    if (this.store.getItem(key) !== null) return false;
    this.write(key, { uid: this.uid, text: body.value, at: this.now(), hidden: false } satisfies Post);
    this.changed(code);
    return true;
  }
  watchMyPosts(code: string, cb: (posts: MyPost[]) => void): Unsubscribe {
    return this.watch(code, () => Array.from({ length: LIMIT.postsEach }, (_, slot): MyPost | null => {
      const post = this.read<Post>(this.key(code, 'post', postKey(this.uid, slot)));
      return post && { ...post, slot };
    }).filter((p) => p !== null), cb);
  }
}
