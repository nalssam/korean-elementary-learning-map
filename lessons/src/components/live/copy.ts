// 함께하기의 세 갈래를 한 줄로 알리는 글. 첫 화면(/live/)과 교사 화면의 갈래 고르기가 같은 글을 쓴다.
// 글은 lib/site.ts 의 LIVE_TOOLS 에 한 번만 적혀 있다 (사이트의 첫 화면도 같은 글을 쓴다).
import type { Mode } from '#lib/live/model.ts';
import { LIVE_TOOLS } from '#lib/site.ts';

export const MODE_TEXT = Object.fromEntries(LIVE_TOOLS.map((t) => [t.mode, t.blurb])) as Record<Mode, string>;
