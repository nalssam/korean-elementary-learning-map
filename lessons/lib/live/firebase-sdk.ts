// 실시간 서버의 SDK 를 싣는 파일은 이것 하나다.
// 화면 스크립트는 서버 설정 다섯 값이 모두 있을 때만 이 파일을 import() 로 불러온다 (src/components/live/connect.ts).
// 설정이 없는 배포(연습 모드)에서는 이 파일도, SDK 도 브라우저가 내려받지 않는다.
//
// 하는 일은 셋이다: 앱을 열고, 익명으로 로그인하고, SDK 의 읽기·쓰기를 firebase.ts 의 Db 꼴에 잇는다.
// 얼마나 기다리고 언제 그만두는지는 firebase.ts 의 openTransport 가 정한다.
// 익명 로그인은 이름도 전자우편도 받지 않는다. 서버가 뜻 없는 id 하나를 주고, 규칙이 그 id 로 '자기 것만 쓴다'를 가린다.
// 그 id 는 이 브라우저에 남아서 화면을 다시 열어도 같은 사람으로 이어진다.
import { deleteApp, initializeApp } from 'firebase/app';
import { browserLocalPersistence, indexedDBLocalPersistence, inMemoryPersistence, initializeAuth, signInAnonymously } from 'firebase/auth';
import { endAt, get, getDatabase, goOffline, limitToFirst, onDisconnect, onValue, orderByValue, query, ref, remove, serverTimestamp, set, update } from 'firebase/database';
import type { Database } from 'firebase/database';
import { openTransport } from './firebase.ts';
import type { Db, FirebaseTransport } from './firebase.ts';
import type { FirebaseConfig } from './transport.ts';

/** SDK 의 읽기·쓰기를 firebase.ts 의 Db 꼴에 잇는다 */
export function bind(database: Database): Db {
  const at = (path: string) => ref(database, path);
  return {
    get: async (path) => (await get(at(path))).val() as unknown,
    set: (path, value) => set(at(path), value),
    remove: (path) => remove(at(path)),
    update: (values) => update(ref(database), values),
    upTo: async (path, end, limit) => (await get(query(at(path), orderByValue(), endAt(end), limitToFirst(limit)))).val() as unknown,
    onDisconnect: (path, value) => onDisconnect(at(path)).set(value),
    watch: (path, cb, onDenied) => onValue(at(path), (snapshot) => cb(snapshot.val() as unknown), () => onDenied()),
    serverTime: () => serverTimestamp(),
    release: () => goOffline(database),
  };
}

/** 실시간 서버에 잇는다. 이어지지 못하면 까닭을 담은 ConnectError 를 던진다. wait 는 기다리는 시간(ms)이고 시험에서만 준다. */
export async function connectFirebase(config: FirebaseConfig, wait?: number): Promise<FirebaseTransport> {
  const app = initializeApp(config);
  return openTransport({
    async login() {
      // getAuth() 대신 initializeAuth() 로, 로그인 창을 띄우는 기능은 싣지 않는다 (쓰지 않는다)
      const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence] });
      await auth.authStateReady();
      return (auth.currentUser ?? (await signInAnonymously(auth)).user).uid;
    },
    open: () => bind(getDatabase(app)),
    close: () => deleteApp(app),
  }, wait);
}
