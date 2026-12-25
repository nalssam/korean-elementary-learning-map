// 누름을 듣고 보낸다. 쓰는 말과 속성은 events.ts 에 있고, 이 파일은 Base.astro 가 페이지마다 한 번 부른다:
//   import { listenCounts } from '../lib/events-listen.ts';
//   listenCounts();
// 모든 페이지에 실리므로 아무것도 import 하지 않는다. lib/site.ts 를 부르면 SITE 의 글이 통째로 딸려 와서,
// 공개 페이지의 소스마다 '검수 전 초안입니다' 같은 알림 문구가 들어간다 (tests/site/parts.test.ts 가 본다).

/** 세는 일과 그 이름. 이름은 통계 화면에 그대로 나온다. 바꾸면 그날부터 다른 일로 세어진다. */
export const EVENTS = {
  print: '인쇄 페이지 열기',
  download: '파일 내려받기',
  slides: '수업 화면 띄우기',
  room: '함께하기 방 만들기',
  tool: '수업 도구 열기',
} as const;
export type EventKey = keyof typeof EVENTS;

/** 함께 보내는 칸은 이 셋뿐이다: 자료 종류, 차시 id, 도구 이름 */
export const FIELDS = ['kind', 'lesson', 'tool'] as const;
export type Values = Partial<Record<(typeof FIELDS)[number], string>>;

/** 방문 수를 세는 도구(운영 배포에만 있는 window.va)에 한 줄 보낸다. 없으면 아무 일도 하지 않는다. */
export function send(event: EventKey, data: Values): void {
  const { va } = globalThis as { va?: (type: 'event', detail: { name: string; data: Values }) => void };
  // 세지 못해도 하던 일(내려받기, 방 만들기)은 이어져야 한다
  try { va?.('event', { name: EVENTS[event], data }); } catch { /* 그대로 둔다 */ }
}

// 다른 뜻으로 쓰는 data-count 도 있다 (머리의 담은 수 "3", 수업 화면의 장 번호 "01 / 22"). 세는 일의 이름이 적힌 것만 고른다.
const COUNTED = Object.keys(EVENTS).map((event) => `[data-count="${event}"]`).join(',');
// 이 파일이 한 페이지에 두 번 실려도 한 번만 듣는다. 두 번 들으면 수가 갑절이 된다.
const WIRED = Symbol.for('nalssam-cloud.counts');

/** 문서에 누름 듣개를 하나 단다. 여러 번 불러도 하나다. 나중에 그린 링크도 센다. */
export function listenCounts(): void {
  const g = globalThis as unknown as Record<symbol, boolean>;
  if (g[WIRED]) return;
  g[WIRED] = true;
  const press = (e: MouseEvent) => {
    // 가운데 단추(1)는 새 탭으로 여는 것이라 함께 센다. 오른쪽 단추(2)는 차림표를 펼 뿐이다. 두 번 이어 누른 것(detail 2)은 한 번으로 센다.
    if (e.button > 1 || e.detail > 1) return;
    const el = (e.target as Element).closest?.(COUNTED);
    if (!el) return;
    const data: Values = {};
    for (const name of FIELDS) {
      const value = el.getAttribute(`data-count-${name}`);
      if (value) data[name] = value;
    }
    send(el.getAttribute('data-count') as EventKey, data);
  };
  // 내려가는 길에 듣는다. 화면의 다른 스크립트가 누름을 멈춰 세워도(stopPropagation) 센다.
  document.addEventListener('click', press, true);
  document.addEventListener('auxclick', press, true);
}
