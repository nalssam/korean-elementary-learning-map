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

/**
 * 글을 고른다: 글자 꼴을 하나로 맞추고(NFC), 눈에 보이지 않는 글자와 줄바꿈을 빈칸으로 바꾸고, 이어진 빈칸을 하나로 줄이고, 앞뒤 빈칸을 뗀다.
 * 줄바꿈을 없애는 것은 한 줄로 보여 주는 자리(이름표, 보기, 의견 카드)에 쓰기 때문이다.
 */
export function cleanText(raw: string): string {
  return raw.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** 별명. 1~10자. 실제 이름인지는 알아낼 수 없으므로 화면이 번호나 모둠 이름을 쓰라고 알려 준다 (LIVE_COPY.noName). */
export function checkNickname(raw: string): Checked<string> {
  const name = cleanText(raw);
  if (!name) return no('별명을 써 봅시다.');
  if (textLength(name) > LIMIT.nickname) return no(`별명은 ${LIMIT.nickname}자까지 씁니다. 지금 ${textLength(name)}자입니다.`);
  return ok(name);
}

/** 의견 한 편. 1~60자. */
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
