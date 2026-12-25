// 함께하기의 두 통로.
//   - 연습 모드(local.ts): 가짜 저장소와 가짜 알림 통로를 넣어 탭 여럿을 한 과정 안에서 흉내 낸다. 서버 규칙이 막는 것을 똑같이 막는지 본다.
//   - 실시간 서버(firebase.ts): 가짜 Db 를 넣어 어느 길에 무엇을 쓰는지, 규칙이 막았을 때 어떻게 답하는지를 본다. 진짜 서버에는 이어지지 않는다.
//   - 두 통로가 같은가: 같은 일을 연습 모드와, 규칙 파일이 지키는 메모리 속 서버(rules.ts)에 똑같이 시켜 본다.
//   - 서버에 잇기: 기다리기와 실패의 까닭 (SDK 는 가짜다. 진짜 SDK 로 보는 것은 connect.test.ts).
//   - 서버 설정 읽기와 규칙 파일의 짜임.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '#lib/content.ts';
import { CODE_ALPHABET } from '#lib/live/code.ts';
import { CONNECT_WAIT_MS, FirebaseTransport, connectReason, isDenied, openTransport } from '#lib/live/firebase.ts';
import type { Db, Sdk } from '#lib/live/firebase.ts';
import { LOCAL_PREFIX, LocalTransport } from '#lib/live/local.ts';
import type { KeyStore, Signal } from '#lib/live/local.ts';
import { LIMIT, LIVE_COPY, ROOM_TTL_MS, endState, freeSlot, lobbyState, openState } from '#lib/live/model.ts';
import type { Answer, MyPost, Player, Post, RoomConfig, RoomState } from '#lib/live/model.ts';
import { ConnectError, FIREBASE_ENV, firebaseConfig } from '#lib/live/transport.ts';
import type { ConnectReason, Transport, Unsubscribe } from '#lib/live/transport.ts';
import { rulesServer } from './rules.ts';
import type { Screen } from './rules.ts';

const QUIZ: RoomConfig = { mode: 'quiz', title: '시험', scored: true, questions: [
  { kind: 'ox', text: '돌탑은 돌을 쌓아 만든다.', choices: ['맞다', '아니다'], answer: 0 },
  { kind: 'choice', text: '돌탑을 만드는 것은?', choices: ['돌', '물', '바람'], answer: 0 },
] };
const POLL: RoomConfig = { mode: 'poll', question: '어느 쪽?', options: ['찬성', '반대'] };
const BOARD: RoomConfig = { mode: 'board', prompt: '어떻게 옮겼을까요?' };
const CODE = 'ABCD23';

/** 이 일이 끝난 뒤로 미뤄 둔 것(처음 값 알림)이 돌게 한다 */
const tick = () => new Promise<void>((done) => setTimeout(done, 0));

// ───────────────────────── 연습 모드 ─────────────────────────

/** 탭들이 함께 쓰는 저장소와 알림 통로 */
function tabs(start = 1_800_000_000_000) {
  const map = new Map<string, string>();
  const store: KeyStore = {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
  const signals: Signal[] = [];
  const clock = { now: start };
  const here = new Map<string, Set<(here: boolean) => void>>();
  return {
    map,
    store,
    clock,
    /** 그 사람의 탭이 떠난다(false), 다시 보인다(true). 브라우저의 pagehide 와 pageshow 처럼. */
    turn(uid: string, on: boolean) { for (const cb of here.get(uid) ?? []) cb(on); },
    /** 새 탭 하나. 다른 탭이 보낸 알림만 받는다 (BroadcastChannel 처럼 자기 것은 받지 않는다). */
    open(uid: string): LocalTransport {
      const mine: Signal = { onmessage: null, postMessage: (message) => { for (const s of signals) if (s !== mine) s.onmessage?.({ data: message }); } };
      signals.push(mine);
      const listeners = here.get(uid) ?? new Set();
      here.set(uid, listeners);
      return new LocalTransport({ store, signal: mine, uid, presence: (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, now: () => clock.now });
    },
    /** 브라우저의 storage 이벤트처럼: 무엇이 바뀌었는지 모른다고 모든 탭에 알린다 */
    storageCleared() { for (const s of signals) s.onmessage?.({ data: { all: true } }); },
  };
}

/** 듣기의 처음 값 하나 */
async function once<T>(start: (cb: (value: T) => void) => Unsubscribe): Promise<T> {
  let off: Unsubscribe | undefined;
  const value = await new Promise<T>((resolve) => { off = start(resolve); });
  off?.();
  return value;
}

/** 지금 내가 낸 의견 */
const myPosts = (t: Transport, code = CODE) => once<MyPost[]>((cb) => t.watchMyPosts(code, cb));

/** 값이 올 때마다 적어 둔다 */
function watching<T>(start: (cb: (value: T) => void) => () => void) {
  const seen: T[] = [];
  const off = start((value) => seen.push(value));
  return { seen, off, get last() { return seen.at(-1); } };
}

test('연습 모드: 방을 만들고, 쓰고 있는 코드로는 다시 만들지 못한다', async () => {
  const t = tabs();
  const host = t.open('host');
  assert.equal(host.kind, 'local');
  assert.equal(await host.readMeta(CODE), null);
  assert.equal(await host.createRoom(CODE, 'quiz', lobbyState(QUIZ)), true);
  assert.deepEqual(await host.readMeta(CODE), { host: 'host', mode: 'quiz', createdAt: t.clock.now });
  assert.equal(await t.open('other').createRoom(CODE, 'poll', lobbyState(POLL)), false);
  assert.equal(await host.createRoom(CODE, 'quiz', lobbyState(QUIZ)), false);
  // 값마다 열쇠가 따로다 (두 탭이 같은 때에 써도 서로 덮어쓰지 않는다)
  assert.deepEqual([...t.map.keys()].sort(), [`${LOCAL_PREFIX}${CODE}:meta`, `${LOCAL_PREFIX}${CODE}:state`]);
});

test('연습 모드: 한 탭이 쓴 것이 다른 탭에 닿는다. 같은 값은 다시 알리지 않고, 처음 값은 한 박자 뒤에 온다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a'), b = t.open('b');
  await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
  const state = watching<RoomState | null>((cb) => a.watchState(CODE, cb));
  const players = watching<Record<string, Player>>((cb) => host.watchPlayers(CODE, cb));
  assert.equal(state.seen.length, 0, '처음 값은 부른 쪽이 돌려받은 것을 쥔 뒤에 온다');
  await tick();
  assert.equal(state.last?.phase, 'lobby');
  assert.deepEqual(players.last, {});

  assert.equal(await a.join(CODE, ' 3번 '), true);
  t.clock.now += 5;
  assert.equal(await b.join(CODE, '해모둠'), true);
  assert.deepEqual(players.last, { a: { nickname: '3번', joinedAt: t.clock.now - 5 }, b: { nickname: '해모둠', joinedAt: t.clock.now } });

  await host.writeState(CODE, openState(QUIZ, 0));
  assert.equal(state.last?.phase, 'live');
  assert.deepEqual(state.last?.q, { kind: 'ox', text: '돌탑은 돌을 쌓아 만든다.', choices: ['맞다', '아니다'] });
  const before = state.seen.length;
  await host.writeState(CODE, openState(QUIZ, 0));
  assert.equal(state.seen.length, before, '같은 값을 다시 알렸습니다');

  // 듣기를 그만두면 더 오지 않는다
  state.off();
  await host.writeState(CODE, openState(QUIZ, 1));
  assert.equal(state.seen.length, before);
  players.off();
});

test('연습 모드: 답은 진행 중인 회차에, 들어온 사람이, 보기 안에서, 한 번만 낸다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a'), b = t.open('b'), out = t.open('out');
  await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
  await a.join(CODE, '3번');
  await b.join(CODE, '해모둠');
  const answers = watching<Record<string, Record<string, Answer>>>((cb) => host.watchAnswers(CODE, cb));
  await tick();

  assert.equal(await a.answer(CODE, 'r0', 0), false, '시작 전');
  await host.writeState(CODE, openState(QUIZ, 0));
  assert.equal(await out.answer(CODE, 'r0', 0), false, '들어오지 않은 사람');
  assert.equal(await a.answer(CODE, 'r1', 0), false, '다른 회차');
  assert.equal(await a.answer(CODE, 'r0', 2), false, '보기 밖 (보기는 둘이다)');
  assert.equal(await a.answer(CODE, 'r0', -1), false);
  assert.equal(await a.answer(CODE, 'r0', 0.5), false);
  assert.equal(await a.answer(CODE, 'r0', 1), true);
  assert.equal(await a.answer(CODE, 'r0', 0), false, '두 번째 답');
  assert.deepEqual(await a.readMyAnswer(CODE, 'r0'), { choice: 1, at: t.clock.now });
  assert.equal(await b.readMyAnswer(CODE, 'r0'), null);
  assert.deepEqual(answers.last, { r0: { a: { choice: 1, at: t.clock.now } } });

  // 정답 공개: 받기를 닫는다
  await host.writeState(CODE, { ...openState(QUIZ, 0), revealed: true, closed: true, answer: 0, counts: [0, 1] });
  assert.equal(await b.answer(CODE, 'r0', 0), false, '받기를 닫은 뒤');
  await host.writeState(CODE, openState(QUIZ, 1));
  assert.equal(await b.answer(CODE, 'r1', 2), true, '다음 회차 (보기는 셋이다)');
  assert.deepEqual(Object.keys(answers.last ?? {}).sort(), ['r0', 'r1']);
  answers.off();
});

test('연습 모드: 방을 연 화면만 진행하고, 내보내고, 가리고, 닫는다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a'), b = t.open('b');
  await host.createRoom(CODE, 'board', lobbyState(BOARD));
  await a.join(CODE, '3번');
  await b.join(CODE, '해모둠');
  await assert.rejects(a.writeState(CODE, openState(BOARD, 0)), /이 방을 연 화면에서만/);
  await assert.rejects(a.removePlayer(CODE, 'b'), /이 방을 연 화면에서만/);
  await assert.rejects(a.hidePost(CODE, 'b_0', true), /이 방을 연 화면에서만/);
  await assert.rejects(a.closeRoom(CODE), /이 방을 연 화면에서만/);

  const me = watching<Player | null>((cb) => b.watchMe(CODE, cb));
  await tick();
  assert.equal(me.last?.nickname, '해모둠');
  await host.removePlayer(CODE, 'b');
  assert.equal(me.last, null, '내보낸 학생의 자리가 사라진다');
  assert.equal(await b.join(CODE, '달모둠'), true, '별명을 다시 정해 들어온다');
  assert.equal(me.seen.at(-1)?.nickname, '달모둠');
  me.off();
});

test('연습 모드: 의견은 의견 모으기가 열려 있을 때, 한 사람이 다섯 편까지, 한 칸에 한 번만 낸다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a'), out = t.open('out');
  await host.createRoom(CODE, 'board', lobbyState(BOARD));
  await a.join(CODE, '3번');
  const posts = watching<Record<string, Post>>((cb) => host.watchPosts(CODE, cb));
  await tick();

  assert.equal(await a.post(CODE, 0, '아직'), false, '시작 전');
  await host.writeState(CODE, openState(BOARD, 0));
  assert.equal(await out.post(CODE, 0, '들어오지 않은 사람'), false);
  assert.equal(await a.post(CODE, 0, '  '), false, '빈 글');
  assert.equal(await a.post(CODE, 0, '가'.repeat(LIMIT.post + 1)), false, '61자');
  for (let slot = 0; slot < LIMIT.postsEach; slot++) assert.equal(await a.post(CODE, slot, ` 의견 ${slot + 1}\n`), true, `칸 ${slot}`);
  assert.equal(await a.post(CODE, 0, '덮어쓰기'), false);
  assert.equal(await a.post(CODE, LIMIT.postsEach, '여섯째'), false);
  assert.equal(await a.post(CODE, -1, '음수 칸'), false);
  assert.deepEqual((await myPosts(a)).map((p) => p.text), ['의견 1', '의견 2', '의견 3', '의견 4', '의견 5']);
  assert.deepEqual(posts.last?.a_0, { uid: 'a', text: '의견 1', at: t.clock.now, hidden: false });

  await host.hidePost(CODE, 'a_0', true);
  assert.equal(posts.last?.a_0.hidden, true);
  assert.equal(posts.last?.a_0.text, '의견 1', '가려도 글은 그대로다');
  await host.hidePost(CODE, 'a_0', false);
  assert.equal(posts.last?.a_0.hidden, false);
  await host.hidePost(CODE, 'nobody_0', true);
  assert.equal(Object.keys(posts.last ?? {}).length, 5, '없는 의견을 가려도 새로 생기지 않는다');

  // 마감 뒤, 그리고 의견 모으기가 아닌 방에서는 받지 않는다
  await host.writeState(CODE, { ...openState(BOARD, 0), phase: 'ended', closed: true });
  const t2 = tabs();
  const host2 = t2.open('host'), a2 = t2.open('a');
  await host2.createRoom(CODE, 'poll', lobbyState(POLL));
  await a2.join(CODE, '3번');
  await host2.writeState(CODE, openState(POLL, 0));
  assert.equal(await a2.post(CODE, 0, '투표 방의 의견'), false);
  posts.off();
});

test('연습 모드: 방을 닫으면 그 방의 열쇠가 모두 사라지고, 듣던 화면은 방이 없다고 받는다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a');
  await host.createRoom(CODE, 'board', lobbyState(BOARD));
  await host.createRoom('WXYZ23', 'poll', lobbyState(POLL));
  await a.join(CODE, '3번');
  await host.writeState(CODE, openState(BOARD, 0));
  await a.post(CODE, 0, '의견');
  const state = watching<RoomState | null>((cb) => a.watchState(CODE, cb));
  const me = watching<Player | null>((cb) => a.watchMe(CODE, cb));
  await tick();
  assert.equal(state.last?.phase, 'live');

  await host.closeRoom(CODE);
  assert.equal(state.last, null);
  assert.equal(me.last, null);
  assert.equal(await a.readMeta(CODE), null);
  assert.deepEqual([...t.map.keys()].filter((k) => k.startsWith(`${LOCAL_PREFIX}${CODE}:`)), []);
  assert.ok(t.map.has(`${LOCAL_PREFIX}WXYZ23:meta`), '다른 방은 그대로다');
  assert.equal(await a.join(CODE, '3번'), false, '닫힌 방에는 들어가지 못한다');
  state.off();
  me.off();
});

test('연습 모드: 반쯤 지워진 방(meta 가 먼저 사라진다)을 읽은 화면은 "내보내졌다"가 아니라 "방이 없다"로 읽는다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a');
  await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
  await a.join(CODE, '3번');
  const me = watching<Player | null>((cb) => a.watchMe(CODE, cb));
  const state = watching<RoomState | null>((cb) => a.watchState(CODE, cb));
  await tick();
  // 다른 탭이 지우는 도중의 모습: meta 만 사라졌고 자리와 상태는 아직 남아 있다. 브라우저가 저장소가 바뀌었다고만 알린다.
  t.map.delete(`${LOCAL_PREFIX}${CODE}:meta`);
  t.storageCleared();
  assert.equal(me.last, null);
  assert.equal(state.last, null);
  assert.equal(await a.readMeta(CODE), null, '이때 meta 를 읽으면 방이 없다');
  me.off();
  state.off();
});

test('연습 모드: 12시간이 지난 방은 쓰기를 받지 않고, 지우기만 된다. 그 코드로 새 방을 만들면 옛 자료가 사라진다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a'), b = t.open('b');
  await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
  await a.join(CODE, '3번');
  await host.writeState(CODE, openState(QUIZ, 0));
  t.clock.now += ROOM_TTL_MS - 1;
  assert.equal(await a.answer(CODE, 'r0', 0), true, '12시간이 되기 직전');
  t.clock.now += 1;
  assert.equal(await b.join(CODE, '늦은이'), false);
  assert.equal(await a.join(CODE, '새 별명'), false);
  await assert.rejects(host.writeState(CODE, openState(QUIZ, 1)));
  await assert.rejects(host.removePlayer(CODE, 'a'));
  assert.notEqual(await a.readMeta(CODE), null, '읽기는 된다 (화면이 "12시간이 지났다"고 알린다)');

  const other = t.open('other');
  assert.equal(await other.createRoom(CODE, 'poll', lobbyState(POLL)), true);
  assert.equal((await a.readMeta(CODE))?.host, 'other');
  assert.deepEqual([...t.map.keys()].sort(), [`${LOCAL_PREFIX}${CODE}:meta`, `${LOCAL_PREFIX}${CODE}:state`], '옛 방의 자리와 답이 남았습니다');

  // 방을 연 화면은 12시간이 지난 자기 방도 닫을 수 있다
  t.clock.now += ROOM_TTL_MS * 2;
  await other.closeRoom(CODE);
  assert.equal(t.map.size, 0);
  // 다른 화면은 12시간이 지난 뒤에만 닫는다
  await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
  t.clock.now += ROOM_TTL_MS - 1;
  await assert.rejects(other.closeRoom(CODE), /이 방을 연 화면에서만/);
  t.clock.now += 1;
  await other.closeRoom(CODE);
  assert.equal(t.map.size, 0);
});

test('연습 모드: 통로를 열 때 12시간이 지난 방과 meta 가 없는 찌꺼기를 치운다', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a');
  await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
  await a.join(CODE, '3번');
  t.clock.now += ROOM_TTL_MS;
  await host.createRoom('WXYZ23', 'poll', lobbyState(POLL));
  t.map.set(`${LOCAL_PREFIX}HJKMNP:p:x`, JSON.stringify({ nickname: '찌꺼기', joinedAt: 1 }));
  t.map.set('다른 것의 열쇠', '그대로 둔다');
  t.open('new tab');
  assert.deepEqual([...t.map.keys()].sort(), ['다른 것의 열쇠', `${LOCAL_PREFIX}WXYZ23:meta`, `${LOCAL_PREFIX}WXYZ23:state`].sort());
});

test('연습 모드: 별명을 고쳐 들어와도 들어온 시각은 그대로다. 받을 수 없는 별명은 false', async () => {
  const t = tabs();
  const host = t.open('host'), a = t.open('a');
  await host.createRoom(CODE, 'poll', lobbyState(POLL));
  assert.equal(await a.join(CODE, ''), false);
  assert.equal(await a.join(CODE, '가'.repeat(LIMIT.nickname + 1)), false);
  assert.equal(await a.join('NOPE22', '3번'), false, '없는 방');
  assert.equal(await a.join(CODE, '3번'), true);
  const first = t.clock.now;
  t.clock.now += 1000;
  assert.equal(await a.join(CODE, '3번 모둠'), true);
  assert.deepEqual(JSON.parse(t.map.get(`${LOCAL_PREFIX}${CODE}:p:a`)!), { nickname: '3번 모둠', joinedAt: first });
});

// ───────────────────────── 실시간 서버 (가짜 Db) ─────────────────────────

const STAMP = { '.sv': 'timestamp' };

/** 길 → 값으로 적어 두는 가짜. deny 에 든 길은 규칙이 막은 것처럼 군다. */
function fakeDb() {
  const data = new Map<string, unknown>();
  const writes: { op: 'set' | 'remove' | 'update' | 'onDisconnect'; path?: string; value?: unknown }[] = [];
  const watchers: { path: string; cb: (value: unknown) => void; onDenied: () => void }[] = [];
  const deny = new Set<string>();
  const calls = { release: 0 };
  const refuse = (path: string) => Object.assign(new Error(`PERMISSION_DENIED: Permission denied at /${path}`), { code: 'PERMISSION_DENIED' });
  const db: Db = {
    get: async (path) => { if (deny.has(path)) throw refuse(path); return data.get(path) ?? null; },
    set: async (path, value) => { writes.push({ op: 'set', path, value }); if (deny.has(path)) throw refuse(path); data.set(path, value); },
    remove: async (path) => { writes.push({ op: 'remove', path }); if (deny.has(path)) throw refuse(path); data.delete(path); },
    update: async (values) => { writes.push({ op: 'update', value: values }); for (const path of Object.keys(values)) if (deny.has(path)) throw refuse(path); for (const [path, value] of Object.entries(values)) data.set(path, value); },
    upTo: async () => null,
    onDisconnect: async (path, value) => { writes.push({ op: 'onDisconnect', path, value }); },
    watch: (path, cb, onDenied) => { const w = { path, cb, onDenied }; watchers.push(w); return () => { watchers.splice(watchers.indexOf(w), 1); }; },
    serverTime: () => STAMP,
    release: () => { calls.release += 1; },
  };
  return { db, data, writes, watchers, deny, calls, emit: (path: string, value: unknown) => { for (const w of watchers) if (w.path === path) w.cb(value); } };
}

test('실시간 서버의 통로: 교사가 쓰는 길과 값', async () => {
  const f = fakeDb();
  const host: Transport = new FirebaseTransport(f.db, 'HOST');
  assert.equal(host.kind, 'firebase');
  assert.equal(host.uid, 'HOST');
  const lobby = lobbyState(QUIZ);
  assert.equal(await host.createRoom(CODE, 'quiz', lobby), true);
  // 방 전체와 색인의 칸을 한 번에 놓는다. 연 시각은 서버가 채운다 (기기의 시계를 쓰지 않는다).
  assert.deepEqual(f.writes, [{ op: 'update', value: { [`rooms/${CODE}`]: { meta: { host: 'HOST', mode: 'quiz', createdAt: STAMP }, state: lobby }, [`expiry/${CODE}`]: STAMP } }]);

  f.writes.length = 0;
  const open = openState(QUIZ, 0);
  await host.writeState(CODE, open);
  await host.removePlayer(CODE, 'STU');
  await host.hidePost(CODE, 'STU_2', true);
  await host.removePost(CODE, 'STU_2');
  await host.clearPosts(CODE);
  await host.writeMode(CODE, 'poll');
  await host.closeRoom(CODE);
  assert.deepEqual(f.writes, [
    { op: 'set', path: `rooms/${CODE}/state`, value: open },
    { op: 'remove', path: `rooms/${CODE}/players/STU` },
    { op: 'set', path: `rooms/${CODE}/posts/STU_2/hidden`, value: true },
    { op: 'remove', path: `rooms/${CODE}/posts/STU_2` },
    { op: 'remove', path: `rooms/${CODE}/posts` },
    { op: 'set', path: `rooms/${CODE}/meta/mode`, value: 'poll' },
    { op: 'update', value: { [`rooms/${CODE}`]: null, [`expiry/${CODE}`]: null } },
  ]);

  // 별명 고쳐 쓰기는 별명 칸만 쓴다. 나간 사람과 받을 수 없는 별명은 서버에 쓰지 않는다.
  f.writes.length = 0;
  f.data.set(`rooms/${CODE}/players/STU`, { nickname: '해모둠', joinedAt: 111 });
  assert.equal(await host.renamePlayer(CODE, 'STU', ' 해모둠 2 '), true);
  assert.equal(await host.renamePlayer(CODE, 'GONE', '해모둠 2'), false);
  assert.equal(await host.renamePlayer(CODE, 'STU', '가'.repeat(LIMIT.nickname + 1)), false);
  assert.deepEqual(f.writes, [{ op: 'set', path: `rooms/${CODE}/players/STU/nickname`, value: '해모둠 2' }]);

  assert.equal(f.calls.release, 0);
  host.release();
  assert.equal(f.calls.release, 1);

  // 학생에게 가는 상태에는 정답이 없고, 서버가 받지 않는 undefined 도 없다
  const sent = JSON.stringify(open);
  assert.ok(!sent.includes('answer') && !sent.includes('explain'));
  assert.ok(Object.values(open).every((v) => v !== undefined));
});

test('실시간 서버의 통로: 학생이 쓰는 길과 값. 자기 것만 쓴다', async () => {
  const f = fakeDb();
  const stu = new FirebaseTransport(f.db, 'STU');
  assert.equal(await stu.join(CODE, ' 3번 '), true);
  assert.deepEqual(f.writes.at(-1), { op: 'set', path: `rooms/${CODE}/players/STU`, value: { nickname: '3번', joinedAt: STAMP } });
  // 다시 들어오면 별명만 고친다 (들어온 시각을 건드리지 않는다)
  f.data.set(`rooms/${CODE}/players/STU`, { nickname: '3번', joinedAt: 111 });
  assert.equal(await stu.join(CODE, '3번 모둠'), true);
  assert.deepEqual(f.writes.at(-1), { op: 'set', path: `rooms/${CODE}/players/STU/nickname`, value: '3번 모둠' });

  assert.equal(await stu.answer(CODE, 'r3', 2), true);
  assert.deepEqual(f.writes.at(-1), { op: 'set', path: `rooms/${CODE}/answers/r3/STU`, value: { choice: 2, at: STAMP } });
  assert.equal(await stu.post(CODE, 4, ' 밧줄로\n끌었어요 '), true);
  assert.deepEqual(f.writes.at(-1), { op: 'set', path: `rooms/${CODE}/posts/STU_4`, value: { uid: 'STU', text: '밧줄로 끌었어요', at: STAMP, hidden: false } });

  // 받을 수 없는 것은 서버에 보내지도 않는다
  const before = f.writes.length;
  assert.equal(await stu.join(CODE, ''), false);
  assert.equal(await stu.join(CODE, '가'.repeat(LIMIT.nickname + 1)), false);
  assert.equal(await stu.post(CODE, LIMIT.postsEach, '여섯째 칸'), false);
  assert.equal(await stu.post(CODE, 0, '가'.repeat(LIMIT.post + 1)), false);
  assert.equal(await stu.post(CODE, 0, ' '), false);
  assert.equal(f.writes.length, before);

  // 쓰는 길은 모두 그 방 안의 자기 자리다
  const mine = [`rooms/${CODE}/players/STU`, `rooms/${CODE}/answers/`, `rooms/${CODE}/posts/STU_`];
  for (const w of f.writes) assert.ok(mine.some((p) => w.path?.startsWith(p)), w.path);
});

test('실시간 서버의 통로: 규칙이 막으면 false 로 답하고, 다른 실패(끊김)는 그대로 던진다', async () => {
  const f = fakeDb();
  const stu = new FirebaseTransport(f.db, 'STU');
  for (const p of [`rooms/${CODE}`, `rooms/${CODE}/players/STU`, `rooms/${CODE}/answers/r0/STU`, `rooms/${CODE}/posts/STU_0`]) f.deny.add(p);
  assert.equal(await stu.createRoom(CODE, 'quiz', lobbyState(QUIZ)), false, '쓰고 있는 코드');
  assert.equal(await stu.join(CODE, '3번'), false, '없는 방이거나 12시간이 지난 방');
  assert.equal(await stu.answer(CODE, 'r0', 0), false, '이미 냈거나 받기를 닫았다');
  assert.equal(await stu.post(CODE, 0, '의견'), false);
  assert.equal(await stu.readMyAnswer(CODE, 'r0'), null);
  const mine = watching<MyPost[]>((cb) => stu.watchMyPosts(CODE, cb));
  for (const w of [...f.watchers]) w.onDenied();
  assert.deepEqual(mine.last, [], '읽지 못한 칸은 빈 칸으로 본다');
  mine.off();
  // 교사의 쓰기가 막히면(12시간이 지남) 던진다. 화면이 '닿지 않았습니다' 띠를 띄운다.
  f.deny.add(`rooms/${CODE}/state`);
  await assert.rejects(stu.writeState(CODE, openState(QUIZ, 0)), /PERMISSION_DENIED/);

  const down: Db = { ...f.db, set: async () => { throw new Error('network error'); }, update: async () => { throw new Error('network error'); }, get: async () => { throw new Error('network error'); } };
  const offline = new FirebaseTransport(down, 'STU');
  await assert.rejects(offline.answer(CODE, 'r0', 0), /network error/);
  await assert.rejects(offline.join(CODE, '3번'), /network error/);
  await assert.rejects(offline.createRoom(CODE, 'quiz', lobbyState(QUIZ)), /network error/);
  await assert.rejects(offline.readMyAnswer(CODE, 'r0'), /network error/);

  assert.equal(isDenied({ code: 'PERMISSION_DENIED' }), true);
  assert.equal(isDenied(new Error('permission_denied at /rooms/X: Client doesn\'t have permission')), true);
  assert.equal(isDenied(new Error('Permission denied')), true);
  assert.equal(isDenied(new Error('network error')), false);
  assert.equal(isDenied(null), false);
});

test('실시간 서버의 통로: 듣는 길, 받은 값의 꼴 맞추기, 읽기가 막혔을 때', async () => {
  const f = fakeDb();
  const host = new FirebaseTransport(f.db, 'HOST');
  const stu = new FirebaseTransport(f.db, 'STU');
  const state = watching<RoomState | null>((cb) => stu.watchState(CODE, cb));
  const players = watching<Record<string, Player>>((cb) => host.watchPlayers(CODE, cb));
  const answers = watching<Record<string, Record<string, Answer>>>((cb) => host.watchAnswers(CODE, cb));
  const posts = watching<Record<string, Post>>((cb) => host.watchPosts(CODE, cb));
  const me = watching<Player | null>((cb) => stu.watchMe(CODE, cb));
  const online = watching<boolean>((cb) => stu.watchConnection(cb));
  assert.deepEqual(f.watchers.map((w) => w.path), [`rooms/${CODE}/state`, `rooms/${CODE}/players`, `rooms/${CODE}/answers`, `rooms/${CODE}/posts`, `rooms/${CODE}/players/STU`, '.info/connected']);

  // 서버는 빈 배열을 두지 않고, 배열을 묶음으로 돌려주기도 한다
  f.emit(`rooms/${CODE}/state`, { phase: 'ended', index: 0, total: 1, round: 'r0', revealed: true, closed: true, q: { kind: 'poll', text: '물음', choices: { 0: '찬성', 1: '반대' } }, counts: { 1: 3 } });
  assert.deepEqual(state.last, { phase: 'ended', index: 0, total: 1, round: 'r0', revealed: true, closed: true, q: { kind: 'poll', text: '물음', choices: ['찬성', '반대'] }, counts: [0, 3] });
  f.emit(`rooms/${CODE}/state`, null);
  assert.equal(state.last, null, '방이 사라졌다');
  f.emit(`rooms/${CODE}/players`, { STU: { nickname: '3번', joinedAt: 5 }, broken: 7 });
  assert.deepEqual(players.last, { STU: { nickname: '3번', joinedAt: 5 } });
  f.emit(`rooms/${CODE}/players`, null);
  assert.deepEqual(players.last, {});
  f.emit(`rooms/${CODE}/answers`, { r0: { STU: { choice: 1, at: 9 } } });
  assert.deepEqual(answers.last, { r0: { STU: { choice: 1, at: 9 } } });
  f.emit(`rooms/${CODE}/posts`, { STU_0: { uid: 'STU', text: '글', at: 3, hidden: false } });
  assert.deepEqual(posts.last, { STU_0: { uid: 'STU', text: '글', at: 3, hidden: false } });
  f.emit(`rooms/${CODE}/players/STU`, { nickname: '3번', joinedAt: 5 });
  assert.deepEqual(me.last, { nickname: '3번', joinedAt: 5 });
  f.emit('.info/connected', true);
  f.emit('.info/connected', false);
  assert.deepEqual(online.seen, [true, false]);

  // 읽기가 막히면: 학생에게는 '방이 없다', 교사가 아닌 화면의 목록은 빈 것으로
  for (const w of [...f.watchers]) w.onDenied();
  assert.equal(state.last, null);
  assert.equal(me.last, null);
  assert.deepEqual(players.last, {});
  assert.deepEqual(answers.last, {});
  assert.deepEqual(posts.last, {});
  assert.equal(online.last, false);

  state.off();
  assert.ok(!f.watchers.some((w) => w.path === `rooms/${CODE}/state`), '듣기를 그만두지 않았습니다');
  for (const w of [players, answers, posts, me, online]) w.off();
  assert.equal(f.watchers.length, 0);
});

test('실시간 서버의 통로: 내 답과 내 의견. 의견은 제 칸 다섯을 저마다 듣고, 다섯이 모두 답한 뒤부터 알린다', async () => {
  const f = fakeDb();
  const stu = new FirebaseTransport(f.db, 'STU');
  f.data.set(`rooms/${CODE}/meta`, { host: 'HOST', mode: 'board', createdAt: 7 });
  f.data.set(`rooms/${CODE}/answers/r0/STU`, { choice: 1, at: 9 });
  assert.deepEqual(await stu.readMeta(CODE), { host: 'HOST', mode: 'board', createdAt: 7 });
  assert.equal(await stu.readMeta('NOPE22'), null);
  assert.deepEqual(await stu.readMyAnswer(CODE, 'r0'), { choice: 1, at: 9 });
  assert.equal(await stu.readMyAnswer(CODE, 'r1'), null);

  const mine = watching<MyPost[]>((cb) => stu.watchMyPosts(CODE, cb));
  assert.deepEqual(f.watchers.map((w) => w.path), [0, 1, 2, 3, 4].map((slot) => `rooms/${CODE}/posts/STU_${slot}`), '의견의 묶음은 학생이 읽지 못한다');
  f.emit(`rooms/${CODE}/posts/STU_0`, { uid: 'STU', text: '첫째', at: 1, hidden: false });
  f.emit(`rooms/${CODE}/posts/STU_3`, { uid: 'STU', text: '넷째', at: 2, hidden: false });
  for (const slot of [1, 2]) f.emit(`rooms/${CODE}/posts/STU_${slot}`, null);
  assert.equal(mine.seen.length, 0, '아직 듣지 못한 칸이 있다. 이때 알리면 이미 쓴 칸을 빈 칸으로 안다.');
  f.emit(`rooms/${CODE}/posts/STU_4`, null);
  const rows = () => mine.last?.map((p) => [p.slot, p.text, p.hidden]);
  assert.deepEqual(rows(), [[0, '첫째', false], [3, '넷째', false]], '낸 칸의 번호를 지닌다');
  // 교사가 가리면 가린 것으로, 지우면 빠진 것으로 온다
  f.emit(`rooms/${CODE}/posts/STU_3`, { uid: 'STU', text: '넷째', at: 2, hidden: true });
  assert.deepEqual(rows(), [[0, '첫째', false], [3, '넷째', true]]);
  f.emit(`rooms/${CODE}/posts/STU_0`, null);
  assert.deepEqual(rows(), [[3, '넷째', true]]);
  mine.off();
  assert.equal(f.watchers.length, 0);
});

// ───────────────────────── 두 통로가 같은가 ─────────────────────────

/** 같은 방을 함께 쓰는 화면들. later 는 시간이 흐르게 하고, turn 은 그 사람의 화면이 끊기고(false) 이어지게(true) 한다. */
interface World { open(uid: string): Transport; later(ms: number): Promise<void>; turn(uid: string, on: boolean): void }

const WORLDS: Record<string, () => World> = {
  '연습 모드': () => {
    const t = tabs();
    return { open: (uid) => t.open(uid), later: async (ms) => { t.clock.now += ms; }, turn: t.turn };
  },
  '서버 규칙': () => {
    const server = rulesServer();
    const screens = new Map<string, Screen>();
    return {
      open(uid) {
        const screen = server.as(uid);
        screens.set(uid, screen);
        return new FirebaseTransport(screen, uid);
      },
      later: server.later,
      turn: (uid, on) => { if (on) screens.get(uid)!.back(); else screens.get(uid)!.cut()(); },
    };
  },
};

/** 할 수 없는 일이라고 막힌 것 (끊긴 것과 가린다) */
const REFUSED = /이 방을 연 화면에서만|PERMISSION_DENIED/;

for (const [name, world] of Object.entries(WORLDS)) {
  test(`${name}: 한 방에서 이어 하기. 의견을 비우고 갈래를 바꾸고 다음 회차를 열면, 들어와 있던 학생이 그대로 답한다`, async () => {
    const w = world();
    const host = w.open('host'), a = w.open('a'), b = w.open('b');
    assert.equal(await host.createRoom(CODE, 'quiz', lobbyState(QUIZ)), true);
    assert.equal(await a.join(CODE, '3번'), true);
    assert.equal(await b.join(CODE, '해모둠'), true);
    for (const i of [0, 1]) {
      await host.writeState(CODE, openState(QUIZ, i));
      assert.equal(await a.answer(CODE, `r${i}`, 1), true);
    }
    await w.later(1000);
    const made = await host.readMeta(CODE);

    // 두 문제 퀴즈(r0, r1) 뒤의 투표는 r2
    const next = async (config: RoomConfig, start: number) => {
      await host.clearPosts(CODE);
      await host.writeMode(CODE, config.mode);
      await host.writeState(CODE, openState(config, 0, start));
    };
    await next(POLL, 2);
    assert.deepEqual(await a.readMeta(CODE), { ...made, mode: 'poll' }, '갈래만 바뀌고 연 사람과 연 시각은 그대로다');
    assert.equal(await a.answer(CODE, 'r0', 0), false, '앞에서 쓴 회차');
    assert.equal(await a.answer(CODE, 'r2', 0), true, '앞의 두 회차에 답한 사람');
    assert.equal(await b.answer(CODE, 'r2', 1), true);
    assert.equal(await a.post(CODE, 0, '의견'), false, '의견 모으기가 아니다');

    await next(BOARD, 3);
    assert.equal(await a.post(CODE, 0, '밧줄로 끌었어요'), true);
    assert.equal(await a.post(CODE, 1, '배로 옮겼어요'), true);

    // 의견 모으기를 한 번 더: 앞의 의견은 남지 않고, 같은 칸에 다시 낸다
    await next(BOARD, 4);
    assert.deepEqual(await myPosts(a), []);
    assert.deepEqual(await once<Record<string, Post>>((cb) => host.watchPosts(CODE, cb)), {});
    assert.equal(await a.post(CODE, 0, '둘째 주제의 의견'), true);
    assert.deepEqual((await myPosts(a)).map((p) => [p.slot, p.text]), [[0, '둘째 주제의 의견']]);

    // 사람과 앞의 답은 그대로 남아 있다
    assert.deepEqual(Object.values(await once<Record<string, Player>>((cb) => host.watchPlayers(CODE, cb))).map((p) => p.nickname).sort(), ['3번', '해모둠']);
    const answers = await once<Record<string, Record<string, Answer>>>((cb) => host.watchAnswers(CODE, cb));
    assert.deepEqual(Object.entries(answers).map(([round, by]) => [round, Object.keys(by).sort()]), [['r0', ['a']], ['r1', ['a']], ['r2', ['a', 'b']]]);
  });

  test(`${name}: 교사가 의견 하나를 지우면 그 칸만 비고, 쓴 사람이 거기에 다시 낸다`, async () => {
    const w = world();
    const host = w.open('host'), a = w.open('a'), b = w.open('b');
    await host.createRoom(CODE, 'board', lobbyState(BOARD));
    await a.join(CODE, '3번');
    await b.join(CODE, '해모둠');
    await host.writeState(CODE, openState(BOARD, 0));
    for (let i = 0; i < LIMIT.postsEach; i++) assert.equal(await a.post(CODE, freeSlot(await myPosts(a)), `의견 ${i}`), true);
    assert.equal(freeSlot(await myPosts(a)), -1);
    assert.equal(await a.post(CODE, -1, '여섯째'), false);

    await host.removePost(CODE, 'a_1');
    const mine = await myPosts(a);
    assert.deepEqual(mine.map((p) => [p.slot, p.text]), [[0, '의견 0'], [2, '의견 2'], [3, '의견 3'], [4, '의견 4']]);
    assert.equal(await a.post(CODE, mine.length, '편수를 칸으로 쓰면'), false, '이미 쓴 칸이다');
    assert.equal(freeSlot(mine), 1);
    assert.equal(await a.post(CODE, freeSlot(mine), '다시 낸 의견'), true);
    assert.equal((await myPosts(a))[1].text, '다시 낸 의견');
    // 없는 의견을 지워도 다른 것은 그대로다
    await host.removePost(CODE, 'nobody_0');
    assert.equal(Object.keys(await once<Record<string, Post>>((cb) => host.watchPosts(CODE, cb))).length, LIMIT.postsEach);
  });

  test(`${name}: 별명 고쳐 쓰기. 들어온 시각은 그대로이고, 나간 사람의 자리가 새로 생기지 않는다`, async () => {
    const w = world();
    const host = w.open('host'), a = w.open('a'), b = w.open('b');
    await host.createRoom(CODE, 'poll', lobbyState(POLL));
    await a.join(CODE, '해모둠');
    await w.later(1000);
    await b.join(CODE, '해모둠');
    const joined = (await once<Player | null>((cb) => b.watchMe(CODE, cb)))!.joinedAt;
    await w.later(1000);
    assert.equal(await host.renamePlayer(CODE, 'b', ' 해모둠 2 '), true);
    assert.deepEqual(await once<Player | null>((cb) => b.watchMe(CODE, cb)), { nickname: '해모둠 2', joinedAt: joined }, '학생의 화면에도 고친 별명이 보인다');
    for (const bad of ['', '가'.repeat(LIMIT.nickname + 1), '바보 멍청이', '01000000000']) assert.equal(await host.renamePlayer(CODE, 'b', bad), false, bad);

    await host.removePlayer(CODE, 'b');
    assert.equal(await host.renamePlayer(CODE, 'b', '해모둠 2'), false, '그 사이에 나간 사람');
    assert.deepEqual(Object.keys(await once<Record<string, Player>>((cb) => host.watchPlayers(CODE, cb))), ['a']);
  });

  test(`${name}: 이어 하기·지우기·별명 고치기는 방을 연 화면만, 12시간 안에만 한다`, async () => {
    const w = world();
    const host = w.open('host'), a = w.open('a'), b = w.open('b');
    await host.createRoom(CODE, 'board', lobbyState(BOARD));
    await a.join(CODE, '3번');
    await b.join(CODE, '해모둠');
    await host.writeState(CODE, openState(BOARD, 0));
    await a.post(CODE, 0, '의견');
    const jobs = (who: Transport): Record<string, () => Promise<unknown>> => ({
      갈래: () => who.writeMode(CODE, 'quiz'),
      '자기 의견 지우기': () => who.removePost(CODE, 'a_0'),
      '모두 지우기': () => who.clearPosts(CODE),
      별명: () => who.renamePlayer(CODE, 'b', '다른 별명'),
    });
    for (const [job, run] of Object.entries(jobs(a))) await assert.rejects(run(), REFUSED, `학생: ${job}`);
    await w.later(ROOM_TTL_MS);
    for (const [job, run] of Object.entries(jobs(host))) await assert.rejects(run(), REFUSED, `12시간 뒤의 교사: ${job}`);
    assert.equal((await a.readMeta(CODE))?.mode, 'board');
    assert.equal((await myPosts(a)).length, 1);
    await host.closeRoom(CODE);
    assert.equal(await a.readMeta(CODE), null, '방 닫기는 된다');
  });

  test(`${name}: 지금 이어져 있는지. 화면이 끊기면 false, 다시 이어지면 없던 때로 돌아온다. 내보낸 사람의 자리에 유령이 생기지 않는다`, async () => {
    const w = world();
    const host = w.open('host'), a = w.open('a'), b = w.open('b');
    await host.createRoom(CODE, 'poll', lobbyState(POLL));
    await a.join(CODE, '3번');
    await b.join(CODE, '해모둠');
    const players = watching<Record<string, Player>>((cb) => host.watchPlayers(CODE, cb));
    const offA = a.stayOnline(CODE);
    b.stayOnline(CODE);
    await tick();
    const online = () => Object.fromEntries(Object.entries(players.last ?? {}).map(([uid, p]) => [uid, p.online !== false]));
    const joined = players.last?.a.joinedAt;
    assert.deepEqual(online(), { a: true, b: true });

    w.turn('a', false);
    await tick();
    assert.deepEqual(online(), { a: false, b: true });
    assert.deepEqual([players.last?.a.nickname, players.last?.a.joinedAt], ['3번', joined], '별명과 들어온 시각은 그대로다');
    w.turn('a', true);
    await tick();
    assert.deepEqual(online(), { a: true, b: true });
    // 두 번째로 끊겨도 같다 (맡겨 둔 것은 한 번 쓰이면 사라지므로 이어질 때마다 다시 맡겨야 한다)
    w.turn('a', false);
    await tick();
    assert.deepEqual(online(), { a: false, b: true });
    w.turn('a', true);
    await tick();

    // 별명을 바꿔도 그대로다
    await a.join(CODE, '3번 모둠');
    assert.deepEqual(online(), { a: true, b: true });

    await host.removePlayer(CODE, 'b');
    w.turn('b', false);
    await tick();
    assert.deepEqual(online(), { a: true });
    w.turn('b', true);
    await tick();
    assert.deepEqual(online(), { a: true });

    offA();
    players.off();
  });

  test(`${name}: 퀴즈가 끝난 상태에 푼 문제의 정답이 실리고, 학생이 제 답을 회차마다 다시 읽는다`, async () => {
    const w = world();
    const host = w.open('host'), a = w.open('a');
    await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
    await a.join(CODE, '3번');
    await host.writeState(CODE, openState(QUIZ, 0, 5));
    assert.equal(await a.answer(CODE, 'r5', 1), true);
    await host.writeState(CODE, endState(QUIZ, 1, 5));
    assert.deepEqual(await once<RoomState | null>((cb) => a.watchState(CODE, cb)), {
      phase: 'ended', index: 1, total: 2, round: 'r6', revealed: true, closed: true, scored: true,
      answers: [{ text: '돌탑은 돌을 쌓아 만든다.', answer: 0, label: '맞다' }, { text: '돌탑을 만드는 것은?', answer: 0, label: '돌' }],
    });
    assert.equal((await a.readMyAnswer(CODE, 'r5'))?.choice, 1);
    assert.equal(await a.readMyAnswer(CODE, 'r6'), null, '내지 않은 문제');
  });
}

test('서버 규칙: 정답 묶음은 끝난 상태에만 실린다. 끝나기 전에는 교사의 화면도 쓰지 못한다', async () => {
  const server = rulesServer();
  const host = new FirebaseTransport(server.as('host'), 'host');
  await host.createRoom(CODE, 'quiz', lobbyState(QUIZ));
  const ended = endState(QUIZ, 1);
  await assert.rejects(host.writeState(CODE, { ...openState(QUIZ, 1), answers: ended.answers }), isDenied);
  await assert.rejects(host.writeState(CODE, { ...lobbyState(QUIZ), answers: ended.answers }), isDenied);
  for (const bad of [{ text: '물음' }, { text: '', answer: 0, label: '돌' }, { text: '물음', answer: 9, label: '돌' }, { text: '물음', answer: 0, label: '돌', nickname: '3번' }]) {
    await assert.rejects(host.writeState(CODE, { ...ended, answers: [bad] } as unknown as RoomState), isDenied, JSON.stringify(bad));
  }
  await host.writeState(CODE, ended);
});

test('서버 규칙: 방과 색인은 늘 함께 생기고 함께 사라진다. 색인으로 아직 쓰는 방의 코드를 알아낼 수 없다', async () => {
  const server = rulesServer();
  const host = new FirebaseTransport(server.as('host'), 'host');
  const teacher = server.as('host'), other = server.as('other');
  const at = { '.sv': 'timestamp' };
  const fresh = (uid: string) => ({ meta: { host: uid, mode: 'poll', createdAt: at }, state: lobbyState(POLL) });
  const room = `rooms/${CODE}`, index = `expiry/${CODE}`;
  // 하나만으로는 생기지 않는다
  await assert.rejects(teacher.set(room, fresh('host')), isDenied, '색인 없는 방');
  await assert.rejects(teacher.set(index, at), isDenied, '방 없는 색인');
  await assert.rejects(teacher.update({ [room]: fresh('host'), [index]: 1 }), isDenied, '연 시각과 다른 색인');
  await assert.rejects(teacher.update({ [room]: fresh('other'), [index]: at }), isDenied, '남의 이름으로 연 방');
  assert.equal(await host.createRoom(CODE, 'poll', lobbyState(POLL)), true);
  // 하나만으로는 사라지지 않는다
  await assert.rejects(teacher.remove(room), isDenied, '색인을 남기고 방만');
  await assert.rejects(teacher.remove(index), isDenied, '방을 남기고 색인만');
  await assert.rejects(teacher.set(index, at), isDenied, '연 시각을 새로 쓰기');
  await assert.rejects(other.update({ [room]: null, [index]: null }), isDenied, '아직 쓰는 남의 방');

  // 색인은 정해진 한 가지 물음에만 답한다: 지금 시각의 정각에서 13시간 앞까지
  const now = (await host.readMeta(CODE))!.createdAt;
  const end = now - (now % 3_600_000) - 13 * 3_600_000;
  assert.equal(await other.upTo('expiry', end, 20), null);
  for (const wrong of [now, now - ROOM_TTL_MS, end + 1, end - 1, Number.MAX_SAFE_INTEGER]) await assert.rejects(other.upTo('expiry', wrong, 20), isDenied, String(wrong));
  await assert.rejects(server.as(null).upTo('expiry', end, 20), isDenied, '로그인하지 않은 화면');
  await assert.rejects(other.get('expiry'), isDenied);
  await assert.rejects(other.get(index), isDenied);

  await host.closeRoom(CODE);
  assert.equal(await host.readMeta(CODE), null);
  assert.equal(await host.createRoom(CODE, 'poll', lobbyState(POLL)), true, '닫은 코드는 다시 쓴다 (색인도 비었다)');
});

test('실시간 서버: 새 방을 열 때, 닫지 않고 간 지 13시간이 넘은 방이 누구의 것이든 함께 지워진다', async () => {
  const server = rulesServer();
  const open = (uid: string) => new FirebaseTransport(server.as(uid), uid);
  const first = open('first'), second = open('second'), third = open('third'), a = open('a');
  const HOUR = 3_600_000;
  assert.equal(await first.createRoom('ABCD22', 'poll', lobbyState(POLL)), true);
  await a.join('ABCD22', '3번');
  await server.later(2.5 * HOUR);
  assert.equal(await second.createRoom('ABCD33', 'poll', lobbyState(POLL)), true);
  await tick();
  assert.notEqual(await a.readMeta('ABCD22'), null, '두 시간 된 방은 그대로다');

  await server.later(11.6 * HOUR); // 첫 방은 14.1시간, 둘째 방은 11.6시간이 지났다
  await assert.rejects(first.closeRoom('ABCD33'), isDenied, '아직 12시간이 되지 않은 남의 방');
  assert.equal(await third.createRoom('ABCD44', 'poll', lobbyState(POLL)), true, '치우는 일을 기다리지 않고 방이 열린다');
  await tick();
  assert.equal(await a.readMeta('ABCD22'), null, '14시간 된 방이 남았습니다');
  assert.notEqual(await a.readMeta('ABCD33'), null, '아직 쓸 수 있는 방을 지웠습니다');

  await server.later(2 * HOUR);
  assert.equal(await a.createRoom('ABCD55', 'poll', lobbyState(POLL)), true, '누가 열어도 치운다');
  await tick();
  assert.equal(await a.readMeta('ABCD33'), null);
  assert.notEqual(await a.readMeta('ABCD44'), null);
});

test('실시간 서버: 낡은 방을 치우다 막히거나 끊겨도 방은 열린다', async () => {
  for (const fail of [new Error('network error'), Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' })]) {
    const f = fakeDb();
    const host = new FirebaseTransport({ ...f.db, get: async () => ({ host: 'HOST', mode: 'poll', createdAt: 1_800_000_000_000 }), upTo: async () => { throw fail; } }, 'HOST');
    assert.equal(await host.createRoom(CODE, 'poll', lobbyState(POLL)), true);
    await tick(); // 던진 것이 아무 데서도 잡히지 않으면 시험이 여기서 멈춘다
  }
});

test('실시간 서버: 와이파이를 옮겨 서버가 앞의 연결이 끊긴 것을 늦게 알아도, 다시 이어진 학생은 이어진 사람으로 남는다', async () => {
  const server = rulesServer();
  const host = new FirebaseTransport(server.as('host'), 'host');
  const screen = server.as('a');
  const a = new FirebaseTransport(screen, 'a');
  await host.createRoom(CODE, 'poll', lobbyState(POLL));
  await a.join(CODE, '3번');
  const players = watching<Record<string, Player>>((cb) => host.watchPlayers(CODE, cb));
  a.stayOnline(CODE);
  await tick();
  const noticed = screen.cut();
  screen.back();
  await tick();
  assert.equal(players.last?.a.online, undefined);
  const before = players.seen.length;
  noticed();
  await tick();
  assert.deepEqual(players.seen.slice(before).map((p) => p.a.online), [false, undefined], '서버가 늦게 적은 false 를 되쓰지 않았습니다');
});

test('서버 규칙: 통로를 거치지 않고 바로 써도, 학생은 자기 자리와 비어 있는 칸 말고는 쓰지 못한다', async () => {
  const server = rulesServer();
  const host = new FirebaseTransport(server.as('host'), 'host'), a = new FirebaseTransport(server.as('a'), 'a');
  await host.createRoom(CODE, 'board', lobbyState(BOARD));
  await a.join(CODE, '3번');
  await new FirebaseTransport(server.as('b'), 'b').join(CODE, '해모둠');
  await host.writeState(CODE, openState(BOARD, 0));
  await a.post(CODE, 0, '의견');
  const room = `rooms/${CODE}`;
  const at = { '.sv': 'timestamp' };
  const good = { uid: 'a', text: '글', at, hidden: false };
  const student = server.as('a');
  for (const [p, value] of [
    [`${room}/meta/mode`, 'quiz'], [`${room}/meta/host`, 'a'], [`${room}/state/closed`, false],
    [`${room}/players/b/nickname`, '남의 별명'], [`${room}/players/b`, null],
    [`${room}/posts`, null], [`${room}/posts/a_0`, null], [`${room}/posts/a_0/text`, '고친 글'], [`${room}/posts/a_0`, good],
    [`${room}/posts/a_5`, good], [`${room}/posts/b_0`, { ...good, uid: 'b' }], [`${room}/posts/a_1`, { ...good, uid: 'b' }],
    [`${room}/posts/a_1`, { ...good, hidden: true }], [`${room}/posts/a_1`, { ...good, at: 1 }], [`${room}/posts/a_1`, { ...good, phone: 'x' }],
    [room, null], ['rooms', null],
  ] as [string, unknown][]) await assert.rejects(student.set(p, value), isDenied, `${p} = ${JSON.stringify(value)}`);
  await student.set(`${room}/posts/a_1`, good);
  for (const p of [`${room}/posts`, `${room}/players`, `${room}/answers`, `${room}/players/b`, room, 'rooms']) await assert.rejects(student.get(p), isDenied, p);
  // 로그인하지 않은 화면은 방이 있는지도 읽지 못한다
  await assert.rejects(server.as(null).get(`${room}/meta`), isDenied);

  // 교사라도 꼴이 다른 것은 쓰지 못한다: 없는 갈래, 들어온 적 없는 사람의 별명, 남의 의견 고치기
  const teacher = server.as('host');
  for (const [p, value] of [[`${room}/meta/mode`, 'chat'], [`${room}/meta/mode`, null], [`${room}/players/ghost/nickname`, '유령'], [`${room}/posts/a_0/text`, '교사가 고친 글']] as [string, unknown][]) {
    await assert.rejects(teacher.set(p, value), isDenied, `${p} = ${JSON.stringify(value)}`);
  }
});

// ───────────────────────── 서버에 잇기 ─────────────────────────

/** 가짜 SDK. info 는 .info/connected 에서 차례로 오는 값이다. */
function fakeSdk(login: () => Promise<string>, info: readonly unknown[] = [], sync = false) {
  const f = fakeDb();
  const calls: string[] = [];
  const db: Db = {
    ...f.db,
    watch(p, cb, onDenied) {
      const stop = f.db.watch(p, cb, onDenied);
      const send = () => { for (const v of info) f.emit(p, v); };
      if (sync) send(); else setTimeout(send, 1);
      return stop;
    },
  };
  const sdk: Sdk = {
    login: () => { calls.push('login'); return login(); },
    open: () => { calls.push('open'); return db; },
    close: async () => { calls.push('close'); },
  };
  return { sdk, calls, watchers: f.watchers };
}

const never = () => new Promise<string>(() => {});
const failing = (code: string) => async (): Promise<string> => { throw Object.assign(new Error(`Firebase: Error (${code}).`), { code }); };

/** 잇기가 실패한 까닭 */
async function reasonOf(work: Promise<unknown>): Promise<ConnectReason> {
  const error = await work.then(() => assert.fail('이어졌습니다'), (e: unknown) => e);
  assert.ok(error instanceof ConnectError, String(error));
  assert.equal(error.message, LIVE_COPY.connect[error.reason], '화면에 보일 글');
  return error.reason;
}

test('서버에 잇기: 로그인한 뒤 데이터베이스가 이어졌다고 할 때까지 기다렸다가 통로를 준다', async () => {
  // 처음 값은 false 이고, 이어지면 true 가 온다
  for (const sync of [false, true]) {
    const s = fakeSdk(async () => 'STU', [false, true], sync);
    const transport = await openTransport(s.sdk, 200);
    assert.equal(transport.uid, 'STU');
    assert.deepEqual(s.calls, ['login', 'open'], '이어졌으면 닫지 않는다');
    assert.equal(s.watchers.length, 0, '기다리려고 듣던 것을 그만두지 않았습니다');
  }
  assert.equal(CONNECT_WAIT_MS, 8000);
});

test('서버에 잇기: 정한 시간 안에 되지 않으면 까닭을 말하고, 연 것을 닫는다', async () => {
  // 로그인하는 서버가 답하지 않는다 (학교 인터넷이 막았다)
  const blocked = fakeSdk(never);
  assert.equal(await reasonOf(openTransport(blocked.sdk, 20)), 'unreachable');
  assert.deepEqual(blocked.calls, ['login', 'close']);

  // 로그인은 됐는데 데이터베이스가 이어지지 않는다
  const slow = fakeSdk(async () => 'STU', [false]);
  assert.equal(await reasonOf(openTransport(slow.sdk, 20)), 'slow');
  assert.deepEqual(slow.calls, ['login', 'open', 'close']);
  assert.equal(slow.watchers.length, 0);

  // 닫다가 실패해도 까닭은 그대로 전한다
  const stuck = fakeSdk(failing('auth/network-request-failed'));
  stuck.sdk.close = async () => { throw new Error('닫지 못했다'); };
  assert.equal(await reasonOf(openTransport(stuck.sdk, 20)), 'unreachable');
});

test('서버에 잇기: SDK 의 실패를 까닭으로 가른다', async () => {
  const reasons: [string, ConnectReason][] = [
    ['auth/network-request-failed', 'unreachable'],
    ['auth/too-many-requests', 'quota'],
    ['auth/quota-exceeded', 'quota'],
    // 콘솔의 설정이 틀렸다: 익명 로그인을 켜지 않았다, 열쇠가 틀렸다, 이 주소를 허락하지 않았다
    ['auth/admin-restricted-operation', 'denied'],
    ['auth/operation-not-allowed', 'denied'],
    ['auth/configuration-not-found', 'denied'],
    ['auth/api-key-not-valid.-please-pass-a-valid-api-key.', 'denied'],
    ['auth/requests-from-referer-https://example.com-are-blocked.', 'denied'],
    ['PERMISSION_DENIED', 'denied'],
  ];
  for (const [code, reason] of reasons) assert.equal(await reasonOf(openTransport(fakeSdk(failing(code)).sdk, 200)), reason, code);
  assert.equal(connectReason(new Error('모르는 실패')), 'unreachable');
  assert.equal(connectReason(null), 'unreachable');
  // 처음의 실패를 지니고 있어서 개발자 도구에서 볼 수 있다
  const error = await openTransport(fakeSdk(failing('auth/operation-not-allowed')).sdk, 200).catch((e: unknown) => e as ConnectError);
  assert.equal((error as ConnectError & { cause: { code: string } }).cause.code, 'auth/operation-not-allowed');
});

// ───────────────────────── 서버 설정 ─────────────────────────

test('서버 설정: 다섯 값이 모두 있어야 쓴다. 하나라도 없거나 비면 연습 모드다', () => {
  const full = { apiKey: ' key ', authDomain: 'x.firebaseapp.com', databaseURL: 'https://x-default-rtdb.asia-southeast1.firebasedatabase.app', projectId: 'x', appId: '1:2:web:3' };
  assert.deepEqual(firebaseConfig(full), { ...full, apiKey: 'key' });
  for (const key of Object.keys(full) as (keyof typeof full)[]) {
    assert.equal(firebaseConfig({ ...full, [key]: undefined }), undefined, `${key} 가 없을 때`);
    assert.equal(firebaseConfig({ ...full, [key]: '  ' }), undefined, `${key} 가 비었을 때`);
  }
  assert.equal(firebaseConfig({}), undefined);
  assert.equal(firebaseConfig({ ...full, databaseURL: 'http://x.example' }), undefined, 'https 가 아닌 주소');
  assert.equal(firebaseConfig({ ...full, databaseURL: 'x-default-rtdb' }), undefined);
  assert.deepEqual(FIREBASE_ENV, {
    apiKey: 'PUBLIC_FIREBASE_API_KEY',
    authDomain: 'PUBLIC_FIREBASE_AUTH_DOMAIN',
    databaseURL: 'PUBLIC_FIREBASE_DATABASE_URL',
    projectId: 'PUBLIC_FIREBASE_PROJECT_ID',
    appId: 'PUBLIC_FIREBASE_APP_ID',
  });
});

test('서버의 SDK 를 싣는 파일은 lib/live/firebase-sdk.ts 하나이고, 화면은 그것을 import() 로만 부른다', () => {
  const files = ['lib/live', 'src/components/live', 'src/pages/live'].flatMap((dir) =>
    (fs.readdirSync(path.join(ROOT, dir), { recursive: true }) as string[]).filter((f) => /\.(ts|astro)$/.test(f)).map((f) => path.join(dir, f).split(path.sep).join('/')));
  const importing = files.filter((f) => /from\s+['"]firebase\//.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(importing, ['lib/live/firebase-sdk.ts']);
  const users = files.filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes('firebase-sdk.ts') && f !== 'lib/live/firebase-sdk.ts');
  for (const f of users) {
    // 설명 줄은 뺀다. 한 줄짜리 import … from '…firebase-sdk.ts' 가 있으면 그 파일을 싣는 화면마다 SDK 가 따라온다.
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');
    assert.ok(!/^\s*import\s[^\n(]*from\s+['"][^'"\n]*firebase-sdk\.ts['"]/m.test(code), `${f}: firebase-sdk.ts 를 처음부터 싣습니다`);
    if (code.includes('firebase-sdk.ts')) assert.match(code, /await import\('#lib\/live\/firebase-sdk\.ts'\)/, f);
  }
  assert.ok(users.includes('src/components/live/connect.ts'));
});

// ───────────────────────── 규칙 파일 ─────────────────────────

test('규칙 파일: JSON 으로 읽히고, 방의 다섯 갈래를 가지며, 맨 위는 닫혀 있다', () => {
  const file = path.join(ROOT, 'backend', 'firebase', 'database.rules.json');
  const rules = JSON.parse(fs.readFileSync(file, 'utf8')).rules;
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
  assert.deepEqual(Object.keys(rules).sort(), ['.read', '.write', 'expiry', 'rooms']);
  assert.deepEqual(Object.keys(rules.rooms), ['$code'], '방의 목록을 읽는 규칙이 없어야 한다');
  const room = rules.rooms.$code;
  assert.deepEqual(Object.keys(room).filter((k) => !k.startsWith('.')).sort(), ['$other', 'answers', 'meta', 'players', 'posts', 'state']);
  assert.equal(room['.read'], undefined, '방 전체를 읽는 규칙이 없어야 한다');
  assert.equal(room.$other['.validate'], false);

  // 12시간과 코드의 글자가 코드(model.ts, code.ts)와 같다
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes(String(ROOM_TTL_MS)), '12시간(ms)');
  const klass = room['.write'].match(/\$code\.matches\(\/\^\[([^\]]+)\]\+\$\/\)/)?.[1];
  assert.ok(klass, '코드의 글자를 가리는 식이 없습니다');
  const allowed = new RegExp(`^[${klass}]$`);
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abc') assert.equal(allowed.test(ch), CODE_ALPHABET.includes(ch), ch);
  assert.ok(room['.write'].includes('$code.length === 6'));

  // 학생이 남의 것을 읽을 길이 없다: 목록 읽기는 방을 연 사람만, 낱낱은 자기 것만
  const hostOnly = "auth != null && data.parent().child('meta/host').val() === auth.uid";
  for (const k of ['players', 'answers', 'posts']) assert.equal(room[k]['.read'], hostOnly, k);
  assert.equal(room.players.$uid['.read'], 'auth != null && auth.uid === $uid');
  assert.equal(room.answers.$round.$uid['.read'], 'auth != null && auth.uid === $uid');
  assert.equal(room.posts.$id['.read'], "auth != null && $id.beginsWith(auth.uid + '_')");
  // 답과 의견은 한 번만 쓴다 (고치지도 지우지도 못한다)
  for (const rule of [room.answers.$round.$uid['.write'], room.posts.$id['.write']]) {
    assert.ok(rule.includes('!data.exists() && newData.exists()'), rule);
    assert.ok(rule.includes("'/state/phase').val() === 'live'") && rule.includes("'/state/closed').val() === false"), rule);
    assert.ok(rule.includes("'/players/' + auth.uid).exists()"), rule);
  }
  // 글의 길이는 화면 한도의 두 배(UTF-16 단위)까지
  assert.ok(room.players.$uid.nickname['.validate'].includes(`<= ${LIMIT.nickname * 2}`));
  assert.ok(room.posts.$id.text['.validate'].includes(`<= ${LIMIT.post * 2}`));
  assert.ok(room.state.q.text['.validate'].includes(`<= ${LIMIT.question * 2}`));
  assert.ok(room.state.q.choices.$i['.validate'].includes(`<= ${LIMIT.choice * 2}`));
  // 정해진 칸 말고는 쓸 수 없다 (이름·기기 정보를 넣을 자리가 없다)
  for (const node of [room.meta, room.state, room.state.q, room.state.answers.$i, room.players.$uid, room.answers.$round.$uid, room.posts.$id]) assert.equal(node.$other['.validate'], false);
  // 색인에는 때(수)만 있고, 묶음을 통째로 읽는 길이 없다
  assert.deepEqual(Object.keys(rules.expiry).sort(), ['$code', '.indexOn', '.read']);
  assert.equal(rules.expiry.$code['.validate'], 'newData.isNumber()');
  assert.equal(rules.expiry.$code['.read'], undefined);
  // 규칙의 식에는 지원이 불확실한 {n} 반복을 쓰지 않는다
  assert.ok(!/\/[^/\n]*\{\d+(,\d*)?\}[^/\n]*\//.test(text));
});
