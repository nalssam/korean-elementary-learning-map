// 통로에서 받은 값을 꼴에 맞게 읽는다. 두 통로(local.ts, firebase.ts)가 함께 쓴다.
// 실시간 서버는 빈 배열과 빈 묶음을 두지 않고(없는 값이 된다), 숫자 열쇠가 듬성듬성한 배열은 묶음으로 돌려준다.
// 그래서 받은 값을 그대로 믿지 않고 여기에서 한 번 맞춘다. 꼴이 어긋난 값은 버린다 (화면이 멈추지 않게).
import { isMode, roundKey } from './model.ts';
import type { Answer, Player, Post, Reviewed, RoomMeta, RoomState, Shown } from './model.ts';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** 배열로. 서버가 { "0": …, "2": … } 처럼 묶음으로 준 것도 차례대로 편다 (빈 자리는 undefined). */
function list(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (!isObject(v)) return [];
  const out: unknown[] = [];
  for (const [k, item] of Object.entries(v)) if (/^\d{1,2}$/.test(k)) out[Number(k)] = item;
  return Array.from(out);
}

export function readMeta(v: unknown): RoomMeta | null {
  if (!isObject(v) || typeof v.host !== 'string' || !v.host || !isMode(v.mode) || typeof v.createdAt !== 'number') return null;
  return { host: v.host, mode: v.mode, createdAt: v.createdAt };
}

const SHOWN_KINDS: readonly string[] = ['choice', 'ox', 'poll', 'board'] satisfies Shown['kind'][];
const PHASES: readonly string[] = ['lobby', 'live', 'ended'] satisfies RoomState['phase'][];

export function readState(v: unknown): RoomState | null {
  if (!isObject(v) || typeof v.phase !== 'string' || !PHASES.includes(v.phase)) return null;
  const out: RoomState = {
    phase: v.phase as RoomState['phase'],
    index: count(v.index) ? v.index : 0,
    total: count(v.total) && v.total > 0 ? v.total : 1,
    round: typeof v.round === 'string' && v.round ? v.round : roundKey(0),
    revealed: v.revealed === true,
    closed: v.closed === true,
  };
  if (isObject(v.q) && typeof v.q.kind === 'string' && SHOWN_KINDS.includes(v.q.kind) && typeof v.q.text === 'string') {
    out.q = { kind: v.q.kind as Shown['kind'], text: v.q.text, choices: list(v.q.choices).map((c) => (typeof c === 'string' ? c : '')) };
  }
  if (count(v.answer)) out.answer = v.answer;
  if (v.counts !== undefined && v.counts !== null) out.counts = list(v.counts).map((n) => (count(n) ? n : 0));
  // 한 칸이라도 어긋나면 통째로 버린다. 차례가 곧 회차라서, 빼고 당기면 남의 문제로 채점한다.
  const answers = list(v.answers).map(readReviewed);
  if (answers.length && answers.every((a) => a !== null)) out.answers = answers;
  if (typeof v.scored === 'boolean') out.scored = v.scored;
  return out;
}

function readReviewed(v: unknown): Reviewed | null {
  if (!isObject(v) || typeof v.text !== 'string' || !count(v.answer) || typeof v.label !== 'string') return null;
  return { text: v.text, answer: v.answer, label: v.label };
}

export function readPlayer(v: unknown): Player | null {
  if (!isObject(v) || typeof v.nickname !== 'string' || !v.nickname) return null;
  return { nickname: v.nickname, joinedAt: typeof v.joinedAt === 'number' ? v.joinedAt : 0, ...(v.online === false ? { online: false } : {}) };
}

export function readAnswer(v: unknown): Answer | null {
  if (!isObject(v) || !count(v.choice)) return null;
  return { choice: v.choice, at: typeof v.at === 'number' ? v.at : 0 };
}

export function readPost(v: unknown): Post | null {
  if (!isObject(v) || typeof v.uid !== 'string' || typeof v.text !== 'string' || !v.text) return null;
  return { uid: v.uid, text: v.text, at: typeof v.at === 'number' ? v.at : 0, hidden: v.hidden === true };
}

/** 묶음의 값마다 읽개를 돌리고, 읽지 못한 칸은 뺀다 */
export function readMap<T>(v: unknown, each: (item: unknown) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isObject(v)) return out;
  for (const [key, item] of Object.entries(v)) {
    const got = each(item);
    if (got !== null) out[key] = got;
  }
  return out;
}

/** 회차마다, 사람마다의 답 */
export const readAnswers = (v: unknown): Record<string, Record<string, Answer>> => readMap(v, (round) => readMap(round, readAnswer));
