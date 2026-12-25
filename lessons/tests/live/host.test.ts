// 교사 화면(/live/host/)을 교실에서 쓰는 대로 눌러 본다. 화면 만들기와 학생 화면은 pages.test.ts 가 본다.
// 시험용 차시로 연습 모드 사이트를 한 번 빌드하고(.cache/tests/live-host-<pid>/) Chromium 으로 연다. Chromium 이 없으면 건너뛴다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { ROOT } from '#lib/content.ts';
import { FIXTURES, buildSite, noChromium } from '../contract/helpers.ts';
import { NO_SERVER, answerAll, crowd, el, lobbyCode, open, roomState, serverLook, shown, until } from './site.ts';
import type { Site } from './site.ts';

const skip = await noChromium();
const OUT = path.join(ROOT, '.cache', 'tests', `live-host-${process.pid}`);

before(() => { if (!skip) buildSite(OUT, { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1', ...NO_SERVER }); });
after(() => fs.rmSync(OUT, { recursive: true, force: true }));

/** 창을 띄운 노트북에서 흔한 크기. 단추 줄이 화면 아래에 붙어 앞뒤 단계의 단추가 같은 자리에 온다. */
const LAPTOP = { width: 1366, height: 650 };

/** 사이트를 열고 일을 시킨 뒤 닫는다. 화면의 오류와 사이트 밖 요청이 없었는지도 본다. */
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

/** 투표 방을 만들어 ② 대기 화면까지 간다 */
async function pollRoom(site: Site, host: Page, options: readonly string[], question = '큰 돌을 옮길 때 가장 힘든 일은 무엇일까요?'): Promise<string> {
  await host.goto(`${site.origin}/live/host/?mode=poll`);
  await host.waitForSelector(shown('setup-poll'));
  await el(host, 'poll-question').fill(question);
  const inputs = el(host, 'poll-options').locator('input');
  for (const [i, option] of options.entries()) await inputs.nth(i).fill(option);
  await host.getByRole('button', { name: '방 만들기' }).click();
  return lobbyCode(host);
}

/** 시험용 차시의 퀴즈로 방을 만들어 ② 대기 화면까지 간다 */
async function quizRoom(site: Site, host: Page, set = '5-2/1/01'): Promise<string> {
  await host.goto(`${site.origin}/live/host/?mode=quiz&set=${encodeURIComponent(set)}`);
  await host.waitForSelector(shown('setup-quiz'));
  await host.getByRole('button', { name: '방 만들기' }).click();
  return lobbyCode(host);
}

const start = (host: Page) => host.getByRole('button', { name: '시작', exact: true });

/** 교실 컴퓨터에서 두 번 누르는 버릇대로: 그 자리에서 gap ms 사이로 두 번 누른다 (단추가 바뀌어도 자리는 그대로다) */
async function pressTwice(host: Page, name: string, gap: number): Promise<void> {
  const button = host.getByRole('button', { name, exact: true });
  await button.click({ trial: true });
  const box = (await button.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await host.mouse.move(x, y);
  await host.mouse.down();
  await host.mouse.up();
  await host.waitForTimeout(gap);
  // 두 번째 누름의 clickCount 는 1 로 둔다: 느리게 두 번 누른 것, 전자칠판에서 두 번 닿은 것이 이렇다
  await host.mouse.down();
  await host.mouse.up();
}

// ───────── 두 번 누르기 (07.1) ─────────

test('시작을 두 번 눌러도 투표가 열려 있고, 둘째 누름이 0명으로 마감하지 않는다', { skip }, () => onSite(async (site) => {
  const host = await site.page(LAPTOP);
  const code = await pollRoom(site, host, ['1점', '2점', '3점', '4점', '5점', '6점']);
  await start(host).dblclick();
  await host.waitForSelector(shown('poll'));
  await host.waitForTimeout(300);
  assert.equal(await host.locator(shown('poll')).count(), 1, '투표가 0명으로 마감되었습니다');
  assert.equal((await roomState(host, code))?.phase, 'live');
  assert.equal(await host.locator('dialog[open]').count(), 0, '마감할지 묻는 창이 저절로 열렸습니다');
}));

test('정답 공개를 두 번 누르면(빠르게, 반 박자 늦게) 한 단계만 넘어간다', { skip }, () => onSite(async (site) => {
  const host = await site.page(LAPTOP);
  const code = await quizRoom(site, host);
  await pressTwice(host, '시작', 400);
  await host.waitForSelector(shown('quiz'));
  await host.waitForTimeout(200);
  assert.equal((await roomState(host, code))?.revealed, false, '시작을 두 번 눌렀더니 정답이 공개되었습니다');
  await pressTwice(host, '정답 공개', 500);
  await host.waitForTimeout(200);
  let state = await roomState(host, code);
  assert.deepEqual([state?.index, state?.revealed], [0, true], '정답을 공개하자마자 다음 문제로 넘어갔습니다');
  await host.getByRole('button', { name: '다음 문제' }).dblclick();
  await until(host, 'quiz-progress', '문제 2 /');
  await host.waitForTimeout(300);
  state = await roomState(host, code);
  assert.deepEqual([state?.index, state?.revealed], [1, false], '다음 문제로 넘어가자마자 정답이 공개되었습니다');
}));

test('검사에 걸려 단계가 바뀌지 않은 누름은 잠그지 않는다', { skip }, () => onSite(async (site) => {
  const host = await site.page(LAPTOP);
  await host.goto(`${site.origin}/live/host/?mode=poll`);
  await host.waitForSelector(shown('setup-poll'));
  const make = host.getByRole('button', { name: '방 만들기' });
  await make.click();
  await until(host, 'alert-poll', '써 주세요');
  assert.equal(await make.getAttribute('aria-disabled'), null);
  await el(host, 'poll-question').fill('무엇을 먼저 할까요?');
  await el(host, 'poll-options').locator('input').nth(0).fill('돌 나르기');
  await el(host, 'poll-options').locator('input').nth(1).fill('땅 다지기');
  await make.click();
  await lobbyCode(host);
}));

test('마감할지는 아무도 내지 않았을 때만 묻고, 마감한 투표는 다시 받을 수 있다', { skip }, () => onSite(async (site) => {
  const host = await site.page(LAPTOP);
  const code = await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  const [a, b] = await crowd(host, code, ['1번', '2번']);
  await start(host).click();
  await host.waitForSelector(shown('poll'));
  const finish = host.getByRole('button', { name: '마감', exact: true });
  await finish.click();
  const ask = host.locator('dialog[open]');
  await ask.waitFor();
  assert.match((await ask.textContent())!, /마감할까요\?[\s\S]*아직 아무도 내지 않았습니다/);
  // 엔터를 눌러도 마감되지 않게 '돌아가기'에 초점이 있다
  assert.equal(await host.evaluate(() => document.activeElement?.textContent), '돌아가기');
  await ask.getByRole('button', { name: '돌아가기' }).click();
  assert.equal((await roomState(host, code))?.phase, 'live');

  await answerAll(host, code, 'r0', [a, b], [0, undefined]);
  await until(host, 'poll-answered', '1 / 2');
  await finish.click();
  await host.waitForSelector(shown('end'));
  assert.equal(await host.locator('dialog[open]').count(), 0, '한 사람이 냈는데도 마감할지 물었습니다');

  // 다시 받기: 같은 회차가 다시 열리고, 먼저 낸 사람의 표는 그대로다
  await host.getByRole('button', { name: '다시 받기' }).click();
  await host.waitForSelector(shown('poll'));
  const state = await roomState(host, code);
  assert.deepEqual([state?.phase, state?.closed, state?.round, state?.counts], ['live', false, 'r0', undefined]);
  await answerAll(host, code, 'r0', [a, b], [undefined, 1]);
  await until(host, 'poll-answered', '2 / 2');
}));

test('퀴즈의 마무리에는 다시 받기가 없다', { skip }, () => onSite(async (site) => {
  const host = await site.page(LAPTOP);
  await quizRoom(site, host);
  await start(host).click();
  await host.waitForSelector(shown('quiz'));
  while (await host.locator(shown('end')).count() === 0) await el(host, 'quiz-next').click();
  assert.equal(await host.getByRole('button', { name: '다시 받기' }).count(), 0);
}));

// ───────── 연습 모드에서는 될 일만 말한다 (07.2) ─────────

test('연습 모드의 대기 화면: 휴대폰이 아직 들어올 수 없다고 크게 말하고, QR 은 띠로 덮고, 새 탭을 여는 단추를 둔다', { skip }, () => onSite(async (site) => {
  const host = await site.page();
  await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  const say = host.getByText('지금은 연습 모드입니다. 학생 휴대폰은 아직 들어올 수 없습니다.', { exact: true });
  assert.equal(await say.isVisible(), true);
  const look = await say.evaluate((p) => ({ size: Number.parseFloat(getComputedStyle(p).fontSize), color: getComputedStyle(p).color }));
  assert.ok(look.size >= 24, `글씨가 ${look.size}px 입니다`);
  assert.equal(look.color, 'rgb(19, 44, 61)', '색 상자 위의 글은 남색이다 (R60)');
  // 다른 기기가 들어오는 방법은 말하지 않는다
  assert.equal(await el(host, 'join-how').isVisible(), false);
  // 새 탭을 여는 단추: 테두리만 있고(으뜸 단추는 '시작' 하나), 높이는 --btn
  const link = host.getByRole('link', { name: '새 탭에서 학생 화면 열기' });
  assert.ok((await link.boundingBox())!.height >= 64);
  assert.deepEqual(await host.locator(`${shown('lobby')} .lv-btn-primary:visible`).allTextContents(), ['시작']);
  // QR 은 남아 있고, 그 가운데를 띠가 덮는다
  const svg = el(host, 'qr').locator('svg'), band = el(host, 'qr-band');
  await svg.waitFor();
  assert.equal((await band.textContent())?.trim(), '아직 찍어도 들어올 수 없습니다');
  const q = (await svg.boundingBox())!, b = (await band.boundingBox())!;
  assert.ok(b.x <= q.x && b.x + b.width >= q.x + q.width, '띠가 QR 의 너비를 다 덮지 않습니다');
  assert.ok(b.y > q.y && b.y + b.height < q.y + q.height && b.height >= q.height * 0.2, `띠 ${b.height}px / QR ${q.height}px`);
}));

test('서버가 있는 사이트의 대기 화면에는 연습 모드의 말과 띠가 없고, 들어오는 방법이 있다', { skip }, () => onSite(async (site) => {
  await serverLook(site);
  const host = await site.page();
  await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  assert.equal(await el(host, 'practice-how').isVisible(), false);
  assert.equal(await el(host, 'qr-band').isVisible(), false);
  assert.equal(await el(host, 'join-how').isVisible(), true);
}));
