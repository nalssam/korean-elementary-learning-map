// 함께하기에 미리 채워 둘 물음 (content/live-prompts.yaml, schema/live-prompts.ts, loadLivePrompts()).
// 금지 표현과 피해를 다루는 단원의 투표는 npm run check 가 본다 (tests/repo/lists-check.test.ts).
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as c from '#lib/content.ts';
import { LIMIT } from '#lib/live/model.ts';
import { checkPoll, checkPrompt } from '#lib/live/validate.ts';
import { LivePoll, LivePrompts } from '#schema/live-prompts.ts';
import { failsWith, tempContent } from './helpers.ts';

const t = tempContent('live-prompts');
after(() => t.cleanup());
beforeEach(() => t.reset());
const write = (text: string) => { fs.writeFileSync(c.livePromptsFile(), text); t.touch(c.livePromptsFile()); };
const EMPTY = { common: { poll: [], board: [] }, units: {} };

test('파일이 없거나 설명만 있으면 물음이 없는 것이다', () => {
  assert.ok(!fs.existsSync(c.livePromptsFile()));
  assert.deepEqual(c.loadLivePrompts(), EMPTY);
  write('# 설명만 있는 파일\n');
  assert.deepEqual(c.loadLivePrompts(), EMPTY);
});

test('어느 단원에나 쓰는 물음과 단원마다의 물음을 읽고, 적지 않은 칸은 빈 목록으로 채운다', () => {
  write('common:\n  board: [오늘 새로 알게 된 것을 한 줄로 씁니다]\nunits:\n  "5-2/1":\n    poll:\n      - question: 어느 유물을 더 보고 싶나요?\n        options: [고인돌, 토기]\n');
  assert.deepEqual(c.loadLivePrompts(), {
    common: { poll: [], board: ['오늘 새로 알게 된 것을 한 줄로 씁니다'] },
    units: { '5-2/1': { poll: [{ question: '어느 유물을 더 보고 싶나요?', options: ['고인돌', '토기'] }], board: [] } },
  });
});

test('틀리게 적으면 줄 번호와 함께 멈춘다', () => {
  const fails = (text: string, ...say: string[]) => { write(text); failsWith(() => c.loadLivePrompts(), ...say); };
  const unit = (id: string) => `units:\n  "${id}":\n    board: [주제]\n`;
  fails(unit('5-2/9'), 'units: 차시표(registry.yaml)에 없는 단원입니다: 5-2/9');
  fails(unit('5-2/1/01'), 'units · 5-2/1/01: 단원은 "5-2/1"처럼 학기/단원 번호로 씁니다');
  fails('units: [주제]\n', '묶음(칸 이름: 값)을 적는 칸입니다');
  fails('units:\n  "5-2/1": {}\n', '물음이 하나도 없습니다. poll 이나 board 를 적거나 이 칸을 지웁니다');
  fails('common:\n  poll:\n    - question: 물음\n      options: [하나]\n', '보기를 2개 이상 씁니다');
  fails('common:\n  poll:\n    - question: 물음\n      options: [같은 것, 다른 것, 같은 것]\n', '같은 보기가 두 번 있습니다: 같은 것');
  fails('common:\n  board: [같은 주제, 같은 주제]\n', '같은 물음이 두 번 있습니다: 같은 주제');
  fails('common:\n  board: [하나, 둘, 셋, 넷, 다섯]\n', '의견 주제는 4개까지 씁니다');
  fails('common:\n  boards: [주제]\n', '모르는 칸 이름입니다: boards');
});

test('길이와 보기의 수는 함께하기 화면이 받는 것과 같다', () => {
  // schema/ 는 lib/ 를 부르지 않아 숫자를 따로 적어 두었다. 한쪽만 바뀌면 여기에서 걸린다.
  const say = (n: number) => '가'.repeat(n);
  const options = (n: number, len = 1) => Array.from({ length: n }, (_, i) => `${i}`.padEnd(len, '가'));
  const accepts = (question: string, opts: string[]) => LivePoll.safeParse({ question, options: opts }).success;
  for (const [question, opts, ok] of [
    [say(LIMIT.question), options(2), true], [say(LIMIT.question + 1), options(2), false],
    [say(3), options(2, LIMIT.option), true], [say(3), options(2, LIMIT.option + 1), false],
    [say(3), options(1), false], [say(3), options(6), true], [say(3), options(7), false],
  ] as const) {
    assert.equal(accepts(question, opts), ok, `${question.length}자, 보기 ${opts.length}개 ${opts[0].length}자`);
    assert.equal(checkPoll(question, opts).ok, ok, `화면: ${question.length}자, 보기 ${opts.length}개 ${opts[0].length}자`);
  }
  const board = (text: string) => LivePrompts.safeParse({ common: { board: [text] } }).success;
  assert.deepEqual([board(say(LIMIT.question)), checkPrompt(say(LIMIT.question)).ok], [true, true]);
  assert.deepEqual([board(say(LIMIT.question + 1)), checkPrompt(say(LIMIT.question + 1)).ok], [false, false]);
});
