// npm run check 가 업데이트 소식(content/updates.yaml)을 본다 (docs/CONTRACT.md 11절 '형식'·'표현', R49).
// 시험용 명세의 복사본(.cache/tests/)에서 소식을 일부러 틀리게 적어 본다.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addonTools } from '../contract/addon-helpers.ts';
import { tempContent } from '../contract/helpers.ts';
import { today } from '../../checks/lib.mjs';
import { runNode } from './helpers.ts';

const t = tempContent('repo-updates-check');
const { put, publishLesson, publish } = addonTools(t);
after(() => t.cleanup());
const ONE = '5-2/1/01';
const file = path.join(t.dir, 'updates.yaml');
const check = () => runNode('checks/run.mjs', [], { CONTENT_DIR: t.dir });
const append = (yaml: string) => fs.appendFileSync(file, `\n${yaml}`);
const write = (yaml: string) => { fs.writeFileSync(file, yaml); t.touch(file); };
/** 새 자료 소식 하나 */
const news = (date: string, key = ONE, kind = 'new') => `- date: "${date}"\n  kind: ${kind}\n  title: 시험용 소식\n  lessons: ["${key}"]\n`;

test('멀쩡한 소식은 검사 결과에 나오지 않는다', () => {
  const r = check();
  assert.equal(r.code, 0, r.all);
  assert.doesNotMatch(r.out, /업데이트 소식/);
  // 명세의 수에 소식 파일을 세지 않는다
  assert.match(r.out, /명세 4개 · /);
});

test('달력에 없는 날짜, 모르는 갈래, 차시표에 없는 묶음은 형식에서 걸린다', () => {
  t.reset();
  append('- date: "2026-02-30"\n  kind: new\n  title: 날짜가 틀린 소식\n');
  let r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /업데이트 소식 \(.*updates\.yaml\)\n  고칠 것  형식 +\d+번째 줄 · \d+번째 · date: 달력에 없는 날짜입니다/);

  t.reset();
  append('- date: "2026-11-05"\n  kind: news\n  title: 갈래가 틀린 소식\n');
  r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /고칠 것  형식 +\d+번째 줄 · \d+번째 · kind: kind 에는 new\(새 자료\), fix\(고침\), notice\(알림\) 가운데 하나를 씁니다/);

  t.reset();
  append('- date: "2026-11-05"\n  kind: new\n  title: 없는 묶음의 소식\n  lessons: ["5-2/9/01"]\n');
  r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /lessons: 차시표\(registry\.yaml\)에 없는 묶음 id 입니다: 5-2\/9\/01/);

  // 곁자료를 가리킬 때 종류를 잘못 적어도 검사가 스택을 찍으며 멈추지 않고 그 줄을 알려 준다
  t.reset();
  append('- date: "2026-11-05"\n  kind: new\n  title: 없는 곁자료의 소식\n  lessons: ["5-2/1/01#exam"]\n');
  r = check();
  assert.equal(r.code, 1, r.all);
  assert.equal(r.err, '');
  assert.match(r.out, /고칠 것  형식 +\d+번째 줄 · .*exam/);
});

test('소식의 제목과 덧붙이는 말도 표현 검사를 받는다 (금지 표현은 실패, 곧은 따옴표는 알림)', () => {
  t.reset();
  append('- date: "2026-11-05"\n  kind: notice\n  title: 다양한 자료를 "새로" 올렸습니다\n  body: 수업 화면을 유튜브로도 볼 수 있습니다.\n');
  const r = check();
  assert.equal(r.code, 1, r.all);
  const lines = r.out.split('\n');
  const has = (re: RegExp) => assert.ok(lines.some((l) => re.test(l)), `${re} 가 없습니다:\n${r.out}`);
  has(/^  고칠 것  표현 +\d+번째 줄 · \d+번째 소식\(2026-11-05\) · title: "다양한" 대신 무엇이 있는지 몇 가지를 직접 씁니다$/);
  has(/^  고칠 것  표현 +\d+번째 줄 · \d+번째 소식\(2026-11-05\) · body: 다른 회사의 서비스 이름\("유튜브"\)을 쓰지 않습니다/);
  has(/^  알림 +표현 +\d+번째 줄 · \d+번째 소식\(2026-11-05\) · title: 곧은 따옴표\("\)를 “ ” 로 바꿉니다: 다양한 자료를 “새로” 올렸습니다$/);
});

test('한국 날짜로 오늘보다 늦은 소식은 알림이다 (초안의 소식은 미리 적어 둘 수 있다)', () => {
  t.reset();
  write(`- date: "2099-12-31"\n  kind: notice\n  title: 앞날의 시험용 소식\n\n- date: "${today()}"\n  kind: notice\n  title: 오늘의 시험용 소식\n`);
  const r = check();
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /업데이트 소식 \(.*updates\.yaml\)\n  알림 +소식 +1번째 줄 · 1번째 소식\(2099-12-31\) · date: 오늘\(\d{4}-\d\d-\d\d\)보다 늦은 날짜입니다/);
  assert.doesNotMatch(r.out, /2번째 소식/);
});

test('주석만 남은 소식 파일과 빈 목록과 없는 파일은 소식이 없는 것이다. 검사는 멈추지 않는다', () => {
  t.reset();
  const heading = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('#')).join('\n');
  for (const text of [`${heading}\n`, '# 설명\n[]\n', undefined]) {
    if (text === undefined) fs.rmSync(file); else write(text);
    const r = check();
    assert.equal(r.code, 0, r.all);
    assert.equal(r.err, '');
    assert.doesNotMatch(r.out, /업데이트 소식/);
  }
});

test('공개한 차시에 새 자료 소식이 없으면 실패하고, 적을 날짜를 찍어 준다', () => {
  t.reset();
  publishLesson(ONE);
  // 주석만 남은 파일, 고침 소식만 있는 파일, 다른 차시의 소식만 있는 파일
  for (const text of ['# 설명\n', news('2026-11-25', ONE, 'fix'), news('2026-11-25', '5-2/1/04')]) {
    write(text);
    const r = check();
    assert.equal(r.code, 1, r.all);
    assert.match(r.out, /고칠 것  소식 +공개한 차시 5-2\/1\/01 의 새 자료 소식이 없습니다\. .*date: "2026-11-20" .*kind: new · title · lessons: \["5-2\/1\/01"\]/);
    // 초안인 차시에는 묻지 않는다
    assert.equal(r.out.match(/새 자료 소식이 없습니다/g)?.length, 1, r.out);
  }
  // 목록을 읽지 못했을 때에는 그 말만 한다. 무엇이 빠졌는지는 아직 알 수 없다.
  write(news('2026-02-30'));
  const r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /달력에 없는 날짜입니다/);
  assert.doesNotMatch(r.out, /새 자료 소식이 없습니다/);
});

test('소식의 날짜가 첫 승인보다 이르면 실패한다. 고쳐서 다시 승인한 날과는 견주지 않는다', () => {
  t.reset();
  publishLesson(ONE); // 2026-11-20 에 승인
  write(`# 명세를 쓴 날로 둔 소식\n${news('2026-11-02')}`);
  let r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /고칠 것  소식 +2번째 줄 · 1번째 소식\(2026-11-02\) · date: 5-2\/1\/01 의 첫 승인 날짜\(2026-11-20\)보다 이릅니다\. "2026-11-20" 로 고칩니다/);
  // 승인한 날이거나 그보다 늦으면 통과한다
  for (const date of ['2026-11-20', '2026-11-28']) {
    write(news(date));
    r = check();
    assert.equal(r.code, 0, r.all);
    assert.doesNotMatch(r.out, /업데이트 소식/);
  }
  // 공개한 뒤에 고쳐 다시 승인해도 처음 올린 날의 소식은 그대로 맞다
  write(news('2026-11-20'));
  t.edit(ONE, (l) => { l.reviews.push({ ...l.reviews.find((x: { kind: string }) => x.kind === 'owner'), date: '2026-12-10' }); });
  r = check();
  assert.equal(r.code, 0, r.all);
});

test('공개한 곁자료의 소식은 적지 않아도 되지만, 적었으면 날짜는 곁자료의 첫 승인보다 이르지 않다', () => {
  t.reset();
  publishLesson(ONE);
  put(ONE, 'test'); publish(ONE, 'test');
  write(news('2026-11-20'));
  let r = check();
  assert.equal(r.code, 0, r.all);
  append(news('2026-11-19', `${ONE}#test`));
  r = check();
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /2번째 소식\(2026-11-19\) · date: 5-2\/1\/01#test 의 첫 승인 날짜\(2026-11-20\)보다 이릅니다/);
});
