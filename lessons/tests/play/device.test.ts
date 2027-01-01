// 학생 페이지를 쓰는 기기와 종이: 휴대폰을 눕히고 세우기, 화면을 당겨 새로 고치기 막기, Ctrl+P 로 확인 퀴즈 뽑기.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { noChromium } from '../contract/helpers.ts';
import { CARE, SCORED, opener, playSite, serve } from './site.ts';

const skip = await noChromium();
// 다섯 문제: OX, 고르기 셋(물음 두 줄), 단답, 고르기 넷(보기마다 30자, 가장 긴 보기), 고르기 셋
const LONG = '강가에 모여 살던 사람들이 쌓아 두고 쓰던 둥근 돌무더기다';
const site = playSite('play-device', {
  [SCORED]: (raw) => {
    raw.quiz.items[2] = { type: 'short', q: '옛사람이 남긴 물건을 무엇이라고 하나요?', answer: '유물', accept: [], explain: '유물이라고 합니다.', facts: ['f1'] };
    raw.quiz.items.push(
      { type: 'choice', q: '강에서 볼 수 있는 돌은 무엇인가요?', choices: ['하나', '둘', '셋', '넷'].map((n) => `${n} ${LONG}`.slice(0, 30)), answer: 3, explain: '자갈은 강가에 많습니다.', facts: ['f1'] },
      { type: 'choice', q: '가장 큰 돌은 무엇인가요?', choices: ['모래', '바위', '조약돌'], answer: 2, explain: '바위가 가장 큽니다.', facts: ['f1'] },
    );
  },
});
let browser: Browser;
let server: Awaited<ReturnType<typeof serve>>;
let open: ReturnType<typeof opener>;
before(async () => {
  if (skip) return;
  site.build();
  server = await serve(site.out);
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  open = opener(browser, server.origin);
});
after(async () => { await browser?.close(); server?.close(); site.tmp.cleanup(); });
const current = '.q.is-current';

/** 지금 문제에 답하고 다음으로. right 가 false 면 틀린 답을 낸다. */
async function answer(page: Page, right: boolean) {
  const q = page.locator(current);
  const ans = (await q.getAttribute('data-answer'))!;
  if (await q.getAttribute('data-type') === 'short') { await q.locator('.short-input').fill(right ? ans : '모르겠어요'); await q.locator('.short-submit').click(); }
  else await q.locator(right ? `.ans[data-value="${ans}"]` : `.ans:not([data-value="${ans}"])`).first().click();
}
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const LYING = { width: 740, height: 360 }, STANDING = { width: 360, height: 740 };

test('눕힌 휴대폰: 문제마다 물음과 보기가 한 화면에 들어오고 누르는 자리는 56px 이상이다. 답한 뒤에는 다음 단추가 보인다 (740×360)', { skip }, async () => {
  for (const size of [LYING, { width: 844, height: 390 }]) {
    const { page, done } = await open(`/${SCORED}/quiz/`, { touch: true, ...size });
    for (let i = 0; i < 5; i++) {
      const at = `${size.width}×${size.height} ${i + 1}번`;
      const seen = await page.evaluate(() => {
        const q = document.querySelector('.q.is-current')!;
        const r = (e: Element) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: Math.round(b.left), height: b.height }; };
        return { q: r(q.querySelector('.q-text')!), targets: [...q.querySelectorAll('.ans, .short-input, .short-submit')].map(r) };
      });
      assert.ok(seen.q.top >= 0, `${at}: 물음이 화면 위로 나갔습니다`);
      for (const t of seen.targets) {
        assert.ok(t.bottom <= size.height, `${at}: 누를 것이 화면 밖에 있습니다 (${t.bottom})`);
        assert.ok(t.height >= 56, `${at}: 누르는 자리의 높이 ${t.height}`);
      }
      if (seen.targets.length > 2) assert.equal(new Set(seen.targets.map((t) => t.left)).size, 2, `${at}: 보기가 두 칸이 아닙니다`);
      assert.equal(await over(page), 0, `${at}: 가로 넘침`);
      await answer(page, i !== 1);
      const next = (await page.locator(`${current} [data-next]`).boundingBox())!;
      assert.ok(next.y >= 0 && next.y + next.height <= size.height, `${at}: 다음 단추가 화면 밖에 있습니다`);
      await page.locator(`${current} [data-next]`).tap();
    }
    const last = (await page.locator('[data-actions] > *').last().boundingBox())!;
    assert.ok(last.y + last.height <= size.height, `${size.width}×${size.height}: 끝 화면의 단추가 화면 밖에 있습니다 (${last.y + last.height})`);
    // 세우면 보기가 다시 한 줄에 하나다
    await page.locator('[data-restart]').tap();
    await answer(page, true);
    await page.locator(`${current} [data-next]`).tap();
    await page.setViewportSize(STANDING);
    assert.equal(new Set(await page.locator(`${current} .choice-btn`).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)))).size, 1);
    assert.equal(await over(page), 0, '세운 뒤 가로 넘침');
    await done();
  }
});

test('눕힌 휴대폰에서도 그림에 이름표를 놓는 활동의 그림과 번호가 첫 화면에 다 보인다 (740×360)', { skip }, async () => {
  const { page, done } = await open(`/${CARE}/play/`, { touch: true, ...LYING });
  const boxes = () => page.evaluate(() => {
    const r = (e: Element) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
    return { img: r(document.querySelector('.place-pic img')!), marks: [...document.querySelectorAll('.marker')].map(r) };
  });
  for (const size of [LYING, STANDING, LYING]) {
    await page.setViewportSize(size);
    await page.waitForFunction((w) => innerWidth === w, size.width);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const at = `${size.width}×${size.height}`;
    const { img, marks } = await boxes();
    assert.ok(img[1] >= 0 && img[3] <= size.height, `${at}: 그림이 첫 화면 밖으로 나갑니다 ${img}`);
    assert.ok(marks.length >= 2);
    for (const m of marks) assert.ok(m[0] >= img[0] && m[1] >= img[1] && m[2] <= img[2] && m[3] <= img[3], `${at}: 번호 ${m} 가 그림 ${img} 밖에 있습니다`);
    assert.equal(await over(page), 0, `${at}: 가로 넘침`);
  }
  await done();
});

test('넓은 화면에서도 이름표를 놓는 그림이 화면보다 커지지 않아, 그림과 이름표가 함께 보인다', { skip }, async () => {
  for (const [width, height] of [[1024, 768], [1366, 768], [1920, 1080]] as const) {
    const { page, done } = await open(`/${CARE}/play/`, { width, height });
    const img = (await page.locator('.place-pic img').boundingBox())!, card = (await page.locator('.tray-drop .chip').first().boundingBox())!;
    assert.ok(img.y >= 0 && img.y + img.height <= height, `${width}×${height}: 그림이 화면 밖으로 나갑니다 (${img.y + img.height})`);
    assert.ok(card.y + card.height <= height, `${width}×${height}: 첫 이름표가 화면 밖에 있습니다 (${card.y + card.height})`);
    await done();
  }
});

test('세로로 긴 그림(board-tall): 넓은 화면에서 그림은 왼쪽에, 이름표는 오른쪽에 나란히 보이고 내려도 그림이 남는다', { skip }, async () => {
  for (const [width, height] of [[1024, 768], [1280, 900], [1920, 1080]] as const) {
    const { page, done } = await open(`/${CARE}/play/`, { width, height });
    // 본보기의 그림은 가로로 길다. 세로로 긴 그림으로 바꿔 끼워 잰다
    await page.evaluate(async () => {
      document.querySelector('play-board')!.classList.add('board-tall');
      const img = document.querySelector<HTMLImageElement>('.place-pic img')!;
      img.removeAttribute('width'); img.removeAttribute('height');
      img.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 774" width="560" height="774"><rect width="560" height="774" fill="#ddd"/></svg>')}`;
      await img.decode();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    const at = `${width}×${height}`, pic = page.locator('.place-pic img');
    const img = (await pic.boundingBox())!, tray = (await page.locator('.tray').boundingBox())!;
    assert.ok(img.x + img.width <= tray.x, `${at}: 그림과 이름표가 겹치거나 위아래로 놓였습니다`);
    assert.ok(img.height >= height * 0.5, `${at}: 그림이 작습니다 (${Math.round(img.height)}px)`);
    assert.ok(tray.y + 100 <= height, `${at}: 이름표가 첫 화면 밖에 있습니다`);
    assert.equal(await over(page), 0, `${at}: 가로 넘침`);
    await done();
  }
});

test('카드를 고른 채 휴대폰을 눕히고 세워도 화면이 넘치지 않고, 안내 칸이 고른 카드 바로 아래를 따라간다 (740×360 ↔ 360×740)', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/play/`, { touch: true, ...LYING });
  // 안내 칸 위에 보이는 줄에 고른 카드가 있고, 꼭지가 그 카드의 폭 안을 가리킨다
  const pointing = () => page.evaluate(() => {
    const card = document.querySelector('.chip.is-picked')!.getBoundingClientRect();
    const bar = document.querySelector('[data-pickbar]')!, box = bar.getBoundingClientRect();
    const notch = box.left + parseFloat(getComputedStyle(bar, '::before').left) + 8;
    return { gap: Math.round(box.top - card.bottom), under: notch >= card.left && notch <= card.right, seen: box.top >= 0 && box.bottom <= window.innerHeight };
  });
  const cards = page.locator('.tray-drop .chip');
  for (const [k, side] of [[1, '오른쪽'], [0, '왼쪽']] as const) {
    await page.setViewportSize(LYING);
    const card = cards.nth(k);
    await card.locator('.chip-btn').tap();
    assert.ok(k === 0 ? (await card.boundingBox())!.x < 200 : (await card.boundingBox())!.x > 300, `${side} 줄의 카드가 아닙니다`);
    for (const size of [LYING, STANDING, LYING]) {
      await page.setViewportSize(size);
      await page.waitForFunction((w) => innerWidth === w, size.width);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const at = `${side} 카드 ${size.width}×${size.height}`;
      assert.equal(await over(page), 0, `${at}: 가로 넘침`);
      const p = await pointing();
      assert.ok(p.gap >= 0 && p.gap <= 24, `${at}: 안내 칸이 고른 카드 바로 아래에 있지 않습니다 (${p.gap}px)`);
      assert.deepEqual([p.under, p.seen], [true, true], `${at}: 꼭지가 다른 카드를 가리키거나 안내 칸이 화면 밖에 있습니다`);
    }
    await page.locator('[data-cancel]').tap();
  }
  await done();
});

test('화면을 아래로 당겨도 새로 고침이 되지 않게, 화면 끝에서 더 민 것이 페이지 밖으로 넘어가지 않는다', { skip }, async () => {
  // '당겨서 새로 고침'은 자동으로 해 볼 수 없다. 같은 규칙(overscroll-behavior)이 막는 일, 곧 틀 안의 페이지를 끝까지 민 뒤 바깥 페이지가 밀리는가를 본다.
  const ctx = await browser.newContext({ viewport: { width: 400, height: 700 } });
  const page = await ctx.newPage();
  await page.goto(`${server.origin}/${SCORED}/quiz/`);
  /** 화면 끝에서 더 밀었을 때 바깥 페이지가 밀린 거리. rule 이 false 면 학생 페이지의 규칙을 걷어 내고 민다 (시험의 틀이 맞는지 보려고). */
  const moved = async (src: string, rule: boolean) => {
    await page.evaluate((u) => { document.body.innerHTML = `<div style="height:300px"></div><iframe src="${u}" style="display:block;border:0;width:400px;height:500px"></iframe><div style="height:1500px"></div>`; }, src);
    await page.waitForFunction(() => !!document.querySelector('iframe')!.contentDocument?.querySelector('.student'));
    await page.waitForLoadState('networkidle');
    await page.evaluate((on) => {
      const doc = document.querySelector('iframe')!.contentDocument!;
      if (!on) for (const el of [doc.documentElement, doc.body]) el.style.overscrollBehavior = 'auto';
      scrollTo(0, 200);
    }, rule);
    await page.mouse.move(200, 350);
    for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -40); await page.waitForTimeout(50); }
    await page.waitForTimeout(200);
    return 200 - await page.evaluate(() => scrollY);
  };
  for (const asset of ['quiz', 'play']) {
    assert.ok(await moved(`/${SCORED}/${asset}/`, false) > 0, '시험의 틀이 밀리지 않습니다 (규칙을 걷으면 바깥으로 넘어가야 합니다)');
    assert.equal(await moved(`/${SCORED}/${asset}/`, true), 0, `${asset}: 화면 끝에서 더 민 것이 바깥으로 넘어갑니다`);
  }
  await ctx.close();
});

/** 빈칸과 줄, 낱말을 붙들어 두는 보이지 않는 글자(keepParticle)를 뺀 글 */
const plain = (s: string) => s.replace(/[\s\u2060\u200b]+/g, '');
/** 종이에 찍힌 글 */
async function paper(page: Page): Promise<{ pages: number; text: string }> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await page.pdf({ format: 'A4', margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } });
  const task = getDocument({ data: new Uint8Array(pdf), verbosity: 0 });
  try {
    const doc = await task.promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) text += (await (await doc.getPage(i)).getTextContent()).items.map((it) => ('str' in it ? it.str : '')).join('');
    return { pages: doc.numPages, text: plain(text) };
  } finally { await task.destroy(); }
}

test('확인 퀴즈를 Ctrl+P 로 뽑으면 문제가 모두 나오고 이름 칸이 있다. 풀이·정답·단추는 없고, 풀던 화면에서 뽑아도 같다', { skip }, async () => {
  const { page, done } = await open(`/${SCORED}/quiz/`, { width: 1366, height: 768 });
  const items = await page.locator('.q').evaluateAll((qs) => qs.map((q) => ({ q: q.querySelector('.q-text')!.textContent!, explain: q.querySelector('.feedback-explain')!.textContent! })));
  assert.equal(items.length, 5);
  /** 눈에 보이는 차례대로, 종이에 찍힐 번호와 글 */
  const choices = () => page.locator('.choices').evaluateAll((lists) => lists.map((l) => [...l.children]
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .map((li) => { const b = li.querySelector('.choice-btn')!; return `${getComputedStyle(b, '::before').content.replaceAll('"', '')} ${b.querySelector('.choice-text')!.lastChild!.textContent}`; })));
  const check = async (when: string) => {
    const { pages, text } = await paper(page);
    assert.equal(pages, 1, `${when}: 다섯 문제가 한 장에 들어가지 않습니다`);
    assert.match(text, /\(\)학년\(\)반\(\)번이름\(\)/, `${when}: 이름 칸`);
    let from = 0;
    for (const [i, it] of items.entries()) {
      const at = text.indexOf(`${i + 1}.${plain(it.q)}`, from);
      assert.ok(at >= from, `${when}: ${i + 1}번 문제가 종이에 없거나 차례가 다릅니다`);
      from = at;
      assert.ok(!text.includes(plain(it.explain)), `${when}: ${i + 1}번의 풀이가 종이에 있습니다`);
    }
    assert.doesNotMatch(text, /정답|고른답|쓴답|모르겠어요|다음문제|끝내기|확인하기|다시풀기|맞았습니다|틀림/, when);
    await page.emulateMedia({ media: 'print' });
    // 고른 답의 색과 흐린 글씨가 남지 않는다
    const looks = await page.locator('.ans').evaluateAll((els) => [...new Set(els.map((e) => { const s = getComputedStyle(e); return `${s.backgroundColor} ${s.color} ${s.borderTopWidth}`; }))]);
    assert.equal(looks.length, 1, `${when}: 보기의 모양이 서로 다릅니다 ${looks}`);
    const got = await choices();
    await page.emulateMedia({ media: null });
    return got;
  };
  const first = await check('처음');
  assert.deepEqual(first.map((l) => l.map((x) => x[0]).join('')), ['123', '1234', '123']);
  // 한 번 다 틀리고, 다시 풀어(보기가 섞인다) 셋째 문제에 틀린 답을 써 둔 화면에서 뽑는다
  for (let i = 0; i < 5; i++) { await answer(page, false); await page.locator(`${current} [data-next]`).click(); }
  await page.locator('[data-restart]').click();
  for (let i = 0; i < 3; i++) { await answer(page, false); if (i < 2) await page.locator(`${current} [data-next]`).click(); }
  assert.deepEqual(await check('풀던 화면'), first, '섞인 차례가 종이에 나왔습니다');
  await done();
});

test('두 차시 묶음의 퀴즈를 뽑으면 두 차시의 문제가 모두 나오고 차시 이름이 붙는다', { skip }, async () => {
  const { page, done } = await open(`/${CARE}/quiz/`, { width: 1366, height: 768 });
  const { text } = await paper(page);
  for (const [i, q] of (await page.locator('.q-text').allTextContents()).entries()) assert.ok(text.includes(`${i + 1}.${plain(q)}`), `${i + 1}번`);
  assert.match(text, /2차시1\..*2차시2\..*3차시3\..*3차시4\./);
  assert.doesNotMatch(text, /어느차시문제를풀까요/);
  await done();
});
