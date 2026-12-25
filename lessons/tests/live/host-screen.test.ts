// 교사 화면이 교실 TV 와 노트북에서 어떻게 보이는지: 글씨의 크기, 단추 줄 위에 다 들어오는지, 대기 화면, 머리에서 여는 창.
// 시험용 차시로 연습 모드 사이트를 한 번 빌드하고(.cache/tests/live-host-screen-<pid>/) Chromium 으로 연다. Chromium 이 없으면 건너뛴다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { ROOT } from '#lib/content.ts';
import type { Question } from '#lib/live/model.ts';
import { OX_CHOICES } from '#lib/live/validate.ts';
import { FIXTURES, buildSite, noChromium } from '../contract/helpers.ts';
import { NO_SERVER, answerAll, closeRoom, crowd, el, focused, noSideScroll, open, ownQuizRoom, places, pollRoom, qrPath, quizRoom, serverLook, shown, startButton, until } from './site.ts';
import type { Site } from './site.ts';

const skip = await noChromium();
const OUT = path.join(ROOT, '.cache', 'tests', `live-host-screen-${process.pid}`);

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

/** 교실의 화면들: 교실 TV, 노트북을 꽉 채운 크기와 창으로 연 크기 (브라우저의 틀을 뺀 높이) */
const SCREENS = [[1920, 1080], [1600, 900], [1440, 900], [1536, 730], [1366, 768], [1366, 650], [1280, 600]] as const;
const LAPTOP = { width: 1366, height: 650 };

/** 화면의 크기를 바꾸고 다시 그려지기를 기다린다 */
async function resize(page: Page, width: number, height: number): Promise<string> {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return `${width}×${height}`;
}

/** 초점이 그 칸에 있는가 */
const holds = (page: Page, name: string) => el(page, name).evaluate((node) => node === document.activeElement);

/** 한 반의 이름 */
const NAMES = Array.from({ length: 28 }, (_, i) => (i % 5 === 4 ? ['해모둠', '달모둠', '별모둠', '구름모둠', '바람모둠'][Math.floor(i / 5) % 5] : `${i + 1}번`));

const LONG: Question = {
  kind: 'choice', text: '사람이 살기 시작한 뒤로 처음 금속으로 도구를 만들어 쓰기 시작한 때를 무엇이라고 부르나요? 알맞은 것을 고릅시다.',
  choices: ['주먹도끼를 쓰던 구석기 시대', '청동으로 도구를 만든 청동기 시대', '빗살무늬 토기를 쓴 신석기 시대', '쇠로 농사 도구를 만든 철기 시대'], answer: 1,
  explain: '돌로만 도구를 만들던 때가 지나고, 구리에 주석을 섞은 청동으로 거울과 검을 만들었습니다. 그래서 이때를 청동기 시대라고 부릅니다. 농사 도구는 여전히 돌과 나무로 만들었습니다.',
};
const OX: Question = { kind: 'ox', text: '고인돌은 커다란 돌로 만든 무덤입니다.', choices: [...OX_CHOICES], answer: 0, explain: '고인돌은 커다란 돌로 만든 무덤이 맞습니다.' };

// ───────── 물음과 보기 (07.3) ─────────

test('두 줄 물음과 긴 보기 넷: 정답을 공개해도 물음·막대·풀이가 일곱 크기의 화면에서 모두 단추 줄 위에 있고, 글씨가 크다', { skip }, () => onSite(async (site) => {
  const host = await site.page();
  const code = await ownQuizRoom(site, host, [LONG]);
  const uids = await crowd(host, code, NAMES);
  await startButton(host).click();
  await host.waitForSelector(shown('quiz'));
  await answerAll(host, code, 'r0', uids, uids.map((_, i) => i % 4));
  await until(host, 'quiz-answered', '28 / 28');
  const open = new Map<string, number>();
  for (const [w, h] of SCREENS) {
    const size = await resize(host, w, h);
    open.set(size, (await places(host, '.lv-question')).at[0]!.size);
  }
  await host.getByRole('button', { name: '정답 공개' }).click();
  await el(host, 'quiz-explain').waitFor();
  for (const [w, h] of SCREENS) {
    const size = await resize(host, w, h);
    const { bar, at: [question, bars, explain, label, count] } = await places(host, '.lv-question', '[data-el="quiz-bars"]', '[data-el="quiz-explain"]', '.lv-bar-label', '.lv-bar-count');
    assert.ok(question!.top >= 0 && bars!.top >= question!.bottom && explain!.top >= bars!.bottom, `${size}: 물음, 막대, 풀이의 차례`);
    assert.ok(explain!.bottom <= bar, `${size}: 풀이의 아래 ${Math.round(explain!.bottom)}px, 단추 줄의 위 ${Math.round(bar)}px`);
    // TV 에 띄우는 글의 가장 작은 크기: 보기 28px, 사람 수와 풀이 24px
    assert.ok(label!.size >= 28 && count!.size >= 24 && explain!.size >= 24, `${size}: 보기 ${label!.size} · 사람 수 ${count!.size} · 풀이 ${explain!.size}`);
    // 정답을 공개하는 순간 물음의 글씨가 바뀌면 눈이 길을 잃는다
    assert.equal(question!.size, open.get(size), `${size}: 공개하기 앞과 뒤의 물음 크기`);
    assert.equal(await noSideScroll(host), true, `${size}: 옆으로 넘칩니다`);
  }
  // 1920×1080 에서는 창의 너비를 따라 커진다: 물음 80px, 보기 46px, 명수와 풀이 32px 언저리
  await resize(host, 1920, 1080);
  const { at: [question, label, explain] } = await places(host, '.lv-question', '.lv-bar-label', '[data-el="quiz-explain"]');
  assert.ok(question!.size >= 72 && label!.size >= 44 && explain!.size >= 32, `물음 ${question!.size} · 보기 ${label!.size} · 풀이 ${explain!.size}`);
}));

test('보기 여섯 개의 투표: 두 줄 물음과 막대 여섯 줄이 일곱 크기의 화면에서 모두 단추 줄 위에 있다', { skip }, () => onSite(async (site) => {
  const host = await site.page();
  await pollRoom(site, host, ['큰 돌을 떼어 내는 일', '돌을 먼 곳까지 옮기는 일', '받침돌을 세우는 일', '덮개돌을 올리는 일', '사람을 많이 모으는 일', '먹을 것을 마련하는 일'],
    '큰 돌을 떼어 내서 고인돌을 만들기까지 여러 가지 일 가운데 가장 힘든 일은 무엇이었을까요?');
  await startButton(host).click();
  await host.waitForSelector(shown('poll'));
  for (const [w, h] of SCREENS) {
    const size = await resize(host, w, h);
    const { bar, at: [question, bars, label] } = await places(host, '.lv-question', '[data-el="poll-bars"]', '.lv-bar-label');
    assert.ok(question!.top >= 0 && bars!.bottom <= bar, `${size}: 막대의 아래 ${Math.round(bars!.bottom)}px, 단추 줄의 위 ${Math.round(bar)}px`);
    assert.ok(label!.size >= 28, `${size}: 보기의 글씨 ${label!.size}px`);
    assert.equal(await noSideScroll(host), true, `${size}: 옆으로 넘칩니다`);
  }
}));

test('보기의 자리: 셋까지는 한 줄에 하나, 넷은 두 줄에 둘씩. ×는 ○만큼 크게 보이고 글은 그대로다', { skip }, () => onSite(async (site) => {
  const host = await site.page();
  await ownQuizRoom(site, host, [OX, LONG]);
  await startButton(host).click();
  await host.waitForSelector(shown('quiz'));
  await host.getByRole('button', { name: '정답 공개' }).click();
  await el(host, 'quiz-explain').waitFor();
  const look = () => el(host, 'quiz-bars').locator('.lv-bar').evaluateAll((rows) => rows.map((row) => {
    const r = row.getBoundingClientRect(), tag = row.querySelector<HTMLElement>('.lv-tag')?.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), tag: tag ? tag.width > 0 && tag.right <= r.right && tag.bottom <= r.bottom : false };
  }));
  let rows = await look();
  assert.equal(new Set(rows.map((r) => r.x)).size, 1, '○ × 는 한 줄에 하나씩');
  assert.deepEqual(rows.map((r) => r.tag), [true, false], "'정답' 표가 상자 안에 보여야 한다");
  // 글은 그대로 두고 기호의 크기만 맞춘다: 글꼴의 ×는 ○의 3분의 2 크기다
  assert.deepEqual(await el(host, 'quiz-bars').locator('.lv-bar-label').allTextContents(), [...OX_CHOICES]);
  const [yes, no] = await el(host, 'quiz-bars').locator('.lv-ox').evaluateAll((marks) => marks.map((m) => Number.parseFloat(getComputedStyle(m).fontSize)));
  assert.ok(Math.abs(no / yes - 1.5) < 0.02, `○ ${yes}px, × ${no}px`);
  await host.getByRole('button', { name: '다음 문제' }).click();
  await until(host, 'quiz-progress', '2 / 2');
  rows = await look();
  assert.deepEqual([new Set(rows.map((r) => r.x)).size, new Set(rows.map((r) => r.y)).size], [2, 2], '보기 넷은 2열 2행');
}));

test("'전체 화면' 단추: 누르면 화면을 가득 채우고, 다시 누르면 돌아온다", { skip }, () => onSite(async (site) => {
  const host = await site.page();
  await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  const full = el(host, 'fullscreen');
  assert.equal((await full.textContent())?.trim(), '전체 화면');
  await full.click();
  await until(host, 'fullscreen', '끝내기');
  assert.equal(await host.evaluate(() => document.fullscreenElement === document.documentElement), true);
  await full.click();
  await host.waitForFunction(() => document.querySelector('[data-el="fullscreen"]')?.textContent === '전체 화면');
}));

// ───────── ② 대기 화면 (07.4, 07.8) ─────────

test('28명의 이름이 노트북 화면에서도 단추 줄 위에 다 보이고, QR 은 오른쪽 칸을 다 쓴다', { skip }, () => onSite(async (site) => {
  await serverLook(site);
  const host = await site.page();
  const code = await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  await crowd(host, code, NAMES);
  await until(host, 'lobby-count', '28명');
  await el(host, 'qr').locator('svg').waitFor();
  for (const [w, h] of SCREENS) {
    const size = await resize(host, w, h);
    const { bar, at: [qr, name, url, people] } = await places(host, '[data-screen-name="lobby"] .lv-qr', '[data-el="chips"] .lv-chip-name', '[data-el="join-url"]', '.lv-people');
    // 가장 낮은 창(1280×600)만 마지막 한 줄이 단추 줄에 걸린다
    if (h > 600) assert.ok(name!.bottom <= bar, `${size}: 마지막 이름의 아래 ${Math.round(name!.bottom)}px, 단추 줄의 위 ${Math.round(bar)}px`);
    assert.ok(name!.size >= 24, `${size}: 이름의 글씨 ${name!.size}px`);
    assert.ok(url!.size >= 40, `${size}: 손으로 치는 주소 ${url!.size}px`);
    // min(40vw, 62vh). 낮은 창에서도 372px 아래로 내려가지 않는다
    assert.ok(Math.abs(qr!.width - Math.min(w * 0.4, h * 0.62)) < 2, `${size}: QR ${qr!.width}px`);
    assert.ok(qr!.width > 0 && people!.width > 0 && qr!.bottom <= bar, `${size}: QR 의 아래 ${Math.round(qr!.bottom)}px`);
    assert.equal(await noSideScroll(host), true, `${size}: 옆으로 넘칩니다`);
  }
  // 태블릿을 세운 화면과 휴대폰에서도 옆으로 넘치지 않는다
  for (const [w, h] of [[820, 1180], [360, 740]] as const) assert.equal((await resize(host, w, h)) !== '' && await noSideScroll(host), true, `${w}×${h}: 옆으로 넘칩니다`);
}));

test("'내보내기'는 이름을 눌러야 나온다. 내보낸 뒤에는 다음 사람의 이름에 초점이 있다", { skip }, () => onSite(async (site) => {
  const host = await site.page();
  const code = await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  await crowd(host, code, ['1번', '2번', '3번']);
  await until(host, 'lobby-count', '3명');
  const outs = el(host, 'chips').getByRole('button', { name: '내보내기' });
  assert.equal(await outs.count(), 0);
  await el(host, 'chips').getByRole('button', { name: '1번', exact: true }).click();
  assert.equal(await outs.count(), 1);
  assert.ok((await outs.boundingBox())!.height >= 44);
  // 다른 이름을 누르면 옮겨 간다: 한 번에 한 사람만 내보낼 수 있다
  await el(host, 'chips').getByRole('button', { name: '2번', exact: true }).click();
  assert.equal(await outs.count(), 1);
  // 두 번 눌러도 한 사람만 나간다
  await el(host, 'chips').getByRole('button', { name: '2번 내보내기' }).dblclick();
  await until(host, 'lobby-count', '2명');
  await host.waitForTimeout(200);
  assert.deepEqual(await el(host, 'chips').locator('.lv-chip-name').allTextContents(), ['1번', '3번']);
  // 키보드로: 이름에서 엔터, 다음 단추에서 엔터
  await el(host, 'chips').getByRole('button', { name: '1번', exact: true }).focus();
  await host.keyboard.press('Enter');
  await host.keyboard.press('Tab');
  assert.equal(await focused(host), '1번 내보내기');
  await host.keyboard.press('Enter');
  await until(host, 'lobby-count', '1명');
  assert.equal(await focused(host), '3번');
}));

test('참여 방법과 들어온 사람: 어느 단계에서나, 이어 연 방에서도 머리의 단추로 다시 본다', { skip }, () => onSite(async (site) => {
  await serverLook(site);
  const host = await site.page(LAPTOP);
  const code = await quizRoom(site, host);
  await crowd(host, code, NAMES);
  await until(host, 'lobby-count', '28명');
  const joinUrl = `${site.origin}/live/join/?code=${code}`;
  const way = host.locator('#lv-way-window'), people = host.locator('#lv-people-window');
  const look = async (stage: string) => {
    await host.getByRole('button', { name: '참여 방법 보기' }).click();
    await way.locator('svg[role="img"]').waitFor();
    assert.equal(await way.locator('[data-way="qr"] path').getAttribute('d'), await qrPath(joinUrl), `${stage}: 창의 QR`);
    const box = (await way.locator('[data-way="qr"]').boundingBox())!;
    // 화면 높이의 70%. 창이 화면 안에 다 들어온다
    assert.ok(Math.abs(box.height - LAPTOP.height * 0.7) < 2, `${stage}: QR ${box.height}px`);
    const win = (await way.boundingBox())!;
    assert.ok(win.y >= 0 && win.y + win.height <= LAPTOP.height && win.x >= 0 && win.x + win.width <= LAPTOP.width, `${stage}: 창 ${JSON.stringify(win)}`);
    assert.equal(((await way.locator('[data-way="code"]').textContent()) ?? '').replace(/\s/g, ''), code);
    assert.equal(await way.locator('[data-way="how"]').isVisible(), true);
    // 주소 복사와 QR 그림 저장 (결석한 아이, 다른 반에 보낼 때)
    assert.equal(await way.getByRole('button', { name: /주소 복사/ }).isVisible(), true, `${stage}: 주소 복사`);
    await host.keyboard.press('Escape');
    assert.equal(await way.isVisible(), false);
    // 닫으면 초점이 연 단추로 돌아온다
    assert.ok((await focused(host)).includes('참여 방법 보기'), stage);
    await host.getByRole('button', { name: '들어온 사람 보기' }).click();
    assert.equal(await people.locator('.lv-chip-name').count(), 28, stage);
    await people.getByRole('button', { name: '닫기' }).click();
    assert.equal(await people.isVisible(), false);
  };
  await look('대기');
  await startButton(host).click();
  await host.waitForSelector(shown('quiz'));
  await look('진행');
  // 창을 닫았다 다시 연 교사: 이어 연 방은 대기 화면을 지나지 않는다. 그래도 QR 이 있어야 한다.
  await host.reload();
  await host.waitForSelector(shown('resume'));
  await host.getByRole('button', { name: '이어서 하기' }).click();
  await host.waitForSelector(shown('quiz'));
  await look('이어 연 방');
  while (await host.locator(shown('end')).count() === 0) await el(host, 'quiz-next').click();
  await look('마무리');
  await closeRoom(host);
  assert.equal(await host.getByRole('button', { name: '참여 방법 보기' }).count(), 0, '닫은 방의 코드가 머리에 남아 있습니다');
}));

test('연습 모드의 참여 방법 창: 들어올 수 없는 QR 을 내주지 않는다', { skip }, () => onSite(async (site) => {
  const host = await site.page();
  await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  await host.getByRole('button', { name: '참여 방법 보기' }).click();
  const way = host.locator('#lv-way-window');
  await way.locator('svg[role="img"]').waitFor();
  assert.equal(await way.locator('[data-way="band"]').isVisible(), true);
  assert.equal(await way.locator('[data-way="how"]').isVisible(), false);
  assert.equal(await way.getByRole('link', { name: '새 탭에서 학생 화면 열기' }).isVisible(), true);
  assert.equal(await way.getByRole('button', { name: /주소 복사/ }).count(), 0);
}));

test('대기 화면의 말: 노트북과 태블릿도 들어올 수 있게 짧은 주소(/j)를 크게 적는다', { skip }, () => onSite(async (site) => {
  await serverLook(site);
  const host = await site.page();
  await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  const how = ((await el(host, 'join-how').textContent()) ?? '').replace(/\s+/g, ' ').trim();
  assert.equal(how, `태블릿·노트북·휴대폰으로 QR을 찍거나, 주소 칸에 ${new URL(site.origin).host}/j 를 치고 코드를 넣습니다`);
}));

test('물음을 쓰는 화면은 열자마자 칠 수 있다. 터치 기기에서는 글자판이 올라오지 않게 제목에 둔다', { skip }, () => onSite(async (site) => {
  const host = await site.page();
  await host.goto(`${site.origin}/live/host/?mode=poll`);
  await host.waitForSelector(shown('setup-poll'));
  assert.equal(await holds(host, 'poll-question'), true);
  await host.keyboard.type('무엇을 먼저 할까요?');
  assert.equal(await el(host, 'poll-question').inputValue(), '무엇을 먼저 할까요?');
  await host.goto(`${site.origin}/live/host/?mode=board`);
  await host.waitForSelector(shown('setup-board'));
  assert.equal(await holds(host, 'board-prompt'), true);
  // 손가락으로 쓰는 기기
  const touch = await site.page();
  await touch.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => (query.includes('pointer: fine') ? { ...real('not all'), matches: false } : real(query));
  });
  await touch.goto(`${site.origin}/live/host/?mode=poll`);
  await touch.waitForSelector(shown('setup-poll'));
  assert.equal(await focused(touch), '무엇을 물을까요?');
}));

// ───────── 화면 꺼짐 (07.16) ─────────

test('방을 연 동안에만 화면이 꺼지지 않게 붙든다', { skip }, () => onSite(async (site) => {
  const host = await site.page();
  await host.addInitScript(() => {
    const locks = { asked: 0, released: 0 };
    Object.assign(window, { locks });
    const request = async () => { locks.asked++; return { released: false, release: async () => { locks.released++; } }; };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  const locks = () => host.evaluate(() => (window as unknown as { locks: { asked: number; released: number } }).locks);
  await host.goto(`${site.origin}/live/host/?mode=poll`);
  await host.waitForSelector(shown('setup-poll'));
  assert.deepEqual(await locks(), { asked: 0, released: 0 }, '방을 열기 전에는 붙들지 않는다');
  await pollRoom(site, host, ['돌 나르기', '땅 다지기']);
  assert.deepEqual(await locks(), { asked: 1, released: 0 });
  await closeRoom(host);
  assert.deepEqual(await locks(), { asked: 1, released: 1 }, '방을 닫으면 놓는다');
}));
