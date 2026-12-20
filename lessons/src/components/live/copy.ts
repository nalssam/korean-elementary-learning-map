// 함께하기의 세 갈래를 한 줄로 알리는 글. 첫 화면(/live/)과 교사 화면의 갈래 고르기가 같은 글을 쓴다.
import type { Mode } from '#lib/live/model.ts';

export const MODE_TEXT = {
  quiz: '문제를 TV에 띄우면 학생이 휴대폰의 큰 단추로 답합니다. 정답을 공개하면 결과가 막대로 나옵니다.',
  poll: '찬성과 반대, 점수처럼 생각이 갈리는 것을 묻습니다. 고르는 대로 막대가 움직입니다.',
  board: '한 줄 의견을 모아 TV에 큰 카드로 붙입니다. 여러 의견에 나온 낱말도 세어 줍니다.',
} as const satisfies Record<Mode, string>;
