// 함께하기의 통로. 교사 화면과 학생 화면은 이 인터페이스로만 방의 자료를 읽고 쓴다.
// 통로는 둘이고 화면을 열 때 하나가 골라진다 (src/components/live/connect.ts):
//   - 실시간 서버 (firebase.ts): 배포할 때 서버 설정 다섯 값을 모두 주었을 때. 다른 기기끼리 이어진다.
//   - 연습 모드 (local.ts): 설정이 없을 때. 이 브라우저의 다른 탭하고만 이어진다. 시험도 이 통로를 쓴다.
// 두 통로는 같은 약속을 지킨다. 서버에서는 규칙 파일(backend/firebase/database.rules.json)이, 연습 모드에서는 local.ts 가 지킨다.
//   - state 는 방을 연 교사만 쓴다.
//   - 학생은 자기 것만 쓴다: 자기 별명, 자기 답(회차마다 한 번), 자기 의견(다섯 편까지).
//   - 학생은 다른 학생의 별명·답·의견을 읽지 못한다. 결과는 교사가 공개할 때 state 에 센 수로만 실린다.
//   - 연 지 12시간이 지난 방은 쓰기를 받지 않는다.
import { LIVE_COPY } from './model.ts';
import type { Answer, Mode, MyPost, Player, Post, RoomMeta, RoomState } from './model.ts';

/** 그만 듣기 */
export type Unsubscribe = () => void;

export interface Transport {
  /** 어느 통로인가. local 이면 화면이 '연습 모드'라고 알린다. */
  readonly kind: 'firebase' | 'local';
  /** 이 기기(연습 모드에서는 이 탭)의 익명 id. 이름이나 기기 정보가 아니라 뜻 없는 글자다. */
  readonly uid: string;

  // ───── 교사와 학생이 함께 쓰는 것 ─────
  /** 방이 있는지와 그 갈래. 없으면 null. */
  readMeta(code: string): Promise<RoomMeta | null>;
  /** 방의 상태가 바뀔 때마다 부른다 (처음 한 번은 지금 값으로). 방이 닫히면 null. */
  watchState(code: string, cb: (state: RoomState | null) => void): Unsubscribe;
  /** 서버와 이어져 있는지가 바뀔 때마다 부른다. 연습 모드는 늘 true. */
  watchConnection(cb: (online: boolean) => void): Unsubscribe;
  /** 서버와의 연결을 놓는다. 무료 요금제는 한꺼번에 이어 둘 수 있는 화면의 수가 정해져 있어서, 방이 닫힌 화면은 자리를 내준다. 다시 쓰려면 화면을 새로 연다. */
  release(): void;

  // ───── 교사 ─────
  // 방을 연 화면이 아니거나 방을 연 지 12시간이 지났으면 던진다. 방 닫기는 다르다: 12시간이 지나도 되고, 그때는 다른 교사도 할 수 있다.
  /** 방을 연다. 그 코드를 이미 다른 방이 쓰고 있으면 false (새 코드로 다시 부른다). */
  createRoom(code: string, mode: Mode, state: RoomState): Promise<boolean>;
  writeState(code: string, state: RoomState): Promise<void>;
  /**
   * 방의 갈래를 바꾼다. 같은 방에서 다른 것을 이어 할 때 쓴다 (학생은 다시 들어오지 않는다).
   * 앞의 것을 마감한 뒤에(closed), 의견 비우기(clearPosts) → 갈래 바꾸기 → writeState(openState(다음 것, 0, 다음 회차)) 의 차례로 한다.
   * 마감하지 않고 비우면 그 사이에 낸 의견이 다음 것에 섞인다. 학생 화면은 state 가 바뀔 때 움직이므로 state 를 맨 나중에 쓴다.
   * 가운데에서 끊겨도 처음부터 다시 하면 된다.
   */
  writeMode(code: string, mode: Mode): Promise<void>;
  /** 들어온 사람을 내보낸다 (별명이 알맞지 않을 때). 그 사람은 별명을 다시 정해 들어올 수 있다. */
  removePlayer(code: string, uid: string): Promise<void>;
  /** 들어온 사람의 별명을 고쳐 쓴다 (겹친 별명을 '해모둠 2'로). 들어온 시각은 그대로다. 받을 수 없는 별명이거나 그 사이에 나간 사람이면 false. */
  renamePlayer(code: string, uid: string, nickname: string): Promise<boolean>;
  /** 의견을 가리거나 다시 보인다 */
  hidePost(code: string, id: string, hidden: boolean): Promise<void>;
  /** 의견 하나를 지운다. 그 칸이 비므로 쓴 사람은 한 편을 더 낼 수 있다. */
  removePost(code: string, id: string): Promise<void>;
  /** 의견을 모두 지운다. 사람과 답은 그대로 둔다. */
  clearPosts(code: string): Promise<void>;
  /** 방을 닫는다. 방의 자료를 모두 지운다. */
  closeRoom(code: string): Promise<void>;
  watchPlayers(code: string, cb: (players: Record<string, Player>) => void): Unsubscribe;
  /** 회차마다, 사람마다의 답 */
  watchAnswers(code: string, cb: (answers: Record<string, Record<string, Answer>>) => void): Unsubscribe;
  watchPosts(code: string, cb: (posts: Record<string, Post>) => void): Unsubscribe;

  // ───── 학생 ─────
  /** 별명으로 들어간다. 방이 없거나 닫혔으면 false. */
  join(code: string, nickname: string): Promise<boolean>;
  /** 내가 방에 있는지 (처음 한 번은 지금 값으로). 들어가지 않았거나 교사가 내보냈으면 null. */
  watchMe(code: string, cb: (me: Player | null) => void): Unsubscribe;
  /**
   * 내가 지금 이어져 있는지를 방에 적어 둔다 (Player.online). 들어간 뒤에 부른다.
   * 화면을 닫거나 인터넷이 끊기면 false 가 되고, 다시 이어지면 true 로 되쓴다. 교사 화면의 '지금 몇 명'이 이것을 센다.
   */
  stayOnline(code: string): Unsubscribe;
  /** 답을 낸다. 회차마다 한 번이다. 이미 냈거나 받기를 마쳤으면 false. */
  answer(code: string, round: string, choice: number): Promise<boolean>;
  /** 그 회차에 내가 낸 답. 화면을 다시 열었을 때 이어 가려고 읽는다. */
  readMyAnswer(code: string, round: string): Promise<Answer | null>;
  /** 의견을 낸다. slot 은 비어 있는 칸이다 (freeSlot). 받기를 마쳤거나 그 칸을 이미 썼으면 false. */
  post(code: string, slot: number, text: string): Promise<boolean>;
  /** 내가 낸 의견 (칸 번호 차례, 처음 한 번은 지금 값으로). 교사가 지운 칸은 빠지고 가린 것은 hidden 이다. 남은 것은 저마다 낸 칸의 번호를 지닌다. */
  watchMyPosts(code: string, cb: (posts: MyPost[]) => void): Unsubscribe;
}

/**
 * 실시간 서버에 이어지지 못한 까닭. 까닭마다의 글은 LIVE_COPY.connect 에 하나씩 있다.
 *   unreachable  서버에 닿지 못했다 (인터넷이 끊겼거나 학교 인터넷이 막았다). 까닭을 모르는 실패도 이것으로 읽는다.
 *   denied       서버가 이 사이트를 받아 주지 않았다 (열쇠, 허락한 주소, 익명 로그인의 설정이 틀렸다)
 *   quota        한 인터넷 주소에서 한 시간에 새로 로그인할 수 있는 수를 넘겼다
 *   slow         로그인은 됐는데 데이터베이스가 정한 시간 안에 이어지지 않았다 (데이터베이스만 막혔거나, 이어진 화면이 한도를 넘었거나, 느리다)
 *   crowded      이어지기는 했는데 정한 시간 안에 방을 읽지 못했다 (학생 화면이 던진다)
 */
export type ConnectReason = keyof typeof LIVE_COPY.connect;

/** connect() (src/components/live/connect.ts)가 던지는 오류. message 는 화면에 그대로 보여 줄 글이다. */
export class ConnectError extends Error {
  readonly reason: ConnectReason;
  constructor(reason: ConnectReason, cause?: unknown) {
    super(LIVE_COPY.connect[reason], { cause });
    this.name = 'ConnectError';
    this.reason = reason;
  }
}

/** 정한 시간(ms) 안에 끝나지 않으면 그 까닭으로 던진다 */
export function within<T>(work: Promise<T>, wait: number, reason: ConnectReason): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new ConnectError(reason)), wait);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** 실시간 서버의 설정 다섯 값 */
export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  appId: string;
}

/** 빌드할 때 주는 환경 변수의 이름. 다섯이 모두 있어야 실시간 서버를 쓴다. */
export const FIREBASE_ENV = {
  apiKey: 'PUBLIC_FIREBASE_API_KEY',
  authDomain: 'PUBLIC_FIREBASE_AUTH_DOMAIN',
  databaseURL: 'PUBLIC_FIREBASE_DATABASE_URL',
  projectId: 'PUBLIC_FIREBASE_PROJECT_ID',
  appId: 'PUBLIC_FIREBASE_APP_ID',
} as const satisfies Record<keyof FirebaseConfig, string>;

/**
 * 다섯 값이 모두 있으면 설정을, 하나라도 없거나 비어 있으면 undefined 를 준다 (그때는 연습 모드다).
 * 데이터베이스 주소는 https:// 로 시작해야 한다. 값을 반만 넣은 배포가 반쯤 이어진 채로 도는 일이 없게, 모자라면 통째로 쓰지 않는다.
 */
export function firebaseConfig(env: Partial<Record<keyof FirebaseConfig, unknown>>): FirebaseConfig | undefined {
  const out: Partial<FirebaseConfig> = {};
  for (const key of Object.keys(FIREBASE_ENV) as (keyof FirebaseConfig)[]) {
    const v = env[key];
    if (typeof v !== 'string' || !v.trim()) return undefined;
    out[key] = v.trim();
  }
  if (!/^https:\/\/[^/\s]+/.test(out.databaseURL!)) return undefined;
  return out as FirebaseConfig;
}
