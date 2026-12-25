// 실시간 서버(Realtime Database)의 통로. 다른 기기끼리 이어진다.
// 이 파일은 서버의 SDK 를 싣지 않는다. 길(path)로 읽고 쓰는 작은 인터페이스(Db)만 받는다.
// 그래서 시험(tests/live/transport.test.ts)이 가짜 Db 를 넣어, 어느 길에 무엇을 쓰는지를 서버 없이 본다.
// 진짜 SDK 를 Db 에 잇는 일은 firebase-sdk.ts 가 한다. SDK 를 싣는 파일은 그것 하나다.
//
// 누가 무엇을 읽고 쓸 수 있는지는 여기가 아니라 서버의 규칙(backend/firebase/database.rules.json)이 지킨다.
// 규칙이 쓰기를 막으면 SDK 는 PERMISSION_DENIED 로 실패한다. 그것을 '이미 냈다, 받기를 마쳤다, 방이 없다'로 읽어 false 를 돌려준다.
import { LIMIT, postKey } from './model.ts';
import type { Answer, Mode, MyPost, Player, Post, RoomMeta, RoomState } from './model.ts';
import { readAnswer, readAnswers, readMap, readMeta, readPlayer, readPost, readState } from './read.ts';
import type { Transport, Unsubscribe } from './transport.ts';
import { checkNickname, checkPost } from './validate.ts';

/** 길로 읽고 쓰는 것. firebase-sdk.ts 가 SDK 로, 시험이 가짜로 채운다. */
export interface Db {
  /** 그 길의 값. 없으면 null. */
  get(path: string): Promise<unknown>;
  set(path: string, value: unknown): Promise<void>;
  remove(path: string): Promise<void>;
  /** 값이 바뀔 때마다 부른다 (처음 한 번은 지금 값으로). 읽기가 막히면 onDenied 를 부르고 더 부르지 않는다. */
  watch(path: string, cb: (value: unknown) => void, onDenied: () => void): Unsubscribe;
  /** 쓸 때 서버가 제 시각(ms)으로 바꿔 넣는 자리 표시 */
  serverTime(): unknown;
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

  // ───── 교사 ─────

  async createRoom(code: string, mode: Mode, state: RoomState): Promise<boolean> {
    // 방 전체를 한 번에 놓는다. 규칙은 그 코드가 비었거나 12시간이 지났을 때만 받는다 (낡은 방의 자료는 이때 함께 지워진다).
    return allowed(this.db.set(this.room(code), { meta: { host: this.uid, mode, createdAt: this.db.serverTime() }, state }));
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
    await this.db.remove(this.room(code));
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
  async readMyPosts(code: string): Promise<MyPost[]> {
    const slots = Array.from({ length: LIMIT.postsEach }, (_, slot) => slot);
    const got = await Promise.all(slots.map(async (slot): Promise<MyPost | null> => {
      try {
        const post = readPost(await this.db.get(this.room(code, 'posts', postKey(this.uid, slot))));
        return post && { ...post, slot };
      } catch (error) {
        if (isDenied(error)) return null;
        throw error;
      }
    }));
    return got.filter((p): p is MyPost => p !== null);
  }
}
