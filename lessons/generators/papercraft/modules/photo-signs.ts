// 사진 팻말과 큰 지도판 (5-1/1/01). 종이 다섯 쪽: 지도판 위·아래 2쪽, 팻말 2쪽, 만드는 법 1쪽.
//
// 지도판: A4 두 장을 이어 붙이면 가로 242mm, 세로 372mm 의 백지도가 된다. 가로로 긴 반쪽 지도를 세로 종이에 돌려 찍는다.
//   이음새는 북위 38.4도 언저리다. 어느 장소의 자리도 이음새에 걸리지 않고, 38도선으로 읽히지 않게 비켜 놓았다.
// 팻말: 세모기둥으로 접어 지도의 둘레에 세운다. 지도에는 점과 기호(가~아)만 남긴다 (팻말은 지도 위의 200km 를 가린다).
//   앞에는 사진과 기호, 뒤에는 큰 기호 (맞은편에 앉은 사람이 본다), 바닥에는 진짜 이름을 적는 줄과 사진의 출처.
//   이름은 찍지 않는다. 오리고 접는 동안 답이 다 보이기 때문이다. 아이가 진짜 자리를 확인한 뒤에 적는다.
// 한 쪽은 세로로 세 줄이고 한 줄이 한 사람 몫(팻말 두 개)이다. 교사가 미리 세 줄로 잘라 두면 넷이 한꺼번에 오릴 수 있다.
import { DOKDO, KM_PER_DEG, LAND, LINE, NORTH, areaIn, linesIn, place, type LonLat, type View } from '../../maps/korea.ts';
import { DRAW_BOTTOM, FONT_FAMILY, INK, INK_DIM, LEGEND_H, MIN_TEXT, RULE, RULE_SOFT, SVG_OPEN, CUT_W, photo, rect, render, tab, text, textWidth, wrap, type Picture, type Piece, type Plan, type Seg } from '../net.ts';

const n2 = (v: number) => Math.round(v * 100) / 100;
/** 팻말의 기호. 사진의 차례와 같다. */
export const LETTERS = ['가', '나', '다', '라', '마', '바', '사', '아'] as const;
/** 사진이 없는 팻말 (우리 동네, 가 본 곳) */
export const BLANKS = 4;

// ───────────────────────────── 지도판 ─────────────────────────────
/** 이어 붙인 지도판의 크기와, 윗장에 덧붙는 풀칠 자리 */
export const MAP_W = 242, MAP_H = 372, GLUE = 8;
/** 윗장이 보여 주는 높이. 아랫장은 여기서 시작한다. 종이의 폭(190mm)에서 풀칠 자리를 뺀 값이다. */
export const SEAM = 190 - GLUE;
export const VIEW: View = { scale: 33, x0: 20, y0: 28.5 };
/** 100km 를 나타내는 막대의 길이 */
export const BAR = (100 / KM_PER_DEG) * VIEW.scale;

const SEA = '#e9e9e9';
/** 지도판에서 세로 y0~y1 인 부분 (이어 붙인 지도판의 자리로 그린다). 반쪽마다 그 안에 드는 것만 그린다 */
function board(y0: number, y1: number): string {
  const box = { x0: 0, y0, x1: MAP_W, y1 };
  const at = (p: LonLat) => place(VIEW, p);
  const has = (y: number) => y >= y0 && y < y1;
  const g: string[] = [];
  // 바닷가의 띠: 땅의 테두리를 옅고 굵게 그린 뒤, 북쪽에 맞닿은 땅 쪽은 흰색으로 덮고 그 위에 우리 땅을 그린다
  const coast = linesIn(VIEW, LAND, box);
  g.push(`<path d="${coast}" fill="none" stroke="${SEA}" stroke-width="7" stroke-linejoin="round"/>`);
  const north = areaIn(VIEW, [NORTH], box);
  if (north) g.push(`<path d="${north}" fill="#ffffff"/>`);
  g.push(`<path d="${areaIn(VIEW, LAND, box)}" fill="#ffffff"/><path d="${coast}" fill="none" stroke="${INK}" stroke-width="0.35" stroke-linejoin="round"/>`);
  const border = linesIn(VIEW, [LINE], box, false);
  if (border) g.push(`<path d="${border}" fill="none" stroke="${INK_DIM}" stroke-width="0.4" stroke-dasharray="2.4 1 0.5 1"/>`);
  const [lx, ly] = at([127.3, 38.27]);
  if (has(ly)) g.push(text(lx, ly + 4.2, '휴전선', { size: 3.2, weight: 500, fill: INK_DIM, halo: true }));
  // 독도: 이 축척에서는 점보다 작아서 두 섬을 크게 찍는다. 이름은 적지 않는다 (사진의 답이다).
  const [dx, dy] = at(DOKDO);
  if (has(dy)) g.push(`<circle cx="${n2(dx - 0.9)}" cy="${n2(dy)}" r="0.75" fill="${INK}"/><circle cx="${n2(dx + 1)}" cy="${n2(dy + 0.4)}" r="0.6" fill="${INK}"/>`);
  // 기준이 되는 곳 하나
  const [sx, sy] = at([126.98, 37.57]);
  if (has(sy)) g.push(`<rect x="${n2(sx - 1)}" y="${n2(sy - 1)}" width="2" height="2" fill="${INK}"/>`, text(sx + 2.4, sy, '서울', { size: 4, weight: 700, anchor: 'start', halo: true }));
  for (const [p, s] of [[[130.5, 39.3], '동해'], [[124.9, 36.6], '황해'], [[128.9, 33.95], '남해']] as [LonLat, string][]) {
    const [x, y] = at(p); if (has(y)) g.push(text(x, y, s, { size: 7, weight: 600, fill: RULE }));
  }
  // 위쪽에 제목과 방위, 아래쪽에 축척과 알림
  if (y0 === 0) {
    g.push(text(8, 11, '우리나라 지도', { size: 8, weight: 700, anchor: 'start' }));
    g.push(text(8, 21, '모둠', { size: 4.2, anchor: 'start' }), `<line x1="19" y1="23.4" x2="62" y2="23.4" stroke="${RULE}" stroke-width="0.3"/>`);
    const nx = 226, ny = 20;
    g.push(`<path d="M${nx},${ny + 9} V${ny - 9} M${nx - 7},${ny} H${nx + 7}" stroke="${INK}" stroke-width="0.5"/><path d="M${nx},${ny - 11} l-2.4,5 h4.8 Z" fill="${INK}"/>`,
      text(nx, ny - 14, '북', { size: 4.6, weight: 700 }), text(nx, ny + 12.4, '남', { size: 4 }), text(nx + 10, ny, '동', { size: 4 }), text(nx - 10, ny, '서', { size: 4 }));
  } else {
    const bx = 190, by = MAP_H - 12;
    g.push(`<path d="M${bx},${by - 2.4} V${by} H${n2(bx + BAR)} V${by - 2.4}" fill="none" stroke="${INK}" stroke-width="0.5"/>`, text(bx, by - 5, '0', { size: 3.6 }), text(bx + BAR, by - 5, '100km', { size: 3.6 }));
    const note = '동해의 작은 섬 두 개는 실제보다 크게 찍었습니다.';
    g.push(text(MAP_W - 8, by + 7, note, { size: 3.2, weight: 500, fill: INK_DIM, anchor: 'end' }));
  }
  return g.join('');
}

/** 지도판 반쪽: 가로 242 × 세로 190 의 그림을 세로 종이(190 × 242)에 시계 방향으로 돌려 찍는다 */
function half(part: 'top' | 'bottom'): string {
  const id = `pc-map-${part}`;
  const top = part === 'top';
  const h = top ? SEAM : MAP_H - SEAM;
  const off = top ? 0 : SEAM;
  return [
    SVG_OPEN,
    `<defs><pattern id="${id}-glue" patternUnits="userSpaceOnUse" width="1.6" height="1.6" patternTransform="rotate(45)"><rect width="1.6" height="1.6" fill="#ffffff"/><line x1="0" y1="0" x2="0" y2="1.6" stroke="${RULE}" stroke-width="0.35"/></pattern></defs>`,
    `<g font-family="${FONT_FAMILY}" transform="translate(190 0.4) rotate(90)"><g transform="translate(0 ${-off})">`,
    board(off, off + h),
    top
      ? `<rect x="0.25" y="${SEAM}" width="${MAP_W - 0.5}" height="${GLUE - 0.3}" fill="url(#${id}-glue)"/>` + text(MAP_W / 2, SEAM + GLUE / 2, '풀칠하고 아래쪽 지도를 덮어 붙이는 자리', { size: 3.6, halo: true })
        + `<rect x="0.25" y="0.25" width="${MAP_W - 0.5}" height="${SEAM + GLUE - 0.55}" fill="none" stroke="${INK}" stroke-width="${CUT_W}"/>`
      : `<rect x="0.25" y="${SEAM}" width="${MAP_W - 0.5}" height="${h - 0.25}" fill="none" stroke="${INK}" stroke-width="${CUT_W}"/>`,
    '</g></g></svg>',
  ].join('');
}

// ───────────────────────────── 팻말 ─────────────────────────────
/** 팻말의 폭, 앞면(=뒷면) 높이, 바닥의 깊이, 맨 위 풀칠 탭 */
export const SIGN_W = 60, FACE = 43, BASE = 20, LIP = 7;
/** 사진 칸 */
export const PHOTO_W = 57, PHOTO_H = 35.2;
export const SIGN_H = LIP + FACE + BASE + FACE;

function sign(x: number, y: number, o: { letter?: string; picture?: Picture }): Piece {
  const yFront = y + LIP, yBase = yFront + FACE, yBack = yBase + BASE, yEnd = yBack + FACE;
  const cx = x + SIGN_W / 2;
  const art: string[] = [];
  const px = x + (SIGN_W - PHOTO_W) / 2, py = yFront + 1.4;
  // 앞: 사진, 기호
  if (o.picture) art.push(photo(o.picture, px, py, PHOTO_W, PHOTO_H));
  else art.push(`<rect x="${n2(px)}" y="${n2(py)}" width="${PHOTO_W}" height="${PHOTO_H}" rx="1" fill="none" stroke="${RULE_SOFT}" stroke-width="0.3"/>`, text(cx, py + PHOTO_H / 2, '그림을 그리는 칸', { size: 3.4, weight: 500, fill: RULE }));
  const ty = yFront + FACE - 3.2;
  if (o.letter) art.push(text(px, ty, o.letter, { size: 5.4, weight: 700, anchor: 'start' }), text(px + 8, ty, '어디일까?', { size: 3.6, weight: 500, anchor: 'start', fill: INK_DIM }));
  else art.push(text(px, ty, '우리 동네, 가 본 곳', { size: 3.6, weight: 600, anchor: 'start' }));
  // 바닥: 이름을 적는 줄, 출처
  const label = o.letter ? '진짜 이름' : '이름', from = x + 3 + textWidth(label, 3.6) + 2;
  art.push(text(x + 3, yBase + 6.2, label, { size: 3.6, weight: 700, anchor: 'start' }), `<line x1="${n2(from)}" y1="${n2(yBase + 9.4)}" x2="${n2(x + SIGN_W - 3)}" y2="${n2(yBase + 9.4)}" stroke="${RULE}" stroke-width="0.3"/>`);
  if (o.picture) {
    const credit = wrap(o.picture.credit, SIGN_W - 4, MIN_TEXT, false);
    if (credit.length > 2) throw new Error(`사진 팻말 ${o.letter}: 출처가 바닥의 두 줄에 들지 않습니다 (${o.picture.credit}). 명세의 credit.holder 를 짧게 적습니다`);
    credit.forEach((l, i) => art.push(text(cx, yBase + 13.9 + i * 3.4, l, { size: MIN_TEXT, weight: 400, fill: INK_DIM })));
  }
  // 뒤: 접으면 거꾸로 서므로 180도 돌려 찍는다. 사진 팻말은 큰 기호, 빈 팻말은 땅의 모양을 적는 줄
  const line = (yy: number) => `<line x1="${n2(x + 3)}" y1="${n2(yy)}" x2="${n2(x + SIGN_W - 3)}" y2="${n2(yy)}" stroke="${RULE}" stroke-width="0.3"/>`;
  const back = o.letter
    ? [text(cx, yBack + FACE / 2, o.letter, { size: 24, weight: 700 })]
    : [text(x + 3, yBack + 5, '이곳의 땅은 이렇게 생겼습니다', { size: 3.6, weight: 700, anchor: 'start' }), line(yBack + 17), line(yBack + 28), line(yBack + 39)];
  art.push(`<g transform="rotate(180 ${n2(cx)} ${n2(yBack + FACE / 2)})">${back.join('')}</g>`);
  const topEdge: Seg = [[x, yFront], [x + SIGN_W, yFront]], endEdge: Seg = [[x, yEnd], [x + SIGN_W, yEnd]];
  return {
    name: o.letter ? `사진 팻말 ${o.letter}` : '빈 팻말',
    faces: [tab(topEdge[0], topEdge[1], LIP), { pts: rect(x, yFront, SIGN_W, FACE) }, { pts: rect(x, yBase, SIGN_W, BASE) }, { pts: rect(x, yBack, SIGN_W, FACE) }],
    art,
    joins: [{ what: '팻말 앞면의 위 탭 → 뒷면의 끝', kind: 'glue', a: topEdge, b: endEdge, depth: LIP, room: FACE }],
  };
}

/** 한 쪽에 여섯 개: 세로로 세 줄, 한 줄에 두 개 (한 사람 몫) */
export const PER_PAGE = 6;
const spotOf = (i: number): [number, number] => [1 + Math.floor(i / 2) * (SIGN_W + 4), LEGEND_H + 1 + (i % 2) * (SIGN_H + 5)];
export function signPlans(pictures: Picture[]): Plan[] {
  const n = LETTERS.length + BLANKS;
  const all = Array.from({ length: n }, (_, i) => {
    const [x, y] = spotOf(i % PER_PAGE);
    return i < LETTERS.length ? sign(x, y, { letter: LETTERS[i], picture: pictures[i] }) : sign(x, y, {});
  });
  return [0, 1].map((p) => ({
    title: p === 0 ? '사진 팻말 가~바' : '사진 팻말 사·아와 빈 팻말',
    sub: '세로 한 줄이 한 사람 몫입니다',
    pieces: all.slice(p * PER_PAGE, (p + 1) * PER_PAGE), art: [], joins: [],
  }));
}

// ───────────────────────────── 만드는 법 그림 ─────────────────────────────
/** 접는 차례 세 그림: 오린 팻말, 세운 팻말, 지도 위의 팻말 */
function preview(): string {
  const W = 180, H = 62;
  const g: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="display:block"><g font-family="${FONT_FAMILY}">`];
  const P = (d: string, fill = '#ffffff', w = 0.45, dash = '') => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
  const hill = (x: number, y: number, w: number, h: number) => P(`M${x},${y + h} l${w * 0.28},${-h * 0.62} l${w * 0.14},${h * 0.2} l${w * 0.24},${-h * 0.42} l${w * 0.34},${h * 0.84} Z`, '#d9d9d9', 0.35);
  // ① 오린 모양 (실물의 0.42배)
  const k = 0.42, x0 = 14, y0 = 4, w = SIGN_W * k;
  const ys = [0, LIP, LIP + FACE, LIP + FACE + BASE, SIGN_H].map((v) => y0 + v * k);
  g.push(P(`M${x0 + 0.6},${ys[0]} H${x0 + w - 0.6} L${x0 + w},${ys[1]} V${ys[4]} H${x0} V${ys[1]} Z`));
  for (const y of ys.slice(1, 4)) g.push(P(`M${x0},${n2(y)} h${n2(w)}`, 'none', 0.3, '1.6 1.1'));
  g.push(hill(x0 + 1.4, ys[1] + 1.4, w - 2.8, 11), text(x0 + w + 2, (ys[0] + ys[1]) / 2, '풀칠', { size: 3.4, anchor: 'start', weight: 500 }), text(x0 + w + 2, (ys[1] + ys[2]) / 2, '앞', { size: 3.4, anchor: 'start', weight: 500 }), text(x0 + w + 2, (ys[2] + ys[3]) / 2, '바닥', { size: 3.4, anchor: 'start', weight: 500 }), text(x0 + w + 2, (ys[3] + ys[4]) / 2, '뒤', { size: 3.4, anchor: 'start', weight: 500 }));
  const by = (ys[3] + ys[4]) / 2;
  g.push(`<g transform="rotate(180 ${n2(x0 + w / 2)} ${n2(by)})">${text(x0 + w / 2, by, '가', { size: 9, weight: 700 })}</g>`);
  g.push(text(x0 + w / 2 + 2, 56, '점선 세 곳을 접습니다', { size: 3.6 }));
  // ② 세운 모양
  const ax = 72, ay = 46;
  g.push(P(`M${ax},${ay} L${ax + 5},${ay - 26} h28 l-5,26 Z`), P(`M${ax + 28},${ay} L${ax + 33},${ay - 26} L${ax + 39},${ay - 5} Z`, '#eeeeee'), hill(ax + 5, ay - 22, 22, 13), text(ax + 4, ay - 4, '가', { size: 4.4, weight: 700, anchor: 'start' }));
  g.push(text(ax + 19, 56, '세모기둥으로 세웁니다', { size: 3.6 }));
  // ③ 지도에는 점과 기호만 찍고, 팻말은 둘레에 세운다
  const mx = 124, my = 50;
  g.push(P(`M${mx + 21},${my - 24} l3,-18 h19 l-3,18 Z`), P(`M${mx + 40},${my - 24} l3,-18 l4.4,14.4 Z`, '#eeeeee'), hill(mx + 25, my - 39.6, 15, 9), text(mx + 24, my - 27, '가', { size: 3.6, weight: 700, anchor: 'start' }));
  g.push(P(`M${mx},${my} L${mx + 11},${my - 23} H${mx + 53} L${mx + 47},${my} Z`), `<path d="M${mx + 15},${my - 3} C${mx + 12},${my - 10} ${mx + 21},${my - 12} ${mx + 20},${my - 20} C${mx + 27},${my - 21} ${mx + 32},${my - 15} ${mx + 35},${my - 8} C${mx + 31},${my - 3} ${mx + 21},${my - 1} ${mx + 15},${my - 3} Z" fill="#f2f2f2" stroke="${INK_DIM}" stroke-width="0.35"/>`);
  g.push(`<circle cx="${mx + 25}" cy="${my - 11}" r="1.1" fill="${INK}"/>`, text(mx + 27.4, my - 11, '가', { size: 3.8, weight: 700, anchor: 'start' }));
  g.push(text(mx + 25, 56, '지도에 점을 찍고 기호를 적습니다', { size: 3.6 }));
  g.push('</g></svg>');
  return g.join('');
}

export default {
  sheets(_texts: string[], pictures: Picture[] = []) {
    const plans = signPlans(pictures);
    return [
      { title: '지도판 위쪽', sub: '아래쪽과 이어 붙여 한 장으로 씁니다', svg: half('top') },
      { title: '지도판 아래쪽', sub: '위쪽의 풀칠 자리에 덮어 붙입니다', svg: half('bottom') },
      ...plans.map((p, i) => ({ title: p.title, sub: p.sub, svg: render(p, i + 3) })),
    ];
  },
  preview,
};
/** 쪽의 아래 끝을 넘는지 시험이 본다 */
export const LIMIT = DRAW_BOTTOM;
