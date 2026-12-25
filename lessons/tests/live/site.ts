// 함께하기 화면을 Chromium 으로 눌러 보는 시험이 같이 쓰는 도우미. (*.test.ts 가 아니라서 시험으로 돌지 않는다.)
//
// 연습 모드는 한 브라우저의 탭끼리만 이어진다. 그래서 교사 화면도 학생 화면도 한 context 안의 탭으로 연다.
// 한 반(28명, 32명)이 필요한 시험은 탭을 그만큼 열지 않고, 연습 모드의 저장소에 사람과 답과 의견을 곧바로 써넣는다 (crowd · answerAll · postAll).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { CODE_ALPHABET } from '#lib/live/code.ts';
import { LOCAL_PREFIX } from '#lib/live/local.ts';
import type { Question } from '#lib/live/model.ts';
import { FIREBASE_ENV } from '#lib/live/transport.ts';

/** 시험을 돌리는 컴퓨터에 서버 설정이 있어도 연습 모드로 빌드되도록 다섯 값을 비워서 넘긴다 (실제 서버에 닿으면 안 된다) */
export const NO_SERVER: Record<string, string> = Object.fromEntries(Object.values(FIREBASE_ENV).map((name) => [name, '']));
/** 지어낸 값. .invalid 는 어디에도 이어지지 않는 이름이다 (시험은 그 요청도 브라우저에서 막는다). */
export const FAKE_SERVER: Record<string, string> = {
  PUBLIC_FIREBASE_API_KEY: 'test-key',
  PUBLIC_FIREBASE_AUTH_DOMAIN: 'live-test.invalid',
  PUBLIC_FIREBASE_DATABASE_URL: 'https://live-test-rtdb.invalid',
  PUBLIC_FIREBASE_PROJECT_ID: 'live-test',
  PUBLIC_FIREBASE_APP_ID: '1:2:web:3',
};

const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', woff2: 'font/woff2' };

async function serve(dir: string): Promise<{ origin: string; close: () => void }> {
  const server = http.createServer((req, res) => {
    let file = path.join(dir, decodeURIComponent((req.url ?? '/').split('?')[0]));
    if (file.endsWith(path.sep)) file = path.join(file, 'index.html');
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

export const TV = { width: 1440, height: 900 }, PHONE = { width: 360, height: 740 };
/** 지금 보이는 화면 (data-screen-name) */
export const shown = (name: string) => `[data-screen-name="${name}"]:not([hidden])`;
export const el = (page: Page, name: string) => page.locator(`[data-el="${name}"]`);

/** 브라우저 하나에 사이트를 띄운다. 오류, 사이트 밖 요청, SDK 요청을 적어 둔다. */
export async function open(dir: string) {
  const { chromium } = await import('playwright');
  const site = await serve(dir);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const context: BrowserContext = await browser.newContext({ viewport: TV, deviceScaleFactor: 1, acceptDownloads: true });
  const errors: string[] = [], outside: string[] = [], sdk: string[] = [];
  // 사이트 밖으로 가는 요청은 적어 두고 막는다 (시험이 바깥에 닿지 않게)
  await context.route((url) => url.origin !== site.origin, (route) => { outside.push(route.request().url()); return route.abort(); });
  const page = async (viewport = TV): Promise<Page> => {
    const p = await context.newPage();
    await p.setViewportSize(viewport);
    p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${p.url()}: ${m.text()}`); });
    p.on('request', (r) => { if (/firebase/i.test(r.url())) sdk.push(r.url()); });
    return p;
  };
  return { ...site, context, page, errors, outside, sdk, close: async () => { await browser.close(); site.close(); } };
}
export type Site = Awaited<ReturnType<typeof open>>;

/**
 * 서버가 있는 사이트의 교사 화면을 본다. 통로는 연습 모드 그대로이고 '연습 모드'라는 표시(data-practice)만 지운다.
 * 실제 서버에는 시험이 닿지 않는다. 서버가 생기면 무엇이 보이고 무엇이 사라지는지를 이렇게 본다.
 */
export async function serverLook(site: Site): Promise<void> {
  await site.context.route((url) => url.origin === site.origin && url.pathname === '/live/host/', async (route) => {
    const res = await route.fetch();
    const page = await res.text();
    const body = page.replace(/(<live-host\b[^>]*?)\sdata-practice(?:="")?/, '$1');
    assert.notEqual(body, page, '교사 화면에 data-practice 가 없습니다');
    await route.fulfill({ response: res, body });
  });
}

/** 학생 하나가 코드와 별명으로 들어와 기다리는 화면까지 간다 */
export async function enter(site: Site, page: Page, code: string, nickname: string, typed = false): Promise<void> {
  if (typed) {
    // 코드를 손으로 넣는 길: 작은 글자로, 가운데에 붙임표를 넣어 쳐도 받는다
    await page.goto(`${site.origin}/live/join/`);
    await page.waitForSelector(shown('code'));
    await el(page, 'code-input').fill(`${code.slice(0, 3).toLowerCase()}-${code.slice(3).toLowerCase()}`);
    await page.getByRole('button', { name: '들어가기' }).click();
  } else {
    // QR 코드로 들어오는 길
    await page.goto(`${site.origin}/live/join/?code=${code}`);
  }
  await page.waitForSelector(shown('name'));
  await el(page, 'name-input').fill(nickname);
  await page.getByRole('button', { name: '들어가기' }).click();
  await page.waitForSelector(shown('wait'));
}

/** 교사 화면이 방을 만들어 ② 대기 화면에 섰을 때의 참여 코드 */
export async function lobbyCode(host: Page): Promise<string> {
  await host.waitForSelector(shown('lobby'));
  const code = ((await el(host, 'room-code').textContent()) ?? '').trim();
  assert.equal(code.length, 6);
  for (const ch of code) assert.ok(CODE_ALPHABET.includes(ch), `참여 코드에 헷갈리는 글자: ${code}`);
  return code;
}

// ───────── 교사 화면에서 방 만들기: ② 대기 화면까지 가서 참여 코드를 돌려준다 ─────────

export async function pollRoom(site: Site, host: Page, options: readonly string[], question = '큰 돌을 옮길 때 가장 힘든 일은 무엇일까요?'): Promise<string> {
  await host.goto(`${site.origin}/live/host/?mode=poll`);
  await host.waitForSelector(shown('setup-poll'));
  await el(host, 'poll-question').fill(question);
  const inputs = el(host, 'poll-options').locator('input');
  for (const [i, option] of options.entries()) await inputs.nth(i).fill(option);
  await host.getByRole('button', { name: '방 만들기' }).click();
  return lobbyCode(host);
}

export async function boardRoom(site: Site, host: Page, prompt = '우리 마을에 고인돌이 있다면 무엇을 해 보고 싶나요?'): Promise<string> {
  await host.goto(`${site.origin}/live/host/?mode=board`);
  await host.waitForSelector(shown('setup-board'));
  await el(host, 'board-prompt').fill(prompt);
  await host.getByRole('button', { name: '방 만들기' }).click();
  return lobbyCode(host);
}

/** 시험용 차시의 퀴즈로 */
export async function quizRoom(site: Site, host: Page, set = '5-2/1/01'): Promise<string> {
  await host.goto(`${site.origin}/live/host/?mode=quiz&set=${encodeURIComponent(set)}`);
  await host.waitForSelector(shown('setup-quiz'));
  await host.getByRole('button', { name: '방 만들기' }).click();
  return lobbyCode(host);
}

/** 이 물음들로 (긴 물음, 풀이가 있는 물음처럼 시험용 차시에 없는 것) */
export async function ownQuizRoom(site: Site, host: Page, questions: readonly Question[]): Promise<string> {
  const id = '5-2/1/99';
  await site.context.route((url) => url.origin === site.origin && url.pathname === '/live/sets.json', (route) => route.fulfill({
    json: [{ id, title: '시험에 쓰는 물음', course: '시험', scored: true, draft: false, skipped: 0, questions }],
  }));
  return quizRoom(site, host, id);
}

/** 준비를 마치고 '시작'을 누른다 */
export const startButton = (host: Page) => host.getByRole('button', { name: '시작', exact: true });

export async function closeRoom(host: Page): Promise<void> {
  await host.getByRole('button', { name: '방 닫기' }).click();
  await host.locator('dialog').getByRole('button', { name: '방 닫기' }).click();
  await host.waitForSelector(shown('closed'));
}

/** 이 브라우저에 남은 방의 자료 */
export const roomKeys = (page: Page) => page.evaluate((prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)), LOCAL_PREFIX);
/** 고른 요소(보이는 것 가운데 마지막)의 자리와, 화면 아래에 붙은 단추 줄의 윗선. 아래가 그 선보다 위이면 다 보이는 것이다. */
export const places = (page: Page, ...selectors: string[]) => page.evaluate((list) => {
  const seen = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((node) => node.getClientRects().length > 0).at(-1);
  const bar = seen('.lv-actions');
  const at = (node: HTMLElement | undefined) => { const r = node?.getBoundingClientRect(); return r ? { top: r.top, bottom: r.bottom, width: r.width, height: r.height, size: Number.parseFloat(getComputedStyle(node!).fontSize) } : undefined; };
  return { bar: bar && getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().top : window.innerHeight, at: list.map((selector) => at(seen(selector))) };
}, selectors);
/** 지금 초점이 있는 것: 이름이 있으면 aria-label, 없으면 글. 초점이 없으면 'BODY' */
export const focused = (page: Page) => page.evaluate(() => {
  const at = document.activeElement;
  return !at || at === document.body ? 'BODY' : (at.getAttribute('aria-label') ?? at.textContent ?? '').replace(/\s+/g, ' ').trim();
});
export const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
export const until = (page: Page, name: string, includes: string) =>
  page.waitForFunction(([n, s]) => document.querySelector(`[data-el="${n}"]`)?.textContent?.includes(s), [name, includes] as const);

/** 교사 화면이 QR 코드를 그리는 것과 같은 방법으로 그린 길 (src/components/live/qr.ts) */
export async function qrPath(url: string): Promise<string> {
  const QRCode = await import('qrcode');
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  let d = '';
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (!modules.get(y, x)) continue;
      let run = 1;
      while (x + run < modules.size && modules.get(y, x + run)) run++;
      d += `M${x + 4} ${y + 4}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return d;
}

export const barRows = (page: Page, name: string) => el(page, name).locator('.lv-bar').evaluateAll((rows) => rows.map((row) => ({
  label: row.querySelector('.lv-bar-label')?.textContent ?? '',
  count: row.querySelector('.lv-bar-count')?.textContent ?? '',
  tags: row.querySelector('.lv-bar-tags')?.textContent ?? '',
})));

// ───────── 한 반을 한꺼번에 ─────────

/** 연습 모드의 저장소에 값을 써넣고, 듣고 있는 탭에 알린다. page 는 그 저장소를 함께 쓰는 아무 탭이나 된다. */
async function put(page: Page, code: string, entries: Record<string, unknown>): Promise<void> {
  await page.evaluate(([prefix, room, list]) => {
    for (const [key, value] of Object.entries(list)) {
      if (value === null) localStorage.removeItem(`${prefix}${room}:${key}`);
      else localStorage.setItem(`${prefix}${room}:${key}`, JSON.stringify(value));
    }
    // 쓴 탭 자신에게는 storage 이벤트가 오지 않는다. 다른 탭이 알린 것처럼 알린다.
    const channel = new BroadcastChannel('nalssam-live');
    channel.postMessage({ code: room });
    channel.close();
  }, [LOCAL_PREFIX, code, entries] as const);
}

/** 별명들로 한꺼번에 들어온다. 돌려주는 것은 그 사람들의 id 다. */
export async function crowd(page: Page, code: string, names: readonly string[]): Promise<string[]> {
  const uids = names.map((_, i) => `uid${String(i).padStart(3, '0')}`);
  await put(page, code, Object.fromEntries(names.map((nickname, i) => [`p:${uids[i]}`, { nickname, joinedAt: 1000 + i }])));
  return uids;
}

/** 그 회차에 답을 한꺼번에 낸다. picks 의 차례가 uids 의 차례다. undefined 는 답하지 않은 사람. */
export async function answerAll(page: Page, code: string, round: string, uids: readonly string[], picks: readonly (number | undefined)[]): Promise<void> {
  await put(page, code, Object.fromEntries(picks.flatMap((choice, i) => (choice === undefined ? [] : [[`a:${round}:${uids[i]}`, { choice, at: 2000 + i }]]))));
}

/** 의견을 한꺼번에 낸다. 적은 차례가 낸 차례다. 돌려주는 것은 의견의 id 다. */
export async function postAll(page: Page, code: string, uids: readonly string[], texts: readonly string[], from = 0): Promise<string[]> {
  const slots = new Map<string, number>();
  const ids: string[] = [];
  const entries = Object.fromEntries(texts.map((text, i) => {
    const uid = uids[i % uids.length];
    const slot = slots.get(uid) ?? 0;
    slots.set(uid, slot + 1);
    ids.push(`${uid}_${slot}`);
    return [`post:${uid}_${slot}`, { uid, text, at: 3000 + from + i, hidden: false }];
  }));
  await put(page, code, entries);
  return ids;
}

/** 방의 상태를 저장소에서 바로 읽는다 (교사 화면이 학생에게 보낸 그대로) */
export const roomState = (page: Page, code: string) => page.evaluate(([prefix, room]) => JSON.parse(localStorage.getItem(`${prefix}${room}:state`) ?? 'null') as Record<string, unknown> | null, [LOCAL_PREFIX, code] as const);
