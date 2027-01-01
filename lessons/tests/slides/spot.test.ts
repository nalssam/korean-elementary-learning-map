// 표지·새 낱말·활동·마무리 장의 그림 (R68). 가장 긴 글과 꼴이 다른 그림으로 채워 웹 무대와 PPTX 를 함께 본다.
//  - 두 화면 크기에서 넘치거나 겹치지 않고, 그림 틀이 너무 작지 않다 (slideProblems)
//  - PPTX 도 만들어지고(넘치면 build_pptx.py 가 멈춘다), 그림이 장 안에 있고 원본 비율 그대로이며 글과 겹치지 않는다
//  - 두 곳의 그림이 같은 자리에 선다
//  - 그림을 적지 않은 장에는 그림이 없다
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright';
import YAML from 'yaml';
import { ROOT, loadLesson } from '#lib/content.ts';
import { stripCredit } from '#src/components/slides/copy.ts';
import { FIXTURES, noChromium, noPython } from '../contract/helpers.ts';
import { slideProblems } from './helpers.ts';
import { type StageSite, open, stageSite } from './stage-site.ts';
import { STRESS_ID, makeStress, spotSlides } from './stress.ts';

const OUT = path.join(ROOT, '.cache', 'tests', `slides-spot-${process.pid}`);
const PYTHON = process.env.PYTHON || 'python3';
const skip = noPython() || (await noChromium());
const FIRST = 7;
const spots = spotSlides();
let browser: Browser;
let site: StageSite;
let content = '';

before(async () => {
  if (skip) return;
  content = path.join(OUT, 'content');
  fs.cpSync(FIXTURES, content, { recursive: true });
  const file = path.join(content, ...STRESS_ID.split('/'), 'lesson.yaml');
  const raw = YAML.parse(fs.readFileSync(file, 'utf8'));
  makeStress(content, raw, spots);
  fs.writeFileSync(file, YAML.stringify(raw));
  browser = await (await import('playwright')).chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  site = await stageSite(path.join(OUT, 'site'), content);
});
after(async () => { await browser?.close(); await site?.close(); fs.rmSync(OUT, { recursive: true, force: true }); });

const count = (s: { media?: string | string[] }) => [s.media ?? []].flat().length;

/** 지금 장에 그려진 그림의 자리 (무대 1920 의 px): [왼쪽, 위, 오른쪽, 아래] */
const drawn = () => {
  const slide = document.querySelector<HTMLElement>('.slide:not([hidden])')!;
  const s = slide.getBoundingClientRect();
  const u = s.width / 1920;
  return [...slide.querySelectorAll<HTMLImageElement>('.media img')].map((img) => {
    const r = img.getBoundingClientRect();
    const k = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const [ox, oy] = getComputedStyle(img).objectPosition.split(' ').map((v) => Number.parseFloat(v) / 100);
    const x = r.left - s.left + (r.width - img.naturalWidth * k) * ox;
    const y = r.top - s.top + (r.height - img.naturalHeight * k) * oy;
    return [x, y, x + img.naturalWidth * k, y + img.naturalHeight * k].map((v) => v / u);
  });
};

const web: number[][][] = [];
test('웹 무대: 가장 긴 글에서도 넘치지 않고, 적은 그림이 모두 그려진다', { skip }, async () => {
  site.use();
  assert.ok(new Set(spots.map((s) => s.layout)).size === 4);
  const bad: string[] = [];
  for (const [width, height] of [[1024, 768], [1920, 1080]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    for (let i = 0; i < spots.length; i++) {
      await open(page, `${site.url}/${STRESS_ID}/slides/#${FIRST + i}`);
      const at = `${FIRST + i}번 장(${spots[i].layout}) ${width}×${height}`;
      for (const p of await page.evaluate(slideProblems)) bad.push(`${at}: ${p}`);
      const pics = await page.evaluate(drawn);
      if (pics.length !== count(spots[i])) bad.push(`${at}: 그림 ${count(spots[i])}장을 적었는데 ${pics.length}장입니다`);
      if (width === 1920) web[i] = pics;
    }
    await page.close();
  }
  assert.deepEqual(bad, []);
});

test('PPTX: 같은 그림이 같은 자리에 서고 글과 겹치지 않는다', { skip }, () => {
  const dist = path.join(OUT, 'pptx');
  const env: NodeJS.ProcessEnv = { ...process.env, CONTENT_DIR: content, SHOW_DRAFTS: '1' };
  delete env.SITE_URL; delete env.DIST_DIR;
  const r = spawnSync(process.execPath, [path.join(ROOT, 'generators', 'pptx', 'build.mjs'), '--out', dist, '--only', STRESS_ID], { cwd: ROOT, env, encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  type Slide = { texts: string[]; boxes: number[][]; pictures: { ratio_shape: number; ratio_image: number; inside: boolean; box: number[] }[] };
  const deck = JSON.parse(execFileSync(PYTHON, [path.join(ROOT, 'tests', 'slides', 'inspect_pptx.py'), path.join(dist, 'files', STRESS_ID, 'slides.pptx')], { encoding: 'utf8', maxBuffer: 64 << 20 })) as { slides: Slide[] };
  const bad: string[] = [];
  spots.forEach((spot, i) => {
    const at = `${FIRST + i}번 장(${spot.layout})`;
    const s = deck.slides[FIRST - 1 + i];
    if (s.pictures.length !== count(spot)) { bad.push(`${at}: 그림 ${s.pictures.length}장`); return; }
    s.pictures.forEach((p, n) => {
      if (!p.inside || Math.abs(p.ratio_shape / p.ratio_image - 1) > 0.01) bad.push(`${at}: 그림 ${n + 1}이 잘리거나 장 밖으로 나갑니다`);
      s.boxes.forEach(([a, b, c, d], t) => {
        const ox = Math.min(c, p.box[2]) - Math.max(a, p.box[0]);
        const oy = Math.min(d, p.box[3]) - Math.max(b, p.box[1]);
        if (ox > 2 && oy > 2) bad.push(`${at}: 그림 ${n + 1}과 글 "${s.texts[t].slice(0, 12)}" 이 겹칩니다`);
      });
      // 무대 2px = 1pt. 줄바꿈이 조금 달라 몇 줄 차이가 날 수 있으므로 가운데 자리만 견준다
      const w = web[i]?.[n];
      if (!w) return;
      const dx = Math.abs((w[0] + w[2]) / 2 - (p.box[0] + p.box[2]));
      const dy = Math.abs((w[1] + w[3]) / 2 - (p.box[1] + p.box[3]));
      if (dx > 90 || dy > 90) bad.push(`${at}: 그림 ${n + 1}의 자리가 웹과 다릅니다 (가로 ${dx.toFixed(0)}, 세로 ${dy.toFixed(0)}px)`);
    });
  });
  assert.deepEqual(bad, []);
});

test('그림을 적지 않은 표지·낱말·활동·마무리 장에는 그림이 없다', { skip }, async () => {
  site.use();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    let seen = 0;
    for (const id of ['5-2/1/01', '5-2/1/04', '5-2/1/05']) {
      for (const [i, s] of loadLesson(id).slides.entries()) {
        if (!['title', 'term', 'activity', 'closing'].includes(s.layout) || count(s as { media?: string[] })) continue;
        await open(page, `${site.url}/${id}/slides/#${i + 1}`);
        assert.equal((await page.evaluate(drawn)).length, 0, `${id} ${i + 1}번 장`);
        seen += 1;
      }
    }
    assert.ok(seen >= 3);
  } finally { await page.close(); }
});

test('그림 띠의 출처 표시: 모두 같으면 한 번, 다르면 왼쪽부터 차례로', () => {
  assert.equal(stripCredit(['그림: 가', '그림: 가']), '그림: 가');
  assert.equal(stripCredit(['사진: 가', '그림: 나']), '왼쪽부터 사진: 가 / 그림: 나');
});
