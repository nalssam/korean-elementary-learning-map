// 배움 지도 (/map/)와 단원·차시의 '이어지는 배움' (R67). 실제 명세로 빌드해 HTML 을 읽고, Chromium 이 있으면 눌러 본다.
// .cache/tests/ 아래에만 쓰고 끝나면 지운다 (docs/CONTRACT.md 16절).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import * as c from '#lib/content.ts';
import { mapAnchor } from '#src/components/site/book.ts';
import { FIXTURES, buildSite, noChromium } from '../contract/helpers.ts';

const OUT = path.join(c.ROOT, '.cache', 'tests', `site-map-${process.pid}`);
const REAL = path.join(OUT, 'real');
const FIX = path.join(OUT, 'fix');
const skip = await noChromium();
before(() => {
  buildSite(REAL, { SHOW_DRAFTS: '1' });
  buildSite(FIX, { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1' });
});
after(() => fs.rmSync(OUT, { recursive: true, force: true }));
const read = (out: string, page: string) => fs.readFileSync(path.join(out, page, 'index.html'), 'utf8');
const count = (html: string, s: string) => html.split(s).length - 1;

test('지도: 단원마다 상자 하나와 안내 하나, 안내의 상자는 지도 안의 자리로 간다', () => {
  const html = read(REAL, 'map');
  const units = c.mapUnits();
  for (const u of units) {
    const id = mapAnchor(u.key);
    assert.equal(count(html, `data-unit="${id}"`), 1, u.key);
    assert.equal(count(html, `<section class="mp-panel" id="${id}"`), 1, u.key);
    assert.ok(html.includes(`<a class="mp-go" href="/${u.key}/"`), u.key);
  }
  const ids = new Set(units.map((u) => mapAnchor(u.key)));
  for (const m of html.matchAll(/href="#(u-[^"]+)"/g)) assert.ok(ids.has(m[1]), m[1]);
  // 선의 까닭이 앞 단원과 뒤 단원에 한 번씩 나온다
  for (const l of c.loadLearningMap().links) assert.equal(count(html, l.why), 2, l.why);
  // 고시문에 있는 선처럼 말하지 않는다
  assert.ok(html.includes('고시문에 적혀 있는 선은 아닙니다.'));
});

test('길: 첫 화면, 바닥글, 단원 페이지, 차시 자료실', () => {
  assert.match(fs.readFileSync(path.join(REAL, 'index.html'), 'utf8'), /<a class="hm-map" href="\/map\/"/);
  const unit = read(REAL, '5-2/1');
  assert.ok(unit.includes('id="learning-title"') && unit.includes(`href="/map/#${mapAnchor('5-2/1')}"`));
  assert.ok(unit.includes('class="ll-box"') && unit.includes('href="/3-1/2/"'));
  const kit = read(REAL, '5-2/1/01');
  assert.ok(kit.includes('<details class="fold" id="learning">') && kit.includes('href="#learning"'));
});

test('배움 지도가 없는 내용에서는 빈 칸을 그리지 않는다', () => {
  assert.ok(read(FIX, 'map').includes('아직 지도에 올린 단원이 없습니다.'));
  assert.ok(!read(FIX, '5-2/1').includes('id="learning-title"'));
  assert.ok(!read(FIX, '5-2/1/01').includes('id="learning"'));
});

test('화면: 고르면 그 단원의 안내만 보이고, 이어진 단원에 표와 선이 붙는다', { skip }, async () => {
  const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };
  const srv = http.createServer((q, r) => {
    let f = path.join(REAL, decodeURIComponent(new URL(q.url!, 'http://x').pathname));
    if (f.endsWith('/')) f += 'index.html';
    if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': types[path.extname(f)] ?? 'application/octet-stream' });
    r.end(fs.readFileSync(f));
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/map/`;
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const errors: string[] = [];
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    const shown = () => page.$$eval('.mp-panel', (ps) => ps.filter((p) => !(p as HTMLElement).hidden).map((p) => p.id));
    assert.deepEqual(await shown(), ['u-3-1-1']);
    await page.click('[data-unit="u-5-2-1"]');
    assert.deepEqual(await shown(), ['u-5-2-1']);
    assert.equal(new URL(page.url()).hash, '#u-5-2-1');
    const state = (s: string) => page.$$eval(`.mp-unit[data-state="${s}"]`, (bs) => bs.map((b) => (b as HTMLElement).dataset.unit));
    assert.deepEqual(await state('on'), ['u-5-2-1']);
    assert.deepEqual((await state('before')).sort(), ['u-3-1-2', 'u-4-1-2']);
    assert.deepEqual(await state('after'), ['u-5-2-2']);
    assert.equal(await page.locator('.mp-lines path').count(), 3);
    // 안내 안의 상자를 누르면 길을 따라간다. 초점도 새 안내로 간다
    await page.click('#u-5-2-1 [data-side="after"] .ll-box');
    assert.deepEqual(await shown(), ['u-5-2-2']);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'u-5-2-2');
    await page.close();

    // 휴대폰: 고르기 전에는 지도만, 고르면 안내로 내려간다. 320px 에서도 옆으로 넘치지 않는다
    for (const width of [320, 390, 768, 1024]) {
      const p = await browser.newPage({ viewport: { width, height: 800 } });
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(url);
      await p.evaluate(() => document.fonts.ready);
      assert.equal(await p.locator('.mp-panel:visible').count(), 0, `${width}px`);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px 에서 옆으로 넘칩니다`);
      await p.click('[data-unit="u-4-2-2"]');
      const top = await p.locator('#u-4-2-2').evaluate((el) => el.getBoundingClientRect().top);
      assert.ok(top >= 0 && top < 200, `${width}px: 안내가 화면 위쪽에 오지 않습니다 (${top})`);
      await p.close();
    }

    // 스크립트가 없어도 안내가 모두 보인다
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1366, height: 900 } });
    const plain = await ctx.newPage();
    await plain.goto(url);
    assert.equal(await plain.locator('.mp-panel:visible').count(), c.mapUnits().length);
    await ctx.close();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    srv.close();
  }
});
