// 학생이 친 글을 고르는 셈과, 퀴즈가 끝난 상태의 셈. 화면도 통로도 없이 함수만 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_ALPHABET, CODE_FIELD_LENGTH, CODE_LENGTH, codeProblem, makeCode, normalizeCode } from '#lib/live/code.ts';
import { LIMIT, endState, openState, reviewRounds, toneOf } from '#lib/live/model.ts';
import type { RoomConfig } from '#lib/live/model.ts';
import { readPlayer, readState } from '#lib/live/read.ts';
import { checkNickname, checkPost, cleanText, numberedNickname, textLength } from '#lib/live/validate.ts';

// ───────────────────────── 한글 자판으로 친 코드 ─────────────────────────

const PLAIN = { Q: 'ㅂ', W: 'ㅈ', E: 'ㄷ', R: 'ㄱ', T: 'ㅅ', Y: 'ㅛ', U: 'ㅕ', I: 'ㅑ', O: 'ㅐ', P: 'ㅔ', A: 'ㅁ', S: 'ㄴ', D: 'ㅇ', F: 'ㄹ', G: 'ㅎ', H: 'ㅗ', J: 'ㅓ', K: 'ㅏ', L: 'ㅣ', Z: 'ㅋ', X: 'ㅌ', C: 'ㅊ', V: 'ㅍ', B: 'ㅠ', N: 'ㅜ', M: 'ㅡ' } as Record<string, string>;
const SHIFT = { ...PLAIN, Q: 'ㅃ', W: 'ㅉ', E: 'ㄸ', R: 'ㄲ', T: 'ㅆ', O: 'ㅒ', P: 'ㅖ' } as Record<string, string>;
const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'], JUNG = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
const PAIR: Record<string, string> = { ㅗㅏ: 'ㅘ', ㅗㅐ: 'ㅙ', ㅗㅣ: 'ㅚ', ㅜㅓ: 'ㅝ', ㅜㅔ: 'ㅞ', ㅜㅣ: 'ㅟ', ㅡㅣ: 'ㅢ', ㄱㅅ: 'ㄳ', ㄴㅈ: 'ㄵ', ㄴㅎ: 'ㄶ', ㄹㄱ: 'ㄺ', ㄹㅁ: 'ㄻ', ㄹㅂ: 'ㄼ', ㄹㅅ: 'ㄽ', ㄹㅌ: 'ㄾ', ㄹㅍ: 'ㄿ', ㄹㅎ: 'ㅀ', ㅂㅅ: 'ㅄ' };
const SPLIT = Object.fromEntries(Object.entries(PAIR).map(([two, one]) => [one, two]));

/** 두벌식 자판이 하는 대로 낱자를 글자로 모은다. lone: 첫소리만 이어 칠 때 겹받침(ㄳ)으로 모으는가 (윈도우는 모으고, 아이폰은 모으지 않는다). */
function typed(code: string, keys: Record<string, string>, lone: boolean): string {
  let out = '', cho = '', jung = '', jong = '';
  const flush = () => {
    if (cho && jung) out += String.fromCodePoint(0xac00 + (CHO.indexOf(cho) * 21 + JUNG.indexOf(jung)) * 28 + JONG.indexOf(jong));
    else out += cho + jung;
    cho = jung = jong = '';
  };
  for (const key of code) {
    const j = keys[key];
    if (!j) { flush(); out += key; continue; }
    if (JUNG.includes(j)) {
      if (jong) {
        // 끝소리였던 것이 다음 글자의 첫소리로 간다
        const last = [...(SPLIT[jong] ?? jong)];
        const next = last.pop()!;
        jong = last.join('');
        flush();
        cho = next;
        jung = j;
      } else if (jung) {
        if (PAIR[jung + j]) jung = PAIR[jung + j];
        else { flush(); jung = j; }
      } else if (SPLIT[cho]) {
        const [a, b] = SPLIT[cho];
        cho = a;
        flush();
        cho = b;
        jung = j;
      } else jung = j;
    } else if (cho && jung) {
      if (!jong && JONG.includes(j)) jong = j;
      else if (jong && PAIR[jong + j]) jong = PAIR[jong + j];
      else { flush(); cho = j; }
    } else if (cho && lone && PAIR[cho + j]) cho = PAIR[cho + j];
    else { flush(); cho = j; }
  }
  flush();
  return out;
}

test('참여 코드: 한글 자판으로 친 코드 이만 개가 모두 바른 코드로 되살아난다', () => {
  // 시험이 흉내 내는 자판부터 맞는지 본다
  assert.equal(typed('ABC234', PLAIN, true), '뮻234');
  assert.equal(typed('RTK', PLAIN, true), 'ㄱ사');
  assert.equal(typed('GKSRMF', PLAIN, false), '한글');
  let hangul = 0;
  for (let i = 0; i < 20_000; i++) {
    const code = makeCode();
    for (const [keys, lone] of [[PLAIN, true], [PLAIN, false], [SHIFT, true]] as const) {
      const seen = typed(code, keys, lone);
      if (seen !== code) hangul++;
      // 이 기기가 낱자를 모으지 않고 풀어 두는 때(NFD)도 같다
      assert.equal(normalizeCode(seen), code, `${code} 를 한글 자판으로 치면 ${seen}`);
      assert.equal(normalizeCode(seen.normalize('NFD')), code, seen);
      assert.equal(codeProblem(seen), undefined, seen);
    }
  }
  assert.ok(hangul > 59_000, '한글이 섞이지 않은 코드만 보았습니다');
});

test('참여 코드: 되살리지 못하는 한글은 자판을 바꾸라고 말하고, 친 글을 다른 코드로 바꾸지 않는다', () => {
  for (const bad of ['가나다라마바', '가나다234', 'ㄱㄴㄷ', '뮻23', '뮻2345', '뮻201', '우리 반']) {
    assert.equal(codeProblem(bad), '한글 자판입니다. 영어 자판으로 바꿔 다시 쳐 봅시다.', bad);
    assert.equal(normalizeCode(bad), bad.replace(/ /g, '').normalize('NFKC'), '친 그대로 둔다');
  }
  // 여섯 번 눌러 바른 코드가 되는 낱말은 코드로 읽는다. 그런 방이 없으면 화면이 '그 코드로 열린 방이 없다'고 말한다.
  assert.equal(normalizeCode('한글'), 'GKSRMF');
  // 영어 자판으로 친 것의 잘못은 그대로 말한다
  assert.match(codeProblem('ABC0') ?? '', /코드에는 숫자 0·1/);
  assert.match(codeProblem('ABC23') ?? '', /지금 5글자입니다/);
});

test('참여 코드: 참여 주소를 통째로 붙여 넣으면 그 안의 코드만 고른다. 칸이 그 글을 자르지 않는다', () => {
  const at = 'https://nalssam-social-cloud.vercel.app/live/join/';
  for (const pasted of [`${at}?code=ABC234`, ` ${at}?code=abc234 `, `${at}?code=ABC234#top`, `${at}?from=qr&code=ABC234`, `${at}?code=${encodeURIComponent('뮻234')}`, 'live/join/?code=ABC-234']) {
    assert.equal(normalizeCode(pasted), 'ABC234', pasted);
    assert.ok(pasted.length <= CODE_FIELD_LENGTH, '칸에서 잘립니다');
  }
  assert.equal(codeProblem(`${at}?code=`), '참여 코드를 넣어 봅시다.');
  assert.match(codeProblem(at) ?? '', /코드에는 숫자 0·1/, '코드가 없는 주소');
  assert.ok(CODE_FIELD_LENGTH > 120 + CODE_LENGTH);
  // 눈에 보이지 않는 글자가 앞뒤에 붙어 와도 된다
  assert.equal(normalizeCode('\u200babc\u00a0234\ufeff'), 'ABC234');
});

// ───────────────────────── 보이지 않는 글자 ─────────────────────────

test('별명과 의견: 눈에 보이는 글자가 하나도 없으면 빈 글이다', () => {
  const blanks = ['', ' ', '\u3000', '\u00a0\t\n', '\u200b', '\u200d', '\u200d\u200d', '\ufeff', '\u2060', '\u3164', '\uffa0', '\u115f\u1160', '\u2800', '\u2800 \u2800', '\u00ad', '\u034f', '\u061c', '\u180e', '\u202e', '\u2066\u2069', '\ufe0f', '\u{e0100}', '\u3164\u3164\u3164'];
  for (const blank of blanks) {
    const name = `U+${[...blank].map((c) => c.codePointAt(0)!.toString(16)).join(' ')}`;
    assert.equal(cleanText(blank), '', name);
    assert.deepEqual(checkNickname(blank), { ok: false, message: '별명을 써 봅시다.' }, name);
    assert.deepEqual(checkPost(blank), { ok: false, message: '의견을 써 봅시다.' }, name);
  }
  // 보이는 글자가 하나라도 있으면 그것만 남는다
  assert.equal(cleanText('\u31643번\u3164'), '3번');
  assert.equal(cleanText('해\u200b모\u202e둠'), '해 모 둠');
  for (const ok of ['3번', '.', '!', '가', '1', '○', '가나']) assert.equal(cleanText(ok), ok);
});

test('별명과 의견: 여러 그림을 이어 만든 그림글자는 하나로 남고, 그림 사이가 아닌 이음 글자는 없앤다', () => {
  const whole = {
    가족: '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}', 선생님: '\u{1f469}\u200d\u{1f3eb}', '살빛이 있는 선생님': '\u{1f469}\u{1f3fd}\u200d\u{1f3eb}',
    '무지개 깃발': '\u{1f3f3}\ufe0f\u200d\u{1f308}', '불타는 마음': '\u2764\ufe0f\u200d\u{1f525}', '숫자 자판': '3\ufe0f\u20e3', 태극기: '\u{1f1f0}\u{1f1f7}',
  };
  for (const [name, emoji] of Object.entries(whole)) {
    assert.equal(cleanText(emoji), emoji, name);
    assert.equal(cleanText(`${emoji} 모둠`), `${emoji} 모둠`, name);
  }
  for (const [raw, clean] of [['가\u200d나', '가 나'], ['\u{1f469}\u200d', '\u{1f469}'], ['\u{1f469}\u200d가', '\u{1f469} 가'], ['\u200d\u{1f469}', '\u{1f469}']]) assert.equal(cleanText(raw), clean);
});

test('겹친 별명: 뒤에 번호를 붙이되 이미 쓰는 것은 건너뛰고 10자를 넘지 않는다', () => {
  assert.equal(numberedNickname('해모둠', ['해모둠']), '해모둠 2');
  assert.equal(numberedNickname('해모둠', ['해모둠', '해모둠 2', '해모둠 3']), '해모둠 4');
  assert.equal(numberedNickname('가나다라마바사아자차', []), '가나다라마바사아 2');
  assert.equal(numberedNickname('가나다 라마바 사아', ['가나다 라마바 2']), '가나다 라마바 3', '자른 자리의 빈칸은 뗀다');
  const taken = Array.from({ length: 40 }, (_, i) => (i ? `열글자가되는별명임 ${i + 1}` : '열글자가되는별명임'));
  const next = numberedNickname('열글자가되는별명임', Array.from({ length: 120 }, (_, i) => numberedNickname('열글자가되는별명임', taken.slice(0, i))));
  assert.ok(textLength(next) <= LIMIT.nickname);
  for (const name of ['해모둠', '가나다라마바사아자차', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467} 모둠가나다']) assert.ok(checkNickname(numberedNickname(name, [])).ok, name);
});

// ───────────────────────── 끝난 퀴즈 ─────────────────────────

const QUIZ: Extract<RoomConfig, { mode: 'quiz' }> = { mode: 'quiz', title: '시험', scored: true, questions: [
  { kind: 'ox', text: '물음 하나', choices: ['맞다', '아니다'], answer: 1, explain: '풀이' },
  { kind: 'choice', text: '물음 둘', choices: ['가', '나', '다'], answer: 2 },
  { kind: 'choice', text: '물음 셋', choices: ['라', '마'], answer: 0 },
] };

test('끝난 상태: 푼 문제까지의 물음과 정답만 싣는다. 아직 공개하지 않은 문제와 풀이는 싣지 않는다', () => {
  const all = endState(QUIZ, 2);
  assert.deepEqual(all, {
    phase: 'ended', index: 2, total: 3, round: 'r2', revealed: true, closed: true, scored: true,
    answers: [{ text: '물음 하나', answer: 1, label: '아니다' }, { text: '물음 둘', answer: 2, label: '다' }, { text: '물음 셋', answer: 0, label: '라' }],
  });
  assert.deepEqual(reviewRounds(all), ['r0', 'r1', 'r2']);

  // 둘째 문제 뒤에 그만두었다
  const early = endState({ ...QUIZ, scored: false }, 1, 4);
  assert.deepEqual(early.answers?.map((a) => a.text), ['물음 하나', '물음 둘']);
  assert.ok(!JSON.stringify(early).includes('물음 셋') && !JSON.stringify(early).includes('풀이'));
  assert.equal(early.scored, false);
  // 이어서 한 퀴즈는 회차가 0 부터가 아니다. 학생이 읽을 회차는 문제를 낼 때의 회차와 같다.
  assert.deepEqual(reviewRounds(early), [openState(QUIZ, 0, 4).round, openState(QUIZ, 1, 4).round]);
  assert.deepEqual(reviewRounds(openState(QUIZ, 1)), []);
});

test('끝난 상태 읽기: 서버가 준 꼴을 맞추고, 한 칸이라도 어긋나면 정답 묶음을 통째로 버린다', () => {
  const ended = endState(QUIZ, 2);
  assert.deepEqual(readState(JSON.parse(JSON.stringify(ended))), ended);
  const asMap = { ...ended, answers: Object.fromEntries(ended.answers!.map((a, i) => [String(i), a])) };
  assert.deepEqual(readState(asMap), ended, '배열을 묶음으로 준 것');
  // 가운데가 빠졌는데 당겨 읽으면 남의 문제로 채점한다
  assert.equal(readState({ ...ended, answers: { 0: ended.answers![0], 2: ended.answers![2] } })?.answers, undefined);
  assert.equal(readState({ ...ended, answers: [{ text: '물음', answer: '1', label: '가' }] })?.answers, undefined);
  assert.equal(readState({ ...ended, scored: 'yes' })?.scored, undefined);
});

test('학생 하나 읽기: online 은 이어져 있지 않을 때만 남는다', () => {
  assert.deepEqual(readPlayer({ nickname: '3번', joinedAt: 5, online: false }), { nickname: '3번', joinedAt: 5, online: false });
  for (const online of [true, undefined, null, 'x']) assert.deepEqual(readPlayer({ nickname: '3번', joinedAt: 5, online }), { nickname: '3번', joinedAt: 5 });
});

test('보기의 색: 퀴즈의 보기는 초록(맞음)과 주황(틀림)을 쓰지 않고, 투표는 여섯 색을 모두 쓴다', () => {
  // live.css 의 data-tone: 0 노랑 · 1 초록 · 2 파랑 · 3 보라 · 4 분홍 · 5 주황
  for (const kind of ['choice', 'ox', 'board'] as const) assert.deepEqual([0, 1, 2, 3].map((i) => toneOf(kind, i)), [0, 2, 3, 4]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => toneOf('poll', i)), [0, 1, 2, 3, 4, 5]);
  assert.ok(CODE_ALPHABET.length === 31);
});
