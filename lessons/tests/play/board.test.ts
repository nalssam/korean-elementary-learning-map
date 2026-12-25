// 웹 활동(src/components/play/board.ts)을 아이처럼 눌러 보며 놓고, 확인하고, 다시 해 본다.
// 글이 같은 카드, 다음에 누를 단추의 자리, 섞기, 다 맞힌 뒤의 화면, 꾹 누르기와 끌기를 본다. 네 활동의 기본 흐름은 pages.test.ts 에 있다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { noChromium } from '../contract/helpers.ts';
import { CARE, NOPLAY, ORDER, SCORED, opener, playSite, serve } from './site.ts';

const skip = await noChromium();
// 분류하기는 카드를 여덟 장으로 늘려 휴대폰의 한 화면보다 훨씬 길게 만든다 (다음에 누를 단추가 화면 밖에 있던 일을 되풀이하지 않게).
// 나머지 셋에는 글이 같은 카드를 넣는다: 오른쪽 글이 같은 짝, 이름이 같고 까닭이 다른 이름표, 같은 줄이 둘인 차례
const site = playSite('play-board', {
  [SCORED]: (raw) => {
    raw.assets.web_activity.activity.items.push(
      { text: '모래', bin: 'stone', why: '아주 작은 돌입니다.' }, { text: '바람', bin: 'other' },
      { text: '조약돌', bin: 'stone' }, { text: '나뭇잎', bin: 'other' },
    );
  },
  [NOPLAY]: (raw) => {
    raw.assets.web_activity.activity.pairs = [
      { left: '빗살무늬 토기', right: '신석기 시대' },
      { left: '갈돌과 갈판', right: '신석기 시대' },
      { left: '비파형 동검', right: '청동기 시대' },
    ];
  },
  [CARE]: (raw) => {
    raw.assets.web_activity.activity.spots.push(
      { label: '받침돌', x: 30, y: 30, why: '왼쪽을 받칩니다.' },
      { label: '받침돌', x: 60, y: 30, why: '오른쪽을 받칩니다.' },
    );
  },
  [ORDER]: (raw) => { raw.assets.web_activity.activity.items = ['반죽한다', '그늘에 말린다', '굽는다', '그늘에 말린다', '식힌다']; },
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

/** 카드 하나를 안내 칸의 단추로 놓는다 */
const put = async (page: Page, item: number, target: string) => {
  await page.locator(`.chip[data-item="${item}"] .chip-btn`).click();
  await page.locator(`[data-pickbar] .pick-to[data-target="${target}"]`).click();
};
const status = (page: Page) => page.locator('[data-status]').textContent();
const check = (page: Page) => page.locator('[data-check]').first().click();
/** 분류하기의 카드를 모두 놓는다. wrong 에 적은 번호만 틀린 상자에 넣는다. */
const RIGHT = ['stone', 'stone', 'other', 'other', 'stone', 'other', 'stone', 'other'];
const sortAll = async (page: Page, wrong: number[] = []) => {
  for (const id of await order(page)) await put(page, id, wrong.includes(id) ? (RIGHT[id] === 'stone' ? 'other' : 'stone') : RIGHT[id]);
};
/** 놓을 카드의 차례 (명세의 번호) */
const order = (page: Page) => page.locator('.tray .chip, .order-list .row').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.item)));
/** 눈에 보이는 것 가운데 화면 안에 다 들어온 것의 수와 모두의 수 */
const onScreen = (page: Page, selector: string) => page.locator(selector).filter({ visible: true }).evaluateAll((els) => {
  const inside = els.filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  return { inside: inside.length, all: els.length, first: els[0] ? els[0].getBoundingClientRect().top >= 0 && els[0].getBoundingClientRect().bottom <= innerHeight : false };
});
const color = (page: Page, token: string) => page.evaluate((t) => { const d = document.createElement('i'); d.style.background = `var(${t})`; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, token);

test('휴대폰에서 다음에 누를 단추와 카드가 늘 화면 안에 있다: 다 놓은 뒤, 확인한 뒤, 다시 할 때, 다 맞힌 뒤 (360×740)', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/play/`, { touch: true, width: 360, height: 740 });
  const checks = page.locator('[data-check]');
  const again = page.locator('[data-again]').filter({ visible: true });
  assert.equal(await checks.count(), 2, '확인하기가 둘이어야 합니다 (놓을 카드의 자리와 맨 아래)');
  const states = () => checks.evaluateAll((els) => els.map((e) => e.getAttribute('aria-disabled')));
  assert.deepEqual(await states(), ['true', 'true']);
  assert.ok(!(await checks.first().isVisible()), '카드가 남아 있는데 위쪽 확인하기가 보입니다');
  assert.equal(await again.count(), 0, '확인하기 전에 다시 해 보기가 보입니다');
  // 1) 다 놓은 뒤: 확인하기
  await sortAll(page, [1, 3]);
  assert.deepEqual(await states(), ['false', 'false'], '두 확인하기가 함께 켜지지 않았습니다');
  assert.ok((await onScreen(page, '[data-check]')).inside >= 1, '다 놓은 뒤: 확인하기가 화면 밖에 있습니다');
  // 2) 확인한 뒤: 결과와 돌아온 카드
  await check(page);
  const result = page.locator('[data-result]');
  assert.equal(await result.textContent(), '8개 가운데 6개가 맞았습니다. 남은 카드를 다시 놓아 봅시다.');
  assert.ok((await onScreen(page, '[data-result]')).first, '확인한 뒤: 결과가 화면 밖에 있습니다');
  assert.deepEqual((await order(page)).sort(), [1, 3]);
  assert.deepEqual(await onScreen(page, '.tray .chip'), { inside: 2, all: 2, first: true }, '확인한 뒤: 돌아온 카드가 화면 밖에 있습니다');
  assert.deepEqual(await states(), ['true', 'true']);
  assert.equal(await again.count(), 1);
  // 결과 줄은 자리를 옮기지 않고 (맨 아래, 화면 읽기용), 같은 말이 눈에 두 번 보이지 않는다
  assert.match((await status(page))!, /^8개 가운데 6개가 맞았습니다\. 알맞게 놓은 것에 맞음 표시를 했습니다\./);
  assert.ok((await page.locator('[data-status]').boundingBox())!.width <= 1, '결과가 눈에 두 번 보입니다');
  // 3) 다시 해 보기: 첫 카드부터. 단추는 다시 숨는다
  await again.tap();
  assert.equal(await result.textContent(), '넣을 카드');
  assert.equal((await order(page)).length, 8);
  assert.equal(await page.locator('.is-ok, .is-again').count(), 0);
  assert.ok((await onScreen(page, '.tray .chip')).first, '다시 할 때: 첫 카드가 화면 밖에 있습니다');
  assert.equal(await again.count(), 0);
  // 4) 다 맞힌 뒤: 초록 상자, 퀴즈로 가는 길, 다시 해 보기. 확인하기는 둘 다 숨는다
  await sortAll(page);
  await check(page);
  const end = page.locator('[data-end]');
  assert.equal((await end.locator('.board-end-text').textContent())!.trim(), '모두 알맞게 놓았습니다.');
  assert.equal(await end.evaluate((e) => getComputedStyle(e).backgroundColor), await color(page, '--box-green'));
  assert.equal(await end.getByRole('link', { name: '확인 퀴즈 풀러 가기' }).getAttribute('href'), `/${SCORED}/quiz/`);
  assert.deepEqual(await onScreen(page, '[data-end] a, [data-end] button'), { inside: 2, all: 2, first: true });
  assert.equal(await checks.filter({ visible: true }).count(), 0, '다 맞혔는데 확인하기가 남아 있습니다');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), '가로 넘침');
  await end.locator('[data-again]').tap();
  assert.ok(!(await end.isVisible()));
  assert.ok((await onScreen(page, '.tray .chip')).first);
  await done();
});

test('다시 할 때마다 카드를 새로 섞는다. 첫 판은 찍힌 차례 그대로다 (분류하기·차례 맞추기)', { skip }, async () => {
  for (const id of [SCORED, ORDER]) {
    const { page, done } = await open(`/${id}/play/`, { width: 820, height: 1180 });
    const seen = [await order(page)];
    for (let k = 0; k < 3; k++) {
      if (id === SCORED) await sortAll(page, [0]);
      await check(page);
      await page.locator('[data-again]').filter({ visible: true }).first().click();
      seen.push(await order(page));
    }
    for (const [k, now] of seen.entries()) {
      assert.deepEqual([...now].sort((a, b) => a - b), Array.from({ length: seen[0].length }, (_, i) => i), `${id} ${k + 1}판: 카드가 모자라거나 겹칩니다`);
      if (k) assert.notDeepEqual(now, seen[k - 1], `${id} ${k + 1}판: 앞 판과 같은 차례입니다`);
    }
    await done();
  }
});

test('조심해 다루는 차시는 다 맞혀도 축하하지 않고 개수를 말하지 않는다. 그림과 이름표가 한 화면에 보인다 (이름표 놓기)', { skip }, async () => {
  const { page, done } = await open(`/${CARE}/play/`, { touch: true, width: 360, height: 740 });
  await put(page, 0, '1'); await put(page, 1, '0'); await put(page, 2, '2'); await put(page, 3, '3');
  await check(page);
  assert.equal(await page.locator('[data-result]').textContent(), '남은 이름표를 다시 놓아 봅시다.');
  assert.ok((await onScreen(page, '.tray .chip')).first, '돌아온 이름표가 화면 밖에 있습니다');
  assert.ok((await onScreen(page, '.place-pic img')).first, '그림의 번호가 화면 밖에 있습니다');
  await put(page, 0, '0'); await put(page, 1, '1');
  await check(page);
  const end = page.locator('[data-end]');
  assert.ok(await end.isVisible());
  assert.equal(await end.evaluate((e) => getComputedStyle(e).backgroundColor), await color(page, '--card'));
  assert.equal(await end.locator('svg').count(), 0);
  assert.doesNotMatch(await end.innerText(), /\d/);
  assert.equal(await end.getByRole('link', { name: '확인 퀴즈 풀러 가기' }).getAttribute('href'), `/${CARE}/quiz/`);
  await done();
});

test('차례 맞추기: 결과가 목록 위에 크게 나오고 화면 위로 온다. 다 맞힌 줄은 움직이지 않는다', { skip }, async () => {
  const { page, done } = await open(`/${ORDER}/play/`, { touch: true, width: 360, height: 600 });
  await page.evaluate(() => scrollTo(0, 9999));
  await check(page);
  assert.match((await page.locator('[data-result]').textContent())!, /^(5개 가운데 [1-4]개가 맞았습니다\. 나머지 카드의 자리를 바꿔 봅시다\.|아직 알맞은 자리에 있는 카드가 없습니다\. 카드의 자리를 바꿔 봅시다\.)$/);
  assert.ok((await onScreen(page, '[data-result]')).first && (await onScreen(page, '.row')).first, '결과와 첫 줄이 화면 밖에 있습니다');
  for (const [at, want] of [0, 1, 2, 3, 4].entries()) {
    while ((await order(page)).indexOf(want) > at) await page.locator(`.row[data-item="${want}"] [data-up]`).tap();
  }
  await check(page);
  assert.equal(await status(page), '모두 알맞은 차례로 놓았습니다.');
  assert.ok((await onScreen(page, '[data-end]')).first);
  assert.equal(await page.locator('.row-arrow').filter({ visible: true }).count(), 0);
  await page.locator('.row').first().locator('.row-btn').tap();
  await page.locator('.row').nth(3).locator('.row-btn').tap();
  assert.deepEqual(await order(page), [0, 1, 2, 3, 4], '다 맞힌 줄이 움직였습니다');
  await done();
});

test('손가락으로 쓰는 기기에서는 끌라고 하지 않고, 누르면 놓을 곳이 어디에 나오는지 말한다', { skip }, async () => {
  const WANT = {
    [SCORED]: ['카드를 누른 다음 넣을 상자를 눌러 봅시다. 끌어서 옮겨도 됩니다.', '카드를 누르면 넣을 상자가 바로 아래에 나옵니다.'],
    [NOPLAY]: [/끌어서 옮겨도 됩니다\.$/, '카드를 누르면 짝이 되는 빈칸이 바로 아래에 나옵니다.'],
    [CARE]: [/끌어서 옮겨도 됩니다\.$/, '이름표를 누르면 놓을 번호가 바로 아래에 나옵니다.'],
  };
  for (const [id, wants] of Object.entries(WANT)) {
    for (const [k, want] of wants.entries()) {
      const { page, done } = await open(`/${id}/play/`, { touch: k === 1 });
      const how = (await page.locator('.board-how').innerText()).trim();
      if (typeof want === 'string') assert.equal(how, want); else assert.match(how, want);
      await done();
    }
  }
});

/** 손가락 하나. 브라우저의 진짜 손가락 입력 길로 보낸다 (누르기·꾹 누르기·밀기의 판단을 브라우저가 한다). */
const finger = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never);
  return { down: (x: number, y: number) => send('touchStart', [{ x, y }]), move: (x: number, y: number) => send('touchMove', [{ x, y }]), up: () => send('touchEnd', []) };
};
const middle = async (page: Page, selector: string) => { const b = (await page.locator(selector).first().boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

test('카드를 꾹 눌렀다 떼도 골라지고, 짧게 누르면 한 번만 골라진다 (손가락)', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/play/`, { touch: true, width: 360, height: 740 });
  const f = await finger(page);
  const id = (await order(page))[0];
  const chip = page.locator(`.chip[data-item="${id}"]`);
  for (const hold of [700, 400, 60]) {
    const at = await middle(page, `.chip[data-item="${id}"]`);
    await f.down(at.x, at.y);
    await page.waitForTimeout(hold);
    await f.up();
    await page.waitForTimeout(150);
    assert.ok(await chip.evaluate((e) => e.classList.contains('is-picked')), `${hold}ms 누른 카드가 골라지지 않았습니다`);
    assert.ok(await page.locator('[data-pickbar]').isVisible());
    // 이어서 누르는 단추는 바로 듣는다
    await page.locator('[data-cancel]').tap();
    assert.ok(!(await page.locator('[data-pickbar]').isVisible()));
  }
  await done();
});

test('끄는 동안 화면 끝에서는 저절로 밀리고, 손가락 아래의 상자가 강조된다 (360×740)', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/play/`, { touch: true, width: 360, height: 740 });
  const f = await finger(page);
  const id = (await order(page))[0];
  const over = () => page.locator('.is-over').evaluateAll((els) => [...new Set(els.map((e) => (e as HTMLElement).dataset.target))]);
  const at = await middle(page, `.chip[data-item="${id}"]`);
  assert.ok((await page.locator('.bin[data-target="other"]').boundingBox())!.y > 740, '상자가 이미 화면 안에 있어 시험이 되지 않습니다');
  await f.down(at.x, at.y);
  await page.waitForTimeout(400);
  for (let k = 1; k <= 8; k++) await f.move(at.x, at.y + ((732 - at.y) * k) / 8);
  // 손가락은 멈춰 있고 화면만 밀린다
  await page.waitForFunction(() => document.querySelector('.bin.is-over')?.getAttribute('data-target') === 'other', undefined, { timeout: 15000 });
  assert.deepEqual(await over(), ['other']);
  const down = await page.evaluate(() => scrollY);
  assert.ok(down > 200, `화면이 밀리지 않았습니다 (${down}px)`);
  await f.up();
  assert.deepEqual(await page.locator('[data-drop="other"] .chip').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.item))), [id]);
  assert.deepEqual(await over(), []);
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.is-picked, .ghost').count(), 0);
  // 놓은 카드를 화면 위쪽 끝으로 끌면 위로 밀린다
  await page.locator(`.chip[data-item="${id}"]`).scrollIntoViewIfNeeded();
  const low = await page.evaluate(() => scrollY);
  const back = await middle(page, `.chip[data-item="${id}"]`);
  await f.down(back.x, back.y);
  await page.waitForTimeout(400);
  for (let k = 1; k <= 8; k++) await f.move(back.x, back.y + ((8 - back.y) * k) / 8);
  await page.waitForFunction((y) => scrollY < y - 200, low, { timeout: 15000 });
  await f.up();
  await done();
});

test('글이 같은 카드를 바꾸어 놓아도 맞고, 까닭은 놓은 자리의 것이 나온다. 정말 틀린 것은 틀린다', { skip }, async () => {
  // 짝 맞추기: 0·1 은 둘 다 '신석기 시대'
  const match = await open(`/${NOPLAY}/play/`);
  await put(match.page, 0, '1'); await put(match.page, 1, '0'); await put(match.page, 2, '2');
  await check(match.page);
  assert.equal(await status(match.page), '모두 알맞게 놓았습니다.');
  assert.equal(await match.page.locator('.chip.is-ok').count(), 3);
  await match.done();
  // 글이 다른 카드를 바꾸어 놓으면 틀린다
  const wrong = await open(`/${NOPLAY}/play/`);
  await put(wrong.page, 0, '2'); await put(wrong.page, 1, '1'); await put(wrong.page, 2, '0');
  await check(wrong.page);
  assert.equal(await wrong.page.locator('.tray .chip.is-again').count(), 2);
  assert.equal((await wrong.page.locator('.chip.is-ok .chip-btn').textContent())!.trim(), '신석기 시대');
  await wrong.done();
  // 이름표 놓기: 2·3 은 둘 다 '받침돌'이고 까닭이 다르다. 0 은 까닭이 있고 1 은 없다.
  const place = await open(`/${CARE}/play/`);
  await put(place.page, 0, '0'); await put(place.page, 1, '1'); await put(place.page, 2, '3'); await put(place.page, 3, '2');
  await check(place.page);
  assert.equal(await status(place.page), '모두 알맞게 놓았습니다.');
  const why = (slot: number) => place.page.locator(`[data-drop="${slot}"] [data-why]`).filter({ visible: true }).allTextContents();
  assert.deepEqual([await why(0), await why(1), await why(2), await why(3)], [['길의 서쪽 끝입니다.'], [], ['왼쪽을 받칩니다.'], ['오른쪽을 받칩니다.']]);
  await place.done();
  // 차례 맞추기: 1 과 3 이 같은 줄이다. 둘을 서로 바꾼 차례로 늘어놓는다.
  const order = await open(`/${ORDER}/play/`, { width: 820 });
  const items = () => order.page.locator('.row').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.item));
  for (const [at, want] of ['0', '3', '2', '1', '4'].entries()) {
    if ((await items())[at] === want) continue;
    await order.page.locator(`.row[data-item="${want}"] .row-btn`).click();
    await order.page.locator('.row').nth(at).locator('.row-btn').click();
  }
  assert.deepEqual(await items(), ['0', '3', '2', '1', '4']);
  await check(order.page);
  assert.equal(await status(order.page), '모두 알맞은 차례로 놓았습니다.');
  await order.done();
});
