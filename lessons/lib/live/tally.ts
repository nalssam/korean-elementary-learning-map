// 답과 의견을 세는 셈. 교사 화면의 막대, 순위, 정답률, 자주 나온 낱말이 모두 여기에서 나온다.
// 파일도 브라우저도 쓰지 않는다. 시험(tests/live/)이 바로 부른다.
//
// 세는 것은 지금 방에 있는 사람의 것뿐이다. 교사가 내보낸 사람의 답과 의견은 셈에서 빠진다.
//
// 두 가지를 더 받는다. 둘 다 주지 않으면 0번 회차부터, 화면으로 낸 답만 센다.
//   start  첫 문제의 회차. 한 방에서 이어 낸 것은 앞의 것 다음 회차부터 쓴다 (model.ts 의 openState 와 같은 수).
//   hands  교사가 세어 적은 손든 수. 휴대폰 없이 손을 들게 할 때 쓴다. 누가 들었는지는 모르므로 수와 정답률에만 더하고 순위에는 넣지 않는다.
import { roundKey } from './model.ts';
import type { Answer, Player, Post, Question } from './model.ts';

export type Players = Readonly<Record<string, Player>>;
/** 회차마다, 사람마다의 답 */
export type Answers = Readonly<Record<string, Readonly<Record<string, Answer>> | undefined>>;
export type Posts = Readonly<Record<string, Post>>;
/** 회차마다, 보기의 차례로 적은 손든 수 */
export type Hands = Readonly<Record<string, readonly number[] | undefined>>;

/** 그 회차에 지금 있는 사람이 낸 답 (보기의 범위를 벗어난 값은 뺀다) */
function validAnswers(round: Readonly<Record<string, Answer>> | undefined, n: number, players: Players): [string, number][] {
  return Object.entries(round ?? {})
    .filter(([uid, a]) => uid in players && Number.isInteger(a?.choice) && a.choice >= 0 && a.choice < n)
    .map(([uid, a]) => [uid, a.choice]);
}

/** 보기마다 고른 사람 수. n 은 보기의 수, hands 는 그 회차의 손든 수 (0보다 큰 온전한 수만 더한다). */
export function countChoices(round: Readonly<Record<string, Answer>> | undefined, n: number, players: Players, hands: readonly number[] = []): number[] {
  const counts = Array.from({ length: n }, (_, i) => (Number.isInteger(hands[i]) && hands[i] > 0 ? hands[i] : 0));
  for (const [, choice] of validAnswers(round, n, players)) counts[choice]++;
  return counts;
}

/** 그 회차에 화면으로 답한 사람 수 */
export function answeredCount(round: Readonly<Record<string, Answer>> | undefined, n: number, players: Players): number {
  return validAnswers(round, n, players).length;
}

export interface RoundTally {
  /** 보기마다: 화면으로 낸 답 + 손든 수. 막대와 학생 화면에 보내는 counts 가 이 수다. */
  counts: number[];
  /** counts 를 모두 더한 수. 백분율의 바탕이다. */
  total: number;
  /** 그 가운데 화면으로 낸 답 */
  answered: number;
  /** 그 가운데 손든 수 */
  raised: number;
}

/** 한 회차의 '답 + 손든 수'. round 는 회차의 이름(state.round)이고, n 은 보기의 수다. 셈이 필요한 자리마다 이 함수 하나를 쓴다. */
export function roundTally(round: string, n: number, players: Players, answers: Answers, hands: Hands = {}): RoundTally {
  const counts = countChoices(answers[round], n, players, hands[round]);
  const total = counts.reduce((a, b) => a + b, 0);
  const answered = answeredCount(answers[round], n, players);
  return { counts, total, answered, raised: total - answered };
}

/** 백분율 (반올림한 정수). 아무도 없으면 0. */
export function percent(count: number, total: number): number {
  return total > 0 ? Math.round((100 * count) / total) : 0;
}

/** 들어온 차례 (같은 시각이면 id 차례). 화면의 이름 목록과 CSV 의 줄이 이 차례다. */
export function joinOrder(players: Players): string[] {
  return Object.keys(players).sort((a, b) => players[a].joinedAt - players[b].joinedAt || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * 화면에 보여 줄 이름. 같은 별명이 여럿이면 들어온 차례로 둘째부터 번호를 붙인다 ("해모둠", "해모둠 2").
 * 학생은 다른 사람의 별명을 읽을 수 없어서 겹치는 별명을 미리 막지 못한다. 교사 화면과 CSV 에서 가려 볼 수 있게만 한다.
 */
export function displayNames(players: Players): Record<string, string> {
  const seen = new Map<string, number>();
  const out: Record<string, string> = {};
  for (const uid of joinOrder(players)) {
    const name = players[uid].nickname;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    out[uid] = n === 1 ? name : `${name} ${n}`;
  }
  return out;
}

export interface Standing {
  uid: string;
  name: string;
  /** 맞힌 문제 수 */
  correct: number;
  /** 답한 문제 수 */
  answered: number;
  /** 순위. 맞힌 수가 같으면 같은 순위이고, 그다음 순위는 건너뛴다 (1, 1, 3). */
  rank: number;
}

/**
 * 순위. 맞힌 문제 수만으로 가린다. 빨리 답했는지는 보지 않는다 (서두르게 하지 않으려는 것이다).
 * 맞힌 수가 같으면 같은 순위이고, 그 안에서는 들어온 차례로 늘어놓는다. start 는 첫 문제의 회차다.
 */
export function standings(questions: readonly Question[], players: Players, answers: Answers, start = 0): Standing[] {
  const names = displayNames(players);
  const rows = joinOrder(players).map((uid) => {
    let correct = 0, answered = 0;
    questions.forEach((q, i) => {
      const a = answers[roundKey(start + i)]?.[uid];
      if (!a || !Number.isInteger(a.choice) || a.choice < 0 || a.choice >= q.choices.length) return;
      answered++;
      if (a.choice === q.answer) correct++;
    });
    return { uid, name: names[uid], correct, answered, rank: 0 };
  });
  // sort 는 차례를 지킨다 (같은 점수는 들어온 차례 그대로)
  rows.sort((a, b) => b.correct - a.correct);
  rows.forEach((r, i) => { r.rank = i > 0 && rows[i - 1].correct === r.correct ? rows[i - 1].rank : i + 1; });
  return rows;
}

export interface RankGroup {
  rank: number;
  /** 맞힌 문제 수 */
  correct: number;
  /** 같은 순위인 사람들 (standings 의 차례 그대로) */
  people: Standing[];
}

/** standings() 의 줄들을 같은 순위끼리 한 줄로 묶는다. top 을 주면 그 순위까지만 준다 (교실 TV 에는 3위까지). */
export function ranks(rows: readonly Standing[], top = Infinity): RankGroup[] {
  const groups: RankGroup[] = [];
  for (const row of rows) {
    if (row.rank > top) break;
    const last = groups[groups.length - 1];
    if (last?.rank === row.rank) last.people.push(row);
    else groups.push({ rank: row.rank, correct: row.correct, people: [row] });
  }
  return groups;
}

export interface Accuracy {
  /** 답한 사람 수 (손든 수를 주었으면 더한 수) */
  answered: number;
  /** 맞힌 사람 수 */
  correct: number;
  /** 답한 사람 가운데 맞힌 사람의 백분율 */
  rate: number;
}

/** 문제마다의 정답률. start 는 첫 문제의 회차, hands 는 손든 수다. */
export function accuracy(questions: readonly Question[], players: Players, answers: Answers, start = 0, hands: Hands = {}): Accuracy[] {
  return questions.map((q, i) => {
    const { counts, total } = roundTally(roundKey(start + i), q.choices.length, players, answers, hands);
    const correct = counts[q.answer] ?? 0;
    return { answered: total, correct, rate: percent(correct, total) };
  });
}

/** 지금 있는 사람이 낸 의견을 낸 차례로. 가린 것도 들어 있다 (교사 화면이 가린 표시를 한다). */
export function wall(posts: Posts, players: Players): { id: string; post: Post; name: string }[] {
  const names = displayNames(players);
  return Object.entries(posts)
    .filter(([, p]) => p && p.uid in players)
    .sort(([ia, a], [ib, b]) => a.at - b.at || (ia < ib ? -1 : 1))
    .map(([id, post]) => ({ id, post, name: names[post.uid] }));
}

// 뜻을 싣지 않는 낱말. 세어도 수업에 쓸모가 없다.
const STOP = new Set(['그', '이', '저', '것', '수', '등', '더', '잘', '안', '못', '좀', '또', '및', '왜', '나', '너', '저는', '나는', '제가', '내가', '우리', '그리고', '그래서', '하지만', '그런데', '때문에', '때문', '같아요', '같습니다', '같다', '있다', '있어요', '있습니다', '없다', '없어요', '없습니다', '합니다', '해요', '한다', '입니다', '이다']);
// 낱말 끝에 붙는 조사. 긴 것부터 본다.
const PARTICLES = ['에서는', '으로는', '이라고', '에서', '에게', '으로', '까지', '부터', '처럼', '보다', '라고', '이나', '이랑', '하고', '은', '는', '이', '가', '을', '를', '의', '에', '도', '와', '과', '로', '만', '랑', '나'];

/** 글에서 낱말을 뽑는다: 한글·라틴 글자·숫자가 이어진 덩어리. 라틴 글자는 작은 글자로 맞춘다. */
function tokens(text: string): string[] {
  return (text.normalize('NFC').toLowerCase().match(/[가-힣a-z0-9]+/g) ?? []).filter((t) => !STOP.has(t));
}

/**
 * 자주 나온 낱말. 가리지 않은 의견에서만 세고, 한 의견에서 같은 낱말은 한 번만 센다 (한 사람이 되풀이해 써도 한 번이다).
 * 조사는 조금만 뗀다: 조사를 뗀 꼴이 다른 곳에 홀로 나올 때만 그 낱말로 합친다 ('돌'이 따로 나왔으면 '돌을'·'돌이'를 '돌'로 센다).
 * 사전이 없어서 '고양이'의 '이'가 조사인지 알 수 없기 때문이다. 그래서 합쳐지지 않는 낱말이 남을 수 있다.
 * 둘 이상의 의견에 나온 낱말만, 많이 나온 차례로 top 개까지 준다. 수가 같으면 가나다 차례다.
 */
export function wordCounts(posts: Posts, players: Players, top = 8): { word: string; count: number }[] {
  const perPost = wall(posts, players).filter((w) => !w.post.hidden).map((w) => tokens(w.post.text));
  const alone = new Set(perPost.flat());
  const stem = (t: string): string => {
    for (const p of PARTICLES) if (t.length > p.length && t.endsWith(p) && alone.has(t.slice(0, -p.length))) return t.slice(0, -p.length);
    return t;
  };
  const counts = new Map<string, number>();
  for (const words of perPost) for (const w of new Set(words.map(stem))) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [...counts].filter(([, n]) => n >= 2)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'ko'))
    .slice(0, top)
    .map(([word, count]) => ({ word, count }));
}
