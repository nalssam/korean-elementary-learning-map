// 수업 화면의 크기와 그림. 화면 크기와 브라우저를 바꿔 가며 Chromium 으로 열어 잰다. 넘기기와 조작은 stage.test.ts, 장마다의 짜임은 layouts.test.ts 가 본다.
//  - 옛 브라우저(iPadOS 15, Chromium 100): 크기 단위 cqw·dvh 를 몰라도 글과 그림의 크기가 같고, 조작 단추와 QR 창이 보인다
//  - 교사 메모 창은 장을 가리지 않는다 (R24)
//  - 브라우저를 크게 확대한 노트북 창에서는 장이 창보다 커서 밀어 본다. 그 밖의 화면에서는 장 전체가 들어간다
//  - 그림을 불러오지 못해도, 스크립트가 돌지 않아도 읽을 수 있다
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { ROOT, loadLesson } from '#lib/content.ts';
import { STAGE_COPY } from '#src/components/slides/copy.ts';
import { FIXTURES, noChromium } from '../contract/helpers.ts';
import { serve, slideProblems } from './helpers.ts';
import { SCORED_ID, type StageSite, current, forget, load, open, putSlide, stageSite } from './stage-site.ts';

const OUT = path.join(ROOT, '.cache', 'tests', `slides-stage-size-${process.pid}`);
const skip = await noChromium();
let browser: Browser;
let s: StageSite; // 이 파일의 시험이 같이 쓰는 사이트. 한 번만 빌드한다.
before(async () => {
  if (skip) return;
  browser = await (await import('playwright')).chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  s = await stageSite(path.join(OUT, 'site'), content());
});
after(async () => { await browser?.close(); await s?.close(); fs.rmSync(OUT, { recursive: true, force: true }); });

/** 이 파일의 명세: 시험용 명세의 마지막 장(5번)을 쪽마다 그림이 있는 견주기 장으로 바꾼다 */
const COMPARE = 5;
function content(): string {
  const dir = path.join(OUT, 'content');
  fs.cpSync(FIXTURES, dir, { recursive: true });
  const side = (label: string) => ({ label, points: [`${label} 돌을 봅니다.`], media: 'stone' });
  putSlide(dir, SCORED_ID, COMPARE, { layout: 'compare', title: '두 돌을 견주어 봅시다', left: side('큰'), right: side('작은') });
  return dir;
}

/** 보이는 장마다 안의 모든 요소의 자리, 안쪽 여백, 글자 크기 (px) */
const drawn = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.slide')].filter((s) => s.offsetHeight > 0)
  .flatMap((s) => [s, ...s.querySelectorAll('.slide-in, .slide-in *')].filter((e) => e.getClientRects().length > 0).map((e) => {
    const r = e.getBoundingClientRect(); const c = getComputedStyle(e);
    return { who: `${s.dataset.no}번 장 ${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`, px: [r.x, r.y, r.width, r.height, Number.parseFloat(c.paddingLeft), Number.parseFloat(c.fontSize)] };
  })));

test('크기 컨테이너(cqw)를 모르는 옛 브라우저에서도 모든 글과 그림이 지금 브라우저와 같은 크기로 그려진다: 한 장씩, 교사 메모를 연 채, 스크립트 없이', { skip }, async () => {
  // iPadOS 15.4–15.8 은 cqw 를, iPadOS 15.0–15.3 과 Chromium 100–104 는 cqw 와 dvh 를 모른다
  const browsers = { now: [], ipad: ['cqw'], chromium100: ['cqw', 'dvh'] };
  const views: Record<string, Awaited<ReturnType<typeof drawn>>[]> = {};
  for (const [name, units] of Object.entries(browsers)) {
    const got: Awaited<ReturnType<typeof drawn>>[] = views[name] = [];
    for (const [w, h] of [[1180, 820], [820, 1180], [1366, 650]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      if (units.length) await forget(page, units);
      for (const no of [1, 2, 6]) {
        await open(page, `${s.url}/5-2/1/02-03/slides/#${no}`);
        got.push(await drawn(page));
        // 교사 메모를 열면 장이 그만큼 준다. 글도 같은 비율로 준다
        await page.keyboard.press('n');
        got.push(await drawn(page));
        await page.keyboard.press('n');
      }
      // 흉내가 실제로 되었는지: 지금 브라우저의 페이지에만 cqw 가 남아 있다
      const cqw = await page.evaluate(() => [...document.styleSheets].some((x) => [...x.cssRules].some((r) => /\dcqw/.test(r.cssText))));
      assert.equal(cqw, units.length === 0, name);
      await page.close();
    }
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1180, height: 820 } });
    const page = await ctx.newPage();
    if (units.length) await forget(page, units);
    await page.goto(`${s.url}/5-2/1/02-03/slides/`, { waitUntil: 'networkidle' });
    got.push(await drawn(page));
    await ctx.close();
  }
  for (const name of ['ipad', 'chromium100']) {
    const far = views.now.flatMap((view, i) => view.flatMap((e, k) => {
      const o = views[name][i][k];
      return o?.who === e.who && e.px.every((v, n) => Math.abs(v - o.px[n]) <= 0.5) ? [] : [`${i + 1}째 모습 ${e.who}: ${e.px} → ${o?.who} ${o?.px}`];
    }));
    assert.deepEqual(far.slice(0, 5), [], `${name}: 다르게 그려진 요소 ${far.length}개`);
    assert.deepEqual(views[name].map((v) => v.length), views.now.map((v) => v.length));
  }
});

test('옛 브라우저(iPadOS 15, Chromium 100)에서도 조작 단추가 보이고, QR 창의 뒤가 어두워지고, 견주기 장의 그림이 같은 크기로 그려진다', { skip }, async () => {
  const seen: Record<string, { mouse: string[]; key: string[]; back: string; pictures: number[] }> = {};
  for (const [name, words] of Object.entries({ now: [], old: [':has', 'color-mix', 'subgrid'] })) {
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
    if (words.length) await forget(page, words);
    const hud = async () => { await page.waitForTimeout(300); return page.locator('.hud').evaluate((e) => { const c = getComputedStyle(e); return [c.opacity, c.pointerEvents]; }); };
    await load(page, `${s.url}/5-2/1/02-03/slides/#2`);
    // 글쇠로 단추에 초점을 옮기면 보인다
    await page.keyboard.press('Tab');
    const key = await hud();
    // 마우스를 움직이면 보인다 (글쇠가 없는 태블릿에서는 이 단추가 메모·QR·돌아가기의 유일한 길이다)
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.mouse.move(500, 300); await page.mouse.move(600, 400, { steps: 4 });
    const mouse = await hud();
    // QR 창의 뒤: 창 바깥의 색 (바탕이 비면 장이 그대로 비쳐 보인다)
    await page.keyboard.press('q');
    const shot = await page.screenshot({ clip: { x: 4, y: 4, width: 1, height: 1 } });
    // 두 쪽 그림의 높이
    await open(page, `${s.url}/${SCORED_ID}/slides/#${COMPARE}`);
    const pictures = await page.locator(`#s${COMPARE} .media img`).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    seen[name] = { mouse, key, back: shot.toString('base64'), pictures };
    await page.close();
  }
  assert.deepEqual(seen.now.mouse, ['1', 'auto']);
  assert.deepEqual(seen.now.key, ['1', 'auto']);
  assert.ok(seen.now.pictures.length === 2 && seen.now.pictures[0] > 200, String(seen.now.pictures));
  assert.deepEqual(seen.old, seen.now);
});

test('교사 메모 창은 장을 가리지 않는다 (R24): 장 전체가 메모 창 위에 들어가고, 닫으면 제 크기로 돌아온다', { skip }, async () => {
  for (const [w, h] of [[1920, 1080], [1366, 768], [1024, 768]] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    for (const [id, no] of [['5-2/1/05', 3], ['5-2/1/02-03', 2], ['5-2/1/02-03', 6], ['5-2/1/01', 2]] as const) {
      await open(page, `${s.url}/${id}/slides/#${no}`);
      const rect = () => page.evaluate(() => { const r = document.querySelector<HTMLElement>('.slide:not([hidden])')!.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
      const full = await rect();
      await page.keyboard.press('n');
      assert.equal(await page.locator('.notes').isVisible(), true);
      const small = await rect();
      const notesTop = await page.locator('.notes').evaluate((e) => e.getBoundingClientRect().top);
      assert.ok(small.y >= -0.5 && small.y + small.h <= notesTop + 0.5, `${id} ${no}번 장 ${w}×${h}: 장(${small.y}–${small.y + small.h})이 메모 창(${notesTop})과 겹칩니다`);
      assert.ok(small.x >= -0.5 && small.x + small.w <= w + 0.5, `${id} ${no}번 장 ${w}×${h}: 장이 화면 밖으로 나갑니다`);
      assert.ok(Math.abs(small.w / small.h - 16 / 9) < 0.01, '16:9 가 아닙니다');
      assert.ok(Math.abs(small.x + small.w / 2 - w / 2) < 1, '가운데가 아닙니다');
      // 줄여 그린 장도 넘치거나 겹치지 않는다
      assert.deepEqual(await page.evaluate(slideProblems), [], `${id} ${no}번 장 ${w}×${h} (메모 창을 연 채)`);
      // 메모 창을 연 채로 장을 넘겨도 장은 메모 창 위에 있다
      await page.keyboard.press('ArrowRight');
      const next = await rect();
      assert.ok(next.y + next.h <= notesTop + 0.5);
      await page.keyboard.press('ArrowLeft');
      // 화면 가리기는 메모 창까지 모두 가린다
      await page.keyboard.press('b');
      assert.deepEqual(await page.locator('.stage-blank').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.top, r.height, Number(getComputedStyle(e).zIndex) > Number(getComputedStyle(document.querySelector('.notes')!).zIndex)]; }), [0, h, true]);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('n');
      assert.deepEqual(await rect(), full, `${id} ${no}번 장 ${w}×${h}: 메모 창을 닫아도 제 크기로 돌아오지 않았습니다`);
    }
    await page.close();
  }
});

test('교사 메모를 열면 지금 장의 단추가 같은 줄에 이어져 조작 단추가 메모를 한 줄만큼만 덮고, 이전·다음 단추는 제자리에 있다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 650 } });
  try {
    await load(page, `${s.url}/${SCORED_ID}/slides/#2`);
    const wake = async () => { await page.mouse.move(600, 200); await page.mouse.move(640, 230, { steps: 4 }); };
    const box = async (sel: string) => { const b = (await page.locator(sel).boundingBox())!; return { x: b.x, y: b.y, height: b.height }; };
    await wake();
    const before = await box('[data-act="next"]');
    await page.keyboard.press('n'); await wake();
    const open = await box('[data-act="next"]');
    assert.ok(Math.abs(open.x - before.x) <= 6 && Math.abs(open.y - before.y) <= 1, `${JSON.stringify(before)} → ${JSON.stringify(open)}`);
    assert.equal(await page.locator('[data-act="zoom"]').isVisible(), true);
    assert.ok((await box('.hud')).height <= 56, `조작 단추 ${(await box('.hud')).height}px`);
    // 지금 장의 단추가 없어져도 (퀴즈 장) 이전·다음 단추는 움직이지 않는다
    await page.keyboard.press('PageDown'); await page.keyboard.press('PageDown'); await wake();
    assert.equal(await page.locator('[data-act="zoom"]').isVisible(), false);
    assert.deepEqual(await box('[data-act="next"]'), open);
  } finally { await page.close(); }
});

test('그림 파일을 불러오지 못하면 틀과 짧은 안내를 두고 출처 표시는 남긴다', { skip }, async () => {
  // 이 시험만 제 폴더를 쓴다: 빌드한 것을 베껴 그림 하나를 지운다
  const out = path.join(OUT, 'missing');
  fs.cpSync(s.out, out, { recursive: true });
  const { url, close } = await serve(out);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    const one = loadLesson('5-2/1/01');
    const at = one.slides.findIndex((x) => x.layout === 'picture') + 1;
    const ref = (one.slides[at - 1] as { media: string }).media;
    const file = one.media.find((m) => m.id === ref)!.file;
    fs.rmSync(path.join(out, 'media', '5-2/1/01', path.basename(file)));
    await page.goto(`${url}/5-2/1/01/slides/#${at}`);
    const box = page.locator(`#s${at} .sl-missing`);
    await box.waitFor();
    assert.equal(await box.textContent(), '그림을 불러오지 못했습니다');
    assert.equal(await box.evaluate((e) => getComputedStyle(e).fontSize), '30px');
    assert.equal(await page.locator(`#s${at} .media img`).count(), 0);
    assert.ok(await page.locator(`#s${at} .media-credit`).isVisible());
  } finally { await page.close(); await close(); }
});

test('스크립트 없이도 모든 장이 위에서 아래로 보이고, 바깥 주소를 부르지 않는다', { skip }, async () => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  try {
    await page.goto(`${s.url}/5-2/1/01/slides/`);
    const visible = await page.locator('.slide').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetHeight > 0).length);
    assert.equal(visible, loadLesson('5-2/1/01').slides.length);
    assert.deepEqual(asked.filter((u) => !u.startsWith(s.url)), []);
    const html = fs.readFileSync(path.join(s.out, '5-2', '1', '01', 'slides', 'index.html'), 'utf8');
    assert.ok(!html.includes('data-pagefind-body'));
    assert.match(html, /<body data-kind="stage" data-draft="true">/);
  } finally { await ctx.close(); }
});

test('노트북에서 브라우저를 200%·400% 로 확대하면 글도 그만큼 커진다: 장은 1280 × 720 그대로이고 휠과 Shift+방향키로 밀어 본다', { skip }, async () => {
  const at = `${s.url}/${SCORED_ID}/slides/`;
  /** 화면에 보이는 크기 (확대한 배율까지 곱한 px) */
  const size = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize) * devicePixelRatio);
  const scroll = (page: Page) => page.evaluate(() => [scrollX, scrollY]);
  const plain = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await load(plain, `${at}#${COMPARE}`);
  const title = await size(plain, `#s${COMPARE} .sl-title`);
  await plain.close();
  for (const zoom of [2, 4]) {
    const [w, h] = [1280 / zoom, 720 / zoom];
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: zoom });
    try {
      await load(page, `${at}#${COMPARE}`);
      assert.ok(Math.abs(await size(page, `#s${COMPARE} .sl-title`) - title * zoom) < 0.5, `${zoom}배`);
      assert.deepEqual(await page.locator('.screen').evaluate((e: HTMLElement) => [e.offsetWidth, e.offsetHeight]), [1280, 720]);
      // Shift+방향키는 창의 절반씩 밀고, 장은 그대로다. 항목이 드러나도 밀어 둔 자리에 머문다
      await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
      assert.deepEqual(await scroll(page), [w / 2, h / 2]);
      await page.keyboard.press('ArrowRight');
      assert.equal(await current(page), COMPARE);
      assert.deepEqual(await scroll(page), [w / 2, h / 2]);
      await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('Shift+ArrowUp');
      assert.deepEqual(await scroll(page), [0, 0]);
      // 화면을 가린 동안에는 밀지 않고 장을 다시 보인다
      await page.keyboard.press('b'); await page.keyboard.press('Shift+ArrowRight');
      assert.equal(await page.locator('.stage-blank').isVisible(), false);
      assert.deepEqual([await current(page), ...await scroll(page)], [COMPARE, 0, 0]);
      await page.mouse.move(w / 2, h / 2); await page.mouse.wheel(0, 100);
      await page.waitForFunction(() => scrollY >= 100);
      // 장이 바뀌면 왼쪽 위부터 본다. 누르는 자리는 장이 아니라 지금 보이는 창으로 가른다
      await page.keyboard.press('PageUp');
      assert.equal(await current(page), COMPARE - 1);
      assert.deepEqual(await scroll(page), [0, 0]);
      await page.mouse.click(w * 0.2, h * 0.3); assert.equal(await current(page), COMPARE - 2);
      await page.mouse.click(w * 0.5, h * 0.3); assert.equal(await current(page), COMPARE - 1);
      // 조작 단추는 한 줄이고 창 안에 있다. 옆으로 밀면 끝까지 닿고, 이전·다음 단추가 맨 앞이다
      await load(page, `${at}#2`); await page.reload();
      await page.mouse.move(w / 2, h / 3); await page.mouse.move(w / 2 + 30, h / 3 + 20, { steps: 4 });
      const bar = await page.locator('.hud').evaluate((e) => {
        const r = e.getBoundingClientRect(); const all = [...e.querySelectorAll<HTMLElement>('button, a')].filter((x) => x.getClientRects().length);
        const first = all[0].getBoundingClientRect().left;
        e.scrollLeft = e.scrollWidth;
        return { box: [r.left, r.right, r.height], tops: new Set(all.map((x) => Math.round(x.getBoundingClientRect().top))).size, first: [all[0].dataset.act, first], last: Math.max(...all.map((x) => x.getBoundingClientRect().right)) };
      });
      assert.ok(bar.box[0] >= 0 && bar.box[1] <= w && bar.box[2] <= 60, JSON.stringify(bar));
      assert.equal(bar.tops, 1);
      assert.equal(bar.first[0], 'prev');
      assert.ok((bar.first[1] as number) >= 0 && bar.last <= w, JSON.stringify(bar));
      // 크게 본 그림은 장 안의 그림보다 작아지지 않고, 밀어 본다
      const drawnWidth = (sel: string) => page.locator(sel).first().evaluate((e) => { const i = e as HTMLImageElement; const r = i.getBoundingClientRect(); return i.naturalWidth * Math.min(r.width / i.naturalWidth, r.height / i.naturalHeight); });
      const inSlide = await drawnWidth('#s2 .media img');
      await page.keyboard.press('z');
      assert.ok(await drawnWidth('.zoom-img') >= inSlide, `${await drawnWidth('.zoom-img')} < ${inSlide}`);
      await page.keyboard.press('Shift+ArrowDown');
      assert.equal(await page.locator('.zoom-layer').evaluate((e) => e.scrollTop), h / 2);
      assert.ok(await page.locator('.zoom-bar').evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.height <= 64; }));
      await page.keyboard.press('Escape');
      // 교사 메모를 연 동안에는 장 전체가 메모 창 위에 들어간다 (R24)
      await page.keyboard.press('n');
      assert.ok(await page.locator('.screen').evaluate((e: HTMLElement) => e.offsetWidth <= innerWidth && e.offsetHeight <= innerHeight));
    } finally { await page.close(); }
  }
});

test('확대하지 않은 반 폭 창과 휴대폰·태블릿에서는 장 전체가 창에 들어가고, Shift+방향키도 장을 넘긴다', { skip }, async () => {
  for (const [w, h, touch] of [[768, 730, false], [683, 650, false], [390, 844, true], [844, 390, true], [820, 1180, true]] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    try {
      await load(page, `${s.url}/${SCORED_ID}/slides/#2`);
      const width = Math.min(w, (h * 16) / 9);
      const [got, height] = await page.locator('.screen').evaluate((e: HTMLElement) => [e.offsetWidth, e.offsetHeight]);
      assert.ok(Math.abs(got - width) <= 1 && Math.abs(height - (width * 9) / 16) <= 1, `${w}×${h}: 장 ${got}×${height}`);
      await page.keyboard.press('Shift+ArrowRight');
      assert.equal(await current(page), 3, `${w}×${h}`);
      assert.deepEqual(await page.evaluate(() => [scrollX, scrollY]), [0, 0]);
      // 손가락으로 누르는 기기에서는 조작 단추의 높이가 44px 아래로 내려가지 않는다
      if (touch) {
        const low = await page.locator('.hud').evaluate((e) => Math.min(...[...e.querySelectorAll<HTMLElement>('button, a')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect().height)));
        assert.ok(low >= 44, `${w}×${h}: 조작 단추 ${low}px`);
      }
    } finally { await ctx.close(); }
  }
});

test('조작 단추의 아랫줄은 1024 × 768 교실 화면, 태블릿, 눕힌 휴대폰에서도 한 줄이다', { skip }, async () => {
  for (const [w, h, touch] of [[1024, 768, false], [1366, 650, false], [820, 1180, true], [844, 390, true]] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    try {
      await load(page, `${s.url}/${SCORED_ID}/slides/`);
      const row = await page.locator('.hud-row').first().evaluate((e) => {
        const all = [...e.querySelectorAll<HTMLElement>('button, a')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect());
        return { rows: new Set(all.map((r) => Math.round(r.top))).size, left: Math.min(...all.map((r) => r.left)), right: Math.max(...all.map((r) => r.right)) };
      });
      assert.equal(row.rows, 1, `${w}×${h}: ${JSON.stringify(row)}`);
      assert.ok(row.left >= 0 && row.right <= w, `${w}×${h}: ${JSON.stringify(row)}`);
    } finally { await ctx.close(); }
  }
});

test('브라우저에서 인쇄하면 지금 장 하나 대신 PPTX 로 인쇄하라는 한 줄이 나온다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await load(page, `${s.url}/${SCORED_ID}/slides/#2`);
    const line = page.locator('.stage-print');
    assert.equal(await line.isVisible(), false);
    await page.keyboard.press('n');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await line.textContent(), STAGE_COPY.print);
    assert.equal(await line.isVisible(), true);
    assert.equal(await page.locator('.slide:visible, .hud:visible, .notes:visible').count(), 0);
  } finally { await page.close(); }
});
