// 곁자료를 도구가 알아보는가: npm run new·check·factsheet·sign·check:originality, --base, 올리기 전 검사의 대상 고르기, 그림 복사, 배포 요약.
// (사이트를 빌드해 보는 시험은 addon-build.test.ts 에 있다)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import * as c from '#lib/content.ts';
import { ADDON_KINDS, SCENE_DIR } from '#schema/addon.ts';
import { summary } from '../../checks/deploy-summary.mjs';
import { strayMaterials } from '../../checks/outputs.mjs';
import { targetsOf } from '../../checks/pre-push.mjs';
import { specFiles } from '../../scripts/migrate/lib.mjs';
import { FACT, addonTools } from '../contract/addon-helpers.ts';
import type { Raw } from '../contract/addon-helpers.ts';
import { tempContent } from '../contract/helpers.ts';
import { runNode, scratch } from './helpers.ts';

const ONE = '5-2/1/01', TWO = '5-2/1/02-03', REVIEW = '5-2/1/05';
const t = tempContent('addon-repo');
const { file, put: write, publishLesson, publish } = addonTools(t);
const dist = path.join(path.dirname(t.dir), 'dist');
after(() => t.cleanup());
const node = (script: string, args: string[] = [], env: Record<string, string> = {}) => runNode(script, args, { CONTENT_DIR: t.dir, ...env });

// 제 사실과 제 그림이 있는 방탈출
const SPEC = (): Raw => ({ schema_version: 1, id: ONE, kind: 'escape', title: '시험용 방탈출', status: 'draft', facts: [FACT()],
  media: [{ id: 'tower', kind: 'diagram', file: 'media/tower.svg', alt: '돌탑 그림', credit: { holder: '시험용 그린이', licence: 'original' }, facts: ['f101'] }],
  body: { rooms: [{ room: 'one', story: '돌탑 앞에 섰습니다.', media: 'tower', facts: ['f101'], locks: [{ quiz: 'q1' }, { type: 'ox', q: '돌탑은 물로 만든다.', answer: false, explain: '돌로 만듭니다.', facts: ['f101'] }] }] } });
const svg = path.join(t.dir, '5-2/1/01/add/media/tower.svg');
/** 시험용 명세 넷과 방탈출 하나로 되돌린다 */
function setup() {
  t.reset();
  fs.mkdirSync(path.dirname(svg), { recursive: true });
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300"><rect width="400" height="300" fill="#fff"/></svg>\n');
  write(ONE, 'escape', SPEC());
}
setup();
function publishBoth() {
  publishLesson(ONE);
  write(ONE, 'escape', SPEC());
  publish(ONE, 'escape');
}

test('npm run check 가 곁자료를 읽고, 고칠 곳이 있으면 멈춘다', () => {
  const ok = node('checks/run.mjs');
  assert.equal(ok.code, 0, ok.all);
  assert.match(ok.out, /5-2\/1\/01#escape  시험용 방탈출  \(초안\)/);
  assert.match(ok.out, /명세 4개 · 곁자료 1개 · 고칠 것 0건/);
  const raw = SPEC(); raw.body.rooms[0].locks[1].explain = '2015년에 만들었습니다.'; write(ONE, 'escape', raw);
  const bad = node('checks/run.mjs', ['--only', `${ONE}#escape`]);
  assert.equal(bad.code, 1, bad.all);
  assert.match(bad.out, /번째 줄 · body · rooms · 1번째 · locks · 2번째: 숫자 "2015"/);
  write(ONE, 'escape', { ...SPEC(), body: { rooms: [{ room: 'one', story: '돌탑', media: 'tower', facts: ['f101'], locks: [{ quiz: 'q9' }] }] } });
  assert.match(node('checks/run.mjs').out, /차시 퀴즈에 9번 문항이 없습니다/);
  fs.writeFileSync(path.join(t.dir, '5-2/1/01/add/exam.yaml'), '');
  assert.match(node('checks/run.mjs').out, /5-2\/1\/01\/add\/exam\.yaml: 읽히지 않는 파일입니다/);
  fs.rmSync(path.join(t.dir, '5-2/1/01/add/exam.yaml'));
  write(ONE, 'escape', SPEC());
});

test('장면 코드: 글을 두면 막고, 바뀌면 그 코드를 쓰는 곁자료를 베끼기 검사에 넘긴다', () => {
  const scene = path.join(c.ROOT, SCENE_DIR, 'arch-repo-scene.ts');
  try {
    fs.writeFileSync(scene, "// 주석의 한글은 괜찮다\nexport const name = 'cap'; /* 이것도 */\n");
    write(ONE, 'world', { schema_version: 1, id: ONE, kind: 'world', title: '시험용 탐험', status: 'draft', body: { scene: 'arch-repo-scene', missions: [{ say: '돌을 찾아봅시다', facts: ['f1'] }] } });
    const ok = node('checks/run.mjs', ['--only', `${ONE}#world`]);
    assert.equal(ok.code, 0, ok.all);
    assert.deepEqual(targetsOf([`${SCENE_DIR}/arch-repo-scene.ts`], ''), { ids: [`${ONE}#world`], registry: false });
    fs.writeFileSync(scene, "export const say = '돌을 옮겨요';\nexport const hid = '\\ub3cc';\n");
    assert.match(node('checks/run.mjs', ['--only', `${ONE}#world`]).out, /장면 코드에 글이 있습니다 \('돌을 옮겨요', '돌'\)/);
  } finally { fs.rmSync(file(ONE, 'world'), { force: true }); fs.rmSync(scene, { force: true }); }
});

test('올리기 전 검사: 바뀐 곁자료와 곁자료의 그림을 베끼기 검사에 넘긴다', () => {
  const rel = path.relative(c.ROOT, t.dir).split(path.sep).join('/');
  assert.deepEqual(targetsOf([`${rel}/${ONE}/add/escape.yaml`, `${rel}/${TWO}/lesson.yaml`, 'README.md'], ''), { ids: [`${ONE}#escape`, TWO], registry: false });
  assert.deepEqual(targetsOf([`${rel}/${ONE}/add/media/tower.svg`], ''), { ids: [`${ONE}#escape`], registry: false });
  assert.deepEqual(targetsOf([`${rel}/${ONE}/add/exam.yaml`], ''), { ids: [], registry: false });
  // 전개도 모듈이 바뀌면 그 모듈을 쓰는 차시 (지금 시험에는 이 갈래를 보는 것이 없다)
  assert.deepEqual(targetsOf(['generators/papercraft/modules/dolmen-table.ts'], ''), { ids: [TWO], registry: false });
});

test('그림 복사: 공개 빌드에는 공개된 곁자료의 그림만 간다', () => {
  const has = () => ['stone.svg', 'add/tower.svg'].map((f) => fs.existsSync(path.join(dist, 'media', ONE, f)));
  fs.mkdirSync(dist, { recursive: true });
  const copy = (env = {}) => { const r = node('scripts/sync-media.mjs', ['--out', dist], env); assert.equal(r.code, 0, r.all); return has(); };
  assert.deepEqual(copy(), [false, false], '둘 다 초안');
  assert.deepEqual(copy({ SHOW_DRAFTS: '1' }), [true, true], '미리 보기');
  publishLesson(ONE);
  assert.deepEqual(copy(), [true, false], '차시만 공개');
  publishBoth();
  assert.deepEqual(copy(), [true, true], '둘 다 공개');
});

test('산출물 검사: 공개된 차시의 폴더에 초안 곁자료의 페이지·PDF·그림이 남으면 짚는다', () => {
  publishBoth();
  const out = path.join(dist, 'stray');
  for (const f of ['5-2/1/01/escape/index.html', '5-2/1/01/worksheet/index.html', 'files/5-2/1/01/worksheet.pdf', 'files/5-2/1/01/test-teacher.pdf', 'media/5-2/1/01/add/tower.svg']) {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.writeFileSync(path.join(out, f), '');
  }
  const stray = () => { const found: string[] = []; strayMaterials(out, c.loadLesson(ONE), { fail: (where: string) => found.push(where.split('/stray/')[1]) }); return found.sort(); };
  assert.deepEqual(stray(), ['files/5-2/1/01/test-teacher.pdf'], '둘 다 공개: 없는 평가지의 PDF 만');
  write(ONE, 'escape', SPEC());
  assert.deepEqual(stray(), ['5-2/1/01/escape', 'files/5-2/1/01/test-teacher.pdf', 'media/5-2/1/01/add/tower.svg'], '곁자료만 초안');
});

test('배포 요약은 곁자료의 열쇠를 읽고 묶음과 따로 센다 (지금 사이트가 더 새것이어도)', () => {
  const md = summary([ONE, `${ONE}#test`, `${ONE}#nova`], [ONE, TWO, `${ONE}#escape`]);
  assert.match(md, /### 사이트에서 빠지는 곁자료 2개\n[\s\S]*`5-2\/1\/01#test` 5학년 2학기 1단원 1차시 평가지\n- `5-2\/1\/01#nova`/);
  assert.match(md, /### 새로 공개되는 묶음 1개 · 곁자료 1개\n[\s\S]*1차시 방탈출/);
  assert.match(md, /공개된 묶음은 모두 2개입니다 \(그대로인 것 1개\)\. 곁자료는 모두 1개입니다 \(그대로인 것 0개\)\./);
});

test('new: 그 차시의 add/ 에 본보기를 놓고, 놓을 수 없는 때는 까닭을 말하고 아무것도 쓰지 않는다', () => {
  setup();
  const files = () => (fs.readdirSync(t.dir, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(t.dir, f)).isFile()).sort();
  const before = files();
  const cases: [string[], RegExp][] = [
    [['5-2/2/01', 'coloring'], /^5-2\/2\/01 에 차시 명세가 아직 없습니다\. 곁자료는 차시에 붙습니다\. 먼저 npm run new -- 5-2\/2\/01/],
    [[ONE, 'escape'], /add\/escape\.yaml 가 이미 있습니다\. 덮어쓰지 않습니다/],
    [[ONE, 'unit_test'], /단원평가지는 단원 정리 묶음에 만듭니다\. 이 단원의 정리 묶음: 5-2\/1\/05/],
  ];
  for (const [args, re] of cases) {
    const r = node('scripts/new.mjs', args);
    assert.equal(r.code, 1, r.all); assert.match(r.err, re); assert.deepEqual(files(), before, args.join(' '));
  }
  const wrong = node('scripts/new.mjs', [ONE, 'exam']);
  assert.equal(wrong.code, 2); assert.match(wrong.err, /곁자료의 종류를 적습니다: test\(평가지\), .*\(지금: 5-2\/1\/01 exam\)/);
  // 본보기가 있는 종류는 만들어지고 형식에 맞는다. 아직 없는 종류는 무엇이 없는지 말한다
  for (const kind of ADDON_KINDS.filter((k) => k !== 'escape')) {
    const id = kind === 'unit_test' ? REVIEW : ONE, key = `${id}#${kind}`;
    const r = node('scripts/new.mjs', [id, kind]);
    if (fs.existsSync(path.join(c.ROOT, 'docs', 'template', 'add', `${kind}.yaml`))) {
      assert.equal(r.code, 0, r.all);
      assert.match(r.out, new RegExp(`만들었습니다: .*${id}/add/${kind}\\.yaml`));
      const made = c.parseKeyText(key, fs.readFileSync(file(id, kind), 'utf8'), file(id, kind));
      assert.deepEqual([made.id, made.status], [id, 'draft']);
      assert.match(fs.readFileSync(file(id, kind), 'utf8'), /^# 5학년 2학기 1단원 「시험용 첫 단원」 · .* 차시표에서 옮겨 적은 주석이고 명세의 칸이 아닙니다\.$/m);
    } else {
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, new RegExp(`본보기\\(docs/template/add/${kind}\\.yaml\\)가 아직 없습니다\\. 지금 만들 수 있는 곁자료: .*coloring`));
      assert.ok(!c.hasKey(key));
    }
  }
});

test('종류의 몸이 정해지면 본보기도 함께 있다 (docs/template/add/<종류>.yaml)', () => {
  // 몸이 아직 대역인 종류(schema/addon/ 의 첫 줄)는 본보기가 없어도 된다
  for (const kind of ADDON_KINDS) {
    const standIn = fs.readFileSync(path.join(c.ROOT, 'schema', 'addon', `${kind.replace('_', '-')}.ts`), 'utf8').includes('시제품의 대역');
    assert.ok(standIn || fs.existsSync(path.join(c.ROOT, 'docs', 'template', 'add', `${kind}.yaml`)), `${kind}: docs/template/add/${kind}.yaml 이 없습니다`);
  }
});

test('sign·factsheet: 열쇠를 주면 곁자료 파일에 적고 곁자료의 글만 대조한다. 차시 명세는 그대로다', () => {
  setup();
  const key = `${ONE}#escape`, lesson = fs.readFileSync(t.file(ONE), 'utf8');
  let r = node('scripts/sign.mjs', [key, 'voice', '--by', 'ai:다듬기']);
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^기록했습니다: 5-2\/1\/01#escape 문장 다듬기\(voice\) pass \(ai:다듬기, /);
  assert.match(r.out, /공개까지 남은 것/);
  for (const by of ['ai:검증자A', 'ai:검증자B']) { r = node('scripts/sign.mjs', [key, 'check', '--all', '--by', by]); assert.equal(r.code, 0, r.all); }
  assert.equal(c.reviewState(key).voice, 'pass');
  assert.ok(!c.publishGaps(key).some((g) => g.includes('f101')), c.publishGaps(key).join('\n'));
  assert.equal(fs.readFileSync(t.file(ONE), 'utf8'), lesson, '차시 명세를 건드렸습니다');
  // 차시의 사실은 여기에서 확인하지 않는다
  r = node('scripts/sign.mjs', [key, 'check', 'f1', '--by', 'ai:검증자A']);
  assert.equal(r.code, 2); assert.match(r.err, /5-2\/1\/01#escape 에 사실 f1 가 없습니다 \(있는 사실: f101\)/);
  r = node('scripts/sign.mjs', [`${ONE}#world`, 'voice', '--by', 'x']);
  assert.equal(r.code, 2); assert.match(r.err, /5-2\/1\/01#world 곁자료가 없습니다/);
  // 열쇠 여럿을 한 번에
  write(ONE, 'coloring');
  r = node('scripts/sign.mjs', [key, `${ONE}#coloring`, 'print', '--by', '점검한 이']);
  assert.equal(r.code, 0, r.all);
  assert.deepEqual([c.reviewState(key).print, c.reviewState(`${ONE}#coloring`).print], ['pass', 'pass']);

  r = node('scripts/factsheet.mjs', [key]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^# 사실 대조표 · 5-2\/1\/01#escape 「시험용 방탈출」/);
  assert.match(r.out, /### f101\n\n> 돌탑은 돌로 만든다는 시험용 사실이다\./);
  for (const s of ['돌탑 앞에 섰습니다.', '돌탑은 물로 만든다.', '정답: ×', '(차시 퀴즈 q1)']) assert.ok(r.out.includes(s), `대조표에 "${s}" 가 없습니다:\n${r.out}`);
  assert.ok(!r.out.includes(c.loadLesson(ONE).tagline), '차시의 글은 차시의 대조표에 있다');
});

test('베끼기 검사: 곁자료와 그 그림을 교과서 쪽과 견주고, 통과 기록을 곁자료에 적는다', () => {
  setup();
  const key = `${ONE}#escape`;
  const store = path.join(scratch('addon-store'), 'store');
  const page = (name: string, text: string) => { fs.mkdirSync(path.dirname(path.join(store, name)), { recursive: true }); fs.writeFileSync(path.join(store, name), text); };
  try {
    page('5-2/textbook/006.txt', '여기에는 시험에서 지어낸 다른 글이 있다.');
    page('5-2/guide/001.txt', '지어낸 지도 글이다.');
    const guard = (...args: string[]) => runNode('checks/originality.mjs', args, { CONTENT_DIR: t.dir, TEXTBOOK_STORE: store });
    let r = guard(key, '--record');
    assert.equal(r.code, 0, r.all);
    assert.match(r.out, /기록했습니다: reviews 에 originality pass \(copy-guard@[0-9a-f]{8}/);
    assert.equal(c.reviewState(key).originality, 'pass');
    assert.equal(c.reviewState(ONE).originality, 'none', '차시의 기록이 아니다');
    // 곁자료의 글이 자료의 글과 길게 같으면 막는다 (겹친 글은 찍지 않는다)
    page('5-2/textbook/007.txt', '둘째 줄에 돌탑 앞에 서서 하늘을 오래 올려다보았습니다 라는 글이 있다.');
    const raw = SPEC(); raw.body.rooms[0].story = '돌탑 앞에 서서 하늘을 오래 올려다보았습니다.'; write(ONE, 'escape', raw);
    r = guard(key, '--record');
    assert.equal(r.code, 1, r.all);
    assert.match(r.out, /고칠 것  escape\.yaml \d+번째 줄: 교과서 7쪽과 한글 \d+자가 이어서 같습니다/);
    assert.ok(!r.out.includes('올려다보았습니다'));
  } finally { fs.rmSync(path.dirname(store), { recursive: true, force: true }); }
});

test('형식 옮기기 도우미는 곁자료도 찾는다 (빠지면 판을 올릴 때 옛 형식으로 남는다)', () => {
  const root = path.join(dist, 'migrate');
  for (const f of ['content/registry.yaml', 'content/updates.yaml', 'content/5-2/1/01/lesson.yaml', 'content/5-2/1/01/add/escape.yaml', 'content/5-2/1/01/add/media/tower.svg', 'tests/contract/fixtures/content/5-2/1/05/add/test.yaml']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), '');
  }
  assert.deepEqual(specFiles(root).map((f: string) => path.relative(root, f).split(path.sep).join('/')),
    ['content/5-2/1/01/add/escape.yaml', 'content/5-2/1/01/lesson.yaml', 'content/registry.yaml', 'tests/contract/fixtures/content/5-2/1/05/add/test.yaml']);
});

test('--base: 공개되어 있던 곁자료가 없어지거나 초안이 되면 막는다', () => {
  setup();
  publishBoth();
  t.announce(ONE); // 곁자료의 소식은 적지 않아도 된다
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: t.dir, stdio: 'pipe' });
  git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'base');
  const same = node('checks/run.mjs', ['--base', 'main']);
  assert.equal(same.code, 0, same.all);
  write(ONE, 'escape', SPEC());
  const draft = node('checks/run.mjs', ['--base', 'main']);
  assert.equal(draft.code, 1); assert.match(draft.out, /공개되어 있던 묶음이 draft 로 바뀌었습니다/);
  fs.rmSync(file(ONE, 'escape')); fs.rmSync(svg);
  const gone = node('checks/run.mjs', ['--base', 'main']);
  assert.equal(gone.code, 1); assert.match(gone.out, /5-2\/1\/01#escape: 공개되어 있던/);
});
