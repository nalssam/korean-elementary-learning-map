// 결과를 CSV 로. 교사가 '결과 내려받기 (CSV)'를 누르면 교사의 기기에서 이 글을 만들어 파일로 내려 준다. 서버로 보내지 않는다.
// 표 계산 프로그램에서 바로 열리도록 맨 앞에 BOM 을 붙이고 줄 끝은 CRLF 로 쓴다 (한글이 깨지지 않는다).
// 별명과 의견은 학생이 쓴 글이다. =, +, -, @ 로 시작하는 칸은 표 계산 프로그램이 수식으로 읽을 수 있어서 앞에 작은따옴표를 붙여 글로 읽히게 한다.
import { MARK } from '../site.ts';
import { MODE_LABEL, roundKey } from './model.ts';
import type { Mode, Question } from './model.ts';
import { accuracy, countChoices, joinOrder, percent, standings, wall } from './tally.ts';
import type { Answers, Players, Posts } from './tally.ts';

type Cell = string | number;

/** 칸 하나. 수는 그대로, 글은 수식으로 읽히지 않게 하고 쉼표·따옴표·줄바꿈이 있으면 따옴표로 감싼다. */
export function csvCell(value: Cell): string {
  if (typeof value === 'number') return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 줄들을 CSV 글로. 빈 줄([])은 표 사이를 띄운다. */
export function toCsv(rows: readonly (readonly Cell[])[]): string {
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * 퀴즈 결과. 위쪽 표는 사람마다 한 줄(별명, 맞힌 문제 수, 문제마다 고른 보기와 맞았는지), 아래쪽 표는 문제마다 한 줄(정답, 답한 사람, 맞힌 사람, 정답률).
 * 순위를 보여 주지 않는 묶음(scored 가 false)은 위쪽 표에서 '맞힌 문제 수'와 순위 칸을 뺀다.
 */
export function quizCsv(questions: readonly Question[], players: Players, answers: Answers, scored = true): string {
  const table = standings(questions, players, answers);
  const byUid = new Map(table.map((s) => [s.uid, s]));
  const head: Cell[] = ['별명', ...(scored ? ['순위', '맞힌 문제 수'] : []), ...questions.flatMap((_, i) => [`${i + 1}번 고른 보기`, `${i + 1}번 결과`])];
  const rows: Cell[][] = joinOrder(players).map((uid) => {
    const s = byUid.get(uid)!;
    const cells = questions.flatMap((q, i): Cell[] => {
      const a = answers[roundKey(i)]?.[uid];
      const valid = a && Number.isInteger(a.choice) && a.choice >= 0 && a.choice < q.choices.length;
      return valid ? [q.choices[a.choice], a.choice === q.answer ? MARK.yes : MARK.no] : ['', ''];
    });
    return [s.name, ...(scored ? [s.rank, s.correct] : []), ...cells];
  });
  const acc = accuracy(questions, players, answers);
  const summary: Cell[][] = questions.map((q, i) => [`${i + 1}번`, q.text, q.choices[q.answer], acc[i].answered, acc[i].correct, acc[i].rate]);
  return toCsv([head, ...rows, [], ['문제', '물음', '정답', '답한 사람', '맞힌 사람', '정답률(%)'], ...summary]);
}

/** 투표 결과. 보기마다 표 수와 비율만 적는다. 누가 무엇을 골랐는지는 적지 않는다. */
export function pollCsv(question: string, options: readonly string[], players: Players, answers: Answers): string {
  const counts = countChoices(answers[roundKey(0)], options.length, players);
  const total = counts.reduce((a, b) => a + b, 0);
  return toCsv([['물음', question], ['투표한 사람', total], [], ['보기', '표 수', '비율(%)'], ...options.map((o, i): Cell[] => [o, counts[i], percent(counts[i], total)])]);
}

/**
 * 의견 모으기 결과. 의견마다 한 줄: 별명, 의견, 가렸는지.
 * 벽에 붙지 않은 글은 옮기지 않고 까닭만 적는다: 교사가 가린 것은 '가림', 확인할 의견으로 붙잡아 두고 아직 올리지 않은 것(held)은 '확인 전'.
 * 이 파일은 TV 에서 열어 보거나 다른 사람에게 보낼 때가 있다. 가린 까닭(거친 말, 전화번호)이 그대로 따라 나가면 가린 뜻이 없다.
 */
export function boardCsv(prompt: string, players: Players, posts: Posts, held: ReadonlySet<string> = new Set()): string {
  return toCsv([['주제', prompt], [], ['별명', '의견', '가림'], ...wall(posts, players).map((w): Cell[] => {
    const why = w.post.hidden ? '가림' : held.has(w.id) ? '확인 전' : '';
    return [w.name, why ? '' : w.post.text, why];
  })]);
}

/** 내려받는 파일 이름. "함께하기_실시간퀴즈_ABC234_2026-12-20.csv" */
export function csvName(mode: Mode, code: string, date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `함께하기_${MODE_LABEL[mode].replace(/\s+/g, '')}_${code}_${day}.csv`;
}
