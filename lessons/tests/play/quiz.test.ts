// 확인 퀴즈(src/components/play/quiz.ts)를 아이처럼 풀어 본다: 글자판을 바꾸지 않은 답, 잘못 누른 답, 끝 화면, 틀린 문제만 다시 풀기, 보기 섞기.
// 한 문제씩 푸는 기본 흐름은 pages.test.ts 에 있다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { MARK, MARK_LABEL } from '#lib/site.ts';
import { noChromium } from '../contract/helpers.ts';
import { CARE, ORDER, SCORED, opener, playSite, serve } from './site.ts';

const skip = await noChromium();
// 다섯 문제로 만든다: OX, 고르기, 단답, 고르기 둘. 05 묶음은 열 문제(가장 긴 퀴즈)로 늘린다.
const site = playSite('play-quiz', {
  [SCORED]: (raw) => {
    raw.quiz.items[2] = { type: 'short', q: '옛사람이 남긴 물건을 무엇이라고 하나요?', answer: '유물', accept: ['유 물'], explain: '유물이라고 합니다.', facts: ['f1'] };
    raw.quiz.items.push(
      { type: 'choice', q: '강에서 볼 수 있는 돌은 무엇인가요?', choices: ['구름', '바람', '자갈', '나뭇잎'], answer: 3, explain: '자갈은 강가에 많습니다.', facts: ['f1'] },
      { type: 'choice', q: '가장 큰 돌은 무엇인가요?', choices: ['모래', '바위', '조약돌'], answer: 2, explain: '바위가 가장 큽니다.', facts: ['f1'] },
    );
  },
  [ORDER]: (raw) => {
    for (let i = raw.quiz.items.length; i < 10; i++) raw.quiz.items.push({ type: 'ox', q: `돌탑의 돌은 ${i + 1}층까지 쌓을 수 있다.`, answer: true, explain: '돌을 쌓아 올려 만듭니다.', facts: ['01/f1'] });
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
const current = '.q.is-current';

test('단답: 한글 글자판이 아니면 채점하지 않고, 낱자 하나만 다르면 한 번만 알려 준 뒤 채점한다', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/quiz/`, { touch: true, width: 360, height: 740 });
  for (let k = 0; k < 2; k++) { await page.locator(`${current} .ans`).first().tap(); await page.locator(`${current} [data-next]`).tap(); }
  const input = page.locator(`${current} .short-input`);
  const hint = page.locator(`${current} [data-hint]`);
  const verdict = page.locator(`${current} [data-verdict]`);
  const send = async (text: string) => { await input.fill(text); await page.locator(`${current} .short-submit`).tap(); };
  // 영어 글자판으로 친 것은 몇 번이든 채점하지 않는다. 친 글이 골라져 있어 바로 다시 쓸 수 있다.
  for (const text of ['dbanf', 'DBANF']) {
    await send(text);
    assert.equal(await hint.textContent(), '한글 글자판으로 바꾸어 다시 써 봅시다.');
    assert.ok(!(await verdict.isVisible()), '채점했습니다');
    assert.deepEqual(await input.evaluate((e: HTMLInputElement) => [document.activeElement === e, e.selectionStart, e.selectionEnd]), [true, 0, 5]);
  }
  // 낱자 하나만 다른 답은 한 번 알려 주고, 그대로 다시 내면 채점한다
  await send('유믈');
  assert.equal(await hint.textContent(), '글자를 다시 봅시다.');
  assert.ok(!(await verdict.isVisible()), '알려 주지 않고 채점했습니다');
  await send('유믈');
  assert.equal(await verdict.textContent(), '정답과 풀이를 읽어 봅시다.');
  assert.equal(await hint.textContent(), '');
  await page.locator(`${current} [data-next]`).tap();
  await solve(page);
  // 다시 풀면 그 한 번이 되살아나고, 고쳐 쓰면 맞는다
  await page.locator('[data-restart]').tap();
  for (let k = 0; k < 2; k++) { await page.locator(`${current} .ans`).first().tap(); await page.locator(`${current} [data-next]`).tap(); }
  await send('유뮬이에요');
  assert.equal(await hint.textContent(), '글자를 다시 봅시다.');
  await send('유물이예요');
  assert.equal(await verdict.textContent(), '맞았습니다.');
  await done();
});

/** 지금 문제에 답한다 */
const answer = async (page: Page, right: boolean) => {
  const q = page.locator(current);
  const ans = (await q.getAttribute('data-answer'))!;
  if (await q.getAttribute('data-type') === 'short') { await q.locator('.short-input').fill(right ? ans : '모르겠어요'); await q.locator('.short-submit').click(); }
  else await q.locator(right ? `.ans[data-value="${ans}"]` : `.ans:not([data-value="${ans}"])`).first().click();
};
const next = (page: Page) => page.locator(`${current} [data-next]`).click();
/** 끝까지 푼다. wrong 은 틀릴 문제의 차례(0부터). 물은 문제의 차례를 돌려준다. */
const solve = async (page: Page, wrong: number[] = []) => {
  const asked: number[] = [];
  while (await page.locator(current).count()) {
    const no = Number(await page.locator(current).getAttribute('data-index'));
    asked.push(no);
    await answer(page, !wrong.includes(no));
    await next(page);
  }
  return asked;
};
const seen = (page: Page, selector: string) => page.locator(selector).filter({ visible: true }).evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim()));
const color = (page: Page, token: string) => page.evaluate((t) => { const d = document.createElement('i'); d.style.background = `var(${t})`; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, token);
const boxColor = (page: Page) => page.locator('[data-screen="end"] [data-result]').evaluate((e) => getComputedStyle(e).backgroundColor);
const primary = (page: Page) => seen(page, '[data-actions] > .btn-primary');

test('끝 화면: 문제마다의 맞고 틀림과 단추가 첫 화면에 있고, 틀린 문제만 다시 풀어 마저 맞힐 수 있다 (360×740)', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/quiz/`, { touch: true, width: 360, height: 740 });
  assert.deepEqual(await solve(page, [1, 2, 3]), [0, 1, 2, 3, 4]);
  assert.equal(await page.locator('[data-score]').textContent(), '5문제 가운데 2문제를 맞혔습니다.');
  const cells = (right: boolean[]) => right.map((ok, i) => `${i + 1}번 ${ok ? `${MARK.yes} 맞음` : `${MARK.no} 틀림`}`);
  assert.deepEqual(await seen(page, '.result-mark'), cells([true, false, false, false, true]));
  assert.equal(await boxColor(page), await color(page, '--box-yellow'));
  // 단추 셋이 모두 첫 화면 안에, 풀이보다 위에 있다. 남색 큰 단추는 맨 앞의 하나다
  assert.deepEqual(await seen(page, '[data-actions] > *'), ['틀린 문제만 다시 풀기', '웹 활동 하러 가기', '처음부터 다시 풀기']);
  assert.deepEqual(await primary(page), ['틀린 문제만 다시 풀기']);
  const rects = await page.locator('[data-actions] > *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }));
  assert.ok(rects.every(([top, bottom]) => top >= 0 && bottom <= 740), `단추가 화면 밖에 있습니다 ${JSON.stringify(rects)}`);
  assert.ok((await page.locator('[data-review]').boundingBox())!.y >= rects.at(-1)![1]);
  // 틀린 문제에는 고른 답(쓴 답)·정답·풀이가 글로 있다
  const review = await seen(page, '.review-item');
  assert.equal(review.length, 3);
  assert.match(review[1], /^3번 옛사람이 남긴 물건을 무엇이라고 하나요\? 쓴 답 모르겠어요 정답 유물 유물이라고 합니다\.$/);
  assert.match(review[2], /^4번 .* 고른 답 1번 구름 정답 3번 자갈 자갈은 강가에 많습니다\.$/);

  // 틀린 문제만: 묻는 문제와 머리의 '몇 가운데 몇'이 이번 판의 것이다
  await page.locator('[data-retry]').tap();
  assert.deepEqual(await seen(page, `${current} .q-count [aria-hidden]`), ['1 / 3']);
  assert.equal(await page.locator(`${current} [data-at-say]`).textContent(), '3문제 가운데 1번 문제');
  assert.equal(await page.locator(`${current} [data-steps] li`).count(), 3);
  await answer(page, true);
  assert.equal(await page.locator(`${current} [data-next]`).textContent(), '다음 문제');
  await next(page);
  assert.deepEqual(await solve(page, [3]), [2, 3]);
  assert.equal(await page.locator('[data-score]').textContent(), '5문제 가운데 4문제를 맞혔습니다.');
  assert.deepEqual(await seen(page, '.result-mark'), cells([true, true, true, false, true]));
  assert.deepEqual(await page.locator('.review-item').filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('data-review-for'))), ['1-3']);

  // 하나 남은 것까지 맞히면 초록 상자와 다음 활동. 틀린 문제만 풀기는 사라진다
  await page.locator('[data-retry]').tap();
  await answer(page, true);
  assert.equal(await page.locator(`${current} [data-next]`).textContent(), '끝내기');
  await next(page);
  assert.equal(await page.locator('[data-score]').textContent(), '이제 5문제를 모두 맞혔습니다.');
  assert.deepEqual(await seen(page, '.result-mark'), cells([true, true, true, true, true]));
  assert.equal(await boxColor(page), await color(page, '--box-green'));
  assert.ok(!(await page.locator('[data-review]').isVisible()));
  assert.deepEqual(await seen(page, '[data-actions] > *'), ['웹 활동 하러 가기', '처음부터 다시 풀기']);
  assert.deepEqual(await primary(page), ['웹 활동 하러 가기']);

  // 처음부터 다시 풀면 앞의 결과는 남지 않는다
  await page.locator('[data-restart]').tap();
  assert.deepEqual(await solve(page, [0]), [0, 1, 2, 3, 4]);
  assert.equal(await page.locator('[data-score]').textContent(), '5문제 가운데 4문제를 맞혔습니다.');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), '가로 넘침');
  await done();
});

test('보기는 다시 풀 때만 섞고, 번호는 화면의 차례대로 다시 매긴다. 풀이와 끝 화면의 번호도 그 번호다', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/quiz/`, { width: 820, height: 1180 });
  const sizes: Record<string, number> = { 1: 3, 3: 4, 4: 3 };
  const orders: Record<string, string[]> = {};
  for (let round = 1; round <= 3; round++) {
    const want: string[] = [];
    for (let i = 0; i < 5; i++) {
      const q = page.locator(current);
      if (await q.getAttribute('data-type') === 'ox') {
        assert.deepEqual(await q.locator('.ans').evaluateAll((els) => els.map((e) => e.getAttribute('data-value'))), ['true', 'false'], 'OX 의 자리가 바뀌었습니다');
      }
      if (await q.getAttribute('data-type') === 'choice') {
        const list = await q.locator('.choice-btn').evaluateAll((els) => els.map((e) => ({ value: (e as HTMLElement).dataset.value!, no: e.querySelector('.choice-no')!.textContent!, text: e.querySelector('.choice-text')!.textContent! })));
        assert.deepEqual(list.map((x) => x.no), Array.from({ length: list.length }, (_, k) => String(k + 1)), `${round}판 ${i + 1}번: 번호가 화면의 차례가 아닙니다`);
        assert.ok(list.every((x) => x.text.startsWith(`${x.no}번 `)), `${round}판 ${i + 1}번: 읽어 주는 번호가 다릅니다`);
        const now = list.map((x) => x.value);
        assert.deepEqual([...now].sort(), Array.from({ length: sizes[i] }, (_, k) => String(k + 1)));
        if (round === 1) assert.deepEqual(now, [...now].sort(), `첫 판인데 ${i + 1}번의 보기가 섞였습니다`);
        else assert.notDeepEqual(now, orders[i], `${round}판 ${i + 1}번: 앞 판과 같은 차례입니다`);
        orders[i] = now;
        const right = list.find((x) => x.value === { 1: '1', 3: '3', 4: '2' }[i])!;
        const chosen = list.find((x) => x !== right)!;
        await answer(page, false);
        assert.deepEqual(await seen(page, `${current} [data-mine], ${current} [data-correct]`), [`고른 답 ${chosen.text}`, `정답 ${right.text}`]);
        want.push(`고른 답 ${chosen.text} 정답 ${right.text}`);
      } else await answer(page, true);
      await next(page);
    }
    const review = await seen(page, '.review-item');
    assert.equal(review.length, 3);
    for (const [k, w] of want.entries()) assert.ok(review[k].includes(w), `${round}판: ${review[k]} 에 '${w}' 가 없습니다`);
    await page.locator('[data-restart]').click();
  }
  await done();
});

test('맞고 틀림의 글: OX 의 고른 답도 풀이에 글로 있다. 맞히면 없다', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/quiz/`);
  await answer(page, false);
  assert.deepEqual(await seen(page, `${current} [data-mine], ${current} [data-correct]`), [`고른 답 ${MARK.no} ${MARK_LABEL.no}`, `정답 ${MARK.yes} ${MARK_LABEL.yes}`]);
  await next(page);
  await answer(page, true);
  assert.deepEqual(await seen(page, `${current} [data-mine], ${current} [data-correct]`), []);
  await done();
});

test('조심해 다루는 차시의 끝 화면: 맞고 틀림 칸도 색 상자도 없고, 틀린 문제만 다시 풀 수 있다', { skip }, async () => {
  const { page, done } = await open(`/${CARE}/quiz/`, { touch: true, width: 360, height: 740 });
  await page.locator('.pick-btn[data-start="3"]').tap();
  assert.deepEqual(await solve(page, [0]), [0, 1]);
  assert.equal(await page.locator('.result-mark, [data-score]').count(), 0);
  assert.equal(await boxColor(page), await color(page, '--card'));
  assert.doesNotMatch((await seen(page, '[data-result]')).join(), /맞혔|맞음|틀림|개 가운데|문제 가운데/);
  assert.deepEqual(await seen(page, '[data-actions] > *'), ['틀린 문제만 다시 풀기', '2차시 문제 풀기', '웹 활동 하러 가기', '처음부터 다시 풀기']);
  await page.locator('[data-retry]').tap();
  assert.match((await seen(page, `${current} .q-count`)).join(), /3차시 1 \/ 1/);
  assert.deepEqual(await solve(page), [0]);
  // 다 맞히면 다른 차시 문제가 첫 단추다. 다 맞혀도 색을 깔지 않는다
  assert.deepEqual(await primary(page), ['2차시 문제 풀기']);
  assert.equal(await boxColor(page), await color(page, '--card'));
  assert.ok(!(await page.locator('[data-review]').isVisible()));
  await done();
});

test('열 문제인 퀴즈도 맞고 틀림 칸과 단추가 휴대폰 첫 화면에 들어가고, 표시가 칸 밖으로 나가지 않는다', { skip }, async () => {
  const { page, done } = await open(`/${ORDER}/quiz/`, { touch: true, width: 360, height: 740 });
  await solve(page, [0, 5, 9]);
  assert.equal(await page.locator('.result-mark').count(), 10);
  const bottoms = await page.locator('[data-actions] > *').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom));
  assert.ok(Math.max(...bottoms) <= 740, `단추가 화면 밖에 있습니다 ${bottoms}`);
  for (const [width, rows] of [[320, 2], [360, 2], [600, 2], [820, 2], [1199, 2], [1200, 1], [1920, 1]]) {
    await page.setViewportSize({ width, height: 740 });
    const got = await page.locator('.result-mark').evaluateAll((els) => {
      const text = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
      return {
        rows: new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size,
        out: els.flatMap((e) => [...e.querySelectorAll('span')].filter((x) => x.getClientRects().length && !x.firstElementChild).filter((x) => text(x).width > e.getBoundingClientRect().width).map((x) => `${e.textContent} ${Math.round(text(x).width)} > ${Math.round(e.getBoundingClientRect().width)}`)),
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.deepEqual(got, { rows, out: [], over: 0 }, `${width}px`);
  }
  await done();
});
