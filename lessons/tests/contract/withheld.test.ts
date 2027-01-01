// 급히 내린 자료(content/withheld.yaml)와 검수하고 있는 초안 (lib/content.ts 3-3·7절, schema/withheld.ts, docs/CONTRACT.md 3·12절).
// 시험용 명세의 복사본에서 네 묶음을 모두 공개한 뒤, 한 줄을 적었을 때 무엇이 빠지고 무엇이 남는지 본다.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as c from '#lib/content.ts';
import { SITE } from '#lib/site.ts';
import { addonTools, make } from './addon-helpers.ts';
import { failsWith, tempContent } from './helpers.ts';

const t = tempContent('withheld');
const { put, publishLesson, publish } = addonTools(t);
after(() => { t.cleanup(); delete process.env.SHOW_DRAFTS; });

// 2~3차시는 1차시의 것을, 5차시는 1차시와 2~3차시의 것을 빌려 쓴다. 4차시는 아무것도 빌려 쓰지 않는다.
const [ONE, TWO, FOUR, FIVE] = ['5-2/1/01', '5-2/1/02-03', '5-2/1/04', '5-2/1/05'];
/** 차시표에는 있으나 명세가 없는 묶음 */
const BARE = c.allBundles().find((b) => !c.hasLesson(b.id))!.id;
const write = (text: string) => { fs.writeFileSync(c.withheldFile(), text); t.touch(c.withheldFile()); };
const line = (id: string, date = '2027-01-10') => `- id: "${id}"\n  date: "${date}"\n  reason: 그림의 이용 조건을 다시 확인한다\n`;
const asPublic = <T>(fn: () => T): T => { delete process.env.SHOW_DRAFTS; try { return fn(); } finally { process.env.SHOW_DRAFTS = '1'; } };
const visible = () => asPublic(() => c.visibleLessons().map((l) => l.id));

beforeEach(() => { t.reset(); process.env.SHOW_DRAFTS = '1'; });

test('실제 목록은 비어 있고, 파일이 없거나 설명만 있어도 빈 목록이다', () => {
  const dir = process.env.CONTENT_DIR;
  delete process.env.CONTENT_DIR;
  try {
    assert.ok(fs.existsSync(c.withheldFile()));
    assert.deepEqual(c.loadWithheld(), []);
  } finally { process.env.CONTENT_DIR = dir; }
  assert.ok(!fs.existsSync(c.withheldFile()));
  assert.deepEqual(c.loadWithheld(), []);
  write('# 설명만 있는 파일\n\n  # 들여 쓴 설명\n');
  assert.deepEqual(c.loadWithheld(), []);
  write(line(ONE));
  assert.deepEqual(c.loadWithheld(), [{ id: ONE, date: '2027-01-10', reason: '그림의 이용 조건을 다시 확인한다' }]);
  // 줄을 지우면 바로 빈 목록으로 돌아온다
  write('');
  assert.deepEqual(c.loadWithheld(), []);
});

test('열쇠를 잘못 적으면 줄 번호와 함께 멈춘다. 그대로 발행하면 내리려던 것이 남기 때문이다', () => {
  const fails = (text: string, ...say: string[]) => { write(text); failsWith(() => c.loadWithheld(), ...say); };
  fails(line(ONE) + line('5-2/9/01'), '4번째 줄 · 2번째 · id: 차시표(registry.yaml)에 없는 묶음 id 입니다: 5-2/9/01');
  fails(line(BARE), `1번째 줄 · 1번째 · id: 명세가 없는 묶음입니다: ${BARE}`, '내린 자료의 명세는 지우지 않습니다');
  fails(line(`${ONE}#worksheet`), 'worksheet');
  fails(line(`${ONE}#coloring`), `없는 곁자료입니다: ${ONE}#coloring`);
  fails(line(ONE) + line(ONE, '2027-01-11'), `4번째 줄 · 2번째 · id: 같은 자료를 두 번 적었습니다: ${ONE}. 한 줄만 남깁니다`);
  fails(line(ONE, '2027-02-30'), 'date: 달력에 없는 날짜입니다');
  fails(`- id: "${ONE}"\n  date: "2027-01-10"\n`, 'reason');
  fails(`${line(ONE)}  who: 아무개\n`, '모르는 칸 이름입니다: who');
  fails(`id: "${ONE}"\n`, '내린 자료는 "- id: …" 로 시작하는 목록으로 적습니다');
});

test('까닭에는 신고한 이의 전자우편 주소나 전화번호를 적지 못한다', () => {
  const reason = (text: string) => `- id: "${ONE}"\n  date: "2027-01-10"\n  reason: "${text}"\n`;
  for (const text of ['someone@example.org 이 알려 왔다', '연락처 010-1234-5678', '전화 02 123 4567 로 연락']) {
    write(reason(text));
    failsWith(() => c.loadWithheld(), 'reason: 전자우편 주소나 전화번호를 적지 않습니다');
  }
  // 날짜와 이용 조건의 번호, 묶음의 id 는 막지 않는다
  for (const text of ['2027-01-10 에 받은 신고', 'CC BY-NC-SA 4.0 과 맞지 않는 그림', '5-2/1/02-03 의 지도와 같은 까닭']) {
    write(reason(text));
    assert.equal(c.loadWithheld().length, 1, text);
  }
});

test('묶음을 내리면 공개 사이트의 어디에도 나오지 않고, 줄을 지우면 검수 기록 그대로 돌아온다', () => {
  for (const id of [ONE, TWO, FOUR, FIVE]) publishLesson(id);
  put(FOUR, 'test'); publish(FOUR, 'test');
  assert.deepEqual(visible(), [ONE, TWO, FOUR, FIVE]);
  const seals = c.sealsOf(FOUR);
  const before = asPublic(() => ({ cards: c.catalog().length, progress: c.semesterProgress('5-2'), news: c.visibleUpdates().length }));

  write(line(FOUR));
  assert.deepEqual(visible(), [ONE, TWO, FIVE]);
  const lesson = c.loadLesson(FOUR);
  assert.equal(lesson.status, 'published');
  assert.equal(c.isPublic(lesson), false);
  assert.deepEqual(c.sealsOf(FOUR), seals);
  asPublic(() => {
    assert.ok(!c.catalog().some((x) => x.lessonId === FOUR));
    assert.ok(c.catalog().length < before.cards);
    assert.ok(!c.lessonPaths().some((p) => p.props.id === FOUR));
    assert.ok(!c.printPaths('test').some((p) => p.props.id === FOUR));
    assert.deepEqual(c.visibleAddons(FOUR), []);
    const now = c.semesterProgress('5-2');
    assert.deepEqual([now.published, now.planned], [before.progress.published - 1, before.progress.planned + 1]);
    // 내린 묶음을 가리키는 소식도 숨는다
    assert.ok(c.visibleUpdates().length < before.news);
    assert.ok(!JSON.stringify(c.visibleUpdates()).includes(FOUR));
  });
  // 미리 보기에는 초안 표시와 함께 남아, 고치면서 볼 수 있다
  assert.ok(c.visibleLessons().some((l) => l.id === FOUR));
  assert.equal(c.sheetFooter(lesson), SITE.draftNotice);
  assert.equal(c.footerNotice(lesson), SITE.draftNotice);
  assert.equal(c.editionLabel(lesson), undefined);
  assert.ok(c.printJobs(lesson).every((j) => j.draft && !/\d{4}-\d\d-\d\d/.test(j.download)));

  write('');
  assert.deepEqual(visible(), [ONE, TWO, FOUR, FIVE]);
});

test('내린 묶음의 그림과 카드와 문항을 빌려 쓰는 자료도 함께 내려간다', () => {
  for (const id of [ONE, TWO, FOUR, FIVE]) publishLesson(id);
  put(FOUR, 'test', make(FOUR, 'test', (a) => { a.body.items[0] = { quiz: '01/q3' }; })); publish(FOUR, 'test');
  put(FOUR, 'performance', make(FOUR, 'performance', (a) => { a.body.media = '01/stone'; a.body.facts = []; })); publish(FOUR, 'performance');
  write(line(TWO));
  assert.deepEqual(visible(), [ONE, FOUR]);
  assert.equal(c.withheldBy(TWO)?.id, TWO);
  assert.equal(c.withheldBy(FIVE)?.id, TWO);
  assert.equal(c.withheldBy(ONE), undefined);
  assert.deepEqual(asPublic(() => c.visibleAddons(FOUR).map((a) => a.kind)), ['test', 'performance']);
  // 4차시는 아무것도 빌려 쓰지 않지만, 4차시의 평가지는 1차시의 문항을, 수행평가지는 1차시의 그림을 쓴다
  write(line(ONE));
  assert.deepEqual(visible(), [FOUR]);
  assert.equal(c.withheldBy(FOUR), undefined);
  assert.deepEqual(['test', 'performance'].map((k) => c.withheldBy(`${FOUR}#${k}`)?.id), [ONE, ONE]);
  assert.deepEqual(asPublic(() => c.visibleAddons(FOUR)), []);
  // 다른 목록으로도 물을 수 있다 (npm run check 가 기준 가지의 목록으로 묻는다)
  assert.equal(c.withheldBy(FIVE, []), undefined);
  assert.equal(c.withheldBy(FIVE, [{ id: TWO, date: '2027-01-02', reason: '시험' }])?.date, '2027-01-02');
});

test('곁자료 하나만 내릴 수 있다', () => {
  publishLesson(ONE);
  put(ONE, 'coloring'); publish(ONE, 'coloring');
  put(ONE, 'escape'); publish(ONE, 'escape');
  put(ONE, 'test'); publish(ONE, 'test');
  write(line(`${ONE}#coloring`));
  assert.deepEqual(visible(), [ONE]);
  assert.deepEqual(asPublic(() => c.visibleAddons(ONE).map((a) => a.kind).sort()), ['escape', 'test']);
  assert.equal(c.isPublic(c.loadAddon(ONE, 'coloring').view), false);
  assert.deepEqual(asPublic(() => c.withheldRoutes()), [{ route: '/5-2/1/01/coloring/', date: '2027-01-10' }]);
  // 벌이 여럿인 평가지는 벌마다의 주소에
  write(line(`${ONE}#test`));
  assert.deepEqual(asPublic(() => c.withheldRoutes().map((r) => r.route)), ['/5-2/1/01/test/', '/5-2/1/01/test/teacher/']);
});

test('내린 자료의 주소마다 안내가 놓일 자리와 내린 날을 준다', () => {
  for (const id of [ONE, TWO, FOUR, FIVE]) publishLesson(id);
  write(line(TWO));
  const routes = asPublic(() => c.withheldRoutes());
  const of = (id: string) => routes.filter((r) => r.route.startsWith(`/${id}/`)).map((r) => r.route);
  // 자료실과 모든 자료의 주소. 지금 명세에서 뺀 자료의 주소도 종이에 있을 수 있다.
  for (const sub of ['', 'slides/', 'worksheet/', 'quiz/', 'play/', 'cards/', 'coloring/', 'papercraft/']) assert.ok(of(TWO).includes(`/${TWO}/${sub}`), sub);
  assert.ok(of(FIVE).includes(`/${FIVE}/quiz/`));
  assert.deepEqual([...of(ONE), ...of(FOUR)], []);
  assert.deepEqual([...new Set(routes.map((r) => r.date))], ['2027-01-10']);
  assert.equal(new Set(routes.map((r) => r.route)).size, routes.length);
  // 미리 보기에는 그 자료가 그대로 실리므로 안내를 놓지 않는다
  assert.deepEqual(c.withheldRoutes(), []);
});

test('고치느라 draft 로 되돌려도 안내는 남고, 공개한 적이 없는 초안에는 안내가 없다', () => {
  publishLesson(ONE);
  t.edit(ONE, (l) => { l.status = 'draft'; l.tagline = '고치는 중인 소개'; });
  write(line(ONE) + line(FOUR));
  const routes = asPublic(() => c.withheldRoutes().map((r) => r.route));
  assert.ok(routes.includes(`/${ONE}/`));
  assert.ok(!routes.some((r) => r.startsWith(`/${FOUR}/`)));
  // 1차시를 빌려 쓰지만 공개한 적이 없는 5차시에도 없다
  assert.ok(!routes.some((r) => r.startsWith(`/${FIVE}/`)));
});

test('검수하고 있는 초안을 가려낸다 (제작 현황의 검수 중)', () => {
  const reviewing = () => [ONE, TWO, FOUR, FIVE, BARE].filter((id) => c.inReview(id));
  // 기록이 없는 초안도, 명세가 없는 묶음도 아니다
  assert.deepEqual(reviewing(), []);
  // 기록 하나가 있으면 든다. 고칠 것이 남은 기록과, 내용이 바뀌어 낡은 기록도 검수하고 있다는 뜻이다.
  t.edit(TWO, (l) => { l.reviews = [{ kind: 'voice', by: 'ai:다듬기', date: '2026-11-20', result: 'fix' }]; });
  assert.deepEqual(reviewing(), [TWO]);
  publishLesson(ONE);
  assert.deepEqual(reviewing(), [TWO]);
  // 공개 빌드에서도 같은 답이다. 그때 초안은 visibleLessons() 에 없다.
  assert.deepEqual(asPublic(reviewing), [TWO]);
  // 급히 내린 묶음은 다시 검수하는 중이다
  write(line(ONE));
  assert.deepEqual(asPublic(reviewing), [ONE, TWO]);
});
