// 수업 화면(/<id>/slides/)을 빌드해 Chromium 으로 열어 넘기고 조작해 본다.
// 장 위에 뜨는 도구(QR 창 등)는 stage-tools.test.ts, 화면 크기와 그림은 stage-size.test.ts, 장마다의 짜임은 layouts.test.ts 가 본다.
//  - 명세의 장 하나가 화면 한 장이다. 글쇠·클릭·터치·주소의 #번호·퀴즈 정답 드러내기·교사 메모·화면 가리기·차시 안내로 돌아가기
//  - 항목은 하나씩 드러나고, '한꺼번에'(A)를 켜면 모두 보인다
//  - ○× 표시와 읽는 말은 lib 의 MARK·MARK_LABEL (R17)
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
import { type StageSite, current, jamo, load, stageSite } from './stage-site.ts';
import { NOTE_COPY, SLIDE_COPY, STAGE_COPY } from '#src/components/slides/copy.ts';
import { slideCounter } from '#src/components/slides/counter.ts';

const OUT = path.join(ROOT, '.cache', 'tests', `slides-stage-${process.pid}`);
const skip = await noChromium();
let browser: Browser;
let s: StageSite; // 이 파일의 시험이 같이 쓰는 사이트. 한 번만 빌드한다.
before(async () => {
  if (skip) return;
  browser = await (await import('playwright')).chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  s = await stageSite(path.join(OUT, 'site'), FIXTURES);
});
after(async () => { await browser?.close(); await s?.close(); fs.rmSync(OUT, { recursive: true, force: true }); });

test('장 수·표지·교사 메모·조작', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const cur = () => current(page);
  try {
    const one = loadLesson('5-2/1/01');
    await load(page, `${s.url}/5-2/1/01/slides/`);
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
    await load(page, `${s.url}/5-2/1/01/slides/#4`);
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
    // 교사 메모 (N): 반 아이들이 보는 화면에 뜬다. 단추 이름과 창의 첫 줄이 그렇게 말한다
    await load(page, `${s.url}/5-2/1/01/slides/#4`);
    assert.equal(await page.locator('[data-act="notes"] span').textContent(), '교사 메모(이 화면에 보임)');
    await page.keyboard.press('n');
    assert.equal(await page.locator('.notes').isVisible(), true);
    assert.match(await page.locator('.notes-seen').innerText(), /^아이들이 보는 화면에도 나옵니다\. 혼자 볼 때는 PPTX를 내려받아 메모란에서 봅니다\./);
    // 퀴즈 장은 정답이 드러나기 전에 메모의 본문을 모두 감춘다: 정답·풀이만이 아니라 틀린 보기에 되물을 말도 정답을 알려 준다
    assert.ok(slideNotes(one, 4).length > 0);
    assert.equal(await page.locator('.notes-body').textContent(), '');
    assert.equal(await page.locator('.notes-hint').isVisible(), true);
    await page.keyboard.press('ArrowRight');
    const shown = (await page.locator('.notes-body').textContent())!;
    assert.ok([NOTE_COPY.answer, one.quiz.items[0].explain, ...slideNotes(one, 4)].every((t) => shown.includes(t)), shown);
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
    await load(page, `${s.url}/5-2/1/02-03/slides/#5`);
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
    await load(page, `${s.url}/5-2/1/02-03/slides/#99`);
    assert.equal(await cur(), 8);
    // 재는 함수가 넘친 장을 실제로 잡는지 (제목을 일부러 길게 늘인다)
    assert.deepEqual(await page.evaluate(slideProblems), []);
    await page.evaluate(() => { document.querySelector('#s8 h2')!.textContent = '아주 긴 제목을 '.repeat(40); });
    assert.ok((await page.evaluate(slideProblems)).some((p) => p.startsWith('장 밖으로 나감')));
  } finally { await page.close(); }
});

test('항목이 있는 장은 다음을 누를 때마다 하나씩 드러나고, 이전 장으로 돌아가면 모두 보이고, 한꺼번에(A·ㅁ)는 장을 넘겨도 이어진다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  /** 지금 장에서 눈에 보이는 항목의 글 */
  const seen = () => page.locator('.slide:not([hidden]) [data-step]').evaluateAll((els) => els.filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => e.textContent!.trim()));
  const places = () => page.locator('.slide:not([hidden]) .slide-in *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, getComputedStyle(e).fontSize].join(' '); }));
  const button = page.locator('[data-act="all"]');
  try {
    const { slides } = loadLesson('5-2/1/05');
    const at = slides.findIndex((x) => x.layout === 'compare') + 1;
    const slide = slides[at - 1] as { left: { points: string[] }; right: { points: string[] } };
    const items = [...slide.left.points, ...slide.right.points]; // 왼쪽을 다 드러낸 다음 오른쪽
    assert.equal(items.length, 4);
    await load(page, `${s.url}/5-2/1/05/slides/#${at}`);
    assert.deepEqual(await seen(), items.slice(0, 1), '첫 항목은 처음부터 보인다');
    // 감춘 항목의 자리는 비워 둔다: 다 드러난 뒤에도 글 크기와 자리가 그대로다
    const first = await places();
    for (const n of [2, 3, 4]) {
      if (n === 3) await page.mouse.click(1100, 200); else await page.keyboard.press('ArrowRight');
      assert.deepEqual(await seen(), items.slice(0, n));
      assert.equal(await current(page), at);
    }
    assert.deepEqual(await places(), first);
    // 다 드러난 뒤에 다음 장으로 간다. 이전 장으로 돌아가면 모두 보인 채다
    await page.keyboard.press('ArrowRight'); assert.equal(await current(page), at + 1);
    await page.keyboard.press('ArrowLeft'); assert.equal(await current(page), at);
    assert.deepEqual(await seen(), items);
    await page.keyboard.press('ArrowRight'); assert.equal(await current(page), at + 1);
    // 앞으로 다시 들어오면 첫 항목부터. 메모 창을 여닫아도 드러난 만큼 그대로다
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight');
    assert.deepEqual(await seen(), items.slice(0, 1));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('n'); await page.keyboard.press('n');
    assert.deepEqual(await seen(), items.slice(0, 2));
    // 한꺼번에: 지금 장이 모두 보이고, 한 번 누르면 바로 다음 장이다. 단추는 켜져 있는 동안 어느 장에서나 보인다
    await page.keyboard.press('a');
    assert.deepEqual(await seen(), items);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('ArrowRight'); assert.equal(await current(page), at + 1);
    assert.equal(await button.evaluate((e) => (e as HTMLElement).hidden), false);
    // 앞 장에서 다시 들어와도 모두 보인다 (화면을 닫을 때까지 이어진다)
    await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    assert.equal(await current(page), at);
    assert.deepEqual(await seen(), items);
    // 한글 자판에서도 같은 글쇠로 끈다. 지금 장은 첫 항목으로 돌아간다
    await jamo(page, 'ㅁ');
    assert.deepEqual(await seen(), items.slice(0, 1));
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    // 단추로도 켠다 (항목이 있는 장에서만 보이고, 표지에서는 숨는다)
    await page.mouse.move(600, 300); await page.mouse.move(640, 360, { steps: 4 });
    assert.equal(await button.locator('span').textContent(), STAGE_COPY.all);
    const before = await page.locator('[data-act="next"]').boundingBox();
    await button.click();
    assert.deepEqual(await seen(), items);
    await button.click();
    await page.keyboard.press('Home');
    assert.equal(await button.isVisible(), false);
    // 윗줄의 단추가 있다가 없어져도 다음 단추의 자리는 그대로다
    assert.deepEqual(await page.locator('[data-act="next"]').boundingBox(), before);
    // 새로 열면 다시 하나씩이다 (아무것도 저장하지 않는다)
    await page.keyboard.press('a');
    await load(page, `${s.url}/5-2/1/05/slides/#${at}`);
    await page.reload();
    assert.deepEqual(await seen(), items.slice(0, 1));
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  } finally { await page.close(); }
});

test('조작 단추: 가만히 두면 숨고, 마우스로 누른 뒤에도 숨고, 손가락으로 아래쪽을 누르면 장을 넘기지 않고 보인다', { skip }, async () => {
  const hud = (p: Page) => p.locator('.hud').evaluate((e) => Number(getComputedStyle(e).opacity));
  // 열고 3초 동안 아무것도 하지 않으면 숨어 있다 (브라우저가 보내는 가짜 pointermove 로 깨지 않는다)
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.mouse.move(640, 360);
  await load(page, `${s.url}/5-2/1/01/slides/#2`);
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
  assert.equal(await current(page), 3);
  // 그림 출처 링크는 차시 안내 페이지의 접힌 그림 출처로 간다
  assert.equal(await page.locator('[data-act="credits"]').getAttribute('href'), '/5-2/1/01/#credits');
  // 화면 가리기: B 로 가리고, 다음 키를 누르면 장은 그대로 두고 다시 보인다
  await page.keyboard.press('b');
  assert.equal(await page.locator('.stage-blank').isVisible(), true);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.stage-blank').isVisible(), false);
  assert.equal(await current(page), 3);
  await page.keyboard.press('.');
  assert.equal(await page.locator('.stage-blank').isVisible(), true);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.stage-blank').isVisible(), false);
  assert.equal(await current(page), 3);
  await page.close();

  // 터치 화면: 3.5초 가만히 둔 뒤 아래 가장자리를 누르면 조작 단추가 보이고 장은 그대로, 가운데를 누르면 다음 장
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  const tp = await ctx.newPage();
  await load(tp, `${s.url}/5-2/1/01/slides/#2`);
  await tp.waitForTimeout(3500);
  assert.equal(await hud(tp), 0);
  await tp.touchscreen.tap(900, 712);
  await tp.waitForTimeout(300);
  assert.equal(await hud(tp), 1);
  assert.equal(new URL(tp.url()).hash, '#2');
  await tp.touchscreen.tap(900, 360);
  assert.equal(await current(tp), 3);
  assert.equal(new URL(tp.url()).hash, '#3');
  await ctx.close();
});
