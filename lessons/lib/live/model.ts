// 함께하기(실시간 퀴즈·바로 투표·의견 모으기)가 주고받는 값의 꼴과 이름표.
// 파일을 읽지 않고 브라우저의 것도 쓰지 않는다. 화면 스크립트, 두 가지 통로(transport), 시험이 모두 이 꼴을 쓴다.
//
// 방 하나의 자료 (실시간 서버에서는 rooms/<코드> 아래. backend/firebase/database.rules.json 이 같은 꼴을 지킨다):
//   meta                  방을 연 교사의 익명 id, 갈래, 연 시각
//   state                 지금 화면: 대기·진행·마무리, 몇 번째 물음인지, 정답을 공개했는지, 받기를 마쳤는지
//   players/<id>          별명, 들어온 시각, 지금 이어져 있는지
//   answers/<회차>/<id>   고른 보기, 낸 시각 (한 번만 쓴다)
//   posts/<id>_<칸>       의견 글(60자까지), 가렸는지
// 정답은 state 에 공개한 뒤에만 실린다. 그 전에는 교사의 기기에만 있다.
// 방 밖에는 색인 하나가 있다: expiry/<코드> = 방을 연 시각. 닫지 않고 남은 방을 다음에 방을 여는 화면이 찾아 지우는 데 쓴다 (firebase.ts).

/** 세 가지 갈래 */
export const MODES = ['quiz', 'poll', 'board'] as const;
export type Mode = (typeof MODES)[number];
export const MODE_LABEL = { quiz: '실시간 퀴즈', poll: '바로 투표', board: '의견 모으기' } as const satisfies Record<Mode, string>;
export const isMode = (v: unknown): v is Mode => typeof v === 'string' && (MODES as readonly string[]).includes(v);

/** 방은 연 지 12시간이 지나면 더 쓸 수 없다 (쓰기를 받지 않는다) */
export const ROOM_TTL_MS = 12 * 60 * 60 * 1000;

/** 글의 길이와 개수. 화면의 입력 칸, 검사(validate.ts), 서버 규칙이 같은 값을 쓴다. */
export const LIMIT = {
  /** 별명 */
  nickname: 10,
  /** 의견 한 편 */
  post: 60,
  /** 한 사람이 낼 수 있는 의견의 수 */
  postsEach: 5,
  /** 물음(퀴즈 문제, 투표 물음, 의견 주제) */
  question: 80,
  /** 퀴즈의 보기 */
  choice: 30,
  choicesMin: 2,
  choicesMax: 4,
  /** 투표의 보기 */
  option: 20,
  optionsMin: 2,
  optionsMax: 6,
  /** 직접 쓰는 퀴즈의 문제 수 */
  questions: 20,
  /** 정답 공개 뒤에 보여 주는 풀이 */
  explain: 200,
} as const;

export interface RoomMeta {
  /** 방을 연 교사의 익명 id */
  host: string;
  mode: Mode;
  /** 연 시각 (ms) */
  createdAt: number;
}

/** 학생 화면에 보여 주는 물음. 정답은 들어 있지 않다. */
export interface Shown {
  /** choice: 보기에서 고르기 · ox: 맞다/아니다 · poll: 투표 · board: 의견 쓰기 */
  kind: 'choice' | 'ox' | 'poll' | 'board';
  text: string;
  /** 보기 (의견 쓰기에는 없다) */
  choices: string[];
}

/** 퀴즈가 끝난 뒤 학생 화면에 보내는 문제 하나: 물음과 정답 */
export interface Reviewed {
  text: string;
  /** 정답인 보기의 차례 (0부터) */
  answer: number;
  /** 정답인 보기의 글 */
  label: string;
}

export interface RoomState {
  /** lobby: 대기 · live: 진행 · ended: 마무리 */
  phase: 'lobby' | 'live' | 'ended';
  /** 지금 물음의 차례 (0부터). 투표와 의견 모으기는 늘 0 */
  index: number;
  /** 물음의 수 */
  total: number;
  /** 답을 모으는 회차의 이름 ("r0"). answers/<회차> 의 열쇠다. 한 방에서 물음을 이어 내면 회차도 이어서 센다 (openState). */
  round: string;
  /** 정답(퀴즈)이나 결과(투표)를 학생에게 공개했는가 */
  revealed: boolean;
  /** 답·표·의견을 더 받지 않는가 */
  closed: boolean;
  /** 지금 보여 주는 물음. 대기 중에는 없다. */
  q?: Shown;
  /** 정답인 보기의 차례 (0부터). 공개한 뒤에만 있다. */
  answer?: number;
  /** 보기마다 고른 사람 수. 공개한 뒤에만 있다. */
  counts?: number[];
  /** 퀴즈가 끝난 뒤에만: 푼 문제의 물음과 정답 (푼 차례대로). 학생 화면이 제 답을 다시 읽어 저마다 센다. 순위는 싣지 않는다. */
  answers?: Reviewed[];
  /** 퀴즈가 끝난 뒤에만: 맞힌 수를 학생 화면에 보여도 되는가. false 이면 다시 볼 문제만 보인다 (무게가 있는 차시). */
  scored?: boolean;
}

export interface Player {
  nickname: string;
  joinedAt: number;
  /** false 이면 지금은 이어져 있지 않다 (화면을 닫았거나 인터넷이 끊겼다). 없으면 이어져 있다. */
  online?: boolean;
}

export interface Answer {
  /** 고른 보기의 차례 (0부터) */
  choice: number;
  at: number;
}

export interface Post {
  /** 쓴 사람의 익명 id */
  uid: string;
  text: string;
  at: number;
  /** 교사가 가렸는가 */
  hidden: boolean;
}

/** 내가 낸 의견. 몇 번째 칸에 냈는지를 함께 지닌다 (교사가 지운 칸이 있으면 칸 번호가 띄엄띄엄이다). */
export interface MyPost extends Post {
  /** 0부터 LIMIT.postsEach - 1 */
  slot: number;
}

/** 퀴즈 문제 하나. 교사의 기기에만 있다. */
export interface Question {
  kind: 'choice' | 'ox';
  text: string;
  /** 보기. ox 는 [맞다, 아니다] 둘이다. */
  choices: string[];
  /** 정답인 보기의 차례 (0부터) */
  answer: number;
  /** 정답을 공개한 뒤 교사 화면에 보여 주는 풀이 */
  explain?: string;
}

/** 차시의 확인 퀴즈에서 가져온 문제 묶음 (/live/sets.json 의 한 칸) */
export interface QuizSet {
  /** "5-2/1/01#1" (묶음 id # 차시 번호) */
  id: string;
  /** 차시의 제목 */
  title: string;
  /** "5학년 2학기 1단원 1차시" */
  course: string;
  /** false 이면 순위와 점수를 보여 주지 않는다 (무게가 있는 차시) */
  scored: boolean;
  /** 검수 전 초안인가 (미리 보기 빌드에서만 true 가 나온다) */
  draft: boolean;
  /** 가져오지 못한 문항의 수 (답을 써넣는 문항) */
  skipped: number;
  questions: Question[];
}

/** 교사가 준비한 것. 방을 열 때 정해지고 교사의 기기에만 둔다. */
export type RoomConfig =
  | { mode: 'quiz'; title: string; scored: boolean; questions: Question[] }
  | { mode: 'poll'; question: string; options: string[] }
  | { mode: 'board'; prompt: string };

/** 회차의 이름. 퀴즈는 문제마다 하나, 투표와 의견 모으기는 하나씩 쓴다. */
export const roundKey = (index: number): string => `r${index}`;
/** 의견의 열쇠: 쓴 사람의 id 와 칸 번호(0부터 LIMIT.postsEach - 1). 서버 규칙이 이 꼴로 한 사람의 의견 수를 묶는다. */
export const postKey = (uid: string, slot: number): string => `${uid}_${slot}`;
/**
 * 다음 의견을 낼 칸: 비어 있는 첫 칸. 다섯 칸을 모두 썼으면 -1.
 * 낸 편수를 그대로 칸 번호로 쓰면, 교사가 앞의 하나를 지운 뒤에는 이미 쓴 칸을 가리켜 다시는 내지 못한다.
 */
export function freeSlot(mine: readonly { slot: number }[]): number {
  const used = new Set(mine.map((p) => p.slot));
  for (let slot = 0; slot < LIMIT.postsEach; slot++) if (!used.has(slot)) return slot;
  return -1;
}

/** 방을 열 때의 첫 상태 (대기) */
export function lobbyState(config: RoomConfig): RoomState {
  return { phase: 'lobby', index: 0, total: config.mode === 'quiz' ? config.questions.length : 1, round: roundKey(0), revealed: false, closed: false };
}

/** 물음에서 학생 화면에 보낼 것만 고른다 (정답을 뺀다) */
export function shownOf(config: RoomConfig, index: number): Shown {
  if (config.mode === 'poll') return { kind: 'poll', text: config.question, choices: [...config.options] };
  if (config.mode === 'board') return { kind: 'board', text: config.prompt, choices: [] };
  const q = config.questions[index];
  return { kind: q.kind, text: q.text, choices: [...q.choices] };
}

/**
 * 물음을 여는 상태. 답을 받기 시작한다.
 * start 는 이 물음(퀴즈라면 첫 문제)의 회차다. 한 방에서 다른 것을 이어 할 때 앞에서 쓴 회차의 다음 수를 준다:
 * 4문제 퀴즈(r0~r3) 뒤의 투표는 start 4, 회차 r4. 같은 회차를 다시 쓰면 앞에서 답한 사람이 '이미 냈다'고 막힌다.
 */
export function openState(config: RoomConfig, index: number, start = 0): RoomState {
  return { phase: 'live', index, total: config.mode === 'quiz' ? config.questions.length : 1, round: roundKey(start + index), revealed: false, closed: false, q: shownOf(config, index) };
}

/**
 * 퀴즈를 끝내는 상태. index 는 정답을 공개한 마지막 문제의 차례, start 는 openState 에 준 첫 문제의 회차다.
 * 푼 문제의 물음과 정답을 함께 싣는다. 중간에 끝내면 그 뒤의 문제는 싣지 않는다 (아직 공개하지 않은 정답이 나가지 않는다).
 */
export function endState(config: Extract<RoomConfig, { mode: 'quiz' }>, index: number, start = 0): RoomState {
  const done = config.questions.slice(0, index + 1);
  return {
    phase: 'ended', index, total: config.questions.length, round: roundKey(start + index), revealed: true, closed: true,
    answers: done.map((q) => ({ text: q.text, answer: q.answer, label: q.choices[q.answer] })), scored: config.scored,
  };
}

/** 끝난 퀴즈에서 푼 문제의 회차들 (answers 와 같은 차례). 학생 화면이 이 회차마다 제 답을 읽는다. */
export function reviewRounds(state: RoomState): string[] {
  const first = Number(state.round.slice(1)) - state.index;
  return (state.answers ?? []).map((_, i) => roundKey(first + i));
}

const QUIZ_TONES = [0, 2, 3, 4] as const;
/**
 * 보기의 색 번호 (live.css 의 data-tone). 퀴즈의 보기는 노랑·파랑·보라·분홍만 쓴다: 초록은 맞음, 주황은 틀림에만 쓰는 색이다.
 * 정답이 없는 투표는 여섯 색을 차례로 쓴다.
 */
export const toneOf = (kind: Shown['kind'], i: number): number => (kind === 'poll' ? i % 6 : QUIZ_TONES[i % QUIZ_TONES.length]);

/** 방이 아직 쓸 수 있는 때인가 */
export const isFresh = (createdAt: number, now: number): boolean => now - createdAt < ROOM_TTL_MS;

/** 화면에 띄우는 안내 글. 교사 화면과 학생 화면이 같은 말을 쓴다. practice 로 시작하는 것은 서버 설정이 없는 빌드(연습 모드)에서만 쓰고, 화면마다 말이 다르다. */
export const LIVE_COPY = {
  /** 교사 화면과 /live/ 의 띠 */
  practice: '연습 모드입니다. 학생 휴대폰은 아직 들어올 수 없습니다. 이 기기의 다른 탭하고만 이어집니다.',
  /** 학생 화면의 띠 */
  practiceJoin: '아직 연습 모드입니다. 휴대폰으로는 들어올 수 없습니다. 선생님께 알려 주세요.',
  /** 학생 화면: 코드로 방을 찾지 못했을 때 */
  practiceNotFound: '이 기기에는 그 코드로 열린 방이 없습니다. 지금은 연습 모드라 선생님 컴퓨터의 새 탭에서만 들어갈 수 있습니다.',
  /** 함께하기로 가는 길이 있는 다른 페이지 (차시 자료실, 단원 페이지) */
  practiceSite: '지금은 연습 모드입니다. 이 컴퓨터 안에서만 이어집니다.',
  /** 실시간 서버에 이어지지 못한 까닭마다의 글. 무엇이 어느 까닭인지는 transport.ts 의 ConnectReason 에 적었다. */
  connect: {
    unreachable: '실시간 서버에 닿지 못했습니다. 인터넷이 끊겼거나 학교 인터넷이 막았을 수 있습니다.',
    denied: '실시간 서버가 이 사이트의 연결을 받지 않았습니다. 다시 해 봐도 같으면 오류 제보로 알려 주세요.',
    quota: '이 학교 인터넷에서 한 시간에 새로 들어올 수 있는 수를 넘겼습니다. 들어온 적이 있는 기기는 들어올 수 있습니다.',
    slow: '실시간 서버에 이어지지 않았습니다. 학교 인터넷이 막았거나 지금 이어진 화면이 너무 많을 수 있습니다.',
    crowded: '지금 들어온 사람이 많아 자리가 없을 수 있습니다. 잠깐 뒤에 다시 해 봅시다.',
  },
  offline: '연결이 끊겼습니다. 다시 잇고 있습니다.',
  trouble: '방금 누른 것이 닿지 않았습니다. 방을 연 지 12시간이 지났으면 방을 새로 만들어야 합니다.',
  noName: '실제 이름 전체를 쓰지 않습니다. 3번, 해모둠 2번처럼 써 봅시다.',
} as const;
