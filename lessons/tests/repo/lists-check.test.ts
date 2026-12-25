// npm run check 와 배포 요약이 급히 내린 자료(content/withheld.yaml)와 함께하기의 물음(content/live-prompts.yaml)을 본다 (docs/CONTRACT.md 3·5·11·12절).
// 시험용 명세의 복사본(.cache/tests/)에서 목록을 적어 보고, 터미널에 찍힌 글과 종료 코드를 본다.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as c from '#lib/content.ts';
import { summary } from '../../checks/deploy-summary.mjs';
import { addonTools, make } from '../contract/addon-helpers.ts';
import { tempContent } from '../contract/helpers.ts';
import { runNode } from './helpers.ts';

const t = tempContent('repo-lists');
const { put, publishLesson, publish } = addonTools(t);
const [ONE, TWO, FOUR, FIVE] = ['5-2/1/01', '5-2/1/02-03', '5-2/1/04', '5-2/1/05'];
const check = (...args: string[]) => runNode('checks/run.mjs', args, { CONTENT_DIR: t.dir });
const write = (file: string, text: string) => { fs.writeFileSync(file, text); t.touch(file); };
const withhold = (...ids: string[]) => write(c.withheldFile(), ids.map((id) => `- id: "${id}"\n  date: "2027-01-10"\n  reason: 그림의 이용 조건을 다시 확인한다\n`).join(''));
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=시험', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: t.dir, stdio: 'pipe' });
/** 지금 상태를 기준 가지의 커밋으로 둔다 */
const commit = () => { if (!fs.existsSync(path.join(t.dir, '.git'))) git('init', '-q'); git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', '기준'); };
beforeEach(() => t.reset());
after(() => t.cleanup());

test('내린 자료가 있는 동안에는 검사할 때마다 한 줄로 보이고, 함께 내려간 것도 알려 준다', () => {
  for (const id of [ONE, TWO, FOUR, FIVE]) publishLesson(id);
  t.announce(ONE, TWO, FOUR, FIVE);
  put(FOUR, 'performance', make(FOUR, 'performance', (a) => { a.body.media = '01/stone'; a.body.facts = []; })); publish(FOUR, 'performance');
  let r = check();
  assert.equal(r.code, 0, r.all);
  assert.doesNotMatch(r.out, /급히 내린 자료/);
  withhold(ONE);
  r = check();
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^급히 내린 자료 \(.*withheld\.yaml\)\n  알림 +내린 자료 +1번째 줄 · 5-2\/1\/01: 2027-01-10 에 내렸습니다\. 고쳐서 다시 검수를 마치면 이 줄을 지웁니다\. 이 묶음의 것을 빌려 쓰는 5-2\/1\/02-03, 5-2\/1\/04#performance, 5-2\/1\/05 도 함께 내려가 있습니다$/m);
  // 명세의 수에는 들지 않고, 덩어리마다 지금 처지가 보인다
  assert.match(r.out, /명세 4개 · 곁자료 1개 · 고칠 것 0건/);
  assert.match(r.out, /5-2\/1\/01  시험용 한 차시  \(공개로 적었으나 2027-01-10 에 내림\)/);
  assert.match(r.out, /5-2\/1\/04#performance  시험용 performance  \(공개로 적었으나 2027-01-10 에 내림\)/);
});

test('공개한 적이 없는 초안을 내린 자료에 적으면 실패한다', () => {
  withhold(ONE);
  const r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /고칠 것 +내린 자료 +1번째 줄 · 5-2\/1\/01: 공개한 적이 없는 초안입니다\. 초안은 처음부터 공개 사이트에 없습니다/);
});

test('내린 자료의 목록을 읽지 못하면 그 줄을 한 번만 알리고 멈춘다', () => {
  for (const id of [ONE, FOUR]) publishLesson(id);
  put(ONE, 'test'); put(FOUR, 'test');
  withhold('5-2/9/01');
  const r = check();
  assert.equal(r.code, 1, r.all);
  assert.equal(r.err, '');
  assert.equal(r.out.split('차시표(registry.yaml)에 없는 묶음 id 입니다: 5-2/9/01').length, 2, r.out);
  assert.match(r.out, /급히 내린 자료 \(.*withheld\.yaml\)\n  고칠 것  형식 +1번째 줄 · 1번째 · id: 차시표/);
});

test('--base: 급히 내린 묶음은 draft 로 되돌려도 막지 않고, 다시 공개하지 않은 채 줄을 지우면 막는다', () => {
  publishLesson(ONE);
  t.announce(ONE);
  commit();
  // 고치느라 draft 로 되돌렸다: 막는 문구가 바로 내리는 길을 함께 알려 준다
  t.edit(ONE, (l) => { l.status = 'draft'; });
  let r = check('--base', 'HEAD');
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /공개되어 있던 묶음이 draft 로 바뀌었습니다\. .*지금 바로 내려야 하면 content\/withheld\.yaml 에 적습니다\. 그 주소에는 안내가 남습니다/);
  // 내린 자료에 적으면 지나친다
  withhold(ONE);
  r = check('--base', 'HEAD');
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /5-2\/1\/01  시험용 한 차시  \(초안, 2027-01-10 에 내림\)/);
  // 그 상태가 기준 가지에 들어갔다. 줄만 지우고 초안으로 두면 종이에 박힌 주소가 비므로 막는다.
  commit();
  fs.rmSync(c.withheldFile());
  r = check('--base', 'HEAD');
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /고칠 것 +검수 기록 +급히 내려 둔 자료를 .*withheld\.yaml 에서 지웠는데 아직 draft 입니다/);
  // 다시 공개하면서 지우면 통과한다
  t.edit(ONE, (l) => { l.status = 'published'; });
  r = check('--base', 'HEAD');
  assert.equal(r.code, 0, r.all);
});

test('--base: 내려 둔 묶음의 명세를 지우면 막고, 승인만 받은 초안은 공개되어 있던 것으로 보지 않는다', () => {
  publishLesson(ONE); publishLesson(FOUR);
  t.announce(ONE);
  t.edit(FOUR, (l) => { l.status = 'draft'; }); // 날쌤이 승인했으나 아직 올리지 않은 초안
  commit();
  let r = check('--base', 'HEAD');
  assert.equal(r.code, 0, r.all);
  // 명세를 지운 채 목록에 적으면 목록에서 걸린다
  withhold(ONE);
  fs.rmSync(path.join(t.dir, '5-2', '1', '01', 'lesson.yaml'));
  r = check('--base', 'HEAD');
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /명세가 없는 묶음입니다: 5-2\/1\/01/);
});

test('--base: 내려 둔 동안에 사실이 또 바뀌면 고친 내용이 아직 맞는지 보라고 알린다', () => {
  publishLesson(ONE);
  t.edit(ONE, (l) => { l.status = 'draft'; });
  withhold(ONE);
  commit();
  t.edit(ONE, (l) => { l.facts[0].claim = '돌탑은 돌을 쌓아 만든다는 고친 시험용 사실이다.'; });
  const r = check('--base', 'HEAD');
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /알림 +검수 기록 +내려 둔 동안 사실\(f1\)이 또 바뀌었습니다/);
});

test('배포 요약은 급히 내린 자료를 사이트에서 사라지는 묶음과 따로 적는다', () => {
  publishLesson(ONE); publishLesson(FOUR);
  withhold(ONE);
  // 1차시의 평가지는 파일까지 지웠다. 그 주소에도 묶음의 안내가 놓이므로 함께 내리는 것이다.
  const md = summary([ONE, FOUR, `${ONE}#test`], []);
  assert.match(md, /### 사이트에서 빠지는 묶음 1개\n\n종이에 박힌 QR 주소가 열리지 않게 됩니다[^\n]*\n\n- `5-2\/1\/04` [^\n]*\n\n/);
  assert.match(md, /### 급히 내리는 묶음 1개 · 곁자료 1개\n\n종이에 박힌 주소에는 내린 날과 안내가 남습니다 \(content\/withheld\.yaml\)\. 드라이브에 올려 둔 사본은 따로 내립니다\.\n\n- `5-2\/1\/01` [^\n]*\n- `5-2\/1\/01#test` /);
  fs.rmSync(c.withheldFile());
  assert.doesNotMatch(summary([ONE, FOUR], [ONE]), /급히 내리는/);
});

test('함께하기의 물음: 멀쩡하면 검사 결과에 나오지 않는다', () => {
  write(c.livePromptsFile(), 'common:\n  board: [오늘 새로 알게 된 것을 한 줄로 씁니다]\nunits:\n  "5-2/1":\n    board: [가장 궁금한 유물과 그 까닭을 씁니다]\n');
  const r = check();
  assert.equal(r.code, 0, r.all);
  assert.doesNotMatch(r.out, /함께하기의 물음/);
  assert.match(r.out, /명세 4개 · /);
});

test('함께하기의 물음은 명세의 글과 같은 표현 검사를 받는다', () => {
  write(c.livePromptsFile(), 'common:\n  poll:\n    - question: 다양한 유물 가운데 무엇이 좋은가요?\n      options: [고인돌, 유튜브 영상]\n  board:\n    - 오늘 배운 "것"을 씁니다\n');
  const r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /함께하기의 물음 \(.*live-prompts\.yaml\)\n/);
  assert.match(r.out, /고칠 것  표현 +3번째 줄 · 어느 단원에나 · 투표 1번째: "다양한" 대신/);
  assert.match(r.out, /고칠 것  표현 +4번째 줄 · 어느 단원에나 · 투표 1번째: 다른 회사의 서비스 이름\("유튜브"\)/);
  assert.match(r.out, /알림 +표현 +6번째 줄 · 어느 단원에나 · 의견 1번째: 곧은 따옴표/);
});

test('피해를 다루는 차시가 있는 단원에는 투표 물음을 둘 수 없다', () => {
  // 시험용 4차시는 sensitivity 가 no_play 다
  const unit = (body: string) => write(c.livePromptsFile(), `units:\n  "5-2/1":\n${body}`);
  unit('    poll:\n      - question: 어느 쪽이 옳았나요?\n        options: [이쪽, 저쪽]\n');
  const r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /고칠 것  표현 +4번째 줄 · 5-2\/1: 피해를 다루는 차시\(5-2\/1\/02-03\)가 있는 단원입니다\. 투표 물음을 지우고 의견 주제만 둡니다/);
  unit('    board: [이 일을 기억하려면 무엇을 할 수 있을지 씁니다]\n');
  assert.equal(check().code, 0);
});

test('함께하기의 물음을 틀리게 적으면 형식에서 걸린다', () => {
  write(c.livePromptsFile(), 'units:\n  "5-2/9":\n    board: [주제]\n');
  const r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /고칠 것  형식 +\d+번째 줄 · units: 차시표\(registry\.yaml\)에 없는 단원입니다: 5-2\/9/);
});
