// 그림을 보고 답하는 퀴즈 문항 (quiz.items[].media): 휴대폰에서는 물음과 보기 사이, 넓은 화면과 눕힌 휴대폰에서는 보기의 왼쪽. 출처를 함께 찍는다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import * as c from '#lib/content.ts';
import { noChromium } from '../contract/helpers.ts';
import { CARE, PICS, PIC_LICENCE, SCORED, opener, playSite, serve } from './site.ts';

const skip = await noChromium();
const CREDIT = '사진: 시험용 사진가 · CC BY-SA 4.0';
/** 네 문제: OX(정사각형 도해), 고르기 셋(가로로 넓은 사진), 단답(키 큰 사진), 고르기 넷(두 줄 물음, 3:2 사진. 이름표에 답이 적혀 있다) */
const site = playSite('play-picture', {
  [SCORED]: (raw) => {
    raw.media.push({ ...raw.media.find((m: { id: string }) => m.id === PICS[1].id), id: 'wide-view', file: 'media/wide-view.svg', caption: '자갈밭' });
    raw.quiz.items[1].media = PICS[1].id;
    raw.quiz.items[2].media = PICS[0].id;
    raw.quiz.items.push({ type: 'choice', q: '사진에 보이는 곳은 무엇이 깔려 있는 곳인가요?', media: 'wide-view', choices: ['모래밭', '자갈밭', '갈대밭', '바위산'], answer: 2, explain: '사진에서 자갈을 가리킬 수 있습니다.', facts: ['f1'] });
  },
}, { [`${SCORED}/media/wide-view.svg`]: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#97a"/></svg>' });
let browser: Browser;
let server: Awaited<ReturnType<typeof serve>>;
let open: ReturnType<typeof opener>;
before(async () => {
  if (skip) return;
  site.build();
  server = await serve(site.out);
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  open = opener(browser, server.origin);
});
after(async () => { await browser?.close(); server?.close(); site.tmp.cleanup(); });
const current = '.q.is-current';

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
const look = (page: Page) => page.evaluate(() => {
  const q = document.querySelector('.q.is-current')!;
  const box = (e: Element | null) => { if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const all = (sel: string) => { const rs = [...q.querySelectorAll(sel)].map((e) => box(e)!); return rs.length ? { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)), width: 0, height: 0 } : null; };
  const img = q.querySelector<HTMLImageElement>('.q-pic img');
  return {
    text: box(q.querySelector('.q-text'))!, img: box(img), credit: box(q.querySelector('.q-pic .media-credit')), answers: all('.ans, .short-input')!,
    small: Math.min(...[...q.querySelectorAll('.ans, .short-input')].map((e) => e.getBoundingClientRect().height)),
    ratio: img ? img.naturalWidth / img.naturalHeight : 0, over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}) as Promise<{ text: Box; img: Box | null; credit: Box | null; answers: Box; small: number; ratio: number; over: number }>;

/** 틀린 답을 내고 다음으로 */
async function miss(page: Page) {
  const q = page.locator(current);
  if (await q.getAttribute('data-type') === 'short') { await q.locator('.short-input').fill('모르겠어요'); await q.locator('.short-submit').click(); }
  else await q.locator(`.ans:not([data-value="${await q.getAttribute('data-answer')}"])`).first().click();
  await q.locator('[data-next]').click();
}

test('그림이 있는 문항에만 그림과 출처가 붙는다. 답이 적혀 있을 수 있는 이름표는 찍지 않는다', { skip }, async () => {
  const { page, done } = await open(`/${CARE}/quiz/`);
  const shown = await page.locator('.q').evaluateAll((qs) => qs.map((q) => q.querySelectorAll('img').length));
  assert.deepEqual(shown, c.quizByLesson(c.loadLesson(CARE)).flatMap((g) => g.items.map(({ item }) => (item.media ? 1 : 0))));
  assert.equal(shown.filter((n) => n === 1).length, 1);
  await done();
  const one = await open(`/${SCORED}/quiz/`);
  assert.equal(await one.page.locator('.q[data-index="3"] .media-credit').textContent(), CREDIT);
  assert.equal(await one.page.locator('.q-pic .media-caption').count(), 0);
  assert.equal(await one.page.locator('.q[data-index="3"] img').getAttribute('alt'), '시험용 돌 사진 2');
  await one.done();
});

test('휴대폰에서는 물음, 그림, 보기의 차례로 놓이고 그림의 높이는 180~240px 이다. 주소 줄이 있는 휴대폰의 화면에도 물음부터 보기까지 다 보인다', { skip }, async () => {
  // 390×664 와 360×648 은 주소 줄이 보일 때 아이폰과 갤럭시에 남는 크기다. 넷째 문항(두 줄 물음, 넓은 사진, 보기 넷)이 가장 길다.
  for (const [width, height] of [[360, 740], [390, 844], [390, 664], [360, 648], [320, 640], [820, 1180]] as const) {
    const { page, done } = await open(`/${SCORED}/quiz/`, { touch: true, width, height });
    for (let i = 0; i < 4; i++) {
      const at = `${width}×${height} ${i + 1}번`;
      const v = await look(page);
      assert.ok(v.img && v.credit, at);
      assert.ok(v.img.top >= v.text.bottom && v.credit.top >= v.img.bottom && v.answers.top >= v.credit.bottom, `${at}: 물음, 그림, 출처, 보기의 차례가 아닙니다`);
      // 자르거나 늘이지 않는다
      assert.ok(Math.abs(v.img.width / v.img.height / v.ratio - 1) < 0.02, `${at}: 그림의 비율이 바뀌었습니다`);
      // 폭에 걸리는 넓은 그림이 아니면 정한 높이로 그린다
      const full = v.img.width >= v.answers.right - v.answers.left - 1;
      if (width < 600) assert.ok(v.img.height <= 240 && (full || v.img.height >= 180), `${at}: 그림의 높이 ${v.img.height}`);
      else assert.ok(v.img.height <= 420 && (full || v.img.height >= 240), `${at}: 그림의 높이 ${v.img.height}`);
      assert.equal(v.over, 0, `${at}: 가로 넘침`);
      assert.ok(v.text.top >= 0 && v.answers.bottom <= height, `${at}: 물음(${v.text.top})이나 보기(${v.answers.bottom})가 화면 밖에 있습니다`);
      if (width < 600) assert.ok(v.small >= 56, `${at}: 누르는 자리의 높이 ${v.small}`);
      await miss(page);
    }
    await done();
  }
});

test('넓은 화면과 눕힌 휴대폰에서는 왼쪽에 그림, 오른쪽에 보기가 나란히 놓이고 한 화면에 다 보인다', { skip }, async () => {
  // 750×342 와 640×300 은 주소 줄이 보일 때 눕힌 휴대폰에 남는 크기다
  for (const [width, height] of [[1024, 768], [1366, 650], [1920, 1080], [740, 360], [844, 390], [750, 342], [640, 300]] as const) {
    const { page, done } = await open(`/${SCORED}/quiz/`, { touch: height < 480, width, height });
    for (let i = 0; i < 4; i++) {
      const at = `${width}×${height} ${i + 1}번`;
      const v = await look(page);
      assert.ok(v.img && v.credit, at);
      assert.ok(v.img.right < v.answers.left, `${at}: 그림이 보기의 왼쪽에 있지 않습니다`);
      assert.ok(v.img.top >= v.text.bottom, at);
      assert.ok(Math.abs(v.img.top - v.answers.top) < 48, `${at}: 그림과 보기의 위쪽이 맞지 않습니다`);
      assert.ok(v.text.top >= 0 && Math.round(Math.max(v.img.bottom, v.answers.bottom)) <= height, `${at}: 화면 밖으로 나갑니다 (그림 ${v.img.bottom}, 보기 ${v.answers.bottom})`);
      assert.ok(v.small >= 44, `${at}: 누르는 자리의 높이 ${v.small}`);
      assert.equal(v.over, 0, `${at}: 가로 넘침`);
      await miss(page);
    }
    await done();
  }
});

test('그림이 늦게 와도 보기의 자리가 밀리지 않는다', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  let release = () => {};
  const wait = new Promise<void>((r) => { release = r; });
  await page.route('**/media/**', async (route) => { await wait; await route.continue(); });
  await page.goto(`${server.origin}/${SCORED}/quiz/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(current);
  const early = await look(page);
  assert.equal(await page.evaluate(() => document.querySelector<HTMLImageElement>('.q.is-current .q-pic img')!.naturalWidth), 0, '그림이 이미 왔습니다');
  release();
  await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.q.is-current .q-pic img')!.naturalWidth > 0);
  assert.equal(Math.round((await look(page)).answers.top), Math.round(early.answers.top));
  await ctx.close();
});

test('끝 화면은 틀린 문제의 그림을 다시 보여 주고, 그림 출처를 이용 조건의 안내와 함께 한 번 모아 적는다', { skip }, async () => {
  for (const width of [360, 1366]) {
    const { page, done } = await open(`/${SCORED}/quiz/`, { width, height: 740 });
    assert.equal(await page.locator('.credits').isVisible(), false, '푸는 동안에는 모은 출처가 보이지 않습니다');
    for (let i = 0; i < 4; i++) await miss(page);
    const items = page.locator('.review-item:visible');
    assert.equal(await items.count(), 4);
    for (let i = 0; i < 4; i++) {
      const at = `${width} ${i + 1}번`;
      const box = (await items.nth(i).locator('.q-pic img').boundingBox())!;
      assert.ok(box.height > 40 && box.height <= 160, `${at}: ${box.height}`);
      const card = (await items.nth(i).boundingBox())!;
      assert.ok(box.x >= card.x && box.x + box.width <= card.x + card.width && box.y + box.height <= card.y + card.height, `${at}: 그림이 카드 밖으로 나갑니다`);
      // 풀이는 그림에 가려지지 않는다: 좁은 화면은 아래, 넓은 화면은 옆
      const why = (await items.nth(i).locator('.review-explain').boundingBox())!;
      assert.ok(width < 600 ? why.y >= box.y + box.height : why.x >= box.x + box.width, `${at}: 풀이와 그림이 겹칩니다`);
    }
    assert.equal(await page.locator('.review .media-credit').count(), 0);
    const lines = page.locator('.credits-list li');
    assert.deepEqual((await lines.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()), ['그림: 시험용 그린이, CC BY-NC-SA 4.0 이용 조건 (새 창)', '사진 3장: 시험용 사진가, CC BY-SA 4.0 이용 조건 (새 창)']);
    assert.equal(await lines.nth(1).locator('a').getAttribute('href'), PIC_LICENCE);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await done();
  }
});

test('종이로 뽑아도 문항 옆에 그림과 출처가 있다. 모은 출처와 그 링크는 찍지 않는다', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/quiz/`, { width: 1366, height: 768 });
  await page.setViewportSize({ width: 720, height: 1000 }); // A4 의 글 폭쯤
  await page.emulateMedia({ media: 'print' });
  const seen = await page.locator('.q').evaluateAll((qs) => qs.map((q) => {
    const r = (sel: string) => q.querySelector(sel)!.getBoundingClientRect();
    const img = r('.q-pic img'), ans = r('.ans, .short-input'), credit = r('.media-credit');
    return { shown: img.height > 0, side: img.right < ans.left, mm: img.height / (96 / 25.4), credit: credit.height > 0 && credit.top >= img.bottom, lines: Math.round(credit.height / 21) };
  }));
  assert.equal(seen.length, 4);
  for (const [i, s] of seen.entries()) {
    assert.deepEqual([s.shown, s.side, s.credit], [true, true, true], `${i + 1}번 ${JSON.stringify(s)}`);
    assert.ok(s.mm <= 42.5, `${i + 1}번: 그림의 높이 ${s.mm}mm`);
    assert.ok(s.lines <= 2, `${i + 1}번: 출처가 ${s.lines}줄로 갈립니다`);
  }
  assert.equal(await page.locator('.credits').isVisible(), false);
  await done();
});
