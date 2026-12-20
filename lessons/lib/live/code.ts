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

/** 친 글을 코드 꼴로 고른다: 큰 글자로 바꾸고 빈칸과 붙임표를 뺀다. 글자를 바꿔치기하지는 않는다 (0 을 O 로 고쳐 주지 않는다. 코드에는 둘 다 없다). */
export function normalizeCode(raw: string): string {
  return raw.normalize('NFKC').toUpperCase().replace(/[\s-]+/g, '');
}

export const isCode = (code: string): boolean => VALID.test(code);

/**
 * 친 코드에서 고칠 것. 없으면 undefined.
 * 여섯 글자가 아니면 글자 수를, 코드에 없는 글자가 섞였으면 어느 글자가 없는지를 말한다.
 */
export function codeProblem(raw: string): string | undefined {
  const code = normalizeCode(raw);
  if (!code) return '참여 코드를 넣어 봅시다.';
  if ([...code].some((ch) => !CODE_ALPHABET.includes(ch))) return '코드에는 숫자 0·1 과 글자 O·I·L 이 없습니다. 화면의 코드를 다시 봅시다.';
  if (code.length !== CODE_LENGTH) return `참여 코드는 ${CODE_LENGTH}글자입니다. 지금 ${code.length}글자입니다.`;
  return undefined;
}
