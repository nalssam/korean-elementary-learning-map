// 학생 페이지의 작은 셈(src/components/play/logic.ts): 단답 채점, 놓은 카드의 채점, 빌드마다 같은 섞기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradePlaced, judgeShort, markShort, nextOrder, normalizeShort, shuffledOrder } from '#src/components/play/logic.ts';
import type { Placed } from '#src/components/play/logic.ts';

test('단답 채점: 앞뒤 공백을 떼고 안쪽 공백을 모두 없앤 뒤 answer·accept 와 견준다 (9절)', () => {
  assert.equal(normalizeShort('  13 92 \n'), '1392');
  assert.equal(normalizeShort('네\t가지'), '네가지');
  assert.ok(markShort(' 13 92 ', '1392'));
  assert.ok(markShort('1392년', '1392', ['1392년']));
  assert.ok(markShort('4 가지', '네 가지', ['4', '4가지', '넷']));
  assert.ok(markShort('네가지', '네 가지'), 'answer 쪽의 빈칸도 없앤 뒤 견준다');
  assert.ok(!markShort('1393', '1392', ['1392년']));
  assert.ok(!markShort('   ', '1392'), '빈 답은 맞지 않는다');
  assert.ok(!markShort('', '', []), '빈 답은 정답이 비어 있어도 맞지 않는다');
  // 끝에 붙은 . ! ? 와 답 뒤의 '이요'·'입니다'는 떼고 견준다 (9절)
  assert.equal(normalizeShort('유물입니다.'), normalizeShort('유물'));
  assert.equal(normalizeShort('유물.'), '유물');
  assert.equal(normalizeShort('유물이요!'), '유물');
  assert.equal(normalizeShort('유물 입니다 ?'), '유물');
  assert.equal(normalizeShort('1392년?!'), '1392년');
  assert.ok(markShort('유물.', '유물'));
  assert.ok(markShort('고인돌이요', '고인돌'));
  assert.ok(markShort('1392 입니다.', '1392'));
  // 떼고 나면 빈 글이 되는 것은 그대로 둔다
  assert.equal(normalizeShort('입니다'), '입니다');
  assert.equal(normalizeShort('?'), '?');
  assert.ok(!markShort('.', '', []), '문장부호만 쓴 답은 맞지 않는다');
  // 9절이 정한 것 말고는 바꾸지 않는다 (가운데 문장부호, 끝이 아닌 '입니다', 글자 모양)
  assert.ok(!markShort('13.92', '1392'));
  assert.ok(!markShort('유물입니다만', '유물'));
  assert.ok(!markShort('ABC', 'abc'));
});

test('단답 채점: 흔한 끝말(입니다·이에요·이예요·예요·이요·요·이야·야·이다)은 떼고 견준다 (R28, 9절)', () => {
  for (const said of ['유물이에요', '유물이다', '유물예요', '유물이야', '유물요', '유 물 입니다.', '유물이에요!', '유물야', '유물이요?', ' 유물 ', '유물이예요', '유물 이예요.']) {
    assert.ok(markShort(said, '유물'), `'${said}' 는 '유물' 로 맞아야 합니다`);
    assert.equal(normalizeShort(said), '유물', said);
  }
  // 긴 끝말부터 뗀다 ('이에요' 를 '요' 하나로 떼지 않는다)
  assert.equal(normalizeShort('고인돌이에요'), '고인돌');
  // 끝말만 쓴 답은 아무것도 아닌 글로 줄이지 않는다. 그래서 맞는 답이 되지 않는다.
  for (const only of ['입니다', '요', '이에요', '야', '이다.']) {
    assert.ok(normalizeShort(only).length > 0, only);
    assert.ok(!markShort(only, '유물'), `'${only}' 가 맞는 답이 되었습니다`);
  }
  assert.equal(normalizeShort('입니다'), '입니다');
  assert.equal(normalizeShort('요'), '요');
  // 틀린 낱말은 끝말을 떼어도 틀린다
  for (const wrong of ['유적이에요', '유적입니다', '유적요', '돌이다', '유물들이에요', '유적이예요']) assert.ok(!markShort(wrong, '유물'), wrong);
  // 정답 쪽 끝말은 떼지 않는다: '가야' 의 '야' 는 끝말이 아니다
  assert.ok(markShort('가야', '가야'));
  assert.ok(markShort('가야예요', '가야'));
  assert.ok(markShort('가야요.', '가야'));
  assert.ok(!markShort('가', '가야'), "'가' 가 '가야' 로 맞았습니다");
  // 정답이 '이'로 끝나는 낱말이어도 '요'나 '예요'만 떼면 맞는다
  assert.ok(markShort('거북이요', '거북이'));
  assert.ok(markShort('거북이예요', '거북이'));
  // accept 에 끝말을 적은 옛 명세도 그대로 맞는다
  assert.ok(markShort('유물입니다', '유물', ['유물입니다']));
});

test('단답을 받는 법: 한글 글자판이 아닌 것과 낱자 하나만 다른 것은 채점하기 전에 알려 줄 수 있게 가린다', () => {
  assert.equal(judgeShort('유물이예요', '유물'), 'right');
  assert.equal(judgeShort('유적', '유물'), 'wrong');
  // 글자판을 바꾸지 않고 '유물'·'1392년'을 친 것
  assert.equal(judgeShort('dbanf', '유물'), 'latin');
  assert.equal(judgeShort(' DB anf. ', '유물'), 'latin');
  assert.equal(judgeShort('1392sus', '1392', ['1392년']), 'latin');
  // 정답이나 accept 에 영어가 있으면 영어 답도 채점한다
  assert.equal(judgeShort('gps', 'GPS'), 'wrong');
  assert.equal(judgeShort('usa', '미국', ['USA']), 'wrong');
  assert.equal(judgeShort('USA', '미국', ['USA']), 'right');
  // 숫자만, 한글이 섞인 것은 글자판 탓이 아니다
  assert.equal(judgeShort('1393', '1392'), 'wrong');
  assert.equal(judgeShort('유물a', '유물'), 'wrong');
  // 낱자 하나만 다른 것: 가운뎃소리, 끝소리가 빠진 것, 끝말이 붙은 것, accept 에 있는 것
  for (const typo of ['유믈', '유무', '유뮬', '유믈이에요.']) assert.equal(judgeShort(typo, '유물'), 'near', typo);
  assert.equal(judgeShort('백재', '고구려', ['백제']), 'near');
  // 글자 수가 다르거나, 한 글자가 통째로 다르거나, 두 글자가 다르면 그냥 틀린 답이다
  for (const wrong of ['유', '유물관', '유적', '우믈', '물', '1물']) assert.equal(judgeShort(wrong, '유물'), 'wrong', wrong);
  assert.equal(judgeShort('', '유물'), 'wrong');
});

test('놓은 카드의 채점: 번호가 아니라 아이에게 보이는 글로 견준다. 까닭은 놓은 자리의 것이다', () => {
  // 짝 맞추기: 오른쪽 글이 같은 카드 둘(0·1)을 바꾸어 놓아도 맞다. 그 자리(칸)의 카드 번호가 나온다.
  const era = (at: string[]): Placed[] => ['신석기 시대', '신석기 시대', '청동기 시대'].map((face, i) => ({ face, answer: String(i), at: at[i] }));
  assert.deepEqual(gradePlaced(era(['0', '1', '2'])), [0, 1, 2]);
  assert.deepEqual(gradePlaced(era(['1', '0', '2'])), [1, 0, 2]);
  // 정말 틀린 것은 틀린다: 글이 다른 카드를 바꾸어 놓으면 그 둘만
  assert.deepEqual(gradePlaced(era(['2', '1', '0'])), [-1, 1, -1]);
  assert.deepEqual(gradePlaced(era(['1', '2', '0'])), [1, -1, -1]);
  // 글이 같아도 그림이 다르면 아이가 가릴 수 있으므로 바꾸어 놓으면 틀린다
  const pics: Placed[] = [{ face: '돌\n/a.jpg', answer: 'a', at: 'b' }, { face: '돌\n/b.jpg', answer: 'b', at: 'a' }];
  assert.deepEqual(gradePlaced(pics), [-1, -1]);
  // 분류하기: 와야 할 장수보다 많이 넣으면 남는 것은 틀린다
  const two = (at: [string, string]): Placed[] => [{ face: '돌', answer: 'a', at: at[0] }, { face: '돌', answer: 'b', at: at[1] }];
  assert.deepEqual(gradePlaced(two(['b', 'a'])), [1, 0]);
  assert.deepEqual(gradePlaced(two(['b', 'b'])), [-1, 1]);
  // 앞서 '맞음'을 받아 움직일 수 없는 카드는 나중에 온 카드에게 자리를 내주지 않는다 (제 번호가 맞는 카드가 와도)
  assert.deepEqual(gradePlaced([{ face: '돌', answer: 'a', at: 'b', ok: true }, { face: '돌', answer: 'b', at: 'b' }]), [1, -1]);
  // 차례 맞추기: 같은 줄이 둘이면 둘을 바꾸어도 맞다
  assert.deepEqual(gradePlaced(['반죽한다', '그늘에 말린다', '굽는다', '그늘에 말린다'].map((face, i) => ({ face, answer: String(i), at: String([0, 3, 2, 1][i]) }))), [0, 3, 2, 1]);
});

test('섞기: 씨앗이 같으면 늘 같은 차례이고, 모든 번호가 한 번씩 나오며, 처음 차례 그대로 나오지 않는다', () => {
  for (const n of [2, 3, 4, 8, 12]) {
    for (const seed of ['5-2/1/01#sort', '5-2/1/05#order', 'a', '']) {
      const a = shuffledOrder(n, seed);
      assert.deepEqual(a, shuffledOrder(n, seed));
      assert.deepEqual([...a].sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i));
      assert.ok(a.some((v, i) => v !== i), `${n}개 ${seed}: 섞이지 않았습니다`);
    }
  }
  assert.deepEqual(shuffledOrder(1, 'x'), [0]);
  assert.notDeepEqual(shuffledOrder(12, '5-2/1/01#order'), shuffledOrder(12, '5-2/1/02-03#order'));
});

test('다시 할 때의 섞기: 판마다 앞 판과 다른 차례이고, 맞는 차례 그대로는 나오지 않는다. 씨앗이 같으면 늘 같다', () => {
  const solved = (o: number[]) => o.every((v, i) => v === i);
  for (const seed of ['5-2/1/01#sort', '5-2/1/02-03#place', '가', '']) {
    for (const n of [2, 3, 4, 6, 12]) {
      let prev = shuffledOrder(n, seed);
      for (let round = 2; round <= 12; round++) {
        const now = nextOrder(prev, seed, round);
        assert.deepEqual([...now].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i), `${seed} ${n}장 ${round}판`);
        assert.notDeepEqual(now, prev, `${seed} ${n}장 ${round}판: 앞 판과 같은 차례`);
        if (n > 2) assert.ok(!solved(now), `${seed} ${n}장 ${round}판: 맞는 차례 그대로`);
        assert.deepEqual(nextOrder(prev, seed, round), now);
        prev = now;
      }
    }
  }
});
