// 학생 화면의 진짜 SDK 를 시험이 세운 서버에 잇는다. (*.test.ts 가 아니라서 시험으로 돌지 않는다.)
// 서버 설정을 지어내 빌드한 사이트(WIRED)에서만 쓴다. 로그인 요청과 웹소켓을 브라우저 안에서 가로채므로 밖으로는 아무것도 나가지 않는다.
//
// 뒤에 있는 것은 rules.ts 의 서버다. 올릴 규칙 파일을 그대로 읽으므로, 규칙이 막을 쓰기는 여기서도 막힌다.
// 오가는 말의 꼴은 SDK(@firebase/database 의 Connection 과 PersistentConnection)가 쓰는 것이다. 우리 화면이 쓰는 말만 갖추었다:
//   인사 {t:'c', d:{t:'h', …}} · 부탁 {t:'d', d:{r:번호, a:할 일, b:{p:길, d:값}}} · 대답 {t:'d', d:{r:번호, b:{s:'ok', d:값}}} · 바뀐 값 {t:'d', d:{a:'d', b:{p:길, d:값}}}
//   할 일: auth 로그인 · g 한 번 읽기 · q 듣기 · n 그만 듣기 · p 쓰기 · m 여러 길 쓰기 · o 끊기면 쓸 것 맡기기 · s 통계(받기만 한다)
import type { BrowserContext, WebSocketRoute } from 'playwright';
import { FirebaseTransport } from '#lib/live/firebase.ts';
import { rulesServer } from './rules.ts';
import type { Screen } from './rules.ts';
import { FAKE_SERVER } from './site.ts';

/** 지어낸 데이터베이스의 이름. SDK 는 점으로 나뉜 조각이 셋보다 적은 이름을 받지 않는다. */
const HOST = 'live-test.rtdb.invalid';
/** 이 값으로 빌드한 사이트를 wire() 로 잇는다 */
export const WIRED: Record<string, string> = { ...FAKE_SERVER, PUBLIC_FIREBASE_DATABASE_URL: `https://${HOST}` };

interface Ask { r: number; a: string; b: { p?: string; d?: unknown; cred?: string } }

const claims = (token: string): { sub?: string } => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { sub?: string };
const token = (uid: string): string => {
  const now = Math.floor(Date.now() / 1000);
  return `${[{ alg: 'none' }, { sub: uid, user_id: uid, iat: now, exp: now + 3600 }].map((o) => Buffer.from(JSON.stringify(o)).toString('base64url')).join('.')}.sign`;
};

/** 이 브라우저(context)의 로그인과 웹소켓을 시험의 서버에 잇는다. 화면을 열기 전에 부른다. */
export async function wire(context: BrowserContext) {
  // 화면은 방을 연 지 12시간이 지났는지를 기기의 시계로 본다. 그래서 서버의 때를 지금에 맞춘다.
  const server = rulesServer(Date.now());
  /** 열려 있는 연결과, 그것이 끊겼을 때 서버가 할 일 */
  const lines = new Map<WebSocketRoute, () => void>();
  let opened = 0;
  let people = 0;
  /** 화면이 보냈지만 아직 서버에 닿지 않은 것. 붙들고 있지 않으면 undefined. */
  let held: (() => void)[] | undefined;

  const faults = {
    /** 로그인 서버의 대답. 글이면 그 까닭으로 거절하고, 'cut' 이면 요청이 닿지 않는다. */
    login: undefined as string | undefined,
    /** 웹소켓은 열리지만 서버가 말이 없다 (막혔거나, 이어진 화면이 한도를 넘었다) */
    silent: false,
    /** 이어지기는 했는데 읽기와 듣기에 대답이 없다 (서버가 밀렸다) */
    slowReads: false,
  };
  /** 말이 없던 때에 열린 연결에 늦게 할 인사 */
  const greetings: (() => void)[] = [];

  await context.route(/^https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//, async (route) => {
    if (faults.login === 'cut') { await route.abort(); return; }
    if (faults.login) { await route.fulfill({ status: 400, json: { error: { code: 400, message: faults.login } } }); return; }
    if (route.request().url().includes('accounts:signUp')) {
      const uid = `student${++people}`;
      await route.fulfill({ json: { idToken: token(uid), refreshToken: 'refresh', expiresIn: '3600', localId: uid } });
      return;
    }
    // 새로 로그인한 뒤와 화면을 다시 열었을 때, 그 표의 주인을 묻는다
    const { idToken } = route.request().postDataJSON() as { idToken: string };
    await route.fulfill({ json: { users: [{ localId: claims(idToken).sub }] } });
  });

  await context.routeWebSocket((url) => url.hostname === HOST, (ws) => {
    opened++;
    let screen: Screen = server.as(null);
    const listening = new Map<string, () => void>();
    lines.set(ws, () => {
      lines.delete(ws);
      for (const stop of listening.values()) stop();
      screen.cut()(); // 맡겨 둔 것을 쓴다 (online: false)
    });
    const say = (d: unknown) => { if (lines.has(ws)) ws.send(JSON.stringify({ t: 'd', d })); };
    const reply = (r: number, work: Promise<unknown>) => {
      work.then((d) => say({ r, b: { s: 'ok', d: d ?? null } }), () => say({ r, b: { s: 'permission_denied', d: 'Permission denied' } }));
    };

    const listen = (r: number, path: string) => {
      let first = true;
      listening.set(path, screen.watch(path, (value) => {
        say({ a: 'd', b: { p: path, d: value } });
        if (first) say({ r, b: { s: 'ok', d: {} } });
        first = false;
      }, () => {
        listening.delete(path);
        say(first ? { r, b: { s: 'permission_denied', d: 'Permission denied' } } : { a: 'c', b: { p: path } });
      }));
    };

    const handle = ({ r, a, b }: Ask) => {
      const path = b.p ?? '';
      if (a === 'auth') { screen = server.as(claims(b.cred!).sub!); say({ r, b: { s: 'ok', d: {} } }); }
      else if (a === 's') say({ r, b: { s: 'ok', d: '' } });
      else if ((a === 'g' || a === 'q') && faults.slowReads) return;
      else if (a === 'g') reply(r, screen.get(path));
      else if (a === 'q') listen(r, path);
      else if (a === 'n') { listening.get(path)?.(); listening.delete(path); say({ r, b: { s: 'ok', d: '' } }); }
      else if (a === 'p') reply(r, screen.set(path, b.d));
      else if (a === 'm') reply(r, screen.update(Object.fromEntries(Object.entries(b.d as object).map(([k, v]) => [`${path}/${k}`, v]))));
      else if (a === 'o') reply(r, screen.onDisconnect(path, b.d));
      else throw new Error(`시험의 서버가 모르는 말입니다: ${a}`);
    };

    ws.onMessage((message) => {
      const { t, d } = JSON.parse(String(message)) as { t?: string; d: Ask };
      if (t !== 'd') return; // 살아 있다는 말
      if (held) held.push(() => handle(d));
      else handle(d);
    });
    ws.onClose(() => lines.get(ws)?.());
    const greet = () => { if (lines.has(ws)) ws.send(JSON.stringify({ t: 'c', d: { t: 'h', d: { ts: Date.now(), v: '5', h: HOST, s: `session${opened}` } } })); };
    if (faults.silent) greetings.push(greet);
    else greet();
  });

  return {
    server,
    faults,
    /** 교사의 통로. 규칙을 그대로 지난다. */
    teacher: new FirebaseTransport(server.as('teacher'), 'teacher'),
    /** 지금 열려 있는 연결의 수, 지금까지 열린 연결의 수 */
    get lines() { return lines.size; },
    get opened() { return opened; },
    /** 지금부터 화면이 보내는 것을 붙들어 둔다. 서버의 소식은 그대로 간다. */
    hold() { held = []; },
    /** 붙들어 둔 것을 차례대로 서버에 넘긴다 */
    letGo() {
      const waiting = held ?? [];
      held = undefined;
      for (const run of waiting) run();
    },
    /**
     * 이어진 화면을 모두 끊는다. back() 을 부를 때까지 다시 이어지지 않는다.
     * 새 연결을 거절하지는 않는다. 웹소켓이 한 번 실패하면 SDK 는 다른 길(긴 대기)로 바꾸는데, 여기에는 그 길이 없다.
     */
    async cut() {
      faults.silent = true;
      for (const [ws, lost] of [...lines]) {
        lost();
        await ws.close();
      }
    },
    back() {
      faults.silent = false;
      for (const greet of greetings.splice(0)) greet();
    },
  };
}
export type Wire = Awaited<ReturnType<typeof wire>>;
