// 수업 화면을 브라우저로 여는 시험이 같이 쓰는 것 (*.test.ts 가 아니라서 시험으로 돌지 않는다).
//  - stage.test.ts: 넘기기와 조작 / stage-tools.test.ts: 장 위에 뜨는 도구 / stage-size.test.ts: 화면 크기와 그림 / layouts.test.ts: 장마다의 짜임
// 파일마다 제 폴더에 사이트를 한 번만 빌드해 쓴다 (docs/CONTRACT.md 16절). 빌드한 사이트를 파일끼리 나눠 쓰지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import YAML from 'yaml';
import { buildSite } from '../contract/helpers.ts';
import { copyMedia, serve } from './helpers.ts';

export type StageSite = Awaited<ReturnType<typeof stageSite>>;

/** 명세 폴더(content)로 사이트를 out 에 빌드하고 그림을 놓은 뒤 내준다. 로더도 그 명세를 읽게 한다. */
export async function stageSite(out: string, content: string) {
  /** 로더(lib/content.ts)가 이 사이트의 명세를 읽게 한다. 사이트를 둘 쓰는 시험 파일은 시험마다 먼저 부른다. */
  const use = () => { process.env.CONTENT_DIR = content; process.env.SHOW_DRAFTS = '1'; };
  use();
  buildSite(out, { CONTENT_DIR: content, SHOW_DRAFTS: '1' });
  copyMedia(out);
  return { out, use, ...(await serve(out)) };
}

/** 교사가 여는 그대로 장을 연다 (항목은 첫째만 보인다). 글꼴과 그림이 다 실릴 때까지 기다린다. */
export async function load(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
}

/** 장을 열고 항목을 모두 드러낸다 ('한꺼번에'). 장의 짜임을 재는 시험이 쓴다: 감춘 글은 재는 함수(slideProblems)가 건너뛴다. */
export async function open(page: Page, url: string): Promise<void> {
  await load(page, url);
  await page.evaluate(() => {
    const all = document.querySelector<HTMLButtonElement>('[data-act="all"]');
    if (all && !all.hidden && all.getAttribute('aria-pressed') !== 'true') all.click();
  });
}

/** 지금 보이는 장의 번호 */
export const current = (page: Page): Promise<number> => page.evaluate(() => Number(document.querySelector<HTMLElement>('.slide:not([hidden])')!.dataset.no));

/** 자판이 한글로 되어 있을 때의 한 글자 글쇠 (Playwright 의 keyboard 는 한글 글쇠를 모른다) */
export const jamo = (page: Page, key: string): Promise<void> => page.evaluate((k) => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}, key);

/** 시간을 재어도 되는(scored) 시험용 차시. 시험용 명세에는 이런 차시의 활동 장이 없어 addTimedSlide() 로 넣는다. */
export const SCORED_ID = '5-2/1/01';

/** 시험용 명세 복사본(content)의 차시 id 에서 no 번 장을 slide 로 바꾼다 (장 수는 그대로다) */
export function putSlide(content: string, id: string, no: number, slide: Record<string, unknown>): number {
  const file = path.join(content, ...id.split('/'), 'lesson.yaml');
  const raw = YAML.parse(fs.readFileSync(file, 'utf8'));
  raw.slides[no - 1] = slide;
  fs.writeFileSync(file, YAML.stringify(raw));
  return no;
}

/** SCORED_ID 의 3번 장을 시간이 있는 활동 장(slide)으로 바꾸고 그 장 번호를 돌려준다 */
export const addTimedSlide = (content: string, slide: Record<string, unknown>): number => putSlide(content, SCORED_ID, 3, slide);

/**
 * 옛 브라우저를 흉내 낸다: 이 페이지가 받는 CSS 에서 옛 브라우저가 모르는 말(words. 예: 단위 'cqw', 선택자 ':has', 값 'subgrid')을 아무도 모르는 말로 바꿔,
 * 지금 Chromium 도 버리게 한다. 진짜 옛 기기가 아니라 '모르는 것을 버린 뒤에 남는 모습'을 본다.
 */
export async function forget(page: Page, words: string[]): Promise<void> {
  // 단위는 숫자 뒤에서만, 선택자는 ':' 와 '(' 사이에서만 바꾼다 (클래스 이름 has-media 를 건드리지 않게)
  const known = new RegExp(words.map((w) => (w.startsWith(':') ? `(?<=:)${w.slice(1)}(?=\\()` : /^[a-z]{2,3}$/.test(w) ? `(?<=\\d)${w}\\b` : `\\b${w}\\b`)).join('|'), 'g');
  await page.route(/\.css(\?|$)|\/slides\/(\?|$)/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(known, 'no$&') });
  });
}
