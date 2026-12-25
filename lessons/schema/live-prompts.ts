// content/live-prompts.yaml 형식: 함께하기의 투표와 의견 모으기에 미리 채워 둘 물음.
//
// 단원 페이지에서 투표나 의견 모으기를 열면 그 단원의 물음을, 적지 않은 단원에서는 common 의 물음을 단추로 보여 준다. 교사가 누르면 칸이 채워지고 고칠 수 있다.
// 차시 명세가 아니라서 지문도 검수 기록도 없다. 아이에게 그대로 보이는 글이므로 npm run check 가 금지 표현을 본다.
// 숫자는 함께하기 화면이 받는 길이와 같다 (lib/live/model.ts 의 LIMIT. 시험이 견준다).
import { z } from 'zod';
import { T, dups } from './common.ts';

/** 투표 하나: 물음 80자, 보기 20자씩 2~6개 */
export const LivePoll = z.strictObject({
  question: T(80),
  options: z.array(T(20)).min(2, '보기를 2개 이상 씁니다').max(6, '보기는 6개까지 씁니다'),
}).superRefine((poll, ctx) => {
  for (const text of dups(poll.options)) ctx.addIssue({ code: 'custom', path: ['options', poll.options.lastIndexOf(text)], message: `같은 보기가 두 번 있습니다: ${text}` });
});
export type LivePoll = z.infer<typeof LivePoll>;

const PromptSet = z.strictObject({
  /** 투표 물음. 정답이 없는 것을 묻는다. 피해를 다루는 단원에는 두지 않는다. */
  poll: z.array(LivePoll).max(4, '투표 물음은 4개까지 씁니다').default([]),
  /** 의견 모으기의 주제. 한 줄 80자까지 */
  board: z.array(T(80)).max(4, '의견 주제는 4개까지 씁니다').default([]),
}).superRefine((set, ctx) => {
  if (!set.poll.length && !set.board.length) ctx.addIssue({ code: 'custom', path: [], message: '물음이 하나도 없습니다. poll 이나 board 를 적거나 이 칸을 지웁니다' });
  for (const [key, texts] of [['poll', set.poll.map((p) => p.question)], ['board', set.board]] as const) {
    for (const text of dups(texts)) ctx.addIssue({ code: 'custom', path: [key, texts.lastIndexOf(text)], message: `같은 물음이 두 번 있습니다: ${text}` });
  }
});
export type LivePromptSet = z.infer<typeof PromptSet>;

export const LivePrompts = z.strictObject({
  /** 어느 단원에나 쓰는 물음 */
  common: PromptSet.default({ poll: [], board: [] }),
  /** 단원마다의 물음. 열쇠는 "5-2/1" (학기/단원) */
  units: z.record(z.string().regex(/^[3-6]-[12]\/[1-9]\d?$/, '단원은 "5-2/1"처럼 학기/단원 번호로 씁니다'), PromptSet).default({}),
});
export type LivePrompts = z.infer<typeof LivePrompts>;
