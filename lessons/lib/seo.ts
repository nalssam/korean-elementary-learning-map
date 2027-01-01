// 검색 엔진과 AI 검색을 위한 글들: robots.txt, sitemap.xml, llms.txt, llms-full.txt, 페이지의 구조화 데이터(JSON-LD).
// 공개 빌드에는 공개된 차시만 있고, 미리 보기 빌드(SHOW_DRAFTS=1)는 통째로 검색에서 뺀다. 이 파일은 그 두 가지 말고는 모른다.
// 주소는 모두 absoluteUrl() 로 만든다 (사이트 주소와 SITE_BASE 를 한 곳에서 얻는다). 만든 시각 같은 빌드마다 달라지는 값은 넣지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, absoluteUrl, bundleOf, catalog, courseLine, isPublic, lessonRoute, lessonsLabel, loadRegistry, materialsOf, reviewedOn, semesterLabel,
  semesterProgress, showDrafts, standardsOf, visibleLessons,
} from './content.ts';
import { ASSET_LABEL, KIND_ORDER, SITE } from './site.ts';
import type { Lesson } from '../schema/lesson.ts';

/** 이름을 밝혀 들어와도 된다고 알리는 검색·AI 로봇 */
export const CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot', 'Perplexity-User',
  'Google-Extended', 'Applebot-Extended', 'Bingbot', 'Yeti', 'Daum',
] as const;
/** 검색에 내놓지 않는 길 (사용자마다 다른 화면, 교사가 여는 함께하기 화면) */
export const PRIVATE_PATHS = ['/my/', '/live/host/', '/live/join/'] as const;

/** 함께하기 첫 화면(src/pages/live/index.astro)이 이 빌드에 있는가. 다른 담당이 더하므로 없어도 멈추지 않는다. */
export function hasLivePage(): boolean {
  return fs.existsSync(path.join(ROOT, 'src', 'pages', 'live', 'index.astro'));
}

const SUMMARY = '초등 3~6학년 사회 교과서의 단원과 차시에 맞춰 만든 수업 화면, 학습지, 확인 퀴즈, 만들기 자료를 모아 둔 교사용 자료실입니다.';

// ───────────────────────────── robots.txt ─────────────────────────────

export function robotsTxt(): string {
  // 미리 보기 배포(초안이 섞여 있다)는 어떤 로봇도 들이지 않는다
  if (showDrafts()) return 'User-agent: *\nDisallow: /\n';
  const rules = ['Allow: /', ...PRIVATE_PATHS.map((p) => `Disallow: ${p}`)];
  // 이름을 밝힌 로봇은 `*` 의 규칙을 따로 읽지 않으므로, 막는 길을 한 묶음에 함께 적는다
  return [
    `User-agent: *\n${rules.join('\n')}`,
    `${CRAWLERS.map((c) => `User-agent: ${c}`).join('\n')}\n${rules.join('\n')}`,
    `Sitemap: ${absoluteUrl('/sitemap.xml')}`,
  ].join('\n\n') + '\n';
}

// ───────────────────────────── sitemap.xml ─────────────────────────────

const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** 이 빌드에서 검색에 내놓는 페이지 (사이트 안 경로, base 없음). 인쇄·수업 화면·퀴즈·웹 활동은 noindex 라서 넣지 않는다. */
export function indexableRoutes(): { route: string; lastmod?: string }[] {
  if (showDrafts()) return [];
  const registry = loadRegistry();
  const out: { route: string; lastmod?: string }[] = [{ route: '/' }];
  for (const s of registry.semesters) if (s.units.length > 0) out.push({ route: `/${s.id}/` });
  for (const s of registry.semesters) for (const u of s.units) out.push({ route: `/${s.id}/${u.no}/` });
  for (const l of visibleLessons().filter(isPublic)) out.push({ route: lessonRoute(l.id), lastmod: reviewedOn(l) });
  for (const r of ['/map/', '/types/', '/updates/', '/status/', '/about/', '/licence/']) out.push({ route: r });
  if (hasLivePage()) out.push({ route: '/live/' });
  return out;
}

export function sitemapXml(): string {
  const urls = indexableRoutes().map(({ route, lastmod }) => `  <url><loc>${xml(absoluteUrl(route))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.length ? `\n${urls.join('\n')}\n` : '\n'}</urlset>\n`;
}

// ───────────────────────────── llms.txt, llms-full.txt (llmstxt.org) ─────────────────────────────

const PREVIEW_LLMS = `# ${SITE.name}\n\n> 미리 보기입니다. 검수 전 초안이 섞여 있어 검색과 AI 학습에 쓰지 않습니다.\n`;

/** 자료 종류의 한 줄 설명. 아직 생성기가 없는 종류(방탈출, 3D)는 싣지 않는다. */
const KIND_NOTE: Partial<Record<(typeof KIND_ORDER)[number], string>> = {
  slides: '교실 화면에 띄우는 수업 화면과 내려받는 PPTX',
  worksheet: 'A4로 인쇄하는 학습지',
  quiz: '휴대폰이나 태블릿으로 푸는 확인 퀴즈',
  web_activity: '분류하기, 짝 맞추기처럼 아이가 직접 해 보는 웹 활동',
  papercraft: '오려 붙여 만드는 페이퍼크래프트 도안',
  cards: '오려서 쓰는 낱말 카드와 활동 카드',
  coloring: '색칠하며 복습하는 컬러링 도안',
  making_kit: '재료와 순서가 적힌 만들기 세트',
};

const heading = (lines: string[]) => lines.join('\n');
const link = (title: string, route: string, note: string) => `- [${title}](${absoluteUrl(route)}): ${note}`;

function intro(): string[] {
  return [
    `# ${SITE.name}`,
    `> ${SUMMARY}`,
    `교과서의 차시마다 바로 쓰는 초등 사회 수업 자료입니다. 초등학교 교사가 수업 준비 시간을 줄이도록 ${SITE.author}이 만들어 나눕니다. 학생이 아니라 교사를 위한 사이트입니다.`,
    `글과 직접 만든 그림은 ${SITE.licence.name} 조건으로 쓸 수 있습니다 (${SITE.licence.url}). 수업에 쓰고 고쳐 쓰고 나눌 수 있지만 팔 수는 없습니다. ${SITE.licenceNote}`,
    `자료는 AI 도구로 초안을 만들고, 사실마다 출처와 맞는지 두 번 확인하고, 베끼기 검사를 거친 뒤 ${SITE.author}이 차시 전체를 읽고 승인한 것만 공개합니다. 교과서의 문장과 그림은 싣지 않고, 단원명과 차시 번호와 쪽수만 교과서를 따릅니다.`,
  ];
}

function sections(): string[] {
  const registry = loadRegistry();
  const book = registry.semesters.filter((s) => s.units.length > 0).flatMap((s) => {
    const p = semesterProgress(s.id);
    return [
      link(semesterLabel(s.id), `/${s.id}/`, `교과서 목차, ${s.units.length}개 단원, ${p.total}차시 가운데 ${p.published}차시 공개`),
      ...s.units.map((u) => `  ${link(`${u.no}단원 ${u.title}`, `/${s.id}/${u.no}/`, `${semesterLabel(s.id)} ${u.no}단원`)}`),
    ];
  });
  const kinds = KIND_ORDER.filter((k) => KIND_NOTE[k]).map((k) => link(ASSET_LABEL[k], `/types/#${k}`, KIND_NOTE[k]!));
  const out = [
    heading(['## 교과서 자료', ...(book.length ? book : ['- 아직 공개한 교과서 목차가 없습니다.'])]),
    heading(['## 배움 지도', link('배움 지도', '/map/', '3학년부터 6학년까지 사회 단원이 성취기준으로 어떻게 이어지는지')]),
    heading(['## 자료 종류', link('자료 종류별로 보기', '/types/', '실린 자료를 종류별로 모아 봅니다'), ...kinds]),
  ];
  if (hasLivePage()) out.push(heading(['## 함께하기', link('함께하기', '/live/', '교사가 코드를 열고 학생이 휴대폰으로 들어와 함께 푸는 퀴즈와 투표')]));
  out.push(heading([
    '## 소개·이용 조건',
    link('소개', '/about/', '사이트가 무엇이고 차시 하나를 어떻게 만들고 확인하는지'),
    link('이용 조건', '/licence/', `${SITE.licence.name} 조건으로 해도 되는 일과 하면 안 되는 일`),
    link('업데이트', '/updates/', '새로 공개한 자료와 고친 내용'),
    link('제작 현황', '/status/', '학기와 단원마다 공개한 차시 수'),
    link('오류 제보', '/report/', '틀린 곳을 알려 주는 곳'),
  ]));
  return out;
}

export function llmsTxt(): string {
  if (showDrafts()) return PREVIEW_LLMS;
  return [...intro(), ...sections()].join('\n\n') + '\n';
}

/** 공개된 차시 하나: 이름, 자리, 성취기준 코드, 학습 목표, 준비된 자료와 주소 */
function lessonBlock(l: Lesson, items: ReturnType<typeof catalog>): string {
  const ref = bundleOf(l.id);
  return heading([
    `### ${l.title}`,
    `- 주소: ${absoluteUrl(lessonRoute(l.id))}`,
    `- 자리: ${ref.semester.id.split('-')[0]}학년 ${ref.semester.id.split('-')[1]}학기 ${ref.unit.no}단원 ${lessonsLabel(ref.lessons)} (${ref.unit.title})`,
    `- 성취기준: ${standardsOf(l.id).map((s) => s.code).join(', ') || '없음'}`,
    `- 학습 목표: ${l.objectives.join(' / ')}`,
    '- 자료:',
    ...items.map((i) => `  - [${i.label}](${absoluteUrl(i.route)}): ${i.format}${i.file ? ` · 내려받기 ${absoluteUrl(i.file.route)}` : ''}`),
  ]);
}

export function llmsFullTxt(): string {
  if (showDrafts()) return PREVIEW_LLMS;
  const lessons = visibleLessons().filter(isPublic);
  const items = catalog();
  const body = lessons.length
    ? lessons.map((l) => lessonBlock(l, items.filter((i) => i.lessonId === l.id)))
    : ['아직 공개한 차시가 없습니다. 검수를 마친 차시부터 이곳에 차례로 올라옵니다.'];
  return [...intro(), ...sections(), '## 공개한 차시', ...body].join('\n\n') + '\n';
}

// ───────────────────────────── JSON-LD ─────────────────────────────

type Json = Record<string, unknown>;
export interface Crumb { label: string; rest?: string; href?: string }
export interface PageInfo {
  /** Astro.url.pathname (base 가 붙어 있다) */
  pathname: string;
  /** 사이트 주소. new URL(pathname, site) 로 지금 페이지의 주소를 만든다 */
  site: URL;
  crumbs: Crumb[];
  current?: string;
  lesson?: Lesson;
  /** Astro.params */
  params: Record<string, string | undefined>;
}

const personRef = (): Json => ({ '@type': 'Person', name: SITE.author, url: absoluteUrl('/') });
const urlOf = (site: URL, p: string) => new URL(p, site).href;

/** 학년 ("5-2" → "초등학교 5학년") */
const levelOf = (semesterId: string) => `초등학교 ${semesterId.split('-')[0]}학년`;

/** 자료 하나를 가리키는 조각 (차시의 hasPart) */
function partOf(i: ReturnType<typeof catalog>[number]): Json {
  const part: Json = { '@type': 'LearningResource', name: `${i.label}: ${i.title}`, url: absoluteUrl(i.route), encodingFormat: 'text/html', learningResourceType: i.label, description: i.format || undefined };
  if (i.file) part.encoding = { '@type': 'MediaObject', contentUrl: absoluteUrl(i.file.route), encodingFormat: i.file.name.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  return part;
}

function lessonResource(l: Lesson, url: string): Json {
  const ref = bundleOf(l.id);
  const items = materialsOf(l);
  return {
    '@context': 'https://schema.org',
    '@type': 'LearningResource',
    '@id': `${url}#resource`,
    name: l.title,
    description: l.tagline,
    url,
    inLanguage: 'ko',
    isAccessibleForFree: true,
    license: SITE.licence.url,
    educationalLevel: levelOf(ref.semester.id),
    learningResourceType: [...new Set(items.map((i) => i.label))],
    teaches: l.objectives,
    educationalAlignment: standardsOf(l.id).map((s) => ({ '@type': 'AlignmentObject', alignmentType: 'teaches', educationalFramework: '2022 개정 교육과정 사회', targetName: s.code })),
    audience: { '@type': 'EducationalAudience', educationalRole: 'teacher' },
    author: personRef(),
    publisher: personRef(),
    dateModified: reviewedOn(l),
    isPartOf: { '@type': 'CollectionPage', name: `${semesterLabel(ref.semester.id)} ${ref.unit.no}단원 ${ref.unit.title}`, url: absoluteUrl(`/${ref.semester.id}/${ref.unit.no}/`) },
    hasPart: items.map(partOf),
  };
}

function collection(name: string, description: string | undefined, url: string, children: { name: string; route: string }[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name, description, url, inLanguage: 'ko',
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: children.length,
      itemListElement: children.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, url: absoluteUrl(c.route) })),
    },
  };
}

/**
 * 한 페이지의 JSON-LD 덩어리들. 검색에 내놓는 페이지에서만 부른다.
 * 첫 화면은 WebSite 와 만든 이, 학기와 단원은 CollectionPage(ItemList), 차시 자료실은 LearningResource, 현재 위치가 있으면 BreadcrumbList.
 */
export function jsonLd(page: PageInfo): Json[] {
  const url = urlOf(page.site, page.pathname);
  const out: Json[] = [];
  if (page.current === 'home') {
    out.push({
      '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${url}#website`, name: SITE.name, alternateName: SITE.shortName, url, inLanguage: 'ko',
      description: SUMMARY, publisher: personRef(), license: SITE.licence.url,
    });
    out.push({ '@context': 'https://schema.org', '@type': 'Person', '@id': `${url}#maker`, name: SITE.author, url, description: `${SITE.name}를 만듭니다.` });
  }
  if (page.crumbs.length > 1) {
    out.push({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: page.crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: [c.label, c.rest].filter(Boolean).join(' '), item: c.href ? urlOf(page.site, c.href) : url })),
    });
  }
  const { semester, unit, bundle } = page.params;
  // 차시 자료실(/<id>/)만이다. 같은 차시의 수업 화면·학습지 같은 하위 페이지는 noindex 라서 여기까지 오지 않는다.
  if (page.lesson && isPublic(page.lesson) && bundle && page.pathname.endsWith(lessonRoute(page.lesson.id))) {
    out.push(lessonResource(page.lesson, url));
  } else if (semester && !unit) {
    const s = loadRegistry().semesters.find((x) => x.id === semester);
    if (s) out.push(collection(semesterLabel(s.id), s.blurb, url, s.units.map((u) => ({ name: `${u.no}단원 ${u.title}`, route: `/${s.id}/${u.no}/` }))));
  } else if (semester && unit && !bundle) {
    const u = loadRegistry().semesters.find((x) => x.id === semester)?.units.find((x) => String(x.no) === unit);
    if (u) {
      const lessons = visibleLessons().filter((l) => isPublic(l) && bundleOf(l).semester.id === semester && bundleOf(l).unit.no === u.no);
      out.push(collection(`${u.no}단원 ${u.title}`, `${semesterLabel(semester)} ${u.no}단원의 차시 자료`, url, lessons.map((l) => ({ name: `${courseLine(l.id)} ${l.title}`, route: lessonRoute(l.id) }))));
    }
  }
  return out;
}

/** <script type="application/ld+json"> 안에 넣을 글. `<` 를 \u003c 로 바꿔 </script> 로 닫히지 않게 한다. */
export function jsonLdText(data: unknown): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
}

/** 검색에 내놓는 페이지인가: 미리 보기 빌드가 아니고, 초안이 아니고, 사이트 화면이며 index 를 끄지 않았다 */
export function isIndexable(o: { kind: string; draft: boolean; noindex?: boolean }): boolean {
  return !showDrafts() && !o.draft && !o.noindex && o.kind === 'site';
}
