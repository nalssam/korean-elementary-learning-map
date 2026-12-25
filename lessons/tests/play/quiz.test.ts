// 확인 퀴즈(src/components/play/quiz.ts)를 아이처럼 풀어 본다: 글자판을 바꾸지 않은 답, 잘못 누른 답.
// 한 문제씩 푸는 기본 흐름은 pages.test.ts 에 있다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser } from 'playwright';
import { noChromium } from '../contract/helpers.ts';
import { SCORED, opener, playSite, serve } from './site.ts';

const skip = await noChromium();
const site = playSite('play-quiz', {
  [SCORED]: (raw) => { raw.quiz.items[2] = { type: 'short', q: '옛사람이 남긴 물건을 무엇이라고 하나요?', answer: '유물', accept: ['유 물'], explain: '유물이라고 합니다.', facts: ['f1'] }; },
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
  // 다시 풀면 그 한 번이 되살아나고, 고쳐 쓰면 맞는다
  await page.locator('[data-restart]').tap();
  for (let k = 0; k < 2; k++) { await page.locator(`${current} .ans`).first().tap(); await page.locator(`${current} [data-next]`).tap(); }
  await send('유뮬이에요');
  assert.equal(await hint.textContent(), '글자를 다시 봅시다.');
  await send('유물이예요');
  assert.equal(await verdict.textContent(), '맞았습니다.');
  await done();
});
