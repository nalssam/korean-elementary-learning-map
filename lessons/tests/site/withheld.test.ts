// 급히 내린 자료의 자리 (src/pages/[...withheld].astro, content/withheld.yaml, docs/CONTRACT.md 3·5절).
// 종이에 박힌 QR 은 고칠 수 없다. 자료를 내린 뒤에도 그 주소는 열리고, 왜 없는지와 내린 날이 보여야 한다. 그리고 내린 자료는 어디에도 남지 않아야 한다.
//
// 시험용 명세로 사이트를 세 번 빌드해 견준다. 셋 다 1차시는 공개, 4차시는 한 번도 공개하지 않은 초안이다.
//   before  내리기 전. 2~3차시와 5차시, 1차시의 컬러링 도안(곁자료)도 공개되어 있고 목록에는 설명만 있다
//   down    그 상태에서 목록에 세 줄을 적었다. 5차시는 적지 않았지만 2~3차시의 것을 빌려 쓰므로 함께 내려간다
//   never   처음부터 공개하지 않았다. 내린 자료가 어디에도 남지 않았는지는 이것과 똑같은지로 본다
// 하위 경로(SITE_BASE)를 주고 빌드한다. 링크를 href() 로 만들지 않으면 걸린다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import * as c from '#lib/content.ts';
import { ASSET_ROUTE } from '#lib/site.ts';
import { addonTools } from '../contract/addon-helpers.ts';
import { buildSite, noChromium, noPython, tempContent } from '../contract/helpers.ts';
import { runNode } from '../repo/helpers.ts';

const [ONE, TWO, FOUR, FIVE] = ['5-2/1/01', '5-2/1/02-03', '5-2/1/04', '5-2/1/05'];
const SITE = 'https://example.org/sub';
const TITLE = '확인하는 동안 내렸습니다';
// 목록에만 적고 사이트에는 보이지 않아야 하는 말
const REASON = '사진 한 장의 권리를 확인하고 있다';
const line = (id: string, date: string) => `- id: "${id}"\n  date: "${date}"\n  reason: ${REASON}\n`;

const t = tempContent('withheld-site');
const { put, publishLesson, publish } = addonTools(t);
const OUT = path.dirname(t.dir);
const env = (name: string) => ({ CONTENT_DIR: path.join(OUT, name, 'content'), SITE_URL: 'https://example.org', SITE_BASE: '/sub' });
const dist = (name: string) => path.join(OUT, name, 'dist');
/** 지금 명세의 복사본을 남기고 그것으로 공개 빌드를 만든다 */
function build(name: string): void {
  fs.cpSync(t.dir, path.join(OUT, name, 'content'), { recursive: true });
  buildSite(dist(name), env(name));
}

const chromiumMissing = await noChromium();
let routes: { route: string; date: string }[] = [];
let site: { origin: string; close: () => void };
before(async () => {
  publishLesson(ONE);
  put(ONE, 'coloring');
  build('never');
  for (const id of [TWO, FIVE]) publishLesson(id);
  publish(ONE, 'coloring');
  fs.writeFileSync(c.withheldFile(), '# 설명만 있는 목록\n');
  build('before');
  fs.writeFileSync(c.withheldFile(), line(TWO, '2027-01-10') + line(`${ONE}#coloring`, '2026-12-24') + line(FOUR, '2027-01-11'));
  t.touch(c.withheldFile());
  build('down');
  routes = c.withheldRoutes();
  site = await serve(dist('down'), '/sub');
});
after(() => { site?.close(); t.cleanup(); });

const files = (name: string) => (fs.readdirSync(dist(name), { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(dist(name), f)).isFile()).map((f) => f.split(path.sep).join('/')).sort();
const read = (name: string, file: string) => fs.readFileSync(path.join(dist(name), file), 'utf8');
/** 빌드에 있는 페이지의 주소 */
const pages = (name: string) => files(name).filter((f) => f.endsWith('/index.html') || f === 'index.html').map((f) => '/' + f.replace(/index\.html$/, '')).sort();
const isNotice = (html: string) => /<main\b[^>]*\sdata-withheld\b/.test(html);
/** 본문에 보이는 글. 문단마다 한 줄 */
const says = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<\/(p|h1|a|div)>/g, '\n').replace(/<[^>]+>/g, '')
  .split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
const get = async (route: string) => { const r = await fetch(site.origin + '/sub' + route); return { status: r.status, body: await r.text() }; };
/** 내린 자료의 것인가: 2~3차시와 5차시의 모든 것, 1차시의 컬러링 도안 */
const gone = (file: string) => file.includes(`${TWO}/`) || file.includes(`${FIVE}/`) || (file.includes(`${ONE}/`) && file.includes('coloring'));

test('내리기 전에 열리던 주소는 하나도 사라지지 않고, 내린 자료의 주소에서는 내린 날과 안내가 보인다', async () => {
  // 링크와 QR, 종이의 바닥글에 적힌 주소까지 모두 모은다 (PDF·PPTX 와 그림은 페이지가 아니라서 아래의 시험에서 따로 본다)
  const printed = files('before').filter((f) => /\.(html|xml|txt|json)$/.test(f))
    .flatMap((f) => [...read('before', f).matchAll(/https:\/\/example\.org\/sub(\/5-2\/[^"'<>\s?#&)]*\/)/g)].map((m) => m[1]));
  const known = [...new Set([...pages('before'), ...printed])];
  assert.ok(known.filter((r) => gone(`${r}index.html`)).length >= 15, `내릴 주소를 찾지 못했습니다:\n${known.join('\n')}`);
  const lost: string[] = [];
  for (const route of known) {
    const { status, body } = await get(route);
    if (status !== 200 || isNotice(body) !== gone(`${route}index.html`)) lost.push(`${route} ${status} ${isNotice(body) ? '안내' : '자료'}`);
  }
  assert.deepEqual(lost, []);

  // 안내는 정해진 주소에만 있다. 만든 적이 없는 종류의 주소까지 준다 (전에 만들었다가 뺀 자료의 QR 이 종이에 있을 수 있다. 표는 lib/site.ts 의 ASSET_ROUTE)
  const notices = pages('down').filter((r) => isNotice(read('down', `${r}index.html`.slice(1))));
  assert.deepEqual(notices, routes.map((r) => r.route).sort());
  for (const id of [TWO, FIVE]) for (const sub of ['', ...Object.values(ASSET_ROUTE).map((s) => `${s}/`)]) assert.ok(notices.includes(`/${id}/${sub}`), `/${id}/${sub}`);
  assert.deepEqual(notices.filter((r) => r.startsWith(`/${ONE}/`)), [`/${ONE}/coloring/`]);
});

test('안내에는 어느 차시의 무엇인지, 내린 날, 한 줄 약속만 있고 단추는 첫 화면으로 하나다. 아이가 QR 로 여는 화면에는 할 일을 한 줄 더 적는다', async () => {
  const [PROMISE, CHILD, GO] = ['고치면 업데이트에 알립니다.', '선생님께 이 화면을 보여 주세요.', '첫 화면으로'];
  const jan = `${TITLE} (2027. 1. 10.)`;
  const table: Record<string, string[]> = {
    [`/${TWO}/`]: ['5학년 2학기 1단원 2~3차시', jan, PROMISE, GO],
    [`/${TWO}/slides/`]: ['5학년 2학기 1단원 2~3차시 수업 화면', jan, PROMISE, GO],
    [`/${TWO}/worksheet/`]: ['5학년 2학기 1단원 2~3차시 학습지', jan, PROMISE, GO],
    [`/${TWO}/quiz/`]: ['5학년 2학기 1단원 2~3차시 확인 퀴즈', jan, PROMISE, CHILD, GO],
    [`/${TWO}/play/`]: ['5학년 2학기 1단원 2~3차시 웹 활동', jan, PROMISE, CHILD, GO],
    [`/${FIVE}/quiz/`]: ['5학년 2학기 1단원 5차시 확인 퀴즈', jan, PROMISE, CHILD, GO],
    // 곁자료 하나만 내린 자리에는 그 줄의 날짜가 보인다
    [`/${ONE}/coloring/`]: ['5학년 2학기 1단원 1차시 컬러링 도안', `${TITLE} (2026. 12. 24.)`, PROMISE, GO],
  };
  for (const [route, lines] of Object.entries(table)) assert.deepEqual(says((await get(route)).body), lines, route);
  for (const { route, date } of routes) {
    const html = (await get(route)).body;
    const lines = says(html);
    assert.equal(lines[1], `${TITLE} (${c.dateLabel(date)})`, route);
    assert.ok(html.includes(`<time datetime="${date}"`), route);
    assert.deepEqual([...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]), ['/sub/'], `${route}: 누를 것은 첫 화면으로 하나다`);
    // 검색에 내놓지 않는다. 메신저에 붙인 링크의 설명에도 같은 말이 나온다.
    assert.match(html, /<meta name="robots" content="noindex/, route);
    assert.ok(!/rel="canonical"|property="og:/.test(html), route);
    assert.ok(html.includes(`<meta name="description" content="${lines[1]}. ${PROMISE}"`), route);
    // 시험용 명세의 글에는 모두 '시험용'이 들어 있다. 제목도 까닭도 싣지 않는다.
    assert.ok(!html.includes('시험용') && !html.includes(REASON), route);
  }
});

test('안내 말고는 처음부터 공개하지 않은 사이트와 한 글자도 다르지 않다: 페이지, 목록, sitemap, llms, 문제 묶음에 내린 자료가 없다', () => {
  // astro 가 만든 것을 모두 견준다. 그림·PDF·검색 색인은 맨 아래의 시험이 본다.
  const made = (name: string) => files(name).filter((f) => !/^(media|files|pagefind)\//.test(f));
  const differs = (a: string, b: string) => [...new Set([...made(a), ...made(b)])].filter((f) => {
    const [x, y] = [a, b].map((n) => path.join(dist(n), f));
    return !fs.existsSync(x) || !fs.existsSync(y) || !fs.readFileSync(x).equals(fs.readFileSync(y));
  });
  assert.deepEqual(differs('down', 'never').sort(), routes.map((r) => `${r.route}index.html`.slice(1)).sort());
  // 견주는 방법이 맞는지: 내리기 전의 사이트는 이 파일들이 모두 다르다
  const changed = differs('before', 'never');
  for (const f of ['index.html', '5-2/1/index.html', 'types/index.html', 'status/index.html', 'sitemap.xml', 'llms.txt', 'llms-full.txt', 'published.json', 'live/sets.json']) assert.ok(changed.includes(f), f);
  assert.deepEqual(JSON.parse(read('before', 'published.json')), [ONE, `${ONE}#coloring`, TWO, FIVE]);
  assert.deepEqual(JSON.parse(read('down', 'published.json')), [ONE]);
});

test('목록에 설명만 있으면 안내를 한 장도 만들지 않는다', () => {
  assert.deepEqual(files('before').filter((f) => f.endsWith('.html') && read('before', f).includes('data-withheld')), []);
  assert.ok(!pages('before').includes(`/${FIVE}/coloring/`), '만든 적이 없는 자료의 주소가 생겼습니다');
});

test('공개한 적이 없는 초안을 목록에 적으면 검사가 멈춰 세우고, 빌드해도 그 주소에는 아무것도 생기지 않는다', async () => {
  const check = runNode('checks/run.mjs', [], { CONTENT_DIR: env('down').CONTENT_DIR });
  assert.equal(check.code, 1, check.all);
  assert.match(check.out, new RegExp(`고칠 것 +내린 자료 +7번째 줄 · ${FOUR}: 공개한 적이 없는 초안입니다`));
  assert.deepEqual(files('down').filter((f) => f.startsWith(`${FOUR}/`)), []);
  assert.equal((await get(`/${FOUR}/quiz/`)).status, 404);
});

test('휴대폰부터 교실 TV 까지 첫눈에 다 보이고, 단추를 누르면 첫 화면이 열린다', { skip: chromiumMissing }, async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    // 화면의 폭과 보이는 높이, 그 화면에서 가장 작은 글씨 (본문 크기. styles/tokens.css)
    for (const [width, height, least] of [[320, 568, 18], [360, 740, 18], [820, 1180, 20], [1366, 650, 20], [1920, 1080, 24]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      for (const route of [`/${TWO}/play/`, `/${TWO}/papercraft/`]) {
        const at = `${width}×${height} ${route}`;
        await page.goto(site.origin + '/sub' + route);
        // 누리집 글꼴이 온 뒤에 잰다. 글꼴이 깔리지 않은 기계에서는 그 전의 글이 더 넓다.
        await page.evaluate(() => document.fonts.ready);
        const look = await page.evaluate(() => {
          const main = document.querySelector('main')!;
          const box = main.firstElementChild!.getBoundingClientRect();
          const go = main.querySelector('a')!.getBoundingClientRect();
          const sizes = [...main.querySelectorAll('*')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize));
          return { over: document.documentElement.scrollWidth - innerWidth, top: box.top, bottom: innerHeight - box.bottom, go: go.height, least: Math.min(...sizes) };
        });
        assert.ok(look.over <= 0, `${at}: 옆으로 넘칩니다 ${look.over}px`);
        assert.ok(look.top >= 0 && look.bottom >= 0, `${at}: 안내가 첫눈에 다 보이지 않습니다 ${JSON.stringify(look)}`);
        assert.ok(look.go >= 56, `${at}: 단추가 작습니다 ${look.go}px`);
        assert.ok(look.least >= least, `${at}: 글씨가 작습니다 ${look.least}px`);
      }
      await page.click('main a');
      assert.equal(new URL(page.url()).pathname, '/sub/');
      assert.equal(await page.locator('h1').count(), 1);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('목록에 적은 채로 빌드가 끝까지 가고, 그림·PDF·PPTX·검색 색인에도 내린 자료가 없다. 내려받기 주소는 404 가 된다', { skip: chromiumMissing || noPython() }, async () => {
  // npm run build 의 2~6단계 (scripts/build.mjs). 1단계는 위에서 만들었다.
  for (const [script, ...args] of [['scripts/sync-media.mjs', '--out'], ['scripts/render-pdf.mjs', '--out'], ['generators/pptx/build.mjs', '--out'], ['checks/outputs.mjs', '--out'], ['node_modules/pagefind/lib/runner/bin.cjs', '--site']]) {
    const r = runNode(script, [...args, dist('down')], env('down'));
    assert.equal(r.code, 0, `${script}\n${r.all}`);
  }
  const made = files('down').filter((f) => /^(media|files)\//.test(f));
  assert.ok(made.includes(`files/${ONE}/worksheet.pdf`) && made.includes(`files/${ONE}/slides.pptx`) && made.some((f) => f.startsWith(`media/${ONE}/`)));
  assert.deepEqual(made.filter(gone), []);
  // 정적 파일의 주소에는 안내를 놓을 수 없다. 없는 주소를 연 화면(404)이 나온다.
  for (const file of [`${TWO}/worksheet.pdf`, `${TWO}/slides.pptx`, `${ONE}/coloring.pdf`]) {
    const { status, body } = await get(`/files/${file}`);
    assert.deepEqual([status, body], [404, read('down', '404.html')], file);
  }
  assert.equal((await get(`/files/${ONE}/worksheet.pdf`)).status, 200);

  // 찾기의 색인: 조각마다 gzip 으로 묶여 있고, 앞의 표시 뒤가 JSON 이다
  const found = files('down').filter((f) => f.endsWith('.pf_fragment')).map((f) => zlib.gunzipSync(fs.readFileSync(path.join(dist('down'), f))).toString('utf8'))
    .map((s) => JSON.parse(s.slice(s.indexOf('{'))) as { url: string; content: string });
  assert.ok(found.some((p) => p.url === `/${ONE}/`), found.map((p) => p.url).join('\n'));
  assert.deepEqual(found.filter((p) => gone(p.url) || p.content.includes(TITLE)).map((p) => p.url), []);
});

/** 정적 호스팅처럼 내준다: 폴더의 주소에는 index.html, 없는 주소에는 404 와 404.html */
async function serve(dir: string, base: string): Promise<{ origin: string; close: () => void }> {
  const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(dir, url.startsWith(base) ? url.slice(base.length) : url);
    if (url.endsWith('/')) file = path.join(file, 'index.html');
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; file = path.join(dir, '404.html'); }
    res.setHeader('Content-Type', TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
