// 사진 팻말과 지도판(generators/papercraft/modules/photo-signs.ts)이 실제 크기 A4 에서 맞게 이어지고 세워지는지 도면의 값으로 잰다.
// 브라우저 없이 돈다. 지도의 자리는 널리 알려진 곳의 위도·경도를 넣어 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xmlText } from '#lib/content.ts';
import { DOKDO, LAND, LINE, NORTH, areaIn, linesIn, place, type LonLat } from '../../generators/maps/korea.ts';
import mod, * as signs from '../../generators/papercraft/modules/photo-signs.ts';
import { analyse, bbox, BODY_W, DRAW_BOTTOM, MIN_TEXT, SVG_OPEN, type Picture } from '../../generators/papercraft/net.ts';

const PICS: Picture[] = signs.LETTERS.map((l, i) => ({ src: `/media/p${i}.jpg`, alt: `${l} 사진`, credit: `사진: 만든 이 ${i} · CC BY-SA 4.0` }));
const PLACES: Record<string, LonLat> = {
  '설악산 울산바위': [128.474, 38.193], '안동 하회마을': [128.518, 36.539], 교동도: [126.25, 37.8], '고창 갯벌': [126.52, 35.55],
  정동진: [129.034, 37.69], 통영: [128.42, 34.8], 성산일출봉: [126.942, 33.458], 독도: DOKDO,
};
const nums = (d: string) => [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);

test('모듈의 꼴: 지도판 두 쪽과 팻말 두 쪽을 계약(7절)의 SVG 뿌리로 내놓는다', () => {
  const out = mod.sheets([], PICS);
  assert.equal(out.length, 4, '명세의 pages 는 도안 4쪽 + 만드는 법 1쪽 = 5 이다');
  for (const s of [...out, ...mod.sheets([])]) {
    assert.ok(s.svg.startsWith(SVG_OPEN) && s.svg.endsWith('</svg>'), 'SVG 뿌리가 계약의 꼴과 다릅니다');
    assert.ok(s.title.length <= 24 && s.sub.length <= 40, `머리 글이 깁니다: ${s.title} / ${s.sub}`);
    assert.doesNotMatch(s.svg, /<script|foreignObject|\son[a-z]+=|https?:\/\/(?!www\.w3\.org)|NaN|undefined|clip-path/, '그림 검사에 걸리거나 가려서 숨긴 것이 있습니다');
  }
  assert.doesNotMatch(mod.preview(), /NaN|undefined/);
});

test('사진마다 출처가 같은 팻말에 찍히고, 이름 자리는 비어 있다 (오려 나눈 뒤에도 출처가 떨어지지 않고, 답이 먼저 보이지 않는다)', () => {
  const pieces = signs.signPlans(PICS).flatMap((p) => p.pieces);
  assert.equal(pieces.length, signs.LETTERS.length + signs.BLANKS);
  signs.LETTERS.forEach((l, i) => {
    const art = pieces[i].art.join('');
    assert.equal((art.match(/<image /g) ?? []).length, 1);
    assert.ok(art.includes(`href="/media/p${i}.jpg"`) && art.includes(`만든 이 ${i}`) && art.includes('진짜 이름'), `${l}: 사진과 출처와 이름 줄이 한 조각에 있어야 합니다`);
    assert.equal((art.match(new RegExp(`>${l}<`, 'g')) ?? []).length, 2, `${l}: 기호는 앞에 작게, 뒤에 크게 한 번씩`);
  });
  for (const p of pieces.slice(signs.LETTERS.length)) assert.doesNotMatch(p.art.join(''), /<image /);
});

test('그림의 글(대체 글과 출처)은 xmlText() 를 거친다', () => {
  const bad = '<i>&"';
  const svg = mod.sheets([], [{ src: '/a.jpg', alt: bad, credit: bad }]).map((s) => s.svg).join('');
  assert.ok(!svg.includes('<i>') && svg.includes(xmlText('<i>&')));
});

test('출처가 바닥의 두 줄을 넘으면 만들지 않고 멈춘다', () => {
  assert.throws(() => mod.sheets([], [{ ...PICS[0], credit: '아주 긴 이름을 가진 사진 모음 기관의 이름 '.repeat(5) }]), /출처가 바닥의 두 줄/);
});

test('팻말은 세모기둥으로 서고, 쪽 안에 서로 겹치지 않게 놓인다', () => {
  assert.ok(signs.FACE * 2 > signs.BASE && signs.BASE >= 18, '앞뒤가 만나 세모가 되고, 바닥이 넘어지지 않을 만큼 넓어야 합니다');
  for (const plan of signs.signPlans(PICS)) {
    const boxes = plan.pieces.map((p) => { assert.deepEqual(analyse(p).problems, []); const [x0, y0, x1, y1] = bbox(p); return { x0, y0, x1, y1 }; });
    boxes.forEach((b, i) => {
      assert.ok(b.x0 >= 0 && b.x1 <= BODY_W && b.y1 <= DRAW_BOTTOM, `${plan.pieces[i].name} 이 쪽 밖으로 나갑니다`);
      for (const c of boxes.slice(i + 1)) assert.ok(b.x1 <= c.x0 || c.x1 <= b.x0 || b.y1 <= c.y0 || c.y1 <= b.y0, '팻말이 겹칩니다');
    });
  }
  const sizes = mod.sheets([], PICS).flatMap((s) => [...s.svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1])));
  assert.ok(Math.min(...sizes) >= MIN_TEXT - 1e-9, `가장 작은 글자 ${Math.min(...sizes)}mm`);
});

test('세로 한 줄이 한 사람 몫이다: 이웃한 두 기호가 같은 줄에 위아래로 놓인다 (가·나, 다·라, 마·바, 사·아)', () => {
  const all = signs.signPlans(PICS).flatMap((p) => p.pieces).map(bbox);
  for (let i = 0; i < signs.LETTERS.length; i += 2) assert.ok(all[i][0] === all[i + 1][0] && all[i][3] < all[i + 1][1], `${signs.LETTERS[i]}·${signs.LETTERS[i + 1]}`);
  for (const [a, b] of [[0, 2], [2, 4]]) assert.ok(all[b][0] - all[a][2] >= 3, '줄 사이에 미리 자를 틈이 있어야 합니다');
});

test('지도판: 여덟 곳이 판 안에 있고, 이음새와 풀칠 자리를 비켜 간다', () => {
  for (const [name, p] of Object.entries(PLACES)) {
    const [x, y] = place(signs.VIEW, p);
    assert.ok(x > 5 && x < signs.MAP_W - 5 && y > 5 && y < signs.MAP_H - 5, `${name} 이 판 밖입니다`);
    assert.ok(Math.abs(y - signs.SEAM) > 4, `${name} 이 이음새에 걸립니다 (${(y - signs.SEAM).toFixed(1)}mm)`);
  }
  // 위쪽 판에 풀칠 자리를 더한 높이와 아래쪽 판의 높이가 종이의 폭(190mm)에 든다
  assert.ok(signs.SEAM + signs.GLUE <= BODY_W && signs.MAP_H - signs.SEAM <= BODY_W);
  // 축척 막대 100km = 서울에서 대전(140km)까지의 거리보다 짧고, 위도 1도(111km)보다 짧다
  const deg = place(signs.VIEW, [127, 36])[1] - place(signs.VIEW, [127, 37])[1];
  assert.ok(Math.abs(signs.BAR - (deg * 100) / 111) < 0.01);
});

test('지도 자료: 북쪽에서 남쪽으로 y 가 커지고, 땅은 섬까지 따로 닫힌 고리다', () => {
  const at = (p: LonLat) => place(signs.VIEW, p);
  assert.ok(at([128, 42])[1] < at([128, 34])[1] && at([125, 37])[0] < at([130, 37])[0]);
  assert.ok(LAND.length > 20 && LAND.every((r) => r.length >= 3));
  // 본토 고리 안에 서울이 들고 독도는 들지 않는다
  const within = ([x, y]: LonLat, r: readonly LonLat[]) => r.reduce((on, a, i) => {
    const b = r[(i + 1) % r.length];
    return (a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0] ? !on : on;
  }, false);
  assert.ok(within([126.98, 37.57], LAND[0]) && !within(DOKDO, LAND[0]));
});

test('자르기: 네모 밖의 점이 남지 않고, 이어 붙이면 이음새의 바닷가가 만난다', () => {
  const top = { x0: 0, y0: 0, x1: signs.MAP_W, y1: signs.SEAM }, low = { ...top, y0: signs.SEAM, y1: signs.MAP_H };
  for (const b of [top, low]) {
    for (const d of [areaIn(signs.VIEW, LAND, b), areaIn(signs.VIEW, [NORTH], b), linesIn(signs.VIEW, LAND, b), linesIn(signs.VIEW, [LINE], b, false)]) {
      for (const [x, y] of nums(d)) assert.ok(x >= b.x0 - 0.01 && x <= b.x1 + 0.01 && y >= b.y0 - 0.01 && y <= b.y1 + 0.01, `네모 밖의 점 ${x},${y}`);
    }
  }
  const cross = (b: typeof top) => nums(linesIn(signs.VIEW, LAND, b)).filter(([, y]) => Math.abs(y - signs.SEAM) < 0.011).map(([x]) => x).sort((a, c) => a - c);
  const a = cross(top), c = cross(low);
  assert.ok(a.length >= 2, '이음새를 지나는 바닷가가 있어야 합니다');
  assert.equal(a.length, c.length);
  a.forEach((x, i) => assert.ok(Math.abs(x - c[i]) < 0.02, `이음새에서 ${x} 와 ${c[i]} 가 어긋납니다`));
});
