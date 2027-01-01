// 글씨·단추의 기준값(src/styles/tokens.css)이 화면의 종류와 너비마다 어느 단계로 풀리는지 실제 브라우저에서 잰다 (R59).
// 사이트 화면과 함께하기 화면은 세 단계(휴대폰·보통·교실 TV), 학생 활동은 두 단계(휴대폰·보통)이고,
// 인쇄물과 수업 화면은 어느 너비에서도 처음의 기준값 그대로다 (쪽 수와 장 짜임이 그 값에 맞춰져 있다).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { ROOT } from '#lib/content.ts';
import { noChromium } from '../contract/helpers.ts';

const skip = await noChromium();
const CSS = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'tokens.css'), 'utf8');
/** [본문, 가장 작은 글씨, 제목, 누르는 자리, 큰 단추, 모서리, 본문 폭] px. 큰 단추(--btn)는 큰 글씨를 쓰는 화면에만 있다. */
type Step = [number, number, number, number, number | null, number, number];
const BASE: Step = [17, 13, 26, 44, null, 12, 1040];
const PHONE: Step = [18, 14, 26, 56, 60, 16, 1200];
const WIDE: Step = [20, 15, 32, 56, 64, 20, 1200];
const TV: Step = [24, 18, 40, 68, 80, 24, 1560];
const KINDS: Record<string, (width: number) => Step> = {
  site: (w) => (w >= 1600 ? TV : w <= 760 ? PHONE : WIDE),
  live: (w) => (w >= 1600 ? TV : w <= 760 ? PHONE : WIDE),
  student: (w) => (w <= 760 ? PHONE : WIDE),
  print: () => BASE,
  stage: () => BASE,
};

let browser: Browser, page: Page;
before(async () => {
  if (skip) return;
  const { chromium } = await import('playwright');
  browser = await chromium.launch();
  page = await browser.newPage();
});
after(async () => { await browser?.close(); });

/** 기준값을 실제 px 로 잰다. rem 이든 px 이든 화면이 쓰는 값으로 견준다. */
const measure = (kind: string) => page.evaluate((k) => {
  document.body.dataset.kind = k;
  const px = (name: string) => {
    if (!getComputedStyle(document.body).getPropertyValue(name).trim()) return null;
    const box = document.createElement('div');
    box.style.cssText = `position:absolute;width:var(${name})`;
    document.body.append(box);
    const w = box.getBoundingClientRect().width;
    box.remove();
    return w;
  };
  return ['--fs-md', '--fs-xs', '--fs-xl', '--tap', '--btn', '--radius', '--content'].map(px);
}, kind);

test('화면의 종류와 너비마다 글씨·단추의 단계가 정한 대로 풀린다 (R59)', { skip }, async () => {
  await page.setContent(`<style>${CSS}</style><body></body>`);
  for (const width of [360, 760, 761, 1366, 1599, 1600, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [kind, step] of Object.entries(KINDS)) assert.deepEqual(await measure(kind), step(width), `${kind} ${width}px`);
  }
});

test('어느 화면에서도 누르는 자리는 44px, 본문은 17px 아래로 내려가지 않고, 단계가 오를수록 값이 커진다', { skip }, async () => {
  for (const kind of Object.keys(KINDS)) {
    let last: (number | null)[] | undefined;
    for (const width of [360, 1366, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const now = await measure(kind);
      assert.ok(now[0]! >= 17 && now[3]! >= 44, `${kind} ${width}px: ${now}`);
      if (last) now.forEach((v, i) => assert.ok((v ?? 0) >= (last![i] ?? 0), `${kind}: ${width}px 에서 값이 줄었습니다 (${last} → ${now})`));
      last = now;
    }
  }
});
