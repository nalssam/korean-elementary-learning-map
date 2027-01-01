// 통로 고르기. 교사 화면과 학생 화면이 열릴 때 한 번 부른다.
//   - 서버 설정(env.ts 의 SERVER)이 있으면 실시간 서버. 그때만 SDK 를 내려받는다 (import() 로 따로 떼어 둔 덩어리).
//   - 없으면 연습 모드. 이 브라우저의 다른 탭하고만 이어진다. 바깥으로 아무것도 보내지 않는다.
// 서버 설정이 있는데 이어지지 않으면(학교 인터넷이 막는 때) 연습 모드로 슬며시 바꾸지 않고 실패를 그대로 알린다.
// 슬며시 바꾸면 교사 화면과 학생 화면이 서로 다른 통로에 서서, 까닭을 알 수 없이 아무도 들어오지 못한다.
import { LOCAL_CHANNEL, LOCAL_PREFIX, LocalTransport } from '#lib/live/local.ts';
import type { KeyStore, Signal } from '#lib/live/local.ts';
import { ConnectError } from '#lib/live/transport.ts';
import type { Transport, Unsubscribe } from '#lib/live/transport.ts';
import { SERVER } from './env.ts';

export type Role = 'host' | 'join';

const randomId = (): string => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** 저장소를 쓸 수 없는 브라우저(사생활 보호 설정)에서 쓰는 것. 이 탭 안에서만 산다. */
function memoryStore(): KeyStore {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function usable(pick: () => Storage): Storage | undefined {
  try {
    const store = pick();
    const probe = 'nalssam-live:probe';
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return undefined;
  }
}

/**
 * 연습 모드의 익명 id.
 * 교사는 localStorage 에 둔다 (화면을 다시 열어도 같은 방의 주인이다).
 * 학생은 sessionStorage 에 둔다 (탭마다 다른 사람이다. 한 브라우저에 탭을 여럿 열어 여러 학생인 것처럼 연습한다).
 */
function localUid(role: Role): string {
  const store = usable(() => (role === 'host' ? localStorage : sessionStorage));
  const key = `nalssam-live:uid:${role}`;
  const saved = store?.getItem(key);
  if (saved && /^[0-9a-f]{24}$/.test(saved)) return saved;
  const uid = randomId();
  store?.setItem(key, uid);
  return uid;
}

/**
 * 다른 탭이 방의 자료를 바꿨다는 알림. 두 길로 받는다.
 *   - BroadcastChannel: 바꾼 탭이 곧바로 보낸다. 빠르지만 저장소의 사본이 맞춰지기 전에 닿을 수 있다.
 *   - storage 이벤트: 이 탭의 저장소 사본이 실제로 바뀌었을 때 브라우저가 알린다. 이때 읽으면 늘 새 값이다.
 * 앞의 것만 들으면, 알림이 먼저 닿은 때에 옛 값을 읽고는 다시 읽을 계기가 없어 화면이 멈춘다.
 */
function localSignal(store: KeyStore): Signal {
  const signal: Signal = { onmessage: null, postMessage() {} };
  if (typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel(LOCAL_CHANNEL);
    signal.postMessage = (message) => channel.postMessage(message);
    channel.onmessage = (event) => signal.onmessage?.({ data: event.data as unknown });
  }
  addEventListener('storage', (event) => {
    if (event.storageArea !== store) return;
    if (event.key === null) signal.onmessage?.({ data: { all: true } });
    else if (event.key.startsWith(LOCAL_PREFIX)) signal.onmessage?.({ data: { code: event.key.slice(LOCAL_PREFIX.length).split(':')[0] } });
  });
  return signal;
}

/** 이 탭을 닫거나 다른 페이지로 갈 때, 그리고 '뒤로'로 되살아날 때 알린다 (연습 모드에서 '지금 이어져 있는지'를 적는 데 쓴다) */
function tabPresence(cb: (here: boolean) => void): Unsubscribe {
  const leave = () => cb(false), back = () => cb(true);
  addEventListener('pagehide', leave);
  addEventListener('pageshow', back);
  return () => {
    removeEventListener('pagehide', leave);
    removeEventListener('pageshow', back);
  };
}

// 빌드할 때 다섯 값이 모두 있었는지. Vite 가 값을 글자로 바꿔 넣으므로, 하나라도 없으면 이 식은 빌드할 때 거짓으로 접히고 아래의 import() 는 돌지 않는다.
// 연습 모드로 빌드한 사이트의 dist 에 SDK 파일이 남기는 하지만, 어떤 화면도 그것을 내려받지 않는다.
// (값이 맞는 꼴인지는 env.ts 의 SERVER 가 한 번 더 본다.)
const BUILT_WITH_SERVER = Boolean(
  import.meta.env.PUBLIC_FIREBASE_API_KEY && import.meta.env.PUBLIC_FIREBASE_AUTH_DOMAIN && import.meta.env.PUBLIC_FIREBASE_DATABASE_URL
  && import.meta.env.PUBLIC_FIREBASE_PROJECT_ID && import.meta.env.PUBLIC_FIREBASE_APP_ID,
);

/** 통로를 연다. 서버에 이어지지 못하면 ConnectError 를 던진다. 화면은 그 message 를 그대로 보여 준다 (까닭은 reason). */
export async function connect(role: Role): Promise<Transport> {
  if (BUILT_WITH_SERVER && SERVER) {
    try {
      const { connectFirebase } = await import('#lib/live/firebase-sdk.ts');
      return await connectFirebase(SERVER);
    } catch (error) {
      // SDK 덩어리를 내려받지 못한 때도 같은 꼴로 알린다
      throw error instanceof ConnectError ? error : new ConnectError('unreachable', error);
    }
  }
  const store = usable(() => localStorage) ?? memoryStore();
  return new LocalTransport({ store, signal: localSignal(store), uid: localUid(role), presence: tabPresence });
}
