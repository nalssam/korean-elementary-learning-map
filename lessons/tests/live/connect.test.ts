// 실시간 서버에 잇기를 진짜 SDK 로 본다 (lib/live/firebase-sdk.ts).
// 로그인하는 서버의 답은 fetch 를 바꿔치기해서 주고, 데이터베이스는 이 컴퓨터에 세운 작은 웹소켓 서버다. 밖의 서버에는 가지 않는다.
// 볼 것은 셋이다: 이어졌다는 말을 듣고 나서 통로를 주는가, 이어지지 않으면 그만두고 연결을 닫는가, 서버의 답을 까닭으로 가르는가.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { ConnectError } from '#lib/live/transport.ts';
import type { ConnectReason } from '#lib/live/transport.ts';

// ───── 로그인하는 서버 ─────

const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refused = (message: string) => json(400, { error: { code: 400, message } });
const token = (uid: string): string => {
  const now = Math.floor(Date.now() / 1000);
  return [{ alg: 'none' }, { sub: uid, user_id: uid, iat: now, exp: now + 3600 }].map((o) => Buffer.from(JSON.stringify(o)).toString('base64url')).join('.') + '.sign';
};
const login = async (url: string): Promise<Response> => (url.includes('accounts:signUp')
  ? json(200, { idToken: token('STU'), refreshToken: 'refresh', expiresIn: '3600', localId: 'STU' })
  : json(200, { users: [{ localId: 'STU' }] }))();

/** 다음 요청에 할 답. SDK 는 실릴 때의 fetch 를 쥐므로, 바꿔치기를 먼저 하고 싣는다. */
let answer: (url: string) => Promise<Response> = login;
globalThis.fetch = (input) => answer(String(input));
// SDK 의 긴 타이머(답을 기다리는 30초, 로그인을 새로 하는 55분)가 끝난 시험을 붙들지 않게 한다
const wait = globalThis.setTimeout;
globalThis.setTimeout = Object.assign((...args: Parameters<typeof wait>) => ((args[1] ?? 0) > 10_000 ? wait(...args).unref() : wait(...args)), wait);
const { connectFirebase } = await import('#lib/live/firebase-sdk.ts');
const { deleteApp, getApps } = await import('firebase/app');

// ───── 데이터베이스 ─────

/** 웹소켓을 받는 서버. hello 이면 SDK 가 기다리는 인사를 보내고, 아니면 말없이 있는다. */
let hello = true;
const sockets = new Set<Duplex>();
const server = http.createServer();
server.on('upgrade', (req, socket) => {
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
  socket.on('error', () => {});
  socket.on('data', (frame: Buffer) => { if (frame[0] === 0x88) socket.end(); }); // 닫자고 하면 닫는다
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  if (!hello) return;
  const text = Buffer.from(JSON.stringify({ t: 'c', d: { t: 'h', d: { ts: Date.now(), v: '5', h: `127.0.0.1:${port}`, s: 'session' } } }));
  socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const port = (server.address() as AddressInfo).port;
const config = { apiKey: 'demo', authDomain: 'demo.example', databaseURL: `http://127.0.0.1:${port}?ns=demo`, projectId: 'demo', appId: '1:1:web:1' };

after(async () => {
  await Promise.all(getApps().map((app) => deleteApp(app)));
  for (const s of sockets) s.destroy();
  server.close();
});

async function reasonOf(wait: number): Promise<ConnectReason> {
  const error = await connectFirebase(config, wait).then(() => assert.fail('이어졌습니다'), (e: unknown) => e);
  assert.ok(error instanceof ConnectError, String(error));
  return error.reason;
}
/** 1초 안에 연결이 모두 닫히는가 */
async function closed(): Promise<boolean> {
  for (let i = 0; i < 100 && sockets.size; i++) await new Promise((done) => setTimeout(done, 10));
  return sockets.size === 0;
}

// ───── 시험 ─────

test('진짜 SDK: 로그인하는 서버의 답을 까닭으로 가른다', async () => {
  const replies: [string, () => Promise<Response>, ConnectReason][] = [
    ['한 주소에서 새로 로그인한 수가 한도를 넘었다', refused('TOO_MANY_ATTEMPTS_TRY_LATER'), 'quota'],
    ['같은 뜻의 다른 답', refused('QUOTA_EXCEEDED : Exceeded quota for signing up.'), 'quota'],
    ['익명 로그인을 켜지 않았다', refused('ADMIN_ONLY_OPERATION'), 'denied'],
    ['로그인을 만들지 않은 프로젝트', refused('CONFIGURATION_NOT_FOUND'), 'denied'],
    ['틀린 열쇠', refused('API key not valid. Please pass a valid API key.'), 'denied'],
    ['허락하지 않은 주소', json(403, { error: { code: 403, message: 'Requests from referer https://demo.example/ are blocked.' } }), 'denied'],
    ['막는 곳의 안내 화면이 대신 왔다', async () => new Response('<html>차단된 주소입니다</html>', { status: 200 }), 'unreachable'],
    ['인터넷이 끊겼다', async () => { throw new TypeError('Failed to fetch'); }, 'unreachable'],
  ];
  for (const [name, reply, reason] of replies) {
    answer = reply;
    assert.equal(await reasonOf(3000), reason, name);
  }
  answer = () => new Promise(() => {});
  assert.equal(await reasonOf(100), 'unreachable', '아무 답도 오지 않는다');
  assert.equal(sockets.size, 0, '로그인하지 못했으면 데이터베이스에는 잇지 않는다');
});

test('진짜 SDK: 데이터베이스가 말이 없으면 그만두고 연결을 닫는다. 다시 이으면 이어진다', async () => {
  answer = login;
  hello = false;
  assert.equal(await reasonOf(500), 'slow');
  assert.ok(await closed(), '그만둔 화면이 연결을 쥐고 있습니다');

  hello = true;
  const transport = await connectFirebase(config, 3000);
  assert.equal(transport.uid, 'STU');
  assert.equal(sockets.size, 1);
});
