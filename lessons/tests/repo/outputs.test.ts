// 산출물 검사 (checks/outputs.mjs, docs/CONTRACT.md 11절).
// 계약의 시험용 사이트(tests/contract/fixtures/site)를 .cache/tests/ 아래에 빌드하고, PDF 는 Chromium 으로, PPTX 는 손으로 만든 zip 으로 채운 뒤
// 멀쩡한 것은 통과하고 일부러 틀리게 만든 것은 걸리는지 본다. Chromium 이 없으면 빌드해 보는 시험은 건너뛴다 (16절).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as c from '#lib/content.ts';
import { SITE } from '#lib/site.ts';
import type { RoutedKind } from '#lib/site.ts';
import { addonTools } from '../contract/addon-helpers.ts';
import { buildSite, FIXTURES, noChromium, tempContent } from '../contract/helpers.ts';
import { pngHeader, pptxWith, runNode, scratch } from './helpers.ts';
import { LIMIT, checkTotal, checkWithheld, cssLoads, externalLoads, playWeight, rangeMedia } from '../../checks/outputs.mjs';
import { THUMB_KINDS } from '../../scripts/thumbs.mjs';
import { imageSize, readPptx } from '../../checks/files.mjs';

const skip = await noChromium();
const OUT = path.join(scratch('outputs'), 'site');
after(() => fs.rmSync(path.dirname(OUT), { recursive: true, force: true }));

test('사이트 밖에서 불러오는 것만 잡고, 링크(<a>)와 주소를 알리는 <link> 는 그대로 둔다', () => {
  const html = `<link rel="stylesheet" href="https://fonts.example/a.css"><link rel="canonical" href="https://nalssam.github.io/x/">
    <script src="//cdn.example/x.js"></script><script src="/_astro/a.js"></script><img src="/media/a.png" srcset="/a.png 1x, https://cdn.example/b.png 2x">
    <a href="https://github.com/nalssam">깃허브</a><iframe src="https://video.example/embed"></iframe>
    <style>@font-face{src:url("https://fonts.example/f.woff2")} .a{background:url(/media/a.png)}</style>`;
  assert.deepEqual(externalLoads(html), [
    '<link> https://fonts.example/a.css', '<script> //cdn.example/x.js', '<img> https://cdn.example/b.png', '<iframe> https://video.example/embed',
    'CSS https://fonts.example/f.woff2',
  ]);
  assert.deepEqual(cssLoads('@import url("https://x.example/a.css"); @import "/b.css";'), ['https://x.example/a.css']);
});

test('화면 폭 규칙은 옛 태블릿이 읽지 못하는 꼴(width<=760px)만 잡는다', () => {
  const css = '@media (max-width:760px){a{color:red}}@media print{a{color:#000}}@media (width<=760px){a{color:red}}@media (min-width:600px) and (height>400px){b{top:0}}'
    + '@container (width<=42em){c{top:0}}.a>.b{content:"<"}@media(prefers-reduced-motion:reduce){*{animation:none}}';
  assert.deepEqual(rangeMedia(css), ['(width<=760px)', '(min-width:600px) and (height>400px)']);
  assert.deepEqual(rangeMedia('@media (400px <= width <= 700px) { a { color: red } }'), ['(400px <= width <= 700px)']);
});

test('웹 활동의 그림은 같은 것을 한 번만, 크기가 여럿이면 가장 작은 파일로 센다', () => {
  const dir = scratch('play-weight');
  const put = (f: string, size: number) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), Buffer.alloc(size)); };
  put('media/a/one.jpg', 1000); put('media/a/480/one.jpg', 300); put('media/a/two.png', 50); put('media/a/한글.png', 7);
  try {
    assert.equal(playWeight(dir, '<img src="/media/a/one.jpg" alt=""><img alt="" src="/media/a/one.jpg">'), 1000);
    assert.equal(playWeight(dir, '<img src="/base/media/a/one.jpg" srcset="/base/media/a/480/one.jpg 373w, /base/media/a/one.jpg 932w" alt="">'), 300);
    assert.equal(playWeight(dir, `<img src="/media/a/two.png"><img src="/media/a/${encodeURIComponent('한글')}.png"><img src="/media/a/none.png"><img src="/_astro/logo.svg">`), 57);
    assert.equal(playWeight(dir, '<p>그림이 없는 활동</p>'), 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('사이트 전체의 크기: 한도의 80% 부터 알리고, 넘으면 멈춘다', () => {
  const said = (total: number) => { const out: string[] = []; checkTotal('dist', total, { fail: (_: string, t: string) => out.push(`고칠 것 ${t}`), note: (_: string, t: string) => out.push(`알림 ${t}`) }); return out; };
  assert.deepEqual(said(LIMIT.site * 0.79), []);
  assert.deepEqual(said(LIMIT.site * 0.81), ['알림 사이트 전체가 810MB 입니다. 한도(1000MB)의 81% 입니다. 차시를 더 올리기 전에 큰 파일을 줄입니다']);
  assert.deepEqual(said(LIMIT.site * 1.01), ['고칠 것 사이트 전체가 1010MB 입니다 (1000MB 까지). 큰 파일을 줄입니다']);
});

test('급히 내린 자료의 주소마다 안내가 있어야 하고, 그 자료의 페이지가 남아 있으면 안 된다', () => {
  const t = tempContent('outputs-withheld');
  const dir = path.join(path.dirname(t.dir), 'dist');
  const found = () => { const out: string[] = []; checkWithheld(dir, { fail: (where: string, text: string) => out.push(`${where.split('/dist/')[1]}: ${text}`) }); return out; };
  const put = (route: string, html: string) => { const f = path.join(dir, route, 'index.html'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); };
  const saved = process.env.SHOW_DRAFTS;
  delete process.env.SHOW_DRAFTS;
  try {
    addonTools(t).publishLesson('5-2/1/01');
    assert.deepEqual(found(), []);
    fs.writeFileSync(c.withheldFile(), '- id: "5-2/1/01"\n  date: "2027-01-10"\n  reason: 시험\n');
    const routes = c.withheldRoutes().map((r) => r.route);
    assert.equal(found().length, routes.length);
    assert.match(found()[0], /^5-2\/1\/01\/index\.html: 급히 내린 자료의 주소에 안내가 없습니다/);
    for (const r of routes) put(r, '<main data-withheld><p>확인하는 동안 내렸습니다</p></main>');
    assert.deepEqual(found(), []);
    // 안내는 '실리지 않는 묶음의 페이지'로 세지 않는다. 안내의 자리가 아닌 곳에 남은 것은 그대로 걸린다.
    put('/', '<!doctype html><title>첫 화면</title>');
    const all = () => runNode('checks/outputs.mjs', ['--out', dir], { CONTENT_DIR: t.dir, SITE_URL: 'https://example.org' });
    assert.equal(all().code, 0, all().all);
    put('/5-2/1/01/old/', '<main data-withheld>안내의 자리가 아닌 곳</main>');
    assert.match(all().out, /5-2\/1\/01: 이번 빌드에 실리지 않는 묶음의 페이지입니다/);
    fs.rmSync(path.join(dir, '5-2', '1', '01', 'old'), { recursive: true });
    put('/5-2/1/01/quiz/', '<main><h1>확인 퀴즈</h1></main>');
    assert.deepEqual(found(), ['5-2/1/01/quiz/index.html: 급히 내린 자료의 페이지가 그대로 실렸습니다. 이 주소에는 안내(data-withheld)만 놓입니다']);
  } finally {
    if (saved !== undefined) process.env.SHOW_DRAFTS = saved;
    t.cleanup();
  }
});

test('평가지의 교사용 글(풀이, 채점 기준)이 아이에게 주는 PDF 에 섞이면 잡고, 교사용 벌에서는 잡지 않는다', { skip }, async () => {
  const t = tempContent('outputs-key');
  const dir = path.join(path.dirname(t.dir), 'dist');
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    addonTools(t).put('5-2/1/01', 'test');
    const key = c.teacherStrings(c.loadAddon('5-2/1/01', 'test')).find((s) => s.path.startsWith('body') && s.text.replace(/\s/g, '').length >= 10);
    assert.ok(key, '평가지의 본보기(addon-helpers.ts 의 BODY)에 열 자가 넘는 교사용 글이 있어야 합니다');
    const page = await browser.newPage();
    await page.setContent(`<style>@page{size:A4;margin:0}</style>${SITE.draftNotice} ${key.text}`);
    const pdf = await page.pdf({ preferCSSPageSize: true });
    const files = path.join(dir, 'files', '5-2', '1', '01');
    fs.mkdirSync(files, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>시험</title>');
    for (const name of ['test.pdf', 'test-teacher.pdf']) fs.writeFileSync(path.join(files, name), pdf);
    const r = runNode('checks/outputs.mjs', ['--out', dir, '--only', '5-2/1/01'], { CONTENT_DIR: t.dir, SHOW_DRAFTS: '1' });
    assert.ok(r.out.includes(`files/5-2/1/01/test.pdf: 교사용 글이 평가지 PDF 에 있습니다 (${key.path})`), r.all);
    assert.doesNotMatch(r.out, /test-teacher\.pdf: 교사용 글이/);
  } finally {
    await browser.close();
    t.cleanup();
  }
});

test('PPTX 를 읽어 장 수, 글, 그림의 표시 크기와 자르기 값을 꺼낸다', () => {
  const deck = readPptx(pptxWith([
    { cx: 1600, cy: 900, image: pngHeader(1600, 900) },
    { cx: 1600, cy: 1600, image: pngHeader(1600, 900), crop: '<a:srcRect l="1000" r="0"/>' },
  ], '검수 전 초안입니다. &amp; 끝', 3));
  assert.equal(deck.slides, 3);
  assert.ok(deck.text.startsWith('검수 전 초안입니다. & 끝'));
  assert.deepEqual(deck.pictures.map((p) => [p.slide, p.cx, p.cy, p.size, p.crop]), [
    [1, 1600, 900, { w: 1600, h: 900 }, {}],
    [1, 1600, 1600, { w: 1600, h: 900 }, { l: 1000, r: 0 }],
  ]);
  assert.deepEqual(imageSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 249"></svg>'), 'a.svg'), { w: 190, h: 249 });
});

/** 크기만 맞춘 미리보기 그림 (JPEG). 빌드에서는 scripts/thumbs.mjs 가 찍는다. */
async function jpeg(page: import('playwright').Page, width: number, height: number): Promise<Buffer> {
  await page.setViewportSize({ width, height });
  await page.setContent('<body style="margin:0;background:#f3f0e8">미리보기</body>');
  return page.screenshot({ type: 'jpeg', quality: 70 });
}

/** printJobs() 의 쪽수와 방향대로 PDF 를 찍고(바닥글은 sheetFooter()), 수업 화면 장 수에 그림 출처 한 장을 더한 PPTX 와 미리보기 그림을 만든다 */
async function fillFiles(out: string, page: import('playwright').Page) {
  const thumb = await jpeg(page, 480, 360);
  for (const lesson of c.visibleLessons()) {
    for (const kind of THUMB_KINDS.filter((k) => (c.readyKinds(lesson) as string[]).includes(k)) as RoutedKind[]) {
      const file = c.thumbFile(lesson.id, kind, ['--out', out]);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, thumb);
    }
    for (const job of c.printJobs(lesson)) {
      const sheets = Array.from({ length: job.pages }, (_, i) => `<section style="height:100vh;break-after:page">${job.label} ${i + 1}쪽<footer>${c.sheetFooter(lesson)}</footer></section>`).join('');
      await page.setContent(`<style>@page{size:A4 ${job.print.orientation};margin:0}body{margin:0}</style>${sheets}`);
      const file = path.join(out, job.file);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    }
    const pics = c.shownMedia(lesson, 'slides').map(() => ({ cx: 1600, cy: 900, image: pngHeader(1600, 900) }));
    fs.writeFileSync(path.join(out, c.pptxFile(lesson).file), pptxWith(pics, c.footerNotice(lesson), lesson.slides.length, 1));
  }
}

test('미리 보기 빌드: 멀쩡한 산출물은 통과하고, 틀린 쪽수·쪽 크기·바깥 주소·focus·늘어난 그림·잘못 그린 그림·빠진 파일을 잡는다', { skip }, async () => {
  const env = { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1' };
  buildSite(OUT, env, { root: path.join(c.ROOT, 'tests', 'contract', 'fixtures', 'site') });
  const saved = { ...process.env };
  Object.assign(process.env, env);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const l of c.visibleLessons()) for (const m of l.media) {
      const to = path.join(OUT, c.mediaRoute(l, m.id));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(c.mediaFile(l, m.id), to);
    }
    const page = await browser.newPage();
    await fillFiles(OUT, page);
    const outputs = () => runNode('checks/outputs.mjs', ['--out', OUT], env);
    let r = outputs();
    assert.equal(r.code, 0, r.all);
    assert.match(r.out, /^산출물 검사 · .* · 미리 보기 빌드\(SHOW_DRAFTS=1\) · 묶음 4개 · html \d+쪽/);
    assert.match(r.out, /통과했습니다\.$/m);

    // ── 일부러 틀리게 만든다 ──
    const lesson = c.loadLesson('5-2/1/01');
    const ws = path.join(OUT, c.printJobs(lesson)[0].file);
    await page.setContent('<style>@page{size:A4 landscape;margin:0}</style>쪽 크기가 틀린 학습지');
    fs.writeFileSync(ws, await page.pdf({ preferCSSPageSize: true }));
    const cards = c.printJobs(lesson).find((j) => j.kind === 'cards')!;
    await page.setContent(`<style>@page{size:A4;margin:0}</style>${SITE.draftNotice}`);
    fs.writeFileSync(path.join(OUT, cards.file), await page.pdf({ preferCSSPageSize: true }));
    const index = path.join(OUT, '5-2', '1', '01', 'index.html');
    const focus = c.findBundle('5-2/1/01')!.bundle.focus;
    fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace('</main>', `<p>${focus}</p><img src="/media/5-2/1/01/stone.svg" alt="" style="object-fit:cover;width:10px;height:50px"><script src="https://cdn.example/x.js"></script></main>`));
    fs.writeFileSync(path.join(OUT, c.pptxFile(lesson).file), pptxWith([{ cx: 1600, cy: 1600, image: pngHeader(1600, 900) }], SITE.aiNotice, lesson.slides.length, 1));
    fs.rmSync(path.join(OUT, c.pptxFile(c.loadLesson('5-2/1/04')).file));
    // 그림 출처 장이 빠진 PPTX: 장 수가 명세의 수업 화면 장 수와 꼭 같다
    const two = c.loadLesson('5-2/1/02-03');
    const twoPics = c.shownMedia(two, 'slides').map(() => ({ cx: 1600, cy: 900, image: pngHeader(1600, 900) }));
    fs.writeFileSync(path.join(OUT, c.pptxFile(two).file), pptxWith(twoPics, c.footerNotice(two), two.slides.length, 0));
    // 미리보기 그림: 빠진 것, PNG, 너무 넓은 것, 너무 무거운 것, 준비되지 않은 자료의 것
    const thumbs = path.join(OUT, 'files', '5-2', '1', '01', 'thumbs');
    fs.rmSync(path.join(thumbs, 'quiz.jpg'));
    fs.writeFileSync(path.join(thumbs, 'cards.jpg'), pngHeader(480, 360));
    fs.writeFileSync(path.join(thumbs, 'worksheet.jpg'), await jpeg(page, 600, 450));
    fs.writeFileSync(path.join(thumbs, 'slides.jpg'), Buffer.concat([await jpeg(page, 480, 270), Buffer.alloc(61 * 1024)]));
    // 시험용 한 차시의 컬러링 도안은 skip 이다
    fs.writeFileSync(path.join(thumbs, 'coloring.jpg'), await jpeg(page, 480, 360));
    // 옛 태블릿이 읽지 못하는 폭 규칙 (CSS 파일과 html 안의 <style>), 1MB 가 넘는 html, 풀이가 섞인 학습지, 무거운 웹 활동
    fs.writeFileSync(path.join(OUT, '_astro', 'wide.css'), '@media (width<=760px){a{color:red}}');
    const four = path.join(OUT, '5-2', '1', '04', 'index.html');
    fs.writeFileSync(four, `${fs.readFileSync(four, 'utf8')}<style>@media (width>900px){a{color:red}}</style><!--${'가'.repeat(400_000)}-->`);
    await page.setContent(`<style>@page{size:A4;margin:0}</style>${SITE.draftNotice} ${two.worksheet.guide.map((g) => g.text).join(' ')}`);
    fs.writeFileSync(path.join(OUT, c.printJobs(two)[0].file), await page.pdf({ preferCSSPageSize: true }));
    const play = path.join(OUT, '5-2', '1', '01', 'play', 'index.html'); // 시험용 사이트에는 웹 활동 페이지가 없다
    fs.writeFileSync(path.join(OUT, 'media', '5-2', '1', '01', 'big.jpg'), Buffer.concat([await jpeg(page, 480, 360), Buffer.alloc(300 * 1024)]));
    fs.mkdirSync(path.dirname(play), { recursive: true });
    fs.writeFileSync(play, '<!doctype html><title>웹 활동</title><body data-draft><img src="/media/5-2/1/01/big.jpg" alt="" style="object-fit:contain"></body>');
    r = outputs();
    assert.equal(r.code, 1);
    const lines = r.out.split('\n');
    const has = (re: RegExp) => assert.ok(lines.some((l) => re.test(l)), `${re} 가 없습니다:\n${r.out}`);
    has(/files\/5-2\/1\/01\/worksheet\.pdf: 1쪽의 크기가 297 × 210mm 입니다\. A4 세로\(210 × 297mm\)여야 합니다/);
    has(/files\/5-2\/1\/01\/cards\.pdf: 1쪽입니다\. 2쪽이어야 합니다 \(printJobs\)/);
    has(/files\/5-2\/1\/01\/worksheet\.pdf: 초안의 PDF 에 "검수 전 초안입니다\. 수업에 쓰지 마세요\." 가 없습니다/);
    has(/5-2\/1\/01\/index\.html: 사이트 밖 주소를 불러옵니다: <script> https:\/\/cdn\.example\/x\.js/);
    has(/5-2\/1\/01\/index\.html: 차시표의 focus\(5-2\/1\/01\)가 실렸습니다/);
    has(/5-2\/1\/01\/index\.html: 그림이 object-fit: contain 으로 그려지지 않습니다: \/media\/5-2\/1\/01\/stone\.svg \(cover\)/);
    has(/slides\.pptx 1번 장 그림 "그림 1": 가로세로 비율이 원본과 다릅니다 \(원본 1\.778, PPTX 1\.000\)/);
    has(/files\/5-2\/1\/01\/slides\.pptx: 초안의 PPTX 에 "AI 도구로 초안을 만들고 교사가 검수한 자료입니다\." 가 있습니다/);
    has(/files\/5-2\/1\/04\/slides\.pptx: PPTX 가 없습니다 \(빌드 4단계 generators\/pptx\/build\.mjs 가 만듭니다\)/);
    has(new RegExp(`files/5-2/1/02-03/slides\\.pptx: ${two.slides.length}장입니다\\. 명세의 수업 화면 ${two.slides.length}장 뒤에 그림 출처 장이 있어야 합니다`));
    has(/files\/5-2\/1\/01\/thumbs\/quiz\.jpg: 확인 퀴즈의 미리보기 그림이 없습니다 \(빌드 3단계 scripts\/render-pdf\.mjs 가 찍습니다\)/);
    has(/files\/5-2\/1\/01\/thumbs\/cards\.jpg: 미리보기 그림이 JPEG 이 아닙니다/);
    has(/files\/5-2\/1\/01\/thumbs\/worksheet\.jpg: 미리보기 그림의 폭이 600px 입니다 \(480px 까지\)/);
    has(/files\/5-2\/1\/01\/thumbs\/slides\.jpg: 미리보기 그림이 \d+KB 입니다 \(60KB 까지\)/);
    has(/files\/5-2\/1\/01\/thumbs\/coloring\.jpg: 준비되지 않은 자료\(컬러링 도안\)의 미리보기 그림입니다/);
    has(/고칠 것 +[^ ]*_astro\/wide\.css: 화면 폭 규칙 1곳이 옛 태블릿\(iPadOS·iOS 16\.3 까지\)이 읽지 못하는 꼴입니다 \(@media \(width<=760px\)\)/);
    has(/고칠 것 +[^ ]*5-2\/1\/04\/index\.html: 화면 폭 규칙 1곳이/);
    has(/고칠 것 +[^ ]*5-2\/1\/04\/index\.html: 한 쪽이 1\.\dMB 입니다 \(1MB 까지\)/);
    has(/고칠 것 +[^ ]*02-03\/worksheet\.pdf: 교사용 글이 학습지 PDF 에 있습니다 \(worksheet\.guide\[0\]\.text\)/);
    has(/알림 +[^ ]*5-2\/1\/01\/play\/index\.html: 웹 활동의 그림이 모두 3\d\dKB 입니다 \(200KB 까지 권합니다\)/);

    // ── 같은 dist 를 공개 빌드로 보면: 초안의 페이지·그림·파일과 localhost 주소가 걸린다 ──
    r = runNode('checks/outputs.mjs', ['--out', OUT], { CONTENT_DIR: FIXTURES, SITE_URL: 'https://example.org' });
    assert.equal(r.code, 1);
    assert.match(r.out, /공개 빌드 · 묶음 0개/);
    assert.match(r.out, /5-2\/1\/01: 이번 빌드에 실리지 않는 묶음의 페이지입니다 \(공개 빌드에 초안이 섞였거나 visibleLessons\(\) 에 없습니다\)/);
    assert.match(r.out, /media\/5-2\/1\/01: 이번 빌드에 실리지 않는 묶음의 그림입니다/);
    assert.match(r.out, /files\/5-2\/1\/01: 이번 빌드에 실리지 않는 묶음의 파일입니다/);
    // 초안의 미리보기 그림은 공개 빌드에 실리지 않는다 (R52)
    assert.match(r.out, /files\/5-2\/1\/01\/thumbs\/web_activity\.jpg: 이번 빌드에 실리지 않는 묶음의 미리보기 그림입니다/);
    assert.match(r.out, /index\.html: 공개 빌드에 초안의 페이지가 들어 있습니다 \(data-draft\)/);
    assert.match(r.out, /index\.html: localhost·127\.0\.0\.1 주소가 있습니다/);
  } finally {
    await browser.close();
    for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});
