// 결과 내려받기 (lib/live/csv.ts). 파일도 브라우저도 쓰지 않는 함수라 바로 부른다. 단추를 눌러 파일이 내려오는 것은 pages.test.ts 가 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARK } from '#lib/site.ts';
import { boardCsv, csvCell, csvName, pollCsv, quizCsv, toCsv } from '#lib/live/csv.ts';
import type { Answer, Player, Post, Question } from '#lib/live/model.ts';
import { OX_CHOICES } from '#lib/live/validate.ts';

const player = (nickname: string, joinedAt: number): Player => ({ nickname, joinedAt });
const pick = (choice: number): Answer => ({ choice, at: 0 });
const post = (uid: string, text: string, at: number, hidden = false): Post => ({ uid, text, at, hidden });
const QUIZ: Question[] = [
  { kind: 'ox', text: '돌탑은 돌을 쌓아 만든다.', choices: [...OX_CHOICES], answer: 0 },
  { kind: 'choice', text: '돌탑을 만드는 것은?', choices: ['돌', '물', '바람'], answer: 0 },
];
/** 맨 앞의 BOM 을 떼고 줄로 나눈다 */
const lines = (csv: string): string[] => csv.replace('\ufeff', '').split('\r\n');

test('CSV 의 칸: 수식으로 읽힐 글을 막고, 쉼표·따옴표·줄바꿈을 감싼다', () => {
  assert.equal(csvCell('해모둠'), '해모둠');
  assert.equal(csvCell(3), '3');
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('+82'), "'+82");
  assert.equal(csvCell('-1'), "'-1");
  assert.equal(csvCell('@누구'), "'@누구");
  assert.equal(csvCell('가,나'), '"가,나"');
  assert.equal(csvCell('그는 "돌"이라 했다'), '"그는 ""돌""이라 했다"');
  assert.equal(csvCell('=A1,B1'), '"\'=A1,B1"');
  assert.equal(toCsv([['가', 1], [], ['나', 2]]), '\ufeff가,1\r\n\r\n나,2\r\n');
});

test('퀴즈: 사람마다 한 줄, 문제마다 한 줄. 순위를 보여 주지 않는 묶음은 순위와 맞힌 수를 뺀다', () => {
  const players = { u1: player('3번', 10), u2: player('=해모둠', 20) };
  const answers = { r0: { u1: pick(0), u2: pick(1) }, r1: { u1: pick(0) } };
  assert.deepEqual(lines(quizCsv(QUIZ, players, answers)), [
    '별명,순위,맞힌 문제 수,1번 고른 보기,1번 결과,2번 고른 보기,2번 결과',
    `3번,1,2,${MARK.yes} 맞다,${MARK.yes},돌,${MARK.yes}`,
    `'=해모둠,2,0,${MARK.no} 아니다,${MARK.no},,`,
    '',
    '문제,물음,정답,답한 사람,맞힌 사람,정답률(%)',
    `1번,돌탑은 돌을 쌓아 만든다.,${MARK.yes} 맞다,2,1,50`,
    '2번,돌탑을 만드는 것은?,돌,1,1,100',
    '',
  ]);
  const plain = lines(quizCsv(QUIZ, players, answers, false));
  assert.equal(plain[0], '별명,1번 고른 보기,1번 결과,2번 고른 보기,2번 결과');
  assert.equal(plain[1], `3번,${MARK.yes} 맞다,${MARK.yes},돌,${MARK.yes}`);
});

test('투표: 보기마다 표 수와 비율만. 누가 무엇을 골랐는지는 적지 않는다', () => {
  const players = { u1: player('3번', 10), u2: player('해모둠', 20) };
  const poll = pollCsv('어느 쪽?', ['찬성', '반대'], players, { r0: { u1: pick(0), u2: pick(0), gone: pick(1) } });
  assert.equal(poll, '\ufeff물음,어느 쪽?\r\n투표한 사람,2\r\n\r\n보기,표 수,비율(%)\r\n찬성,2,100\r\n반대,0,0\r\n');
  assert.ok(!poll.includes('3번') && !poll.includes('해모둠'));
});

test('의견: 가린 글과 아직 확인하지 않은 글은 옮기지 않고 까닭만 적는다', () => {
  const players = { u1: player('3번', 10), u2: player('해모둠', 20) };
  const posts = { u1_0: post('u1', '밧줄, 통나무', 1), u2_0: post('u2', '가린 글', 2, true), u2_1: post('u2', '010-1234-5678', 3) };
  const csv = boardCsv('어떻게?', players, posts, new Set(['u2_1']));
  assert.deepEqual(lines(csv), ['주제,어떻게?', '', '별명,의견,가림', '3번,"밧줄, 통나무",', '해모둠,,가림', '해모둠,,확인 전', '']);
  // 교사가 읽고 벽에 올린 글은 그대로 옮긴다
  assert.ok(boardCsv('어떻게?', players, posts).includes('해모둠,010-1234-5678,'));
});

test('파일 이름에는 갈래와 참여 코드와 날짜가 있다', () => {
  assert.equal(csvName('quiz', 'ABC234', new Date(2026, 11, 5)), '함께하기_실시간퀴즈_ABC234_2026-12-05.csv');
  assert.equal(csvName('poll', 'ABC234', new Date(2027, 0, 20)), '함께하기_바로투표_ABC234_2027-01-20.csv');
  assert.equal(csvName('board', 'ABC234', new Date(2027, 0, 20)), '함께하기_의견모으기_ABC234_2027-01-20.csv');
});
