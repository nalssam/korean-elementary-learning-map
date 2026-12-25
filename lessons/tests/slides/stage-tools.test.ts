// 수업 화면의 장 위에 뜨는 도구를 Chromium 으로 열어 눌러 본다. 넘기기와 조작은 stage.test.ts 가 본다.
//  - QR 창 (R25)
//  - 발표자 창: 교사만 보는 창을 따로 연다
//  - 활동 장의 시계 (T)
//  - 그림 크게 보기 (Z)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { ROOT, answerText, creditShort, downloadName, getMedia, loadLesson, scored, slideNotes, visibleLessons } from '#lib/content.ts';
import { FIXTURES, noChromium } from '../contract/helpers.ts';
import { slideProblems } from './helpers.ts';
import { SCORED_ID, type StageSite, addTimedSlide, current, jamo, load, putSlide, stageSite } from './stage-site.ts';
import { DESK_COPY, QR_COPY, STAGE_COPY, TIMER_COPY, ZOOM_COPY } from '#src/components/slides/copy.ts';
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

/** 이 파일의 명세: 시험용 명세에 시간을 재는 활동 장 하나와, 두 쪽의 그림이 다른 견주기 장(도해와 사진) 하나를 넣는다 */
const ACTIVITY = 3;
const PAIR = { id: '5-2/1/05', no: 3, media: ['01/stone', '02-03/sample'] };
function content(): string {
  const dir = path.join(OUT, 'content');
  fs.cpSync(FIXTURES, dir, { recursive: true });
  assert.equal(addTimedSlide(dir, { layout: 'activity', title: '돌을 쌓아 봅시다', instructions: ['돌을 셉니다.', '돌을 쌓습니다.'], minutes: 4, materials: ['돌'] }), ACTIVITY);
  const [left, right] = PAIR.media.map((media, i) => ({ label: ['그림', '사진'][i], points: ['돌을 봅니다.'], media }));
  putSlide(dir, PAIR.id, PAIR.no, { layout: 'compare', title: '그림과 사진을 견주어 봅시다', left, right });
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
    // 주소마다 복사와 QR 그림 저장 단추가 있고, 화면이 낮아도 창 안에서 굴리지 않는다
    assert.deepEqual(await page.locator('.qr-item [data-qr-tools]').evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.url, (e as HTMLElement).dataset.file])),
      want.map((p) => [p.url, downloadName(lesson.id, `${p.name.replaceAll(' ', '')}_QR`, 'png')]));
    for (const [width, height] of [[1024, 768], [1280, 600], [1366, 650], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      assert.equal(await page.locator('.qr-panel').evaluate((e) => e.scrollHeight - e.clientHeight), 0, `${width}×${height}`);
      const buttons = await page.locator('.qr-item [data-qrt="copy"], .qr-item [data-qrt="save"]').evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().height, Number.parseFloat(getComputedStyle(e).fontSize)]));
      assert.equal(buttons.length, want.length * 2);
      assert.ok(buttons.every(([high, font]) => high >= 56 && font >= 18), JSON.stringify(buttons));
    }
    // 학생 페이지의 종류가 하나 늘어도 (방탈출 등) 굴리지 않고 한 줄에 선다
    const list = page.locator('.qr-list');
    assert.equal(await list.evaluate((e) => getComputedStyle(e).getPropertyValue('--n').trim()), String(want.length));
    await list.evaluate((e) => { e.append(e.lastElementChild!.cloneNode(true)); (e as HTMLElement).style.setProperty('--n', String(e.children.length)); });
    for (const [width, height] of [[1024, 768], [1280, 600], [1366, 650], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      const got = await page.locator('.qr-panel').evaluate((e) => [e.scrollHeight - e.clientHeight, new Set([...e.querySelectorAll('.qr-item')].map((x) => Math.round(x.getBoundingClientRect().top))).size]);
      assert.deepEqual(got, [0, 1], `${width}×${height}: 학생 페이지 셋`);
    }
    await list.evaluate((e, n) => { e.lastElementChild!.remove(); (e as HTMLElement).style.setProperty('--n', String(n)); }, want.length);
    // 휴대폰과 세운 태블릿에서도 머리 글이 닫기 단추 밑에 들어가지 않고, 주소가 창의 가운데에 온전히 보인다
    for (const [width, height] of [[390, 844], [820, 1180]]) {
      await page.setViewportSize({ width, height });
      const far = await page.locator('.qr-panel').evaluate((e) => {
        const box = (x: Element) => { const r = document.createRange(); r.selectNodeContents(x); return r.getBoundingClientRect(); };
        const [panel, close, head] = [e.getBoundingClientRect(), e.querySelector('.qr-close')!.getBoundingClientRect(), box(e.querySelector('.qr-heading')!)];
        return {
          under: head.top < close.bottom && head.right > close.left,
          off: [...e.querySelectorAll('.qr-item')].map((x) => { const a = box(x.querySelector('.qr-addr')!); const q = x.querySelector('.qr')!.getBoundingClientRect(); return Math.round(Math.max(panel.left - a.left, a.right - panel.right, Math.abs((a.left + a.right) / 2 - (q.left + q.right) / 2) - 1)); }),
        };
      });
      assert.equal(far.under, false, `${width}×${height}`);
      assert.ok(far.off.every((x) => x <= 0), `${width}×${height}: 주소가 ${far.off}px 벗어났습니다`);
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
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
    // 열린 동안 Tab 은 창 안에만 머물고 뒤의 단추를 누를 수 없다. 닫으면 연 단추로 초점이 돌아온다 (accessibility-8)
    const behind = ['.screen', '.hud', '.notes'];
    const covered = () => page.evaluate((all) => all.map((x) => document.querySelector(x)!.hasAttribute('inert')), behind);
    await btn.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await covered(), [true, true, true]);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate((all) => all.some((x) => document.querySelector(x)!.contains(document.activeElement)), behind), false, `Tab ${i + 1}번`);
    }
    await page.keyboard.press('Escape');
    assert.deepEqual(await covered(), [false, false, false]);
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.act), 'qr');
    // 아직 준비되지 않은 웹 활동은 싣지 않는다 (확인 퀴즈는 형식이 모든 차시에 요구한다)
    const bare = { ...lesson, assets: { ...lesson.assets, web_activity: { state: 'planned' } } } as unknown as typeof lesson;
    assert.deepEqual(studentPages(bare).map((p) => p.kind), ['quiz']);
  } finally { await page.close(); }
});

/** 활동 장의 시계를 보는 페이지: 시간은 clock 으로 넘기고, 낸 소리와 화면 읽기 프로그램에 알린 글을 센다 */
async function timerPage(url: string) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.clock.install();
  await page.addInitScript(() => {
    const seen = { rings: 0, told: [] as string[] };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const make = AudioContext.prototype.createOscillator;
    let last = -1;
    // 한 번 울리는 소리는 음 여럿으로 되어 있다. 같은 때에 만든 것은 한 번으로 센다
    AudioContext.prototype.createOscillator = function () { if (last !== Date.now()) { last = Date.now(); seen.rings++; } return make.call(this); };
    document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => seen.told.push(document.querySelector('.stage-say')!.textContent!)).observe(document.querySelector('.stage-say')!, { childList: true, characterData: true, subtree: true }));
  });
  await load(page, url);
  const box = page.locator(`#s${ACTIVITY} .sl-aside`);
  return {
    page, box, button: box.locator('button[data-timer]'), chip: page.locator('.stage-clock'),
    act: (name: string) => page.locator(`[data-clock="${name}"]`),
    /** 조작 단추를 띄운다 (2.5초 뒤에 숨으므로 시간을 넘긴 뒤에는 다시 부른다) */
    wake: async () => { await page.mouse.move(400, 400); await page.mouse.move(500, 500); },
    text: async () => (await box.locator('[data-timer]').innerText()).split(/\s*\n\s*/),
    seen: () => page.evaluate(() => (window as unknown as { seen: { rings: number; told: string[] } }).seen),
  };
}

test('활동 장의 시계 (T·ㅅ): 상자를 누르면 거꾸로 세고, 다시 누르면 멈추고, 장을 넘겨도 오른쪽 위에서 이어진다', { skip }, async () => {
  const { page, box, button, chip, act, wake, text } = await timerPage(`${s.url}/${SCORED_ID}/slides/#${ACTIVITY}`);
  try {
    // 켜기 전: 명세에 적힌 분만 보인다. 상자의 어디를 눌러도 시계가 켜지고 장은 넘어가지 않는다
    assert.deepEqual(await text(), ['시간', '4분']);
    assert.equal(await button.getAttribute('aria-label'), TIMER_COPY.name.ready('4분'));
    const r = (await box.boundingBox())!;
    await page.mouse.click(r.x + 6, r.y + 6);
    assert.equal(await current(page), ACTIVITY);
    await page.clock.fastForward(61_000);
    assert.deepEqual(await text(), [TIMER_COPY.label.run, '2:59']);
    // 교실 뒤에서도 읽히게 크다 (1920 × 1080 에서 140px 넘게). 상자와 장을 넘치지 않는다
    assert.ok(await box.locator('.sl-aside-big').evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize)) >= 140);
    assert.deepEqual(await page.evaluate(slideProblems), []);
    // 마우스로 누른 뒤의 Space 는 시계가 아니라 다음 장이다. 다른 장에서는 오른쪽 위에 이어진다
    assert.equal(await chip.isVisible(), false);
    await page.keyboard.press(' ');
    assert.equal(await current(page), ACTIVITY + 1);
    await page.clock.fastForward(59_000);
    assert.equal((await chip.innerText()).replace(/\s+/g, ' '), `${TIMER_COPY.label.run} 2:00`);
    const at = (await chip.boundingBox())!;
    const title = (await page.locator('.slide:not([hidden]) h2').first().boundingBox())!;
    assert.ok(at.x > 1920 / 2 && at.y >= 0 && at.y + at.height <= title.y, JSON.stringify({ at, title }));
    // 작은 시계를 누르거나 T 를 누르면 멈추고, 장은 그대로다
    await chip.click();
    await page.clock.fastForward(30_000);
    assert.equal(await page.locator('.stage-clock-left').textContent(), '2:00');
    assert.equal(await current(page), ACTIVITY + 1);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await chip.isVisible(), false);
    assert.deepEqual(await text(), [TIMER_COPY.label.stop, '2:00']);
    await page.keyboard.press('t');
    await page.clock.fastForward(10_000);
    await jamo(page, 'ㅅ');
    await page.clock.fastForward(10_000);
    assert.deepEqual(await text(), [TIMER_COPY.label.stop, '1:50']);
    // 조작 단추: 1분 더, 처음부터
    await wake();
    await act('more').click();
    assert.deepEqual(await text(), [TIMER_COPY.label.stop, '2:50']);
    await act('reset').click();
    assert.deepEqual(await text(), ['시간', '4분']);
    await act('more').click();
    assert.deepEqual(await text(), ['시간', '5분']);
    await act('toggle').click();
    await page.clock.fastForward(60_000);
    assert.deepEqual(await text(), [TIMER_COPY.label.run, '4:00']);
    // 시계가 없는 장에서는 T 도 단추도 아무 일을 하지 않는다
    await wake();
    await act('reset').click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('t');
    assert.equal(await chip.isVisible(), false);
    assert.equal(await act('toggle').isVisible(), false);
  } finally { await page.close(); }
});

test('시계가 끝나면 상자가 노래지고 소리를 한 번 내며, 1분마다와 끝에만 화면 읽기 프로그램에 알린다. 소리는 끌 수 있다', { skip }, async () => {
  const { page, box, chip, act, wake, text, seen } = await timerPage(`${s.url}/${SCORED_ID}/slides/#${ACTIVITY}`);
  const colour = (l: typeof box) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  try {
    const asked: string[] = [];
    page.on('request', (r) => asked.push(r.url()));
    const calm = await colour(box);
    await page.keyboard.press('t');
    for (const ms of [60_000, 60_000, 60_000, 59_000]) await page.clock.fastForward(ms);
    assert.equal((await seen()).rings, 0);
    await page.clock.fastForward(1_200);
    assert.deepEqual(await text(), [TIMER_COPY.label.done, '0:00']);
    assert.notEqual(await colour(box), calm);
    await page.clock.fastForward(60_000);
    assert.deepEqual(await seen(), { rings: 1, told: [...[3, 2, 1].map(TIMER_COPY.minutes), TIMER_COPY.over] });
    assert.deepEqual(await page.evaluate(slideProblems), []);
    // 끝난 시계는 다음 장으로 따라가지 않고, 돌아오면 처음의 분이다
    await page.keyboard.press('ArrowRight');
    assert.equal(await chip.isVisible(), false);
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual(await text(), ['시간', '4분']);
    // 소리를 끄면 화면으로만 알린다. 다른 장에 가 있을 때 끝나면 그 자리에서 노래진다
    await wake();
    await act('sound').click();
    assert.equal(await act('sound').getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('t');
    await page.keyboard.press('ArrowRight');
    const quiet = await colour(chip);
    await page.clock.fastForward(241_000);
    assert.equal(await page.locator('.stage-clock-left').textContent(), '0:00');
    assert.notEqual(await colour(chip), quiet);
    assert.equal((await seen()).rings, 1);
    assert.deepEqual(asked, [], '소리를 밖에서 받지 않는다');
  } finally { await page.close(); }
});

test('시간을 재지 않는 차시(scored 가 false)의 활동 장에는 분만 적혀 있고 시계도 T 도 없다', { skip }, async () => {
  const id = '5-2/1/02-03';
  const lesson = loadLesson(id);
  const no = lesson.slides.findIndex((x) => x.layout === 'activity' && !!x.minutes) + 1;
  assert.ok(!scored(lesson) && no > 0);
  const page = await browser.newPage({ viewport: { width: 1366, height: 650 } });
  try {
    await load(page, `${s.url}/${id}/slides/#${no}`);
    const before = await page.locator(`#s${no}`).innerText();
    assert.match(before, /15분/);
    await page.keyboard.press('t');
    await jamo(page, 'ㅅ');
    assert.equal(await page.locator(`#s${no}`).innerText(), before);
    assert.equal(await page.locator('[data-timer], [data-clock], .stage-clock').count(), 0);
  } finally { await page.close(); }
});

test('그림 크게 보기 (Z·ㅋ): 지금 장의 그림을 자르지 않고 화면 가득 띄우고, 열린 동안 글쇠와 누르기는 그 창에서만 듣는다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const layer = page.locator('.zoom-layer');
  const img = layer.locator('.zoom-img');
  /** 그려진 크기와 원본의 크기 */
  const size = (sel: string) => page.locator(sel).evaluate((e) => {
    const i = e as HTMLImageElement; const r = i.getBoundingClientRect();
    return { w: r.width, h: r.height, x: r.x, y: r.y, nw: i.naturalWidth, nh: i.naturalHeight };
  });
  const shown = () => img.evaluate((e) => new URL((e as HTMLImageElement).src).pathname);
  const pair = loadLesson(PAIR.id);
  try {
    await load(page, `${s.url}/${PAIR.id}/slides/#${PAIR.no}`);
    const [one, two] = await page.locator(`#s${PAIR.no} .media img`).evaluateAll((els) => els.map((e) => new URL((e as HTMLImageElement).src).pathname));
    // 열기 전에는 그림을 받지 않는다
    assert.equal(await img.getAttribute('src'), null);
    await jamo(page, 'ㅋ');
    assert.equal(await layer.isVisible(), true);
    assert.equal(await shown(), one);
    assert.equal(await layer.locator('.zoom-credit').textContent(), creditShort(getMedia(pair, PAIR.media[0])));
    // 다음·이전 글쇠는 장이 아니라 그림을 옮긴다. 단추도 같다
    await page.keyboard.press('PageDown');
    assert.equal(await shown(), two);
    assert.equal(await layer.locator('.zoom-count').textContent(), ZOOM_COPY.count(2, 2));
    assert.equal(await layer.locator('.zoom-credit').textContent(), creditShort(getMedia(pair, PAIR.media[1])));
    await img.evaluate((e) => (e as HTMLImageElement).decode());
    const photo = await size('.zoom-img');
    // 자르거나 찌그러뜨리지 않고, 사진은 원본의 2배까지, 화면과 아랫줄을 넘지 않는다
    assert.ok(Math.abs(photo.w / photo.h - photo.nw / photo.nh) < 0.01, JSON.stringify(photo));
    const bar = (await layer.locator('.zoom-bar').boundingBox())!;
    assert.ok(photo.w <= photo.nw * 2 + 1 && photo.x >= 0 && photo.y >= 0 && photo.y + photo.h <= bar.y + 1, JSON.stringify({ photo, bar }));
    await layer.getByRole('button', { name: ZOOM_COPY.next }).click();
    assert.equal(await shown(), one);
    // 도해는 흐려지지 않으므로 화면 높이를 다 쓴다
    const drawing = await size('.zoom-img');
    const onSlide = await size(`#s${PAIR.no} .media img >> nth=0`);
    assert.ok(drawing.h > 1080 * 0.9 && drawing.h > 1.5 * onSlide.h, JSON.stringify({ drawing, onSlide }));
    // 그림을 눌러도, 바깥을 눌러도 장은 넘어가지 않는다. 바깥을 누르면 닫힌다
    await img.click();
    assert.equal(await layer.isVisible(), true);
    await page.mouse.click(10, 300);
    assert.equal(await layer.isVisible(), false);
    assert.equal(await img.getAttribute('src'), null);
    assert.equal(await current(page), PAIR.no);
    // Z, Esc, 닫기 단추로도 닫는다. Esc 는 차시 안내로 나가지 않는다
    for (const close of ['z', 'Escape']) {
      await page.keyboard.press('z');
      assert.equal(await layer.isVisible(), true);
      await page.keyboard.press(close);
      assert.equal(await layer.isVisible(), false, close);
    }
    assert.equal(new URL(page.url()).pathname, `/${PAIR.id}/slides/`);
    // 조작 단추의 '크게'. 그림이 없는 장에는 단추가 없고 Z 도 아무 일을 하지 않는다
    await page.mouse.move(900, 500); await page.mouse.move(960, 540);
    await page.locator('[data-act="zoom"]').click();
    await layer.getByRole('button', { name: ZOOM_COPY.close }).click();
    assert.equal(await layer.isVisible(), false);
    await page.goto(`${s.url}/${PAIR.id}/slides/#4`);
    assert.equal(await page.locator('.slide:not([hidden]) .media').count(), 0);
    await page.keyboard.press('z');
    assert.equal(await layer.isVisible(), false);
    assert.equal(await page.locator('[data-act="zoom"]').evaluate((e) => (e as HTMLElement).hidden), true);
    // 사진을 그냥 누르면 지금처럼 다음 장으로 간다
    await page.goto(`${s.url}/${PAIR.id}/slides/#2`);
    const r = (await page.locator('#s2 .media img').boundingBox())!;
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    assert.equal(await current(page), 3);
  } finally { await page.close(); }
});

test('크게 본 그림에도 언제나 그 그림의 출처 표시가 있다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 650 } });
  const credit = page.locator('.zoom-credit');
  try {
    let seen = 0;
    for (const lesson of visibleLessons()) {
      for (let no = 1; no <= lesson.slides.length; no++) {
        await load(page, `${s.url}/${lesson.id}/slides/#${no}`);
        const want = await page.locator(`#s${no} .media`).evaluateAll((els) => els.map((e) => e.querySelector('.media-credit')?.textContent));
        await page.keyboard.press('z');
        assert.equal(await page.locator('.zoom-layer').isVisible(), want.length > 0, `${lesson.id} ${no}번 장`);
        for (const text of want) {
          assert.ok(text && await credit.isVisible(), `${lesson.id} ${no}번 장의 그림에 출처 표시가 없습니다`);
          assert.equal(await credit.textContent(), text, `${lesson.id} ${no}번 장`);
          await page.keyboard.press('ArrowRight');
          seen++;
        }
        if (want.length) await page.keyboard.press('z');
      }
    }
    assert.ok(seen >= 5, `그림 ${seen}개`);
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
