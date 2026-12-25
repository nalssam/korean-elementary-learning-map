// 수업 화면의 크기와 그림. 화면 크기와 브라우저를 바꿔 가며 Chromium 으로 열어 잰다. 넘기기와 조작은 stage.test.ts, 장마다의 짜임은 layouts.test.ts 가 본다.
//  - 옛 브라우저(iPadOS 15, Chromium 100): 크기 단위 cqw·dvh 를 몰라도 글과 그림의 크기가 같고, 조작 단추와 QR 창이 보인다
//  - 교사 메모 창은 장을 가리지 않는다 (R24)
//  - 그림을 불러오지 못해도, 스크립트가 돌지 않아도 읽을 수 있다
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { ROOT, loadLesson } from '#lib/content.ts';
import { FIXTURES, noChromium } from '../contract/helpers.ts';
import { serve, slideProblems } from './helpers.ts';
import { SCORED_ID, type StageSite, forget, load, open, putSlide, stageSite } from './stage-site.ts';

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
