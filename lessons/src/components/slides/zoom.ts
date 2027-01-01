// 그림 크게 보기 (Z). 지금 장의 그림을 화면 가득 띄운다.
// 자르지 않고, 사진은 원본의 2배까지만 키운다 (더 키우면 흐려지기만 한다). 도해(SVG)는 화면에 가득 차게 키운다.
// 출처 표시를 그림 아래에 함께 보인다 (docs/CONTRACT.md 10절). 그림이 둘 이상이면 ← → 와 단추로 옮겨 간다.
// 창의 <img> 에는 열기 전까지 주소가 없다: 그림은 크게 볼 때 받는다.
import { ZOOM_COPY } from './copy.ts';
import type { Layer } from './layer.ts';

const MOST = 2;

/** 장에서 지금 보이는 그림. 아직 드러나지 않은 항목의 그림과 불러오지 못한 그림은 뺀다 */
const pictures = (slide: HTMLElement): HTMLImageElement[] =>
  [...slide.querySelectorAll<HTMLImageElement>('.media img')].filter((i) => i.naturalWidth > 0 && getComputedStyle(i).visibility !== 'hidden');

export function createZoom(el: HTMLElement, button: HTMLElement, slide: () => HTMLElement): Layer {
  const part = <T extends HTMLElement>(name: string) => el.querySelector<T>(`.zoom-${name}`)!;
  const img = part<HTMLImageElement>('img');
  let list: HTMLImageElement[] = [];
  let at = 0;

  function draw() {
    const from = list[at];
    const src = from.currentSrc || from.src;
    const vector = /\.svg(\?|$)/.test(src);
    img.src = src;
    img.alt = from.alt;
    img.style.setProperty('--ratio', String(from.naturalWidth / from.naturalHeight));
    img.style.setProperty('--most', vector ? '100000px' : `${from.naturalWidth * MOST}px`);
    img.toggleAttribute('data-vector', vector);
    part('credit').textContent = from.closest('.media')!.querySelector('.media-credit')?.textContent ?? '';
    part('count').textContent = ZOOM_COPY.count(at + 1, list.length);
  }
  /** 다음·이전 그림. 끝에서 넘기면 처음으로 돌아간다 (둘을 번갈아 견주기 좋다) */
  function turn(by: 1 | -1) { at = (at + by + list.length) % list.length; draw(); }
  part('prev').addEventListener('click', () => turn(-1));
  part('next').addEventListener('click', () => turn(1));

  return {
    el, button, keys: 'zㅋ', turn,
    opening() {
      list = pictures(slide());
      if (!list.length) return false;
      at = 0;
      part('turn').hidden = list.length < 2;
      draw();
      return true;
    },
    closed() { img.removeAttribute('src'); },
  };
}
