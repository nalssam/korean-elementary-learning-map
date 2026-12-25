// 실시간 서버(Realtime Database)의 통로. 다른 기기끼리 이어진다.
// 이 파일은 서버의 SDK 를 싣지 않는다. 길(path)로 읽고 쓰는 작은 인터페이스(Db)만 받는다.
// 그래서 시험(tests/live/transport.test.ts)이 가짜 Db 를 넣어, 어느 길에 무엇을 쓰는지를 서버 없이 본다.
// 진짜 SDK 를 Db 에 잇는 일은 firebase-sdk.ts 가 한다. SDK 를 싣는 파일은 그것 하나다.
// 이어질 때까지 기다리고 실패의 까닭을 가르는 일(openTransport)은 여기에 있다. SDK 의 일을 가짜로 채워 시험할 수 있다.
//
// 누가 무엇을 읽고 쓸 수 있는지는 여기가 아니라 서버의 규칙(backend/firebase/database.rules.json)이 지킨다.
// 규칙이 쓰기를 막으면 SDK 는 PERMISSION_DENIED 로 실패한다. 그것을 '이미 냈다, 받기를 마쳤다, 방이 없다'로 읽어 false 를 돌려준다.
import { LIMIT, ROOM_TTL_MS, postKey } from './model.ts';
import type { Answer, Mode, MyPost, Player, Post, RoomMeta, RoomState } from './model.ts';
import { readAnswer, readAnswers, readMap, readMeta, readPlayer, readPost, readState } from './read.ts';
import { ConnectError } from './transport.ts';
import type { ConnectReason, Transport, Unsubscribe } from './transport.ts';
import { checkNickname, checkPost } from './validate.ts';

/** 길로 읽고 쓰는 것. firebase-sdk.ts 가 SDK 로, 시험이 가짜로 채운다. */
export interface Db {
  /** 그 길의 값. 없으면 null. */
  get(path: string): Promise<unknown>;
  set(path: string, value: unknown): Promise<void>;
  remove(path: string): Promise<void>;
  /** 여러 길을 한꺼번에 쓴다 (null 이면 지운다). 규칙이 하나라도 막으면 아무것도 쓰이지 않는다. */
  update(values: Record<string, unknown>): Promise<void>;
  /** 칸의 값(수)이 end 보다 크지 않은 것을 작은 차례로 limit 칸까지. 묶음이 없으면 null. */
  upTo(path: string, end: number, limit: number): Promise<unknown>;
  /** 연결이 끊기면 서버가 대신 쓸 것을 맡긴다 */
  onDisconnect(path: string, value: unknown): Promise<void>;
  /** 값이 바뀔 때마다 부른다 (처음 한 번은 지금 값으로). 읽기가 막히면 onDenied 를 부르고 더 부르지 않는다. */
  watch(path: string, cb: (value: unknown) => void, onDenied: () => void): Unsubscribe;
  /** 쓸 때 서버가 제 시각(ms)으로 바꿔 넣는 자리 표시 */
  serverTime(): unknown;
  /** 서버와의 연결을 놓는다 */
  release(): void;
}

/** 규칙이 막은 것인가 */
export function isDenied(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  return /permission[_ ]denied/i.test(`${String(e?.code ?? '')} ${String(e?.message ?? '')}`);
}

/** 규칙이 막으면 false, 그 밖의 실패(연결 끊김 따위)는 그대로 던진다 */
async function allowed(write: Promise<void>): Promise<boolean> {
  try {
    await write;
    return true;
  } catch (error) {
    if (isDenied(error)) return false;
    throw error;
  }
}

const HOUR_MS = 60 * 60 * 1000;
/** 방을 열 때 한 번에 치우는 낡은 방의 수 */
const SWEEP_AT_ONCE = 20;

export class FirebaseTransport implements Transport {
  readonly kind = 'firebase';
  readonly uid: string;
  private db: Db;

  /** uid 는 익명 로그인이 준 id */
  constructor(db: Db, uid: string) {
    this.db = db;
    this.uid = uid;
  }

  private room(code: string, ...parts: string[]): string {
    return ['rooms', code, ...parts].join('/');
  }
  /** 닫지 않고 남은 방을 찾는 색인의 칸 (방을 연 시각) */
  private index(code: string): string {
    return `expiry/${code}`;
  }

  // ───── 함께 쓰는 것 ─────

  async readMeta(code: string): Promise<RoomMeta | null> {
    return readMeta(await this.db.get(this.room(code, 'meta')));
  }
  watchState(code: string, cb: (state: RoomState | null) => void): Unsubscribe {
    return this.db.watch(this.room(code, 'state'), (v) => cb(readState(v)), () => cb(null));
  }
  watchConnection(cb: (online: boolean) => void): Unsubscribe {
    return this.db.watch('.info/connected', (v) => cb(v === true), () => cb(false));
  }
  release(): void {
    this.db.release();
  }

  // ───── 교사 ─────

  async createRoom(code: string, mode: Mode, state: RoomState): Promise<boolean> {
    // 방 전체와 색인의 칸을 한 번에 놓는다. 규칙은 그 코드가 비었거나 12시간이 지났을 때만 받는다 (낡은 방의 자료는 이때 함께 지워진다).
    // 규칙은 색인 없는 방도, 방 없는 색인도 받지 않는다. 그래서 어느 방이든 나중에 찾아 지울 수 있다.
    const made = await allowed(this.db.update({ [this.room(code)]: { meta: { host: this.uid, mode, createdAt: this.db.serverTime() }, state }, [this.index(code)]: this.db.serverTime() }));
    // 남이 닫지 않고 간 방을 치운다. 방을 여는 일은 이것을 기다리지 않고, 이것이 안 되어도 방은 열린다.
    if (made) void this.sweep(code).catch(() => undefined);
    return made;
  }
  /**
   * 연 지 13시간이 넘은 방을 찾아 지운다. code 는 방금 연 방이다 (거기에 적힌 연 시각이 곧 서버의 지금이다. 기기의 시계는 틀릴 수 있다).
   * 서버의 규칙은 묻는 말의 끝이 어떤 값과 같은지만 볼 수 있고 크기는 견주지 못한다. 그래서 끝은 규칙이 스스로 셈할 수 있는 값 하나로 못박았다:
   * 지금 시각의 정각에서 13시간 앞. 다른 끝으로 물으면 규칙이 막으므로, 아직 쓰는 방의 코드는 이 길로 새지 않는다.
   */
  private async sweep(code: string): Promise<void> {
    const now = (await this.readMeta(code))?.createdAt;
    if (now === undefined) return;
    const old = await this.db.upTo('expiry', now - (now % HOUR_MS) - ROOM_TTL_MS - HOUR_MS, SWEEP_AT_ONCE);
    for (const stale of Object.keys(old ?? {})) {
      // 방은 이미 없고 색인만 남았으면 (콘솔에서 방만 지운 때) 앞의 것은 막히고 뒤의 것이 된다
      if (!(await allowed(this.db.update({ [this.room(stale)]: null, [this.index(stale)]: null })))) await allowed(this.db.remove(this.index(stale)));
    }
  }
  async writeState(code: string, state: RoomState): Promise<void> {
    await this.db.set(this.room(code, 'state'), state);
  }
  async writeMode(code: string, mode: Mode): Promise<void> {
    await this.db.set(this.room(code, 'meta', 'mode'), mode);
  }
  async removePlayer(code: string, uid: string): Promise<void> {
    await this.db.remove(this.room(code, 'players', uid));
  }
  async renamePlayer(code: string, uid: string, nickname: string): Promise<boolean> {
    const name = checkNickname(nickname);
    const player = this.room(code, 'players', uid);
    // 그 사이에 나간 사람이면 쓰지 않는다. 별명만 있는 자리는 규칙도 막는데, 그 실패는 '12시간이 지났다'와 가려지지 않는다.
    if (!name.ok || !readPlayer(await this.db.get(player))) return false;
    await this.db.set(`${player}/nickname`, name.value);
    return true;
  }
  async hidePost(code: string, id: string, hidden: boolean): Promise<void> {
    await this.db.set(this.room(code, 'posts', id, 'hidden'), hidden);
  }
  async removePost(code: string, id: string): Promise<void> {
    await this.db.remove(this.room(code, 'posts', id));
  }
  async clearPosts(code: string): Promise<void> {
    await this.db.remove(this.room(code, 'posts'));
  }
  async closeRoom(code: string): Promise<void> {
    await this.db.update({ [this.room(code)]: null, [this.index(code)]: null });
  }
  watchPlayers(code: string, cb: (players: Record<string, Player>) => void): Unsubscribe {
    return this.db.watch(this.room(code, 'players'), (v) => cb(readMap(v, readPlayer)), () => cb({}));
  }
  watchAnswers(code: string, cb: (answers: Record<string, Record<string, Answer>>) => void): Unsubscribe {
    return this.db.watch(this.room(code, 'answers'), (v) => cb(readAnswers(v)), () => cb({}));
  }
  watchPosts(code: string, cb: (posts: Record<string, Post>) => void): Unsubscribe {
    return this.db.watch(this.room(code, 'posts'), (v) => cb(readMap(v, readPost)), () => cb({}));
  }

  // ───── 학생 ─────

  async join(code: string, nickname: string): Promise<boolean> {
    const name = checkNickname(nickname);
    if (!name.ok) return false;
    const mine = this.room(code, 'players', this.uid);
    try {
      // 다시 들어오면 별명만 바꾼다. 들어온 시각은 그대로 둔다 (이름 목록의 차례가 흔들리지 않게).
      if (readPlayer(await this.db.get(mine))) return await allowed(this.db.set(`${mine}/nickname`, name.value));
      return await allowed(this.db.set(mine, { nickname: name.value, joinedAt: this.db.serverTime() }));
    } catch (error) {
      if (isDenied(error)) return false;
      throw error;
    }
  }
  watchMe(code: string, cb: (me: Player | null) => void): Unsubscribe {
    return this.db.watch(this.room(code, 'players', this.uid), (v) => cb(readPlayer(v)), () => cb(null));
  }
  stayOnline(code: string): Unsubscribe {
    const mine = this.room(code, 'players', this.uid, 'online');
    let connected = false;
    let seen: unknown;
    // 맡겨 둔 것은 그 연결과 함께 사라진다. 그래서 이어질 때마다 다시 맡기고, 그 뒤에 되쓴다 (사이에 끊겨도 false 가 남는다).
    // 막히거나 끊겨서 쓰지 못해도 수업에는 탈이 없다. 교사 화면의 '지금 몇 명'이 덜 맞을 뿐이다.
    const back = () => {
      if (connected && seen === false) this.db.set(mine, true).catch(() => undefined);
    };
    const stops = [
      this.db.watch('.info/connected', (v) => {
        connected = v === true;
        if (connected) this.db.onDisconnect(mine, false).then(back).catch(() => undefined);
      }, () => undefined),
      // 와이파이를 옮기면 서버는 앞의 연결이 끊긴 것을 1분쯤 뒤에야 안다. 그때 서버가 적은 false 를 보고 곧바로 되쓴다.
      this.db.watch(mine, (v) => { seen = v; back(); }, () => undefined),
    ];
    return () => { for (const stop of stops) stop(); };
  }
  async answer(code: string, round: string, choice: number): Promise<boolean> {
    return allowed(this.db.set(this.room(code, 'answers', round, this.uid), { choice, at: this.db.serverTime() }));
  }
  async readMyAnswer(code: string, round: string): Promise<Answer | null> {
    try {
      return readAnswer(await this.db.get(this.room(code, 'answers', round, this.uid)));
    } catch (error) {
      if (isDenied(error)) return null;
      throw error;
    }
  }
  async post(code: string, slot: number, text: string): Promise<boolean> {
    const body = checkPost(text);
    if (!body.ok || !Number.isInteger(slot) || slot < 0 || slot >= LIMIT.postsEach) return false;
    return allowed(this.db.set(this.room(code, 'posts', postKey(this.uid, slot)), { uid: this.uid, text: body.value, at: this.db.serverTime(), hidden: false }));
  }
  watchMyPosts(code: string, cb: (posts: MyPost[]) => void): Unsubscribe {
    // 의견의 묶음은 교사만 읽는다. 학생은 제 칸 다섯을 저마다 듣고, 다섯이 모두 답한 뒤부터 모아서 알린다 (undefined 는 아직 듣지 못한 칸).
    const slots: (MyPost | null | undefined)[] = Array.from({ length: LIMIT.postsEach }, () => undefined);
    const tell = (slot: number, post: Post | null) => {
      slots[slot] = post && { ...post, slot };
      if (!slots.includes(undefined)) cb(slots.filter((p): p is MyPost => Boolean(p)));
    };
    const stops = slots.map((_, slot) => this.db.watch(this.room(code, 'posts', postKey(this.uid, slot)), (v) => tell(slot, readPost(v)), () => tell(slot, null)));
    return () => { for (const stop of stops) stop(); };
  }
}

// ───────────────────────── 잇기 ─────────────────────────

/** 로그인과 데이터베이스를 저마다 이만큼 기다린다 (ms). 이어지는 때는 1초도 걸리지 않는다. */
export const CONNECT_WAIT_MS = 8000;

/** 잇는 데 쓰는 SDK 의 일. firebase-sdk.ts 가 SDK 로, 시험이 가짜로 채운다. */
export interface Sdk {
  /** 익명으로 로그인하고 그 id 를 준다 */
  login(): Promise<string>;
  /** 데이터베이스를 연다 (로그인한 뒤에 부른다) */
  open(): Db;
  /** 연 것을 모두 치운다 */
  close(): Promise<void>;
}

/**
 * 로그인하고, 데이터베이스가 정말 이어질 때까지 기다린 뒤 통로를 준다. 이어지지 못하면 까닭을 담은 ConnectError 를 던진다.
 * 기다리지 않으면 SDK 는 끝없이 다시 이어 보기만 해서, 데이터베이스 주소만 막힌 학교에서는 화면이 아무 말 없이 멈춘다.
 */
export async function openTransport(sdk: Sdk, wait = CONNECT_WAIT_MS): Promise<FirebaseTransport> {
  try {
    const uid = await within(sdk.login(), wait, 'unreachable');
    const db = sdk.open();
    await untilConnected(db, wait);
    return new FirebaseTransport(db, uid);
  } catch (error) {
    // 치우지 않으면 뒤늦게 이어진 연결이, 이미 오류를 보여 준 화면의 몫으로 자리 하나를 쥐고 있는다
    void sdk.close().catch(() => undefined);
    throw error instanceof ConnectError ? error : new ConnectError(connectReason(error), error);
  }
}

/** 정한 시간 안에 끝나지 않으면 그 까닭으로 던진다 */
function within<T>(work: Promise<T>, wait: number, reason: ConnectReason): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new ConnectError(reason)), wait);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** 데이터베이스가 이어졌다고 할 때(.info/connected 가 true)까지 기다린다 */
function untilConnected(db: Db, wait: number): Promise<void> {
  let stop: Unsubscribe | undefined;
  const connected = new Promise<void>((resolve, reject) => {
    // 처음 값은 watch() 가 돌아오기 전에 올 수도 있다. 그래서 그만 듣기는 여기가 아니라 다 기다린 뒤에 한다.
    stop = db.watch('.info/connected', (v) => { if (v === true) resolve(); }, () => reject(new ConnectError('denied')));
  });
  return within(connected, wait, 'slow').finally(() => stop?.());
}

/**
 * SDK 의 실패를 까닭으로 가른다. 로그인의 실패는 code 가 auth/ 로 시작한다.
 * 서버가 답을 했는데 받아 주지 않았으면 denied, 답이 오지 않았거나 답이 서버의 것이 아니면(막는 곳의 안내 화면) unreachable 이다.
 */
export function connectReason(error: unknown): ConnectReason {
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  if (/too-many-requests|quota-exceeded/.test(code)) return 'quota';
  if (isDenied(error) || (code.startsWith('auth/') && !/network-request-failed|timeout/.test(code))) return 'denied';
  return 'unreachable';
}
