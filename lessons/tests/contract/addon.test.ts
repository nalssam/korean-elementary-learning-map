// 곁자료(content/<id>/add/<kind>.yaml)의 계약 시험: 겉과 고리(지문, 보임, 공개 조건, 가리키기, 민감도, 주소)를 본다.
// 몸의 형식은 종류마다의 담당이 정한다. 여기서 쓰는 가장 작은 몸은 addon-helpers.ts 의 BODY 에 있다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { z } from 'zod';
import * as c from '#lib/content.ts';
import { factBoxes, factIssues, sourceIssues } from '#lib/checks.ts';
import { ASSET_ROUTE, KIND_GROUP, KIND_ORDER } from '#lib/site.ts';
import { ADDON, ADDON_KINDS, SCENE_DIR, addonRefs, isPlay } from '#schema/addon.ts';
import type { Addon, AddonKind } from '#schema/addon.ts';
import { FactRef, MediaRef, PassageRef, QuizRef } from '#schema/common.ts';
import { NO_PLAY_BANNED } from '#schema/lesson.ts';
import { FACT, addonTools, make } from './addon-helpers.ts';
import type { Raw } from './addon-helpers.ts';
import { failsWith, tempContent } from './helpers.ts';

const ONE = '5-2/1/01', CARE = '5-2/1/02-03', NOPLAY = '5-2/1/04', REVIEW = '5-2/1/05';
const t = tempContent('addon');
const { put, edit: editAddon, publishLesson, publish: publishAddon } = addonTools(t);
after(() => t.cleanup());
beforeEach(() => { t.reset(); delete process.env.SHOW_DRAFTS; });

const sealOf = (key: string) => c.sealsOf(key).lesson;
const kindsIn = () => c.catalog().map((x) => x.key);

// ───────────── 지문 ─────────────
test('곁자료를 놓아도 차시의 지문은 그대로다 (시험용 명세 넷, 여섯 종류)', () => {
  const before = Object.fromEntries(c.lessonIds().map((id) => [id, c.sealsOf(id)]));
  for (const k of ADDON_KINDS) put(k === 'unit_test' ? REVIEW : ONE, k);
  for (const id of c.lessonIds()) t.touch(t.file(id));
  assert.deepEqual(Object.fromEntries(c.lessonIds().map((id) => [id, c.sealsOf(id)])), before);
  assert.deepEqual(c.orphanLessons(), []);
});

test('곁자료의 지문: 제 글·제 그림·빌린 것이 바뀌면 달라지고, 빌리지 않은 것이 바뀌면 그대로다', () => {
  put(ONE, 'test'); put(ONE, 'performance');
  const key = `${ONE}#test`;
  const first = sealOf(key);
  editAddon(ONE, 'test', (a) => { a.status = 'published'; a.reviews = [{ kind: 'voice', by: 'ai:x', date: '2026-11-20', result: 'pass', seal: first }]; });
  assert.equal(sealOf(key), first, '검수 기록과 status 는 지문에 들지 않는다');
  // 빌리지 않은 것
  t.edit(ONE, (l) => { l.tagline = '바뀐 소개'; l.quiz.items[0].explain = '바뀐 풀이'; l.facts[0].claim = '바뀐 첫 사실이다.'; });
  assert.equal(sealOf(key), first, 'q3 과 f2 만 빌렸으므로 그대로다');
  assert.notEqual(sealOf(`${ONE}#performance`), undefined);
  // 빌린 문항의 글
  t.edit(ONE, (l) => { l.quiz.items[2].explain = '1392년이 첫 해입니다.'; });
  const second = sealOf(key); assert.notEqual(second, first, '빌린 문항의 풀이');
  // 빌린 문항이 기대는 사실
  t.edit(ONE, (l) => { l.facts[1].claim = '시험용 연표의 첫 해는 1392년이라는 사실이다.'; });
  const third = sealOf(key); assert.notEqual(third, second, '빌린 문항의 사실');
  // 문항이 앞에 끼어들어 q3 이 다른 문항이 되면
  t.edit(ONE, (l) => { l.quiz.items.unshift({ ...l.quiz.items[0], q: '새 문항이다.' }); for (const b of l.worksheet.pages.flatMap((p: Raw) => p.blocks)) if (b.type === 'quiz') b.items = b.items.map((n: number) => n); });
  assert.notEqual(sealOf(key), third, 'q3 이 가리키는 문항이 바뀌었다');
});

test('빌린 그림의 파일 내용, 제 그림의 파일 내용, 민감도의 무게도 지문에 든다', () => {
  const mine = path.join(t.dir, ...ONE.split('/'), 'add', 'media', 'tower.svg');
  fs.mkdirSync(path.dirname(mine), { recursive: true });
  fs.writeFileSync(mine, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>'); t.touch(mine);
  put(ONE, 'performance', make(ONE, 'performance', (a) => {
    a.media = [{ id: 'tower', kind: 'diagram', file: 'media/tower.svg', alt: '돌탑 그림', credit: { holder: '시험용', licence: 'original' }, facts: ['f1'] }];
    a.body.media = 'tower';
  }));
  put(ONE, 'coloring');
  const own = sealOf(`${ONE}#performance`), lent = sealOf(`${ONE}#coloring`);
  fs.appendFileSync(mine, '<!-- 고침 -->'); t.touch(mine);
  assert.notEqual(sealOf(`${ONE}#performance`), own);
  assert.equal(sealOf(`${ONE}#coloring`), lent);
  const host = path.join(t.dir, ...ONE.split('/'), 'media', 'stone.svg');
  fs.appendFileSync(host, '<!-- 고침 -->'); t.touch(host);
  assert.notEqual(sealOf(`${ONE}#coloring`), lent);
  put(ONE, 'test'); const light = sealOf(`${ONE}#test`);
  t.edit(ONE, (l) => { l.sensitivity = { level: 'care' }; });
  assert.notEqual(sealOf(`${ONE}#test`), light, '차시가 무거워지면 점수·배점이 사라지므로 다시 본다');
  // 제 그림의 주소와 자리
  const { view } = c.loadAddon(ONE, 'performance');
  assert.equal(c.mediaRoute(view, 'tower'), `/media/${ONE}/add/tower.svg`);
  assert.equal(c.mediaFile(view, 'tower'), mine);
  assert.equal(c.mediaRoute(view, 'stone'), `/media/${ONE}/stone.svg`);
});

test('빌려 온 문항에 붙은 그림: 바뀌면 지문이 달라지고, 그 종류에 쓸 수 없는 그림이면 문항째 막힌다', () => {
  const picture = path.join(t.dir, ...ONE.split('/'), 'media', 'stone.svg');
  const redraw = () => { fs.appendFileSync(picture, '<!-- 고침 -->'); t.touch(picture); };
  // 그림이 붙은 문항(q1)을 빌린 것과, 그림이 없는 문항(q3)을 빌린 것
  put(ONE, 'test', make(ONE, 'test', (a) => { a.body.items[0].quiz = 'q1'; }));
  put(ONE, 'escape', make(ONE, 'escape', (a) => { a.body.rooms[0].media = undefined; a.body.rooms[0].locks = [{ quiz: 'q3' }]; }));
  const withPicture = sealOf(`${ONE}#test`), without = sealOf(`${ONE}#escape`);
  redraw();
  assert.notEqual(sealOf(`${ONE}#test`), withPicture, '문항의 그림을 고치면 그 문항을 빌린 자료도 다시 본다');
  assert.equal(sealOf(`${ONE}#escape`), without);

  // 문항이 더 앞 묶음의 그림을 쓰고 있어도 그 그림까지 따라간다. 그 묶음이 공개되어야 보인다.
  t.edit(CARE, (l) => { l.quiz.items[0].media = '01/stone'; });
  put(REVIEW, 'unit_test', make(REVIEW, 'unit_test', (a) => { a.body.items = [{ quiz: '02-03/q1' }]; }));
  const far = sealOf(`${REVIEW}#unit_test`);
  redraw();
  assert.notEqual(sealOf(`${REVIEW}#unit_test`), far);
  assert.deepEqual(c.loadAddon(REVIEW, 'unit_test').held.sort(), [ONE, CARE, REVIEW]);

  // 실제 사람이 나오는 그림: 퀴즈 문항과 평가지에는 되고, 놀이 자료에는 안 된다
  t.edit(ONE, (l) => {
    l.media.push({ ...l.media[0], id: 'person', person: true, credit: { ...l.media[0].credit, note: '초상 확인함' } });
    l.quiz.items[0].media = 'person';
  });
  assert.equal(c.loadAddon(ONE, 'test').addon.kind, 'test');
  put(ONE, 'escape');
  failsWith(() => c.loadAddon(ONE, 'escape'), 'body · rooms · 1번째 · locks · 1번째 · quiz: 실제 사람이 나오는 그림(person)은');
});

// ───────────── 보임과 공개 ─────────────
test('보임 규칙: 차시와 곁자료가 모두 공개된 것만 공개 빌드에 나온다', () => {
  put(ONE, 'test');
  assert.deepEqual(kindsIn(), [], '둘 다 초안');
  publishAddon(ONE, 'test');
  assert.deepEqual(kindsIn(), [], '곁자료만 공개: 붙들려 있고 오류는 아니다');
  assert.deepEqual(c.loadAddon(ONE, 'test').held, [ONE]);
  assert.equal(c.isPublic(c.loadAddon(ONE, 'test').view), false);
  publishLesson(ONE);
  assert.ok(kindsIn().includes(`${ONE}#test`), '둘 다 공개');
  assert.deepEqual(c.catalog().filter((x) => x.draft), []);
  editAddon(ONE, 'test', (a) => { a.status = 'draft'; });
  assert.ok(kindsIn().includes(`${ONE}#worksheet`) && !kindsIn().includes(`${ONE}#test`), '차시만 공개');
  process.env.SHOW_DRAFTS = '1';
  const row = c.catalog().find((x) => x.key === `${ONE}#test`)!;
  assert.equal(row.draft, true); assert.equal(c.catalog().find((x) => x.key === `${ONE}#worksheet`)!.draft, false);
  assert.equal(c.printJobs(c.loadLesson(ONE)).find((j) => j.kind === 'test')!.draft, true, 'PDF 의 초안 표시는 자료마다 다르다');
});

test('차시를 고치면: 빌리지 않은 곁자료는 그대로 살아나고, 빌린 곁자료는 멈춰 세운다', () => {
  put(ONE, 'test'); put(ONE, 'coloring');
  publishLesson(ONE); publishAddon(ONE, 'test'); publishAddon(ONE, 'coloring');
  assert.equal(kindsIn().filter((k) => /#(test|coloring)$/.test(k)).length, 2);
  // 컬러링이 빌린 f1 을 고친다. 고치는 동안(차시가 초안) 곁자료 때문에 멈추지 않는다
  t.edit(ONE, (l) => { l.facts[0].claim = '돌탑은 돌을 쌓아 만든다는 고친 사실이다.'; l.status = 'draft'; });
  assert.deepEqual(kindsIn(), []);
  assert.equal(c.reviewState(`${ONE}#test`).fact, 'pass');
  assert.equal(c.reviewState(`${ONE}#coloring`).fact, 'stale');
  publishLesson(ONE);
  assert.equal(c.isPublic(c.loadAddon(ONE, 'test').view), true, '다시 검수할 것이 없다');
  failsWith(() => c.loadAddon(ONE, 'coloring'), '사실 대조(fact)를 통과한 뒤에 내용이 바뀌었습니다', 'status 를 draft 로 되돌립니다');
  failsWith(() => c.catalog(), 'add/coloring.yaml');
});

test('공개 조건: 다섯 검수, 제 사실의 두 확인, 근거 구절. 남은 것은 열쇠로 물을 수 있다', () => {
  put(ONE, 'test'); publishLesson(ONE);
  const gaps = c.publishGaps(`${ONE}#test`);
  assert.equal(gaps.length, 6, gaps.join('\n'));
  assert.match(gaps.join('\n'), /사실 f101: 지금 문장을 확인한 이가 0명/);
  editAddon(ONE, 'test', (a) => { a.status = 'published'; });
  failsWith(() => c.visibleAddons(ONE), 'add/test.yaml', '사실 대조(fact) 기록이 없습니다', `npm run sign -- ${ONE}#test check`);
  publishAddon(ONE, 'test');
  assert.deepEqual(c.publishGaps(`${ONE}#test`), []);
  editAddon(ONE, 'test', (a) => { a.reviews = a.reviews.map((r: Raw) => (r.kind === 'owner' ? { ...r, by: 'ai:날쌤' } : r)); });
  failsWith(() => c.loadAddon(ONE, 'test'), '날쌤 승인(owner)은 사람이 적습니다');
});

test('앞 묶음을 가리키는 단원평가: 그 묶음까지 공개되어야 보인다', () => {
  put(REVIEW, 'unit_test');
  publishAddon(REVIEW, 'unit_test');
  assert.deepEqual(c.loadAddon(REVIEW, 'unit_test').held, [REVIEW, ONE]);
  const seal = sealOf(`${REVIEW}#unit_test`);
  t.edit(ONE, (l) => { l.quiz.items[2].explain = '고친 풀이 1392년'; });
  assert.notEqual(sealOf(`${REVIEW}#unit_test`), seal);
  put(ONE, 'unit_test');
  failsWith(() => c.loadAddon(ONE, 'unit_test'), '단원 정리(차시표의 role: review) 묶음에만');
});

// ───────────── 형식과 가리키기 ─────────────
test('가리키는 것이 없거나 겹치면 줄 번호와 함께 알린다', () => {
  const bad = (kind: AddonKind, change: (a: Raw) => void, ...text: string[]) => { put(ONE, kind, make(ONE, kind, change)); failsWith(() => c.loadAddon(ONE, kind), ...text); };
  bad('test', (a) => { a.body.items[0].quiz = 'q9'; }, '차시 퀴즈에 9번 문항이 없습니다');
  bad('test', (a) => { a.body.items[0].quiz = '04/q1'; }, '같은 단원에서 이 묶음보다 앞에 있는 묶음만');
  bad('test', (a) => { a.body.items[1].facts = ['f77']; }, '없는 사실 id 입니다: f77', '번째 줄');
  bad('test', (a) => { a.facts[0].id = 'f3'; }, 'f101 부터');
  bad('test', (a) => { a.kind = 'exam'; }, '파일 이름(test.yaml)과 같은 "test"');
  bad('test', (a) => { a.id = CARE; }, '파일이 놓인 폴더');
  bad('test', (a) => { a.grade = 5; }, '모르는 칸 이름입니다');
  bad('escape', (a) => { a.print = { per: 'group' }; }, '인쇄물이 없는 종류입니다');
  bad('coloring', (a) => { a.print = { per: 'student', sides: 'duplex' }; }, '한 쪽짜리 인쇄물입니다');
  bad('performance', (a) => { a.body.media = 'nothing'; }, '없는 그림 id 입니다: nothing');
  t.edit(ONE, (l) => { l.facts.push({ ...FACT('f101') }); });
  put(ONE, 'test'); failsWith(() => c.loadAddon(ONE, 'test'), '차시에 이미 있는 사실 id 입니다: f101');
});

test('민감도: 잇고, 무겁게만 하고, no_play 차시에는 놀이 자료가 없고, 점수는 none 에서만', () => {
  put(CARE, 'performance', make(CARE, 'performance', (a) => { a.body.media = undefined; a.body.facts = ['f1']; delete a.body.media; }));
  assert.equal(c.scored(c.loadAddon(CARE, 'performance').view), false);
  put(ONE, 'test', make(ONE, 'test', (a) => { a.sensitivity = { level: 'care' }; }));
  assert.equal(c.scored(c.loadAddon(ONE, 'test').view), false);
  assert.equal(c.scored(c.loadLesson(ONE)), true, '차시는 그대로다');
  for (const k of ['escape', 'world', 'coloring'] as const) { put(NOPLAY, k, make(NOPLAY, k)); failsWith(() => c.loadAddon(NOPLAY, k), 'no_play 인 차시에는 놀이 자료를 두지 않습니다'); }
  put(NOPLAY, 'performance', make(NOPLAY, 'performance', (a) => { delete a.body.media; a.body.facts = []; a.sensitivity = { level: 'care' }; }));
  failsWith(() => c.loadAddon(NOPLAY, 'performance'), '가볍게 적을 수 없습니다');
  // 피해를 담은 사실: 채점하는 문항과 놀이에서는 막고, 생각을 쓰는 과제에서는 care 일 때 받는다
  t.edit(ONE, (l) => { l.sensitivity = { level: 'care' }; l.facts.push({ id: 'f9', claim: '시험용 아픈 사실이다.', painful: true }); l.flow[0].facts = ['f1', 'f9']; });
  put(ONE, 'test', make(ONE, 'test', (a) => { a.body.items[1].facts = ['f9']; }));
  failsWith(() => c.loadAddon(ONE, 'test'), '피해를 담은 사실(f9)');
  put(ONE, 'world', make(ONE, 'world', (a) => { a.body.missions[0].facts = ['f9']; }));
  failsWith(() => c.loadAddon(ONE, 'world'), '피해를 담은 사실(f9)');
  put(ONE, 'performance', make(ONE, 'performance', (a) => { a.body.facts = ['f9']; }));
  assert.equal(c.loadAddon(ONE, 'performance').view.sensitivity.level, 'care');
  // 읽기 자료를 거쳐 닿는 것도 같다: 놀이는 막고 수행평가지는 받는다
  t.edit(ONE, (l) => { l.passages = [{ id: 'sad', title: '시험용 글', text: ['시험용 글이다.'], source: '시험용이다.', facts: ['f9'] }]; });
  put(ONE, 'escape', make(ONE, 'escape', (a) => { a.body.rooms[0].passage = 'sad'; }));
  failsWith(() => c.loadAddon(ONE, 'escape'), 'passage', '피해를 담은 사실(f9)');
  put(ONE, 'performance', make(ONE, 'performance', (a) => { a.body.facts = ['f1']; a.body.passage = 'sad'; }));
  assert.equal(c.loadAddon(ONE, 'performance').view.sensitivity.level, 'care');
});

test('한 종류는 한 곳에만 둔다. 읽히지 않고 빠지는 파일은 검사가 잡는다', () => {
  put(ONE, 'coloring');
  t.edit(ONE, (l) => { l.assets.coloring = { state: 'ready', title: '차시의 컬러링', media: 'stone', facts: ['f1'] }; });
  failsWith(() => c.loadAddon(ONE, 'coloring'), 'assets.coloring 가 이미 ready');
  t.reset();
  put(ONE, 'performance');
  const add = path.join(t.dir, ...ONE.split('/'), 'add');
  fs.mkdirSync(path.join(add, 'media'), { recursive: true });
  fs.writeFileSync(path.join(add, 'exam.yaml'), ''); fs.writeFileSync(path.join(add, 'test.yml'), ''); fs.writeFileSync(path.join(add, 'media', 'lost.svg'), '');
  fs.mkdirSync(path.join(t.dir, '5-2', '1', 'add'), { recursive: true }); fs.writeFileSync(path.join(t.dir, '5-2', '1', 'add', 'test.yaml'), '');
  assert.deepEqual(c.orphanAddons(), [`${ONE}/add/exam.yaml`, `${ONE}/add/media/lost.svg`, `${ONE}/add/test.yml`, '5-2/1/add/test.yaml']);
});

// ───────────── 목록과 주소 ─────────────
test('인쇄물의 벌: 학생용·짧은 판·교사용은 주소와 PDF 가 따로고, 자료 카드는 학생용 하나만 건다', () => {
  process.env.SHOW_DRAFTS = '1';
  put(REVIEW, 'unit_test'); put(ONE, 'performance'); put(ONE, 'test');
  const jobs = c.printJobs(c.loadLesson(REVIEW)).filter((j) => j.kind === 'unit_test');
  assert.deepEqual(jobs.map((j) => [j.part, j.label, j.route, j.file, j.download, j.pages, j.print.per]), [
    ['main', '단원평가지', '/5-2/1/05/unit-test/', '/files/5-2/1/05/unit_test.pdf', '5-2_1단원_단원평가지.pdf', 2, 'student'],
    ['short', '단원평가지 짧은 판', '/5-2/1/05/unit-test/short/', '/files/5-2/1/05/unit_test-short.pdf', '5-2_1단원_단원평가지_짧은판.pdf', 1, 'student'],
    ['teacher', '단원평가지 교사용', '/5-2/1/05/unit-test/teacher/', '/files/5-2/1/05/unit_test-teacher.pdf', '5-2_1단원_단원평가지_교사용.pdf', 1, 'class'],
  ]);
  const card = c.materialsOf(c.loadLesson(REVIEW)).find((x) => x.kind === 'unit_test')!;
  assert.deepEqual([card.route, card.file], ['/5-2/1/05/unit-test/', { route: '/files/5-2/1/05/unit_test.pdf', name: '5-2_1단원_단원평가지.pdf' }]);
  assert.deepEqual(c.printPaths('unit_test').map((p) => [p.props.id, p.params.part, p.props.part]), [[REVIEW, undefined, 'main'], [REVIEW, 'short', 'short'], [REVIEW, 'teacher', 'teacher']]);
  // 파일에 적은 양면은 아이에게 주는 벌의 것이다. 교사용에는 옮겨 가지 않는다.
  editAddon(ONE, 'performance', (a) => { a.print = { per: 'student', sides: 'duplex' }; });
  assert.deepEqual(c.printJobs(c.loadLesson(ONE)).filter((j) => j.kind === 'performance').map((j) => [j.part, j.print.sides]), [['main', 'duplex'], ['teacher', 'single']]);
  // 파일 이름이 겹치는 벌이 없다 (PDF 의 캐시도 파일 이름으로 나눈다)
  const files = c.visibleLessons().flatMap((l) => c.printJobs(l).map((j) => j.file));
  assert.equal(new Set(files).size, files.length);
});

test('장면 코드: 없으면 알리고, 바뀌면 지문이 달라지고, 다른 자료의 지문은 그대로다', () => {
  const file = path.join(c.ROOT, SCENE_DIR, 'arch-test-scene.ts');
  try {
    put(ONE, 'world', make(ONE, 'world', (a) => { a.body.scene = 'arch-test-scene'; })); put(ONE, 'escape');
    failsWith(() => c.loadAddon(ONE, 'world'), '장면 코드 파일이 없습니다 (src/play/scenes/arch-test-scene.ts)');
    fs.writeFileSync(file, 'export const hill = 1;\n');
    const before = [ONE, `${ONE}#world`, `${ONE}#escape`].map(sealOf);
    assert.deepEqual([c.moduleFiles(`${ONE}#world`), c.moduleFiles(`${ONE}#escape`), c.moduleFiles(ONE)], [[file], [], []]);
    fs.writeFileSync(file, 'export const hill = 2;\n'); t.touch(file);
    const after = [ONE, `${ONE}#world`, `${ONE}#escape`].map(sealOf);
    assert.deepEqual([after[0], after[2]], [before[0], before[2]]);
    assert.notEqual(after[1], before[1]);
  } finally { fs.rmSync(file, { force: true }); }
});

test('목록·주소·파일 이름·인쇄물', () => {
  process.env.SHOW_DRAFTS = '1';
  for (const k of ADDON_KINDS) put(k === 'unit_test' ? REVIEW : ONE, k);
  const lesson = c.loadLesson(ONE);
  assert.deepEqual(c.readyKinds(lesson), KIND_ORDER.filter((k) => ['slides', 'worksheet', 'quiz', 'web_activity', 'escape', 'world', 'cards', 'coloring', 'test', 'performance'].includes(k)));
  const rows = Object.fromEntries(c.materialsOf(lesson).map((r) => [r.kind, r]));
  assert.equal(rows.test.route, `/${ONE}/test/`);
  assert.equal(rows.test.file?.route, `/files/${ONE}/test.pdf`);
  assert.equal(rows.test.file?.name, '5-2_1단원_1차시_평가지.pdf');
  assert.equal(rows.test.format, 'PDF · A4 2쪽 · 2문항');
  assert.equal(rows.escape.format, '휴대폰·태블릿 · 방 1개'); assert.equal(rows.escape.file, undefined);
  assert.equal(rows.coloring.title, '시험용 coloring'); assert.equal(rows.coloring.format, 'PDF · A4 1쪽');
  const unit = c.materialsOf(c.loadLesson(REVIEW)).find((r) => r.kind === 'unit_test')!;
  assert.equal(unit.route, `/${REVIEW}/unit-test/`); assert.equal(unit.file?.name, '5-2_1단원_단원평가지.pdf');
  assert.deepEqual(c.lessonPaths('test').map((p) => p.props.id), [ONE]);
  assert.deepEqual(c.lessonPaths('unit_test').map((p) => p.props.id), [REVIEW]);
  // 컬러링 페이지는 어느 쪽에서 왔는지 몰라도 된다
  const view = c.loadMaterial(ONE, 'coloring');
  assert.equal(view.assets.coloring.state === 'ready' && view.assets.coloring.title, '시험용 coloring');
  assert.equal(c.printJobs(view).filter((j) => j.kind === 'coloring').length, 1);
  for (const k of ADDON_KINDS) assert.ok(k in ASSET_ROUTE && k in KIND_GROUP && (KIND_ORDER as readonly string[]).includes(k), k);
});

// ───────────── 글과 사실 대조 ─────────────
test('글 뽑기: 몸의 글이 하나도 빠지지 않고, 교사용 칸은 아이 글에 섞이지 않는다', () => {
  for (const k of ADDON_KINDS) {
    const id = k === 'unit_test' ? REVIEW : ONE;
    put(id, k);
    const a = c.loadAddon(id, k);
    const got = new Set([...c.childStrings(a), ...c.teacherStrings(a), ...c.recordStrings(a)].map((s) => s.path));
    const miss: string[] = [];
    const walk = (v: unknown, at: string, key: string) => {
      if (typeof v === 'string') { if (!got.has(at) && !['quiz', 'media', 'passage', 'type', 'room', 'facts'].includes(key)) miss.push(at); }
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`, key));
      else if (v && typeof v === 'object') for (const [x, y] of Object.entries(v)) walk(y, `${at}.${x}`, x);
    };
    walk(a.addon.body, 'body', '');
    assert.deepEqual(miss, [], k);
  }
  const a = c.loadAddon(ONE, 'test');
  assert.ok(!c.childStrings(a).some((s) => s.path === 'body.key') && c.teacherStrings(a).some((s) => s.path === 'body.key'));
});

test('사실 대조: 숫자는 가리킨 사실에 있어야 하고, 쓰지 않는 사실·그림을 알린다. 빌린 문항도 표에 나온다', () => {
  put(ONE, 'test', make(ONE, 'test', (a) => { a.facts.push(FACT('f102')); a.body.items[1].explain = '2015년에 만들었습니다.'; }));
  const a = c.loadAddon(ONE, 'test');
  const out = factIssues(a).join('\n');
  assert.match(out, /body\.items\[1\]: 숫자 "2015"/);
  assert.match(out, /사실 f102: 어디에서도 가리키지 않습니다/);
  assert.deepEqual(sourceIssues(a), []);
  const lent = factBoxes(a).find((b) => b.where === 'body.items[0] (차시 퀴즈 q3)');
  assert.deepEqual(lent?.refs, ['f2']);
});

// ───────────── 종류를 더하거나 바꾸는 사람이 지킬 것 ─────────────
test('놀이 자료의 목록은 no_play 차시에 만들지 않는 종류를 모두 덮는다', () => {
  for (const k of ADDON_KINDS) if ((NO_PLAY_BANNED as readonly string[]).includes(k)) assert.ok(isPlay(k), `${k} 가 schema/addon.ts 의 PLAY 에 없습니다`);
  // 아이가 QR 로 여는 곁자료도 모두 놀이 자료다
  for (const k of ADDON_KINDS) if (KIND_GROUP[k] === 'student') assert.ok(isPlay(k), `${k} 가 schema/addon.ts 의 PLAY 에 없습니다`);
});

test('무엇을 가리키는 꼴은 facts·media·quiz·passage 칸에만 쓴다 (다른 이름의 칸에 적으면 지문과 오류 검사가 모르고 지나간다)', () => {
  const SHAPES = new Map<unknown, string>([[FactRef, 'facts'], [MediaRef, 'media'], [QuizRef, 'quiz'], [PassageRef, 'passage']]);
  // 형식을 따라 내려가며, 가리키는 꼴이 제 이름이 아닌 칸에 쓰인 자리를 모은다
  const misplaced = (schema: unknown, key = '', at = 'body', out: string[] = []): string[] => {
    const want = SHAPES.get(schema);
    if (want !== undefined && want !== key) out.push(`${at}: ${want} 를 가리키는 꼴입니다. 칸 이름을 ${want} 로 합니다`);
    const def = (schema as { def?: Record<string, unknown> }).def ?? {};
    for (const [k, v] of Object.entries((def.shape as Record<string, unknown>) ?? {})) misplaced(v, k, `${at}.${k}`, out);
    for (const inner of [def.element, def.innerType, def.in, def.out, def.valueType, ...((def.options as unknown[]) ?? [])]) if (inner) misplaced(inner, key, at, out);
    return out;
  };
  // 이 시험이 정말로 잡는지: 배열·선택·갈래 안에 숨은 것까지
  assert.deepEqual(misplaced(z.strictObject({ media: MediaRef, rooms: z.array(z.strictObject({ picture: MediaRef.optional(), facts: z.array(FactRef).default([]) })) })), ['body.rooms.picture: media 를 가리키는 꼴입니다. 칸 이름을 media 로 합니다']);
  assert.deepEqual(misplaced(z.union([z.strictObject({ quiz: QuizRef }), z.strictObject({ next: QuizRef })])).length, 1);
  for (const k of ADDON_KINDS) assert.deepEqual(misplaced(ADDON[k].body), [], k);
});

test('가리키는 칸은 하나만 적어도, 여럿을 늘어놓아도 모인다', () => {
  const refs = addonRefs({ kind: 'test', media: [], body: { media: ['stone', '01/stone'], items: [{ quiz: 'q1' }, { answer: true, media: 'stone', facts: ['f1'] }], quiz: [{ facts: ['f2'] }] } } as unknown as Addon);
  assert.deepEqual(refs.map((r) => [r.path.join('.'), r.ref, r.to, r.graded]), [
    ['body.media.0', 'stone', 'media', false], ['body.media.1', '01/stone', 'media', false],
    ['body.items.0.quiz', 'q1', 'quiz', false],
    ['body.items.1.media', 'stone', 'media', true], ['body.items.1.facts.0', 'f1', 'facts', true],
    ['body.quiz.0.facts.0', 'f2', 'facts', false],
  ]);
});

// 평가지·수행평가지·단원평가지·방탈출·탐험 게임의 몸은 겉과 고리를 시험하려고 놓은 대역이다. 담당이 하나씩 진짜 몸으로 바꾼다.
// 마지막 담당이 todo 를 지운다. 기본 가지에는 대역을 하나도 남기지 않고 합친다.
test('schema/addon/ 에 대역이 남아 있지 않다', { todo: '종류마다의 담당이 몸을 바꿔 넣으면 이 표시를 지웁니다' }, () => {
  const dir = path.join(c.ROOT, 'schema', 'addon');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => fs.readFileSync(path.join(dir, f), 'utf8').includes('시제품의 대역')), []);
});
