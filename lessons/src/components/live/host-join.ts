// 들어오는 방법(참여 코드, 주소, QR)을 그린다. 대기 화면과 머리에서 여는 '참여 방법' 창이 같은 것을 보여 준다.
// 방을 열 때와 이어 열 때 부른다: 늦게 온 아이, 화면을 닫아 버린 아이에게 어느 단계에서나 다시 보여 주어야 한다.
// 그릴 자리는 data-way 로 적는다: code 코드 · url 손으로 치는 주소 · link 학생 화면으로 가는 링크 · qr · how 들어오는 방법 · practice 연습 모드의 말 · band QR 을 덮는 띠
import { setQrTools } from '#src/lib/qr-tools.ts';
import { h } from './dom.ts';
import { qrSvg } from './qr.ts';

/** root(<live-host>) 안의 자리를 모두 채운다. 같은 코드로 다시 부르면 아무 일도 하지 않는다. */
export function drawJoin(root: HTMLElement, code: string): void {
  if (root.dataset.drawn === code) return;
  root.dataset.drawn = code;
  const ways = <T extends HTMLElement = HTMLElement>(name: string): T[] => [...root.querySelectorAll<T>(`[data-way="${name}"]`)];
  // 참여 주소는 지금 이 화면을 연 곳의 주소로 만든다 (미리 보기 배포에서도 그 배포로 들어온다)
  const url = new URL(root.dataset.join!, location.href);
  url.searchParams.set('code', code);
  for (const box of ways('code')) {
    box.replaceChildren(...[...code].map((ch) => h('span', {}, ch)));
    box.setAttribute('aria-label', `참여 코드 ${[...code].join(' ')}`);
  }
  // 손으로 치는 주소는 짧은 것이다 (…/j). 배포한 사이트가 학생 화면으로 넘겨 준다 (vercel.json).
  // 좁은 칸에서는 점 뒤에서 줄을 바꾼다. 낱말 가운데서 끊기면 옮겨 치기 어렵다.
  const typed = `${url.host}${root.dataset.short}`.split('.');
  for (const el of ways('url')) el.replaceChildren(...typed.flatMap((piece, i) => (i > 0 ? ['.', h('wbr'), piece] : [piece])));
  for (const a of ways<HTMLAnchorElement>('link')) a.href = url.href;
  // 연습 모드에서는 다른 기기가 들어올 수 없다. 되는 것처럼 말하지 않는다.
  const practice = root.dataset.practice !== undefined;
  for (const el of ways('how')) el.hidden = practice;
  for (const el of [...ways('practice'), ...ways('band')]) el.hidden = !practice;
  void qrSvg(url.href, '학생 화면으로 들어가는 QR 코드').then((svg) => {
    if (root.dataset.drawn !== code) return;
    for (const box of ways('qr')) box.replaceChildren(svg.cloneNode(true));
    // 결석한 아이나 다른 반에 보낼 주소와 그림. 아직 들어올 수 없는 연습 모드에서는 내주지 않는다.
    if (!practice) setQrTools(root, { url: url.href, file: `함께하기_${code}_QR.png`, svg });
  });
}
