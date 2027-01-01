// 수업 화면(/<id>/slides/)의 장마다의 짜임을 Chromium 으로 열어 잰다. 조작과 화면 크기는 stage.test.ts 가 본다.
//  - 모든 장이 1920 × 1080, 1366 × 768, 1280 × 720, 1024 × 768 에서 넘치거나 겹치지 않는다
//  - 형식이 허락하는 가장 긴 글로 채운 장(stress.ts)도 넘치지 않는다. 닫는 따옴표와 조사는 한 줄에 (R18)
//  - 글 곁에 그림 하나를 둔 장은 두 칸 짜임(R12)을 지킨다: 그림 칸 42% 이상, 그림을 크게, 세로 가운데(긴 글은 위 끝), 빈 자리 3분의 1 남짓
//  - 그림 넷의 단계 장은 2 × 2 로 제목 아래를 다 쓰고, 칸마다 머리 한 줄 아래에 칸 폭 전체의 그림 상자를 둔다 (R22)
//  - 견주기 장: 함께 보는 그림 하나는 두 칸 짜임, 쪽마다 그림이면 출처 표시와 첫 항목이 같은 높이 (R23)
//  - 정답 표와 머리표 (R27)
//  - 장의 둘레 (R55): 모든 장의 바닥글 줄(stageFooter), 표지가 아닌 장의 두 자리 장 번호, 제 머리말이 없는 장의 단계 머리말
//  - 스크립트가 읽는 표시: 하나씩 드러낼 차례(data-step), 활동 장의 시간(data-timer·data-seconds)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { Browser } from 'playwright';
import { ROOT, loadLesson, scored, visibleLessons } from '#lib/content.ts';
import { keepParticle } from '#lib/site.ts';
import { FIXTURES, noChromium } from '../contract/helpers.ts';
import { sideProblems, slideProblems } from './helpers.ts';
import { SCORED_ID, type StageSite, addTimedSlide, open, stageSite } from './stage-site.ts';
import { DOLMEN_STEPS, QUOTED_QUESTION, SMALL_LABEL, STRESS_ID, makeStress } from './stress.ts';
import { SLIDE_COPY } from '#src/components/slides/copy.ts';
import { PHASE_LAYOUTS, slideCounter, slideFrame } from '#src/components/slides/counter.ts';

const OUT = path.join(ROOT, '.cache', 'tests', `slides-layouts-${process.pid}`);
const skip = await noChromium();
let browser: Browser;
// 이 파일의 시험이 같이 쓰는 사이트 둘. 한 번씩만 빌드하고, 시험마다 먼저 use() 로 로더가 읽을 명세를 고른다.
let fixtures: StageSite; // 시험용 명세 넷 그대로
let stress: StageSite; // 가장 긴 글로 채운 복사본
before(async () => {
  if (skip) return;
  browser = await (await import('playwright')).chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  fixtures = await stageSite(path.join(OUT, 'fixtures'), FIXTURES);
  stress = await stageSite(path.join(OUT, 'stress'), stressContent());
});
after(async () => { await browser?.close(); await fixtures?.close(); await stress?.close(); fs.rmSync(OUT, { recursive: true, force: true }); });

/** 시험용 명세를 복사해 두 차시 묶음을 가장 긴 글로 채운다. 그 활동 장 하나는 시간을 재어도 되는 차시에도 넣는다 (시간 상자를 서로 견준다). */
function stressContent(): string {
  const content = path.join(OUT, 'stress-content');
  fs.cpSync(FIXTURES, content, { recursive: true });
  const file = path.join(content, ...STRESS_ID.split('/'), 'lesson.yaml');
  const raw = YAML.parse(fs.readFileSync(file, 'utf8'));
  makeStress(content, raw);
  fs.writeFileSync(file, YAML.stringify(raw));
  addTimedSlide(content, raw.slides.slice(6).find((x: { minutes?: number; materials?: string[] }) => x.minutes && x.materials));
  return content;
}

/** 모든 묶음의 모든 장을 여러 화면 크기로 열어 어긋난 곳을 모은다 */
async function sweep(url: string, ids: string[], sizes: [number, number][]) {
  const bad: string[] = [];
  for (const [w, h] of sizes) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    for (const id of ids) {
      const n = loadLesson(id).slides.length;
      for (let i = 1; i <= n; i++) {
        await open(page, `${url}/${id}/slides/#${i}`);
        for (const p of await page.evaluate(slideProblems)) bad.push(`${id} ${i}번 장 ${w}×${h}: ${p}`);
        for (const p of await page.evaluate(sideProblems)) bad.push(`${id} ${i}번 장 ${w}×${h}: ${p}`);
        if (await page.evaluate(() => !!document.querySelector('.slide:not([hidden])[data-quiz]'))) {
          await page.keyboard.press('ArrowRight');
          for (const p of await page.evaluate(slideProblems)) bad.push(`${id} ${i}번 장(정답) ${w}×${h}: ${p}`);
        }
      }
    }
    await page.close();
  }
  return bad;
}

test('시험용 명세 넷: 모든 장이 화면 크기마다 넘치지 않는다', { skip }, async () => {
  fixtures.use();
  const ids = visibleLessons().map((l) => l.id);
  assert.equal(ids.length, 4);
  assert.deepEqual(await sweep(fixtures.url, ids, [[1920, 1080], [1366, 768], [1280, 720], [1024, 768]]), []);
});

test('가장 긴 글로 채운 장도 넘치지 않는다 (모든 layout, 그림 있음·없음)', { skip }, async () => {
  stress.use();
  const layouts = new Set(loadLesson(STRESS_ID).slides.map((x) => x.layout));
  assert.equal(layouts.size, 11, '모든 layout 이 들어 있어야 합니다');
  const bad = await sweep(stress.url, [STRESS_ID], [[1920, 1080], [1024, 768]]);
  // 그림 안의 글이 22 단위인 도해는 일부러 넣은 것이다. 재는 함수가 그것을 잡아야 하고, 그 밖에는 어긋난 곳이 없어야 한다.
  const known = bad.filter((b) => b.includes('그림 안의 글자가 작음') && b.includes(`"${SMALL_LABEL.text}"`) && b.includes(`${SMALL_LABEL.media}.svg`));
  assert.equal(known.length, 2, `22 단위 글을 화면 크기마다 한 번씩 잡아야 합니다:\n${bad.join('\n')}`);
  assert.deepEqual(bad.filter((b) => !known.includes(b)), []);

  const lesson = loadLesson(STRESS_ID);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    // R12: 글 곁에 그림 하나를 둔 장은 모두 두 칸 짜임이다 (sideProblems 가 위의 sweep 에서 재었다)
    const sided = lesson.slides.flatMap((x, i) => ((x.layout === 'points' || x.layout === 'question') && x.media ? [i + 1] : []));
    assert.ok(sided.length >= 6);
    for (const at of sided) {
      await open(page, `${stress.url}/${STRESS_ID}/slides/#${at}`);
      assert.equal(await page.locator(`#s${at} .sl-side`).count(), 1, `${at}번 장이 두 칸 짜임이 아닙니다`);
    }
    // R22: 그림 넷이고 글이 짧은 단계 장은 2 × 2 로 놓이고, 그림 상자는 칸 폭 전체(1920 무대에서 500px 넘게)이며 그림은 그 안에 contain 으로 가장 크게
    const four = lesson.slides.findIndex((x) => x.layout === 'steps' && x.steps.length === 4 && x.steps.every((st) => st.media === 'labelled')) + 1;
    await open(page, `${stress.url}/${STRESS_ID}/slides/#${four}`);
    assert.equal(await page.locator(`#s${four} [data-arrange]`).getAttribute('data-arrange'), 'grid');
    for (const f of await page.locator(`#s${four} .sl-step > .media`).evaluateAll((els) => els.map((e) => {
      const step = e.parentElement!.getBoundingClientRect(); const r = e.getBoundingClientRect(); const im = e.querySelector('img')!; const ir = im.getBoundingClientRect();
      const k = Math.min(ir.width / im.naturalWidth, ir.height / im.naturalHeight);
      return { box: r.width, cell: step.width, drawnW: im.naturalWidth * k, drawnH: im.naturalHeight * k, w: ir.width, h: ir.height };
    }))) {
      assert.ok(Math.abs(f.box - f.cell) < 1, `그림 상자 폭 ${f.box} / 칸 폭 ${f.cell}`);
      assert.ok(f.box >= 500, `그림 상자 폭 ${f.box.toFixed(0)}px`);
      assert.ok(Math.abs(f.drawnW - f.w) < 1 || Math.abs(f.drawnH - f.h) < 1, '그림이 상자에 맞게 가장 크게 그려지지 않았습니다');
    }
    // R18: 닫는 따옴표와 조사 사이에 WORD JOINER 를 넣어, 문제 글이 어디에서 줄을 바꾸든 ’ 와 은 이 한 줄에 있다
    const q = lesson.quiz.items.findIndex((it) => it.q === QUOTED_QUESTION) + 1;
    const at = lesson.slides.findIndex((x) => x.layout === 'quiz' && x.item === q) + 1;
    assert.ok(at > 0);
    const html = fs.readFileSync(path.join(stress.out, ...STRESS_ID.split('/'), 'slides', 'index.html'), 'utf8');
    assert.ok(html.includes('’\u2060은'), '수업 화면의 글이 keepParticle() 을 거치지 않았습니다');
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page, `${stress.url}/${STRESS_ID}/slides/#${at}`);
    const split = await page.evaluate((no) => {
      const h = document.querySelector<HTMLElement>(`#s${no} .sl-quiz-q`)!;
      const text = h.textContent!;
      const out: number[] = [];
      // 앞에 낱말을 하나씩 더 붙여 줄이 바뀌는 자리를 옮겨 가며 본다
      for (let k = 0; k <= 24; k++) {
        h.textContent = `${'가나 '.repeat(k)}${text}`;
        const node = h.firstChild!;
        const i = node.textContent!.indexOf('’');
        const r = document.createRange();
        r.setStart(node, i); r.setEnd(node, i + 1);
        const a = r.getBoundingClientRect();
        r.setStart(node, node.textContent!.indexOf('은', i)); r.setEnd(node, node.textContent!.indexOf('은', i) + 1);
        const b = r.getBoundingClientRect();
        if (Math.abs(a.top - b.top) > 2) out.push(k);
      }
      h.textContent = text;
      return out;
    }, at);
    assert.deepEqual(split, [], `’ 와 은 이 다른 줄로 갈렸습니다 (앞에 붙인 낱말 수: ${split})`);
  } finally { await page.close(); }
});

test('단계 장 2 × 2 (R22): 실제 차시의 단계 글 넷이 머리 한 줄에 40px 이상, 그림 상자는 칸 폭 전체, 제목 아래를 다 쓴다', { skip }, async () => {
  stress.use();
  const lesson = loadLesson(STRESS_ID);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    const at = lesson.slides.findIndex((x) => x.layout === 'steps' && x.steps.map((st) => st.text).join() === DOLMEN_STEPS.join() && x.steps.every((st) => st.media?.startsWith('step'))) + 1;
    assert.ok(at > 0);
    await open(page, `${stress.url}/${STRESS_ID}/slides/#${at}`);
    assert.equal(await page.locator(`#s${at} [data-arrange]`).getAttribute('data-arrange'), 'grid');
    const m = await page.evaluate((no) => {
      const sl = document.querySelector<HTMLElement>(`#s${no}`)!;
      const u = sl.getBoundingClientRect().width / 1920;
      const inner = sl.querySelector<HTMLElement>('.slide-in')!;
      const pad = Number.parseFloat(getComputedStyle(inner).paddingBottom);
      const bodyBottom = inner.getBoundingClientRect().bottom - pad;
      const title = sl.querySelector<HTMLElement>('.sl-title')!;
      const list = sl.querySelector<HTMLElement>('.sl-steps-list')!;
      const credit = sl.querySelector<HTMLElement>('.sl-shared-credit');
      const steps = [...sl.querySelectorAll<HTMLElement>('.sl-step')].map((st) => {
        const text = st.querySelector<HTMLElement>('.sl-step-text')!;
        const chip = st.querySelector<HTMLElement>('.sl-chip')!;
        const range = document.createRange(); range.selectNodeContents(text);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top)));
        const fig = st.querySelector<HTMLElement>('.media')!; const fr = fig.getBoundingClientRect();
        const im = fig.querySelector('img')!; const ir = im.getBoundingClientRect();
        const k = Math.min(ir.width / im.naturalWidth, ir.height / im.naturalHeight);
        return {
          lines: tops.size, size: Number.parseFloat(getComputedStyle(text).fontSize) / u, chip: Number.parseFloat(getComputedStyle(chip).fontSize) / u,
          chipRight: chip.getBoundingClientRect().right, textLeft: text.getBoundingClientRect().left, headBottom: Math.max(chip.getBoundingClientRect().bottom, text.getBoundingClientRect().bottom),
          figTop: fr.top, figW: fr.width / u, cellW: st.getBoundingClientRect().width / u, drawnW: (im.naturalWidth * k) / u,
          cx: (ir.left + ir.width / 2 - (fr.left + fr.width / 2)) / u,
        };
      });
      return {
        steps,
        titleGap: (list.getBoundingClientRect().top - (title.getBoundingClientRect().bottom + Number.parseFloat(getComputedStyle(title).marginBottom))) / u,
        bottomGap: (bodyBottom - (credit ?? list).getBoundingClientRect().bottom) / u,
      };
    }, at);
    for (const [i, st] of m.steps.entries()) {
      assert.equal(st.lines, 1, `${i + 1}단계 글이 ${st.lines}줄입니다`);
      assert.ok(st.size >= 40 - 0.5, `${i + 1}단계 글 ${st.size.toFixed(1)}px`);
      assert.ok(Math.abs(st.chip - st.size) < 0.5, '단계 표와 글의 크기가 다릅니다');
      assert.ok(st.textLeft > st.chipRight, '단계 표와 글이 한 줄에 나란하지 않습니다');
      assert.ok(st.figTop >= st.headBottom - 1, '그림 상자가 머리 아래에 있지 않습니다');
      assert.ok(Math.abs(st.figW - st.cellW) < 1 && st.figW >= 500, `그림 상자 폭 ${st.figW.toFixed(0)}px (칸 ${st.cellW.toFixed(0)}px)`);
      assert.ok(st.drawnW >= 500, `${i + 1}단계 그림 폭 ${st.drawnW.toFixed(0)}px`);
      assert.ok(Math.abs(st.cx) < 1, '그림이 상자의 가운데에 있지 않습니다');
    }
    // 제목 아래 자리를 모두 쓴다: 목록은 제목 바로 아래에서 시작하고, 목록(과 출처 표시)이 본문 자리의 아래 끝까지 닿는다
    assert.ok(Math.abs(m.titleGap) < 2, `제목과 목록 사이 ${m.titleGap.toFixed(0)}px`);
    assert.ok(Math.abs(m.bottomGap) < 2, `목록 아래 빈 자리 ${m.bottomGap.toFixed(0)}px`);

    // 꼴이 다른 그림(사진, 정사각형, 넓은 도해, 세로로 긴 도해)도 2 × 2 의 상자 안에 contain 으로 가운데 놓인다
    const mixed = lesson.slides.findIndex((x) => x.layout === 'steps' && x.steps.some((st) => st.media === 'sample')) + 1;
    await open(page, `${stress.url}/${STRESS_ID}/slides/#${mixed}`);
    assert.equal(await page.locator(`#s${mixed} [data-arrange]`).getAttribute('data-arrange'), 'grid');
    assert.deepEqual(await page.evaluate(slideProblems), []);
    const offs = await page.locator(`#s${mixed} .sl-step > .media img`).evaluateAll((imgs) => imgs.map((i) => {
      const im = i as HTMLImageElement; const r = im.getBoundingClientRect(); const f = im.closest('.media')!.getBoundingClientRect();
      return { fit: getComputedStyle(im).objectFit, pos: getComputedStyle(im).objectPosition, dx: Math.abs(r.left + r.width / 2 - (f.left + f.width / 2)) };
    }));
    for (const o of offs) { assert.equal(o.fit, 'contain'); assert.equal(o.pos, '50% 50%'); assert.ok(o.dx < 1); }
  } finally { await page.close(); }
});

test('견주기 장 (R23): 쪽마다 그림이면 출처 표시와 첫 항목이 같은 높이, 함께 보는 그림 하나는 두 칸 짜임', { skip }, async () => {
  stress.use();
  const lesson = loadLesson(STRESS_ID);
  for (const [w, h] of [[1920, 1080], [1366, 768], [1024, 768]] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    // 쪽마다 그림 하나 (꼴과 항목 수가 다른 두 쪽, 실제 차시 17번 장과 같은 꼴)
    const pair = lesson.slides.findIndex((x) => x.layout === 'compare' && x.left.media === 'square' && x.right.media === 'sample') + 1;
    await open(page, `${stress.url}/${STRESS_ID}/slides/#${pair}`);
    const m = await page.evaluate((no) => {
      const cards = [...document.querySelectorAll<HTMLElement>(`#s${no} .sl-card`)];
      return cards.map((c) => ({
        fig: c.querySelector('.media')!.getBoundingClientRect().height,
        credit: c.querySelector('.media-credit')!.getBoundingClientRect().top,
        bullet: c.querySelector('.sl-bullets > li')!.getBoundingClientRect().top,
      }));
    }, pair);
    assert.ok(Math.abs(m[0].fig - m[1].fig) < 1, `${w}×${h}: 그림 상자 높이 ${m[0].fig} / ${m[1].fig}`);
    assert.ok(Math.abs(m[0].credit - m[1].credit) < 1, `${w}×${h}: 출처 표시 높이 ${m[0].credit} / ${m[1].credit}`);
    assert.ok(Math.abs(m[0].bullet - m[1].bullet) < 1, `${w}×${h}: 첫 항목 높이 ${m[0].bullet} / ${m[1].bullet}`);
    assert.deepEqual(await page.evaluate(slideProblems), []);
    // 함께 보는 그림 하나 (R23a): 왼쪽에 상자 둘을 위아래로, 오른쪽에 그림. R12 의 잣대(sideProblems)를 지킨다
    const shared = lesson.slides.findIndex((x) => x.layout === 'compare' && !!x.media) + 1;
    await open(page, `${stress.url}/${STRESS_ID}/slides/#${shared}`);
    const k = await page.evaluate((no) => {
      const cards = [...document.querySelectorAll<HTMLElement>(`#s${no} .sl-side .sl-card`)].map((c) => c.getBoundingClientRect());
      const fig = document.querySelector<HTMLElement>(`#s${no} .sl-side > .media`)!.getBoundingClientRect();
      return { n: cards.length, stacked: cards.length === 2 && cards[1].top >= cards[0].bottom, left: cards.every((c) => c.right < fig.left) };
    }, shared);
    assert.deepEqual(k, { n: 2, stacked: true, left: true }, `${w}×${h}`);
    assert.deepEqual(await page.evaluate(sideProblems), [], `${w}×${h}`);
    assert.deepEqual(await page.evaluate(slideProblems), [], `${w}×${h}`);
    await page.close();
  }
});

test('정답 표와 머리표 (R27): 정답은 청록 표와 번호를 그대로, 산호색은 정답에 쓰지 않는다. 항목은 번호, 상자 안은 점, 마무리는 확인 표시', { skip }, async () => {
  stress.use();
  const lesson = loadLesson(STRESS_ID);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    for (let no = 1; no <= lesson.slides.length; no++) {
      const sl = lesson.slides[no - 1];
      await open(page, `${stress.url}/${STRESS_ID}/slides/#${no}`);
      if (sl.layout === 'quiz') await page.keyboard.press('ArrowRight');
      const r = await page.evaluate((n) => {
        const root = document.querySelector<HTMLElement>(`#s${n}`)!;
        const probe = document.createElement('i'); probe.style.color = 'var(--coral)'; document.body.append(probe);
        const coral = getComputedStyle(probe).color; probe.remove();
        const teal = (() => { const p = document.createElement('i'); p.style.color = 'var(--teal)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; })();
        const coralIn = (el: Element) => { const cs = getComputedStyle(el); return [cs.color, cs.backgroundColor, cs.borderTopColor].includes(coral); };
        const answer = root.querySelector('[data-answer]');
        const tag = answer?.querySelector<HTMLElement>('.sl-correct');
        const num = answer?.querySelector<HTMLElement>('.sl-num');
        return {
          coralOnAnswer: answer ? [answer, ...answer.querySelectorAll('*')].some((e) => coralIn(e)) : false,
          tag: tag ? { shown: tag.getClientRects().length > 0, color: getComputedStyle(tag).color, border: getComputedStyle(tag).borderTopColor, bg: getComputedStyle(tag).backgroundColor } : null,
          num: num ? { shown: num.getClientRects().length > 0, bg: getComputedStyle(num).backgroundColor, rowBg: getComputedStyle(answer!).backgroundColor } : null,
          teal,
          points: [...root.querySelectorAll('.sl-points .sl-list > li')].map((li) => !!li.querySelector(':scope > .sl-num')),
          dots: [...root.querySelectorAll('.sl-bullets > li, .sl-materials > li')].map((li) => getComputedStyle(li, '::before').backgroundColor === teal && getComputedStyle(li, '::before').borderRadius === '50%'),
          checks: [...root.querySelectorAll('.sl-checks > li')].map((li) => getComputedStyle(li, '::before').borderRightColor === teal && getComputedStyle(li, '::before').transform !== 'none'),
        };
      }, no);
      assert.equal(r.coralOnAnswer, false, `${no}번 장: 정답에 산호색이 있습니다`);
      if (r.tag) {
        assert.ok(r.tag.shown, `${no}번 장: 정답 표가 보이지 않습니다`);
        assert.equal(r.tag.color, r.teal); assert.equal(r.tag.border, r.teal);
      }
      if (r.num) {
        assert.ok(r.num.shown, `${no}번 장: 정답 칸의 번호가 없습니다`);
        assert.notEqual(r.num.bg, r.num.rowBg, `${no}번 장: 정답 칸의 번호 동그라미가 바탕에 묻힙니다`);
      }
      if (sl.layout === 'points') assert.deepEqual(r.points, sl.points.map(() => true), `${no}번 장: 항목에 번호가 없습니다`);
      assert.ok(r.dots.every(Boolean), `${no}번 장: 상자 안 목록의 머리표가 점이 아닙니다`);
      if (sl.layout === 'compare') assert.equal(r.dots.length, sl.left.points.length + sl.right.points.length);
      if (sl.layout === 'activity') assert.equal(r.dots.length, sl.materials.length);
      if (sl.layout === 'closing') { assert.equal(r.checks.length, sl.points.length); assert.ok(r.checks.every(Boolean)); }
    }
  } finally { await page.close(); }
});

test('장의 둘레 (R55): 바닥글 줄, 두 자리 장 번호, 단계 머리말', { skip }, async () => {
  fixtures.use();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    let phased = 0;
    for (const lesson of visibleLessons()) {
      for (let no = 1; no <= lesson.slides.length; no++) {
        const slide = lesson.slides[no - 1];
        const want = slideFrame(lesson, no);
        await open(page, `${fixtures.url}/${lesson.id}/slides/#${no}`);
        const at = `${lesson.id} ${no}번 장(${slide.layout})`;
        const m = await page.evaluate((n) => {
          const sl = document.querySelector<HTMLElement>(`#s${n}`)!;
          const u = sl.getBoundingClientRect().width / 1920;
          const top = sl.getBoundingClientRect().top;
          const box = (sel: string) => { const e = sl.querySelector<HTMLElement>(sel); if (!e) return null; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { text: e.textContent, top: (r.top - top) / u, bottom: (r.bottom - top) / u, left: r.left / u, right: r.right / u, size: Number.parseFloat(cs.fontSize) / u, weight: cs.fontWeight, color: cs.color }; };
          const probe = document.createElement('i'); probe.style.color = 'var(--teal)'; document.body.append(probe);
          const teal = getComputedStyle(probe).color; probe.remove();
          return { foot: box('.sl-foot'), counter: box('.sl-counter'), phase: box('.sl-phase'), title: box('.sl-title'), teal };
        }, no);
        // 바닥글 줄: 모든 장, 장 번호와 같은 크기
        assert.equal(m.foot?.text, want.footer, `${at}: 바닥글 줄`);
        assert.ok(Math.abs(m.foot!.size - 24) < 0.5, `${at}: 바닥글 줄 ${m.foot!.size}px`);
        // 장 번호: 표지에는 없고, 그 밖에는 두 자리 ("05 / 22", "3차시 01 / 04"), 바닥글 줄과 같은 줄에 겹치지 않게
        if (slide.layout === 'title') assert.equal(m.counter, null, `${at}: 표지에 장 번호가 있습니다`);
        else {
          assert.equal(m.counter?.text, slideCounter(lesson, no).text);
          assert.match(m.counter!.text!, /^(\d+차시 )?\d{2} \/ \d{2}$/);
          assert.equal(m.counter!.weight, '500', `${at}: 장 번호는 Pretendard Medium(500)`);
          assert.ok(Math.abs(m.counter!.bottom - m.foot!.bottom) < 0.5, `${at}: 장 번호와 바닥글 줄의 아래 끝이 다릅니다`);
          assert.ok(m.foot!.right < m.counter!.left - 24, `${at}: 바닥글 줄이 장 번호에 닿습니다`);
        }
        // 단계 머리말: 제 머리말이 없는 장만, 청록 굵게 28px 이상, 제목 위에서 제목과 겹치지 않는다. 제목은 머리말이 없는 장과 같은 높이(80)
        assert.equal(m.phase?.text ?? undefined, want.phase, `${at}: 단계 머리말`);
        if (!PHASE_LAYOUTS.includes(slide.layout)) assert.equal(m.phase, null, `${at}: 제 머리말이 있는 장에 단계 머리말이 있습니다`);
        if (m.phase) {
          phased++;
          assert.ok(m.phase.size >= 28, `${at}: 단계 머리말 ${m.phase.size}px`);
          assert.equal(m.phase.color, m.teal);
          assert.ok(Number(m.phase.weight) >= 700);
          assert.ok(m.phase.bottom <= m.title!.top + 0.5, `${at}: 단계 머리말이 제목과 겹칩니다`);
        }
        if (m.title) assert.ok(Math.abs(m.title.top - 80) < 0.5, `${at}: 제목이 ${m.title.top.toFixed(1)} 에서 시작합니다`);
      }
    }
    assert.ok(phased >= 6, `단계 머리말이 있는 장 ${phased}`);
  } finally { await page.close(); }
});

/** 하나씩 드러낼 항목의 글 (장에 놓인 차례) */
function stepTexts(slide: ReturnType<typeof loadLesson>['slides'][number]): string[] {
  if (slide.layout === 'points') return slide.points;
  if (slide.layout === 'steps') return slide.steps.map((s) => s.text);
  if (slide.layout === 'compare') return [...slide.left.points, ...slide.right.points];
  return [];
}

test('하나씩 드러낼 차례 (data-step): 항목·단계·견주기 장의 항목마다 1부터 이어지고, 견주기는 왼쪽 다음에 오른쪽을 센다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const seen = new Set<string>();
  try {
    for (const s of [fixtures, stress]) {
      s.use();
      for (const lesson of visibleLessons()) {
        await open(page, `${s.url}/${lesson.id}/slides/`);
        const got = await page.locator('.slide').evaluateAll((slides) => slides.map((sl) => [...sl.querySelectorAll<HTMLElement>('[data-step]')]
          .map((e) => [e.dataset.step, (e.querySelector('.sl-li-text, .sl-step-text') ?? e).textContent])));
        // 항목이 하나도 빠지지 않고, 이름표·그림이나 다른 장에는 번호가 없다
        assert.deepEqual(got, lesson.slides.map((x) => stepTexts(x).map((t, i) => [String(i + 1), keepParticle(t)])), lesson.id);
        // 번호는 줄 전체(li)에 있다: 항목의 번호 동그라미, 단계의 표와 그림도 글과 함께 드러난다
        assert.equal(await page.locator('[data-step]:not(li)').count(), 0);
        for (const x of lesson.slides) if (stepTexts(x).length) seen.add(x.layout);
      }
    }
    assert.deepEqual([...seen].sort(), ['compare', 'points', 'steps']);
  } finally { await page.close(); }
});

test('활동 장의 시간: 시간을 재어도 되는 차시에서만 단추(data-timer, 초는 data-seconds)이고, 글자만 찍은 것과 똑같이 보인다', { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    stress.use();
    const seen = { button: 0, text: 0 };
    for (const lesson of visibleLessons()) {
      await open(page, `${stress.url}/${lesson.id}/slides/`);
      const got = await page.locator('.slide').evaluateAll((slides) => slides.map((sl) => ({
        timers: [...sl.querySelectorAll<HTMLElement>('[data-timer], [data-seconds]')].map((e) => [e.tagName, e.getAttribute('type'), e.dataset.seconds]),
        time: sl.querySelector('.sl-aside-big')?.textContent,
      })));
      lesson.slides.forEach((x, i) => {
        const minutes = x.layout === 'activity' ? x.minutes : undefined;
        const timed = minutes !== undefined && scored(lesson);
        assert.deepEqual(got[i].timers, timed ? [['BUTTON', 'button', String(minutes * 60)]] : [], `${lesson.id} ${i + 1}번 장`);
        assert.equal(got[i].time, minutes === undefined ? undefined : `${minutes}${SLIDE_COPY.minuteUnit}`, `${lesson.id} ${i + 1}번 장`);
        if (minutes !== undefined) seen[timed ? 'button' : 'text']++;
      });
    }
    assert.ok(seen.button >= 1 && seen.text >= 1, JSON.stringify(seen));

    // 같은 활동 장을 두 차시에 넣었다 (stressContent): 상자·이름·숫자·그 아래 준비물의 자리와 글꼴이 모두 같다
    const at = loadLesson(SCORED_ID).slides.findIndex((x) => x.layout === 'activity') + 1;
    const { title } = loadLesson(SCORED_ID).slides[at - 1] as { title: string };
    const same = loadLesson(STRESS_ID).slides.findIndex((x) => x.layout === 'activity' && x.title === title && !!x.minutes) + 1;
    const look = async (id: string, no: number) => {
      await open(page, `${stress.url}/${id}/slides/#${no}`);
      return page.locator(`#s${no} .sl-aside`).evaluate((aside) => [aside, ...aside.querySelectorAll('.sl-aside-block, .sl-aside-label, .sl-aside-big, li')].map((e) => {
        const r = e.getBoundingClientRect(); const c = getComputedStyle(e);
        return [r.x, r.y, r.width, r.height, c.fontFamily, c.fontSize, c.fontWeight, c.lineHeight, c.letterSpacing, c.textAlign, c.color, c.backgroundColor, c.borderTopWidth, e.textContent!.trim()];
      }));
    };
    const button = await look(SCORED_ID, at);
    assert.ok(button.length >= 7);
    assert.deepEqual(button, await look(STRESS_ID, same));
  } finally { await page.close(); }
});
