// 함께하기의 셈과 검사: 참여 코드, 써넣은 글의 검사, 보기마다의 수·순위·정답률·낱말, CSV, 문제 묶음, 받은 값 읽기.
// 모두 파일도 브라우저도 쓰지 않는 함수라 바로 부른다. 화면을 눌러 보는 시험은 pages.test.ts, 통로는 transport.test.ts 에 있다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARK } from '#lib/site.ts';
import { CODE_ALPHABET, CODE_LENGTH, codeProblem, isCode, makeCode, normalizeCode } from '#lib/live/code.ts';
import { boardCsv, csvCell, csvName, pollCsv, quizCsv, toCsv } from '#lib/live/csv.ts';
import { LIMIT, LIVE_COPY, ROOM_TTL_MS, freeSlot, isFresh, isMode, lobbyState, openState, postKey, roundKey, shownOf } from '#lib/live/model.ts';
import type { Answer, Player, Post, Question, RoomConfig } from '#lib/live/model.ts';
import { readAnswers, readMap, readMeta, readPlayer, readPost, readState } from '#lib/live/read.ts';
import { readQuizSets, toQuestions, toQuizSet } from '#lib/live/sets.ts';
import type { SourceItem } from '#lib/live/sets.ts';
import { accuracy, answeredCount, countChoices, displayNames, joinOrder, percent, ranks, roundTally, standings, wall, wordCounts } from '#lib/live/tally.ts';
import { OX_CHOICES, POLL_PRESETS, checkNickname, checkPoll, checkPost, checkPrompt, checkQuestion, checkQuiz, cleanText, flagText, textLength } from '#lib/live/validate.ts';

// ───────────────────────── 참여 코드 ─────────────────────────

test('참여 코드: 여섯 글자, 헷갈리는 글자(0·O·1·I·L)가 없는 31자에서 뽑는다', () => {
  assert.equal(CODE_ALPHABET.length, 31);
  for (const ch of '0O1IL') assert.ok(!CODE_ALPHABET.includes(ch), `${ch} 가 들어 있습니다`);
  assert.equal(new Set(CODE_ALPHABET).size, 31, '같은 글자가 두 번 있습니다');
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const code = makeCode();
    assert.equal(code.length, CODE_LENGTH);
    assert.ok(isCode(code), code);
    for (const ch of code) seen.add(ch);
  }
  // 500번(3000글자)이면 31자가 모두 한 번은 나온다
  assert.equal(seen.size, 31);
});

test('참여 코드: 글자를 고르게 뽑으려고 248 이상의 수는 버리고 다시 뽑는다', () => {
  // 248~255 는 건너뛰고 0, 31, 62 … 는 모두 첫 글자(A)가 된다
  const feed = [250, 255, 0, 248, 31, 62, 93, 124, 155];
  let at = 0;
  const code = makeCode((n) => Uint8Array.from({ length: n }, () => feed[at++ % feed.length]));
  assert.equal(code, 'AAAAAA');
  // 나머지가 그대로 글자의 차례다
  const order = [0, 1, 2, 28, 29, 30];
  at = 0;
  assert.equal(makeCode((n) => Uint8Array.from({ length: n }, () => order[at++ % order.length])), 'ABC789');
});

test('참여 코드: 친 글을 고르고(작은 글자, 빈칸, 붙임표), 고칠 것을 한 문장으로 말한다', () => {
  assert.equal(normalizeCode(' abc-d23 '), 'ABCD23');
  assert.equal(normalizeCode('ａｂｃ２３４'), 'ABC234', '전각 글자');
  assert.equal(codeProblem('abc d23'), undefined);
  assert.equal(codeProblem(''), '참여 코드를 넣어 봅시다.');
  assert.equal(codeProblem('ABC23'), '참여 코드는 6글자입니다. 지금 5글자입니다.');
  assert.equal(codeProblem('ABCD234'), '참여 코드는 6글자입니다. 지금 7글자입니다.');
  for (const bad of ['ABCD20', 'ABCDO2', 'ABCD1E', 'ABCDI2', 'ABCDL2', 'ABC!23']) assert.match(codeProblem(bad) ?? '', /코드에는 숫자 0·1 과 글자 O·I·L 이 없습니다/, bad);
  assert.equal(codeProblem('가나다라마바'), '한글 자판입니다. 영어 자판으로 바꿔 다시 쳐 봅시다.');
  assert.ok(!isCode('abcd23') && !isCode('ABCD2') && !isCode('ABCD20'));
});

// ───────────────────────── 써넣은 글 ─────────────────────────

test('글 고르기: 보이지 않는 글자와 줄바꿈을 없애고, 길이는 보이는 글자 수로 센다', () => {
  assert.equal(cleanText('  돌\n탑\u200b  쌓기\t'), '돌 탑 쌓기');
  assert.equal(cleanText('\u1100\u1161'), '가', '풀어 쓴 한글을 한 글자로 모은다');
  assert.equal(textLength('가나다'), 3);
  assert.equal(textLength('👍👍'), 2);
});

test('별명: 1~10자. 넘으면 지금 몇 자인지 말한다', () => {
  assert.deepEqual(checkNickname('  3번 '), { ok: true, value: '3번' });
  assert.deepEqual(checkNickname('   '), { ok: false, message: '별명을 써 봅시다.' });
  assert.deepEqual(checkNickname('가'.repeat(10)), { ok: true, value: '가'.repeat(10) });
  assert.deepEqual(checkNickname('가'.repeat(11)), { ok: false, message: '별명은 10자까지 씁니다. 지금 11자입니다.' });
  assert.equal(LIMIT.nickname, 10);
});

test('거친 말과 전화번호: 바른 글은 지나가고, 걸리면 까닭을 말한다', () => {
  // 사회 시간에 나오는 말, 같은 글자가 든 바른 말, 해와 큰 수
  for (const good of [
    '바보 온달', '온달은 바보라고 불렸어요', '바보온달과 평강 공주', '한강이 시발점이다', '시발 자동차는 첫 자동차', '다시 발견했어요', '다시발견', '오전 9시발표',
    '새끼줄로 묶어 끌었어요', '새끼 호랑이', '환경에 미친 영향', '영향을 미친 년도', '엄마를 졸라 갔어요', '불이 꺼져 있었다', '똥', '가야동 고분', '병인양요',
    '1910-1945', '1592~1598', '2026-12-25', '기원전 2333년', '인구 5,010,500명', '0.010 123', '010', '01월 10일', '서울 02', '100-200-300', '3번', '해모둠 2',
  ]) assert.deepEqual(flagText(good), { ok: true }, good);
  for (const bad of ['시발', '아 시발', '아시발', '시발점 시발', '씨발', 'ㅅㅂ뭐야', '병신', 'ㅄ', '미친놈', '미친 새끼', '개새끼', '선생님 바보', '바보 멍청이 똥개', '온달 멍청이', 'FUCK', '야동']) {
    assert.deepEqual(flagText(bad), { ok: false, reason: 'word' }, bad);
  }
  for (const bad of ['010-0000-0000', '01000000000', '010 0000 0000', '０１０-００００-００００', '번호는 010-0000-0000이야', '전화:010.0000.0000', '010-000', '02-000-0000', '(031) 000-0000', '070-0000-0000']) {
    assert.deepEqual(flagText(bad), { ok: false, reason: 'phone' }, bad);
  }
  // 보이지 않는 글자를 끼워 넣어도 같은 글로 본다
  assert.deepEqual(flagText('010\u200b-0000-\u200b0000'), { ok: false, reason: 'phone' });
});

test('별명은 거친 말과 전화번호를 받지 않고, 의견은 받는다 (교사 화면이 표시한다)', () => {
  assert.deepEqual(checkNickname('바보 멍청이'), { ok: false, message: '다른 별명을 써 봅시다.' });
  assert.deepEqual(checkNickname('0100000000'), { ok: false, message: '전화번호는 쓰지 않습니다. 다른 별명을 써 봅시다.' });
  assert.deepEqual(checkNickname('바보 온달'), { ok: true, value: '바보 온달' });
  assert.deepEqual(checkPost('선생님 바보'), { ok: true, value: '선생님 바보' });
});

test('의견과 주제: 의견은 60자, 주제는 80자까지', () => {
  assert.deepEqual(checkPost(' 밧줄로\n끌었어요 '), { ok: true, value: '밧줄로 끌었어요' });
  assert.equal(checkPost('').ok, false);
  assert.equal(checkPost('가'.repeat(60)).ok, true);
  assert.deepEqual(checkPost('가'.repeat(61)), { ok: false, message: '의견은 60자까지 씁니다. 지금 61자입니다.' });
  assert.equal(checkPrompt('가'.repeat(80)).ok, true);
  assert.equal(checkPrompt('가'.repeat(81)).ok, false);
  assert.deepEqual(checkPrompt(' '), { ok: false, message: '무엇에 대한 의견을 모을지 써 주세요.' });
});

test('문제 하나: 빈 보기는 빼고 세며, 정답의 차례를 남은 보기에 맞춘다', () => {
  const made = checkQuestion({ kind: 'choice', text: ' 돌탑을 만드는 것은? ', choices: ['', '돌', ' ', '물'], answer: 3 });
  assert.deepEqual(made, { ok: true, value: { kind: 'choice', text: '돌탑을 만드는 것은?', choices: ['돌', '물'], answer: 1 } });
  const ox = checkQuestion({ kind: 'ox', text: '돌탑은 돌로 쌓는다.', choices: ['읽지', '않는다'], answer: 1 });
  assert.deepEqual(ox, { ok: true, value: { kind: 'ox', text: '돌탑은 돌로 쌓는다.', choices: [...OX_CHOICES], answer: 1 } });
  assert.deepEqual(OX_CHOICES, [`${MARK.yes} 맞다`, `${MARK.no} 아니다`]);
});

test('문제 하나: 고칠 것을 자리와 함께 말한다', () => {
  const base = { kind: 'choice' as const, text: '물음', choices: ['가', '나', '다', '라'], answer: 0 };
  const message = (d: Parameters<typeof checkQuestion>[0]) => { const r = checkQuestion(d, '2번 문제'); return r.ok ? '' : r.message; };
  assert.equal(message({ ...base, text: ' ' }), '2번 문제: 물음을 써 주세요.');
  assert.equal(message({ ...base, text: '가'.repeat(81) }), '2번 문제: 물음은 80자까지 씁니다. 지금 81자입니다.');
  assert.equal(message({ ...base, choices: ['가', '', '', ''] }), '2번 문제: 보기를 2개 이상 써 주세요.');
  assert.equal(message({ ...base, choices: ['가', '나', '다', '라', '마'] }), '2번 문제: 보기는 4개까지 씁니다.');
  assert.equal(message({ ...base, choices: ['가', '나'.repeat(31)] }), `2번 문제: 보기는 30자까지 씁니다. 지금 31자인 보기가 있습니다 (‘${'나'.repeat(31)}’).`);
  assert.equal(message({ ...base, choices: ['가', '나', '가 '] }), '2번 문제: 같은 보기가 두 번 있습니다 (‘가’).');
  assert.equal(message({ ...base, answer: -1 }), '2번 문제: 정답인 보기를 골라 주세요.');
  assert.equal(message({ ...base, choices: ['가', '나', '', ''], answer: 2 }), '2번 문제: 정답인 보기를 골라 주세요.', '정답으로 고른 보기가 비어 있다');
  assert.equal(message({ kind: 'ox', text: '물음', choices: [], answer: -1 }), `2번 문제: 정답을 골라 주세요 (${MARK.yes} 또는 ${MARK.no}).`);
});

test('퀴즈 전체: 1~20문제. 고칠 것이 있는 첫 문제에서 멈춘다', () => {
  const good = { kind: 'ox' as const, text: '물음', choices: [], answer: 0 };
  assert.deepEqual(checkQuiz([]), { ok: false, message: '문제를 하나 이상 써 주세요.' });
  assert.deepEqual(checkQuiz(Array.from({ length: 21 }, () => good)), { ok: false, message: '문제는 20개까지 씁니다. 지금 21개입니다.' });
  const r = checkQuiz([good, { ...good, text: '' }, { ...good, answer: -1 }]);
  assert.deepEqual(r, { ok: false, message: '2번 문제: 물음을 써 주세요.' });
  const all = checkQuiz(Array.from({ length: 20 }, () => good));
  assert.ok(all.ok && all.value.length === 20);
});

test('투표: 물음 하나와 보기 2~6개. 본보기 셋(찬성/반대, ○/×, 1~5점)은 그대로 통과한다', () => {
  assert.deepEqual(checkPoll(' 어느 쪽? ', ['찬성', ' ', '반대', '']), { ok: true, value: { question: '어느 쪽?', options: ['찬성', '반대'] } });
  const message = (q: string, o: string[]) => { const r = checkPoll(q, o); return r.ok ? '' : r.message; };
  assert.equal(message('', ['가', '나']), '무엇을 물을지 써 주세요.');
  assert.equal(message('물음', ['가']), '보기를 2개 이상 써 주세요.');
  assert.equal(message('물음', ['1', '2', '3', '4', '5', '6', '7']), '보기는 6개까지 씁니다.');
  assert.equal(message('물음', ['가', '나'.repeat(21)]), `보기는 20자까지 씁니다. 지금 21자인 보기가 있습니다 (‘${'나'.repeat(21)}’).`);
  assert.equal(message('물음', ['가', '나', '가']), '같은 보기가 두 번 있습니다 (‘가’).');
  assert.deepEqual(POLL_PRESETS.map((p) => p.label), ['찬성 / 반대', `${MARK.yes} / ${MARK.no}`, '1~5점']);
  for (const p of POLL_PRESETS) assert.equal(checkPoll('물음', [...p.options]).ok, true, p.label);
  assert.equal(POLL_PRESETS[2].options.length, 5);
});

// ───────────────────────── 방의 상태 ─────────────────────────

const QUIZ: Question[] = [
  { kind: 'ox', text: '돌탑은 돌을 쌓아 만든다.', choices: [...OX_CHOICES], answer: 0, explain: '돌을 쌓습니다.' },
  { kind: 'choice', text: '돌탑을 만드는 것은?', choices: ['돌', '물', '바람'], answer: 0 },
  { kind: 'choice', text: '길이 시작하는 곳은?', choices: ['서쪽', '동쪽', '남쪽', '북쪽'], answer: 2 },
];
const quizConfig: RoomConfig = { mode: 'quiz', title: '시험', scored: true, questions: QUIZ };
const pollConfig: RoomConfig = { mode: 'poll', question: '어느 쪽?', options: ['찬성', '반대'] };
const boardConfig: RoomConfig = { mode: 'board', prompt: '어떻게 옮겼을까요?' };

test('방의 상태: 학생에게 가는 물음에는 정답과 풀이가 없다', () => {
  assert.deepEqual(lobbyState(quizConfig), { phase: 'lobby', index: 0, total: 3, round: 'r0', revealed: false, closed: false });
  assert.deepEqual(lobbyState(pollConfig).total, 1);
  const open = openState(quizConfig, 1);
  assert.deepEqual(open, { phase: 'live', index: 1, total: 3, round: 'r1', revealed: false, closed: false, q: { kind: 'choice', text: '돌탑을 만드는 것은?', choices: ['돌', '물', '바람'] } });
  const sent = JSON.stringify(open);
  assert.ok(!sent.includes('answer') && !sent.includes('explain'), sent);
  assert.deepEqual(shownOf(pollConfig, 0), { kind: 'poll', text: '어느 쪽?', choices: ['찬성', '반대'] });
  assert.deepEqual(shownOf(boardConfig, 0), { kind: 'board', text: '어떻게 옮겼을까요?', choices: [] });
  // 보기는 베껴 준다 (받은 쪽이 고쳐도 문제가 바뀌지 않는다)
  shownOf(quizConfig, 1).choices.push('끼어든 보기');
  assert.equal(QUIZ[1].choices.length, 3);
});

test('방의 상태: 이어서 낼 때는 앞에서 쓴 회차의 다음부터 센다', () => {
  const next = QUIZ.length;
  // 3문제 퀴즈(r0~r2) 뒤의 투표는 r3. 물음의 차례(index)는 0부터다.
  assert.deepEqual([openState(pollConfig, 0, next).index, openState(pollConfig, 0, next).round], [0, 'r3']);
  assert.deepEqual(QUIZ.map((_, i) => openState(quizConfig, i, 4)).map((s) => [s.index, s.round, s.q?.text]), QUIZ.map((q, i) => [i, `r${4 + i}`, q.text]));
  // 회차 말고는 같다
  assert.deepEqual({ ...openState(quizConfig, 1, 4), round: 'r1' }, openState(quizConfig, 1));
});

test('의견의 칸: 비어 있는 첫 칸에 낸다. 교사가 지운 칸은 다시 쓴다', () => {
  assert.equal(freeSlot([]), 0);
  assert.equal(freeSlot([{ slot: 0 }, { slot: 1 }]), 2);
  assert.equal(freeSlot([{ slot: 1 }, { slot: 2 }]), 0, '앞의 하나를 지웠을 때 편수(2)를 칸으로 쓰면 이미 쓴 칸이다');
  assert.equal(freeSlot([4, 0, 3, 1].map((slot) => ({ slot }))), 2);
  assert.equal(freeSlot(Array.from({ length: LIMIT.postsEach }, (_, slot) => ({ slot }))), -1);
});

test('방의 상태: 회차와 의견의 열쇠, 갈래, 12시간', () => {
  assert.equal(roundKey(0), 'r0');
  assert.equal(roundKey(19), 'r19');
  assert.equal(postKey('abc', 4), 'abc_4');
  assert.ok(isMode('quiz') && isMode('poll') && isMode('board') && !isMode('chat') && !isMode(undefined));
  assert.equal(ROOM_TTL_MS, 12 * 60 * 60 * 1000);
  assert.equal(isFresh(1000, 1000 + ROOM_TTL_MS - 1), true);
  assert.equal(isFresh(1000, 1000 + ROOM_TTL_MS), false);
});

// ───────────────────────── 세기 ─────────────────────────

const player = (nickname: string, joinedAt: number): Player => ({ nickname, joinedAt });
const pick = (choice: number, at = 0): Answer => ({ choice, at });
const PLAYERS = { u3: player('해모둠', 30), u1: player('3번', 10), u2: player('해모둠', 20), u4: player('별', 20) };

test('이름: 들어온 차례로 늘어놓고, 같은 별명은 둘째부터 번호를 붙인다', () => {
  assert.deepEqual(joinOrder(PLAYERS), ['u1', 'u2', 'u4', 'u3'], '같은 시각이면 id 차례');
  assert.deepEqual(displayNames(PLAYERS), { u1: '3번', u2: '해모둠', u4: '별', u3: '해모둠 2' });
});

test('보기마다의 수: 방에 없는 사람의 답과 범위 밖의 답은 세지 않는다', () => {
  const round = { u1: pick(0), u2: pick(1), u3: pick(1), gone: pick(0), u4: pick(7) };
  assert.deepEqual(countChoices(round, 3, PLAYERS), [1, 2, 0]);
  assert.equal(answeredCount(round, 3, PLAYERS), 3);
  assert.deepEqual(countChoices(undefined, 2, PLAYERS), [0, 0]);
  assert.deepEqual(countChoices({ u1: { choice: 0.5, at: 0 }, u2: { choice: -1, at: 0 } }, 2, PLAYERS), [0, 0]);
  assert.equal(percent(1, 3), 33);
  assert.equal(percent(2, 3), 67);
  assert.equal(percent(0, 0), 0);
});

test('순위: 맞힌 수로만 가린다. 같으면 같은 순위이고 다음 순위를 건너뛴다', () => {
  const answers = {
    r0: { u1: pick(0), u2: pick(0), u3: pick(1), u4: pick(0) },
    r1: { u1: pick(0), u2: pick(1), u3: pick(0) },
    r2: { u1: pick(2), u2: pick(2), u3: pick(9), gone: pick(2) },
  };
  const table = standings(QUIZ, PLAYERS, answers);
  assert.deepEqual(table.map((s) => [s.name, s.correct, s.answered, s.rank]), [
    ['3번', 3, 3, 1],
    ['해모둠', 2, 3, 2],
    ['별', 1, 1, 3],
    ['해모둠 2', 1, 2, 3],
  ]);
  // 빨리 답했는지는 보지 않는다
  const late = { r0: { u1: pick(0, 9999), u2: pick(0, 1) } };
  assert.deepEqual(standings(QUIZ.slice(0, 1), { u1: PLAYERS.u1, u2: PLAYERS.u2 }, late).map((s) => s.rank), [1, 1]);
  assert.deepEqual(accuracy(QUIZ, PLAYERS, answers), [
    { answered: 4, correct: 3, rate: 75 },
    { answered: 3, correct: 2, rate: 67 },
    { answered: 2, correct: 2, rate: 100 },
  ]);
  assert.deepEqual(accuracy(QUIZ.slice(0, 1), PLAYERS, {}), [{ answered: 0, correct: 0, rate: 0 }]);
});

test('이어서 낸 퀴즈: 시작 회차를 주면 그 회차부터의 답만 센다', () => {
  // r0·r1 은 앞에서 한 투표와 퀴즈의 답이다
  const answers = { r0: { u1: pick(0), u2: pick(0) }, r1: { u2: pick(0) }, r2: { u1: pick(1), u2: pick(0) }, r3: { u1: pick(0) } };
  const two = QUIZ.slice(0, 2);
  const players = { u1: PLAYERS.u1, u2: PLAYERS.u2 };
  assert.deepEqual(standings(two, players, answers, 2).map((s) => [s.name, s.correct, s.answered, s.rank]), [['3번', 1, 2, 1], ['해모둠', 1, 1, 1]]);
  assert.deepEqual(accuracy(two, players, answers, 2), [{ answered: 2, correct: 1, rate: 50 }, { answered: 1, correct: 1, rate: 100 }]);
});

test('손든 수: 화면으로 낸 답에 더해 막대와 정답률이 된다. 순위에는 넣지 않는다', () => {
  const answers = { r4: { u1: pick(0), u2: pick(1), gone: pick(1) } };
  const hands = { r4: [3, 0, 5], r5: [1, 2] };
  assert.deepEqual(roundTally('r4', 3, PLAYERS, answers, hands), { counts: [4, 1, 5], total: 10, answered: 2, raised: 8 });
  assert.deepEqual(roundTally('r5', 2, PLAYERS, answers, hands), { counts: [1, 2], total: 3, answered: 0, raised: 3 }, '손만 든 회차');
  assert.deepEqual(roundTally('r4', 3, PLAYERS, answers), { counts: [1, 1, 0], total: 2, answered: 2, raised: 0 }, '손든 수가 없을 때');
  assert.deepEqual(countChoices(answers.r4, 3, PLAYERS, [3, 0, 5]), [4, 1, 5]);
  // 빈칸(NaN), 음수, 소수, 보기보다 많은 칸은 세지 않는다
  assert.deepEqual(countChoices(undefined, 2, PLAYERS, [NaN, -1, 9]), [0, 0]);
  assert.deepEqual(countChoices(undefined, 2, PLAYERS, [1.5, 2]), [0, 2]);

  // QUIZ[1] 의 정답은 0번 보기다
  assert.deepEqual(accuracy([QUIZ[1]], PLAYERS, answers, 4, hands), [{ answered: 10, correct: 4, rate: 40 }]);
  assert.deepEqual(standings([QUIZ[1]], PLAYERS, answers, 4).map((s) => s.correct), [1, 0, 0, 0]);
});

test('같은 점수 묶기: 같은 순위는 한 줄에 두고, 3위까지만 추린다', () => {
  const row = (uid: string, correct: number, rank: number) => ({ uid, name: uid, correct, answered: 3, rank });
  const rows = [row('a', 3, 1), row('b', 2, 2), row('c', 2, 2), row('d', 1, 4), row('e', 0, 5)];
  assert.deepEqual(ranks(rows).map((g) => [g.rank, g.correct, g.people.map((p) => p.name)]), [[1, 3, ['a']], [2, 2, ['b', 'c']], [4, 1, ['d']], [5, 0, ['e']]]);
  assert.deepEqual(ranks(rows, 3).map((g) => g.rank), [1, 2], '4위는 빠진다 (2위가 둘이라 3위는 없다)');
  // 한꺼번에 묶인 사람은 자르지 않는다
  assert.deepEqual(ranks([row('a', 1, 1), row('b', 1, 1), row('c', 1, 1), row('d', 1, 1)], 3).map((g) => g.people.length), [4]);
  assert.deepEqual(ranks([]), []);
});

const post = (uid: string, text: string, at: number, hidden = false): Post => ({ uid, text, at, hidden });

test('의견의 벽: 낸 차례로, 방에 없는 사람의 것은 빼고, 가린 것은 표시와 함께 남긴다', () => {
  const posts = { u2_0: post('u2', '둘째', 2), u1_0: post('u1', '첫째', 1), gone_0: post('gone', '나간 사람', 0), u1_1: post('u1', '가린 것', 3, true) };
  assert.deepEqual(wall(posts, PLAYERS).map((w) => [w.id, w.name, w.post.hidden]), [['u1_0', '3번', false], ['u2_0', '해모둠', false], ['u1_1', '3번', true]]);
});

test('낱말 세기: 둘 이상의 의견에 나온 낱말만, 한 의견에서는 한 번만, 가린 의견은 빼고 센다', () => {
  const posts = {
    u1_0: post('u1', '밧줄로 끌었어요', 1),
    u2_0: post('u2', '밧줄 과 통나무 통나무', 2),
    u3_0: post('u3', '통나무를 깔고 밧줄 을 썼어요', 3),
    u4_0: post('u4', '통나무 밧줄 비밀', 4, true),
    gone_0: post('gone', '밧줄 통나무', 5),
    u1_1: post('u1', '그리고 그래서 우리', 6),
  };
  // '밧줄로'·'통나무를' 은 '밧줄'·'통나무' 가 홀로 나온 곳이 있어서 합쳐진다
  assert.deepEqual(wordCounts(posts, PLAYERS), [{ word: '밧줄', count: 3 }, { word: '통나무', count: 2 }]);
  assert.deepEqual(wordCounts({}, PLAYERS), []);
  // 조사를 뗀 꼴이 따로 나오지 않으면 합치지 않는다 ('고양이'의 '이'를 떼지 않는다)
  const cats = { u1_0: post('u1', '고양이 좋아요', 1), u2_0: post('u2', '고양이 귀여워요', 2) };
  assert.deepEqual(wordCounts(cats, PLAYERS), [{ word: '고양이', count: 2 }]);
  assert.equal(wordCounts(posts, PLAYERS, 1).length, 1);
});

// ───────────────────────── CSV ─────────────────────────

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

test('퀴즈 CSV: 사람마다 한 줄, 문제마다 한 줄. 순위를 보여 주지 않는 묶음은 순위와 맞힌 수를 뺀다', () => {
  const players = { u1: player('3번', 10), u2: player('=해모둠', 20) };
  const answers = { r0: { u1: pick(0), u2: pick(1) }, r1: { u1: pick(0) } };
  const lines = quizCsv(QUIZ.slice(0, 2), players, answers).replace('\ufeff', '').split('\r\n');
  assert.deepEqual(lines, [
    '별명,순위,맞힌 문제 수,1번 고른 보기,1번 결과,2번 고른 보기,2번 결과',
    `3번,1,2,${MARK.yes} 맞다,${MARK.yes},돌,${MARK.yes}`,
    `'=해모둠,2,0,${MARK.no} 아니다,${MARK.no},,`,
    '',
    '문제,물음,정답,답한 사람,맞힌 사람,정답률(%)',
    `1번,돌탑은 돌을 쌓아 만든다.,${MARK.yes} 맞다,2,1,50`,
    '2번,돌탑을 만드는 것은?,돌,1,1,100',
    '',
  ]);
  const plain = quizCsv(QUIZ.slice(0, 2), players, answers, false).replace('\ufeff', '').split('\r\n');
  assert.equal(plain[0], '별명,1번 고른 보기,1번 결과,2번 고른 보기,2번 결과');
  assert.equal(plain[1], `3번,${MARK.yes} 맞다,${MARK.yes},돌,${MARK.yes}`);
});

test('투표 CSV 는 누가 무엇을 골랐는지 적지 않는다. 의견 CSV 는 가렸는지를 적는다', () => {
  const players = { u1: player('3번', 10), u2: player('해모둠', 20) };
  const poll = pollCsv('어느 쪽?', ['찬성', '반대'], players, { r0: { u1: pick(0), u2: pick(0), gone: pick(1) } });
  assert.equal(poll, '\ufeff물음,어느 쪽?\r\n투표한 사람,2\r\n\r\n보기,표 수,비율(%)\r\n찬성,2,100\r\n반대,0,0\r\n');
  assert.ok(!poll.includes('3번') && !poll.includes('해모둠'));
  const board = boardCsv('어떻게?', players, { u1_0: post('u1', '밧줄, 통나무', 1), u2_0: post('u2', '가린 글', 2, true) });
  assert.equal(board, '\ufeff주제,어떻게?\r\n\r\n별명,의견,가림\r\n3번,"밧줄, 통나무",\r\n해모둠,가린 글,가림\r\n');
});

test('CSV 파일 이름', () => {
  assert.equal(csvName('quiz', 'ABC234', new Date(2026, 11, 5)), '함께하기_실시간퀴즈_ABC234_2026-12-05.csv');
  assert.equal(csvName('poll', 'ABC234', new Date(2027, 0, 20)), '함께하기_바로투표_ABC234_2027-01-20.csv');
  assert.equal(csvName('board', 'ABC234', new Date(2027, 0, 20)), '함께하기_의견모으기_ABC234_2027-01-20.csv');
});

// ───────────────────────── 문제 묶음 ─────────────────────────

const ITEMS: SourceItem[] = [
  { type: 'ox', q: '맞는 말이다.', explain: '풀이 하나', answer: true },
  { type: 'ox', q: '틀린 말이다.', explain: '풀이 둘', answer: false },
  { type: 'choice', q: '셋 가운데 둘째', explain: '풀이 셋', answer: 2, choices: ['가', '나', '다'] },
  { type: 'short', q: '써넣기', explain: '풀이 넷', answer: '답' },
];

test('문제 묶음: ○/× 와 고르기만 가져오고 써넣는 문항은 뺀다. 정답은 0부터 센다', () => {
  const { questions, skipped } = toQuestions(ITEMS);
  assert.equal(skipped, 1);
  assert.deepEqual(questions, [
    { kind: 'ox', text: '맞는 말이다.', choices: [...OX_CHOICES], answer: 0, explain: '풀이 하나' },
    { kind: 'ox', text: '틀린 말이다.', choices: [...OX_CHOICES], answer: 1, explain: '풀이 둘' },
    { kind: 'choice', text: '셋 가운데 둘째', choices: ['가', '나', '다'], answer: 1, explain: '풀이 셋' },
  ]);
  // 정답이 보기 밖이면 가져오지 않는다
  assert.deepEqual(toQuestions([{ type: 'choice', q: 'q', explain: '', answer: 4, choices: ['가', '나', '다'] }]), { questions: [], skipped: 1 });
  const head = { id: '5-2/1/01#1', title: '시험용 한 차시', course: '5학년 2학기 1단원 1차시', scored: true, draft: false };
  assert.equal(toQuizSet(head, ITEMS)?.questions.length, 3);
  assert.equal(toQuizSet(head, ITEMS)?.skipped, 1);
  assert.equal(toQuizSet(head, [ITEMS[3]]), undefined, '가져올 문제가 없으면 목록에 올리지 않는다');
});

test('문제 묶음 읽기: 꼴이 다른 칸은 버리고 화면은 멈추지 않는다', () => {
  const head = { id: 'a#1', title: '제목', course: '과정', scored: true, draft: true };
  const good = toQuizSet(head, ITEMS)!;
  assert.deepEqual(readQuizSets([good]), [good]);
  assert.deepEqual(readQuizSets(null), []);
  assert.deepEqual(readQuizSets({ sets: [good] }), []);
  assert.deepEqual(readQuizSets('[]'), []);
  const bad = [
    { ...good, questions: [] },
    { ...good, scored: 'yes' },
    { ...good, questions: [{ ...good.questions[0], answer: 5 }] },
    { ...good, questions: [{ ...good.questions[0], kind: 'short' }] },
    { ...good, questions: [{ ...good.questions[0], text: '가'.repeat(81) }] },
    { ...good, questions: [{ ...good.questions[2], choices: ['가'] }] },
    null,
    7,
  ];
  assert.deepEqual(readQuizSets([...bad, good]), [good]);
  assert.equal(readQuizSets([{ ...good, skipped: 'x' }])[0].skipped, 0);
});

// ───────────────────────── 받은 값 읽기 ─────────────────────────

test('받은 값 읽기: 서버가 묶음으로 돌려준 배열을 펴고, 빈 배열이 사라진 자리를 채운다', () => {
  assert.deepEqual(readMeta({ host: 'h', mode: 'quiz', createdAt: 5, more: 1 }), { host: 'h', mode: 'quiz', createdAt: 5 });
  assert.equal(readMeta({ host: 'h', mode: 'chat', createdAt: 5 }), null);
  assert.equal(readMeta({ host: '', mode: 'quiz', createdAt: 5 }), null);
  assert.equal(readMeta(null), null);

  // 서버는 [0, 0, 1] 을 그대로 주기도 하고 { "0": …, "2": … } 로 주기도 한다. 빈 배열(choices: [])은 아예 없다.
  const board = readState({ phase: 'live', index: 0, total: 1, round: 'r0', revealed: false, closed: false, q: { kind: 'board', text: '주제' } });
  assert.deepEqual(board?.q, { kind: 'board', text: '주제', choices: [] });
  const sparse = readState({ phase: 'ended', index: 0, total: 1, round: 'r0', revealed: true, closed: true, q: { kind: 'poll', text: '물음', choices: { 0: '가', 1: '나', 2: '다' } }, counts: { 0: 2, 2: 1 } });
  assert.deepEqual(sparse?.q?.choices, ['가', '나', '다']);
  assert.deepEqual(sparse?.counts, [2, 0, 1]);
  assert.deepEqual(readState({ phase: 'lobby' }), { phase: 'lobby', index: 0, total: 1, round: 'r0', revealed: false, closed: false });
  assert.equal(readState({ phase: 'paused' }), null);
  assert.equal(readState(undefined), null);
  // 없는 칸은 열쇠도 없다 (서버에 undefined 를 쓰면 오류가 난다)
  assert.ok(!('q' in readState({ phase: 'lobby' })!) && !('answer' in readState({ phase: 'lobby' })!) && !('counts' in readState({ phase: 'lobby' })!));

  assert.deepEqual(readPlayer({ nickname: '3번', joinedAt: 4 }), { nickname: '3번', joinedAt: 4 });
  assert.equal(readPlayer({ nickname: '' }), null);
  assert.deepEqual(readPost({ uid: 'u', text: '글', at: 1, hidden: true }), { uid: 'u', text: '글', at: 1, hidden: true });
  assert.deepEqual(readPost({ uid: 'u', text: '글' }), { uid: 'u', text: '글', at: 0, hidden: false });
  assert.equal(readPost({ uid: 'u' }), null);
  assert.deepEqual(readMap({ a: { nickname: '가' }, b: 3, c: null }, readPlayer), { a: { nickname: '가', joinedAt: 0 } });
  assert.deepEqual(readAnswers({ r0: { u1: { choice: 1, at: 2 }, u2: { choice: -1 } }, r1: 'x' }), { r0: { u1: { choice: 1, at: 2 } }, r1: {} });
  assert.deepEqual(readAnswers(null), {});
});

// ───────────────────────── 안내 글 ─────────────────────────

test('안내 글: 연습 모드라는 사실을 화면마다 말하고, 회사의 서비스 이름과 영어를 쓰지 않는다', () => {
  for (const key of ['practice', 'practiceJoin', 'practiceNotFound', 'practiceSite'] as const) assert.match(LIVE_COPY[key], /연습 모드/, key);
  const flat = (o: object): string[] => Object.values(o).flatMap((v) => (typeof v === 'string' ? [v] : flat(v as object)));
  const all = flat(LIVE_COPY);
  assert.ok(all.length >= 11, `안내 글이 ${all.length}개뿐입니다`);
  for (const text of all) {
    assert.match(text, /[다요시]\.$/, text);
    // QR 말고는 영어를 쓰지 않는다. 아이도 읽는 화면이다.
    assert.ok(!/[A-Za-z]/.test(text.replace('QR', '')), text);
    assert.ok(!/파이어베이스|구글|!/.test(text), text);
  }
});
