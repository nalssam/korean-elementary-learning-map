// 참여 코드. 학생이 칠판이나 TV 를 보고 휴대폰에 옮겨 치는 여섯 글자다.
// 서로 헷갈리는 글자를 뺐다: 숫자 0 과 글자 O, 숫자 1 과 글자 I·L. 남는 것은 글자 23개와 숫자 8개(2~9), 모두 31개다.
// 31^6 은 8억 8천만 가지쯤이라 한 학교가 하루에 연 방끼리 겹칠 일이 거의 없다. 겹치면 방을 열 때 다시 뽑는다 (transport.createRoom 이 false 를 준다).

/** 코드에 쓰는 글자 */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
const VALID = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** 0 이상 256 미만의 수를 n 개 준다. 기본은 브라우저와 Node 의 crypto 다. 시험에서는 정해진 수를 넣는다. */
export type RandomBytes = (n: number) => Uint8Array;
const cryptoBytes: RandomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

/**
 * 새 참여 코드. 글자마다 고르게 뽑는다.
 * 256 은 31 로 나누어떨어지지 않아서 나머지로만 고르면 앞쪽 글자가 조금 더 자주 나온다. 248(31 × 8) 이상인 수는 버리고 다시 뽑는다.
 */
export function makeCode(random: RandomBytes = cryptoBytes): string {
  const top = 256 - (256 % CODE_ALPHABET.length);
  let out = '';
  while (out.length < CODE_LENGTH) {
    for (const b of random(CODE_LENGTH * 2)) {
      if (b >= top) continue;
      out += CODE_ALPHABET[b % CODE_ALPHABET.length];
      if (out.length === CODE_LENGTH) break;
    }
  }
  return out;
}

// 한글 자판(두벌식)으로 친 낱자 → 같은 자리의 영어 글자. 유니코드가 낱자를 늘어놓은 차례 그대로 적었다: 첫소리 U+1100, 가운뎃소리 U+1161, 끝소리 U+11A8 부터.
// 겹낱자는 두 번 누른 것이라 두 글자다 (ㅘ = ㅗ + ㅏ = HK). 된소리(ㄲ)는 큰 글자 한 번이다. 코드에는 큰 글자뿐이라 가리지 않는다.
const KEYS: readonly (readonly [number, readonly string[]])[] = [
  [0x1100, 'R R S E E F A Q Q T T D W W C Z X V G'.split(' ')],
  [0x1161, 'K O I O J P U P H HK HO HL Y N NJ NP NL B M ML L'.split(' ')],
  [0x11a8, 'R R RT S SW SG E F FR FA FQ FT FX FV FG A Q QT T T D W C Z X V G'.split(' ')],
  // 홀로 친 ㅀ 과 ㅄ 은 이 자리로 풀린다
  [0x111a, ['FG']],
  [0x1121, ['QT']],
];
const HANGUL = /\p{Script=Hangul}/u;

/** 한글 자판으로 친 글을 영어 자판으로 친 것처럼 되돌린다: '뮻234' → 'ABC234'. 한글이 아닌 글자는 그대로 둔다. */
const fromHangulKeys = (text: string): string => [...text.normalize('NFKD')].map((ch) => {
  const at = ch.codePointAt(0)!;
  for (const [first, keys] of KEYS) if (at >= first && at < first + keys.length) return keys[at - first];
  return ch;
}).join('');

/** 참여 코드 칸에 받는 글자 수 (maxlength). 참여 주소를 통째로 붙여 넣어도 잘리지 않게 넉넉히 둔다. */
export const CODE_FIELD_LENGTH = 200;

/** 붙여 넣은 참여 주소에서 코드가 든 자리(?code= 뒤)만 고른다. 주소가 아니면 친 글 그대로다. */
function picked(raw: string): string {
  const at = raw.indexOf('?');
  return (at < 0 ? null : new URLSearchParams(raw.slice(at + 1).split('#')[0]).get('code')) ?? raw;
}

/**
 * 친 글을 코드 꼴로 고른다: 참여 주소면 코드 자리만 남기고, 큰 글자로 바꾸고, 빈칸·붙임표·보이지 않는 글자를 뺀다.
 * 한글 자판으로 친 것이면 같은 자리의 영어 글자로 되살린다. 되살린 것이 바른 코드일 때만 바꾸고, 아니면 친 그대로 둔다.
 * 틀린 글자를 다른 글자로 고쳐 주지는 않는다 (0 을 O 로 바꾸지 않는다. 코드에는 둘 다 없다).
 */
export function normalizeCode(raw: string): string {
  const text = picked(raw).normalize('NFKC').toUpperCase().replace(/[\s\p{Default_Ignorable_Code_Point}-]+/gu, '');
  if (!HANGUL.test(text)) return text;
  const typed = fromHangulKeys(text);
  return isCode(typed) ? typed : text;
}

export const isCode = (code: string): boolean => VALID.test(code);

/**
 * 친 코드에서 고칠 것. 없으면 undefined.
 * 한글이 남아 있으면 자판을 바꾸라고, 코드에 없는 글자가 섞였으면 어느 글자가 없는지를, 여섯 글자가 아니면 글자 수를 말한다.
 */
export function codeProblem(raw: string): string | undefined {
  const code = normalizeCode(raw);
  if (!code) return '참여 코드를 넣어 봅시다.';
  if (HANGUL.test(code)) return '한글 자판입니다. 영어 자판으로 바꿔 다시 쳐 봅시다.';
  if ([...code].some((ch) => !CODE_ALPHABET.includes(ch))) return '코드에는 숫자 0·1 과 글자 O·I·L 이 없습니다. 화면의 코드를 다시 봅시다.';
  if (code.length !== CODE_LENGTH) return `참여 코드는 ${CODE_LENGTH}글자입니다. 지금 ${code.length}글자입니다.`;
  return undefined;
}
