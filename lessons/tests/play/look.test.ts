// 학생 페이지의 모양: 글씨와 단추의 크기, 차례로 주는 색, 답한 뒤의 색, OX 표시의 크기, 폭, 강제 색 (R59·R60, 계약 9·14절).
// 큰 글씨의 값 자체는 tokens.test.ts 가 본다. 여기에서는 화면에 실제로 그려진 것을 잰다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, Locator, Page } from 'playwright';
import { noChromium } from '../contract/helpers.ts';
import { CARE, SCORED, opener, playSite, serve } from './site.ts';

const skip = await noChromium();
// 보기 넷과 상자 넷: 차례로 주는 색 네 가지를 모두 본다
const site = playSite('play-look', {
  [SCORED]: (raw) => {
    raw.quiz.items[1].choices = ['돌', '물', '바람', '구름'];
    const act = raw.assets.web_activity.activity;
    act.bins.push({ id: 'sky', label: '하늘' }, { id: 'sea', label: '바다' });
    act.items.push({ text: '별', bin: 'sky' }, { text: '파도', bin: 'sea' });
  },
});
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

const css = (loc: Locator, prop: string) => loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
const px = async (loc: Locator, prop: string) => parseFloat(await css(loc, prop));
/** 색 변수의 값 (계산된 꼴로) */
const token = (page: Page, name: string) => page.evaluate((n) => {
  const d = document.createElement('div'); d.style.color = `var(${n})`; document.body.append(d);
  const c = getComputedStyle(d).color; d.remove(); return c;
}, name);
const tones = async (page: Page) => Promise.all(['--box-yellow', '--box-blue', '--box-purple', '--box-pink'].map((n) => token(page, n)));
const current = '.q.is-current';

test('퀴즈의 보기: 큰 글씨, 높이 84px, 남색 번호, 답하기 전에는 차례대로 노랑·파랑·보라·분홍 (초록·주황은 쓰지 않는다)', { skip }, async () => {
  for (const [width, height, q, choice] of [[360, 740, 26, 21], [820, 1180, 32, 24], [1366, 768, 32, 24]] as const) {
    const { page, done } = await open(`/${SCORED}/quiz/`, { width, height, touch: width < 1000 });
    await page.locator(`${current} .ans`).first().click();
    await page.locator(`${current} [data-next]`).click();
    await page.mouse.move(0, 0);
    const at = `${width}px`;
    assert.equal(await px(page.locator(`${current} .q-text`), 'font-size'), q, `${at}: 물음`);
    const btns = page.locator(`${current} .choice-btn`);
    assert.equal(await btns.count(), 4);
    const [navy, card] = await Promise.all([token(page, '--navy'), token(page, '--card')]);
    const seen: string[] = [];
    for (const b of await btns.all()) {
      assert.equal(await px(b, 'font-size'), choice, `${at}: 보기`);
      const box = (await b.boundingBox())!;
      assert.ok(box.height >= 84, `${at}: 보기 단추의 높이 ${box.height}`);
      assert.ok(box.y + box.height <= height, `${at}: 보기가 첫 화면 밖에 있습니다 (${box.y + box.height})`);
      assert.deepEqual([await css(b, 'color'), await css(b, 'border-top-color'), await css(b.locator('.choice-no'), 'background-color'), await css(b.locator('.choice-no'), 'color')], [navy, navy, navy, card], `${at}: 남색 글씨와 번호`);
      seen.push(await css(b, 'background-color'));
    }
    assert.deepEqual(seen, await tones(page), `${at}: 보기의 색 차례`);
    // 틀린 답을 고르면: 정답은 초록, 고른 답은 주황, 나머지는 색을 걷는다. 표가 함께 붙는다.
    await btns.nth(2).click();
    const after = await btns.evaluateAll((els) => els.map((e) => [getComputedStyle(e).backgroundColor, e.querySelector('[data-tag]')!.textContent]));
    const [green, orange] = await Promise.all([token(page, '--box-green'), token(page, '--box-orange')]);
    assert.deepEqual(after, [[green, '정답'], [card, ''], [orange, '고른 답'], [card, '']], `${at}: 답한 뒤`);
    assert.ok(await px(page.locator(`${current} .ans-tag:not(:empty)`).first(), 'font-size') >= 16, `${at}: 표의 글씨`);
    // 표가 붙어도 보기 글의 줄이 다시 갈리지 않는다
    assert.equal(new Set(await btns.locator('.choice-text').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))).size, 1);
    await done();
  }
});

test('OX 단추: 두 표시의 크기와 높이가 눈으로 같다 (찍힌 자리를 잰다)', { skip }, async () => {
  for (const width of [320, 360, 820]) {
    const { page, done } = await open(`/${SCORED}/quiz/`, { width, height: 740, context: { deviceScaleFactor: 2 } });
    // 표시만 남기고 말과 표, 바탕과 테두리를 지운 뒤 찍힌 점의 둘레를 잰다
    await page.addStyleTag({ content: '.ox-say, .ans-tag { visibility: hidden !important } .ans { border-color: #fff !important; background: #fff !important }' });
    const ink: { w: number; h: number; mid: number }[] = [];
    for (const value of ['true', 'false']) {
      const png = (await page.locator(`${current} .ox-btn[data-value="${value}"]`).screenshot()).toString('base64');
      ink.push(await page.evaluate(async (data) => {
        const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          if (d[i] + d[i + 1] + d[i + 2] < 420) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        }
        return { w: (x1 - x0 + 1) / 2, h: (y1 - y0 + 1) / 2, mid: (y0 + y1 + 1) / 4 };
      }, png));
    }
    const [yes, no] = ink;
    assert.ok(no.w / yes.w > 0.88 && no.w / yes.w < 1.12, `${width}px: 두 표시의 너비 ${yes.w} · ${no.w}`);
    assert.ok(Math.abs(yes.mid - no.mid) <= 2, `${width}px: 두 표시의 높이 ${yes.mid} · ${no.mid}`);
    await done();
  }
});

test('웹 활동: 분류 상자와 고르는 단추는 같은 차례의 색을 갖고, 단추는 72px 이상이며 폭을 다 쓴다', { skip }, async () => {
  for (const [width, height] of [[360, 740], [1366, 768]] as const) {
    const { page, done } = await open(`/${SCORED}/play/`, { width, height, touch: width < 1000 });
    const at = `${width}px`;
    const want = await tones(page);
    assert.deepEqual(await page.locator('.bin').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor)), want, `${at}: 상자의 색 차례`);
    const navy = await token(page, '--navy');
    // 하는 방법은 회색 작은 글씨가 아니라 본문 글씨다. 그림 없는 카드는 글을 더 크게 한다.
    assert.deepEqual([await px(page.locator('.board-how'), 'font-size'), await css(page.locator('.board-how'), 'color')], [width < 760 ? 18 : 20, navy], at);
    assert.equal(await px(page.locator('.chip:not(.chip-media) .chip-btn').first(), 'font-size'), width < 760 ? 21 : 24, at);
    await page.locator('.chip-btn').first().click();
    await page.mouse.move(0, 0);
    const to = page.locator('[data-pickbar] .pick-to:not([hidden])');
    assert.deepEqual(await to.evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor)), want, `${at}: 단추의 색 차례`);
    for (const b of await to.all()) {
      assert.ok((await b.boundingBox())!.height >= 72, `${at}: 고르는 단추의 높이`);
      assert.deepEqual([await css(b, 'color'), await css(b, 'max-width')], [navy, 'none'], at);
    }
    // 카드를 고른 동안에도 상자 이름은 남색이다 (색 상자 위의 글자. R60)
    for (const b of await page.locator('.bin-btn').all()) assert.equal(await css(b, 'color'), navy, at);
    await done();
  }
  // 이름표 놓기의 번호 단추는 뜻이 없는 색을 띠지 않는다. 고른 카드를 다시 빼는 단추도 누를 만큼 크다.
  const { page, done } = await open(`/${CARE}/play/`, { width: 360, height: 740, touch: true });
  await page.locator('.chip-btn').first().tap();
  const card = await token(page, '--card');
  assert.deepEqual([...new Set(await page.locator('[data-pickbar] .pick-to').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor)))], [card]);
  await page.locator('[data-pickbar] .pick-to').first().tap();
  await page.locator('[data-drop="0"] .chip-btn').tap();
  assert.ok((await page.locator('.tray-back').boundingBox())!.height >= 56, "'처음 자리로' 단추의 높이");
  await done();
});

test('폭: 눕힌 태블릿에서는 960px, 컴퓨터와 TV 에서는 1100px 까지 넓히고, 아래 알림 줄도 같은 폭이다', { skip }, async () => {
  for (const [width, want] of [[820, 720], [899, 720], [1024, 960], [1199, 960], [1200, 1100], [1920, 1100]] as const) {
    const { page, done } = await open(`/${SCORED}/quiz/`, { width, height: 900 });
    for (const sel of ['.student', '.site-notice']) assert.equal(Math.round((await page.locator(sel).boundingBox())!.width), want, `${width}px ${sel}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px: 가로 스크롤`);
    await done();
  }
});

test('단답 칸은 남색 3px 테두리, 진행 막대는 강제 색 화면에서도 보인다 (accessibility-11·14)', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/quiz/`, { context: { forcedColors: 'active' } });
  const steps = page.locator(`${current} .q-steps li`);
  await page.locator(`${current} .ans`).first().click();
  await page.locator(`${current} [data-next]`).click();
  const canvas = await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'forced-color-adjust: none; background: CanvasText'; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; });
  const seen = await steps.evaluateAll((els) => els.map((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderTopWidth, getComputedStyle(e).borderTopStyle]));
  assert.deepEqual(seen.map((s) => s.slice(1)), Array(3).fill(['1px', 'solid']), '칸의 테두리');
  assert.deepEqual(seen.map((s) => s[0] === canvas), [true, true, false], '푼 문제와 지금 문제만 채운다');
  await done();

  const plain = await open(`/${SCORED}/quiz/`);
  const input = plain.page.locator('.short-input');
  assert.deepEqual([await css(input, 'border-top-width'), await css(input, 'border-top-color')], ['3px', await token(plain.page, '--navy')]);
  await plain.done();
});
