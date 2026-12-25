import { defineConfig } from 'astro/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRINT_FONTS, PRINT_FONT_DIR } from './src/components/print/fonts.ts';
import { siteUrl } from './lib/origin.ts';

// SITE_URL    : 배포 주소 (예: https://nalssam.github.io). QR 과 PPTX 에 박히는 주소가 여기에서 나온다. 하위 경로는 넣지 않는다.
// (Vercel 의 미리 보기 배포는 SITE_URL 이 없으면 그 배포의 주소를 쓴다: lib/origin.ts)
// SITE_BASE   : 하위 경로에 놓일 때 (예: /korean-elementary)
// SHOW_DRAFTS : 1 이면 초안도 싣는 미리 보기 빌드. 배포 워크플로는 쓰지 않는다.

// astro dev 는 명세를 고치며 보는 자리라서 늘 초안을 보여 준다. (끄려면 SHOW_DRAFTS=0 astro dev)
// 명령이 dev 일 때만이다. `astro build --mode dev` 나 `--outDir dev` 처럼 다른 자리에 'dev' 가 있어도 켜지지 않는다.
if (process.argv[2] === 'dev') process.env.SHOW_DRAFTS ??= '1';

const root = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg' };

// astro dev 에서만 도는 플러그인. 두 가지를 한다.
// ① 명세가 바뀌면 주소 목록을 다시 만들게 한다. ② /media/<id>/<파일> 을 content/<id>/media/ 에서, 곁자료의 /media/<id>/add/<파일> 을 content/<id>/add/media/ 에서 바로 내준다.
// 그래서 dev 는 그림을 복사해 둘 필요가 없다.
// 빌드에서는 astro build 뒤에 scripts/sync-media.mjs 가 이번 빌드에 실리는 차시의 그림만 dist/media/ 로 바로 복사한다 (public/ 은 쓰지 않는다).
// 초안의 그림이 어딘가에 남아 다음 공개 빌드에 섞이는 일이 없고, 같이 도는 시험들이 한 폴더를 두고 다투지 않는다 (docs/CONTRACT.md 10절).
const devMedia = {
  name: 'dev-media',
  configureServer(server) {
    const content = process.env.CONTENT_DIR ? path.resolve(root, process.env.CONTENT_DIR) : path.join(root, 'content');
    // 명세나 차시표(.yaml)를 더하거나 고치거나 지우면 Astro 가 붙들고 있는 getStaticPaths() 결과를 버리게 하고 열린 화면을 새로 읽는다.
    // (이것이 없으면 새로 만든 묶음과 방금 ready 로 바꾼 자료의 주소가 dev 를 다시 켤 때까지 404 로 남고, skip 으로 바꾼 자료의 주소는 빈 화면으로 남는다.)
    server.watcher.add(content);
    const refresh = (file) => {
      if (!file.startsWith(content + path.sep) || !file.endsWith('.yaml')) return;
      for (const env of Object.values(server.environments)) if (env.name !== 'client') env.hot.send('astro:content-changed', {});
      server.environments.client.hot.send({ type: 'full-reload', path: '*' });
    };
    for (const event of ['add', 'change', 'unlink']) server.watcher.on(event, refresh);
    server.middlewares.use((req, res, next) => {
      const base = (process.env.SITE_BASE ?? '').replace(/\/+$/, '');
      const url = decodeURIComponent((req.url ?? '').split('?')[0]);
      const m = /^\/media\/([0-9]-[0-9]\/[0-9]{1,2}\/[0-9]{2}(?:-[0-9]{2})?)\/(add\/)?([a-z0-9-]+\.(svg|png|jpg))$/.exec(url.startsWith(base) ? url.slice(base.length) : url);
      if (!m) return next();
      const file = path.join(content, m[1], m[2] ?? '', 'media', m[3]);
      if (!fs.existsSync(file)) return next();
      res.setHeader('Content-Type', TYPES[m[4]]);
      res.setHeader('Cache-Control', 'no-store');
      fs.createReadStream(file).pipe(res);
    });
  },
};

// 인쇄 페이지의 글꼴 (src/components/print/fonts.ts). 고정 굵기 Pretendard 의 온전한 woff2 몇 개를 /_fonts/pretendard/ 에서 내준다.
// 빌드: 인쇄 페이지(PrintLayout 의 @font-face 가 이 주소를 부르는 HTML)가 하나라도 있을 때만 dist 로 복사한다. 공개된 차시가 없는 빌드에는 글꼴 파일이 없다.
// dev: node_modules 에서 바로 내준다.
const FONT_SRC = path.join(root, 'node_modules', 'pretendard', 'dist', 'web', 'static', 'woff2');
const fontFile = (file) => (PRINT_FONTS.some((f) => f.file === file) ? path.join(FONT_SRC, file) : undefined);
const printFonts = {
  name: 'print-fonts',
  hooks: {
    'astro:server:setup'({ server }) {
      server.middlewares.use((req, res, next) => {
        const base = (process.env.SITE_BASE ?? '').replace(/\/+$/, '');
        const url = decodeURIComponent((req.url ?? '').split('?')[0]);
        const rel = url.startsWith(base) ? url.slice(base.length) : url;
        const file = rel.startsWith(`/${PRINT_FONT_DIR}/`) ? fontFile(rel.slice(PRINT_FONT_DIR.length + 2)) : undefined;
        if (!file) return next();
        res.setHeader('Content-Type', 'font/woff2');
        fs.createReadStream(file).pipe(res);
      });
    },
    'astro:build:done'({ dir }) {
      const out = fileURLToPath(dir);
      const wants = (fs.readdirSync(out, { recursive: true })).some((f) => String(f).endsWith('.html') && fs.readFileSync(path.join(out, String(f)), 'utf8').includes(`/${PRINT_FONT_DIR}/`));
      if (!wants) return;
      fs.mkdirSync(path.join(out, PRINT_FONT_DIR), { recursive: true });
      for (const { file } of PRINT_FONTS) fs.copyFileSync(path.join(FONT_SRC, file), path.join(out, PRINT_FONT_DIR, file));
    },
  },
};

// 빈 글(값을 넣지 않은 CI 변수)은 주지 않은 것으로 본다. lib/content.ts 의 absoluteUrl() 과 같은 규칙이다.
const site = siteUrl() || 'http://localhost:4321';
// Astro 는 주소 꼴이 아니면 "Invalid URL" 한 줄만 남기고 멈춘다. 무엇을 고칠지 알려 준다. (하위 경로가 든 SITE_URL 은 absoluteUrl() 이 막는다.)
if (!URL.canParse(site)) throw new Error(`SITE_URL 이 웹 주소가 아닙니다 (지금: ${site}). https:// 로 시작하는 배포 주소를 줍니다 (예: SITE_URL=https://nalssam.github.io)`);

// 주소 별칭은 package.json 의 "imports" (#lib/*, #schema/*, #src/*) 에만 둔다. Node 스크립트와 Astro 가 같은 주소를 쓴다.
export default defineConfig({
  site,
  base: process.env.SITE_BASE || '/',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [printFonts],
  // 화면 폭 규칙을 @media (width<=760px) 꼴로 줄이지 않는다. 그 꼴은 iPadOS·iOS 16.4 와 Chrome 104 부터 읽어, 옛 학교 태블릿에서는 규칙이 통째로 빠진다.
  // 그 꼴이 남으면 checks/outputs.mjs 가 빌드를 멈춘다.
  vite: { build: { cssTarget: ['safari15', 'ios15', 'chrome100'] }, plugins: [devMedia] },
});
