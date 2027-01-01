// 사이트의 그림 표지(favicon 의 PNG 판, 홈 화면 아이콘, 공유 그림)를 만든다. 결과는 public/ 에 저장소로 넣는다.
//
//   node scripts/brand-images.mjs
//
//   public/favicon.svg          손으로 그린 원본 (이 스크립트가 읽는다)
//   public/favicon-48.png       48px (검색 결과의 작은 그림)
//   public/apple-touch-icon.png 180px (홈 화면 아이콘. 모서리를 둥글리지 않고 꽉 채운다)
//   public/og-default.png       1200×630 공유 그림 (사이트 이름, 한 줄 소개, 색 상자 여섯)
//
// Pretendard ExtraBold 는 node_modules 의 것을 쓴다 (npm ci 뒤에 돈다). 사이트의 빌드에는 들어 있지 않고, 바꿀 때만 다시 돌려 PNG 를 저장소에 넣는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { SITE } from '../lib/site.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const font = path.join(root, 'node_modules', 'pretendard', 'dist', 'web', 'static', 'woff2', 'Pretendard-ExtraBold.woff2');
const fontMedium = path.join(root, 'node_modules', 'pretendard', 'dist', 'web', 'static', 'woff2', 'Pretendard-Medium.woff2');
const NAVY = '#132c3d', OFFWHITE = '#fbfaf6', GRAY = '#4a5a66';
const BOXES = ['#ffe38a', '#a8e6c1', '#a9d4ff', '#d3c4ff', '#ffc2d1', '#ffc999'];

const svg = fs.readFileSync(path.join(pub, 'favicon.svg'), 'utf8');
const mark = svg.replace(/<title>.*?<\/title>/s, '').replace(/ width="64" height="64"/, ' width="100%" height="100%"');

const page = (body, w, h) => `<!doctype html><meta charset="utf-8"><style>
  @font-face { font-family: P; font-weight: 800; src: url(${pathToFileURL(font).href}); }
  @font-face { font-family: P; font-weight: 500; src: url(${pathToFileURL(fontMedium).href}); }
  html, body { margin: 0; width: ${w}px; height: ${h}px; background: ${OFFWHITE}; font-family: P, sans-serif; }
</style>${body}`;

// 홈 화면 아이콘: 모서리 바깥을 남색으로 채운다
const touch = page(`<div style="width:180px;height:180px;background:${NAVY}">${mark}</div>`, 180, 180);
const small = page(`<div style="width:48px;height:48px">${mark}</div>`, 48, 48);
const og = page(`
  <div style="position:relative;width:1200px;height:630px;box-sizing:border-box;padding:72px 80px">
    <div style="position:absolute;right:80px;top:64px;width:132px;height:132px">${mark}</div>
    <h1 style="margin:0;font-size:96px;line-height:1.16;font-weight:800;color:${NAVY};letter-spacing:-0.02em">${SITE.nameLead}<br>${SITE.shortName}</h1>
    <p style="margin:28px 0 0;font-size:40px;font-weight:500;color:${GRAY}">${SITE.tagline}</p>
    <div style="position:absolute;left:80px;right:80px;bottom:72px;display:flex;gap:20px">
      ${BOXES.map((c) => `<div style="flex:1;height:96px;border-radius:26px;background:${c}"></div>`).join('')}
    </div>
  </div>`, 1200, 630);

const jobs = [
  { html: small, w: 48, h: 48, out: 'favicon-48.png' },
  { html: touch, w: 180, h: 180, out: 'apple-touch-icon.png' },
  { html: og, w: 1200, h: 630, out: 'og-default.png' },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  for (const j of jobs) {
    const file = path.join(tmp, j.out + '.html');
    fs.writeFileSync(file, j.html);
    const p = await browser.newPage({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: 1 });
    await p.goto(pathToFileURL(file).href);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(pub, j.out), type: 'png' });
    await p.close();
    console.log(`public/${j.out} (${j.w}×${j.h}, ${fs.statSync(path.join(pub, j.out)).size} bytes)`);
  }
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
