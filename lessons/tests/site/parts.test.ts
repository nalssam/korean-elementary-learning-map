// 함께 쓰는 작은 부품: QR 곁의 단추 줄(QrTools.astro · qr-tools.ts), 화면 꺼짐 막기(wake.ts), 누름 세기(events.ts · events-listen.ts).
// tests/site/fixtures/parts 의 시험용 쪽이 부품을 쓰는 쪽과 같은 꼴로 놓는다. 그것을 빌드해 Chromium 으로 눌러 본다.
//
// 같은 쪽을 두 주소로 연다. 127.0.0.1 은 브라우저가 믿는 주소이고, http://parts.test 는 믿지 않는 주소다.
// 믿지 않는 주소에는 navigator.clipboard·share·wakeLock 이 정말로 없다. 학교에서 http 로 열었을 때와 옛 브라우저가 이렇다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import QRCode from 'qrcode';
import { ROOT } from '#lib/content.ts';
import { SITE } from '#lib/site.ts';
import { EVENTS, countAttrs, track } from '#src/lib/events.ts';
import { buildSite, noChromium } from '../contract/helpers.ts';

const OUT = path.join(ROOT, '.cache', 'tests', `parts-${process.pid}`);
const QUIZ = 'https://example.kr/5-2/1/01/quiz/';
const PLAY = 'https://example.kr/5-2/1/01/play/';
const JOIN = 'https://example.kr/live/join/?c=ABCD23';
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

/** 시험용 쪽이 window 에 내놓는 것 */
type Win = Window & {
  parts: typeof import('#src/lib/qr-tools.ts') & typeof import('#src/lib/wake.ts') & typeof import('#src/lib/events.ts')
    & typeof import('#src/lib/events-listen.ts') & typeof import('#src/components/live/qr.ts');
  va?: (...args: unknown[]) => void;
  log: unknown[];
};

const skip = await noChromium();
let server: http.Server;
let browser: Browser;
let trusted = '';
let untrusted = '';

before(async () => {
  buildSite(OUT, {}, { root: path.join(ROOT, 'tests', 'site', 'fixtures', 'parts') });
  if (skip) return;
  server = http.createServer((req, res) => {
    const file = path.join(OUT, new URL(req.url!, 'http://x').pathname.replace(/\/$/, '/index.html'));
    if (!fs.existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  trusted = `http://127.0.0.1:${port}/`;
  untrusted = `http://parts.test:${port}/`;
  const { chromium } = await import('playwright');
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP parts.test 127.0.0.1'],
    // 언어 설정이 없는 컴퓨터(CI)의 Chromium 은 우리말 파일 이름을 'download' 로 바꿔 적는다
    env: { ...process.env, LC_ALL: 'C.UTF-8' } as Record<string, string>,
  });
});
after(async () => {
  await browser?.close();
  server?.close();
  fs.rmSync(OUT, { recursive: true, force: true });
});

/** 쪽을 열어 본다. 끝날 때까지 스크립트 오류가 하나도 없어야 한다. */
async function visit(url: string, run: (page: Page) => Promise<void>, { init, width = 1366 }: { init?: () => void; width?: number } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 768 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const errors: string[] = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    if (init) await page.addInitScript(init);
    await page.goto(url);
    await run(page);
  } finally {
    await context.close();
  }
  assert.deepEqual(errors, [], '스크립트 오류가 있습니다');
}

/** 지금 클립보드에 든 글. 믿는 주소의 새 쪽에서 읽는다. */
async function clipboard(): Promise<string> {
  let text = '';
  await visit(trusted, async (page) => { text = await page.evaluate(() => navigator.clipboard.readText()); });
  return text;
}
/** 앞 시험이 남긴 글로 통과하지 않게 클립보드를 다른 글로 채운다 */
const spoil = () => visit(trusted, (page) => page.evaluate(() => navigator.clipboard.writeText('다른 글')));

/** 단추에 지금 보이는 말 */
const face = (page: Page, button: string) => page.$eval(button, (b) =>
  [...b.querySelectorAll('[aria-hidden="true"]')].filter((el) => getComputedStyle(el).visibility === 'visible').map((el) => el.textContent).join('/'));

// ───────── 주소 복사 ─────────

test('주소 복사: 주소가 들어가고, 단추의 말이 2초 동안 바뀌고, 한 번만 알린다', { skip }, async () => {
  await spoil();
  await visit(trusted, async (page) => {
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1000);
    // role=status 가 말한 것을 모은다
    await page.evaluate(() => {
      const win = window as unknown as Win;
      win.log = [];
      const note = document.querySelector('#built [role="status"]')!;
      new MutationObserver(() => { if (note.textContent) win.log.push(note.textContent); }).observe(note, { childList: true });
    });
    const copy = '#built [data-qrt="copy"]';
    const box = await page.locator(copy).boundingBox();
    assert.equal(await face(page, copy), '주소 복사');
    await page.getByRole('button', { name: '주소 복사: 확인 퀴즈', exact: true }).first().click();
    await page.waitForSelector(`${copy}[data-said]`);
    assert.equal(await face(page, copy), '복사했습니다');
    assert.deepEqual(await page.locator(copy).boundingBox(), box, '말이 바뀌어도 단추의 자리와 넓이는 그대로여야 합니다');
    // 읽히는 이름은 바뀌지 않는다. 바뀌면 단추와 알림이 두 번 읽힌다.
    assert.equal(await page.getByRole('button', { name: '주소 복사: 확인 퀴즈', exact: true }).count(), 1);
    await page.clock.runFor(1900);
    assert.equal(await face(page, copy), '복사했습니다');
    await page.clock.runFor(200);
    assert.equal(await face(page, copy), '주소 복사');
    assert.deepEqual(await page.evaluate(() => (window as unknown as Win).log), ['주소를 복사했습니다']);
    assert.equal(await page.textContent('#built [role="status"]'), '');
  });
  assert.equal(await clipboard(), QUIZ);
});

test('http 로 연 화면(clipboard 가 없는 브라우저)에서도 복사된다. QR 창과 대화 상자 안에서도 된다', { skip }, async () => {
  for (const [box, url, open] of [['#built', QUIZ, ''], ['#pop', PLAY, '[popovertarget="pop"]'], ['#modal', QUIZ, '#ask']] as const) {
    await spoil();
    await visit(untrusted, async (page) => {
      assert.equal(await page.evaluate(() => navigator.clipboard), undefined, '이 시험은 clipboard 가 없어야 뜻이 있습니다');
      if (open) await page.click(open);
      await page.click(`${box} [data-qrt="copy"]`);
      await page.waitForSelector(`${box} [data-qrt="copy"][data-said]`);
      assert.equal(await page.isVisible(`${box} textarea`), false, '글상자는 도로 숨습니다');
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.qrt), 'copy', '눌렀던 단추로 돌아옵니다');
    });
    assert.equal(await clipboard(), url, box);
  }
});

test('clipboard 가 거절하면 숨은 글상자로 물러선다', { skip }, async () => {
  await spoil();
  await visit(trusted, async (page) => {
    await page.click('#built [data-qrt="copy"]');
    await page.waitForSelector('#built [data-qrt="copy"][data-said]');
  }, { init: () => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('막힘', 'NotAllowedError')); } });
  assert.equal(await clipboard(), QUIZ);
});

test('복사할 길이 모두 막히면 주소를 골라 놓고 길게 누르라고 알린다', { skip }, async () => {
  await visit(untrusted, async (page) => {
    for (const time of ['처음', '다시']) {
      await page.click('#built [data-qrt="copy"]');
      const now = await page.evaluate(() => {
        const field = document.querySelector<HTMLTextAreaElement>('#built textarea')!;
        return { value: field.value, picked: field.value.slice(field.selectionStart, field.selectionEnd), focused: document.activeElement === field, shown: field.scrollHeight <= field.clientHeight + 1 };
      });
      assert.deepEqual(now, { value: QUIZ, picked: QUIZ, focused: true, shown: true }, time);
      const note = page.locator('#built [role="status"]');
      assert.match(await note.innerText(), /^주소를 길게 눌러 복사합니다\./);
      assert.ok((await note.boundingBox())!.height > 16, '안내가 눈에도 보여야 합니다');
      assert.equal(await page.locator('#built [data-said]').count(), 0, '되지 않은 일을 했다고 하지 않습니다');
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    // 노트북의 낮은 화면에서는 QR 창이 접힌다. 골라 놓은 주소가 접힌 곳 아래에 있으면 아무 일도 없는 것처럼 보인다.
    await page.addStyleTag({ content: '#pop { height: 20rem; overflow: auto }' });
    await page.click('[popovertarget="pop"]');
    await page.click('#pop [data-qrt="copy"]');
    assert.equal(await page.evaluate(() => {
      const [field, pop] = [document.querySelector('#pop textarea')!.getBoundingClientRect(), document.querySelector('#pop')!.getBoundingClientRect()];
      return field.top >= pop.top && field.bottom <= pop.bottom;
    }), true, '골라 놓은 주소가 창 안에 보여야 합니다');
  }, { init: () => { document.execCommand = () => false; }, width: 360 });
});

// ───────── QR 그림 저장 ─────────

/** 저장한 PNG 를 브라우저로 풀어, 그림에서 잰 칸을 QR 의 칸과 하나씩 견준다. 칸의 크기는 그리는 코드가 아니라 그림에서 얻는다. */
async function readPng(page: Page, file: string, url: string) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const want = Array.from({ length: modules.size ** 2 }, (_, i) => Boolean(modules.get(Math.floor(i / modules.size), i % modules.size)));
  return page.evaluate(async ({ png, want, size }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const { width, height } = bitmap;
    const pen = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
    pen.drawImage(bitmap, 0, 0);
    const px = new Uint32Array(pen.getImageData(0, 0, width, height).data.buffer);
    const colours = [...new Set(px)].map((c) => [c & 255, (c >> 8) & 255, (c >> 16) & 255, c >>> 24].join(','));
    let [left, top, right, bottom] = [width, height, -1, -1];
    px.forEach((c, i) => {
      if (c === 0xffffffff) return;
      const [x, y] = [i % width, Math.floor(i / width)];
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    });
    const cell = (right - left + 1) / size;
    let wrong = 0;
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      if ((px[y * width + x] !== 0xffffffff) !== want[Math.floor((y - top) / cell) * size + Math.floor((x - left) / cell)]) wrong++;
    }
    return { width, height, colours, square: bottom - top === right - left, cell, quiet: Math.min(left, top, width - 1 - right, height - 1 - bottom) / cell, wrong };
  }, { png: fs.readFileSync(file).toString('base64'), want, size: modules.size });
}

async function saveQr(page: Page, box: string) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(`${box} [data-qrt="save"]`)]);
  return { name: download.suggestedFilename(), file: await download.path() };
}

test('QR 그림 저장: 1024×1024 PNG 이고, 칸마다 QR 과 같고, 흰 테두리가 네 칸 이상이다', { skip }, async () => {
  await visit(trusted, async (page) => {
    await page.evaluate(async (url) => {
      const { parts } = window as unknown as Win;
      const svg = await parts.qrSvg(url, '참여 주소 QR 코드');
      document.querySelector('#late .spot')!.append(svg);
      parts.setQrTools(document.querySelector('#late')!, { url, file: '함께하기_QR.png', svg });
    }, JOIN);
    for (const [box, url, want] of [['#built', QUIZ, '5-2_1단원_1차시_확인 퀴즈_QR.png'], ['#late', JOIN, '함께하기_QR.png']] as const) {
      const { name, file } = await saveQr(page, box);
      // 이 말은 2초만 보인다. 그림을 읽기 전에 먼저 본다.
      assert.equal(await face(page, `${box} [data-qrt="save"]`), '내려받습니다');
      assert.equal(await page.textContent(`${box} [role="status"]`), 'QR 그림을 내려받습니다');
      assert.equal(name, want);
      const seen = await readPng(page, file, url);
      assert.deepEqual({ width: seen.width, height: seen.height, square: seen.square, wrong: seen.wrong }, { width: 1024, height: 1024, square: true, wrong: 0 }, box);
      // 칸이 온전한 픽셀 수라야 가장자리가 흐려지지 않는다. 흐려지면 색이 둘을 넘는다.
      assert.ok(Number.isInteger(seen.cell), `한 칸이 ${seen.cell}px 입니다`);
      assert.deepEqual(seen.colours.sort(), ['19,44,61,255', '255,255,255,255'], '흰 바탕과 남색 칸뿐이어야 합니다');
      assert.ok(seen.quiet >= 4, `흰 테두리가 ${seen.quiet}칸입니다`);
    }
  });
});

test('QR 그림 저장: 방이 바뀌어 주소만 다시 채워도 새 방의 QR 을 저장한다', { skip }, async () => {
  const NEXT = 'https://example.kr/live/join/?c=WXYZ67';
  await visit(trusted, async (page) => {
    await page.evaluate(async ({ join, next }) => {
      const { parts } = window as unknown as Win;
      const [late, spot] = [document.querySelector('#late')!, document.querySelector('#late .spot')!];
      const svg = await parts.qrSvg(join, '참여 주소 QR 코드');
      spot.replaceChildren(svg);
      parts.setQrTools(late, { url: join, file: '함께하기_QR.png', svg });
      spot.replaceChildren(await parts.qrSvg(next, '참여 주소 QR 코드'));
      parts.setQrTools(late, { url: next });
    }, { join: JOIN, next: NEXT });
    const { file } = await saveQr(page, '#late');
    assert.equal((await readPng(page, file, NEXT)).wrong, 0, '앞 방의 QR 을 저장했습니다');
  });
});

test('QR 그림 저장: 기다리게 하지 않고, 두 번 이어 눌러도 그림은 한 장이고, 말이 돌아온 뒤에 누르면 또 저장한다', { skip }, async () => {
  await visit(trusted, async (page) => {
    const save = '#built [data-qrt="save"]';
    // 누름을 다 처리했을 때 내려받기가 이미 시작되어 있어야 한다. 1~2초 늦는 때가 있으면 눌리지 않은 줄 알고 또 누른다.
    assert.equal(await page.evaluate((save) => {
      const { click } = HTMLAnchorElement.prototype;
      let begun = 0;
      HTMLAnchorElement.prototype.click = () => { begun += 1; };
      document.querySelector<HTMLElement>(save)!.click();
      HTMLAnchorElement.prototype.click = click;
      return begun;
    }, save), 1);
    await page.waitForSelector(`${save}:not([data-said])`);
    const names: string[] = [];
    page.on('download', (d) => names.push(d.suggestedFilename()));
    await Promise.all([page.waitForEvent('download'), page.dblclick(save)]);
    await page.waitForSelector(`${save}:not([data-said])`);
    assert.equal(names.length, 1);
    await saveQr(page, '#built');
    assert.equal(names.length, 2);
  });
});

test('어느 QR 인지 알 수 없으면 저장 단추를 보이지 않는다. 주소가 없는 줄은 통째로 숨는다', { skip }, async () => {
  await visit(trusted, async (page) => {
    // #alone 의 상자에는 QR 이 없고, 그 바깥에는 여럿이 있다. 남의 QR 을 저장해 주면 안 된다.
    assert.equal(await page.isVisible('#alone [data-qrt="copy"]'), true);
    assert.equal(await page.isVisible('#alone [data-qrt="save"]'), false);
    assert.equal(await page.isVisible('#late .qrt'), false);
    // 쓰는 쪽이 display 를 바꾸어도 숨은 채다
    await page.addStyleTag({ content: '.box .qrt, .box .qrt-btn { display: grid }' });
    assert.equal(await page.isVisible('#late .qrt'), false);
    assert.equal(await page.isVisible('#alone [data-qrt="save"]'), false);
    // 채우면 나타나고, 비우면 숨는다
    const fill = (url: string) => page.evaluate((url) => (window as unknown as Win).parts.setQrTools(document.querySelector('#late')!, { url }), url);
    await fill(JOIN);
    assert.equal(await page.isVisible('#late .qrt'), true);
    await fill('');
    assert.equal(await page.isVisible('#late .qrt'), false);
  });
});

test('<template> 에서 베낀 줄도 setQrTools() 하나로 이어지고, 여러 번 이어도 한 번만 복사한다', { skip }, async () => {
  await visit(trusted, async (page) => {
    await page.evaluate(({ play, quiz }) => {
      const { parts } = window as unknown as Win;
      const spot = document.querySelector('#cloned')!;
      spot.append(document.querySelector<HTMLTemplateElement>('#card')!.content.cloneNode(true));
      parts.setQrTools(spot, { url: quiz, label: '확인 퀴즈' });
      parts.setQrTools(spot, { url: play, label: '웹 활동' });
      parts.bindQrTools();
      parts.bindQrTools(spot.querySelector('.qrt')!);
    }, { play: PLAY, quiz: QUIZ });
    const names = await page.$$eval('#cloned .qrt-btn', (all) => all.map((b) => b.querySelector('.visually-hidden')!.textContent));
    assert.deepEqual(names, ['주소 복사: 웹 활동', 'QR 그림 저장: 웹 활동', '보내기: 웹 활동']);
    await page.click('#cloned [data-qrt="copy"]');
    await page.waitForSelector('#cloned [data-said]');
    assert.deepEqual(await page.evaluate(() => (window as unknown as Win).log), [PLAY]);
    // 대기 화면은 아이가 들어올 때마다 같은 주소로 다시 그린다. 그때 '복사했습니다'가 사라지면 안 된다. 주소가 바뀌면 지운다.
    const refill = (url: string) => page.evaluate((url) => {
      (window as unknown as Win).parts.setQrTools(document.querySelector('#cloned')!, { url });
      return document.querySelectorAll('#cloned [data-said]').length;
    }, url);
    assert.equal(await refill(PLAY), 1);
    assert.equal(await refill(QUIZ), 0);
  }, { init: () => {
    const log: unknown[] = [];
    Object.assign(window, { log });
    navigator.clipboard.writeText = async (text) => void log.push(text);
  } });
});

// ───────── 보내기 ─────────

test("'보내기'는 그 기능이 있는 기기에서만 보이고, 이름과 주소를 넘긴다. 그만두면 아무 일도 없고, 막히면 복사해 준다", { skip }, async () => {
  await visit(untrusted, async (page) => {
    assert.equal(await page.evaluate(() => typeof navigator.share), 'undefined', '이 시험은 share 가 없어야 뜻이 있습니다');
    assert.equal(await page.isVisible('#built [data-qrt="share"]'), false);
  });
  await visit(trusted, async (page) => {
    const press = page.getByRole('button', { name: '보내기: 확인 퀴즈', exact: true });
    const log = () => page.evaluate(() => (window as unknown as Win).log);
    await press.click();
    assert.deepEqual(await log(), [{ title: '확인 퀴즈', url: QUIZ }]);
    await page.evaluate(() => { Object.assign(window, { fail: 'AbortError' }); });
    await press.click();
    assert.equal((await log()).length, 2);
    assert.equal(await page.locator('#built [data-said]').count(), 0);
    await page.evaluate(() => { Object.assign(window, { fail: 'NotAllowedError' }); });
    await press.click();
    await page.waitForSelector('#built [data-qrt="copy"][data-said]');
    assert.equal((await log()).at(-1), QUIZ);
  }, { init: () => {
    const log: unknown[] = [];
    Object.assign(window, { log });
    navigator.clipboard.writeText = async (text) => void log.push(text);
    navigator.share = async (data) => {
      log.push(data);
      const { fail } = window as unknown as { fail?: string };
      if (fail) throw new DOMException('보내지 못함', fail);
    };
  } });
});

test("'보내기'를 두 번 이어 눌러도 한 번만 부르고, 복사해 둔 다른 글을 지우지 않는다. 앞의 보내기가 끝났다는 답이 없는 기기에서도 단추가 죽지 않는다", { skip }, async () => {
  await visit(trusted, async (page) => {
    const press = page.locator('#built [data-qrt="share"]');
    const log = () => page.evaluate(() => (window as unknown as Win).log);
    await press.dblclick();
    assert.deepEqual(await log(), [{ title: '확인 퀴즈', url: QUIZ }]);
    assert.equal(await page.locator('#built [data-said]').count(), 0);
    await page.waitForTimeout(2100);
    await press.click();
    await page.waitForSelector('#built [data-qrt="copy"][data-said]', { timeout: 3000 });
    assert.equal((await log()).at(-1), QUIZ);
  }, { init: () => {
    const log: unknown[] = [];
    Object.assign(window, { log });
    navigator.clipboard.writeText = async (text) => void log.push(text);
    // 규격대로, 앞의 보내기가 끝나지 않았으면 InvalidStateError 로 거절한다
    navigator.share = (data) => log.push(data) > 1 ? Promise.reject(new DOMException('앞의 보내기가 끝나지 않음', 'InvalidStateError')) : new Promise(() => {});
  } });
});

test('누르는 자리는 --tap 이고, 좁은 화면에서도 옆으로 넘치지 않는다', { skip }, async () => {
  for (const width of [320, 360, 1920]) {
    await visit(trusted, async (page) => {
      // --tap 은 화면의 종류와 너비마다 다르다 (교실 TV 에서는 더 크다). 값은 tokens.css 가 정하고, 여기서는 그 아래로 내려가지 않는 바닥만 본다.
      for (const [kind, least] of [['site', 56], ['live', 56], ['stage', 44]] as const) {
        await page.evaluate((kind) => { document.body.dataset.kind = kind; }, kind);
        const { tap, ...now } = await page.evaluate(() => ({
          tap: Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--tap')),
          heights: [...document.querySelectorAll('#built .qrt-btn')].map((b) => b.getBoundingClientRect().height),
          out: [...document.querySelectorAll('#built .qrt-btn')].filter((b) => {
            const [inner, outer] = [b.getBoundingClientRect(), b.closest('.box')!.getBoundingClientRect()];
            return inner.left < outer.left || inner.right > outer.right || b.scrollWidth > b.clientWidth;
          }).length,
          over: document.documentElement.scrollWidth - window.innerWidth,
        }));
        assert.ok(tap >= least, `${width}px ${kind}: --tap 이 ${tap}px 입니다`);
        assert.deepEqual(now, { heights: [tap, tap, tap], out: 0, over: 0 }, `${width}px ${kind}`);
      }
    }, { width, init: () => { navigator.share = async () => {}; } });
  }
});

// ───────── 화면 꺼짐 막기 ─────────

test('화면 꺼짐 막기: wakeLock 이 없는 브라우저에서는 조용히 아무 일도 하지 않는다', { skip }, async () => {
  await visit(untrusted, async (page) => {
    assert.equal(await page.evaluate(() => navigator.wakeLock), undefined, '이 시험은 wakeLock 이 없어야 뜻이 있습니다');
    await page.evaluate(async () => {
      const { parts } = window as unknown as Win;
      const awake = parts.keepAwake();
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((done) => setTimeout(done, 50));
      awake.stop();
      awake.stop();
    });
  });
});

/** 거는 일과 놓는 일을 적는 가짜 wakeLock. 창을 내렸다 올리는 일도 흉내 낸다. */
function fakeWake() {
  const log: string[] = [];
  const locks: { released: boolean }[] = [];
  let state = 'visible';
  Object.defineProperty(document, 'visibilityState', { get: () => state, configurable: true });
  const answer = { now: async () => {} };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async (type: string) => {
    log.push(`${type} 걸기`);
    await answer.now();
    const lock = { released: false, release: async () => { if (!lock.released) log.push('놓기'); lock.released = true; } };
    locks.push(lock);
    return lock;
  } } });
  Object.assign(window, { log, answer, held: () => locks.filter((lock) => !lock.released).length, look: async (next: 'hidden' | 'visible') => {
    state = next;
    // 창이 가려지면 브라우저가 스스로 놓는다
    if (next === 'hidden') for (const lock of locks) lock.released = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((done) => setTimeout(done));
  } });
}
type Wake = Win & { look(next: 'hidden' | 'visible'): Promise<void>; answer: { now: () => Promise<void> }; held(): number };

test('화면 꺼짐 막기: 두 번 불러도 하나만 걸고, 화면이 다시 보이면 또 걸고, stop() 하면 놓는다', { skip }, async () => {
  await visit(trusted, async (page) => {
    const log = await page.evaluate(async () => {
      const { parts, look, log } = window as unknown as Wake;
      const steps: unknown[] = [];
      const note = async () => { await new Promise((done) => setTimeout(done)); steps.push([...log]); log.length = 0; };
      const first = parts.keepAwake();
      parts.keepAwake();
      await note();
      await look('hidden');
      await note();
      await look('visible');
      await look('visible');
      await note();
      first.stop();
      await note();
      await look('hidden');
      await look('visible');
      await note();
      parts.keepAwake();
      await note();
      return steps;
    });
    assert.deepEqual(log, [['screen 걸기'], [], ['screen 걸기'], ['놓기'], [], ['screen 걸기']]);
  }, { init: fakeWake });
});

test('화면 꺼짐 막기: 거절당해도 조용하고 다시 보일 때 또 해 본다. 걸리기 전에 stop() 하면 걸리자마자 놓는다', { skip }, async () => {
  await visit(trusted, async (page) => {
    const log = await page.evaluate(async () => {
      const { parts, look, log, answer } = window as unknown as Wake;
      answer.now = () => Promise.reject(new DOMException('배터리가 적음', 'NotAllowedError'));
      const awake = parts.keepAwake();
      await look('visible');
      answer.now = async () => {};
      await look('visible');
      awake.stop();
      let open = () => {};
      answer.now = () => new Promise((done) => { open = done; });
      parts.keepAwake().stop();
      open();
      await new Promise((done) => setTimeout(done));
      return log;
    });
    assert.deepEqual(log.filter((line) => line === '놓기').length, 2);
    assert.equal(log.at(-1), '놓기');
    assert.ok(log.filter((line) => line === 'screen 걸기').length >= 3);
  }, { init: fakeWake });
});

test('화면 꺼짐 막기: 누르기 전에는 거절하는 브라우저(사파리)에서는 처음 누를 때 걸고, stop() 뒤에는 눌러도 걸지 않는다', { skip }, async () => {
  for (const press of [(page: Page) => page.click('#still'), (page: Page) => page.keyboard.press('ArrowRight')]) {
    await visit(trusted, async (page) => {
      const held = () => page.evaluate(async () => { await new Promise((done) => setTimeout(done)); return (window as unknown as Wake).held(); });
      await page.evaluate(() => {
        const { parts, answer } = window as unknown as Wake;
        let pressed = false;
        for (const type of ['click', 'keydown']) window.addEventListener(type, () => { pressed = true; }, true);
        answer.now = async () => { if (!pressed) throw new DOMException('아직 누르지 않음', 'NotAllowedError'); };
        const awake = parts.keepAwake();
        document.querySelector('h1')!.addEventListener('click', () => awake.stop());
      });
      assert.equal(await held(), 0, '이 시험은 처음에 거절당해야 뜻이 있습니다');
      await press(page);
      assert.equal(await held(), 1);
      await press(page);
      assert.equal(await held(), 1, '이미 걸려 있으면 더 걸지 않습니다');
      await page.click('h1');
      await press(page);
      assert.equal(await held(), 0);
    }, { init: fakeWake });
  }
});

// ───────── 누름 세기 ─────────

test('누름 세기: 이름과 자료 종류, 차시 id 만 우리말로 간다. 방과 도구도 두 칸을 넘지 않는다', () => {
  const sent: unknown[] = [];
  const g = globalThis as { va?: (...args: unknown[]) => void };
  // va 가 없으면(미리 보기 배포, 내 컴퓨터) 아무 일도 없다
  track('room', { kind: 'poll' });
  try {
    g.va = (...args) => void sent.push(args);
    track('download', { kind: 'worksheet', lesson: '5-2/1/01' });
    track('print', { kind: 'cards', lesson: '5-2/1/02-03' });
    track('room', { kind: 'board' });
    track('room', { kind: 'quiz', lesson: '5-2/1/01' });
    // 함께하기의 문제 묶음 id(QuizSet.id)는 차시 id 뒤에 #번호가 붙는다
    track('room', { kind: 'quiz', lesson: '5-2/1/02-03#2' });
    // 자료의 열쇠(MaterialKey)는 차시 id 뒤에 #종류가 붙는다
    track('print', { kind: 'unit_test', lesson: '5-2/1/12#unit_test' });
    track('tool', { tool: 'timer' });
    track('tool', { tool: '3d-map' });
    assert.deepEqual(sent, [
      ['event', { name: '파일 내려받기', data: { kind: '학습지', lesson: '5-2/1/01' } }],
      ['event', { name: '인쇄 페이지 열기', data: { kind: '카드', lesson: '5-2/1/02-03' } }],
      ['event', { name: '함께하기 방 만들기', data: { kind: '의견 모으기' } }],
      ['event', { name: '함께하기 방 만들기', data: { kind: '실시간 퀴즈', lesson: '5-2/1/01' } }],
      ['event', { name: '함께하기 방 만들기', data: { kind: '실시간 퀴즈', lesson: '5-2/1/02-03' } }],
      ['event', { name: '인쇄 페이지 열기', data: { kind: '단원평가지', lesson: '5-2/1/12' } }],
      ['event', { name: '수업 도구 열기', data: { tool: 'timer' } }],
      ['event', { name: '수업 도구 열기', data: { tool: '3d-map' } }],
    ]);
    // 세는 도구가 고장 나도 하던 일은 이어진다
    g.va = () => { throw new Error('세는 도구의 오류'); };
    track('room', { kind: 'poll' });
  } finally {
    delete g.va;
  }
});

test('누름 세기: 별명·물음·찾은 낱말·참여 코드는 형식 검사(tsc)에서 막히고, 억지로 넣어도 가지 않는다', () => {
  const sent: { name: string; data: object }[] = [];
  const g = globalThis as { va?: (...args: unknown[]) => void };
  try {
    g.va = (_, detail) => void sent.push(detail as { name: string; data: object });
    // 아래 줄에서 tsc 의 오류가 사라지면 `npm run typecheck` 가 실패한다
    // @ts-expect-error 참여 코드를 넣을 칸은 없다
    track('room', { kind: 'poll', code: 'ABCD23' });
    // @ts-expect-error 별명을 넣을 칸은 없다
    track('room', { kind: 'poll', nickname: '노란 고래' });
    // @ts-expect-error 물음을 넣을 칸은 없다
    track('tool', { tool: 'timer', question: '우리 반이 정한 규칙은?' });
    // @ts-expect-error 종류는 정해진 이름만 받는다
    track('download', { kind: '찾은 낱말', lesson: '5-2/1/01' });
    // @ts-expect-error 자료에는 차시가 있어야 한다
    track('print', { kind: 'worksheet' });
    // 형식이 막지 못하는 글: 꼴이 다르면 버린다
    track('tool', { tool: '우리 반 도구' });
    track('tool', { tool: '010-1234-5678' });
    track('download', { kind: 'quiz', lesson: '노란 고래' });
    assert.deepEqual(sent.map((e) => e.data), [
      { kind: '바로 투표' }, { kind: '바로 투표' }, { tool: 'timer' }, { lesson: '5-2/1/01' }, { kind: '학습지' }, {}, {}, { kind: '확인 퀴즈' },
    ]);
  } finally {
    delete g.va;
  }
  assert.deepEqual(countAttrs('download', { kind: 'slides', lesson: '5-2/1' }), { 'data-count': 'download', 'data-count-kind': '수업 화면', 'data-count-lesson': '5-2/1' });
});

test('누름 듣개: 표시한 링크만 한 번씩 센다. 새 탭으로 열어도, 두 번 이어 눌러도, 다른 스크립트가 누름을 멈춰 세워도 그렇다', { skip }, async () => {
  await visit(trusted, async (page) => {
    // va 가 없으면 눌러도 아무 일이 없다 (오류가 있으면 visit() 이 알린다)
    await page.evaluate(() => { const { parts } = window as unknown as Win; parts.listenCounts(); parts.listenCounts(); });
    await page.click('a[href="#print"]');
    await page.evaluate(() => {
      const win = window as unknown as Win;
      win.log = [];
      win.va = (...args) => void win.log.push(args);
      // 나중에 그린 링크
      const a = Object.assign(document.createElement('a'), { href: '#later', textContent: '나중에 그린 링크' });
      for (const [name, value] of Object.entries(win.parts.countAttrs('print', { kind: 'papercraft', lesson: '5-2/1/01' }))) a.setAttribute(name, value);
      document.querySelector('#links')!.append(a);
    });
    const counted = async () => (await page.evaluate(() => (window as unknown as Win).log.splice(0))).map((args) => (args as [string, { name: string; data: object }])[1]);
    // 다른 뜻의 data-count("3")를 단 글자를 눌러도, 그 바깥의 링크가 세어진다
    await page.click('a[href="#print"] [data-count="3"]');
    assert.deepEqual(await counted(), [{ name: EVENTS.print, data: { kind: '학습지', lesson: '5-2/1/01' } }]);
    await page.click('a[href="#download"]', { button: 'middle' });
    assert.deepEqual(await counted(), [{ name: EVENTS.download, data: { kind: '수업 화면', lesson: '5-2/1/02-03' } }]);
    await page.dblclick('a[href="#download"]');
    assert.equal((await counted()).length, 1, '바탕 화면의 파일을 열듯 두 번 누르는 사람이 있습니다');
    await page.click('a[href="#download"]', { button: 'right' });
    await page.click('a[href="#other"]');
    await page.click('h1');
    assert.deepEqual(await counted(), []);
    await page.click('a[href="#tool"]');
    await page.click('a[href="#still"]');
    await page.click('a[href="#later"]');
    assert.deepEqual(await counted(), [
      { name: EVENTS.tool, data: { tool: 'timer' } },
      { name: EVENTS.slides, data: { kind: '수업 화면', lesson: '5-2/1/01' } },
      { name: EVENTS.print, data: { kind: '페이퍼크래프트', lesson: '5-2/1/01' } },
    ]);
  });
});

test('세는 속성은 countAttrs() 로만 단다 (손으로 적으면 무엇이든 보낼 수 있다)', () => {
  const src = path.join(ROOT, 'src');
  const byHand = (fs.readdirSync(src, { recursive: true }) as string[])
    .filter((f) => /\.(astro|ts)$/.test(f) && !/^lib[\\/]events(-listen)?\.ts$/.test(f))
    .filter((f) => /data-count-(kind|lesson|tool)|dataset\.count(Kind|Lesson|Tool)/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  assert.deepEqual(byHand, []);
});

// ───────── 브라우저로 가는 스크립트 ─────────

test('모든 페이지에 실릴 듣개는 가볍고, 사이트의 알림 문구가 딸려 가지 않는다', () => {
  // 듣개만 싣는 쪽(/lean/)이 부르는 스크립트를 모두 모은다
  const seen = new Set<string>();
  let code = '';
  const follow = (text: string) => {
    code += text;
    for (const [, file] of text.matchAll(/["'](?:\/_astro\/|\.\/)([\w.-]+\.js)["']/g)) {
      if (seen.has(file)) continue;
      seen.add(file);
      follow(fs.readFileSync(path.join(OUT, '_astro', file), 'utf8'));
    }
  };
  follow(fs.readFileSync(path.join(OUT, 'lean', 'index.html'), 'utf8'));
  assert.ok(code.includes(EVENTS.print), '듣개를 찾지 못했습니다');
  for (const text of [SITE.aiNotice, SITE.draftNotice, SITE.previewNotice, SITE.repo]) assert.ok(!code.includes(text), text);
  assert.ok(Buffer.byteLength(code) < 1500, `${Buffer.byteLength(code)}바이트입니다`);
});

test('학교 태블릿의 옛 사파리(15·16)가 읽지 못하는 뒤돌아보기 정규식이 스크립트에 없다', () => {
  // 하나라도 있으면 그 파일이 통째로 돌지 않는다. lib/site.ts 의 정규식이 딸려 오면 여기에 걸린다.
  for (const f of fs.readdirSync(OUT, { recursive: true }) as string[]) {
    if (/\.(js|html)$/.test(f)) assert.doesNotMatch(fs.readFileSync(path.join(OUT, f), 'utf8'), /\(\?<[=!]/, f);
  }
});
