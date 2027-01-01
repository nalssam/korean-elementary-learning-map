// 사이트 전체에서 쓰는 고정 문구와 이름표. 화면·인쇄물·PPTX 가 모두 여기에서 가져다 쓴다.
// 같은 것을 여러 담당이 저마다 다른 말로 부르지 않게 하려고 한 파일에 모았다.
import type { MaterialKind, SheetPart } from '../schema/addon.ts';
import type { Licence, PrintSpec } from '../schema/common.ts';
import type { Media, ReviewKind, WebActivity } from '../schema/lesson.ts';
import type { UpdateKind } from '../schema/updates.ts';

const author = '몽당분필 날쌤';
// 사이트 이름 (R40). 머리의 이름표는 두 줄(nameLead 위에 shortName)로 찍고, 이름을 말하는 다른 자리는 모두 name 을 쓴다.
const nameLead = 'nalssam의';
const shortName = '초등사회콘텐츠 클라우드';
const licence = { name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ko' };
const aiNotice = 'AI 도구로 초안을 만들고 교사가 검수한 자료입니다.';
const licenceNote = '출처를 따로 적은 사진·그림은 이 조건이 아니라 저마다 적힌 조건을 따릅니다.';

export const SITE = {
  /** 사이트 이름. 머리, <title> 뒷부분, 바닥글, 이용 조건의 저작자 표시, 수업 화면·PPTX 의 바닥글 줄이 이 글을 쓴다 (R40). */
  name: `${nameLead} ${shortName}`,
  /** 머리의 이름표 첫 줄 (청록, 작게). 둘째 줄이 shortName 이다. */
  nameLead,
  /** 자리가 좁아 name 을 다 쓸 수 없는 곳에서만 쓴다 */
  shortName,
  /** 첫 화면의 큰 제목이자, 따로 적지 않은 페이지의 설명(meta description) */
  tagline: '교과서 차시마다 바로 쓰는 초등 사회 수업 자료',
  author,
  /** 직접 만든 글·그림의 이용 조건 */
  licence,
  /** 이용 조건을 말하는 자리에 licence.name 과 늘 함께 쓴다 */
  licenceNote,
  /** 공개된 차시의 화면 맨 아래 문구. 직접 쓰지 말고 footerNotice() 로 얻는다. */
  aiNotice,
  /** 공개되지 않은 차시의 화면·인쇄물·PPTX 에 aiNotice 대신 넣는 문구 */
  draftNotice: '검수 전 초안입니다. 수업에 쓰지 마세요.',
  /** 공개 빌드에서 차시가 없는 페이지(첫 화면·학기·단원·소개)의 맨 아래 문구. 그 페이지 자체는 검수한 자료가 아니므로 aiNotice 를 쓰지 않는다. footerNotice() 가 고른다. */
  siteNotice: '차시 자료는 AI 도구로 초안을 만들고, 교사가 검수한 것만 공개합니다.',
  /** 미리 보기(SHOW_DRAFTS=1, astro dev)에서 차시가 없는 페이지(첫 화면·학기·단원)에 aiNotice 대신 넣는 문구. footerNotice() 가 고른다. */
  previewNotice: '검수 전 초안이 섞여 있는 미리 보기입니다.',
  /** 공개된 차시의 인쇄물 바닥글. 직접 쓰지 말고 sheetFooter() 로 얻는다. */
  // ·로 잇는 한 줄이라 괄호 안에 마침표 있는 문장을 넣지 않는다
  printFooter: `${author} · ${licence.name} (따로 적은 사진·그림은 그 조건) · ${aiNotice}`,
  repo: 'https://github.com/nalssam/korean-elementary-learning-map',
  /** 오류 제보 양식 주소. 날쌤이 정하면 채운다. 비어 있으면 깃허브 이슈 링크만 보여 준다. */
  reportUrl: '',
} as const;

/** 자료 종류의 우리말 이름 */
export const ASSET_LABEL = {
  slides: '수업 화면',
  worksheet: '학습지',
  quiz: '확인 퀴즈',
  papercraft: '페이퍼크래프트',
  coloring: '컬러링 도안',
  making_kit: '만들기 세트',
  escape: '방탈출',
  virtual3d: '3D·가상 체험',
  web_activity: '웹 활동',
  cards: '카드',
  world: '탐험 게임',
  test: '평가지',
  performance: '수행평가지',
  unit_test: '단원평가지',
} as const satisfies Record<MaterialKind, string>;

/**
 * 자료 페이지의 주소 조각. 페이지 주소는 lessonRoute(id, ASSET_ROUTE[kind]) 로 만든다.
 * 여기 없는 종류는 페이지가 없다: making_kit 은 안내 페이지 안에 나오고, virtual3d 는 아직 만들지 않는다.
 * 새 종류를 더하고 여기에 적는 것을 잊으면 lib/content.ts 의 materialsOf() 가 멈춘다.
 */
export const ASSET_ROUTE = {
  slides: 'slides',
  worksheet: 'worksheet',
  quiz: 'quiz',
  papercraft: 'papercraft',
  coloring: 'coloring',
  cards: 'cards',
  web_activity: 'play',
  escape: 'escape',
  world: 'world',
  test: 'test',
  performance: 'performance',
  unit_test: 'unit-test',
} as const satisfies Partial<Record<MaterialKind, string>>;
/** 페이지가 따로 있는 자료 전부 (수업 화면·학습지·확인 퀴즈 포함). 이 자료들에 미리보기 그림(썸네일)이 있다 (R52). */
export type RoutedKind = keyof typeof ASSET_ROUTE;

/**
 * 자료 종류를 늘어놓는 차례 (R43). 첫 화면의 자료 유형 타일, /types/ 의 묶음, 차시 자료실의 카드, catalog() 가 모두 이 차례를 따른다.
 * 수업에 띄우는 것, 학습지, 아이가 여는 것, 오리고 색칠하고 만드는 것, 평가, 아직 생성기가 없는 것 순서다.
 */
export const KIND_ORDER = [
  'slides', 'worksheet', 'quiz', 'web_activity', 'escape', 'world', 'papercraft', 'cards', 'coloring', 'making_kit', 'test', 'performance', 'unit_test', 'virtual3d',
] as const satisfies readonly MaterialKind[];

/** 차시 자료실의 거르기 탭이 자료를 나누는 갈래 (R46). 탭은 '전체'와, 이 가운데 그 차시에 자료가 있는 것이다. */
export type KindGroup = 'class' | 'print' | 'student' | 'assess';
export const KIND_GROUP = {
  slides: 'class',
  worksheet: 'print', cards: 'print', coloring: 'print', papercraft: 'print', making_kit: 'print',
  quiz: 'student', web_activity: 'student', escape: 'student', world: 'student', virtual3d: 'student',
  test: 'assess', performance: 'assess', unit_test: 'assess',
} as const satisfies Record<MaterialKind, KindGroup>;
export const GROUP_ORDER = ['class', 'print', 'student', 'assess'] as const satisfies readonly KindGroup[];
export const GROUP_LABEL = { class: '수업', print: '인쇄', student: '학생 활동', assess: '평가' } as const satisfies Record<KindGroup, string>;

/** 자료 카드(ResourceCard)의 큰 단추에 쓰는 말 (R47). 수업 화면은 띄우고, 인쇄물은 인쇄 페이지를 열고, 나머지는 연다. */
export const OPEN_LABEL = {
  slides: '띄우기',
  worksheet: '인쇄 페이지', cards: '인쇄 페이지', coloring: '인쇄 페이지', papercraft: '인쇄 페이지',
  test: '인쇄 페이지', performance: '인쇄 페이지', unit_test: '인쇄 페이지',
  quiz: '열기', web_activity: '열기', making_kit: '열기', escape: '열기', world: '열기', virtual3d: '열기',
} as const satisfies Record<MaterialKind, string>;

/** 웹 활동 네 가지의 이름. 자료 카드의 한 줄 설명(formatLine)에 쓴다. 활동 페이지의 주석과 같은 말이다. */
export const ACTIVITY_LABEL = {
  sort: '분류하기', match: '짝 맞추기', order: '차례 맞추기', place: '그림에 이름표 놓기',
} as const satisfies Record<WebActivity['kind'], string>;

/** 차시의 상태를 보여 주는 말 (StatusChip). planned 는 차시표에만 있고 명세가 아직 없거나 이번 빌드에 실리지 않는 묶음이다. */
export const LESSON_STATE_LABEL = { published: '공개', draft: '초안', planned: '준비 중' } as const;
/** 업데이트 소식의 갈래 (content/updates.yaml 의 kind, R49) */
export const UPDATE_LABEL = { new: '새 자료', fix: '고침', notice: '알림' } as const satisfies Record<UpdateKind, string>;

/** 페이지마다 머리의 길잡이에서 aria-current 를 붙일 자리 */
export type NavKey = 'home' | 'textbook' | 'types' | 'live' | 'map' | 'updates' | 'status' | 'about' | 'my' | 'licence' | 'report';

/**
 * 머리의 길잡이 (R61), 이 차례대로 셋뿐이다. route 는 base 없는 사이트 안 경로라 href() 를 씌운다.
 * '교과서 자료'는 페이지가 아니라 학기 여덟 개(loadRegistry().semesters)를 펼치는 메뉴다.
 * 업데이트·제작 현황·소개는 바닥글(FOOT_LINKS)에 있다: 머리에는 수업에 쓰러 온 사람이 누를 것만 크게 둔다.
 */
export const NAV = [
  { key: 'textbook', label: '교과서 자료' },
  { key: 'types', label: '자료 종류', route: '/types/' },
  { key: 'live', label: '함께하기', route: '/live/' },
] as const satisfies readonly { key: NavKey; label: string; route?: string }[];
/** 머리 오른쪽의 두 단추. 찾기는 첫 화면의 찾기 자리로 가고, 내 자료함에는 담은 자료의 수가 붙는다. */
export const NAV_TOOLS = {
  search: { label: '찾기', route: '/#find' },
  my: { key: 'my', label: '내 자료함', route: '/my/' },
} as const;
/** 바닥글 첫 줄의 링크 (R54, R61). 머리에 없는 페이지는 모두 여기에 있다. */
export const FOOT_LINKS = [
  { key: 'about', label: '소개', route: '/about/' },
  { key: 'map', label: '배움 지도', route: '/map/' },
  { key: 'updates', label: '업데이트', route: '/updates/' },
  { key: 'status', label: '제작 현황', route: '/status/' },
  { key: 'licence', label: '이용 조건', route: '/licence/' },
  { key: 'report', label: '오류 제보', route: '/report/' },
  { key: 'repo', label: '깃허브 저장소', url: SITE.repo },
] as const;

/** 색 상자의 색 이름 (R60). tokens.css 의 --box-<이름> 과 --box-<이름>-deep 을 가리킨다. 상자 위의 글자는 늘 남색(--navy)이다. */
export type BoxTone = 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'orange';
/** 학년의 색 (R60). 학기 타일, 머리의 학기 판이 같은 색을 쓴다. 색만으로 학년을 알리지 않는다 (타일에 늘 학년을 글로 적는다). */
export const GRADE_TONE = { 3: 'yellow', 4: 'green', 5: 'blue', 6: 'purple' } as const satisfies Record<number, BoxTone>;
/** 학기 id("5-2")의 학년 색. 차시표에 없는 학년이면 undefined */
export const gradeTone = (semester: string): BoxTone | undefined => GRADE_TONE[Number(semester.split('-')[0]) as keyof typeof GRADE_TONE];
/** 자료 갈래의 색 (R60). 자료 종류 타일의 그림 자리와 자료 카드의 이름표가 쓴다. */
export const GROUP_TONE = { class: 'blue', print: 'orange', student: 'green', assess: 'purple' } as const satisfies Record<KindGroup, BoxTone>;

/**
 * 함께하기(/live/)의 세 가지 (R62). 교사가 방을 열고 아이들이 QR 로 들어온다. 첫 화면과 /live/ 가 같은 이름·설명·색을 쓴다.
 * mode 와 label 은 lib/live/model.ts 의 MODES·MODE_LABEL 과 같다 (tests/contract/platform.test.ts 가 견준다).
 * 방을 여는 주소는 `/live/host/?mode=<mode>`, 들어오는 주소는 `/live/join/?code=<참여 코드>` 다.
 */
export const LIVE_TOOLS = [
  { mode: 'quiz', label: '실시간 퀴즈', blurb: '문제를 TV에 띄우면 학생이 화면의 큰 단추로 답합니다. 정답을 공개하면 결과가 막대로 나옵니다.', tone: 'yellow' },
  { mode: 'poll', label: '바로 투표', blurb: '찬성과 반대, 점수처럼 생각이 갈리는 것을 묻습니다. 고르는 대로 막대가 움직입니다.', tone: 'green' },
  { mode: 'board', label: '의견 모으기', blurb: '한 줄 의견을 모아 TV에 큰 카드로 붙입니다. 여러 의견에 나온 낱말도 세어 줍니다.', tone: 'blue' },
] as const satisfies readonly { mode: string; label: string; blurb: string; tone: BoxTone }[];
export const LIVE_ROUTE = { home: '/live/', host: '/live/host/', join: '/live/join/' } as const;

/** 이용 조건의 우리말 이름. CC 는 판(4.0 등)이 licence_url 에서 붙는다 (lib/content.ts 의 licenceName). */
export const LICENCE_LABEL: Record<Licence, string> = {
  original: licence.name,
  PD: '저작권 없음(퍼블릭 도메인)',
  CC0: 'CC0',
  'KOGL-1': '공공누리 제1유형',
  'CC-BY': 'CC BY',
  'CC-BY-SA': 'CC BY-SA',
};

/** 출처 표시의 첫 낱말 */
export const MEDIA_KIND_LABEL: Record<Media['kind'], string> = { photo: '사진', drawing: '그림', diagram: '그림', map: '지도' };

export const PER_LABEL = { student: '학생마다 1부', pair: '짝마다 1부', group: '모둠마다 1부', class: '학급에 1부' } as const satisfies Record<PrintSpec['per'], string>;
export const SIDES_LABEL = { single: '단면', duplex: '양면' } as const;
export const ORIENTATION_LABEL = { portrait: '세로', landscape: '가로' } as const;

/** 검수 종류의 우리말 이름 */
export const REVIEW_LABEL: Record<ReviewKind, string> = {
  fact: '사실 대조',
  originality: '베끼기 검사',
  voice: '문장 다듬기',
  print: '화면·인쇄 점검',
  owner: '날쌤 승인',
};

/** 차시표의 role 을 보여 줄 때 쓰는 말 (content 는 표시하지 않는다) */
export const ROLE_LABEL = { intro: '단원 도입', content: '', review: '단원 정리' } as const;

/**
 * 맞고 틀림을 묻는 문항(OX)의 표시. 사람이 읽는 자리(퀴즈 단추와 풀이, 안내 페이지의 정답, 학습지, 수업 화면, PPTX 메모)는
 * 라틴 글자 O·X 가 아니라 이 기호를 쓴다 (○ U+25CB, × U+00D7). 손으로 적지 않고 여기에서 가져다 쓴다.
 */
export const MARK = { yes: '○', no: '×' } as const;
/** 기호를 소리 내어 읽는 말. 화면 읽기 프로그램의 이름(aria-label)과 기호를 말로 풀어 쓰는 자리에 쓴다. */
export const MARK_LABEL = { yes: '맞다', no: '아니다' } as const;

// 닫는 따옴표 바로 뒤에 한글 음절이 붙은 자리. ’ ” 」 』 는 늘 닫는 표이고,
// 곧은 따옴표(' ")는 앞에 빈칸이 아닌 글자가 있을 때만 닫는 표로 본다 (여는 표 뒤에는 넣지 않는다).
// 여는 따옴표 바로 뒤의 물결표(‘~하니까’)도 뒤의 한글과 떼지 않는다 (‘~ 에서 줄이 갈리지 않게).
const QUOTE_THEN_PARTICLE = /(?:[’”」』]|(?<=\S)['"]|(?<=[‘“]|(?:^|\s)['"])~)(?=[가-힣])/g;

// 빈칸 없이 두 낱말을 잇는 가운뎃점(U+00B7. 무덤·집터). 양쪽이 한글·라틴 글자·숫자일 때만 본다.
// 앞뒤에 빈칸이 있는 점(가 · 나)은 낱말 사이의 구분이라 그대로 둔다. 이미 U+2060 이 붙은 점은 양쪽 글자가 맞지 않아 다시 걸리지 않는다.
const JOINING_DOT = /(?<=[가-힣A-Za-z0-9])·(?=[가-힣A-Za-z0-9])/g;

// 빈칸 없이 낱말에 바로 붙은 짧은 괄호 이름표(큰 덮개돌(눈으로 본 것)). 괄호 앞과 괄호 안의 빈칸에서 줄이 갈리지 않게 한다.
// 괄호 앞에는 U+2060 을 넣고, 괄호 안의 빈칸은 U+00A0 으로 바꾼다. 괄호 안이 10자 이하일 때만 본다 (긴 풀이는 그대로 흐른다).
const ATTACHED_LABEL = /(?<=[가-힣A-Za-z0-9])\([^()\n]{1,10}\)/g;

/**
 * 닫는 따옴표와 바로 뒤의 조사가 다른 줄로 갈리지 않게 그 사이에 U+2060(WORD JOINER)을 넣는다. 예: ‘눈으로 본 것’은.
 * 여는 따옴표 뒤의 물결표와 바로 뒤의 한글 사이에도 넣는다. 예: ‘~하니까’.
 * 빈칸 없이 낱말을 잇는 가운뎃점은 양쪽에 넣는다. 예: 무덤·집터처럼 (점 앞이나 뒤에서 줄이 갈리지 않는다).
 * 낱말에 빈칸 없이 붙은 짧은 괄호 이름표는 괄호 앞에 넣고 괄호 안의 빈칸을 U+00A0 으로 바꾼다. 예: 없다(아는 것).
 * 그 자리 말고는 한 글자도 바꾸지 않고, 두 번 불러도 더 바뀌지 않는다.
 * 쓰는 곳: 아이가 읽는 명세의 글을 HTML 로 그리는 수업 화면·확인 퀴즈·웹 활동·인쇄 페이지.
 * 쓰지 않는 곳: PPTX, 검색 색인에 드는 차시 안내 페이지, 글 뽑기와 검사 (보이지 않는 글자가 견주기와 찾기를 어긋나게 한다).
 */
export function keepParticle(text: string): string {
  return text
    .replace(QUOTE_THEN_PARTICLE, '$&\u2060')
    .replace(JOINING_DOT, '\u2060·\u2060')
    .replace(ATTACHED_LABEL, (m) => '\u2060' + m.replace(/ /g, '\u00a0'));
}

/** 채워진 인쇄 안내. printJobs() 가 PrintSpec 의 빈 칸을 PRINT_DEFAULT 로 채워 돌려준다. */
export interface PrintInfo {
  per: PrintSpec['per'];
  sides: 'single' | 'duplex';
  orientation: 'portrait' | 'landscape';
  bw_ok: boolean;
  paper: string;
  materials: string[];
  note?: string;
}

/** 인쇄물의 벌에 붙는 말. 예: "평가지 교사용" */
export const PART_LABEL: Record<SheetPart, string> = { main: '', short: '짧은 판', teacher: '교사용' };

/** 인쇄물 종류 */
export type PrintKind = 'worksheet' | 'papercraft' | 'coloring' | 'cards' | 'test' | 'performance' | 'unit_test' | 'escape';

/** 명세에 적지 않은 인쇄 안내의 기본값. 카드는 늘 A4 세로 양면이다. */
export const PRINT_DEFAULT: Record<PrintKind, PrintInfo> = {
  worksheet: { per: 'student', sides: 'single', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: [] },
  papercraft: { per: 'group', sides: 'single', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: [] },
  coloring: { per: 'student', sides: 'single', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: [] },
  cards: { per: 'group', sides: 'duplex', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: ['가위'] },
  test: { per: 'student', sides: 'single', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: [] },
  performance: { per: 'student', sides: 'single', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: [] },
  unit_test: { per: 'student', sides: 'single', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: [] },
  escape: { per: 'group', sides: 'single', orientation: 'portrait', bw_ok: true, paper: 'A4 보통 용지', materials: ['가위'] },
};

// 종류마다의 성질은 따로 표를 두지 않고 위의 표에서 얻는다. 종류의 이름을 줄줄이 적은 조건문을 다른 파일에 만들지 않는다:
// 종류를 하나 더할 때 고칠 곳이 이 파일의 표뿐이어야 한다 (빠진 줄은 형식 검사가 알린다).
/** 아이가 QR 로 여는 화면이 있는 종류인가 (확인 퀴즈, 웹 활동, 방탈출, 탐험 게임): 학생 활동 갈래이면서 페이지가 있는 것 */
export const hasQr = (kind: MaterialKind): boolean => KIND_GROUP[kind] === 'student' && kind in ASSET_ROUTE;
/** 인쇄물(PDF)이 있는 종류인가 */
export const isPrinted = (kind: MaterialKind): kind is PrintKind => kind in PRINT_DEFAULT;
/** 여는 페이지가 종이(.sheet)인 종류인가. 방탈출은 종이판 PDF 도 있지만 여는 곳은 아이의 화면이다. */
export const opensPaper = (kind: MaterialKind): boolean => isPrinted(kind) && !hasQr(kind);

/** 카드는 A4 세로 한 면에 8장 (2열 × 4행). 앞면 쪽 다음에 뒷면 쪽이 온다. */
export const CARDS_PER_SIDE = 8;

/** 양면 인쇄에서 종이를 넘기는 쪽 (인쇄 창의 말). 세로 쪽은 긴 쪽, 가로 쪽은 짧은 쪽으로 넘겨야 뒷면이 바로 서 있다.
 *  안내 페이지의 인쇄 줄과 카드 인쇄 페이지의 '양면 맞추기'가 같은 말을 쓰도록 여기에 둔다. */
export const DUPLEX_FLIP = { portrait: '긴 쪽으로', landscape: '짧은 쪽으로' } as const;

/** 인쇄 안내 한 줄. 안내 페이지와 인쇄 페이지가 같은 말을 쓰도록 여기에서 만든다. 예: "모둠마다 1부 · A4 세로 3쪽 · 단면 · 흑백으로 뽑아도 됩니다" */
export function printLine(p: PrintInfo, pages: number): string {
  return [PER_LABEL[p.per], `A4 ${ORIENTATION_LABEL[p.orientation]} ${pages}쪽`, SIDES_LABEL[p.sides], p.bw_ok ? '흑백으로 뽑아도 됩니다' : '색으로 뽑습니다'].join(' · ');
}
