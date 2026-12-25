// 학생 페이지(확인 퀴즈·웹 활동)가 빌드할 때와 브라우저에서 함께 쓰는 작은 셈.
// 파일을 읽지 않으므로 브라우저 스크립트도 가져다 쓸 수 있다. 시험(tests/play/)도 이 파일을 바로 부른다.

/**
 * 답 끝에 흔히 붙는 끝말 (docs/CONTRACT.md 9절). 긴 것부터 본다 ('이에요'를 '요'보다 먼저).
 * '이예요'는 '이에요'를 잘못 적은 것이지만 아이들이 가장 흔히 쓰는 꼴이라 함께 뗀다. 맞춤법 때문에 아는 것이 틀린 답이 되지 않게.
 */
export const SHORT_ENDINGS = ['입니다', '이에요', '이예요', '예요', '이요', '이야', '이다', '요', '야'] as const;

/** 빈칸을 모두 없애고 끝에 붙은 . ! ? 를 뗀다. 떼고 나서 아무것도 남지 않으면 떼지 않는다. */
function bare(s: string): string {
  const t = s.replace(/\s+/g, '');
  return t.replace(/[.!?]+$/, '') || t;
}

/** 끝말 하나를 뗀 모양들 (끝에 붙은 끝말마다 하나씩). 떼고 나서 아무것도 남지 않는 것은 넣지 않는다. */
function withoutEnding(t: string): string[] {
  return SHORT_ENDINGS.filter((e) => t.length > e.length && t.endsWith(e)).map((e) => t.slice(0, -e.length));
}

/**
 * 단답 채점용으로 글을 고른다 (docs/CONTRACT.md 9절). 앞뒤 공백을 떼고 안쪽 공백을 모두 없앤다.
 * 끝에 붙은 . ! ? 를 떼고, 흔한 끝말(SHORT_ENDINGS) 하나를 긴 것부터 찾아 뗀다 ('유물이에요.' 와 '유물' 은 같은 답).
 * 떼고 나면 아무것도 남지 않을 때는 떼지 않는다 ('입니다'만 쓴 답은 '입니다'로 남는다).
 * 그 밖의 것(글자 모양, 가운데 문장부호)은 바꾸지 않는다.
 */
export function normalizeShort(s: string): string {
  const t = bare(s);
  return withoutEnding(t)[0] ?? t;
}

/**
 * 단답이 맞았는가. 빈 답은 늘 틀린다.
 * 아이의 답은 빈칸·문장부호를 고른 뒤, 그대로이거나 끝말 하나를 뗀 모양 가운데 하나가 answer·accept(같은 방법으로 빈칸·문장부호를 고른 것)와 같으면 맞다.
 * 정답 쪽의 끝말은 떼지 않는다. 정답이 끝말처럼 끝나는 낱말('가야'의 '야')일 때 '가'가 맞는 답이 되거나 '가야예요'가 틀린 답이 되지 않게 하려는 것이다.
 */
export function markShort(input: string, answer: string, accept: readonly string[] = []): boolean {
  const got = bare(input);
  if (!got) return false;
  const forms = new Set([got, ...withoutEnding(got)]);
  return [answer, ...accept].some((a) => forms.has(bare(String(a))));
}

/** 한글 한 글자를 첫소리·가운뎃소리·끝소리 번호로 나눈다. 한글 글자가 아니면 null. */
function letters(ch: string): [number, number, number] | null {
  const n = ch.charCodeAt(0) - 0xac00;
  return n >= 0 && n < 11172 ? [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28] : null;
}

/** 글자 수가 같고 낱자 하나만 다른가 ('유믈'과 '유물', '백재'와 '백제'). 끝소리가 빠지거나 더 붙은 것도 낱자 하나로 본다. */
function oneLetterOff(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const at = [...a].flatMap((ch, i) => (ch === b[i] ? [] : [i]));
  if (at.length !== 1) return false;
  const x = letters(a[at[0]]), y = letters(b[at[0]]);
  return !!x && !!y && x.filter((v, i) => v !== y[i]).length === 1;
}

/**
 * 단답을 어떻게 받을까. right·wrong 은 채점하고, 나머지 둘은 채점하지 않고 고쳐 쓸 기회를 준다 (알맞은 때를 정하는 것은 quiz.ts).
 *  latin: 한글 글자판으로 바꾸지 않고 친 것 ('유물' 자리에 'dbanf'). 정답에 영어 글자가 있는 문항에서는 가리지 않는다.
 *  near : 낱자 하나만 다른 것. 몰라서 틀린 것이 아니라 잘못 눌렀을 수 있다.
 */
export function judgeShort(input: string, answer: string, accept: readonly string[] = []): 'right' | 'wrong' | 'latin' | 'near' {
  if (markShort(input, answer, accept)) return 'right';
  const got = bare(input);
  const wants = [answer, ...accept].map((a) => bare(String(a)));
  if (/^[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*$/.test(got) && !wants.some((w) => /[A-Za-z]/.test(w))) return 'latin';
  return wants.some((w) => [got, ...withoutEnding(got)].some((f) => oneLetterOff(f, w))) ? 'near' : 'wrong';
}

/**
 * 판에 놓인 카드 한 장. face 는 아이에게 보이는 것(글, 그림이 있으면 그림까지), answer 는 그 카드의 맞는 자리, at 은 지금 놓인 자리,
 * ok 는 앞서 '맞음'을 받아 움직일 수 없는 카드인가.
 */
export interface Placed { face: string; answer: string; at: string; ok?: boolean }

/**
 * 놓은 카드를 채점한다. 카드의 번호가 아니라 아이에게 보이는 것으로 견준다: 글이 같은 카드 둘을 서로 바꾸어 놓아도
 * 아이는 가릴 수 없으므로 둘 다 맞다. 한 자리에 와야 할 장수보다 많이 놓으면 남는 것은 틀린다.
 * 카드마다 '그 자리에 와야 할 카드'의 번호를 돌려준다 (맞게 놓은 까닭은 그 카드의 것을 보여 준다). 틀린 것은 -1.
 * 앞서 '맞음'을 받은 카드가 먼저, 그다음 제 번호가 맞는 카드가 자리를 차지한다.
 */
export function gradePlaced(cards: readonly Placed[]): number[] {
  const out = cards.map(() => -1);
  const taken = new Set<number>();
  const take = (i: number, want: number) => { if (want >= 0) { out[i] = want; taken.add(want); } };
  for (const ok of [true, false]) {
    const turn = [...cards.keys()].filter((i) => !!cards[i].ok === ok);
    for (const i of turn) if (cards[i].at === cards[i].answer && !taken.has(i)) take(i, i);
    for (const i of turn) if (out[i] < 0) take(i, cards.findIndex((w, k) => !taken.has(k) && w.face === cards[i].face && w.answer === cards[i].at));
  }
  return out;
}

/** 글에서 씨앗 수를 만든다 (FNV-1a). 묶음 id 를 넣으면 빌드마다 같은 값이 나온다. */
function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * 순서 번호(0부터)를 섞는다. 같은 씨앗 글이면 늘 같은 차례가 나온다 (빌드마다 화면이 바뀌지 않게).
 * 섞은 차례가 원래 차례와 같으면 한 칸 돌린다. 차례 맞추기가 처음부터 맞은 채로 나오지 않게 하려는 것이다.
 */
export function shuffledOrder(n: number, seed: string): number[] {
  const out = Array.from({ length: n }, (_, i) => i);
  let s = seedOf(seed) || 1;
  // mulberry32
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (n > 1 && out.every((v, i) => v === i)) out.push(out.shift()!);
  return out;
}

/**
 * 다시 할 때의 차례. 몇 번째 판인지(round, 2부터)를 씨앗에 붙여 섞는다. 바로 앞 판(prev)과 같은 차례가 나오면 한 칸 돌리고,
 * 맞는 차례 그대로(0, 1, 2 …)는 피한다 (차례 맞추기). 둘뿐일 때는 앞 판과 다르게 하는 쪽을 따른다.
 */
export function nextOrder(prev: readonly number[], seed: string, round: number): number[] {
  const out = shuffledOrder(prev.length, `${seed}#${round}`);
  const solved = () => prev.length > 2 && out.every((v, i) => v === i);
  for (let k = 1; k < prev.length && (out.every((v, i) => v === prev[i]) || solved()); k++) out.push(out.shift()!);
  return out;
}
