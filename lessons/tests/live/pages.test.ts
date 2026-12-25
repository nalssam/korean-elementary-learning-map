// 함께하기 화면(/live/, /live/host/, /live/join/)을 시험용 명세로 빌드해 본다.
// 세 번 빌드한다 (.cache/tests/live-<pid>/):
//   preview  시험용 차시를 초안까지 넣은 미리보기. 서버 설정이 없으므로 연습 모드다.
//   public   공개 빌드. 시험용 차시는 모두 초안이라 공개된 차시가 없다 (문제 묶음이 빈다).
//   server   서버 설정 다섯 값을 지어내 넣은 빌드. 실제 서버는 없다. 연습 모드 띠가 빠지는지, 서버에 닿지 못할 때 어떻게 구는지만 본다.
// 앞쪽은 만들어진 HTML 을 읽고, 뒤쪽은 Chromium 으로 교사 화면 하나와 학생 화면 둘을 한 브라우저 안에서 눌러 본다
// (연습 모드는 한 브라우저의 탭끼리만 이어진다. Chromium 이 없으면 건너뛴다. docs/CONTRACT.md 16절).
// 실시간 서버에 실제로 이어 보는 시험은 여기에 없다. 프로젝트가 있어야 한다 (docs/LIVE.md).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { ROOT } from '#lib/content.ts';
import { CODE_ALPHABET } from '#lib/live/code.ts';
import { LOCAL_PREFIX } from '#lib/live/local.ts';
import { LIVE_COPY } from '#lib/live/model.ts';
import { FIREBASE_ENV } from '#lib/live/transport.ts';
import { OX_CHOICES } from '#lib/live/validate.ts';
import { MARK } from '#lib/site.ts';
import { FIXTURES, buildSite, noChromium } from '../contract/helpers.ts';

const skip = await noChromium();
const OUT = path.join(ROOT, '.cache', 'tests', `live-${process.pid}`);
const PREVIEW = path.join(OUT, 'preview'), PUBLIC = path.join(OUT, 'public'), SERVER = path.join(OUT, 'server');

// 시험을 돌리는 컴퓨터에 서버 설정이 있어도 연습 모드로 빌드되도록 다섯 값을 비워서 넘긴다 (실제 서버에 닿으면 안 된다)
const NO_SERVER = Object.fromEntries(Object.values(FIREBASE_ENV).map((name) => [name, '']));
// 지어낸 값. .invalid 는 어디에도 이어지지 않는 이름이다 (시험은 그 요청도 브라우저에서 막는다).
const FAKE_SERVER: Record<string, string> = {
  PUBLIC_FIREBASE_API_KEY: 'test-key',
  PUBLIC_FIREBASE_AUTH_DOMAIN: 'live-test.invalid',
  PUBLIC_FIREBASE_DATABASE_URL: 'https://live-test-rtdb.invalid',
  PUBLIC_FIREBASE_PROJECT_ID: 'live-test',
  PUBLIC_FIREBASE_APP_ID: '1:2:web:3',
};

before(() => {
  buildSite(PREVIEW, { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1', ...NO_SERVER });
  buildSite(PUBLIC, { CONTENT_DIR: FIXTURES, SITE_URL: 'https://example.org', ...NO_SERVER });
  buildSite(SERVER, { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1', ...FAKE_SERVER });
});
after(() => fs.rmSync(OUT, { recursive: true, force: true }));

const html = (out: string, page: string) => fs.readFileSync(path.join(out, ...page.split('/').filter(Boolean), 'index.html'), 'utf8');
const text = (page: string) => page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const LIVE_PAGES = ['/live/', '/live/host/', '/live/join/'];

// ───────────────────────── 만들어진 HTML ─────────────────────────

test('첫 화면(/live/): 색 상자 셋에 시작하기 단추가 하나씩, 참여 코드 넣기, 쓰는 차례 세 줄', () => {
  const page = html(PREVIEW, '/live/');
  assert.match(page, /<body data-kind="site"/);
  assert.match(page, /<h1[^>]*>함께하기<\/h1>/);
  const boxes = [...page.matchAll(/<section class="lv-box"[\s\S]*?<\/section>/g)].map((m) => m[0]);
  assert.equal(boxes.length, 3);
  for (const [i, [mode, label]] of [['quiz', '실시간 퀴즈'], ['poll', '바로 투표'], ['board', '의견 모으기']].entries()) {
    assert.match(boxes[i], new RegExp(`<h2[^>]*>${label}</h2>`), mode);
    const links = [...boxes[i].matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)];
    assert.equal(links.length, 1, `${mode}: 상자 하나에 단추는 하나다`);
    assert.equal(links[0][1], `/live/host/?mode=${mode}`);
    assert.ok(text(links[0][2]).trim().startsWith('시작하기'), links[0][2]);
  }
  // 코드 넣기는 스크립트 없이도 된다: form 이 /live/join/?code=… 로 보낸다
  const form = page.match(/<form class="lv-enter"[^>]*>[\s\S]*?<\/form>/)?.[0] ?? '';
  assert.match(form, /action="\/live\/join\/"/);
  assert.match(form, /method="get"/);
  assert.match(form, /<input[^>]*name="code"[^>]*>/);
  assert.match(form, /<label[^>]*for="live-code"[^>]*>참여 코드 6글자<\/label>/);
  assert.match(form, /<button type="submit"[^>]*>들어가기<\/button>/);
  const how = page.match(/<ol class="lv-how"[^>]*>([\s\S]*?)<\/ol>/)?.[1] ?? '';
  assert.equal([...how.matchAll(/<li\b/g)].length, 3);
  // 이 페이지에는 함께하기의 스크립트도, 서버의 SDK 도 실리지 않는다
  assert.ok(!/host\.astro|join\.astro|firebase/i.test(page), '첫 화면에 교사·학생 화면의 스크립트가 실렸습니다');
  // 개인정보를 받지 않는다는 말이 있다
  assert.ok(text(page).includes('이름이나 전화번호를 받지 않습니다'));
});

test('검색: 첫 화면은 공개 빌드에서 색인에 들어가고, 교사 화면과 학생 화면은 어느 빌드에서도 빠진다', () => {
  const landing = html(PUBLIC, '/live/');
  assert.ok(!/<meta name="robots"/.test(landing), '공개 빌드의 첫 화면에 robots 가 붙었습니다');
  assert.ok(landing.includes('data-pagefind-body'));
  assert.match(landing, /<meta name="description" content="[^"]*QR 코드[^"]*">/);
  for (const out of [PREVIEW, PUBLIC, SERVER]) {
    for (const p of ['/live/host/', '/live/join/']) {
      const page = html(out, p);
      assert.match(page, /<meta name="robots" content="noindex(,nofollow)?">/, `${path.basename(out)}${p}`);
      assert.match(page, /<body data-kind="live"/, `${path.basename(out)}${p}`);
      assert.ok(!page.includes('data-pagefind-body'), `${path.basename(out)}${p}`);
    }
  }
});

test('연습 모드: 서버 설정 없이 빌드하면 세 화면에 띠가 처음부터 들어 있고, 설정이 있으면 빠진다. 교사와 학생에게 하는 말이 다르다', () => {
  assert.equal(LIVE_COPY.practice, '연습 모드입니다. 학생 휴대폰은 아직 들어올 수 없습니다. 이 기기의 다른 탭하고만 이어집니다.');
  assert.equal(LIVE_COPY.practiceJoin, '아직 연습 모드입니다. 휴대폰으로는 들어올 수 없습니다. 선생님께 알려 주세요.');
  const banner = (p: string) => (p === '/live/join/' ? LIVE_COPY.practiceJoin : LIVE_COPY.practice);
  for (const out of [PREVIEW, PUBLIC]) for (const p of LIVE_PAGES) assert.ok(html(out, p).includes(`<p class="lv-banner"`) && text(html(out, p)).includes(banner(p)), `${path.basename(out)}${p}`);
  for (const p of LIVE_PAGES) assert.ok(!html(SERVER, p).includes(banner(p)), `server${p}`);
  assert.match(html(PREVIEW, '/live/host/'), /<live-host[^>]*\bdata-practice\b/);
  assert.ok(!/<live-host[^>]*\bdata-practice\b/.test(html(SERVER, '/live/host/')));
});

test('서버의 SDK: 연습 모드로 빌드한 사이트의 어떤 스크립트도 SDK 덩어리를 가리키지 않는다', () => {
  const scripts = (out: string) => fs.readdirSync(path.join(out, '_astro')).filter((f) => f.endsWith('.js'));
  // SDK 덩어리의 파일 이름(firebase-sdk.<지문>.js)을 적은 스크립트. 연습 모드 빌드에서는 import() 가 빌드할 때 접혀 사라진다.
  // (덩어리 파일 자체는 _astro/ 에 남는다. 아무도 가리키지 않으므로 브라우저가 내려받을 길이 없다.)
  const pointing = (out: string) => scripts(out).filter((f) => fs.readFileSync(path.join(out, '_astro', f), 'utf8').includes('firebase-sdk'));
  for (const out of [PREVIEW, PUBLIC]) {
    assert.deepEqual(pointing(out), [], path.basename(out));
    for (const p of LIVE_PAGES) assert.ok(!/firebase/i.test(html(out, p)), `${path.basename(out)}${p}`);
  }
  // 서버 설정이 있을 때도 페이지가 SDK 를 곧바로 싣지 않는다. 화면 스크립트가 필요할 때 import() 로 가져온다.
  assert.equal(pointing(SERVER).length, 1, `SDK 를 가져오는 스크립트: ${pointing(SERVER)}`);
  assert.equal(scripts(SERVER).filter((f) => f.startsWith('firebase-sdk.')).length, 1);
  for (const p of LIVE_PAGES) assert.ok(!/firebase-sdk/.test(html(SERVER, p)), `server${p}: SDK 를 처음부터 싣습니다`);
  // 지어낸 설정 값은 브라우저 스크립트에만 들어간다 (HTML 에 찍히지 않는다)
  for (const p of LIVE_PAGES) assert.ok(!html(SERVER, p).includes('live-test'), `server${p}`);
});

test('화면 밖으로 나가는 주소가 없다. 이름·번호를 묻는 칸도 없다', () => {
  for (const p of ['/live/host/', '/live/join/']) {
    const page = html(PREVIEW, p);
    for (const [, url] of page.matchAll(/\b(?:href|src|action)="([^"]*)"/g)) assert.ok(url.startsWith('/') && !url.startsWith('//'), `${p}: 사이트 밖 주소 ${url}`);
    assert.ok(!/localhost|127\.0\.0\.1/.test(page), p);
    for (const m of page.matchAll(/<input[^>]*type="text"[^>]*>|<textarea[^>]*>/g)) assert.ok(!/autocomplete="(name|email|tel)/.test(m[0]), m[0]);
  }
  const names = [...html(PREVIEW, '/live/join/').matchAll(/<(?:input|textarea)[^>]*\bname="([^"]*)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(names, ['code', 'nickname', 'text'], '학생 화면이 받는 것은 코드, 별명, 의견뿐이다');
  const join = text(html(PREVIEW, '/live/join/'));
  assert.equal(LIVE_COPY.noName, '실제 이름 전체를 쓰지 않습니다. 3번, 해모둠 2번처럼 써 봅시다.');
  assert.ok(join.includes(LIVE_COPY.noName), '별명 칸에 실명을 쓰지 말라는 안내가 없습니다');
});

test('문제 묶음(/live/sets.json): 보이는 차시의 큰 단추 문항만. 공개된 차시가 없는 공개 빌드에서는 빈 목록이다', () => {
  const sets = JSON.parse(fs.readFileSync(path.join(PREVIEW, 'live', 'sets.json'), 'utf8'));
  assert.deepEqual(sets.map((s: { id: string }) => s.id), ['5-2/1/01#1', '5-2/1/02-03#2', '5-2/1/02-03#3', '5-2/1/04#4', '5-2/1/05#5']);
  for (const set of sets) {
    assert.equal(set.draft, true, set.id);
    assert.ok(set.questions.length >= 1, set.id);
    for (const q of set.questions) {
      assert.ok(q.kind === 'ox' || q.kind === 'choice', `${set.id}: ${q.kind}`);
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length, set.id);
      if (q.kind === 'ox') assert.deepEqual(q.choices, [...OX_CHOICES]);
    }
  }
  const first = sets[0];
  assert.deepEqual([first.title, first.course, first.scored, first.questions.length, first.skipped], ['시험용 한 차시', '5학년 2학기 1단원 1차시', true, 2, 1]);
  assert.equal(sets[1].scored, false, '순위를 보여 주지 않는 차시');
  assert.equal(fs.readFileSync(path.join(PUBLIC, 'live', 'sets.json'), 'utf8'), '[]');
});

// ───────────────────────── Chromium 으로 눌러 보기 ─────────────────────────

test('사이트에서 들어오는 길: 차시 자료실은 그 차시의 퀴즈로, 단원 페이지는 바로 투표와 의견 모으기로 (R62)', () => {
  // 차시 자료실: 그 차시의 문제 묶음을 골라 둔 채로 교사 화면을 연다 (?set=<차시 id>)
  for (const id of ['5-2/1/01', '5-2/1/02-03', '5-2/1/04']) {
    const page = html(PREVIEW, `/${id}/`);
    const row = page.slice(page.indexOf('<aside class="live-row"'), page.indexOf('</aside>', page.indexOf('<aside class="live-row"')));
    assert.ok(row.includes('aria-label="함께하기"') && row.includes('data-pagefind-ignore'), id);
    // 서버 설정이 없으면 다른 기기가 들어올 수 없다는 말이 함께 있다
    assert.ok(row.includes(LIVE_COPY.practiceSite), `${id}: 연습 모드라는 말이 없습니다`);
    assert.ok(!html(SERVER, `/${id}/`).includes(LIVE_COPY.practiceSite), `server/${id}`);
    assert.deepEqual([...row.matchAll(/class="live-row-go" href="([^"]+)"/g)].map((m) => m[1]), [`/live/host/?mode=quiz&amp;set=${encodeURIComponent(id)}`], id);
  }
  // 단원 페이지: 물음을 비워 둔 채로 연다. 실시간 퀴즈는 차시마다 문제가 달라 단원에서는 내놓지 않는다.
  const unit = html(PREVIEW, '/5-2/1/');
  assert.deepEqual([...unit.matchAll(/class="live-row-go" href="([^"]+)"/g)].map((m) => m[1]), ['/live/host/?mode=poll', '/live/host/?mode=board']);
  assert.ok(unit.includes(LIVE_COPY.practiceSite) && !html(SERVER, '/5-2/1/').includes(LIVE_COPY.practiceSite));
});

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

const TV = { width: 1440, height: 900 }, PHONE = { width: 360, height: 740 };
const shown = (name: string) => `[data-screen-name="${name}"]:not([hidden])`;
const el = (page: Page, name: string) => page.locator(`[data-el="${name}"]`);

/** 브라우저 하나에 사이트를 띄운다. 오류, 사이트 밖 요청, SDK 요청을 적어 둔다. */
async function open(dir: string) {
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
type Site = Awaited<ReturnType<typeof open>>;

/** 학생 하나가 코드와 별명으로 들어와 기다리는 화면까지 간다 */
async function enter(site: Site, page: Page, code: string, nickname: string, typed = false): Promise<void> {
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
async function lobbyCode(host: Page): Promise<string> {
  await host.waitForSelector(shown('lobby'));
  const code = ((await el(host, 'room-code').textContent()) ?? '').trim();
  assert.equal(code.length, 6);
  for (const ch of code) assert.ok(CODE_ALPHABET.includes(ch), `참여 코드에 헷갈리는 글자: ${code}`);
  return code;
}

async function closeRoom(host: Page): Promise<void> {
  await host.getByRole('button', { name: '방 닫기' }).click();
  await host.locator('dialog').getByRole('button', { name: '방 닫기' }).click();
  await host.waitForSelector(shown('closed'));
}

const roomKeys = (page: Page) => page.evaluate((prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)), LOCAL_PREFIX);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const until = (page: Page, name: string, includes: string) =>
  page.waitForFunction(([n, s]) => document.querySelector(`[data-el="${n}"]`)?.textContent?.includes(s), [name, includes] as const);
/** 교사 화면이 QR 코드를 그리는 것과 같은 방법으로 그린 길 (src/components/live/qr.ts) */
async function qrPath(url: string): Promise<string> {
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
const barRows = (page: Page, name: string) => el(page, name).locator('.lv-bar').evaluateAll((rows) => rows.map((row) => ({
  label: row.querySelector('.lv-bar-label')?.textContent ?? '',
  count: row.querySelector('.lv-bar-count')?.textContent ?? '',
  tags: row.querySelector('.lv-bar-tags')?.textContent ?? '',
})));

test('실시간 퀴즈 한 판: 교사 화면 하나와 학생 화면 둘 (연습 모드)', { skip }, async () => {
  const site = await open(PREVIEW);
  try {
    const host = await site.page();
    await host.goto(`${site.origin}/live/host/?mode=quiz`);
    await host.waitForSelector(shown('setup-quiz'));
    assert.equal(await host.locator('.lv-set').count(), 5);
    // 고르지 않고 누르면 무엇을 할지 말해 준다
    await host.getByRole('button', { name: '방 만들기' }).click();
    assert.equal(await el(host, 'alert-quiz').isVisible(), true);
    await host.locator('.lv-set').first().click();
    await host.getByRole('button', { name: '방 만들기' }).click();
    const code = await lobbyCode(host);

    // ② 대기: 큰 코드, QR 코드(들어가는 주소 그대로), 들어온 사람
    assert.equal(((await el(host, 'code').textContent()) ?? '').replace(/\s/g, ''), code);
    const joinUrl = `${site.origin}/live/join/?code=${code}`;
    assert.equal(await el(host, 'practice-link').getAttribute('href'), joinUrl);
    assert.equal((await el(host, 'join-url').textContent())?.trim(), `${new URL(site.origin).host}/live/join/`);
    // QR 코드가 그 온전한 주소를 담았는지: 같은 주소로 다시 그려 칸마다 견준다
    await el(host, 'qr').locator('svg[role="img"]').waitFor();
    assert.equal(await el(host, 'qr').locator('svg').getAttribute('aria-label'), '학생 화면으로 들어가는 QR 코드');
    assert.equal(await el(host, 'qr').locator('path').getAttribute('d'), await qrPath(joinUrl));
    const qrBox = await el(host, 'qr').locator('svg').boundingBox();
    assert.ok(qrBox && qrBox.width >= 280 && Math.abs(qrBox.width - qrBox.height) < 1, `QR 코드의 크기: ${JSON.stringify(qrBox)}`);
    assert.equal((await el(host, 'lobby-count').textContent())?.trim(), '들어온 사람 0명');

    const a = await site.page(PHONE), b = await site.page(PHONE);
    await enter(site, a, code, '3번');
    await until(host, 'lobby-count', '1명');
    await enter(site, b, code, '해모둠', true);
    await until(host, 'lobby-count', '2명');
    assert.equal((await el(host, 'lobby-count').textContent())?.trim(), '들어온 사람 2명');
    assert.deepEqual(await host.locator('.lv-chip-name').allTextContents(), ['3번', '해모둠']);
    assert.equal(await noSideScroll(a), true, '기다리는 화면이 360px 에서 옆으로 넘칩니다');

    // ③ 진행: 첫 문제 (맞다/아니다)
    await host.getByRole('button', { name: '시작', exact: true }).click();
    await host.waitForSelector(shown('quiz'));
    assert.equal((await el(host, 'quiz-progress').textContent())?.trim(), '문제 1 / 2');
    assert.equal((await el(host, 'quiz-text').textContent())?.trim(), '돌탑은 돌을 쌓아 만든다.');
    await until(host, 'quiz-answered', '0 / 2');
    for (const p of [a, b]) await p.waitForSelector(shown('ask'));
    assert.deepEqual((await a.locator('.lv-answer').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()).map((t) => t.replace(/^\d+\s*/, '')), [...OX_CHOICES]);
    // 답 단추: 엄지 하나로 누르게 화면 너비를 채우고 72px 보다 크다
    for (const box of await a.locator('.lv-answer').evaluateAll((list) => list.map((n) => n.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height })))) {
      assert.ok(box.h >= 72, `답 단추의 높이 ${box.h}px`);
      assert.ok(box.w >= PHONE.width - 48, `답 단추의 너비 ${box.w}px`);
    }
    assert.equal(await noSideScroll(a), true, '답하는 화면이 360px 에서 옆으로 넘칩니다');

    await a.locator('.lv-answer').nth(0).click();
    await a.waitForSelector(shown('sent'));
    await until(host, 'quiz-answered', '1 / 2');
    // 공개 전에는 교사 화면(TV)에 무엇이 정답인지, 어느 보기를 몇 명이 골랐는지 나오지 않는다 (막대와 수는 숨기고, 값도 0 이다)
    assert.ok((await barRows(host, 'quiz-bars')).every((r) => r.tags === '' && r.count === '0명 · 0%'), JSON.stringify(await barRows(host, 'quiz-bars')));
    assert.equal(await el(host, 'quiz-bars').locator('.lv-bar-count').first().isVisible(), false);
    assert.equal(await el(host, 'quiz-bars').locator('.lv-bar-track').first().isVisible(), false);
    await b.locator('.lv-answer').nth(1).click();
    await until(host, 'quiz-answered', '2 / 2');
    assert.equal((await el(host, 'quiz-answered').textContent())?.trim(), '답한 사람 2 / 2');

    // 정답 공개: 보기마다의 막대와 수, 정답에는 '정답' 꼬리표 (색만으로 가리지 않는다)
    await host.getByRole('button', { name: '정답 공개' }).click();
    await host.waitForFunction(() => document.querySelector<HTMLElement>('[data-el="quiz-bars"]')?.dataset.open === 'false');
    assert.deepEqual(await barRows(host, 'quiz-bars'), [
      { label: OX_CHOICES[0], count: '1명 · 50%', tags: '정답' },
      { label: OX_CHOICES[1], count: '1명 · 50%', tags: '' },
    ]);
    // 학생 화면: 맞았는지를 기호와 글로 함께
    for (const p of [a, b]) await p.waitForSelector(shown('result'));
    assert.deepEqual([await el(a, 'verdict-mark').textContent(), (await el(a, 'verdict-text').textContent())?.trim()], [MARK.yes, '맞았습니다']);
    assert.deepEqual([await el(b, 'verdict-mark').textContent(), (await el(b, 'verdict-text').textContent())?.trim()], [MARK.no, '아쉽습니다']);
    assert.equal((await el(b, 'verdict-mine').textContent())?.trim(), `내가 고른 것: ${OX_CHOICES[1]}`);
    assert.equal((await el(b, 'verdict-answer').textContent())?.trim(), `정답: ${OX_CHOICES[0]}`);
    assert.equal(await noSideScroll(b), true);

    // 둘째 문제 (보기 셋): 한 사람만 답한다
    await host.getByRole('button', { name: '다음 문제' }).click();
    await until(host, 'quiz-progress', '2 / 2');
    for (const p of [a, b]) await p.waitForSelector(shown('ask'));
    assert.equal(await a.locator('.lv-answer').count(), 3);
    await a.locator('.lv-answer').nth(0).click();
    await until(host, 'quiz-answered', '1 / 2');
    await host.getByRole('button', { name: '정답 공개' }).click();
    await host.waitForFunction(() => document.querySelector<HTMLElement>('[data-el="quiz-bars"]')?.dataset.open === 'false');
    assert.deepEqual((await barRows(host, 'quiz-bars')).map((r) => [r.label, r.count, r.tags]), [['돌', '1명 · 100%', '정답'], ['물', '0명 · 0%', ''], ['바람', '0명 · 0%', '']]);
    await b.waitForSelector(shown('result'));
    assert.equal((await el(b, 'verdict-text').textContent())?.trim(), '이번에는 답을 내지 않았습니다');

    // ④ 마무리: 순위와 문제마다의 정답률
    await host.getByRole('button', { name: '결과 보기' }).click();
    await host.waitForSelector(shown('end'));
    assert.deepEqual((await el(host, 'end-rank').locator('li').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()), ['1위3번2 / 2', '2위해모둠0 / 2']);
    assert.deepEqual(await el(host, 'end-acc').locator('.lv-acc-rate').allTextContents(), ['정답률 50%', '정답률 100%']);
    assert.ok((await el(host, 'end-acc').locator('.lv-acc-answer').first().textContent())?.includes('답한 사람 2명 가운데 1명이 맞힘'));
    for (const p of [a, b]) await p.waitForSelector(shown('end'));

    // 결과 내려받기: 이 기기에서 만든 CSV
    // 파일 이름은 화면이 붙인 것을 본다. (UTF-8 로케일이 없는 컴퓨터의 Chromium 은 한글 이름을 버리고 "download" 로 내려 주므로 그쪽 이름은 믿을 수 없다.)
    await host.evaluate(() => {
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { document.body.dataset.downloadName = this.download; click.call(this); };
    });
    const [download] = await Promise.all([host.waitForEvent('download'), host.getByRole('button', { name: '결과 내려받기 (CSV)' }).click()]);
    assert.match(await host.evaluate(() => document.body.dataset.downloadName ?? ''), new RegExp(`^함께하기_실시간퀴즈_${code}_\\d{4}-\\d{2}-\\d{2}\\.csv$`));
    const file = path.join(OUT, 'quiz.csv');
    await download.saveAs(file);
    const csv = fs.readFileSync(file, 'utf8');
    assert.ok(csv.startsWith('\ufeff'), '표 계산 프로그램에서 한글이 깨지지 않게 BOM 을 붙인다');
    const lines = csv.slice(1).trimEnd().split('\r\n');
    assert.deepEqual(lines, [
      '별명,순위,맞힌 문제 수,1번 고른 보기,1번 결과,2번 고른 보기,2번 결과',
      `3번,1,2,${OX_CHOICES[0]},${MARK.yes},돌,${MARK.yes}`,
      `해모둠,2,0,${OX_CHOICES[1]},${MARK.no},,`,
      '',
      '문제,물음,정답,답한 사람,맞힌 사람,정답률(%)',
      `1번,돌탑은 돌을 쌓아 만든다.,${OX_CHOICES[0]},2,1,50`,
      '2번,돌탑을 만드는 것은 무엇인가요?,돌,1,1,100',
    ]);

    // 방 닫기: 이 방의 자료가 모두 지워지고, 학생 화면도 닫혔다고 알린다
    assert.ok((await roomKeys(host)).some((k) => k.startsWith(`${LOCAL_PREFIX}${code}:`)));
    await closeRoom(host);
    assert.deepEqual(await roomKeys(host), []);
    for (const p of [a, b]) await p.waitForSelector(shown('closed'));

    assert.deepEqual(site.errors, []);
    assert.deepEqual(site.outside, [], '연습 모드에서는 사이트 밖으로 아무것도 보내지 않는다');
    assert.deepEqual(site.sdk, [], '연습 모드에서는 서버의 SDK 를 내려받지 않는다');
  } finally {
    await site.close();
  }
});

test('바로 투표와 의견 모으기: 막대가 바로 바뀌고, 의견을 가리고, 낱말을 센다 (연습 모드)', { skip }, async () => {
  const site = await open(PREVIEW);
  try {
    const host = await site.page();
    const a = await site.page(PHONE), b = await site.page(PHONE);

    // ── 바로 투표 ──
    await host.goto(`${site.origin}/live/host/?mode=poll`);
    await host.waitForSelector(shown('setup-poll'));
    await host.getByRole('button', { name: '방 만들기' }).click();
    assert.equal(await el(host, 'alert-poll').isVisible(), true, '물음 없이 만들 수 없다');
    await el(host, 'poll-question').fill('큰 돌을 옮길 때 가장 힘든 일은 무엇일까요?');
    await host.getByRole('button', { name: /1~5점/ }).click();
    await host.getByRole('button', { name: '방 만들기' }).click();
    const pollCode = await lobbyCode(host);
    await enter(site, a, pollCode, '3번');
    await enter(site, b, pollCode, '해모둠');
    await until(host, 'lobby-count', '2명');
    await host.getByRole('button', { name: '시작', exact: true }).click();
    await host.waitForSelector(shown('poll'));
    for (const p of [a, b]) await p.waitForSelector(shown('ask'));
    assert.equal(await a.locator('.lv-answer').count(), 5);
    assert.equal(await noSideScroll(a), true, '보기 다섯 개가 360px 에서 옆으로 넘칩니다');

    await a.locator('.lv-answer').nth(4).click();
    await until(host, 'poll-answered', '1 / 2');
    // 마감 전에도 교사 화면의 막대는 답하는 대로 바뀐다
    assert.deepEqual((await barRows(host, 'poll-bars')).map((r) => r.count), ['0명 · 0%', '0명 · 0%', '0명 · 0%', '0명 · 0%', '1명 · 100%']);
    await a.waitForSelector(shown('sent'));
    await b.locator('.lv-answer').nth(2).click();
    await until(host, 'poll-answered', '2 / 2');
    assert.equal((await el(host, 'poll-answered').textContent())?.trim(), '투표한 사람 2 / 2');
    assert.deepEqual((await barRows(host, 'poll-bars')).map((r) => r.count), ['0명 · 0%', '0명 · 0%', '1명 · 50%', '0명 · 0%', '1명 · 50%']);

    await host.getByRole('button', { name: '마감' }).click();
    await host.waitForSelector(shown('end'));
    assert.deepEqual((await barRows(host, 'end-poll')).map((r) => r.count), ['0명 · 0%', '0명 · 0%', '1명 · 50%', '0명 · 0%', '1명 · 50%']);
    // 학생 화면: 마감 뒤에 모두의 결과와 내가 고른 것
    for (const p of [a, b]) await p.waitForSelector(shown('tally'));
    const mine = await barRows(a, 'tally-bars');
    assert.deepEqual(mine.map((r) => r.count), ['0명 · 0%', '0명 · 0%', '1명 · 50%', '0명 · 0%', '1명 · 50%']);
    assert.deepEqual(mine.map((r) => r.tags), ['', '', '', '', '내가 고른 것']);
    const [pollFile] = await Promise.all([host.waitForEvent('download'), host.getByRole('button', { name: '결과 내려받기 (CSV)' }).click()]);
    await pollFile.saveAs(path.join(OUT, 'poll.csv'));
    const pollCsv = fs.readFileSync(path.join(OUT, 'poll.csv'), 'utf8');
    assert.ok(pollCsv.includes('5점,1,50') && pollCsv.includes('3점,1,50'), pollCsv);
    assert.ok(!pollCsv.includes('3번') && !pollCsv.includes('해모둠'), '투표 결과에는 누가 골랐는지 적지 않는다');
    await closeRoom(host);
    assert.deepEqual(await roomKeys(host), []);

    // ── 의견 모으기 ──
    await host.goto(`${site.origin}/live/host/?mode=board`);
    await host.waitForSelector(shown('setup-board'));
    await el(host, 'board-prompt').fill('옛사람들은 큰 돌을 어떻게 옮겼을까요?');
    await host.getByRole('button', { name: '방 만들기' }).click();
    const boardCode = await lobbyCode(host);
    assert.notEqual(boardCode, pollCode);
    await enter(site, a, boardCode, '3번');
    await enter(site, b, boardCode, '해모둠');
    await until(host, 'lobby-count', '2명');
    await host.getByRole('button', { name: '시작', exact: true }).click();
    await host.waitForSelector(shown('board'));
    for (const p of [a, b]) await p.waitForSelector(shown('board'));
    assert.equal((await el(a, 'board-text').textContent())?.trim(), '옛사람들은 큰 돌을 어떻게 옮겼을까요?');
    assert.equal(await noSideScroll(a), true);

    const say = async (p: Page, words: string) => {
      await el(p, 'post-input').fill(words);
      await p.getByRole('button', { name: '의견 내기' }).click();
      await p.waitForFunction((w) => [...document.querySelectorAll('[data-el="mine"] li')].some((li) => li.textContent?.includes(w)), words);
    };
    await say(a, '통나무를 깔고 여럿이 밧줄로 끌었을 것 같아요');
    await until(host, 'board-count', '1개');
    await say(a, '밧줄로 묶어서 끌었어요');
    await say(b, '밧줄 과 통나무를 썼을 것 같습니다');
    await until(host, 'board-count', '3개');
    assert.equal((await el(host, 'board-count').textContent())?.trim(), '의견 3개');
    assert.equal(await host.locator('.lv-card').count(), 3);
    assert.deepEqual(await host.locator('.lv-card-name').allTextContents(), ['3번', '3번', '해모둠']);
    // 둘 이상의 의견에 나온 낱말
    assert.deepEqual((await el(host, 'words').locator('li').allTextContents()).map((t) => t.replace(/\s+/g, '')), ['밧줄3', '통나무를2']);

    // 교사가 의견 하나를 가린다: 벽에서 글이 사라지고 낱말 세기에서도 빠진다 (의견의 수는 그대로다)
    await host.getByRole('button', { name: '해모둠의 의견 가리기' }).click();
    await host.waitForSelector('.lv-card.is-hidden');
    assert.equal(await host.locator('.lv-card.is-hidden').count(), 1);
    assert.equal((await host.locator('.lv-card.is-hidden .lv-card-text').textContent())?.trim(), '가린 의견입니다.');
    assert.ok(!(await el(host, 'wall').textContent())?.includes('밧줄 과 통나무를'));
    assert.deepEqual((await el(host, 'words').locator('li').allTextContents()).map((t) => t.replace(/\s+/g, '')), ['밧줄로2']);
    assert.equal((await el(host, 'board-count').textContent())?.trim(), '의견 3개');
    // 다시 누르면 도로 보인다
    await host.getByRole('button', { name: '해모둠의 의견 다시 보이기' }).click();
    await host.waitForFunction(() => document.querySelectorAll('.lv-card.is-hidden').length === 0);
    await host.getByRole('button', { name: '해모둠의 의견 가리기' }).click();
    await host.waitForSelector('.lv-card.is-hidden');

    // 앞의 의견이 지워지면 그 칸이 빈다. 화면을 다시 연 학생이 거기에 다시 낸다 (낸 편수를 칸으로 쓰면 이미 쓴 칸이라 막힌다).
    await b.evaluate((prefix) => {
      for (const k of Object.keys(localStorage)) if (k.startsWith(prefix) && k.includes(':post:') && localStorage.getItem(k)!.includes('통나무를 깔고')) localStorage.removeItem(k);
    }, LOCAL_PREFIX);
    await until(host, 'board-count', '2개');
    await a.reload();
    await a.waitForSelector(shown('board'));
    await say(a, '통나무를 깔고 여럿이 밧줄로 끌었을 것 같아요');
    await until(host, 'board-count', '3개');

    await host.getByRole('button', { name: '마감' }).click();
    await host.waitForSelector(shown('end'));
    await a.waitForFunction(() => document.querySelector<HTMLElement>('[data-el="post-closed"]')?.hidden === false);
    assert.equal(await el(a, 'post-form').isVisible(), false, '마감 뒤에는 의견을 낼 수 없다');
    const [boardFile] = await Promise.all([host.waitForEvent('download'), host.getByRole('button', { name: '결과 내려받기 (CSV)' }).click()]);
    await boardFile.saveAs(path.join(OUT, 'board.csv'));
    const boardCsv = fs.readFileSync(path.join(OUT, 'board.csv'), 'utf8');
    assert.ok(boardCsv.includes('3번,통나무를 깔고 여럿이 밧줄로 끌었을 것 같아요,'), boardCsv);
    assert.ok(/해모둠,밧줄 과 통나무를 썼을 것 같습니다,가림/.test(boardCsv), boardCsv);
    await closeRoom(host);
    assert.deepEqual(await roomKeys(host), []);

    assert.deepEqual(site.errors, []);
    assert.deepEqual(site.outside, []);
    assert.deepEqual(site.sdk, []);
  } finally {
    await site.close();
  }
});

test('차시 자료실에서 넘어오면(?set=) 그 차시의 문제 묶음이 골라져 있다. 모르는 값이면 아무것도 고르지 않는다', { skip }, async () => {
  const site = await open(PREVIEW);
  try {
    const picked = async (query: string) => {
      const host = await site.page();
      await host.goto(`${site.origin}/live/host/?mode=quiz${query}`);
      await host.waitForSelector(shown('setup-quiz'));
      const value = await host.locator('input[name="set"]:checked').evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value));
      await host.close();
      return value;
    };
    assert.deepEqual(await picked(`&set=${encodeURIComponent('5-2/1/01')}`), ['5-2/1/01#1']);
    // 두 차시 묶음은 앞 차시의 것
    assert.deepEqual(await picked(`&set=${encodeURIComponent('5-2/1/02-03')}`), ['5-2/1/02-03#2']);
    assert.deepEqual(await picked('&set=9-9/9/99'), []);
    assert.deepEqual(await picked(''), []);

    // 골라져 있으므로 바로 방을 만들 수 있다
    const host = await site.page();
    await host.goto(`${site.origin}/live/host/?mode=quiz&set=${encodeURIComponent('5-2/1/04')}`);
    await host.waitForSelector(shown('setup-quiz'));
    await host.getByRole('button', { name: '방 만들기' }).click();
    await lobbyCode(host);
    await closeRoom(host);
    assert.deepEqual(site.errors, []);
    assert.deepEqual(site.outside, []);
  } finally {
    await site.close();
  }
});

test('공개된 차시가 없는 사이트: 가져올 문제가 없다고 말하고, 문제를 직접 써서 방을 만든다', { skip }, async () => {
  const site = await open(PUBLIC);
  try {
    const host = await site.page();
    await host.goto(`${site.origin}/live/host/?mode=quiz`);
    await host.waitForSelector(shown('setup-write'));
    assert.equal(await el(host, 'no-sets').isVisible(), true);
    assert.equal((await el(host, 'no-sets').textContent())?.trim(), '아직 가져올 차시 문제가 없습니다. 문제를 직접 써서 시작합니다.');
    assert.equal(await el(host, 'to-sets').isVisible(), false, '고를 것이 없으면 "차시 문제에서 고르기" 단추를 내놓지 않는다');

    // 비워 둔 채 누르면 고칠 것을 한 문장으로 말한다
    await host.getByRole('button', { name: '방 만들기' }).click();
    assert.equal(await el(host, 'alert-write').isVisible(), true);
    assert.ok((await el(host, 'alert-write').textContent())?.includes('1번 문제'));

    const draft = host.locator('.lv-draft').first();
    await draft.locator('[data-f="text"]').fill('고인돌은 무엇으로 만들었나요?');
    await draft.locator('[data-f="choice"]').nth(0).fill('나무');
    await draft.locator('[data-f="choice"]').nth(1).fill('돌');
    await draft.locator('[data-f="answer"]').nth(1).check();
    await host.getByRole('button', { name: '문제 더하기' }).click();
    const second = host.locator('.lv-draft').nth(1);
    await second.locator('[data-f="text"]').fill('고인돌은 옛사람들이 만든 것이다.');
    await second.locator('[data-f="kind"][value="ox"]').check();
    await second.locator('[data-f="ox-answer"][value="0"]').check();
    await host.getByRole('button', { name: '방 만들기' }).click();
    const code = await lobbyCode(host);

    const a = await site.page(PHONE);
    await enter(site, a, code, '달모둠');
    await until(host, 'lobby-count', '1명');
    await host.getByRole('button', { name: '시작', exact: true }).click();
    await a.waitForSelector(shown('ask'));
    assert.equal((await el(a, 'ask-text').textContent())?.trim(), '고인돌은 무엇으로 만들었나요?');
    assert.equal(await a.locator('.lv-answer').count(), 2);
    await a.locator('.lv-answer').nth(1).click();
    await until(host, 'quiz-answered', '1 / 1');
    await host.getByRole('button', { name: '정답 공개' }).click();
    await a.waitForSelector(shown('result'));
    assert.equal((await el(a, 'verdict-text').textContent())?.trim(), '맞았습니다');

    // 화면을 다시 열어도 같은 방을 이어 간다 (문제와 정답은 이 기기에만 있다)
    await host.reload();
    await host.waitForSelector(shown('resume'));
    await host.getByRole('button', { name: '이어서 하기' }).click();
    await host.waitForSelector(shown('quiz'));
    assert.equal((await el(host, 'quiz-progress').textContent())?.trim(), '문제 1 / 2');
    assert.deepEqual((await barRows(host, 'quiz-bars')).map((r) => [r.label, r.count, r.tags]), [['나무', '0명 · 0%', ''], ['돌', '1명 · 100%', '정답']]);
    await host.getByRole('button', { name: '다음 문제' }).click();
    await until(host, 'quiz-progress', '2 / 2');
    await host.getByRole('button', { name: '정답 공개' }).click();
    await host.getByRole('button', { name: '결과 보기' }).click();
    await host.waitForSelector(shown('end'));
    assert.deepEqual((await el(host, 'end-rank').locator('li').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()), ['1위달모둠1 / 2']);
    await closeRoom(host);
    assert.deepEqual(await roomKeys(host), []);

    assert.deepEqual(site.errors, []);
    assert.deepEqual(site.outside, []);
    assert.deepEqual(site.sdk, []);
  } finally {
    await site.close();
  }
});

test('들어갈 수 없는 때: 없는 코드, 받을 수 없는 별명, 내보낸 학생', { skip }, async () => {
  const site = await open(PREVIEW);
  try {
    const a = await site.page(PHONE);
    // 없는 방: 코드 화면에 머물며 까닭을 말한다
    await a.goto(`${site.origin}/live/join/?code=ABCD23`);
    await a.waitForSelector(shown('code'));
    assert.equal(await el(a, 'alert-code').isVisible(), true);
    assert.equal(await el(a, 'code-input').inputValue(), 'ABCD23');
    // 헷갈리는 글자가 든 코드: 서버에 묻지 않고 고칠 것을 말한다
    await el(a, 'code-input').fill('ABC10O');
    await a.getByRole('button', { name: '들어가기' }).click();
    assert.equal(await el(a, 'alert-code').isVisible(), true);
    assert.equal(await noSideScroll(a), true);

    const host = await site.page();
    await host.goto(`${site.origin}/live/host/?mode=board`);
    await el(host, 'board-prompt').fill('주제');
    await host.getByRole('button', { name: '방 만들기' }).click();
    const code = await lobbyCode(host);
    await a.goto(`${site.origin}/live/join/?code=${code}`);
    await a.waitForSelector(shown('name'));
    // 빈 별명
    await a.getByRole('button', { name: '들어가기' }).click();
    assert.equal(await el(a, 'alert-name').isVisible(), true);
    assert.equal(await a.locator(shown('name')).count(), 1);
    // 별명 칸은 10자에서 멈춘다
    await el(a, 'name-input').fill('가나다라마바사아자차카타');
    assert.equal((await el(a, 'name-input').inputValue()).length, 10);
    await el(a, 'name-input').fill('3번');
    await a.getByRole('button', { name: '들어가기' }).click();
    await a.waitForSelector(shown('wait'));
    await until(host, 'lobby-count', '1명');

    // 교사가 내보내면 학생은 별명 화면으로 돌아가고, 교사 화면의 수가 준다
    await host.getByRole('button', { name: '내보내기' }).click();
    await until(host, 'lobby-count', '0명');
    await a.waitForSelector(shown('name'));
    assert.equal(await el(a, 'alert-name').isVisible(), true);
    await closeRoom(host);
    assert.deepEqual(site.errors, []);
    assert.deepEqual(site.outside, []);
  } finally {
    await site.close();
  }
});

test('서버 설정이 있는데 서버에 닿지 못하면: 연습 모드로 슬며시 바꾸지 않고, 이어지지 않았다고 알린다', { skip }, async () => {
  // 지어낸 설정으로 빌드한 사이트다. 바깥으로 가는 요청은 모두 막는다 (학교 인터넷이 막은 것과 같다).
  // 이 시험이 보는 것은 실패했을 때의 화면뿐이다. 서버에 이어졌을 때의 동작은 여기에서 볼 수 없다.
  const site = await open(SERVER);
  try {
    for (const [p, root] of [['/live/host/?mode=poll', 'live-host'], ['/live/join/?code=ABCD23', 'live-join']] as const) {
      const page = await site.page(root === 'live-join' ? PHONE : TV);
      const failed: string[] = [];
      page.on('pageerror', (e) => failed.push(e.message));
      await page.goto(`${site.origin}${p}`);
      await page.waitForSelector(shown('error'), { timeout: 20_000 });
      assert.equal(await page.locator(root).getAttribute('data-screen'), 'error', p);
      assert.ok((await page.locator(shown('error')).textContent())?.includes('이어지지 않았습니다'), p);
      assert.equal(await page.locator('[data-el="practice"]').count(), 0, `${p}: 연습 모드 띠`);
      assert.deepEqual(await roomKeys(page), [], `${p}: 연습 모드의 저장소를 썼습니다`);
      assert.deepEqual(failed, [], `${p}: 잡지 못한 오류`);
      await page.close();
    }
    // 이 빌드에서만 SDK 를 내려받고, 바깥(로그인 서버)으로 가려 했다
    assert.ok(site.sdk.some((u) => /\/_astro\/firebase-sdk\.[\w-]+\.js$/.test(u)), `SDK 를 내려받지 않았습니다: ${site.sdk}`);
    assert.ok(site.outside.length > 0, '서버로 가는 요청이 없었습니다');
    for (const url of site.outside) assert.match(new URL(url).hostname, /(^|\.)googleapis\.com$|\.invalid$/, `뜻밖의 곳으로 가는 요청: ${url}`);
  } finally {
    await site.close();
  }
});
