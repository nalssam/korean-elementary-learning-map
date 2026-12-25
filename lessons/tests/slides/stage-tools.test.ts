// 수업 화면의 장 위에 뜨는 도구를 Chromium 으로 열어 눌러 본다. 넘기기와 조작은 stage.test.ts 가 본다.
//  - QR 창 (R25)
//  - 발표자 창: 교사만 보는 창을 따로 연다
//  - 활동 장의 시간 단추
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { ROOT, answerText, loadLesson, scored, slideNotes } from '#lib/content.ts';
import { FIXTURES, noChromium } from '../contract/helpers.ts';
import { SCORED_ID, type StageSite, addTimedSlide, current, jamo, load, stageSite } from './stage-site.ts';
import { DESK_COPY, QR_COPY, STAGE_COPY } from '#src/components/slides/copy.ts';
import { studentPages } from '#src/components/slides/qr.ts';
import QRCode from 'qrcode';

const OUT = path.join(ROOT, '.cache', 'tests', `slides-stage-tools-${process.pid}`);
const skip = await noChromium();
let browser: Browser;
let s: StageSite; // 이 파일의 시험이 같이 쓰는 사이트. 한 번만 빌드한다.
before(async () => {
  if (skip) return;
  browser = await (await import('playwright')).chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  s = await stageSite(path.join(OUT, 'site'), content());
});
after(async () => { await browser?.close(); await s?.close(); fs.rmSync(OUT, { recursive: true, force: true }); });

/** 이 파일의 명세: 시험용 명세에 시간을 재는 활동 장을 하나 넣는다 */
const ACTIVITY = 3;
function content(): string {
  const dir = path.join(OUT, 'content');
  fs.cpSync(FIXTURES, dir, { recursive: true });
  assert.equal(addTimedSlide(dir, { layout: 'activity', title: '돌을 쌓아 봅시다', instructions: ['돌을 셉니다.', '돌을 쌓습니다.'], minutes: 4, materials: ['돌'] }), ACTIVITY);
  return dir;
}

/** QR 그림(SVG path)을 칸 배열로 되읽는다 (Qr.astro 는 둘레에 네 칸의 여백을 두고 가로로 이은 검은 칸을 그린다) */
function readQr(d: string, size: number): boolean[][] {
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
    const [x, y, run] = m.slice(1).map(Number);
    for (let i = 0; i < run; i++) grid[y - 4][x - 4 + i] = true;
  }
  return grid;
}

test('QR 창 (R25): Q 와 단추로 열고, 학생 페이지의 QR 과 주소만 싣고, Esc·Q·바깥 누르기로 닫는다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    const lesson = loadLesson('5-2/1/02-03');
    const want = studentPages(lesson);
    assert.deepEqual(want.map((p) => p.name), ['확인 퀴즈', '웹 활동']);
    await load(page, `${s.url}/5-2/1/02-03/slides/#2`);
    const layer = page.locator('.qr-layer');
    assert.equal(await layer.isVisible(), false);
    await page.keyboard.press('q');
    assert.equal(await layer.isVisible(), true);
    assert.equal(await page.locator('.qr-heading').textContent(), QR_COPY.heading);
    // 이름, QR, 주소. 주소는 차시 안내 페이지와 같은 absoluteUrl()
    assert.deepEqual(await page.locator('.qr-name').allTextContents(), want.map((p) => p.name));
    assert.deepEqual(await page.locator('.qr-addr').allTextContents(), want.map((p) => p.url));
    const kit = fs.readFileSync(path.join(s.out, '5-2', '1', '02-03', 'index.html'), 'utf8');
    for (const p of want) assert.ok(kit.replace(/<[^>]+>/g, '').includes(p.url), `안내 페이지에 같은 주소가 없습니다: ${p.url}`);
    // 주소는 '/' 뒤에서만 줄이 바뀐다: '/' 사이의 조각마다 줄바꿈 없는 덩이이고, 그 사이에만 <wbr> 이 있다 (C3-10)
    for (const addr of await page.locator('.qr-addr').all()) {
      const parts = await addr.locator('.url-part').allTextContents();
      assert.ok(parts.length > 1 && parts.slice(0, -1).every((t) => t.endsWith('/')), `주소 조각: ${parts.join(' | ')}`);
      assert.equal(await addr.locator('.url-part').first().evaluate((e) => getComputedStyle(e).whiteSpace), 'nowrap');
    }
    // QR 을 칸 배열로 되읽어 그 주소를 담은 QR 과 견준다 (주소를 바꾸면 칸이 달라진다)
    const paths = await page.locator('.qr-layer .qr-ink').evaluateAll((els) => els.map((e) => e.getAttribute('d')!));
    assert.equal(paths.length, want.length);
    want.forEach((p, i) => {
      const { modules } = QRCode.create(p.url, { errorCorrectionLevel: 'M' });
      const expect = Array.from({ length: modules.size }, (_, y) => Array.from({ length: modules.size }, (_, x) => !!modules.get(y, x)));
      assert.deepEqual(readQr(paths[i], modules.size), expect, `${p.name} QR 이 주소와 맞지 않습니다`);
    });
    // 교실 뒤에서도 찍히게 크게: 1920 × 1080 에서 한 변 360px 넘게. 장 위에 뜨고, 바깥 주소를 부르지 않는다
    for (const r of await page.locator('.qr-layer .qr').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))) assert.ok(r >= 360, `QR ${r}px`);
    // 열려 있는 동안 다른 글쇠는 장을 넘기지 않는다
    await page.keyboard.press('ArrowRight');
    assert.equal(new URL(page.url()).hash, '#2');
    await page.keyboard.press('Escape');
    assert.equal(await layer.isVisible(), false);
    assert.equal(new URL(page.url()).pathname, '/5-2/1/02-03/slides/', 'Esc 가 차시 안내로 나갔습니다');
    await page.keyboard.press('q');
    await page.keyboard.press('q');
    assert.equal(await layer.isVisible(), false);
    // 조작 단추로 열고, 창 바깥을 누르면 닫힌다 (장은 넘어가지 않는다)
    await page.mouse.move(900, 500); await page.mouse.move(960, 540, { steps: 4 });
    const btn = page.locator('[data-act="qr"]');
    assert.equal(await btn.locator('span').textContent(), STAGE_COPY.qr);
    await btn.click();
    assert.equal(await layer.isVisible(), true);
    await page.mouse.click(30, 540);
    assert.equal(await layer.isVisible(), false);
    assert.equal(new URL(page.url()).hash, '#2');
    // 닫기 단추
    await page.keyboard.press('q');
    await page.locator('.qr-close').click();
    assert.equal(await layer.isVisible(), false);
    // 준비된 학생 페이지가 없으면 싣지 않는다 (확인 퀴즈는 형식이 모든 차시에 요구하므로 실제로는 늘 하나 이상이다)
    const bare = { ...lesson, quiz: { items: [] }, assets: { ...lesson.assets, web_activity: { state: 'planned' } } } as unknown as typeof lesson;
    assert.deepEqual(studentPages(bare), []);
  } finally { await page.close(); }
});

test('활동 장의 시간 단추는 시계가 켜기 전에는 누르기를 받지 않는다: 누르면 곁의 글처럼 다음 장으로 간다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await load(page, `${s.url}/${SCORED_ID}/slides/#${ACTIVITY}`);
    const button = page.locator(`#s${ACTIVITY} button[data-timer]`);
    assert.equal(await button.getAttribute('data-seconds'), '240');
    assert.equal(await button.isDisabled(), true);
    const box = (await button.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(new URL(page.url()).hash, `#${ACTIVITY + 1}`);
  } finally { await page.close(); }
});

test('발표자 창 (P·ㅔ): 교사만 보는 창이 따로 열려 지금 장·다음 장·메모·지난 시간을 보이고, 두 창이 같은 장에 머문다', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } });
  const asked: string[] = [];
  ctx.on('request', (r) => asked.push(r.url()));
  const page = await ctx.newPage();
  const quiz = 4;
  const one = loadLesson(SCORED_ID);
  const answer = answerText(one.quiz.items[0]);
  const openDesk = async (from: Page) => {
    const [desk] = await Promise.all([from.waitForEvent('popup'), from.keyboard.press('p')]);
    await desk.locator('.slide.is-now').waitFor();
    return desk;
  };
  const now = (desk: Page) => desk.locator('.slide.is-now').getAttribute('data-no').then(Number);
  try {
    await load(page, `${s.url}/${SCORED_ID}/slides/#${quiz - 1}`);
    assert.equal(await page.locator('[data-act="desk"] span').textContent(), STAGE_COPY.desk);
    const desk = await openDesk(page);
    assert.equal(await desk.title(), DESK_COPY.title(one.title));
    // 지금 장과 다음 장만 작게 보인다. 조작 단추와 아이들 화면의 메모 창은 없다
    assert.deepEqual(await desk.locator('.slide').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => Number((e as HTMLElement).dataset.no))), [quiz - 1, quiz]);
    assert.deepEqual(await desk.locator('.desk-label').allTextContents(), [DESK_COPY.now, DESK_COPY.next]);
    assert.equal(await desk.locator('.hud').isVisible(), false);
    assert.equal(await desk.locator('.desk-tip').textContent(), DESK_COPY.tip);
    assert.deepEqual(await desk.locator('.desk-body li').allTextContents(), slideNotes(one, quiz - 1));
    assert.ok(await desk.locator('.desk-body').evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize)) >= 24);
    // 수업 화면을 넘기면 따라온다. 퀴즈의 정답은 아이들 화면보다 먼저 메모에 보이고, 드러났는지는 지금 장에 보인다
    await page.keyboard.press('ArrowRight');
    await desk.locator(`.slide.is-now[data-no="${quiz}"]`).waitFor();
    assert.equal(await desk.locator('.desk-tip').isVisible(), false);
    assert.ok((await desk.locator('.desk-body').textContent())!.includes(answer));
    assert.equal(await desk.locator('.slide.is-now').getAttribute('data-revealed'), 'false');
    // 발표자 창에서 누른 글쇠와 단추는 수업 화면을 넘긴다 (리모컨은 앞에 있는 창에만 글쇠를 보낸다)
    await desk.keyboard.press('PageDown');
    await desk.locator('.slide.is-now[data-revealed="true"]').waitFor();
    assert.equal(await page.locator(`#s${quiz}`).getAttribute('data-revealed'), 'true');
    await desk.getByRole('button', { name: STAGE_COPY.next }).click();
    await desk.locator(`.slide.is-now[data-no="${quiz + 1}"]`).waitFor();
    assert.equal(await current(page), quiz + 1);
    assert.equal(await desk.locator('.desk-label.is-next').textContent(), DESK_COPY.last);
    await desk.keyboard.press('b');
    await page.locator('.stage-blank').waitFor();
    // Esc 는 가린 것을 풀기만 하고 수업 화면을 닫지 않는다. 메모(N)는 아이들 화면에 열리지 않는다
    for (const key of ['Escape', 'Escape', 'n', 'ArrowLeft']) await desk.keyboard.press(key);
    await desk.locator(`.slide.is-now[data-no="${quiz}"]`).waitFor();
    assert.equal(new URL(page.url()).pathname, `/${SCORED_ID}/slides/`);
    assert.equal(await page.locator('.stage-blank').isVisible(), false);
    assert.equal(await page.locator('.notes').isVisible(), false);
    // P 를 다시 누르면 새로 열지 않고 열려 있는 창을 그대로 둔다
    await desk.evaluate(() => { (window as unknown as { kept: boolean }).kept = true; });
    await page.keyboard.press('p');
    await page.waitForTimeout(300);
    assert.equal(ctx.pages().length, 2);
    assert.equal(await desk.evaluate(() => (window as unknown as { kept?: boolean }).kept), true);
    // 수업 화면을 새로 고쳐도 다시 이어지고, 닫으면 이어지지 않았다고 알린다
    await page.reload();
    await page.keyboard.press('ArrowLeft');
    await desk.locator(`.slide.is-now[data-no="${quiz - 1}"]`).waitFor();
    assert.equal(await now(desk), quiz - 1);
    await page.goto('about:blank');
    await desk.getByText(DESK_COPY.lost).waitFor();
    // 저장하거나 밖으로 보내지 않는다
    assert.deepEqual(await desk.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, '']);
    assert.deepEqual(asked.filter((u) => !u.startsWith(s.url) && !u.startsWith('about:')), []);
  } finally { await ctx.close(); }
});

test('발표자 창의 시간: 흐름의 분으로 이 단계 남은 시간을 셈하고, 시간을 재지 않는 차시(scored 가 false)에서는 지난 시간만 센다', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 680 } });
  try {
    /** 수업 화면 없이 발표자 창만 열고, 몇 번 장인지 대신 알려 준다 */
    const desk = async (id: string, no: number) => {
      const page = await ctx.newPage();
      await page.clock.install();
      await page.goto(`${s.url}/${id}/slides/?presenter=test`);
      const tell = (at: number) => page.evaluate((n) => {
        const line = new BroadcastChannel(`test:${location.pathname}`);
        line.postMessage({ state: { no: n, step: 1, open: false } });
        line.close();
      }, at).then(() => page.locator(`.slide.is-now[data-no="${at}"]`).waitFor());
      await tell(no);
      const text = (name: string) => page.locator(`.desk-${name}`).textContent();
      return { page, tell, text };
    };
    // 도입 5분(1~2번 장), 전개 30분(3번 장부터)
    const timed = await desk(SCORED_ID, 1);
    await timed.page.clock.runFor(60_000);
    assert.deepEqual([await timed.text('elapsed'), await timed.text('phase'), await timed.text('left-label'), await timed.text('left')], ['1:00', '01 도입', DESK_COPY.left, '4:00']);
    await timed.page.clock.runFor(5 * 60_000);
    assert.deepEqual([await timed.text('left-label'), await timed.text('left')], [DESK_COPY.over, '1:00']);
    await timed.tell(3);
    assert.deepEqual([await timed.text('phase'), await timed.text('left-label'), await timed.text('left')], ['02 전개', DESK_COPY.left, '29:00']);
    // 처음부터: 지금 단계의 처음으로 맞춘다
    await timed.page.getByRole('button', { name: DESK_COPY.restart }).click();
    assert.deepEqual([await timed.text('elapsed'), await timed.text('left')], ['0:00', '30:00']);
    // 민감한 차시: 남은 시간이 없다
    assert.equal(scored(loadLesson('5-2/1/02-03')), false);
    const calm = await desk('5-2/1/02-03', 6);
    await calm.page.clock.runFor(60_000);
    assert.equal(await calm.text('elapsed'), '1:00');
    assert.equal(await calm.page.locator('.desk-left, .desk-left-label, .desk-phase').count(), 0);
    assert.ok(!(await calm.page.content()).includes('data-plan'));
  } finally { await ctx.close(); }
});

test('발표자 창이 막히면 수업 화면에 까닭을 잠깐 알리고, 그 기능이 없는 브라우저에서는 단추를 두지 않는다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 650 } });
  try {
    await page.addInitScript(() => { window.open = () => null; });
    await load(page, `${s.url}/${SCORED_ID}/slides/#2`);
    await jamo(page, 'ㅔ');
    assert.equal(await page.locator('.hud-note').textContent(), DESK_COPY.blocked);
    assert.equal(await page.locator('.hud-note').isVisible(), true);
    assert.equal(await current(page), 2);
    await page.addInitScript(() => { delete (window as unknown as { BroadcastChannel?: unknown }).BroadcastChannel; });
    await page.reload();
    await page.keyboard.press('p');
    await page.keyboard.press('n');
    assert.equal(await page.locator('[data-act="desk"]').isVisible(), false);
    assert.equal(await page.locator('.notes-seen').innerText(), STAGE_COPY.notesSeen);
    assert.equal(await page.locator('.hud-note').isVisible(), false);
  } finally { await page.close(); }
});
