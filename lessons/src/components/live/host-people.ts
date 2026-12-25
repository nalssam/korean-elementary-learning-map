// 들어온 사람: 수와 이름 목록. 대기 화면과 머리에서 여는 '들어온 사람' 창이 같은 것을 보여 준다.
// 이름을 누르면 그 사람 곁에 '내보내기'가 나온다. 늘 보여 두면 단추 서른 개가 TV 를 채우고, 정작 이름이 화면 밖으로 밀린다.
import { displayNames, joinOrder } from '#lib/live/tally.ts';
import type { Players } from '#lib/live/tally.ts';
import { h, keyed } from './dom.ts';

/** 사람 수. 화면을 닫았거나 인터넷이 끊긴 사람이 있으면 지금 있는 수를 함께 적는다 ("28명 (지금 26명)"). */
export function countText(players: Players): string {
  const all = Object.values(players);
  const here = all.filter((p) => p.online !== false).length;
  return here < all.length ? `${all.length}명 (지금 ${here}명)` : `${all.length}명`;
}

/** 이름 목록 하나를 그린다. open 은 '내보내기'가 나와 있는 사람이다. */
export function renderPeople(list: HTMLElement, players: Players, open: string | undefined): void {
  const names = displayNames(players);
  const order = joinOrder(players);
  keyed(list, order, (uid) => uid, (uid) => h('li', { class: 'lv-chip' },
    h('button', { type: 'button', class: 'lv-chip-name', 'data-act': 'who', 'data-uid': uid }),
    h('button', { type: 'button', class: 'lv-chip-out', 'data-act': 'kick', 'data-uid': uid }, '내보내기'),
  ), (chip, uid) => {
    const [name, out] = chip.querySelectorAll('button');
    chip.dataset.tone = String(order.indexOf(uid) % 6);
    name.textContent = names[uid];
    name.setAttribute('aria-expanded', String(uid === open));
    out.hidden = uid !== open;
    out.setAttribute('aria-label', `${names[uid]} 내보내기`);
  });
}
