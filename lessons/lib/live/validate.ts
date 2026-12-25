// 사람이 써넣은 글(별명, 문제, 보기, 의견)을 고르고, 받을 수 있는지 본다.
// 받을 수 없으면 무엇을 고칠지를 한 문장으로 돌려준다. 그 문장을 화면이 그대로 보여 준다.
// 길이는 화면에 보이는 글자 수로 센다 (한글 한 글자가 1이다).
import { MARK, MARK_LABEL } from '../site.ts';
import { LIMIT } from './model.ts';
import type { Question } from './model.ts';

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };
const ok = <T>(value: T): Checked<T> => ({ ok: true, value });
const no = (message: string): Checked<never> => ({ ok: false, message });

/** 화면에 보이는 글자 수 */
export const textLength = (s: string): number => [...s].length;

// 눈에 보이지 않는 글자와 글의 방향을 뒤집는 글자. 빈칸으로 바꾼다. 앞의 갈래는 그림글자 둘을 하나로 잇는 자리(U+200D)라 그대로 둔다: 가족, 선생님, 무지개 깃발은 여러 그림을 이어 만든 한 글자다.
// 앞을 뒤돌아보는 식 (?<=…) 은 쓰지 않는다. 옛 아이패드(iPadOS 16.3 까지)는 그것을 읽지 못해 화면의 스크립트가 통째로 멈춘다. 그래서 앞의 그림까지 함께 고른 뒤 도로 놓는다.
const UNSEEN = /(\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]*\u200d)(?=\p{Extended_Pictographic})|[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u180b-\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0]/gu;
/** 보이는 글자가 하나도 없는가. 그림글자를 꾸미기만 하는 글자(U+FE0F)처럼 위에서 남겨 둔 것도 홀로 있으면 보이지 않는다. */
const isBlank = (text: string): boolean => !text.replace(/[\p{Default_Ignorable_Code_Point}\u2800\s]+/gu, '');

/**
 * 글을 고른다: 글자 꼴을 하나로 맞추고(NFC), 눈에 보이지 않는 글자와 줄바꿈을 빈칸으로 바꾸고, 이어진 빈칸을 하나로 줄이고, 앞뒤 빈칸을 뗀다.
 * 보이는 글자가 하나도 없으면 빈 글('')을 준다. 그대로 두면 별명도 의견도 빈 상자로 칠판에 뜬다.
 * 줄바꿈을 없애는 것은 한 줄로 보여 주는 자리(이름표, 보기, 의견 카드)에 쓰기 때문이다.
 */
export function cleanText(raw: string): string {
  const text = raw.normalize('NFC').replace(UNSEEN, (_, joined?: string) => joined ?? ' ').replace(/\s+/g, ' ').trim();
  return isBlank(text) ? '' : text;
}

// 살펴볼 낱말. 이 목록은 화면 묶음에 글자 그대로 실린다. 그래서 교실에서 흔한 것만 짧게 두고, 나머지는 교사의 '가리기'와 '내보내기'가 맡는다.
// 바른 말 속에 같은 글자가 들어 있으면 그 꼴을 뺀다. 두 가지 뜻으로 쓰는 말(새끼줄, 불이 꺼져, 엄마를 졸라, 미친 영향)은 넣지 않는다.
// 여기에서도 뒤돌아보는 식은 쓰지 않는다 (위의 UNSEEN 과 같은 까닭).
const WORDS: readonly RegExp[] = [
  /씨발|씨팔|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|ㅄ|지랄|ㅈㄹ|존나|좆|썅|개새끼|느금마|니애미/,
  // '시발점', '시발 자동차'(우리나라의 첫 자동차), '다시발견', '9시발표' 는 바른 말이다
  /(?:^|[^가-힣0-9]|[아야])시발(?!점|역|\s?자동차|\s?택시)/,
  // '영향을 미친 년도' 는 바른 말이다
  /미친\s?(?:놈|년(?!도)|새끼)/,
  /섹스|(?:^|[^가-힣])야동|fuck|\bsex\b/i,
  /멍청이|찐따|똥개|쪽발이|짱깨|깜둥이/,
  // '바보 온달' 이야기는 그대로 둔다
  /^(?!.*온달).*바보/,
];
// 전화번호의 꼴. 휴대폰은 앞자리(010)와 이어진 세 자리부터, 집 전화는 지역 번호까지 다 쓴 것만 본다.
// '1910-1945' 같은 해와 '5,010,500명' 같은 큰 수는 걸리지 않는다.
const PHONES: readonly RegExp[] = [
  /(?:^|[^\d.,])01[016789][^\d가-힣a-z,]{0,3}\d{3}/i,
  /(?:^|[^\d.,])0\d{1,2}[^\d가-힣a-z,]{1,3}\d{3,4}[^\d가-힣a-z,]{1,3}\d{4}(?!\d)/i,
];

/** 살펴본 결과. 걸렸으면 까닭: 거친 말(word) 또는 전화번호의 꼴(phone) */
export type Flag = { ok: true; reason?: undefined } | { ok: false; reason: 'word' | 'phone' };

/**
 * 거친 말이나 전화번호의 꼴이 있는지 본다. 별명은 걸리면 받지 않고(checkNickname), 의견은 받되 교사가 먼저 확인할 것으로 표시한다.
 * 다 걸러 내지 못하고 바른 글을 잘못 걸기도 한다. 그래서 의견을 이것만으로 지우거나 막지 않는다.
 */
export function flagText(raw: string): Flag {
  const text = cleanText(raw);
  if (PHONES.some((re) => re.test(text.normalize('NFKC')))) return { ok: false, reason: 'phone' };
  if (WORDS.some((re) => re.test(text))) return { ok: false, reason: 'word' };
  return { ok: true };
}

/** 별명. 1~10자이고 거친 말과 전화번호가 없는 것. 실제 이름인지는 알아낼 수 없으므로 화면이 번호나 모둠 이름을 쓰라고 알려 준다 (LIVE_COPY.noName). */
export function checkNickname(raw: string): Checked<string> {
  const name = cleanText(raw);
  if (!name) return no('별명을 써 봅시다.');
  if (textLength(name) > LIMIT.nickname) return no(`별명은 ${LIMIT.nickname}자까지 씁니다. 지금 ${textLength(name)}자입니다.`);
  const flag = flagText(name);
  if (!flag.ok) return no(flag.reason === 'phone' ? '전화번호는 쓰지 않습니다. 다른 별명을 써 봅시다.' : '다른 별명을 써 봅시다.');
  return ok(name);
}

/** 같은 별명이 이미 있을 때 교사 화면이 고쳐 쓸 별명: '해모둠' → '해모둠 2'. 이미 쓰는 것은 건너뛰고, 10자를 넘지 않게 앞을 줄인다. */
export function numberedNickname(name: string, taken: readonly string[]): string {
  for (let n = 2; ; n++) {
    const tail = ` ${n}`;
    const out = [...name].slice(0, LIMIT.nickname - tail.length).join('').trimEnd() + tail;
    if (!taken.includes(out)) return out;
  }
}

/** 의견 한 편. 1~60자. 거친 말이 있어도 받는다 (교사 화면이 flagText 로 표시한다). */
export function checkPost(raw: string): Checked<string> {
  const text = cleanText(raw);
  if (!text) return no('의견을 써 봅시다.');
  if (textLength(text) > LIMIT.post) return no(`의견은 ${LIMIT.post}자까지 씁니다. 지금 ${textLength(text)}자입니다.`);
  return ok(text);
}

/** 의견 모으기의 주제 */
export function checkPrompt(raw: string): Checked<string> {
  const text = cleanText(raw);
  if (!text) return no('무엇에 대한 의견을 모을지 써 주세요.');
  if (textLength(text) > LIMIT.question) return no(`주제는 ${LIMIT.question}자까지 씁니다. 지금 ${textLength(text)}자입니다.`);
  return ok(text);
}

/** 맞다/아니다 문제의 보기 두 개. 화면에는 기호와 읽는 말을 함께 보여 준다. */
export const OX_CHOICES: readonly string[] = [`${MARK.yes} ${MARK_LABEL.yes}`, `${MARK.no} ${MARK_LABEL.no}`];

/** 교사가 써넣는 문제 하나 (고르기 전의 꼴) */
export interface DraftQuestion {
  kind: 'choice' | 'ox';
  text: string;
  /** 보기. ox 에서는 읽지 않는다. */
  choices: string[];
  /** 정답인 보기의 차례 (0부터). 아직 고르지 않았으면 -1 */
  answer: number;
}

/** 문제 하나. where 는 문구 앞에 붙는 자리 ("2번 문제"). */
export function checkQuestion(draft: DraftQuestion, where = '문제'): Checked<Question> {
  const text = cleanText(draft.text);
  if (!text) return no(`${where}: 물음을 써 주세요.`);
  if (textLength(text) > LIMIT.question) return no(`${where}: 물음은 ${LIMIT.question}자까지 씁니다. 지금 ${textLength(text)}자입니다.`);
  if (draft.kind === 'ox') {
    if (draft.answer !== 0 && draft.answer !== 1) return no(`${where}: 정답을 골라 주세요 (${MARK.yes} 또는 ${MARK.no}).`);
    return ok({ kind: 'ox', text, choices: [...OX_CHOICES], answer: draft.answer });
  }
  // 빈 보기는 지우고 센다. 정답으로 고른 보기가 비어 있으면 정답이 없는 것으로 본다.
  const filled = draft.choices.map((c, i) => ({ text: cleanText(c), i })).filter((c) => c.text);
  if (filled.length < LIMIT.choicesMin) return no(`${where}: 보기를 ${LIMIT.choicesMin}개 이상 써 주세요.`);
  if (filled.length > LIMIT.choicesMax) return no(`${where}: 보기는 ${LIMIT.choicesMax}개까지 씁니다.`);
  const long = filled.find((c) => textLength(c.text) > LIMIT.choice);
  if (long) return no(`${where}: 보기는 ${LIMIT.choice}자까지 씁니다. 지금 ${textLength(long.text)}자인 보기가 있습니다 (‘${long.text}’).`);
  const texts = filled.map((c) => c.text);
  const twice = texts.find((t, i) => texts.indexOf(t) !== i);
  if (twice) return no(`${where}: 같은 보기가 두 번 있습니다 (‘${twice}’).`);
  const answer = filled.findIndex((c) => c.i === draft.answer);
  if (answer < 0) return no(`${where}: 정답인 보기를 골라 주세요.`);
  return ok({ kind: 'choice', text, choices: texts, answer });
}

/** 직접 쓴 퀴즈 전체. 1~20문제. 고칠 것이 있는 첫 문제에서 멈춘다. */
export function checkQuiz(drafts: readonly DraftQuestion[]): Checked<Question[]> {
  if (drafts.length === 0) return no('문제를 하나 이상 써 주세요.');
  if (drafts.length > LIMIT.questions) return no(`문제는 ${LIMIT.questions}개까지 씁니다. 지금 ${drafts.length}개입니다.`);
  const out: Question[] = [];
  for (const [i, d] of drafts.entries()) {
    const r = checkQuestion(d, `${i + 1}번 문제`);
    if (!r.ok) return r;
    out.push(r.value);
  }
  return ok(out);
}

/** 투표: 물음 하나와 보기 2~6개 */
export function checkPoll(question: string, options: readonly string[]): Checked<{ question: string; options: string[] }> {
  const text = cleanText(question);
  if (!text) return no('무엇을 물을지 써 주세요.');
  if (textLength(text) > LIMIT.question) return no(`물음은 ${LIMIT.question}자까지 씁니다. 지금 ${textLength(text)}자입니다.`);
  const filled = options.map(cleanText).filter(Boolean);
  if (filled.length < LIMIT.optionsMin) return no(`보기를 ${LIMIT.optionsMin}개 이상 써 주세요.`);
  if (filled.length > LIMIT.optionsMax) return no(`보기는 ${LIMIT.optionsMax}개까지 씁니다.`);
  const long = filled.find((o) => textLength(o) > LIMIT.option);
  if (long) return no(`보기는 ${LIMIT.option}자까지 씁니다. 지금 ${textLength(long)}자인 보기가 있습니다 (‘${long}’).`);
  const twice = filled.find((o, i) => filled.indexOf(o) !== i);
  if (twice) return no(`같은 보기가 두 번 있습니다 (‘${twice}’).`);
  return ok({ question: text, options: filled });
}

/** 투표의 보기를 한 번에 채우는 본보기 */
export const POLL_PRESETS: readonly { label: string; options: readonly string[] }[] = [
  { label: '찬성 / 반대', options: ['찬성', '반대'] },
  { label: `${MARK.yes} / ${MARK.no}`, options: OX_CHOICES },
  { label: '1~5점', options: ['1점', '2점', '3점', '4점', '5점'] },
];
