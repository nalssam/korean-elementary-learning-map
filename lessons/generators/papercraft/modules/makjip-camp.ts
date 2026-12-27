// 종이 막집과 떠난 자리 (구석기 시대 들판의 임시 집). 모둠마다 한 벌.
//
//   1쪽: 막집 덮개(네모뿔 하나) · 기둥 틀 둘(가위집을 맞물려 끼운다) · 살림 카드 열 장 — 두꺼운 종이
//   2쪽: 땅 종이(칸이 찍힌 땅과 강). 오리지 않는다 — 보통 용지
//
// 이 모형이 보여 주는 것: 틀 둘을 끼우고 덮개를 씌우면 집이 서고, 벗기면 땅에는 기둥이 닿았던 네 곳만 남는다.
// 그림으로는 '거둔 뒤에 무엇이 남는가'를 겪을 수 없다. 자기가 세워 본 아이만 남의 동그라미 네 개를 집으로 읽는다.
// 막집의 생김새와 덮개의 재료는 아무도 보지 못했다. 네모뿔은 여러 짐작 가운데 하나이고, 그 말을 그림 밑에 적는다.
// 덮개에는 풀 지붕처럼 보이는 그림을 넣지 않는다 (우리나라에서 나온 것처럼 읽힌다). 옅은 결만 둔다.
//
// 땅 종이 아래에 찍는 '떠날 때' 문장은 명세의 texts 에서 온다. 이 파일에는 조각 이름과 조립 표시, 짧은 그림 이름만 둔다.
// 길이의 단위는 모두 mm.
import {
  BODY_W, DRAW_BOTTOM, FONT_FAMILY, INK, INK_DIM, LEGEND_H, RULE,
  fit, grainAround, mark, markBox, rect, render, tab, text, textWidth,
  type Join, type Piece, type Plan, type Pt, type Rect, type Seg,
} from '../net.ts';

// ───────────────────────────── 치수 ─────────────────────────────
/** 두꺼운 종이(180~250g) 한 장의 두께. 가위집의 너비를 여기에서 정한다. */
export const CARD_T = 0.25;
/** 덮개(네모뿔): 밑변 S, 높이 H */
export const S = 64;
export const H = 70;
/** 밑면 대각선의 반. 기둥 틀은 네모뿔의 마주 보는 모서리 밑에 선다. */
export const HALF_DIAG = S / Math.SQRT2;
/** 덮개 옆 모서리의 길이와, 전개도에서 세모 하나가 벌어지는 각 */
export const EDGE = Math.hypot(HALF_DIAG, H);
export const FAN = 2 * Math.asin(S / 2 / EDGE);
/** 세모 하나의 높이 (밑변에서 꼭대기까지) */
export const SLANT = EDGE * Math.cos(FAN / 2);
/** 풀칠 탭의 깊이 */
export const TAB = 8;
/** 문: 밑변에서의 너비, 높이, 위쪽 너비 */
export const DOOR = { w: 22, h: 34, top: 9 } as const;

/** 틀의 발 끝이 덮개의 모서리에서 안으로 들어온 거리. 덮개가 걸리지 않고 쑥 씌워진다. */
export const CLEAR = 1.5;
/** 틀: 발의 바깥 끝까지의 반너비, 발의 너비, 맨 위 납작한 변의 반너비, 다리 사이 빈 곳의 꼭대기 높이 */
export const FOOT_X = HALF_DIAG - CLEAR;
export const FOOT_W = 14;
export const TOP_X = 8.6;
export const CROTCH = 27;
const SLOPE = H / HALF_DIAG;
/** 틀의 높이: 바깥 변이 덮개의 모서리와 나란하고, 맨 위에서 반너비가 TOP_X 가 되는 높이 */
export const FRAME_H = (FOOT_X - TOP_X) * SLOPE;
/** 가위집: 너비는 종이 두 겹보다 조금 넓게, 길이는 겹치는 높이의 반보다 조금 길게 */
export const SLIT_W = 2 * CARD_T + 0.1;
export const LAP = FRAME_H - CROTCH;
export const SLIT_L = LAP / 2 + 0.5;

/** 살림 카드 */
export const CARD_W = 36, CARD_H = 38;

/** 땅 종이의 칸 */
export const COLS = ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ'];
export const ROWS = 5;
export const CELL_W = 40, CELL_H = 41;
export const LABEL_W = 8, LABEL_H = 6;
export const RIVER_W = 21;

const seg = (a: Pt, b: Pt): Seg => [a, b];
const n2 = (v: number) => Math.round(v * 100) / 100;

// ───────────────────────────── 덮개 ─────────────────────────────
type Label = { x: number; y: number; s: string; size: number; weight: number; fill?: string; rotate?: number };

/** 꼭대기 (ax, ay) 에서 아래로 펼친 부채꼴. 세모 넷이 옆 모서리를 함께 쓴다. */
function cover(ax: number, ay: number, glueMark: string): Piece {
  const A: Pt = [ax, ay];
  // 왼쪽 끝에서 오른쪽 끝으로 (화면 좌표, 아래가 +y)
  const P: Pt[] = [0, 1, 2, 3, 4].map((i) => {
    const t = Math.PI / 2 + 2 * FAN - i * FAN;
    return [ax + EDGE * Math.cos(t), ay + EDGE * Math.sin(t)];
  });
  /** 밑변 a→b 에서 a 로부터 along 만큼 가고, 꼭대기 쪽으로 d 만큼 들어간 점 */
  const inward = (a: Pt, b: Pt, along: number, d: number): Pt => {
    const p: Pt = [a[0] + ((b[0] - a[0]) * along) / S, a[1] + ((b[1] - a[1]) * along) / S];
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return [p[0] + ((ax - m[0]) * d) / SLANT, p[1] + ((ay - m[1]) * d) / SLANT];
  };
  const [d0, d1] = [P[2], P[3]];
  const door: Pt[] = [
    inward(d0, d1, (S - DOOR.w) / 2, 0),
    inward(d0, d1, (S - DOOR.top) / 2, DOOR.h),
    inward(d0, d1, (S + DOOR.top) / 2, DOOR.h),
    inward(d0, d1, (S + DOOR.w) / 2, 0),
  ];
  const faces = [
    { pts: [A, P[0], P[1]] as Pt[] },
    { pts: [A, P[1], P[2]] as Pt[] },
    { pts: [A, P[2], ...door, P[3]] as Pt[] },
    { pts: [A, P[3], P[4]] as Pt[] },
    tab(A, P[4], TAB),
  ];
  const joins: Join[] = [
    { what: '막집 덮개 탭 → 첫째 면의 옆 모서리', kind: 'glue', a: seg(A, P[4]), b: seg(A, P[0]), depth: TAB, room: S * Math.cos(FAN / 2), mark: glueMark },
  ];
  // 이름은 둘째 면(뒤쪽)에 크게, 문은 문 위에 작게. 글은 그 면의 밑변과 나란히 돌린다.
  const turn = (a: Pt, b: Pt) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const put = (f: number, d: number, s: string, o: Omit<Label, 'x' | 'y' | 's' | 'rotate'>): Label => {
    const c = inward(P[f], P[f + 1], S / 2, d);
    return { x: c[0], y: c[1], s, ...o, rotate: n2(turn(P[f], P[f + 1])) };
  };
  const labels: Label[] = [
    put(1, 24, '막집 덮개', { size: 6, weight: 700 }),
    put(1, 15, '뒤쪽', { size: 3.4, weight: 500, fill: INK_DIM }),
    put(2, DOOR.h + 5, '문', { size: 3.8, weight: 600, fill: INK_DIM }),
  ];
  // 탭 글자는 탭 가운데, 붙일 자리 글자는 첫째 면의 옆 모서리 곁
  const mid = 0.62;
  const tm: Pt = [ax + (P[4][0] - ax) * mid, ay + (P[4][1] - ay) * mid - TAB / 2];
  const gm: Pt = [ax + (P[0][0] - ax) * mid, ay + (P[0][1] - ay) * mid + 5];
  // 덮개의 결: 밑변과 나란한 옅은 줄. 이름표와 글자 둘레에서 끊고, 문과 접는 선을 비킨다.
  const avoid: Rect[] = [
    ...labels.map((l): Rect => { const w = textWidth(l.s, l.size) / 2 + 1; return [l.x - w, l.y - w * 0.72 - 2, l.x + w, l.y + w * 0.72 + 2]; }),
    markBox(gm[0], gm[1], 'target'),
  ];
  const grains: string[] = [];
  for (let f = 0; f < 4; f++) {
    for (const d of [6, 16.5, 27, 37.5, 48]) {
      const half = (S / 2) * (1 - d / SLANT) - 3.5;
      const pts: Pt[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = -half + (2 * half * i) / 16;
        pts.push(inward(P[f], P[f + 1], S / 2 + u, d + 0.9 * Math.sin((i / 16) * Math.PI * 2 + d)));
      }
      const g = grainAround(pts, f === 2 ? [...avoid, ...doorBoxes(door)] : avoid, 1);
      if (g) grains.push(g);
    }
  }
  return {
    name: '막집 덮개', faces, joins,
    art: [
      ...grains,
      ...labels.map((l) => text(l.x, l.y, l.s, { size: l.size, weight: l.weight, fill: l.fill, rotate: l.rotate })),
      mark(tm[0], tm[1], glueMark, 'tab'), mark(gm[0], gm[1], glueMark, 'target'),
    ],
  };
}

/** 문을 잘게 나눈 사각형들. 꾸밈 선이 오려 낼 문 위를 지나지 않게 한다. */
function doorBoxes(door: Pt[]): Rect[] {
  const [a, b, c, d] = door;
  const mix = (p: Pt, q: Pt, k: number): Pt => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  return [0, 0.2, 0.4, 0.6, 0.8, 1].flatMap((k) => {
    const l = mix(a, b, k), r = mix(d, c, k);
    return [0, 0.25, 0.5, 0.75, 1].map((j): Rect => { const p = mix(l, r, j); return [p[0] - 2.8, p[1] - 2.8, p[0] + 2.8, p[1] + 2.8]; });
  });
}

// ───────────────────────────── 기둥 틀 ─────────────────────────────
/** 가운데가 cx, 바닥이 by 인 틀. slit 'top' 은 위에서, 'under' 는 다리 사이에서 가위집을 낸다. */
export function framePts(cx: number, by: number, slit: 'top' | 'under'): Pt[] {
  const w = SLIT_W / 2;
  const p = (x: number, z: number): Pt => [cx + x, by - z];
  const inX = FOOT_X - FOOT_W;
  const top: Pt[] = slit === 'top'
    ? [p(-TOP_X, FRAME_H), p(-w, FRAME_H), p(-w, FRAME_H - SLIT_L), p(w, FRAME_H - SLIT_L), p(w, FRAME_H), p(TOP_X, FRAME_H)]
    : [p(-TOP_X, FRAME_H), p(TOP_X, FRAME_H)];
  const zw = CROTCH * (1 - w / inX);
  const under: Pt[] = slit === 'under'
    ? [p(w, zw), p(w, CROTCH + SLIT_L), p(-w, CROTCH + SLIT_L), p(-w, zw)]
    : [p(0, CROTCH)];
  return [p(-FOOT_X, 0), ...top, p(FOOT_X, 0), p(inX, 0), ...under, p(-inX, 0)];
}

function frame(cx: number, by: number, no: 1 | 2): Piece {
  const art: string[] = [];
  // 이름은 가위집이 없는 쪽에 찍는다
  const zName = no === 1 ? FRAME_H - SLIT_L - 6 : FRAME_H - 5;
  art.push(text(cx, by - zName, `기둥 틀 ${no}`, { size: 3.8, weight: 700 }));
  // 결: 다리를 따라 한 줄씩
  for (const s of [-1, 1]) {
    const x = (z: number) => cx + s * (FOOT_X - FOOT_W * 0.5 - z / SLOPE * 0.86);
    art.push(grainAround([[x(4), by - 4], [x(20), by - 20]], [], 0));
  }
  return { name: `기둥 틀 ${no}`, faces: [{ pts: framePts(cx, by, no === 1 ? 'top' : 'under') }], art, joins: [] };
}

// ───────────────────────────── 살림 카드 ─────────────────────────────
/** 남는 것 다섯, 삭거나 썩는 것 다섯. 어느 쪽인지는 카드에 적지 않는다: 아이들이 정할 일이다. */
export const STAYS = ['돌 도구', '돌조각', '망칫돌', '화덕 돌', '숯'];
export const ROTS = ['나무 막대', '가죽', '나무 열매', '뿌리', '고기'];
/** 찍는 차례. 남는 것과 사라지는 것이 한쪽에 몰리지 않게 섞는다. */
export const CARD_ORDER = ['돌 도구', '나무 열매', '화덕 돌', '가죽', '돌조각', '뿌리', '숯', '나무 막대', '망칫돌', '고기'];

const line = (d: string, w = 0.45, fill = 'none', stroke = INK) => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const oval = (x: number, y: number, rx: number, ry: number, rot = 0, fill = '#ffffff', w = 0.45) =>
  `<ellipse cx="${n2(x)}" cy="${n2(y)}" rx="${rx}" ry="${ry}"${rot ? ` transform="rotate(${rot} ${n2(x)} ${n2(y)})"` : ''} fill="${fill}" stroke="${INK}" stroke-width="${w}"/>`;
/** 화덕에 두른 둥근 자갈돌 일곱 개의 자리 (반지름 1 인 원 위). 석장리 집자리의 화덕을 따랐다. */
export const HEARTH: Pt[] = [...Array(7).keys()].map((i) => { const t = (i / 7) * 2 * Math.PI - Math.PI / 2; return [Math.cos(t), Math.sin(t)]; });

/** 카드 그림. 가운데가 (0, 0) 이고 너비 30, 높이 24 안에 든다. */
export const ICONS: Record<string, string> = {
  '돌 도구':
    line('M-1,-11.4 L3.4,-8 L6.4,-1.6 L7.4,4 L5,9.4 L0,11.4 L-5,9.6 L-7.4,4.4 L-6.4,-1.8 L-4,-7.6 Z', 0.55, '#ffffff')
    + line('M-1,-11.4 L0.6,-4 L-1.4,2.4 L0.4,11.2 M0.6,-4 L6.2,-2 M-1.4,2.4 L7.2,4 M0.6,-4 L-5.6,-3.6 M-1.4,2.4 L-7,4.6 M-1.4,2.4 L4.8,9.2', 0.3, 'none', INK_DIM),
  '돌조각':
    line('M-12,-5 L-6.4,-8.6 L-4.6,-3.4 L-9.6,-1 Z', 0.45, '#ffffff') + line('M-2,-9.4 L4.6,-8 L2.4,-2.8 L-1.8,-4 Z', 0.45, '#ffffff')
    + line('M7.4,-7 L13,-4.4 L9.4,0.4 L6.6,-2.4 Z', 0.45, '#ffffff') + line('M-13,4 L-8,2 L-5,7.4 L-10.4,9.4 Z', 0.45, '#ffffff')
    + line('M-3,1 L3.8,0.4 L5.2,5 L-0.6,7.4 Z', 0.45, '#ffffff') + line('M8,4.4 L13.4,3.4 L12.2,8.8 L7.6,9.4 Z', 0.45, '#ffffff')
    + line('M-6.4,-8.6 L-8.4,-4.6 M4.6,-8 L0.4,-6 M13,-4.4 L8.6,-3 M-8,2 L-9.4,6.4 M3.8,0.4 L1,4.4 M13.4,3.4 L10,6.6', 0.3, 'none', INK_DIM),
  '망칫돌':
    oval(0, 0, 11, 8.4, -14)
    + [[-7.6, 3.4], [-8.4, 1.2], [-6.4, 4.8], [-7, 1.8], [-5.4, 3.2]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="0.45" fill="${INK_DIM}"/>`).join('')
    + line('M-1,-5.4 C3,-6.4 6.4,-5.2 8,-3', 0.3, 'none', INK_DIM),
  '화덕 돌': HEARTH.map(([x, y], i) => oval(x * 9.6, y * 7.8, 3.7, 2.8, [0, 18, -12, 8, -10, 14, -16][i])).join(''),
  '숯':
    line('M-11,3 L-8,-3.4 L-2,-5 L0.6,-0.6 L-3,4.6 L-9,6 Z', 0.45, INK_DIM) + line('M2.4,-2 L7.4,-6 L12,-2.4 L10,3.4 L4.4,3 Z', 0.45, INK_DIM)
    + line('M-1.4,6 L3.4,5 L6.4,8.4 L1.4,10.4 Z', 0.45, INK_DIM) + line('M-8,-3.4 L-6,1.6 L-9,6 M-6,1.6 L0.6,-0.6 M7.4,-6 L7.4,-0.8 L10,3.4 M7.4,-0.8 L2.4,-2', 0.35, 'none', '#ffffff'),
  '나무 막대':
    line('M-14.4,6.6 L13,-9 L14.6,-6.6 L-12.8,9.2 Z', 0.45, '#ffffff') + line('M-10,5.8 L1,-0.6 M-3,2.8 L9.4,-4.6 M4,-3.8 L10,-7.2', 0.3, 'none', INK_DIM)
    + line('M2.2,-2.8 L0.6,-7 L2.4,-7.4 L4.6,-4.2', 0.45, '#ffffff'),
  '가죽':
    line('M-4,-10 L4,-10 L6.4,-6.4 L12.4,-8.6 L13.4,-5 L8.8,-1.4 L9,3.4 L13,7 L11.4,10 L5.8,7.4 L2,10.4 L-2,10.4 L-5.8,7.4 L-11.4,10 L-13,7 L-9,3.4 L-8.8,-1.4 L-13.4,-5 L-12.4,-8.6 L-6.4,-6.4 Z', 0.5, '#ffffff')
    + line('M-3.6,-5 l1.2,2 M1.4,-5.6 l1.2,2 M-5.4,0 l1.2,2 M-0.6,-0.8 l1.2,2 M4,0.2 l1.2,2 M-2.6,4.6 l1.2,2 M2.4,4.8 l1.2,2', 0.3, 'none', INK_DIM),
  '나무 열매':
    line('M-12,-7.4 C-5,-10 4,-8.4 12,-4', 0.6) + line('M-6.6,-8.8 L-7.4,-3 M1.4,-8.2 L1.2,-1.6 M8,-6 L8.6,0', 0.35)
    + oval(-7.6, 1, 4, 4.2) + oval(1, 2.6, 4.2, 4.4) + oval(8.8, 4, 4, 4.2)
    + line('M-12,-7.4 C-14.4,-4.6 -14,-1.6 -12.6,0 C-10.8,-1.6 -10.4,-5 -12,-7.4 Z', 0.4, '#ffffff') + line('M4,-8 C7,-11.6 10.4,-11.6 12.6,-10.4 C11,-7.8 7.6,-6.8 4,-8 Z', 0.4, '#ffffff'),
  '뿌리': (() => {
    // 굵은 뿌리에서 갈라진 뿌리들: 검은 굵은 선 위에 흰 선을 얹어 두 줄 테두리로 만든다
    const main = 'M0,-3 C0.6,2 -1,6 0.8,11.2', side = 'M0,-0.6 C-3,2.4 -7,2.6 -10.6,7 M0.2,0.4 C3.4,3 7,3.2 10.4,8 M-0.2,3.6 C-2,6.6 -4.6,7.6 -5.8,10.8 M0.2,5 C1.8,7 4.2,8.2 5.6,10.6';
    return line(side, 2.1) + line(main, 3.6) + line(side, 1.3, 'none', '#ffffff') + line(main, 2.7, 'none', '#ffffff')
      + line('M0,-3 C-2.4,-7.6 -7,-10.8 -11,-9.8 C-9.8,-6 -4.8,-3 0,-3 Z M0,-3 C2.4,-7.6 7,-10.8 11,-9.8 C9.8,-6 4.8,-3 0,-3 Z M0,-3 C-2.6,-6.4 -1.8,-10.4 0,-12 C1.8,-10.4 2.6,-6.4 0,-3 Z', 0.45, '#ffffff');
  })(),
  '고기':
    line('M-12.4,-1.6 C-12.4,-7.6 -5.6,-10 1,-8.8 C8,-7.6 13.4,-4 12.8,1.6 C12.2,8 5,10 -2,9 C-8.6,8 -12.4,4.2 -12.4,-1.6 Z', 0.55, '#ffffff')
    + line('M-9.8,-1.4 C-9.6,-5.8 -4.4,-7.6 0.8,-6.6 C6.6,-5.4 10.8,-2.8 10.2,1.4 C9.6,6 4,7.6 -1.6,6.6 C-7,5.8 -10,2.8 -9.8,-1.4 Z', 0.35, RULE)
    + line('M-6.6,-1.4 C-4.6,-3.6 -2,-2 0.4,-3.6 M-5.2,3 C-2.4,1.4 0,4.2 3,2.8 M3.4,-0.4 C5,-1.6 6.6,-0.6 7.6,0.8', 0.9, 'none', '#ffffff'),
};

function goods(ox: number, oy: number, name: string): Piece {
  return {
    name: `살림 카드 ${name}`, joins: [],
    faces: [{ pts: rect(ox, oy, CARD_W, CARD_H) }],
    art: [
      `<g transform="translate(${n2(ox + CARD_W / 2)} ${n2(oy + 15.6)})">${ICONS[name]}</g>`,
      text(ox + CARD_W / 2, oy + CARD_H - 6, name, { size: 4.4, weight: 700 }),
    ],
  };
}

// ───────────────────────────── 쪽 ─────────────────────────────
/** 1쪽의 배치. 틀의 꼭대기는 부채꼴 아래 가장자리가 올라간 양옆 자리에 끼운다. */
export const AT = (() => {
  const apexY = LEGEND_H + 3 + TAB + 0.5;
  const frameX = FOOT_X + 3;
  return {
    apexX: BODY_W / 2, apexY,
    frame: [frameX, BODY_W - frameX] as const, frameBase: apexY + 76 + FRAME_H,
    cardX: (BODY_W - 5 * CARD_W) / 2, cardY: DRAW_BOTTOM - 2 * CARD_H,
  };
})();

function sheet1(): Plan {
  const pieces: Piece[] = [
    cover(AT.apexX, AT.apexY, '가'),
    frame(AT.frame[0], AT.frameBase, 1),
    frame(AT.frame[1], AT.frameBase, 2),
    ...CARD_ORDER.map((name, i) => goods(AT.cardX + (i % 5) * CARD_W, AT.cardY + Math.floor(i / 5) * CARD_H, name)),
  ];
  return { title: '종이 막집 · 집과 살림', sub: '막집 덮개 1 · 기둥 틀 2 · 살림 카드 10', pieces, art: [], joins: [] };
}

/** 땅 종이에서 첫 칸의 왼쪽 위 */
export const GROUND = { x: (BODY_W - LABEL_W - COLS.length * CELL_W - RIVER_W) / 2 + LABEL_W, y: LEGEND_H + 2 + LABEL_H } as const;
export const TEXT_SIZES = [4, 3.8, 3.6, 3.4, 3.2, 3];

function sheet2(texts: string[]): Plan {
  const { x: gx, y: gy } = GROUND;
  const gw = COLS.length * CELL_W, gh = ROWS * CELL_H;
  const art: string[] = [];
  // 강: 오른쪽 가장자리의 띠. 물가는 물결, 안에는 짧은 물결 몇 줄
  const bank: Pt[] = [];
  for (let i = 0; i <= 60; i++) bank.push([gx + gw + 5 + 2 * Math.sin((i / 60) * Math.PI * 4 + 0.6), gy + (gh * i) / 60]);
  const d = `M${bank.map((p) => `${n2(p[0])},${n2(p[1])}`).join(' L')} L${n2(gx + gw + RIVER_W)},${n2(gy + gh)} L${n2(gx + gw + RIVER_W)},${n2(gy)} Z`;
  art.push(`<path d="${d}" fill="#f0f0f0" stroke="${RULE}" stroke-width="0.4"/>`);
  for (let i = 0; i < 11; i++) {
    const wy = gy + 12 + (i * (gh - 24)) / 10, wx = gx + gw + (i % 2 ? 11 : 14);
    if (Math.abs(wy - (gy + gh / 2)) < 9) continue;
    art.push(line(`M${n2(wx - 3)},${n2(wy)} q1.5,-1.3 3,0 t3,0`, 0.35, 'none', RULE));
  }
  art.push(text(gx + gw + 13.5, gy + gh / 2, '강', { size: 6, weight: 700, fill: INK_DIM }));
  // 칸: 발굴할 때 치는 실처럼 곧은 선
  for (let c = 0; c <= COLS.length; c++) art.push(line(`M${n2(gx + c * CELL_W)},${n2(gy)} L${n2(gx + c * CELL_W)},${n2(gy + gh)}`, 0.35, 'none', RULE));
  for (let r = 0; r <= ROWS; r++) art.push(line(`M${n2(gx)},${n2(gy + r * CELL_H)} L${n2(gx + gw)},${n2(gy + r * CELL_H)}`, 0.35, 'none', RULE));
  COLS.forEach((s, c) => art.push(text(gx + (c + 0.5) * CELL_W, gy - LABEL_H / 2, s, { size: 4.4, weight: 700 })));
  for (let r = 0; r < ROWS; r++) art.push(text(gx - LABEL_W / 2, gy + (r + 0.5) * CELL_H, String(r + 1), { size: 4.4, weight: 700 }));
  // 떠날 때의 차례 (명세의 글)
  const n = texts.length;
  if (n) {
    const top = gy + gh + 3.4, room = DRAW_BOTTOM - top;
    const lead = 19, x0 = gx - LABEL_W, w = (BODY_W - x0 - lead - (n - 1) * 3 - 1) / n;
    art.push(text(x0, top + room / 2, '떠날 때', { size: 4.2, weight: 700, anchor: 'start' }));
    const size = Math.min(...texts.map((s) => fit(s, w - 7, room, TEXT_SIZES).size));
    texts.forEach((s, i) => {
      const x = x0 + lead + i * (w + 3);
      const f = fit(s, w - 7, room, TEXT_SIZES.filter((v) => v <= size));
      art.push(`<circle cx="${n2(x + 2.4)}" cy="${n2(top + room / 2)}" r="2.4" fill="none" stroke="${INK}" stroke-width="0.3"/>`, text(x + 2.4, top + room / 2, String(i + 1), { size: 3.2, weight: 700 }));
      const t0 = top + (room - f.lines.length * f.lineHeight) / 2;
      f.lines.forEach((l, k) => art.push(`<g data-leave-line="${i + 1}">${text(x + 6.4, t0 + f.lineHeight * (k + 0.5), l, { size: f.size, weight: 600, anchor: 'start' })}</g>`));
    });
  }
  return { title: '종이 막집 · 땅', sub: '땅 종이 1 · 오리지 않습니다', pieces: [], art, joins: [] };
}

/** 쪽마다의 설계. 시험이 조각의 변과 자리를 잰다. */
export function plans(texts: string[]): Plan[] {
  return [sheet1(), sheet2(texts)];
}

/** 모듈의 기본 내보내기 (docs/CONTRACT.md 7절) */
export function sheets(texts: string[]): { title: string; sub: string; svg: string }[] {
  return plans(texts).map((p, i) => ({ title: p.title, sub: p.sub, svg: render(p, i + 1) }));
}

// ───────────────────────────── 만드는 법 쪽의 그림 셋 ─────────────────────────────
// 왼쪽: 두 기둥 틀을 맞물려 끼우는 모습 · 가운데: 땅 종이에 세운 막집과 살림 · 오른쪽: 떠난 뒤의 같은 자리.
// 모델 좌표는 땅 종이의 것이다: X 좌우, Y 깊이(0 = 뒤), Z 높이. 빗각 투영으로 그린다.

/** 그림 글의 크기 (SVG 단위). 그림의 폭이 181mm 로 찍힐 때 9pt 아래로 줄지 않게 잡았다. */
export const FIG_TEXT = 12;
const DX = 0.32, DY = 0.36;
/** 그림에 그리는 땅: 칸 넷 × 셋과 강 */
const GW = COLS.length * CELL_W, GR = 3, GD = GR * CELL_H;
/** 막집이 선 자리의 한가운데 (땅의 좌표) */
export const HUT = { x: CELL_W, y: CELL_H } as const;
/** 두 그림에 놓는 카드: 이름과 칸 (열, 줄) */
export const LAID: { name: string; c: number; r: number }[] = [
  { name: '나무 열매', c: 2, r: 0 }, { name: '돌 도구', c: 3, r: 0 },
  { name: '화덕 돌', c: 2, r: 1 }, { name: '숯', c: 3, r: 1 },
  { name: '가죽', c: 0, r: 2 }, { name: '돌조각', c: 2, r: 2 }, { name: '나무 막대', c: 3, r: 2 },
];

interface FigText { x: number; y: number; s: string; size: number; weight: number; dim?: boolean; anchor?: 'start' | 'middle' | 'end' }
export interface Figure { viewBox: [number, number, number, number]; body: string[]; texts: FigText[] }

export function figure(): Figure {
  const body: string[] = [];
  const texts: FigText[] = [];
  const pts = (ps: Pt[]) => ps.map((p) => `${n2(p[0])},${n2(p[1])}`).join(' ');
  const at = (p: Pt) => `${n2(p[0])},${n2(p[1])}`;
  const face = (ps: Pt[], fill: string, w = 0.7) => body.push(`<polygon points="${pts(ps)}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`);
  const say = (x: number, y: number, s: string, o: Partial<FigText> = {}) => texts.push({ x, y, s, size: FIG_TEXT, weight: 700, ...o });

  const groundW = GW + RIVER_W, panelW = groundW + DX * GD;
  const FRAME_W = 2 * FOOT_X, GAP = 16;
  const cap = FIG_TEXT * 1.4;                        // 그림 이름의 y (땅의 앞 가장자리가 y = 0)

  // 왼쪽: 틀 1(위에서 가위집)이 아래에, 틀 2(밑에서 가위집)가 위에서 내려온다
  const fx = FOOT_X, up = FRAME_H + 16;
  face(framePts(fx, 0, 'top'), '#ffffff');
  face(framePts(fx, -up, 'under'), '#e6e6e6');
  body.push(line(`M${n2(fx + 17)},${n2(-FRAME_H - 19)} L${n2(fx + 17)},${n2(-FRAME_H - 5)}`, 1.1));
  body.push(`<polygon points="${pts([[fx + 17, -FRAME_H], [fx + 14, -FRAME_H - 5.4], [fx + 20, -FRAME_H - 5.4]])}" fill="${INK}"/>`);
  say(fx - 27, -13, '1'); say(fx - 27, -up - 13, '2');
  say(fx, cap, '기둥 틀 끼우기');

  // 가운데와 오른쪽: 땅
  for (const k of [0, 1]) {
    const ox = FRAME_W + GAP + k * (panelW + GAP);
    const P = (X: number, Y: number, Z = 0): Pt => [ox + X + DX * (GD - Y), -Z - DY * (GD - Y)];
    face([P(0, 0), P(groundW, 0), P(groundW, GD), P(0, GD)], '#ffffff', 0.6);
    body.push(`<polygon points="${pts([P(GW + 5, 0), P(groundW, 0), P(groundW, GD), P(GW + 5, GD)])}" fill="#ececec" stroke="${RULE}" stroke-width="0.4"/>`);
    for (let c = 1; c <= COLS.length; c++) body.push(line(`M${at(P(c * CELL_W, 0))} L${at(P(c * CELL_W, GD))}`, 0.4, 'none', RULE));
    for (let r = 1; r < GR; r++) body.push(line(`M${at(P(0, r * CELL_H))} L${at(P(GW, r * CELL_H))}`, 0.4, 'none', RULE));
    for (const g of LAID) {
      if (k === 1 && !STAYS.includes(g.name)) continue;
      const x0 = g.c * CELL_W + (CELL_W - CARD_W) / 2, y0 = g.r * CELL_H + (CELL_H - CARD_H) / 2;
      face([P(x0, y0), P(x0 + CARD_W, y0), P(x0 + CARD_W, y0 + CARD_H), P(x0, y0 + CARD_H)], '#ffffff', 0.5);
      // 카드 그림을 땅에 눕힌다: (x, y) → 투영
      const o = P(x0 + CARD_W / 2, y0 + CARD_H / 2);
      body.push(`<g transform="matrix(1 0 ${-DX} ${DY} ${n2(o[0])} ${n2(o[1])})">${ICONS[g.name]}</g>`);
    }
    const h = S / 2, { x: hx, y: hy } = HUT;
    if (k === 0) {
      const top = P(hx, hy, H), bl = P(hx - h, hy + h), br = P(hx + h, hy + h), rr = P(hx + h, hy - h);
      face([top, br, rr], '#cfcfcf'); face([top, bl, br], '#f4f4f4');
      // 앞면의 점: 밑변에서 along 만큼 가고, 면을 따라 d 만큼 올라간 곳
      const wall = (along: number, d: number): Pt => {
        const t = d / SLANT;
        return [bl[0] + along + (top[0] - (bl[0] + br[0]) / 2) * t, bl[1] + (top[1] - bl[1]) * t];
      };
      face([wall((S - DOOR.w) / 2, 0), wall((S - DOOR.top) / 2, DOOR.h), wall((S + DOOR.top) / 2, DOOR.h), wall((S + DOOR.w) / 2, 0)], INK_DIM, 0.6);
      say(ox + groundW / 2, cap, '머무는 동안');
      say(ox + groundW / 2, cap + FIG_TEXT * 1.3, '집의 생김새는 여러 짐작 가운데 하나', { weight: 500, dim: true });
    } else {
      // 기둥이 닿았던 네 곳: 연필 동그라미
      const m = (FOOT_X - FOOT_W / 2) / Math.SQRT2;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const c = P(hx + sx * m, hy + sy * m);
        body.push(`<ellipse cx="${n2(c[0])}" cy="${n2(c[1])}" rx="8" ry="3.6" fill="none" stroke="${INK}" stroke-width="1.1"/>`);
      }
      say(ox + groundW / 2, cap, '떠난 뒤');
      say(ox + groundW / 2, cap + FIG_TEXT * 1.3, '기둥이 닿았던 네 곳에 동그라미', { weight: 500, dim: true });
    }
  }
  const right = FRAME_W + 2 * (GAP + panelW), topY = -up - FRAME_H, bottomY = cap + FIG_TEXT * 2.1;
  return { viewBox: [-2, topY - 3, right + 4, bottomY - topY + 3], body, texts };
}

/** 만드는 법 쪽의 그림 SVG (7절의 선택 내보내기 preview) */
export function preview(): string {
  const f = figure();
  const aria = '왼쪽 그림: 기둥 틀 2를 기둥 틀 1 위에서 내려 가위집끼리 맞물려 끼운다. 가운데 그림: 칸이 그려진 땅 종이에 고깔 모양 막집이 서 있고 살림 카드 일곱 장이 놓여 있다. 집의 생김새는 여러 짐작 가운데 하나다. 오른쪽 그림: 집을 거둔 같은 자리에 동그라미 네 개와 돌 도구, 화덕 돌, 숯, 돌조각 카드만 남아 있다.';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f.viewBox.map(n2).join(' ')}" role="img" aria-label="${aria}" style="display:block;width:100%;height:100%"><g font-family="${FONT_FAMILY}">${f.body.join('')}${f.texts.map((t) => text(t.x, t.y, t.s, { size: t.size, weight: t.weight, anchor: t.anchor, fill: t.dim ? INK_DIM : INK })).join('')}</g></svg>`;
}

export default { sheets, preview };
