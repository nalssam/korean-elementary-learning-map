// 빌드할 때 받은 실시간 서버 설정. 페이지(.astro)의 머리와 브라우저 스크립트가 함께 읽는다.
// 다섯 값(PUBLIC_FIREBASE_…)이 모두 있으면 설정이고, 하나라도 없으면 undefined 다. 그때 함께하기는 연습 모드로 돈다.
// 값은 Vite 가 빌드할 때 글자로 바꿔 넣는다. 그래서 이름을 하나씩 그대로 적는다 (import.meta.env[이름] 처럼 돌려 쓰면 바뀌지 않는다).
// 이 값들은 비밀이 아니다 (브라우저로 내려가는 값이다). 누가 무엇을 읽고 쓰는지는 서버의 규칙이 지킨다 (backend/firebase/).
import { firebaseConfig } from '#lib/live/transport.ts';
import type { FirebaseConfig } from '#lib/live/transport.ts';

export const SERVER: FirebaseConfig | undefined = firebaseConfig({
  apiKey: import.meta.env.PUBLIC_FIREBASE_API_KEY,
  authDomain: import.meta.env.PUBLIC_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.PUBLIC_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.PUBLIC_FIREBASE_PROJECT_ID,
  appId: import.meta.env.PUBLIC_FIREBASE_APP_ID,
});
