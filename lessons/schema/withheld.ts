// content/withheld.yaml 형식: 공개한 뒤에 급히 내린 자료의 목록.
//
// 권리 신고를 받거나 아이에게 그대로 두면 안 되는 잘못을 찾은 날, 여기에 한 줄을 적어 발행하면 그 자료가 사이트의 모든 화면에서 빠진다.
// 명세의 status 는 그대로 둔다. 지문에 들지 않으므로 검수 기록이 낡지 않고, 줄을 지우면 그대로 돌아온다.
// 종이에 박힌 주소에는 그 자료 대신 내린 날과 안내가 보인다 (src/pages/[...withheld].astro 가 withheldRoutes() 로 만든다).
import { z } from 'zod';
import { DateStr, MaterialKey, T, dups } from './common.ts';

// 급히 적느라 신고한 글을 그대로 붙여 넣기 쉽다. 이 저장소는 누구나 본다.
const CONTACT = /[\w.+-]+@[\w-]+\.\w|(?:^|\D)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/;

export const WithheldEntry = z.strictObject({
  /** 내릴 묶음("5-2/1/01")이나 곁자료("5-2/1/01#coloring"). 묶음을 적으면 그 곁자료와, 그 묶음의 것을 빌려 쓰는 자료도 함께 내려간다. */
  id: MaterialKey,
  /** 내린 날. 안내에 그대로 보인다. "2027-01-10" */
  date: DateStr,
  /** 까닭 한 줄. 사이트에는 보이지 않지만 저장소에서는 누구나 읽는다. */
  reason: T(200).refine((s) => !CONTACT.test(s), { message: '전자우편 주소나 전화번호를 적지 않습니다. 이 파일은 누구나 볼 수 있습니다. 무엇이 문제인지만 씁니다' }),
});
export type WithheldEntry = z.infer<typeof WithheldEntry>;

export const Withheld = z.array(WithheldEntry, { error: '내린 자료는 "- id: …" 로 시작하는 목록으로 적습니다' }).superRefine((list, ctx) => {
  for (const id of dups(list.map((w) => w.id))) ctx.addIssue({ code: 'custom', path: [list.findLastIndex((w) => w.id === id), 'id'], message: `같은 자료를 두 번 적었습니다: ${id}. 한 줄만 남깁니다` });
});
export type Withheld = z.infer<typeof Withheld>;
