// 실시간 서버의 SDK 를 싣는 파일은 이것 하나다.
// 화면 스크립트는 서버 설정 다섯 값이 모두 있을 때만 이 파일을 import() 로 불러온다 (src/components/live/connect.ts).
// 설정이 없는 배포(연습 모드)에서는 이 파일도, SDK 도 브라우저가 내려받지 않는다.
//
// 하는 일은 셋이다: 앱을 열고, 익명으로 로그인하고, SDK 의 읽기·쓰기를 firebase.ts 의 Db 꼴에 잇는다.
// 익명 로그인은 이름도 전자우편도 받지 않는다. 서버가 뜻 없는 id 하나를 주고, 규칙이 그 id 로 '자기 것만 쓴다'를 가린다.
// 그 id 는 이 브라우저에 남아서 화면을 다시 열어도 같은 사람으로 이어진다.
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, indexedDBLocalPersistence, inMemoryPersistence, initializeAuth, signInAnonymously } from 'firebase/auth';
import { get, getDatabase, onValue, ref, remove, serverTimestamp, set } from 'firebase/database';
import { FirebaseTransport } from './firebase.ts';
import type { Db } from './firebase.ts';
import type { FirebaseConfig } from './transport.ts';

export async function connectFirebase(config: FirebaseConfig): Promise<FirebaseTransport> {
  const app = initializeApp(config);
  // getAuth() 대신 initializeAuth() 로, 로그인 창을 띄우는 기능은 싣지 않는다 (쓰지 않는다)
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence] });
  await auth.authStateReady();
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  const database = getDatabase(app);
  const at = (path: string) => ref(database, path);
  const db: Db = {
    get: async (path) => (await get(at(path))).val() as unknown,
    set: (path, value) => set(at(path), value),
    remove: (path) => remove(at(path)),
    watch: (path, cb, onDenied) => onValue(at(path), (snapshot) => cb(snapshot.val() as unknown), () => onDenied()),
    serverTime: () => serverTimestamp(),
  };
  return new FirebaseTransport(db, user.uid);
}
