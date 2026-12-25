// 누름 세기 (R64). 어느 차시의 어떤 자료가 쓰이는지 알아야 다음에 만들 것을 고른다.
//
// 링크에는 속성만 단다. 누름은 events-listen.ts 가 듣는다 (Base.astro 가 페이지마다 부른다):
//   <a href={…} download={…} {...countAttrs('download', { kind: 'worksheet', lesson: '5-2/1/01' })}>내려받기</a>
//   for (const [name, value] of Object.entries(countAttrs('slides', { kind: 'slides', lesson }))) a.setAttribute(name, value);   브라우저에서 만든 링크
//   countAttrs('tool', { tool: 'timer' })   수업 도구로 가는 링크
// 링크가 아닌 일은 일이 된 자리에서 부른다:
//   track('room', { kind: 'quiz', lesson: set.id });   차시의 문제 묶음으로 연 방. 직접 쓴 문제와 투표, 의견은 kind 만 넘긴다
// 인쇄 페이지에는 스크립트를 싣지 않으므로, 인쇄 페이지는 그리로 가는 링크에서 센다.
//
// 여기서 적어 보내는 것은 자료 종류와 차시 id(수업 도구는 도구 이름)뿐이다. 별명, 물음, 찾은 낱말, 참여 코드는 보내지 않는다.
// 그런 칸은 형식(Counted)에 없어 tsc 가 막고, 표에 없는 종류와 꼴이 다른 값은 pick() 이 버린다. 그래서 data-count-… 를 손으로 적지 않는다.
// 세는 도구는 방문을 셀 때처럼 지금 페이지의 주소와 들어온 곳을 스스로 붙인다. 그래서 주소에 참여 코드가 남는 학생 화면(/live/join/)에서는 누름을 세지 않는다.
import { MODE_LABEL } from '#lib/live/model.ts';
import type { Mode } from '#lib/live/model.ts';
import { ASSET_LABEL } from '#lib/site.ts';
import { EVENTS, FIELDS, send } from './events-listen.ts';
import type { EventKey, Values } from './events-listen.ts';

export { EVENTS };
export type { EventKey };

/** 차시의 자료. lesson 은 묶음 id("5-2/1/01")이고, 단원에 딸린 자료면 단원 id("5-2/1")다 */
interface OfMaterial { kind: keyof typeof ASSET_LABEL; lesson: string }
/** 함께하기의 방. 차시의 문제 묶음으로 열었을 때만 lesson 이 있다 */
interface OfRoom { kind: Mode; lesson?: string }
/** 수업 도구. tool 은 도구 목록(lib/tools.ts)의 id 다 (/tools/timer/ 이면 'timer') */
interface OfTool { tool: string; lesson?: string }
/** 일마다 함께 보내는 칸 */
export interface Counted { print: OfMaterial; download: OfMaterial; slides: OfMaterial; room: OfRoom; tool: OfTool }

/** countAttrs() 가 돌려주는 속성. 적힌 값이 그대로 간다 */
export type CountAttrs = { 'data-count': EventKey } & { [Name in keyof Values as `data-count-${Name}`]: string };

// 함께하기의 문제 묶음 id("5-2/1/01#1")와 자료의 열쇠("5-2/1/01#test")를 넘겨도 된다. # 뒤는 떼고 차시 id 만 보낸다.
const LESSON = /^([3-6]-[12]\/[1-9]\d?(?:\/\d{2}(?:-\d{2})?)?)(?:#(?:\d+|[a-z_]+))?$/;
// 영문 글자가 하나는 있어야 한다. 숫자뿐인 것은 도구의 id 가 아니다.
const TOOL = /^(?=.*[a-z])[a-z0-9-]{1,30}$/;

/** 보낼 값만 고른다. 종류는 통계 화면에서 바로 읽히게 우리말 이름으로 바꾼다. */
function pick(event: EventKey, { kind = '', lesson = '', tool = '' }: Values): Values {
  const out: Values = {};
  if (event === 'tool') {
    if (TOOL.test(tool)) out.tool = tool;
  } else {
    const labels: Record<string, unknown> = event === 'room' ? MODE_LABEL : ASSET_LABEL;
    const label = labels[kind];
    if (typeof label === 'string') out.kind = label;
  }
  const id = LESSON.exec(lesson)?.[1];
  if (id) out.lesson = id;
  return out;
}

/** 링크에 달 속성. Astro 에서는 {...countAttrs('print', { kind, lesson })} */
export function countAttrs<E extends EventKey>(event: E, data: Counted[E]): CountAttrs {
  const attrs: CountAttrs = { 'data-count': event };
  const values = pick(event, data);
  for (const name of FIELDS) if (values[name]) attrs[`data-count-${name}`] = values[name];
  return attrs;
}

/** 한 번 센다 */
export function track<E extends EventKey>(event: E, data: Counted[E]): void {
  send(event, pick(event, data));
}
