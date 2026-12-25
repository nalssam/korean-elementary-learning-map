// 곁자료는 제 검수를 마쳐야 나온다: 공개된 차시에 초안 곁자료가 붙어 있어도 공개 사이트의 어디에도 나오지 않는다 (docs/CONTRACT.md 3·11절).
// 실제 사이트를 공개 빌드로 만들어 그림을 복사하고 PDF 와 미리보기 그림까지 찍은 뒤, 곁자료에만 있는 말을 dist 전체(파일 이름, html·json·xml·txt, PDF 의 글)에서 찾는다.
// 그다음 곁자료를 공개해 다시 빌드하고, 같은 방법으로 제자리에서 찾아지는지 본다. 찾는 방법이 틀려서 못 찾은 것이 아님을 보이려는 것이다.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as c from '#lib/content.ts';
import { FACT, addonTools, make } from '../contract/addon-helpers.ts';
import { buildSite, noChromium, tempContent } from '../contract/helpers.ts';
import { readPdf } from '../../checks/files.mjs';
import { runNode } from './helpers.ts';

const skip = await noChromium();
const ONE = '5-2/1/01';
const t = tempContent('addon-build');
const { put, publishLesson, publish } = addonTools(t);
const dist = path.join(path.dirname(t.dir), 'dist');
const env = { CONTENT_DIR: t.dir, SITE_URL: 'https://example.org' };
after(() => { t.cleanup(); fs.rmSync(path.dirname(dist), { recursive: true, force: true }); });

// 다른 데에는 없는 말. 곁자료의 이름, 살펴볼 것, 그림의 설명과 그린이와 파일 이름, 사실과 그 출처에 하나씩 심는다.
const MARKS = ['모래톱도안', '모래톱살피기', '모래톱설명', '모래톱그린이', '모래톱사실', '모래톱출처', 'moraetop'];
const COLORING = make(ONE, 'coloring', (a) => {
  a.title = '모래톱도안';
  a.facts = [{ ...FACT(), claim: '모래톱사실은 이 시험에만 있다.' }];
  a.facts[0].sources[0].name = '모래톱출처';
  a.media = [{ id: 'moraetop', kind: 'diagram', file: 'media/moraetop.svg', alt: '모래톱설명', credit: { holder: '모래톱그린이', licence: 'original' }, facts: ['f101'] }];
  a.body = { media: 'moraetop', look_for: ['모래톱살피기를 해 봅시다'], facts: ['f101'] };
});

/** 공개 빌드를 1~3단계까지 만든다 (PPTX 와 검색 색인은 만들지 않는다) */
function build(): void {
  fs.rmSync(dist, { recursive: true, force: true });
  buildSite(dist, env);
  for (const step of ['scripts/sync-media.mjs', 'scripts/render-pdf.mjs']) {
    const r = runNode(step, ['--out', dist], env);
    assert.equal(r.code, 0, `${step}\n${r.all}`);
  }
}
const files = () => (fs.readdirSync(dist, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(dist, f)).isFile()).map((f) => f.split(path.sep).join('/'));
/** 심어 둔 말이 이름이나 글에 있는 파일과 그 말 */
async function traces(): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const f of files()) {
    let text = f;
    if (/\.(html|json|xml|txt|svg|js|css)$/.test(f)) text += fs.readFileSync(path.join(dist, f), 'utf8');
    else if (f.endsWith('.pdf')) text += (await readPdf(fs.readFileSync(path.join(dist, f)))).text;
    const hit = [...MARKS, `${ONE}#coloring`, `${ONE}/coloring`].filter((m) => text.replace(/\s/g, '').includes(m));
    if (hit.length) out.set(f, hit);
  }
  return out;
}

test('공개된 차시의 초안 곁자료는 공개 사이트의 어디에도 없고, 공개하면 제자리에 나온다', { skip }, async () => {
  publishLesson(ONE);
  const svg = path.join(t.dir, ONE, 'add', 'media', 'moraetop.svg');
  fs.mkdirSync(path.dirname(svg), { recursive: true });
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300"><rect x="20" y="20" width="360" height="260" fill="#fff" stroke="#000"/></svg>\n');
  put(ONE, 'coloring', COLORING);

  build();
  assert.ok(fs.existsSync(path.join(dist, ONE, 'index.html')), '차시는 공개되어 있다');
  assert.deepEqual(Object.fromEntries(await traces()), {});
  assert.deepEqual(files().filter((f) => f.includes('coloring') && !f.startsWith('_astro/')), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dist, 'published.json'), 'utf8')), [ONE]);

  publish(ONE, 'coloring');
  build();
  const found = await traces();
  for (const f of [`${ONE}/index.html`, `${ONE}/coloring/index.html`, 'types/index.html', 'published.json', `files/${ONE}/coloring.pdf`, `media/${ONE}/add/moraetop.svg`]) {
    assert.ok(found.has(f), `${f} 에 없습니다:\n${[...found.keys()].join('\n')}`);
  }
  assert.ok(files().includes(`files/${ONE}/thumbs/coloring.jpg`));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dist, 'published.json'), 'utf8')), [ONE, `${ONE}#coloring`]);

  // 공개된 인쇄물을 실제 인쇄 페이지로 찍은 것이라, 산출물 검사가 바닥글의 주소와 판까지 본다. 여기에서 만들지 않은 PPTX 만 걸린다.
  const r = runNode('checks/outputs.mjs', ['--out', dist], env);
  const fails = r.out.split('\n').filter((l) => l.includes('고칠 것  '));
  assert.deepEqual(fails.map((l) => l.split(': ')[1]), ['PPTX 가 없습니다 (빌드 4단계 generators/pptx/build.mjs 가 만듭니다)'], r.all);
  const pdf = async (name: string) => (await readPdf(fs.readFileSync(path.join(dist, 'files', ONE, name)))).text.replace(/\s/g, '');
  for (const name of ['worksheet.pdf', 'coloring.pdf', 'cards.pdf']) assert.ok((await pdf(name)).includes('example.org/5-2/1/01/·2026.11.20.판'), name);
});
