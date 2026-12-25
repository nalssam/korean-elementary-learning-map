// 수업 화면을 브라우저로 여는 시험이 같이 쓰는 것 (*.test.ts 가 아니라서 시험으로 돌지 않는다).
//  - stage.test.ts: 조작(글쇠, 메모, QR, 단추)과 화면 크기 / layouts.test.ts: 장마다의 짜임
// 두 파일은 저마다 제 폴더에 사이트를 빌드해 쓴다 (docs/CONTRACT.md 16절). 빌드한 사이트를 파일끼리 나눠 쓰지 않는다.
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

/** 장을 열고 글꼴과 그림이 다 실릴 때까지 기다린다 */
export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
}

/** 시간을 재어도 되는(scored) 시험용 차시. 시험용 명세에는 이런 차시의 활동 장이 없어 addTimedSlide() 로 넣는다. */
export const SCORED_ID = '5-2/1/01';

/** 시험용 명세 복사본(content)의 SCORED_ID 에 시간이 있는 활동 장(slide)을 넣고 그 장 번호를 돌려준다. 3번 장과 바꾸므로 장 수는 그대로다. */
export function addTimedSlide(content: string, slide: Record<string, unknown>): number {
  const file = path.join(content, ...SCORED_ID.split('/'), 'lesson.yaml');
  const raw = YAML.parse(fs.readFileSync(file, 'utf8'));
  raw.slides[2] = slide;
  fs.writeFileSync(file, YAML.stringify(raw));
  return 3;
}

/**
 * 옛 브라우저를 흉내 낸다: 이 페이지가 받는 CSS 에서 옛 브라우저가 모르는 단위(units. 예: cqw)를 아무도 모르는 단위로 바꿔, 지금 Chromium 도 버리게 한다.
 * 진짜 옛 기기가 아니라 '모르는 값을 버린 뒤에 남는 모습'을 본다.
 */
export async function forgetUnits(page: Page, units: string[]): Promise<void> {
  const known = new RegExp(`(\\d)(${units.join('|')})\\b`, 'g');
  await page.route(/\.css(\?|$)|\/slides\/(\?|$)/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(known, '$1no$2') });
  });
}
