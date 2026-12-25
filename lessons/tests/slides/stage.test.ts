// 수업 화면(/<id>/slides/)을 빌드해 Chromium 으로 열어 조작해 본다. 장마다의 짜임은 layouts.test.ts 가 잰다.
//  - 명세의 장 하나가 화면 한 장이다. 크기 단위 cqw·dvh 를 모르는 옛 브라우저(iPadOS 15, Chromium 100)에서도 글과 그림의 크기가 같다
//  - 교사 메모 창은 장을 가리지 않는다 (R24). QR 창 (R25)
//  - ○× 표시와 읽는 말은 lib 의 MARK·MARK_LABEL (R17)
//  - 조작: 글쇠·클릭·터치·주소의 #번호·퀴즈 정답 드러내기·교사 메모·화면 가리기·차시 안내로 돌아가기
//  - 조작 단추는 가만히 있으면 숨는다 (열자마자, 단추를 마우스로 누른 뒤에도)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { ROOT, answerText, loadLesson, slideNotes, stageFooter } from '#lib/content.ts';
import { FIXTURES, noChromium } from '../contract/helpers.ts';
import { MARK, MARK_LABEL } from '#lib/site.ts';
import { slideProblems } from './helpers.ts';
import { SCORED_ID, addTimedSlide, forgetUnits, open, stageSite } from './stage-site.ts';
import { QR_COPY, SLIDE_COPY, STAGE_COPY } from '#src/components/slides/copy.ts';
import { studentPages } from '#src/components/slides/qr.ts';
import QRCode from 'qrcode';
import { slideCounter } from '#src/components/slides/counter.ts';
import { NOTE_COPY } from '#src/components/slides/copy.ts';

const OUT = path.join(ROOT, '.cache', 'tests', `slides-stage-${process.pid}`);
const skip = await noChromium();
let browser: Browser;
before(async () => { if (!skip) browser = await (await import('playwright')).chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }); });
after(async () => { await browser?.close(); fs.rmSync(OUT, { recursive: true, force: true }); });

/** 이 파일의 폴더 아래에 사이트를 빌드해 내준다 */
const site = (name: string, content: string) => stageSite(path.join(OUT, name), content);

/** 보이는 장마다 안의 모든 요소의 자리, 안쪽 여백, 글자 크기 (px) */
const drawn = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.slide')].filter((s) => s.offsetHeight > 0)
  .flatMap((s) => [s, ...s.querySelectorAll('.slide-in, .slide-in *')].filter((e) => e.getClientRects().length > 0).map((e) => {
    const r = e.getBoundingClientRect(); const c = getComputedStyle(e);
    return { who: `${s.dataset.no}번 장 ${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`, px: [r.x, r.y, r.width, r.height, Number.parseFloat(c.paddingLeft), Number.parseFloat(c.fontSize)] };
  })));

test('크기 컨테이너(cqw)를 모르는 옛 브라우저에서도 모든 글과 그림이 지금 브라우저와 같은 크기로 그려진다: 한 장씩, 교사 메모를 연 채, 스크립트 없이', { skip }, async () => {
  const s = await site('old', FIXTURES);
  // iPadOS 15.4–15.8 은 cqw 를, iPadOS 15.0–15.3 과 Chromium 100–104 는 cqw 와 dvh 를 모른다
  const browsers = { now: [], ipad: ['cqw'], chromium100: ['cqw', 'dvh'] };
  const views: Record<string, Awaited<ReturnType<typeof drawn>>[]> = {};
  try {
    for (const [name, units] of Object.entries(browsers)) {
      const got: Awaited<ReturnType<typeof drawn>>[] = views[name] = [];
      for (const [w, h] of [[1180, 820], [820, 1180], [1366, 650]]) {
        const page = await browser.newPage({ viewport: { width: w, height: h } });
        if (units.length) await forgetUnits(page, units);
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
      if (units.length) await forgetUnits(page, units);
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
  } finally { await s.close(); }
});

test('활동 장의 시간 단추는 시계가 켜기 전에는 누르기를 받지 않는다: 누르면 곁의 글처럼 다음 장으로 간다', { skip }, async () => {
  const content = path.join(OUT, 'timed-content');
  fs.cpSync(FIXTURES, content, { recursive: true });
  const at = addTimedSlide(content, { layout: 'activity', title: '돌을 쌓아 봅시다', instructions: ['돌을 셉니다.', '돌을 쌓습니다.'], minutes: 4, materials: ['돌'] });
  const s = await site('timed', content);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await open(page, `${s.url}/${SCORED_ID}/slides/#${at}`);
    const button = page.locator(`#s${at} button[data-timer]`);
    assert.equal(await button.getAttribute('data-seconds'), '240');
    assert.equal(await button.isDisabled(), true);
    const box = (await button.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(new URL(page.url()).hash, `#${at + 1}`);
  } finally { await page.close(); await s.close(); }
});

test('교사 메모 창은 장을 가리지 않는다 (R24): 장 전체가 메모 창 위에 들어가고, 닫으면 제 크기로 돌아온다', { skip }, async () => {
  const s = await site('notes', FIXTURES);
  try {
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
  } finally { await s.close(); }
});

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
  const s = await site('qr', FIXTURES);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    const lesson = loadLesson('5-2/1/02-03');
    const want = studentPages(lesson);
    assert.deepEqual(want.map((p) => p.name), ['확인 퀴즈', '웹 활동']);
    await open(page, `${s.url}/5-2/1/02-03/slides/#2`);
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
  } finally { await page.close(); await s.close(); }
});

test('장 수·표지·교사 메모·조작', { skip }, async () => {
  const s = await site('controls', FIXTURES);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const cur = () => page.evaluate(() => Number(document.querySelector<HTMLElement>('.slide:not([hidden])')!.dataset.no));
  try {
    const one = loadLesson('5-2/1/01');
    await open(page, `${s.url}/5-2/1/01/slides/`);
    // 명세의 장 하나 = 화면 한 장
    assert.equal(await page.locator('.slide').count(), one.slides.length);
    assert.equal(await cur(), 1);
    // 표지에도 바닥글 줄(stageFooter: AI 사용 표시나 초안 표시가 든다)이 있고, 장 번호는 없다 (R55)
    assert.equal(await page.locator('#s1 .sl-foot').textContent(), stageFooter(one));
    assert.equal(await page.locator('#s1 .sl-counter').count(), 0);
    // 장마다 교사 메모가 slideNotes 와 같다
    for (let i = 1; i <= one.slides.length; i++) {
      assert.deepEqual(await page.locator(`#s${i} .slide-notes li`).allTextContents(), slideNotes(one, i), `${i}번 장 메모`);
    }
    // 장 번호: 한 차시 묶음은 두 자리로 "02 / 05"
    assert.equal(await page.locator('#s2 .sl-counter').textContent(), `02 / ${String(one.slides.length).padStart(2, '0')}`);
    // 다음·이전: → Space PageDown / ← PageUp
    await page.keyboard.press('ArrowRight'); assert.equal(await cur(), 2);
    assert.equal(new URL(page.url()).hash, '#2');
    await page.keyboard.press('Space'); assert.equal(await cur(), 3);
    await page.keyboard.press('PageUp'); assert.equal(await cur(), 2);
    await page.keyboard.press('PageDown'); assert.equal(await cur(), 3);
    await page.keyboard.press('ArrowLeft'); assert.equal(await cur(), 2);
    // 화면 오른쪽·왼쪽 클릭
    await page.mouse.click(1100, 360); assert.equal(await cur(), 3);
    await page.mouse.click(100, 360); assert.equal(await cur(), 2);
    // 퀴즈 장(4번): 다음 글쇠를 처음 누르면 정답이 드러나고, 한 번 더 누르면 넘어간다
    await page.keyboard.press('End'); assert.equal(await cur(), one.slides.length);
    await page.keyboard.press('Home'); assert.equal(await cur(), 1);
    await open(page, `${s.url}/5-2/1/01/slides/#4`);
    assert.equal(await cur(), 4);
    const answer = page.locator('#s4 [data-answer] .sl-correct');
    assert.equal(await answer.isVisible(), false);
    await page.keyboard.press('ArrowRight');
    assert.equal(await cur(), 4);
    assert.equal(await answer.isVisible(), true);
    // ○× 는 lib 의 MARK 와 MARK_LABEL (R17): 드러난 정답의 기호가 교사 메모의 answerText() 와 같다
    assert.deepEqual(SLIDE_COPY.ox, MARK);
    assert.equal(await page.locator('#s4 [data-answer] .sl-ox-glyph').textContent(), answerText(one.quiz.items[0]));
    assert.deepEqual(await page.locator('#s4 .sl-ox-glyph').allTextContents(), [MARK.yes, MARK.no]);
    assert.deepEqual(await page.locator('#s4 .sl-ox-glyph').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))), [MARK_LABEL.yes, MARK_LABEL.no]);
    await page.keyboard.press('ArrowRight'); assert.equal(await cur(), 5);
    // 교사 메모 (N): 반 아이들이 보는 화면에 뜨므로 퀴즈의 정답·풀이는 정답이 드러나기 전에 보이지 않는다
    await open(page, `${s.url}/5-2/1/01/slides/#4`);
    await page.keyboard.press('n');
    assert.equal(await page.locator('.notes').isVisible(), true);
    const before = (await page.locator('.notes-body').textContent())!;
    assert.ok(!before.includes(NOTE_COPY.answer) && !before.includes(one.quiz.items[0].explain), before);
    assert.equal(await page.locator('.notes dl').count(), 0);
    assert.equal(await page.locator('.notes-hint').isVisible(), true);
    await page.keyboard.press('ArrowRight');
    assert.ok((await page.locator('.notes-body').textContent())!.includes(one.quiz.items[0].explain));
    assert.equal(await page.locator('.notes-hint').isVisible(), false);
    await page.keyboard.press('n');
    // 지금 장의 메모와 퀴즈의 정답·풀이 (앞 장으로 돌아오면 정답이 드러난 채다)
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('n');
    assert.equal(await page.locator('.notes').isVisible(), true);
    const notes = await page.locator('.notes-body').textContent();
    assert.ok(notes!.includes(answerText(one.quiz.items[0])) && notes!.includes(one.quiz.items[0].explain), notes!);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.notes').isVisible(), false);
    // Esc: 차시 안내 페이지로
    await page.keyboard.press('Escape');
    await page.waitForURL(`${s.url}/5-2/1/01/`);
    // 두 차시 묶음: 3차시는 5번 장에서 시작한다 (flowByLesson 의 firstSlide)
    await open(page, `${s.url}/5-2/1/02-03/slides/#5`);
    assert.equal(await cur(), 5);
    assert.equal(await page.locator('#s5 .sl-cover-meta').count(), 0, '둘째 표지에는 차시표 값을 다시 찍지 않는다');
    // 두 차시 묶음의 장 번호는 차시마다 따로 센다. 둘째 표지에도 장 번호가 없고, 조작 단추의 번호는 있다. Home 은 지금 차시의 첫 장으로 간다.
    const two = loadLesson('5-2/1/02-03');
    assert.equal(slideCounter(two, 5).text, '3차시 01 / 04');
    assert.equal(await page.locator('#s5 .sl-counter').count(), 0);
    assert.equal(await page.locator('.hud-count').textContent(), '3차시 01 / 04');
    assert.equal(await page.locator('#s6 .sl-counter').textContent(), '3차시 02 / 04');
    assert.equal(await page.locator('#s2 .sl-counter').textContent(), '2차시 02 / 04');
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    assert.equal(await cur(), 7);
    await page.keyboard.press('Home'); assert.equal(await cur(), 5);
    // 모든 장(표지 포함)의 왼쪽 아래에 바닥글 줄. 초안은 그 끝에 초안 표시가 든다 (R55)
    for (let i = 1; i <= two.slides.length; i++) assert.equal(await page.locator(`#s${i} .sl-foot`).textContent(), stageFooter(two));
    // 범위 밖의 번호는 끝 장으로
    await open(page, `${s.url}/5-2/1/02-03/slides/#99`);
    assert.equal(await cur(), 8);
    // 재는 함수가 넘친 장을 실제로 잡는지 (제목을 일부러 길게 늘인다)
    assert.deepEqual(await page.evaluate(slideProblems), []);
    await page.evaluate(() => { document.querySelector('#s8 h2')!.textContent = '아주 긴 제목을 '.repeat(40); });
    assert.ok((await page.evaluate(slideProblems)).some((p) => p.startsWith('장 밖으로 나감')));
  } finally { await page.close(); await s.close(); }
});

test('조작 단추: 가만히 두면 숨고, 마우스로 누른 뒤에도 숨고, 손가락으로 아래쪽을 누르면 장을 넘기지 않고 보인다', { skip }, async () => {
  const s = await site('hud', FIXTURES);
  const hud = (p: Page) => p.locator('.hud').evaluate((e) => Number(getComputedStyle(e).opacity));
  const no = (p: Page) => p.evaluate(() => Number(document.querySelector<HTMLElement>('.slide:not([hidden])')!.dataset.no));
  try {
    // 열고 3초 동안 아무것도 하지 않으면 숨어 있다 (브라우저가 보내는 가짜 pointermove 로 깨지 않는다)
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.mouse.move(640, 360);
    await open(page, `${s.url}/5-2/1/01/slides/#2`);
    await page.mouse.move(640, 360);
    await page.waitForTimeout(3000);
    assert.equal(await hud(page), 0);
    // 실제로 움직이면 보인다
    await page.mouse.move(700, 400, { steps: 4 });
    await page.waitForTimeout(300);
    assert.equal(await hud(page), 1);
    // 교사 메모 단추를 마우스로 누르고 3.5초 기다리면 다시 숨고, Space 는 다음 장으로 간다
    await page.locator('[data-act="notes"]').click();
    assert.equal(await page.locator('.notes').isVisible(), true);
    await page.waitForTimeout(3500);
    assert.equal(await hud(page), 0);
    await page.keyboard.press('Space');
    assert.equal(await no(page), 3);
    // 그림 출처 링크는 차시 안내 페이지의 접힌 그림 출처로 간다
    assert.equal(await page.locator('[data-act="credits"]').getAttribute('href'), '/5-2/1/01/#credits');
    // 화면 가리기: B 로 가리고, 다음 키를 누르면 장은 그대로 두고 다시 보인다
    await page.keyboard.press('b');
    assert.equal(await page.locator('.stage-blank').isVisible(), true);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('.stage-blank').isVisible(), false);
    assert.equal(await no(page), 3);
    await page.keyboard.press('.');
    assert.equal(await page.locator('.stage-blank').isVisible(), true);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator('.stage-blank').isVisible(), false);
    assert.equal(await no(page), 3);
    await page.close();

    // 터치 화면: 3.5초 가만히 둔 뒤 아래 가장자리를 누르면 조작 단추가 보이고 장은 그대로, 가운데를 누르면 다음 장
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
    const tp = await ctx.newPage();
    await open(tp, `${s.url}/5-2/1/01/slides/#2`);
    await tp.waitForTimeout(3500);
    assert.equal(await hud(tp), 0);
    await tp.touchscreen.tap(900, 712);
    await tp.waitForTimeout(300);
    assert.equal(await hud(tp), 1);
    assert.equal(new URL(tp.url()).hash, '#2');
    await tp.touchscreen.tap(900, 360);
    assert.equal(await no(tp), 3);
    assert.equal(new URL(tp.url()).hash, '#3');
    await ctx.close();
  } finally { await s.close(); }
});

test('그림 파일을 불러오지 못하면 틀과 짧은 안내를 두고 출처 표시는 남긴다', { skip }, async () => {
  const s = await site('missing', FIXTURES);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    const one = loadLesson('5-2/1/01');
    const at = one.slides.findIndex((x) => x.layout === 'picture') + 1;
    const ref = (one.slides[at - 1] as { media: string }).media;
    const file = one.media.find((m) => m.id === ref)!.file;
    fs.rmSync(path.join(s.out, 'media', '5-2/1/01', path.basename(file)));
    await page.goto(`${s.url}/5-2/1/01/slides/#${at}`);
    const box = page.locator(`#s${at} .sl-missing`);
    await box.waitFor();
    assert.equal(await box.textContent(), '그림을 불러오지 못했습니다');
    assert.equal(await box.evaluate((e) => getComputedStyle(e).fontSize), '30px');
    assert.equal(await page.locator(`#s${at} .media img`).count(), 0);
    assert.ok(await page.locator(`#s${at} .media-credit`).isVisible());
  } finally { await page.close(); await s.close(); }
});

test('스크립트 없이도 모든 장이 위에서 아래로 보이고, 바깥 주소를 부르지 않는다', { skip }, async () => {
  const s = await site('nojs', FIXTURES);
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
  } finally { await ctx.close(); await s.close(); }
});
