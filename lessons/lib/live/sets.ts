// 차시의 확인 퀴즈 문항을 실시간 퀴즈의 문제로 바꾼다.
// 파일을 읽지 않는다. /live/sets.json 을 만드는 페이지(src/pages/live/sets.json.ts)가 차시를 읽어 여기에 넘긴다.
//
// 실시간 퀴즈는 큰 단추를 눌러 답한다. 그래서 맞다/아니다(ox)와 보기에서 고르기(choice)만 가져오고, 답을 써넣는 문항(short)은 뺀다.
import { LIMIT } from './model.ts';
import type { Question, QuizSet } from './model.ts';
import { OX_CHOICES, cleanText, textLength } from './validate.ts';

/** 확인 퀴즈 문항에서 읽는 칸 (schema/lesson.ts 의 QuizItem 과 맞는다) */
export type SourceItem =
  | { type: 'ox'; q: string; explain: string; answer: boolean }
  | { type: 'choice'; q: string; explain: string; answer: number; choices: readonly string[] }
  | { type: 'short'; q: string; explain: string; answer: string };

/** 문항들을 문제로. 가져오지 못한 문항의 수도 함께 준다. 문항의 차례는 그대로다. */
export function toQuestions(items: readonly SourceItem[]): { questions: Question[]; skipped: number } {
  const questions: Question[] = [];
  let skipped = 0;
  for (const item of items) {
    const explain = cleanText(item.explain);
    if (item.type === 'ox') {
      // 보기의 차례는 늘 [맞다, 아니다]. 답이 true 면 첫째(0), false 면 둘째(1)다.
      questions.push({ kind: 'ox', text: item.q, choices: [...OX_CHOICES], answer: item.answer ? 0 : 1, explain });
    } else if (item.type === 'choice' && item.choices.length >= LIMIT.choicesMin && item.choices.length <= LIMIT.choicesMax && item.answer >= 1 && item.answer <= item.choices.length) {
      // 명세의 answer 는 1부터 센다
      questions.push({ kind: 'choice', text: item.q, choices: [...item.choices], answer: item.answer - 1, explain });
    } else {
      skipped++;
    }
  }
  return { questions, skipped };
}

/** 문제 묶음 하나. 가져올 문제가 하나도 없으면 undefined (목록에 올리지 않는다). */
export function toQuizSet(head: Pick<QuizSet, 'id' | 'title' | 'course' | 'scored' | 'draft'>, items: readonly SourceItem[]): QuizSet | undefined {
  const { questions, skipped } = toQuestions(items);
  return questions.length ? { ...head, skipped, questions } : undefined;
}

/**
 * /live/sets.json 에서 읽은 값이 문제 묶음의 목록인지 본다. 꼴이 다른 칸은 버린다.
 * 같은 사이트가 만든 파일이지만, 옛 판의 파일이 캐시에 남아 있거나 통째로 다른 것이 올 수 있어서 화면이 멈추지 않게 걸러 읽는다.
 */
export function readQuizSets(value: unknown): QuizSet[] {
  if (!Array.isArray(value)) return [];
  const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && textLength(v) <= max;
  const question = (v: unknown): v is Question => {
    const q = v as Question;
    return !!q && (q.kind === 'ox' || q.kind === 'choice') && text(q.text, LIMIT.question) && Array.isArray(q.choices)
      && q.choices.length >= LIMIT.choicesMin && q.choices.length <= LIMIT.choicesMax && q.choices.every((c) => text(c, LIMIT.choice))
      && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length
      && (q.explain === undefined || typeof q.explain === 'string');
  };
  return value.filter((v): v is QuizSet => {
    const s = v as QuizSet;
    return !!s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.course === 'string' && typeof s.scored === 'boolean'
      && typeof s.draft === 'boolean' && Array.isArray(s.questions) && s.questions.length > 0 && s.questions.every(question);
  }).map((s) => ({ ...s, skipped: Number.isInteger(s.skipped) ? s.skipped : 0 }));
}
