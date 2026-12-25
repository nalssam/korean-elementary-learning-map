// 의견의 벽(교사 화면): 벽에 붙는 것, 붙잡아 둔 것, 가린 것, 새 의견을 기다리게 하는 때, 한 편 크게 보기.
// 시험용 차시로 연습 모드 사이트를 한 번 빌드하고(.cache/tests/live-host-wall-<pid>/) Chromium 으로 연다. Chromium 이 없으면 건너뛴다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { ROOT } from '#lib/content.ts';
import { FIXTURES, buildSite, noChromium } from '../contract/helpers.ts';
import { NO_SERVER, boardRoom, crowd, el, focused, noSideScroll, open, places, postAll, shown, startButton, until } from './site.ts';
import type { Site } from './site.ts';

const skip = await noChromium();
const OUT = path.join(ROOT, '.cache', 'tests', `live-host-wall-${process.pid}`);

before(() => { if (!skip) buildSite(OUT, { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1', ...NO_SERVER }); });
after(() => fs.rmSync(OUT, { recursive: true, force: true }));

async function onSite(run: (site: Site) => Promise<void>): Promise<void> {
  const site = await open(OUT);
  try {
    await run(site);
    assert.deepEqual(site.errors, []);
    assert.deepEqual(site.outside, []);
  } finally {
    await site.close();
  }
}

/** 의견 모으기를 시작한 교사 화면 */
async function wallOf(site: Site, people: number, size = { width: 1366, height: 768 }) {
  const host = await site.page(size);
  const code = await boardRoom(site, host);
  const uids = await crowd(host, code, Array.from({ length: people }, (_, i) => `${i + 1}번`));
  await startButton(host).click();
  await host.waitForSelector(shown('board'));
  // 마우스는 벽에서 먼 곳에 둔다 (벽 위에 있으면 자리를 지킨다)
  await host.mouse.move(2, 2);
  return { host, code, uids };
}
const cards = (host: Page) => el(host, 'wall').locator('.lv-card-text').allTextContents();
const texts = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `${from + i}번째로 낸 생각`);

// ───────── 넓은 화면을 다 쓴다 (07.3) ─────────

test('편수가 늘면 3열, 4열, 5열로 는다. 의견 64편의 벽은 화면 세 장 안에 들고 글씨는 22px 아래로 내려가지 않는다', { skip }, () => onSite(async (site) => {
  const { host, code, uids } = await wallOf(site, 32, { width: 1920, height: 1080 });
  const some = ['돌을 직접 만져 보고 싶어요', '덮개돌 위에 올라가 보고 싶지만 문화유산이라 하면 안 될 것 같아요', '사진을 찍고 그림으로 그려 보고 싶어요', '그때 사람들은 왜 이렇게 큰 돌을 썼는지 물어보고 싶습니다', '무덤 안에 무엇이 있었는지 궁금해요', '밧줄로 끌어 보고 몇 명이 필요한지 세어 보고 싶습니다'];
  const long = Array.from({ length: 64 }, (_, i) => some[i % some.length]);
  const columns = () => el(host, 'wall').locator('.lv-card').evaluateAll((list) => new Set(list.map((c) => Math.round(c.getBoundingClientRect().x))).size);
  for (const [n, want] of [[6, 3], [16, 4], [64, 5]] as const) {
    await postAll(host, code, uids, long.slice(0, n));
    await until(host, 'board-count', `의견 ${n}개`);
    assert.equal(await columns(), want, `${n}편`);
  }
  for (const [width, height, sheets] of [[1920, 1080, 3], [1440, 900, 3.1], [1366, 768, 3.6], [1280, 600, 5]] as const) {
    await host.setViewportSize({ width, height });
    await host.waitForTimeout(60);
    const doc = await host.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(doc <= height * sheets, `${width}×${height}: 벽의 높이 ${doc}px`);
    const { at: [card] } = await places(host, '.lv-card-text');
    assert.ok(card!.size >= 22, `${width}×${height}: 글씨 ${card!.size}px`);
    assert.equal(await noSideScroll(host), true);
  }
}));

// ───────── 새 의견이 맨 위에 (07.15) ─────────

test('새 의견은 맨 위에 붙고 2초 동안 굵은 테두리를 둔다. 벽 위에 마우스가 있으면 자리를 옮기지 않고 단추로 알린다', { skip }, () => onSite(async (site) => {
  const { host, code, uids } = await wallOf(site, 10);
  await postAll(host, code, uids.slice(0, 3), texts(3));
  await until(host, 'board-count', '3개');
  assert.deepEqual(await cards(host), ['3번째로 낸 생각', '2번째로 낸 생각', '1번째로 낸 생각']);
  await host.waitForFunction(() => document.querySelectorAll('.lv-card.is-new').length === 0);

  await postAll(host, code, uids.slice(3, 4), texts(1, 4), 10);
  await until(host, 'board-count', '4개');
  assert.equal((await cards(host))[0], '4번째로 낸 생각');
  const fresh = host.locator('.lv-card.is-new');
  assert.equal(await fresh.count(), 1);
  const borders = await host.locator('.lv-card').evaluateAll((list) => list.slice(0, 2).map((c) => [getComputedStyle(c).borderTopWidth, getComputedStyle(c).borderTopColor].join(' ')));
  assert.deepEqual(borders, ['4px rgb(19, 44, 61)', '4px rgba(0, 0, 0, 0)'], '새 카드에만 남색 테두리');
  await host.waitForFunction(() => document.querySelectorAll('.lv-card.is-new').length === 0, undefined, { timeout: 4000 });

  // 화면을 다시 열면 있던 의견이 모두 새것처럼 반짝이지 않는다
  await host.reload();
  await host.getByRole('button', { name: '이어서 하기' }).click();
  await until(host, 'board-count', '4개');
  await host.mouse.move(2, 2);
  assert.equal(await fresh.count(), 0);

  // 교사가 '가리기'를 누르려고 카드 위에 마우스를 올려 두었다. 그사이 새 의견 둘이 온다.
  const target = el(host, 'wall').locator('.lv-card', { hasText: '2번째로 낸 생각' });
  const before = (await target.boundingBox())!;
  await host.mouse.move(before.x + before.width / 2, before.y + 20);
  await postAll(host, code, uids.slice(4, 6), texts(2, 5), 20);
  await until(host, 'board-count', '6개');
  assert.deepEqual(await cards(host), ['4번째로 낸 생각', '3번째로 낸 생각', '2번째로 낸 생각', '1번째로 낸 생각']);
  assert.deepEqual(await target.boundingBox(), before, '카드가 밀렸습니다');
  const more = host.getByRole('button', { name: '새 의견 2개' });
  assert.equal(await more.isVisible(), true);
  // 그 자리에서 누르면 겨냥한 그 의견이 가려진다
  await target.getByRole('button', { name: /^가리기/ }).click();
  await until(host, 'hidden-count', '가린 의견 1개');
  assert.ok(!(await cards(host)).includes('2번째로 낸 생각'));
  await more.click();
  assert.deepEqual((await cards(host)).slice(0, 2), ['6번째로 낸 생각', '5번째로 낸 생각']);
  assert.equal(await more.count(), 0);
}));

test('키보드로 벽을 다니는 동안에도 자리를 지키고, 초점이 벽을 떠나면 새 의견이 붙는다', { skip }, () => onSite(async (site) => {
  const { host, code, uids } = await wallOf(site, 10);
  await postAll(host, code, uids.slice(0, 3), texts(3));
  await until(host, 'board-count', '3개');
  await el(host, 'show-names').focus();
  await host.keyboard.press('Tab');
  assert.equal(await focused(host), '3번째로 낸 생각');
  await postAll(host, code, uids.slice(3, 4), texts(1, 4), 10);
  await until(host, 'board-count', '4개');
  assert.equal((await cards(host)).length, 3);
  assert.equal(await focused(host), '3번째로 낸 생각');
  await host.keyboard.press('Shift+Tab');
  // '새 의견 1개' 단추가 벽 바로 앞에 있다. 누르면 초점은 새 의견으로 간다 (누른 단추는 사라진다).
  assert.equal(await focused(host), '새 의견 1개');
  await host.keyboard.press('Enter');
  assert.equal(await focused(host), '4번째로 낸 생각');
  await postAll(host, code, uids.slice(4, 5), texts(1, 5), 20);
  await until(host, 'board-count', '5개');
  assert.equal((await cards(host)).length, 4);
  await el(host, 'show-names').focus();
  await host.waitForFunction(() => document.querySelectorAll('.lv-card').length === 5);
}));

// ───────── 가린 의견, 확인할 의견 (07.6) ─────────

test('별명은 켜야 보이고, 거친 말이나 전화번호 꼴은 벽에 붙이지 않고 붙잡아 둔다. 바른 글은 붙는다', { skip }, () => onSite(async (site) => {
  const { host, code, uids } = await wallOf(site, 10);
  await postAll(host, code, uids, ['바보 온달 이야기처럼 이 돌에도 이야기가 있을 것 같아요', '010-1234-5678 로 전화해 주세요', '사진을 찍고 싶어요']);
  await until(host, 'board-count', '의견 3개');
  assert.deepEqual(await cards(host), ['사진을 찍고 싶어요', '바보 온달 이야기처럼 이 돌에도 이야기가 있을 것 같아요']);
  assert.equal(await host.locator('.lv-card-name').first().isVisible(), false, '별명이 처음부터 보입니다');
  await host.getByText('별명 보이기').click();
  assert.equal(await host.locator('.lv-card-name').first().isVisible(), true);

  // 붙잡은 것은 수만 보인다. 글은 교사가 펴야 보인다.
  assert.equal((await el(host, 'held-count').textContent())?.trim(), '확인할 의견 1개');
  assert.equal(await el(host, 'held-list').isVisible(), false);
  await el(host, 'held-count').click();
  assert.equal(await el(host, 'held-list').isVisible(), true);
  await host.getByRole('button', { name: '벽에 올리기: 1번째 확인할 의견' }).click();
  assert.equal((await cards(host)).length, 3);
  assert.equal(await el(host, 'held-fold').isVisible(), false);
  // 화면을 다시 열어도 교사가 올린 것은 벽에 있다
  await host.reload();
  await host.getByRole('button', { name: '이어서 하기' }).click();
  await until(host, 'board-count', '의견 3개');
  assert.equal((await cards(host)).length, 3);
}));

test('가린 의견은 벽에서 빠져 맨 아래에 별명 없이 접히고, 다시 보이거나 아주 지울 수 있다', { skip }, () => onSite(async (site) => {
  const { host, code, uids } = await wallOf(site, 10);
  await postAll(host, code, uids, texts(4));
  await until(host, 'board-count', '4개');
  // 두 번 눌러도 하나만 가린다: 빠진 자리로 다음 카드가 당겨 올라온다
  await el(host, 'wall').locator('.lv-card').first().getByRole('button', { name: /^가리기/ }).dblclick();
  await until(host, 'hidden-count', '가린 의견 1개');
  await host.waitForTimeout(150);
  assert.deepEqual(await cards(host), ['3번째로 낸 생각', '2번째로 낸 생각', '1번째로 낸 생각']);
  assert.equal(await el(host, 'hidden-list').isVisible(), false, '가린 글이 그대로 보입니다');
  await el(host, 'hidden-count').click();
  const fold = ((await el(host, 'hidden-list').textContent()) ?? '');
  assert.ok(fold.includes('4번째로 낸 생각') && !fold.includes('4번 '), fold);
  await host.getByRole('button', { name: '다시 보이기: 1번째 가린 의견' }).click();
  await host.waitForFunction(() => document.querySelectorAll('.lv-card').length === 4);
  // 지우기: 방의 자료에서 사라진다
  await host.getByRole('button', { name: '가리기: 1번째로 낸 생각' }).click();
  await until(host, 'hidden-count', '가린 의견 1개');
  await el(host, 'hidden-count').click();
  await host.getByRole('button', { name: '지우기: 1번째 가린 의견' }).click();
  await until(host, 'board-count', '의견 3개');
  assert.equal(await host.evaluate(() => Object.values(localStorage).filter((v) => v.includes('1번째로 낸 생각')).length), 0);
}));

// ───────── 한 편 크게 보기 (07.3) ─────────

test('카드를 누르면 크게 보고, 좌우로 넘기고, 그 안에서 가린다', { skip }, () => onSite(async (site) => {
  const { host, code, uids } = await wallOf(site, 10);
  await postAll(host, code, uids, texts(3));
  await until(host, 'board-count', '3개');
  await host.getByRole('button', { name: '3번째로 낸 생각', exact: true }).click();
  const big = el(host, 'post-dialog'), text = el(host, 'post-text');
  assert.equal((await text.textContent())?.trim(), '3번째로 낸 생각');
  assert.ok((await places(host, '[data-el="post-text"]')).at[0]!.size >= 48, '크게 보는 글이 작습니다');
  assert.equal((await el(host, 'post-no').textContent())?.trim(), '의견 1 / 3');
  assert.equal(await el(host, 'post-prev').getAttribute('aria-disabled'), 'true', '맨 앞에서는 앞 의견이 없다');
  await host.getByRole('button', { name: '다음 의견' }).click();
  assert.equal((await text.textContent())?.trim(), '2번째로 낸 생각');
  await host.keyboard.press('ArrowRight');
  assert.equal((await text.textContent())?.trim(), '1번째로 낸 생각');
  await host.keyboard.press('ArrowLeft');
  // 크게 보는 동안 온 의견은 차례를 흔들지 않는다
  await postAll(host, code, uids.slice(5, 6), texts(1, 4), 10);
  await until(host, 'board-count', '4개');
  assert.equal((await el(host, 'post-no').textContent())?.trim(), '의견 2 / 3');
  // 가리면 TV 에서 곧바로 사라지고 다음 것이 나온다
  await big.getByRole('button', { name: '가리기' }).click();
  await until(host, 'hidden-count', '가린 의견 1개');
  assert.equal((await text.textContent())?.trim(), '1번째로 낸 생각');
  await big.getByRole('button', { name: '닫기' }).click();
  assert.equal(await big.isVisible(), false);
  await host.mouse.move(2, 2);
  await host.waitForFunction(() => document.querySelector('.lv-card-text')?.textContent === '4번째로 낸 생각');
}));
