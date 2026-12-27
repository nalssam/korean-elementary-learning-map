// 종이 막집 전개도(generators/papercraft/modules/makjip-camp.ts)가 실제 크기 A4 에서 조립되는지 도면의 값으로 잰다.
// 브라우저 없이 돈다. 접고 끼운 뒤의 크기는 전개도에 찍힌 점에서 다시 계산한다 (모듈의 상수를 믿지 않는다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xmlText } from '#lib/content.ts';
import mod, * as camp from '../../generators/papercraft/modules/makjip-camp.ts';
import { analyse, bbox, BODY_W, DRAW_BOTTOM, LEGEND_H, len, MIN_TEXT, RULE, SVG_OPEN, textWidth, type Piece, type Pt, type Seg } from '../../generators/papercraft/net.ts';

/** 명세의 texts 와 같은 '떠날 때' 세 문장 */
const TEXTS = ['덮개를 벗깁니다.', '기둥 틀의 발이 닿은 네 곳에 연필로 동그라미를 그립니다.', '막집과 사라질 카드를 봉투에 넣습니다.'];
const CASES: Record<string, string[]> = {
  '글 없음': [],
  '글 하나': ['막집을 거둡니다.'],
  '명세의 세 문장': TEXTS,
  '긴 글 셋': TEXTS.map((t) => `${t} 모둠이 함께 소리 내어 읽습니다.`),
};
/** 가장 얇아도 되는 너비 (mm). 이보다 좁으면 오리다가 찢어지고 접힌다. */
const THIN = 8;
const EPS = 0.02;
const near = (a: number, b: number, e = EPS) => Math.abs(a - b) < e;
const key = (p: Pt) => `${Math.round(p[0] * 100) / 100},${Math.round(p[1] * 100) / 100}`;
const segKey = (s: Seg) => [key(s[0]), key(s[1])].sort().join('|');
const all = (texts = TEXTS) => camp.plans(texts).flatMap((p) => p.pieces);
const piece = (name: string): Piece => all().find((p) => p.name === name)!;
const edges = (pts: readonly Pt[]): Seg[] => pts.map((p, i) => [p, pts[(i + 1) % pts.length]] as Seg);
/** 점 p 에서 선분 s 까지의 거리 */
function toSeg(p: Pt, [a, b]: Seg): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function within(p: Pt, pts: readonly Pt[]): boolean {
  let inside = false;
  for (const [a, b] of edges(pts)) if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  return inside;
}

test('모듈의 꼴: 기본 내보내기 sheets() 가 계약(7절)의 SVG 뿌리로 두 쪽을 내놓는다', () => {
  const out = mod.sheets(TEXTS);
  assert.equal(out.length, 2, '명세의 pages 는 도안 2쪽 + 만드는 법 1쪽 = 3 이다');
  for (const s of out) {
    assert.ok(s.svg.startsWith(SVG_OPEN) && s.svg.endsWith('</svg>'), 'SVG 뿌리가 계약의 꼴과 다릅니다');
    assert.ok(s.title.length > 0 && s.title.length <= 24, `머리 제목이 깁니다: ${s.title}`);
    assert.ok(s.sub.length <= 40, `머리 부제가 깁니다: ${s.sub}`);
    assert.doesNotMatch(s.svg, /<script|foreignObject|\son[a-z]+=|https?:\/\/(?!www\.w3\.org)|NaN|undefined/, '그림 검사(11절)에 걸리는 것이 있습니다');
  }
  assert.match(mod.preview(), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox=/);
  assert.doesNotMatch(mod.preview(), /NaN|undefined/);
});

test('명세의 글은 xmlText() 를 거쳐 땅 종이에 들어가고, 줄을 이으면 원래 글이다', () => {
  const svg = mod.sheets(['<i>&'])[1].svg;
  assert.ok(!svg.includes('<i>') && svg.includes(xmlText('<i>&')));
  for (const [label, texts] of Object.entries(CASES)) {
    const s = mod.sheets(texts)[1].svg;
    texts.forEach((t, i) => {
      const lines = [...s.matchAll(new RegExp(`data-leave-line="${i + 1}"><text [^>]*>([^<]*)<`, 'g'))].map((m) => m[1]);
      assert.equal(lines.join(' '), t, `${label}: ${i + 1}번째 문장`);
    });
    // 줄은 제 자리의 폭과 본문을 넘지 않는다
    for (const m of s.matchAll(/data-leave-line="\d+"><text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]*)</g)) {
      assert.ok(Number(m[1]) + textWidth(m[4], Number(m[3])) <= BODY_W, `${label}: "${m[4]}" 가 본문 밖으로 나갑니다`);
      assert.ok(Number(m[2]) <= DRAW_BOTTOM, `${label}: "${m[4]}" 가 바닥글 앞의 틈으로 나갑니다`);
    }
  }
});

test('조각 목록: 막집 덮개 1 · 기둥 틀 2 · 살림 카드 10 이고, 조각마다 굵은 이름이 찍혀 있다', () => {
  const [one, two] = mod.sheets(TEXTS);
  assert.equal(one.sub, '막집 덮개 1 · 기둥 틀 2 · 살림 카드 10');
  assert.equal(two.sub, '땅 종이 1 · 오리지 않습니다');
  assert.equal(camp.plans(TEXTS)[1].pieces.length, 0, '땅 종이에는 오릴 조각이 없습니다');
  const names = all().map((p) => p.name);
  assert.equal(names.length, 13);
  for (const p of all()) {
    const shown = p.name.replace(/^살림 카드 /, '');
    assert.ok(p.art.some((a) => new RegExp(`font-weight="700"[^>]*>${shown}</text>`).test(a)), `"${shown}" 가 조각 위에 굵게 찍히지 않았습니다`);
  }
  // 남는 것과 사라지는 것이 다섯씩이고, 카드에는 어느 쪽인지 적지 않는다
  assert.deepEqual([...camp.CARD_ORDER].sort(), [...camp.STAYS, ...camp.ROTS].sort());
  assert.equal(camp.STAYS.length, camp.ROTS.length);
  for (const row of [camp.CARD_ORDER.slice(0, 5), camp.CARD_ORDER.slice(5)]) {
    const n = row.filter((c) => camp.STAYS.includes(c)).length;
    assert.ok(n >= 2 && n <= 3, '한 줄에 남는 것만 몰려 있으면 카드 자리로 답을 알 수 있습니다');
  }
  assert.doesNotMatch(one.svg + two.svg, /남는다|남는 것|썩는|삭는/);
});

test('조각마다: 탭의 경첩은 접는 선 하나뿐이고, 자르는 선은 한 줄로 이어진다', () => {
  for (const plan of camp.plans(TEXTS)) {
    for (const p of plan.pieces) assert.deepEqual(analyse(p).problems, [], p.name);
  }
  const svg = mod.sheets(TEXTS)[0].svg;
  const cuts = [...svg.matchAll(/<path d="([^"]+)" fill="none" stroke="#1a1a1a" stroke-width="0.5" stroke-linejoin="round"\/>/g)];
  assert.equal(cuts.length, all().length);
  for (const c of cuts) assert.equal(c[1].match(/M/g)!.length, 1, '자르는 선이 두 줄로 끊겼습니다');
  assert.equal([...svg.matchAll(/stroke-dasharray="2 1.4"/g)].length, 4 + 1, '접는 선은 덮개의 넷(탭 하나 포함)과 선 안내 하나입니다');
});

test('막집 덮개: 네 세모의 옆 모서리와 밑변이 저마다 같고, 탭을 붙이면 반듯한 네모뿔이 된다', () => {
  const p = piece('막집 덮개');
  const { cut, fold } = analyse(p);
  const cutKeys = new Set(cut.map(segKey)), foldKeys = new Set(fold.map(segKey));
  const [j] = p.joins;
  assert.equal(p.joins.length, 1, '풀칠은 한 곳뿐입니다');
  assert.ok(foldKeys.has(segKey(j.a)), '탭의 경첩이 접는 선이 아닙니다');
  assert.ok(cutKeys.has(segKey(j.b)), '붙일 자리가 덮개의 바깥 변이 아닙니다');
  assert.ok(near(len(j.a), len(j.b)));
  assert.ok(j.depth! >= THIN && j.depth! < j.room!, `탭 깊이 ${j.depth}mm`);
  // 꼭대기와 밑의 다섯 점을 전개도에서 읽는다
  const apex = p.faces[0].pts[0];
  const rim = [p.faces[0].pts[1], p.faces[1].pts[1], p.faces[2].pts[1], p.faces[3].pts[1], p.faces[3].pts[2]];
  const side = rim.map((q) => len([apex, q]));
  const base = rim.slice(1).map((q, i) => len([rim[i], q]));
  for (const s of side) assert.ok(near(s, side[0]), `옆 모서리의 길이가 다릅니다: ${side}`);
  for (const b of base) assert.ok(near(b, base[0]), `밑변의 길이가 다릅니다: ${base}`);
  // 네모뿔의 높이: 옆 모서리 e, 밑변 b 이면 √(e² − b²/2). 펼친 각의 합은 360° 보다 작아야 솟는다.
  const h = Math.sqrt(side[0] ** 2 - base[0] ** 2 / 2);
  assert.ok(near(base[0], camp.S) && near(h, camp.H), `접은 크기가 밑변 ${base[0].toFixed(1)}, 높이 ${h.toFixed(1)}mm 입니다`);
  // 카드 한 장보다 크고 땅 종이의 네 칸(2 × 2) 안에 선다
  assert.ok(base[0] > camp.CARD_W && base[0] <= 2 * camp.CELL_W && base[0] <= 2 * camp.CELL_H);
});

test('문: 덮개의 한 면 가운데에 뚫리고, 문 양옆과 위에 8mm 넘게 남는다', () => {
  const p = piece('막집 덮개');
  const f = p.faces[2].pts, [apex, l, a, b, c, d, r] = f;
  assert.equal(f.length, 7);
  assert.ok(near(len([l, a]), len([d, r])), '문이 가운데에 있지 않습니다');
  assert.ok(len([l, a]) >= THIN, `문 옆이 ${len([l, a]).toFixed(1)}mm 만 남습니다`);
  assert.ok(near(len([a, d]), camp.DOOR.w));
  for (const q of [b, c]) for (const s of [[apex, l], [apex, r]] as Seg[]) assert.ok(toSeg(q, s) >= THIN, `문 위 모서리가 접는 선에서 ${toSeg(q, s).toFixed(1)}mm 떨어져 있습니다`);
});

test('기둥 틀: 두 틀이 가위집을 빼면 똑같고, 가위집은 종이 두 겹보다 넓으며 맞물리면 끝까지 들어간다', () => {
  const t1 = piece('기둥 틀 1'), t2 = piece('기둥 틀 2');
  const local = (p: Piece): Pt[] => { const [x0, , x1, y1] = bbox(p); return p.faces[0].pts.map((q): Pt => [q[0] - (x0 + x1) / 2, y1 - q[1]]); };
  const [a, b] = [local(t1), local(t2)];
  const height = (pts: Pt[]) => Math.max(...pts.map((q) => q[1]));
  assert.ok(near(height(a), height(b)));
  // 가위집의 옆면: 가운데(x = 0)에서 아주 가까운 곧은 변
  const slit = (pts: Pt[]) => edges(pts).filter(([p, q]) => Math.abs(p[0]) < 1 && near(p[0], q[0]) && Math.abs(p[1] - q[1]) > 5);
  const [sa, sb] = [slit(a), slit(b)];
  assert.ok(sa.length === 2 && sb.length === 2, '가위집은 틀마다 하나입니다');
  for (const s of [sa, sb]) {
    const w = Math.abs(s[0][0][0] - s[1][0][0]);
    assert.ok(w >= 2 * camp.CARD_T && w <= 1, `가위집의 너비가 ${w.toFixed(2)}mm 입니다`);
  }
  const span = (s: Seg[]) => [Math.min(...s.flat().map((q) => q[1])), Math.max(...s.flat().map((q) => q[1]))];
  const [a0, a1] = span(sa), [b0, b1] = span(sb);
  assert.ok(near(a1, height(a)), '틀 1 의 가위집은 맨 위에서 냅니다');
  const crotch = Math.max(...a.filter((q) => near(q[0], 0)).map((q) => q[1]));
  assert.ok(near(b0, crotch, 0.5), '틀 2 의 가위집은 다리 사이에서 냅니다');
  // 끼우면 틀 1 은 b1 위가, 틀 2 는 a0 아래가 서로를 문다: 두 발이 모두 바닥에 닿으려면 a0 ≤ b1
  assert.ok(a0 <= b1 && b1 - a0 <= 2, `가위집이 ${(b1 - a0).toFixed(2)}mm 겹칩니다 (0~2mm 여야 발 넷이 바닥에 닿습니다)`);
  assert.ok(a0 - crotch >= THIN && height(b) - b1 >= THIN, '가위집 끝에 남는 종이가 너무 얇습니다');
});

test('기둥 틀: 어디도 8mm 보다 얇지 않고, 덮개 안에 부딪치지 않고 들어간다', () => {
  for (const no of [1, 2]) {
    const pts = piece(`기둥 틀 ${no}`).faces[0].pts;
    const [x0, , x1, y1] = bbox(piece(`기둥 틀 ${no}`));
    const cx = (x0 + x1) / 2;
    const q = pts.map((p): Pt => [p[0] - cx, y1 - p[1]]);
    // 발의 너비, 맨 위의 반쪽, 다리의 두께 (안쪽 변의 점에서 바깥 변까지)
    const floor = q.filter((p) => near(p[1], 0)).map((p) => p[0]).sort((m, n) => m - n);
    assert.equal(floor.length, 4);
    const foot = floor[1] - floor[0];
    assert.ok(foot >= THIN);
    const top = q.filter((p) => near(p[1], camp.FRAME_H)).map((p) => p[0]);
    assert.ok(Math.max(...top) - camp.SLIT_W / 2 >= THIN, '맨 위 가위집 옆이 너무 좁습니다');
    const outer: Seg = [[floor[0], 0], [-Math.max(...top), camp.FRAME_H]];
    for (let k = 0; k <= 20; k++) {
      const p: Pt = [floor[1] * (1 - k / 20), (camp.CROTCH * k) / 20];
      assert.ok(toSeg(p, outer) >= THIN, `틀 ${no} 의 다리가 ${toSeg(p, outer).toFixed(1)}mm 입니다`);
    }
    // 덮개의 마주 보는 모서리 밑 (대각선의 반 × (1 − z/H)) 안에 든다
    for (const p of q) {
      const room = (camp.S / Math.SQRT2) * (1 - p[1] / camp.H);
      assert.ok(Math.abs(p[0]) <= room - 1 + EPS, `틀 ${no}: 높이 ${p[1].toFixed(1)}mm 에서 덮개에 걸립니다`);
    }
  }
});

test('살림 카드: 열 장이 같은 크기이고 땅 종이의 한 칸에 들어가며, 그림과 이름이 카드 안에 있다', () => {
  const cards = all().filter((p) => p.name.startsWith('살림 카드'));
  assert.equal(cards.length, 10);
  for (const c of cards) {
    const [x0, y0, x1, y1] = bbox(c);
    assert.ok(near(x1 - x0, camp.CARD_W) && near(y1 - y0, camp.CARD_H));
    const name = c.name.replace('살림 카드 ', '');
    assert.ok(textWidth(name, 4.4) <= camp.CARD_W - 4);
    assert.ok(camp.ICONS[name], `${name}: 그림이 없습니다`);
  }
  assert.ok(camp.CARD_W <= camp.CELL_W - 2 && camp.CARD_H <= camp.CELL_H - 2, '카드가 한 칸에 들어가지 않습니다');
  // 집이 네 칸을 쓰고도 고른 카드 일곱 장을 놓을 칸이 남는다
  assert.ok(camp.COLS.length * camp.ROWS - 4 >= 7 + 4);
  assert.equal(camp.HEARTH.length, 7);
});

test('조각은 본문 안에, 선 안내 아래와 바닥글 앞의 틈 위에 있고 서로 겹치지 않는다', () => {
  const pieces = all();
  for (const p of pieces) {
    const [x0, y0, x1, y1] = bbox(p);
    assert.ok(x0 >= 0.5 && y0 >= LEGEND_H + 1 && x1 <= BODY_W - 0.5 && y1 <= DRAW_BOTTOM + 1e-6, `${p.name}: ${[x0, y0, x1, y1].map((v) => v.toFixed(1))}`);
  }
  const cut = (p: Piece): Seg[] => analyse(p).cut;
  for (let i = 0; i < pieces.length; i++) for (let k = i + 1; k < pieces.length; k++) {
    const [p, q] = [pieces[i], pieces[k]];
    if (p.name.startsWith('살림 카드') && q.name.startsWith('살림 카드')) {
      // 카드끼리는 자르는 선을 함께 쓴다 (가위질이 반으로 준다). 넓이가 겹치지만 않으면 된다.
      const [a, b] = [bbox(p), bbox(q)];
      assert.ok(a[2] <= b[0] + EPS || b[2] <= a[0] + EPS || a[3] <= b[1] + EPS || b[3] <= a[1] + EPS, `${p.name} 와 ${q.name} 가 겹칩니다`);
      continue;
    }
    // 나머지는 자르는 선끼리 2mm 이상 떨어져 있고, 한 조각이 다른 조각 안에 들어 있지 않다
    let gap = Infinity;
    for (const s of cut(p)) for (const t of cut(q)) {
      for (const v of s) gap = Math.min(gap, toSeg(v, t));
      for (const v of t) gap = Math.min(gap, toSeg(v, s));
    }
    assert.ok(gap >= 2, `${p.name} 와 ${q.name} 사이가 ${gap.toFixed(1)}mm 입니다`);
    for (const f of p.faces) for (const v of q.faces[0].pts) assert.ok(!within(v, f.pts), `${q.name} 가 ${p.name} 위에 놓였습니다`);
  }
});

test('땅 종이: 칸 스무 개와 이름(ㄱ~ㄹ, 1~5)과 강이 본문 안에 있고, 덮개는 네 칸 안에 선다', () => {
  const { x, y } = camp.GROUND;
  assert.ok(x - camp.LABEL_W >= 0 && x + camp.COLS.length * camp.CELL_W + camp.RIVER_W <= BODY_W);
  assert.ok(y - camp.LABEL_H >= LEGEND_H && y + camp.ROWS * camp.CELL_H <= DRAW_BOTTOM - 10, '아래에 문장이 들어갈 자리가 있어야 합니다');
  const svg = mod.sheets(TEXTS)[1].svg;
  for (const s of [...camp.COLS, '1', '5', '강', '떠날 때']) assert.ok(svg.includes(`>${s}</text>`), `"${s}" 가 없습니다`);
  assert.ok(!mod.sheets([])[1].svg.includes('떠날 때'), '글이 없으면 제목도 찍지 않습니다');
});

test('조립 표시: 글자 하나가 탭에 진하게 한 번, 붙일 자리에 옅게 한 번 찍힌다', () => {
  const svg = mod.sheets(TEXTS)[0].svg;
  const marks = [...svg.matchAll(/<g data-mark="([^"]+)" data-mark-role="(tab|target)">(.*?)<\/g>/g)];
  assert.deepEqual(marks.map((m) => [m[1], m[2]]).sort(), [['가', 'tab'], ['가', 'target']]);
  assert.ok(marks.find((m) => m[2] === 'target')![3].includes(`fill="${RULE}"`));
});

test('도안의 글: 모두 8pt(2.83mm) 이상이고 고정 굵기 Pretendard 로 찍는다', () => {
  for (const [label, texts] of Object.entries(CASES)) for (const s of mod.sheets(texts)) {
    for (const m of s.svg.matchAll(/<text [^>]*font-size="([\d.]+)"[^>]*>([^<]*)</g)) assert.ok(Number(m[1]) >= MIN_TEXT, `${label}: "${m[2]}" 가 ${m[1]}mm 입니다`);
  }
  for (const svg of [...mod.sheets(TEXTS).map((s) => s.svg), mod.preview()]) {
    for (const m of svg.matchAll(/font-family="([^"]+)"/g)) assert.match(m[1], /^Pretendard(?! Variable)/);
  }
});

test('만드는 법의 그림: 머무는 동안에는 집과 카드 일곱 장, 떠난 뒤에는 남는 카드와 동그라미 넷만 있다', () => {
  const f = camp.figure(), svg = mod.preview();
  assert.equal(camp.LAID.length, 7, '아이들이 고르는 장수와 같아야 합니다');
  const stay = camp.LAID.filter((g) => camp.STAYS.includes(g.name)).length;
  assert.ok(stay >= 3 && stay < 7);
  assert.equal([...svg.matchAll(/<g transform="matrix\(/g)].length, 7 + stay);
  assert.equal([...svg.matchAll(/rx="8" ry="3.6"/g)].length, 4, '동그라미는 기둥이 닿았던 네 곳입니다');
  // 카드끼리 한 칸에 겹치지 않고, 집이 선 네 칸(ㄱ1~ㄴ2)을 비킨다
  const cells = camp.LAID.map((g) => `${g.c},${g.r}`);
  assert.equal(new Set(cells).size, cells.length);
  for (const g of camp.LAID) assert.ok(g.c >= 2 || g.r >= 2, `${g.name} 카드가 집 밑에 깔렸습니다`);
  // 생김새가 짐작이라는 말을 그림에 적는다
  const texts = f.texts.map((t) => t.s);
  assert.ok(texts.includes('집의 생김새는 여러 짐작 가운데 하나'));
  assert.doesNotMatch(texts.join(' ') + svg.match(/aria-label="([^"]*)"/)![1], /움집|원시인|풀로 엮은/);
  // 글이 그림 안에 있고 서로 겹치지 않는다. 폭 181.4mm 로 찍힐 때 9pt(3.17mm) 이상이다.
  const [vx, vy, vw, vh] = f.viewBox;
  const boxes = f.texts.map((t) => { const w = textWidth(t.s, t.size); return { s: t.s, b: [t.x - w / 2, t.y - t.size * 0.6, t.x + w / 2, t.y + t.size * 0.6] }; });
  for (const { s, b } of boxes) assert.ok(b[0] >= vx && b[1] >= vy && b[2] <= vx + vw && b[3] <= vy + vh, `"${s}" 가 그림 밖으로 나갑니다`);
  for (let i = 0; i < boxes.length; i++) for (let k = i + 1; k < boxes.length; k++) {
    const a = boxes[i].b, b = boxes[k].b;
    assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], `"${boxes[i].s}" 와 "${boxes[k].s}" 가 겹칩니다`);
  }
  assert.ok((camp.FIG_TEXT * 181.4) / vw >= 3.17, `글이 ${((camp.FIG_TEXT * 181.4) / vw).toFixed(2)}mm 로 찍힙니다`);
});
