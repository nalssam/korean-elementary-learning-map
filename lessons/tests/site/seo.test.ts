// 검색과 AI 검색 준비(docs/SEO.md)를 시험용 명세로 빌드해 본다: robots.txt, sitemap.xml, llms.txt, llms-full.txt, 머리의 canonical·Open Graph, JSON-LD, 방문 수 세기.
// 공개 빌드(차시 하나만 공개, 하위 경로 /sub), 운영 배포를 흉내 낸 빌드(VERCEL_ENV=production), 미리 보기 빌드를 .cache/tests/seo-<pid>/ 아래에 만들고 끝나면 지운다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as c from '#lib/content.ts';
import { siteUrl } from '#lib/origin.ts';
import { CRAWLERS, PRIVATE_PATHS } from '#lib/seo.ts';
import { SITE } from '#lib/site.ts';
import { FIXTURES, buildSite, passRows, tempContent } from '../contract/helpers.ts';

const OUT = path.join(c.ROOT, '.cache', 'tests', `seo-${process.pid}`);
const ORIGIN = 'https://example.org';
const BASE = '/sub';
const ID = '5-2/1/01';
after(() => fs.rmSync(OUT, { recursive: true, force: true }));

const read = (out: string, page: string) => fs.readFileSync(path.join(out, page), 'utf8');
const htmlFiles = (out: string) => (fs.readdirSync(out, { recursive: true }) as string[]).filter((f) => f.endsWith('.html')).map((f) => f.split(path.sep).join('/'));
/** 만들어진 파일 경로 → 그 페이지의 온전한 주소 (base 가 붙는다) */
const urlOf = (file: string) => ORIGIN + BASE + '/' + file.replace(/(^|\/)index\.html$/, '$1');
/** 온전한 주소 → dist 안의 파일 (주소의 fragment 는 뗀다). 없으면 undefined */
function fileOf(out: string, url: string): string | undefined {
  const rel = decodeURIComponent(new URL(url).pathname).slice(BASE.length + 1);
  for (const f of [rel, path.join(rel, 'index.html')]) if (fs.existsSync(path.join(out, f)) && fs.statSync(path.join(out, f)).isFile()) return f;
  return undefined;
}
const ldBlocks = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
const noindex = (html: string) => /<meta name="robots" content="noindex/.test(html);

let pub = '';
let prod = '';
let drafts = '';
let lessonTitle = '';
before(() => {
  const t = tempContent('seo-content');
  try {
    process.env.SHOW_DRAFTS = '1';
    const seals = c.sealsOf(ID);
    t.edit(ID, (l) => {
      for (const f of l.facts) f.checks = ['ai:검증자A', 'ai:검증자B'].map((by) => ({ by, date: '2026-11-19', verdict: 'confirmed', seal: seals.facts[f.id] }));
      l.reviews = passRows(seals.lesson);
      l.status = 'published';
    });
    lessonTitle = t.read(ID).title;
    delete process.env.SHOW_DRAFTS;
    // Vercel 이 넣는 변수가 시험에 스며들지 않게 늘 값을 정해 준다 (빈 글은 없는 것과 같다)
    const quiet = { VERCEL_ENV: '', VERCEL_URL: '', VERCEL_BRANCH_URL: '', GOOGLE_SITE_VERIFICATION: '', NAVER_SITE_VERIFICATION: '' };
    pub = buildSite(path.join(OUT, 'public'), { ...quiet, CONTENT_DIR: t.dir, SITE_URL: ORIGIN, SITE_BASE: BASE });
    prod = buildSite(path.join(OUT, 'prod'), { ...quiet, CONTENT_DIR: t.dir, SITE_URL: ORIGIN, VERCEL_ENV: 'production', GOOGLE_SITE_VERIFICATION: 'g-token', NAVER_SITE_VERIFICATION: 'n-token' });
    drafts = buildSite(path.join(OUT, 'drafts'), { ...quiet, CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1' });
  } finally {
    delete process.env.SHOW_DRAFTS;
    delete process.env.CONTENT_DIR;
    t.cleanup();
  }
});

test('robots.txt: 공개 빌드는 로봇을 이름까지 불러 들이고 개인 화면만 막는다', () => {
  const txt = read(pub, 'robots.txt');
  const groups = txt.trim().split(/\n\n+/);
  const named = groups.find((g) => g.includes('User-agent: GPTBot'))!;
  for (const bot of CRAWLERS) assert.ok(named.split('\n').includes(`User-agent: ${bot}`), bot);
  // 이름을 밝힌 로봇은 `*` 의 규칙을 따로 읽지 않으므로 두 묶음 모두 같은 규칙을 가진다
  for (const g of [groups.find((x) => x.startsWith('User-agent: *'))!, named]) {
    assert.ok(g.split('\n').includes('Allow: /'));
    for (const p of PRIVATE_PATHS) assert.ok(g.split('\n').includes(`Disallow: ${p}`), p);
  }
  assert.ok(!/^Disallow: \/$/m.test(txt));
  assert.match(txt, new RegExp(`^Sitemap: ${ORIGIN}${BASE}/sitemap\\.xml$`, 'm'));
});

test('robots.txt: 미리 보기 빌드는 모두 막는다', () => {
  assert.equal(read(drafts, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
});

test('sitemap.xml: 검색에 내놓는 페이지만, 온전한 주소로, 모두 /로 끝난다', () => {
  const xml = read(pub, 'sitemap.xml');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, [...new Set(locs)]);
  for (const u of locs) {
    assert.ok(u.startsWith(`${ORIGIN}${BASE}/`) && u.endsWith('/'), u);
    const file = fileOf(pub, u);
    assert.ok(file, `${u} 에 해당하는 페이지가 없습니다`);
    assert.ok(!noindex(read(pub, file)), `${u} 는 noindex 입니다`);
  }
  const has = (r: string) => assert.ok(locs.includes(`${ORIGIN}${BASE}${r}`), r);
  for (const r of ['/', '/5-2/', '/5-2/1/', `/${ID}/`, '/map/', '/types/', '/updates/', '/status/', '/about/', '/licence/']) has(r);
  // 초안인 묶음, 인쇄·수업 화면·퀴즈·웹 활동, 내 자료함, 오류 제보는 없다
  assert.ok(!locs.some((u) => /\/(slides|worksheet|cards|coloring|papercraft|quiz|play|my|report|404)\//.test(u)));
  assert.ok(!locs.some((u) => u.includes('/02-03/') || u.includes('/04/') || u.includes('/05/')));
  // 만든 시각 같은 빌드마다 달라지는 값이 없다: 같은 내용이면 같은 글이다
  assert.ok(!/lastmod>\d{4}-\d\d-\d\dT/.test(xml));
});

test('sitemap.xml: 미리 보기 빌드는 비어 있다', () => {
  const xml = read(drafts, 'sitemap.xml');
  assert.ok(xml.includes('<urlset') && !xml.includes('<url>'));
});

test('llms.txt: 개요와 링크, 링크는 모두 이 빌드의 페이지로 이어진다', () => {
  const txt = read(pub, 'llms.txt');
  assert.ok(txt.startsWith(`# ${SITE.name}\n\n> `));
  for (const h of ['## 교과서 자료', '## 자료 종류', '## 소개·이용 조건']) assert.ok(txt.includes(h), h);
  assert.ok(txt.includes(SITE.licence.name) && txt.includes('교과서의 문장과 그림은 싣지 않고'));
  const links = [...txt.matchAll(/\]\((https?:[^)]+)\)/g)].map((m) => m[1]).filter((u) => u.startsWith(ORIGIN));
  assert.ok(links.length > 10);
  for (const u of links) assert.ok(fileOf(pub, u), `${u} 가 이 빌드에 없습니다`);
  // 첫 줄들이 모두 불러 읽을 수 있다
  assert.ok(!txt.includes('undefined') && !txt.includes('localhost'));
});

test('llms-full.txt: 공개된 차시의 성취기준, 학습 목표, 자료와 형식 줄', () => {
  const txt = read(pub, 'llms-full.txt');
  assert.ok(txt.startsWith(read(pub, 'llms.txt').trimEnd()));
  const section = txt.slice(txt.indexOf('## 공개한 차시'));
  assert.ok(section.includes(`### ${lessonTitle}`));
  assert.ok(section.includes(`${ORIGIN}${BASE}/${ID}/`));
  assert.ok(/성취기준: \d사\d\d-\d\d/.test(section) && section.includes('학습 목표: '));
  assert.ok(section.includes('5학년 2학기 1단원 1차시'));
  // 공개한 차시는 이것 하나뿐이다
  assert.equal([...section.matchAll(/^### /gm)].length, 1);
  for (const m of section.matchAll(/\]\((https?:[^)]+)\)/g)) if (m[1].startsWith(ORIGIN)) assert.ok(fileOf(pub, m[1]), m[1]);
  assert.match(section, /\[확인 퀴즈\]\([^)]+\/quiz\/\): 휴대폰·태블릿 · \d+문항/);
  assert.match(section, /\[수업 화면\]\([^)]+\/slides\/\): 화면 \d+장 · PPTX · 내려받기 \S+\/slides\.pptx/);
});

test('llms.txt, llms-full.txt: 미리 보기 빌드는 안내 한 줄만 싣는다', () => {
  for (const f of ['llms.txt', 'llms-full.txt']) {
    const txt = read(drafts, f);
    assert.ok(txt.includes('미리 보기입니다') && !txt.includes('##') && !txt.includes('http'), f);
  }
});

test('검색에 내놓는 페이지: canonical 은 그 페이지의 주소이고, 공유 정보가 모두 있다', () => {
  const pages = htmlFiles(pub).filter((f) => !noindex(read(pub, f)));
  assert.ok(pages.length >= 8);
  for (const f of pages) {
    const html = read(pub, f);
    const url = urlOf(f);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${f}: canonical`);
    assert.ok(html.includes(`<meta property="og:url" content="${url}">`), `${f}: og:url`);
    for (const k of ['og:title', 'og:description', 'og:type', 'og:site_name', 'og:image:alt']) assert.ok(html.includes(`<meta property="${k}"`), `${f}: ${k}`);
    assert.ok(html.includes('<meta property="og:locale" content="ko_KR">'));
    assert.ok(html.includes(`<meta property="og:image" content="${ORIGIN}${BASE}/og-default.png">`));
    assert.ok(html.includes('<meta property="og:image:width" content="1200">') && html.includes('<meta property="og:image:height" content="630">'));
    assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'));
    assert.ok(html.includes('<meta name="theme-color" content="#132c3d">') && html.includes('rel="icon"') && html.includes('rel="apple-touch-icon"'));
  }
  for (const f of ['favicon.svg', 'favicon-48.png', 'apple-touch-icon.png', 'og-default.png']) assert.ok(fs.statSync(path.join(pub, f)).size > 0, f);
});

test('검색에 내놓지 않는 페이지: canonical, 공유 정보, JSON-LD 가 없다', () => {
  const pages = htmlFiles(pub).filter((f) => noindex(read(pub, f)));
  // 404, 내 자료함, 수업 화면, 학습지, 퀴즈 …
  for (const p of ['404.html', 'my/index.html', `${ID}/slides/index.html`, `${ID}/worksheet/index.html`, `${ID}/quiz/index.html`]) assert.ok(pages.includes(p), `${p} 가 noindex 가 아닙니다`);
  for (const f of pages) {
    const html = read(pub, f);
    assert.ok(!html.includes('rel="canonical"') && !html.includes('property="og:') && !html.includes('twitter:card') && !html.includes('ld+json'), f);
    assert.ok(html.includes('<title>') && html.includes('<meta name="description"'), f);
  }
});

test('미리 보기 빌드: 어느 페이지에도 canonical, 공유 정보, JSON-LD 가 없고 모두 noindex 이다', () => {
  for (const f of htmlFiles(drafts)) {
    const html = read(drafts, f);
    assert.ok(noindex(html), f);
    assert.ok(!html.includes('rel="canonical"') && !html.includes('property="og:') && !html.includes('ld+json'), f);
  }
});

test('JSON-LD: 모든 덩어리가 읽히고 @context 가 있다. 쪽마다 맞는 종류가 있다', () => {
  let n = 0;
  for (const f of htmlFiles(pub)) {
    for (const b of ldBlocks(read(pub, f))) { n++; assert.equal(b['@context'], 'https://schema.org', f); assert.ok(b['@type'], f); }
  }
  assert.ok(n > 8);
  const types = (f: string) => ldBlocks(read(pub, f)).map((b) => b['@type']);
  assert.deepEqual(types('index.html'), ['WebSite', 'Person']);
  assert.ok(!types('index.html').includes('BreadcrumbList'));
  assert.deepEqual(types('5-2/index.html'), ['BreadcrumbList', 'CollectionPage']);
  assert.deepEqual(types('5-2/1/index.html'), ['BreadcrumbList', 'CollectionPage']);
  assert.deepEqual(types(`${ID}/index.html`), ['BreadcrumbList', 'LearningResource']);
  assert.deepEqual(types('types/index.html'), []);

  const home = ldBlocks(read(pub, 'index.html'));
  assert.equal(home[0].url, `${ORIGIN}${BASE}/`);
  assert.equal(home[0].inLanguage, 'ko');

  const unit = ldBlocks(read(pub, '5-2/1/index.html'))[1];
  assert.equal(unit.mainEntity['@type'], 'ItemList');
  assert.deepEqual(unit.mainEntity.itemListElement.map((i: { url: string }) => i.url), [`${ORIGIN}${BASE}/${ID}/`]);
  const sem = ldBlocks(read(pub, '5-2/index.html'))[1];
  assert.equal(sem.mainEntity.numberOfItems, sem.mainEntity.itemListElement.length);
  for (const i of sem.mainEntity.itemListElement) assert.ok(fileOf(pub, i.url), i.url);

  const [crumbs, lesson] = ldBlocks(read(pub, `${ID}/index.html`));
  assert.equal(crumbs.itemListElement.at(-1).item, `${ORIGIN}${BASE}/${ID}/`);
  assert.deepEqual(crumbs.itemListElement.map((i: { position: number }) => i.position), [1, 2, 3, 4]);
  assert.equal(lesson.name, lessonTitle);
  assert.equal(lesson.inLanguage, 'ko');
  assert.equal(lesson.isAccessibleForFree, true);
  assert.equal(lesson.license, SITE.licence.url);
  assert.equal(lesson.educationalLevel, '초등학교 5학년');
  assert.equal(lesson.url, `${ORIGIN}${BASE}/${ID}/`);
  assert.ok(lesson.educationalAlignment.length > 0 && lesson.educationalAlignment.every((a: { targetName: string }) => /^\d사\d\d-\d\d$/.test(a.targetName)));
  assert.ok(lesson.teaches.length > 0);
  assert.ok(lesson.hasPart.length >= 3);
  for (const p of lesson.hasPart) {
    assert.ok(p.name && p.url && p.encodingFormat, JSON.stringify(p));
    assert.ok(fileOf(pub, p.url) || p.url.includes('#'), p.url);
  }
  assert.ok(lesson.learningResourceType.includes('수업 화면') && lesson.learningResourceType.includes('확인 퀴즈'));
});

test('JSON-LD: 글 안의 </script> 는 \\u003c 로 바뀐다', async () => {
  const { jsonLdText } = await import('#lib/seo.ts');
  const text = jsonLdText({ name: '</script><script>alert(1)</script>' });
  assert.ok(!text.includes('<'));
  assert.equal(JSON.parse(text).name, '</script><script>alert(1)</script>');
});

test('방문 수 세기: VERCEL_ENV=production 일 때만, 인쇄 페이지를 뺀 화면에 달린다', () => {
  const tag = 'src="/_vercel/insights/script.js"';
  for (const f of htmlFiles(pub)) assert.ok(!read(pub, f).includes('_vercel') && !read(pub, f).includes('window.va'), `${f}: 운영이 아닌 빌드에 방문 수 세기가 있습니다`);
  for (const f of htmlFiles(drafts)) assert.ok(!read(drafts, f).includes('_vercel'), f);
  const stub = 'window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };';
  for (const f of ['index.html', 'licence/index.html', `${ID}/index.html`, `${ID}/slides/index.html`, `${ID}/quiz/index.html`]) {
    const html = read(prod, f);
    assert.ok(html.includes(stub) && html.includes(tag), `${f}: 방문 수 세기가 없습니다`);
    assert.ok(html.indexOf(stub) < html.indexOf(tag));
    assert.ok(/<script[^>]* defer[^>]*src="\/_vercel\/insights\/script\.js"|<script[^>]*src="\/_vercel\/insights\/script\.js"[^>]* defer/.test(html), f);
  }
  for (const f of htmlFiles(prod).filter((x) => /\/(worksheet|cards|coloring|papercraft)\/index\.html$/.test(x))) assert.ok(!read(prod, f).includes('_vercel'), `${f}: 인쇄 페이지에는 달지 않습니다`);
  assert.ok(htmlFiles(prod).some((f) => f.endsWith('/worksheet/index.html')));
  // 이용 조건에 알린다
  assert.ok(read(pub, 'licence/index.html').includes('쿠키를 쓰지 않고'));
});

test('소유 확인 메타 태그: 값을 준 것만, 첫 화면에만', () => {
  const home = read(prod, 'index.html');
  assert.ok(home.includes('<meta name="google-site-verification" content="g-token">') && home.includes('<meta name="naver-site-verification" content="n-token">'));
  for (const f of htmlFiles(prod).filter((x) => x !== 'index.html')) assert.ok(!read(prod, f).includes('site-verification'), f);
  for (const f of htmlFiles(pub)) assert.ok(!read(pub, f).includes('site-verification'), f);
});

test('사이트 주소: SITE_URL 이 먼저이고, Vercel 미리 보기 배포에서만 그 배포의 주소를 쓴다', () => {
  assert.equal(siteUrl({}), undefined);
  assert.equal(siteUrl({ SITE_URL: '' }), undefined);
  assert.equal(siteUrl({ SITE_URL: ORIGIN, VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'b.vercel.app' }), ORIGIN);
  assert.equal(siteUrl({ SITE_URL: '', VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'b.vercel.app', VERCEL_URL: 'd.vercel.app' }), 'https://b.vercel.app');
  assert.equal(siteUrl({ VERCEL_ENV: 'preview', VERCEL_URL: 'd.vercel.app' }), 'https://d.vercel.app');
  assert.equal(siteUrl({ VERCEL_ENV: 'production', VERCEL_URL: 'd.vercel.app' }), undefined);
  assert.equal(siteUrl({ VERCEL_URL: 'd.vercel.app' }), undefined);
});

test('vercel.json: 빌드 명령, 끝 슬래시, 캐시와 보안 머리글', () => {
  const v = JSON.parse(fs.readFileSync(path.join(c.ROOT, 'vercel.json'), 'utf8'));
  assert.equal(v.framework, 'astro');
  // 준비는 스크립트 하나에 있다 (Chromium 이 기대는 시스템 라이브러리까지). 빌드는 명세 검사를 먼저 돌린다 (R65)
  assert.equal(v.installCommand, 'bash scripts/vercel-install.sh');
  assert.ok(fs.existsSync(path.join(c.ROOT, 'scripts', 'vercel-install.sh')));
  assert.equal(v.buildCommand, 'npm run check && npm run build');
  assert.equal(v.outputDirectory, 'dist');
  assert.equal(v.trailingSlash, true);
  assert.ok(!('cleanUrls' in v));
  const header = (source: string) => Object.fromEntries((v.headers.find((h: { source: string }) => h.source === source)?.headers ?? []).map((h: { key: string; value: string }) => [h.key, h.value]));
  for (const s of ['/_astro/(.*)', '/_fonts/(.*)']) assert.match(header(s)['Cache-Control'], /max-age=31536000, immutable/);
  assert.equal(header('/(.*)')['X-Content-Type-Options'], 'nosniff');
  assert.equal(header('/(.*)')['Referrer-Policy'], 'strict-origin-when-cross-origin');
  for (const s of ['/llms.txt', '/llms-full.txt']) assert.equal(header(s)['Content-Type'], 'text/plain; charset=utf-8');
});
