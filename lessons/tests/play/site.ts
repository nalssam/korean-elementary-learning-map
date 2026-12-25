// 확인 퀴즈와 웹 활동의 시험이 같이 쓰는 도우미. (*.test.ts 가 아니라서 시험으로 돌지 않는다.)
//
// tests/play/fixtures/site 는 저장소의 quiz.astro·play.astro 와 같은 두 페이지만 가진 작은 사이트다 (다른 담당의 페이지와 떼어 빌드한다).
// 시험용 명세를 .cache/tests/<이름>-<pid>/ 에 복사하고, 04 묶음의 웹 활동을 짝 맞추기로 바꿔 네 가지 활동(sort·place·match·order)을 모두 싣는다.
// 01 묶음의 분류하기 카드 둘에는 남의 그림(키 큰 것, 넓은 것)을 붙이고, 퀴즈와 까닭에 ‘따옴표’ 뒤 조사를 넣는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import * as c from '#lib/content.ts';
import { buildSite, tempContent } from '../contract/helpers.ts';

export const SITE_DIR = path.join(c.ROOT, 'tests', 'play', 'fixtures', 'site');
export const SCORED = '5-2/1/01', CARE = '5-2/1/02-03', NOPLAY = '5-2/1/04', ORDER = '5-2/1/05';
export const MATCH = [
  { left: '규칙 하나', right: '첫째로 지킬 것' },
  { left: '규칙 둘', right: '둘째로 지킬 것' },
  { left: '규칙 셋', right: '셋째로 지킬 것' },
];

// 같은 출처(만든 이·조건이 같은 것)의 남의 그림 두 장. 키 큰 것과 넓은 것으로 카드 그림의 짧은 변을 잰다.
export const PICS = [
  { id: 'tall-rock', file: 'media/tall-rock.svg', w: 300, h: 600, item: '바위' },
  { id: 'wide-gravel', file: 'media/wide-gravel.svg', w: 900, h: 300, item: '자갈' },
];
export const PIC_LICENCE = 'https://creativecommons.org/licenses/by-sa/4.0/';
export const QUOTED_Q = '돌탑을 보고 한 말 가운데 ‘눈으로 본 것’은 무엇인가요? ‘돌’과 ‘물’ 가운데 알맞은 것을 골라 봅시다.';
export const QUOTED_WHY = '‘작은 돌’은 자갈이라고 부릅니다.';
export const LONG_LABEL = '산기슭에 커다랗게 드러난 바위';
// 가운데점으로 이은 낱말: 점이 줄 끝이나 줄 첫머리에 홀로 남지 않아야 한다 (keepParticle, 15절)
const DOT_EXPLAIN = '그릇·도구 같은 물건은 유물, 무덤·집터처럼 자리에 남은 자취는 유적입니다. 1392년에 조선이 섰습니다.';

export type Raw = Record<string, any>;

/**
 * 시험용 명세 복사본과 그것으로 만든 작은 사이트. more 로 명세를 더 고칠 수 있다 (어떤 묶음을 고칠지, 어떻게 고칠지).
 * files 는 명세 폴더에 더 넣을 파일이다 (자리 → 내용. more 에서 새 그림을 적을 때).
 * build() 를 부른 뒤에 out 을 읽는다. 끝나면 tmp.cleanup() 으로 지운다.
 */
export function playSite(name: string, more: Record<string, (raw: Raw) => void> = {}, files: Record<string, string> = {}) {
  const tmp = tempContent(name);
  const out = path.join(path.dirname(tmp.dir), 'site');
  /** 시험용 명세 복사본을 이 시험에 맞게 고친다. tmp.reset() 뒤에도 다시 부른다. */
  const prepare = () => {
    tmp.edit(NOPLAY, (raw) => {
      raw.assets.web_activity = { state: 'ready', title: '규칙과 차례를 짝지어 봅시다', instructions: '규칙에 알맞은 카드를 빈칸에 놓아 봅시다.', activity: { kind: 'match', pairs: MATCH, facts: ['f1'] } };
    });
    for (const p of PICS) {
      fs.writeFileSync(path.join(tmp.dir, ...SCORED.split('/'), p.file), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.w} ${p.h}"><rect width="${p.w}" height="${p.h}" fill="#8a7"/></svg>`);
    }
    tmp.edit(SCORED, (raw) => {
      raw.media.push(...PICS.map((p, i) => ({
        id: p.id, kind: 'photo', file: p.file, alt: `시험용 돌 사진 ${i + 1}`,
        credit: { holder: '시험용 사진가', title: `시험용 돌 ${i + 1}`, source_url: `https://example.org/stone/${i + 1}`, licence: 'CC-BY-SA', licence_url: PIC_LICENCE, checked: '2026-11-18' },
      })));
      const items = raw.assets.web_activity.activity.items;
      for (const p of PICS) items.find((it: { text: string }) => it.text === p.item).media = p.id;
      items.find((it: { text: string }) => it.text === '자갈').why = QUOTED_WHY;
      // 그림 카드의 이름을 길게: 좁은 휴대폰에서 낱말 가운데가 갈리지 않는지 본다 (T3-play-01)
      items.find((it: { text: string }) => it.text === '바위').text = LONG_LABEL;
      raw.quiz.items[2].explain = DOT_EXPLAIN;
      raw.quiz.items[1].q = QUOTED_Q;
      raw.quiz.items[1].explain = '‘눈으로 본 것’은 손가락으로 가리킬 수 있습니다.';
    });
    for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(tmp.dir, ...file.split('/')), text);
    for (const [id, change] of Object.entries(more)) tmp.edit(id, change);
  };
  const build = () => {
    prepare();
    buildSite(out, { CONTENT_DIR: tmp.dir, SHOW_DRAFTS: '1' }, { root: SITE_DIR });
    // 그림: 빌드 2단계(scripts/sync-media.mjs)가 하는 일을 여기에서 줄여서 한다 (명세에 적힌 파일만 /media/<id>/ 로)
    for (const id of c.lessonIds()) {
      const lesson = c.loadLesson(id);
      for (const m of lesson.media) {
        const to = path.join(out, 'media', ...id.split('/'), path.basename(m.file));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(path.join(c.lessonDir(id), m.file), to);
      }
    }
  };
  return { tmp, out, prepare, build };
}

export async function serve(dir: string): Promise<{ origin: string; close: () => void }> {
  const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' };
  const server = http.createServer((req, res) => {
    let file = path.join(dir, decodeURIComponent((req.url ?? '/').split('?')[0]));
    if (file.endsWith(path.sep) || file.endsWith('/')) file = path.join(file, 'index.html');
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

/** 저장소·쿠키·보내기를 건드리면 기록한다. 학생 페이지는 아무것도 남기지 않아야 한다 (9절). */
function watchPrivacy() {
  const w = window as unknown as { __touched: string[] };
  w.__touched = [];
  const note = (what: string) => w.__touched.push(what);
  for (const k of ['getItem', 'setItem', 'removeItem', 'clear', 'key'] as const) {
    const orig = Storage.prototype[k] as (...a: unknown[]) => unknown;
    (Storage.prototype as unknown as Record<string, unknown>)[k] = function (this: Storage, ...a: unknown[]) { note(`Storage.${k}`); return orig.apply(this, a); };
  }
  const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!;
  Object.defineProperty(document, 'cookie', { get() { note('cookie'); return cookie.get!.call(document); }, set(v) { note('cookie'); cookie.set!.call(document, v); } });
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (...a: Parameters<IDBFactory['open']>) => { note('indexedDB'); return open(...a); };
  const beacon = navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon = (...a: Parameters<Navigator['sendBeacon']>) => { note('sendBeacon'); return beacon(...a); };
}

export type Opened = { page: Page; done: () => Promise<void> };
export type OpenOptions = { touch?: boolean; width?: number; height?: number; context?: BrowserContextOptions };

/**
 * 학생 페이지를 연다. done() 은 저장소·쿠키·보내기를 건드리지 않았는지, 사이트 밖으로 나간 요청과 스크립트 오류가 없는지,
 * 움직임 줄이기에서 움직이는 것이 없는지 보고 닫는다.
 */
export function opener(browser: Browser, origin: string) {
  return async (url: string, opts: OpenOptions = {}): Promise<Opened> => {
    const ctx = await browser.newContext({ viewport: { width: opts.width ?? 390, height: opts.height ?? 844 }, hasTouch: !!opts.touch, reducedMotion: 'reduce', ...opts.context });
    const page = await ctx.newPage();
    await page.addInitScript(watchPrivacy);
    const outside: string[] = [];
    const errors: string[] = [];
    page.on('request', (r) => { if (!r.url().startsWith(origin)) outside.push(r.url()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(origin + url);
    // 누리집 글꼴이 온 뒤에 잰다. 글꼴이 깔리지 않은 기계(자동 검사)에서는 그 전의 글이 더 넓어 줄이 달리 바뀐다.
    await page.evaluate(() => document.fonts.ready);
    const done = async () => {
      assert.deepEqual(await page.evaluate(() => (window as unknown as { __touched: string[] }).__touched), [], `${url}: 저장소·쿠키·보내기를 건드렸습니다`);
      assert.deepEqual(outside, [], `${url}: 사이트 밖 요청`);
      assert.deepEqual(errors, [], `${url}: 스크립트 오류`);
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0, '움직임 줄이기에서 움직이는 것이 있습니다');
      await ctx.close();
    };
    return { page, done };
  };
}
