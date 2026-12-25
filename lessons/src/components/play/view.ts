// 학생 페이지에서 다음에 볼 것을 화면 안으로 옮긴다. 브라우저 스크립트(quiz.ts, board.ts)가 쓴다.
// scrollIntoView 의 block 을 모르는 브라우저(아이패드OS 15 의 앞쪽 판)가 있어 자리를 재어 직접 민다.

/** 화면에 다 보이는가 */
export function inView(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
}

/**
 * el 이 보이게 화면을 민다.
 *  top : 화면 맨 위로 올린다 (위에 margin 만큼 남긴다).
 *  near: 다 보이면 그대로 두고, 아니면 모자란 만큼만 민다. 화면보다 키가 크면 위쪽을 맞춘다.
 */
export function bring(el: Element, how: 'top' | 'near', margin = 16) {
  const r = el.getBoundingClientRect();
  const above = r.top - margin, below = r.bottom + margin - window.innerHeight;
  const by = how === 'top' || above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
  if (by) window.scrollBy(0, by);
}
