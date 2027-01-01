// 학습지의 교사용 풀이 한 장 (printJobs() 의 part 가 teacher 인 학습지, docs/CONTRACT.md 3·7절).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as c from '#lib/content.ts';
import { printRows } from '#src/components/site/data.ts';
import { FIXTURES } from './helpers.ts';

process.env.CONTENT_DIR = FIXTURES;
process.env.SHOW_DRAFTS = '1';

const PAGE = path.join(c.ROOT, 'src', 'pages', '[semester]', '[unit]', '[bundle]', 'worksheet', 'teacher.astro');
const real = fs.existsSync;
/** 풀이를 찍는 페이지가 있는 것처럼, 없는 것처럼 보고 묻는다 */
function withPage<T>(t: import('node:test').TestContext, there: boolean, ask: (lesson: ReturnType<typeof c.loadLesson>) => T): T {
  const mock = t.mock.method(fs, 'existsSync', (p: fs.PathLike) => (p === PAGE ? there : real(p)));
  try { return ask(c.loadLesson('5-2/1/01')); } finally { mock.mock.restore(); }
}
const sheets = (t: import('node:test').TestContext, there: boolean) => withPage(t, there, (l) => c.printJobs(l).filter((j) => j.kind === 'worksheet'));

test('학습지에는 학생용 바로 뒤에 교사용 풀이 한 장이 붙는다', (t) => {
  const [student, teacher, ...more] = sheets(t, true);
  assert.deepEqual(more, []);
  assert.deepEqual([student.part, student.label, student.route, student.file], ['main', '학습지', '/5-2/1/01/worksheet/', '/files/5-2/1/01/worksheet.pdf']);
  assert.deepEqual(teacher, {
    kind: 'worksheet', part: 'teacher', pages: 1, title: student.title, label: '학습지 교사용',
    route: '/5-2/1/01/worksheet/teacher/', file: '/files/5-2/1/01/worksheet-teacher.pdf', download: '5-2_1단원_1차시_학습지_교사용.pdf',
    // 풀이는 학급에 한 부다. 아이에게 주는 학습지의 준비물과 양면 안내를 물려받지 않는다.
    print: { ...teacher.print, per: 'class', materials: [], sides: 'single' },
    draft: true,
  });
});

test('아이에게 나누어 줄 준비물에는 풀이가 들지 않는다', (t) => {
  const rows = withPage(t, true, (l) => printRows(l));
  assert.deepEqual([...rows.prepare, ...rows.more].map((r) => r.job.label), withPage(t, false, (l) => c.printJobs(l).map((j) => j.label)));
});

test('풀이를 찍는 페이지가 없으면 목록에도 없다. 없는 페이지를 PDF 로 찍으려다 빌드가 멈추지 않게 한다', (t) => {
  assert.deepEqual(sheets(t, false).map((j) => j.part), ['main']);
  assert.equal(c.printJobs(c.loadLesson('5-2/1/01')).some((j) => j.part === 'teacher'), fs.existsSync(PAGE));
});
