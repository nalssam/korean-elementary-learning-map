// 수업 화면(/<id>/slides/)을 빌드해 Chromium 으로 열어 넘기고 조작해 본다.
// 장 위에 뜨는 도구(QR 창 등)는 stage-tools.test.ts, 화면 크기와 그림은 stage-size.test.ts, 장마다의 짜임은 layouts.test.ts 가 본다.
//  - 명세의 장 하나가 화면 한 장이다. 글쇠·클릭·터치·주소의 #번호·퀴즈 정답 드러내기·교사 메모·화면 가리기·차시 안내로 돌아가기
//  - 항목은 하나씩 드러나고, '한꺼번에'(A)를 켜면 모두 보인다
//  - ○× 표시와 읽는 말은 lib 의 MARK·MARK_LABEL (R17)
//  - 숨은 조작 단추는 손가락에 눌리지 않는다. 처음 누르면 보이기만 한다
//  - 글자 키는 교사 메모 창에서 끈다. 끈 것은 이 브라우저에 남는다
//  - 화면이 떠 있는 동안 컴퓨터의 화면이 꺼지지 않게 해 달라고 한다 (src/lib/wake.ts)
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
  // 숨고 나타나는 데 0.2초가 걸린다 (CSS transition)
  const hud = async (p: Page) => { await p.waitForTimeout(300); return p.locator('.hud').evaluate((e) => Number(getComputedStyle(e).opacity)); };
  // 열고 3초 동안 아무것도 하지 않으면 숨어 있다 (브라우저가 보내는 가짜 pointermove 로 깨지 않는다). 이 3초는 진짜로 기다린다.
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.clock.install();
  await page.mouse.move(640, 360);
  await load(page, `${s.url}/5-2/1/01/slides/#2`);
  await page.mouse.move(640, 360);
  await page.waitForTimeout(3000);
  assert.equal(await hud(page), 0);
  // 실제로 움직이면 보인다
  await page.mouse.move(700, 400, { steps: 4 });
  assert.equal(await hud(page), 1);
  // 교사 메모 단추를 마우스로 누르고 3.5초 지나면 다시 숨고, Space 는 다음 장으로 간다
  await page.locator('[data-act="notes"]').click();
  assert.equal(await page.locator('.notes').isVisible(), true);
  await page.clock.fastForward(3500);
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
  await tp.clock.install();
  await load(tp, `${s.url}/5-2/1/01/slides/#2`);
  await tp.clock.fastForward(3500);
  assert.equal(await hud(tp), 0);
  await tp.touchscreen.tap(900, 712);
  assert.equal(await hud(tp), 1);
  assert.equal(new URL(tp.url()).hash, '#2');
  await tp.touchscreen.tap(900, 360);
  assert.equal(await current(tp), 3);
  assert.equal(new URL(tp.url()).hash, '#3');
  await ctx.close();
});

test('1번 장으로 열면 조작 단추가 한 번 저절로 보였다가 숨는다. 가운데 장으로 열면 보이지 않는다', { skip }, async () => {
  const hud = async (p: Page) => { await p.waitForTimeout(300); return p.locator('.hud').evaluate((e) => Number(getComputedStyle(e).opacity)); };
  for (const [hash, first] of [['', 1], ['#1', 1], ['#4', 0]] as const) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 650 } });
    try {
      await page.clock.install();
      await load(page, `${s.url}/5-2/1/01/slides/${hash}`);
      assert.equal(await hud(page), first, `${hash || '번호 없음'}: 열자마자`);
      // 떠 있는 동안에도 다음 글쇠는 장을 넘긴다
      await page.keyboard.press(hash === '#4' ? 'ArrowLeft' : 'Space');
      assert.equal(await current(page), hash === '#4' ? 3 : 2);
      await page.clock.fastForward(3000);
      assert.equal(await hud(page), 0, `${hash || '번호 없음'}: 3초 뒤`);
    } finally { await page.close(); }
  }
});

test('장을 넘기면 화면 읽기 프로그램에 장 번호와 제목을, 정답을 연 뒤에만 정답을 알린다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const told = () => page.locator('.stage-say').textContent();
  const plain = (text: string | null) => text!.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
  try {
    const one = loadLesson('5-2/1/01');
    const title = (no: number) => { const x = one.slides[no - 1]; return x.layout === 'quiz' ? one.quiz.items[x.item - 1].q : 'title' in x ? x.title : (x as { term: string }).term; };
    await load(page, `${s.url}/5-2/1/01/slides/`);
    assert.equal(await page.locator('.stage-say').getAttribute('role'), 'status');
    // 두 번 읽히지 않게 조작 단추의 번호는 알리지 않는다
    assert.equal(await page.locator('.hud-count').getAttribute('aria-live'), null);
    assert.equal(await page.locator('.hud').getAttribute('aria-label'), STAGE_COPY.controls);
    assert.notEqual(STAGE_COPY.controls, STAGE_COPY.region);
    for (const no of [2, 3, 4]) {
      await page.keyboard.press('ArrowRight');
      assert.equal(plain(await told()), `${STAGE_COPY.slideLabel(no, one.slides.length)}, ${title(no)}`);
    }
    // 4번 장은 퀴즈다. 정답은 화면에 드러난 뒤에만 알린다. ○ 는 읽는 말로
    assert.ok(!(await told())!.includes(NOTE_COPY.answer));
    await page.keyboard.press('ArrowRight');
    assert.equal(await told(), `${NOTE_COPY.answer}: ${one.quiz.items[0].type === 'ox' && one.quiz.items[0].answer ? MARK_LABEL.yes : MARK_LABEL.no}`);
    // 새로 드러난 항목을 읽고, 두 차시 묶음의 장 번호는 차시마다 센다
    const two = loadLesson('5-2/1/02-03');
    const at = two.slides.findIndex((x) => x.layout === 'points') + 1;
    await load(page, `${s.url}/5-2/1/02-03/slides/#${at}`);
    await page.keyboard.press('ArrowRight');
    assert.equal(plain(await told()), (two.slides[at - 1] as { points: string[] }).points[1]);
    await page.keyboard.press('ArrowRight');
    assert.equal(plain(await told()), `3차시 ${STAGE_COPY.slideLabel(1, 4)}, ${(two.slides[at] as { title: string }).title}`);
  } finally { await page.close(); }
});

test('태블릿에서 손가락으로 밀면 장이 넘어가고, 두드리기와 벌려 키우기는 그대로다', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 810 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  /** 손가락마다 [처음, 끝] 자리로 움직인다 */
  const drag = async (...fingers: [[number, number], [number, number]][]) => {
    const at = (t: number) => fingers.map(([a, b], id) => ({ id, x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400); // 뒤따르는 click 이 있으면 그것까지
  };
  const scale = () => page.evaluate(() => visualViewport!.scale);
  try {
    await load(page, `${s.url}/5-2/1/01/slides/#2`);
    // 왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전. 한 번에 한 장이고, 어디에서 밀어도 같다
    await drag([[700, 300], [500, 320]]); assert.equal(await current(page), 3);
    await drag([[200, 300], [100, 300]]); assert.equal(await current(page), 4);
    await drag([[500, 300], [700, 280]]); assert.equal(await current(page), 3);
    // 짧게, 비스듬히, 위아래로 민 것은 넘기지 않는다
    await drag([[600, 300], [550, 300]]); await drag([[600, 300], [480, 220]]); await drag([[600, 300], [600, 600]]);
    assert.equal(await current(page), 3);
    // 두드리기: 오른쪽은 다음, 왼쪽은 이전
    await page.touchscreen.tap(900, 300); assert.equal(await current(page), 4);
    await page.touchscreen.tap(100, 300); assert.equal(await current(page), 3);
    // 두 손가락으로 벌리면 커지고 장은 그대로다. 키운 채로 미는 것은 화면을 옮기는 일이다
    assert.equal(await scale(), 1);
    await drag([[500, 300], [300, 300]], [[580, 300], [780, 300]]);
    assert.ok(await scale() > 1.5, `${await scale()}배`);
    assert.equal(await current(page), 3);
    const left = () => page.evaluate(() => visualViewport!.offsetLeft);
    const from = await left();
    await drag([[600, 300], [400, 300]]);
    assert.ok(await left() > from + 20, `${from} → ${await left()}`);
    assert.equal(await current(page), 3);
    // 글쇠 이름은 마우스가 있는 기기에서만 보인다
    assert.equal(await page.locator('.hud kbd').first().evaluate((e) => getComputedStyle(e).display), 'none');
  } finally { await ctx.close(); }
  const desk = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await load(desk, `${s.url}/5-2/1/01/slides/#2`);
  assert.notEqual(await desk.locator('.hud kbd').first().evaluate((e) => getComputedStyle(e).display), 'none');
  await desk.close();
});

test('글자 키는 교사 메모 창에서 끈다: 끄면 방향키·Space·PageUp·PageDown·Esc 만 듣고, 다시 열어도 꺼져 있다. 처음에는 켜져 있다', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const at = `${s.url}/5-2/1/05/slides/#2`;
  const button = page.locator('.notes-letters button');
  /** 글자 키가 바꾸는 것: 교사 메모, QR 창, 그림 크게 보기, 화면 가리기, 한꺼번에, 전체 화면과 발표자 창 */
  const state = () => page.evaluate(() => [
    ...['.notes', '.qr-layer', '.zoom-layer', '.stage-blank'].map((x) => document.querySelector<HTMLElement>(x)!.hidden),
    document.querySelector('[data-act="all"]')!.getAttribute('aria-pressed'), document.fullscreenElement === null, window.name,
  ]);
  const letters = async () => {
    for (const k of ['n', 'q', 'z', 'b', '.', 'a', 'f', 'p', 't']) await page.keyboard.press(k);
    for (const k of 'ㅜㅂㅋㅠㅁㄹㅔㅅ') await jamo(page, k);
  };
  try {
    await load(page, at);
    await page.keyboard.press('n');
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.match(await button.innerText(), new RegExp(`${STAGE_COPY.letters} ${STAGE_COPY.lettersOn}`));
    // 켜 둔 채로는 아무것도 저장하지 않는다
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    assert.match(await button.innerText(), new RegExp(STAGE_COPY.lettersOff));
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.notes').isVisible(), false);
    for (const again of [false, true]) {
      if (again) { await page.goto('about:blank'); await load(page, at); }
      const before = await state();
      await letters();
      assert.deepEqual(await state(), before, again ? '다시 연 뒤' : '끈 뒤');
      assert.equal(await current(page), 2);
      await page.keyboard.press('ArrowRight'); assert.equal(await current(page), 3);
      await page.keyboard.press('PageUp'); assert.equal(await current(page), 2);
      await page.keyboard.press('Space'); assert.equal(await current(page), 3);
      await page.keyboard.press('ArrowLeft'); assert.equal(await current(page), 2);
      // 단추에는 듣는 글쇠의 이름만 남는다
      const names = await page.locator('.hud kbd').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.textContent));
      assert.deepEqual(names, [STAGE_COPY.keys.prev, STAGE_COPY.keys.next, STAGE_COPY.keys.exit]);
    }
    // 단추로 연 창은 Esc 로 닫힌다. 메모 창에서 다시 켠다
    await page.locator('[data-act="qr"]').focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('.qr-layer').isVisible(), true);
    await page.keyboard.press('q');
    assert.equal(await page.locator('.qr-layer').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.qr-layer').isVisible(), false);
    await page.locator('[data-act="notes"]').focus(); await page.keyboard.press('Enter');
    await button.click();
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await page.keyboard.press('n');
    assert.equal(await page.locator('.notes').isVisible(), false);
  } finally { await ctx.close(); }
  // 저장이 막힌 브라우저에서도 수업 화면이 열리고, 끈 것은 그 화면에서만 이어진다
  const shut = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors: string[] = [];
  shut.on('pageerror', (e) => errors.push(e.message));
  await shut.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('막힘', 'SecurityError'); } }));
  await load(shut, at);
  await shut.keyboard.press('n');
  await shut.locator('.notes-letters button').click();
  await shut.keyboard.press('n');
  assert.equal(await shut.locator('.notes').isVisible(), true);
  assert.deepEqual(errors, []);
  await shut.close();
});

test('수업 화면이 떠 있는 동안 컴퓨터의 화면이 꺼지지 않게 해 달라고 한다', { skip }, async () => {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const asked: string[] = (window as unknown as { asked: string[] }).asked = [];
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async (kind: string) => { asked.push(kind); return Object.assign(new EventTarget(), { released: false, release: async () => {} }); } } });
  });
  await load(page, `${s.url}/5-2/1/01/slides/`);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { asked: string[] }).asked), ['screen']);
  await page.close();
});

test('숨어 있는 조작 단추는 손가락에 눌리지 않는다: 처음 누르면 단추가 보이기만 하고, 그 위쪽이면 장이 넘어가고, 보인 뒤에 누르면 듣는다', { skip }, async () => {
  for (const [width, height] of [[844, 390], [1180, 820]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const middle = async (act: string) => { const b = (await page.locator(`.hud [data-act="${act}"]`).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
    try {
      for (const act of ['notes', 'qr', 'credits', 'exit', 'zoom']) {
        await page.goto('about:blank');
        await load(page, `${s.url}/5-2/1/01/slides/#2`);
        assert.equal(await page.locator('.stage').evaluate((e) => e.classList.contains('is-awake')), false);
        const [x, y] = await middle(act);
        await page.touchscreen.tap(x, y);
        await page.waitForFunction(() => document.querySelector('.stage')?.classList.contains('is-awake'));
        assert.equal(await page.locator('.notes:visible, .qr-layer:visible, .zoom-layer:visible').count(), 0, `${width}×${height} ${act}`);
        // 아래쪽 12% 는 단추 자리라 장이 그대로고, 그 위는 장이라 넘어간다
        assert.equal(await current(page), y > height * 0.88 ? 2 : x < width / 3 ? 1 : 3, `${width}×${height} ${act} (${Math.round(x)}, ${Math.round(y)})`);
      }
      const [x, y] = await middle('notes');
      await page.touchscreen.tap(x, y);
      assert.equal(await page.locator('.notes').isVisible(), true);
    } finally { await ctx.close(); }
  }
});
