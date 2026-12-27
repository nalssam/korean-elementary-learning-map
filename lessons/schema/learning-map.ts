// content/learning-map.yaml 형식: 배움 지도 (/map/, 단원과 차시의 '이어지는 배움'. R67).
//
// 단원과 성취기준의 짝은 여기에 적지 않는다. 차시표(registry.yaml)의 것을 쓴다.
// 읽고 견주는 일(모든 단원이 한 번씩 들어갔는가, 선이 앞에서 뒤로 가는가)은 lib/content.ts 의 loadLearningMap() 이 한다.
import { z } from 'zod';
import { T } from './common.ts';

/** "5-2/1" 꼴의 단원 이름 */
const UnitKey = z.string().regex(/^[3-6]-[12]\/[1-9]$/, '단원은 "5-2/1" 처럼 학기와 단원 번호로 적습니다');
const Code = z.string().regex(/^[46]사\d\d-\d\d$/, '성취기준 코드는 6사04-01 처럼 적습니다');

export const Strand = z.strictObject({
  id: z.string().regex(/^[a-z]+$/, 'id 는 영어 소문자로 적습니다'),
  /** 갈래의 이름. 아이도 읽는다. */
  title: T(12),
  /** 무엇을 배우는 갈래인지 한 줄 */
  note: T(40),
  /** 고시문의 내용 체계에서 이 갈래에 드는 영역 */
  areas: z.array(T(20)).min(1),
  units: z.array(UnitKey).min(1),
});
export type Strand = z.infer<typeof Strand>;

export const LearningLink = z.strictObject({
  /** 먼저 배우는 성취기준 */
  from: Code,
  /** 나중에 배우는 성취기준 */
  to: Code,
  /** 앞의 배움이 뒤에서 무엇에 쓰이는지 한 문장 */
  why: T(60),
});
export type LearningLink = z.infer<typeof LearningLink>;

export const LearningMap = z.strictObject({
  schema_version: z.literal(1),
  strands: z.array(Strand).min(1),
  links: z.array(LearningLink),
});
export type LearningMap = z.infer<typeof LearningMap>;
