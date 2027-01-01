# 검색과 AI 검색 (SEO · AIEO)

이 사이트가 검색 엔진(구글, 네이버, 다음, 빙)과 AI 검색(ChatGPT, Claude, Perplexity)에서 잘 읽히도록 해 둔 것과, 배포한 뒤 사람이 직접 해야 하는 일을 적습니다. 코드는 `lib/seo.ts` 한 곳에 모여 있습니다.

## 파일마다 하는 일

| 주소 | 하는 일 |
|---|---|
| `/robots.txt` | 들어와도 되는 로봇과 막는 길을 알립니다. 공개 빌드는 모두 들이고 `/my/`, `/live/host/`, `/live/join/` 만 막습니다. 미리 보기 빌드는 모두 막습니다. |
| `/sitemap.xml` | 검색에 내놓는 페이지의 온전한 주소 목록입니다. 첫 화면, 학기, 단원, 공개한 차시, 자료 유형별, 업데이트, 제작 현황, 소개, 이용 조건, (있으면) 함께하기. 수업 화면·학습지·퀴즈 같은 자료 페이지는 noindex 라서 넣지 않습니다. 미리 보기 빌드는 비어 있습니다. |
| `/llms.txt` | AI 가 사이트를 한눈에 읽도록 정리한 짧은 안내입니다 (llmstxt.org). 무엇인지, 누구를 위한 것인지, 이용 조건, 어떻게 만들고 확인하는지, 그리고 링크 목록. |
| `/llms-full.txt` | 위에 공개한 차시마다 이름, 학년·학기·단원·차시, 성취기준 코드, 학습 목표, 자료와 주소를 덧붙입니다. |
| 페이지 머리 | canonical, Open Graph, 트위터 카드는 검색에 내놓는 페이지에만 붙습니다. noindex 페이지에는 제목, 설명, robots 만 있습니다. |
| JSON-LD | 첫 화면은 `WebSite`, 학기와 단원은 `CollectionPage`(`ItemList`), 차시 자료실은 `LearningResource`(자료마다 `hasPart`), 현재 위치가 있는 페이지는 `BreadcrumbList`. |
| `public/` | `favicon.svg`, `favicon-48.png`, `apple-touch-icon.png`, `og-default.png`(공유 그림 1200×630). `node scripts/brand-images.mjs` 로 PNG 를 다시 만듭니다. |

모두 공개된 차시만 담습니다. 초안은 어느 파일에도 나오지 않습니다. 교과서의 문장은 어디에도 싣지 않습니다.

## AI 로봇을 다루는 방법

GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-User, Claude-SearchBot, PerplexityBot, Perplexity-User, Google-Extended, Applebot-Extended, Bingbot, Yeti(네이버), Daum 을 `robots.txt` 에서 이름으로 불러 `Allow: /` 로 들입니다. 학습용과 검색용을 가리지 않고 모두 들이는 까닭은, 이 자료가 교사에게 널리 쓰이는 것이 목적이고 이용 조건(CC BY-NC-SA 4.0)이 출처 표시를 요구하기 때문입니다. 특정 로봇을 막으려면 `lib/seo.ts` 의 `CRAWLERS` 에서 빼고 `Disallow: /` 묶음을 하나 더합니다.

이름을 밝힌 로봇은 `User-agent: *` 의 규칙을 따로 읽지 않으므로, 막는 길을 같은 묶음에 되풀이해 적었습니다.

## 배포한 뒤 확인할 것

`https://nalssam-social-cloud.vercel.app` 뒤에 붙여 열어 봅니다.

1. `/robots.txt`: 공개 배포에서 `Allow: /` 와 `Sitemap:` 줄이 보이는지. 미리 보기 배포(`*.vercel.app` 의 브랜치 주소)에서는 `Disallow: /` 뿐이어야 합니다.
2. `/sitemap.xml`: 주소가 모두 `https://nalssam-social-cloud.vercel.app/…/` 꼴인지, 공개한 차시가 들어 있는지.
3. `/llms.txt`, `/llms-full.txt`: 글이 깨지지 않고 한글로 열리는지.
4. 첫 화면에서 페이지 소스 보기: `<link rel="canonical">`, `og:image`, `application/ld+json` 이 있는지.
5. 공유 그림: `/og-default.png` 가 열리는지. 카카오톡이나 슬랙에 주소를 붙여 미리 보기가 나오는지.
6. 구글의 [리치 결과 테스트](https://search.google.com/test/rich-results)에 차시 자료실 주소를 넣어 구조화 데이터 오류가 없는지.
7. Vercel 대시보드의 Analytics 에서 방문이 잡히는지 (운영 배포에서만 셉니다).

## 사람이 직접 해야 하는 일

코드로는 할 수 없는 일입니다. 한 번만 하면 됩니다.

1. **구글 서치 콘솔** (search.google.com/search-console)
   - 속성을 추가하고 소유권을 확인합니다. 'HTML 태그' 방식을 고르면 `content` 값이 나옵니다.
   - 그 값을 Vercel 프로젝트의 환경 변수 `GOOGLE_SITE_VERIFICATION` 에 넣고 다시 배포하면 첫 화면에 `<meta name="google-site-verification">` 이 붙습니다.
   - 확인한 뒤 '사이트맵'에 `sitemap.xml` 을 제출합니다.
2. **네이버 서치어드바이저** (searchadvisor.naver.com)
   - 사이트를 등록하고 소유 확인의 'HTML 태그' 값을 환경 변수 `NAVER_SITE_VERIFICATION` 에 넣고 다시 배포합니다 (`naver-site-verification`).
   - '요청 > 사이트맵 제출'에 `https://nalssam-social-cloud.vercel.app/sitemap.xml` 을 넣고, '웹페이지 수집 > robots.txt' 에서 `robots.txt` 가 읽히는지 봅니다.
3. 빙 웹마스터 도구는 구글 서치 콘솔에서 가져오기로 한 번에 등록할 수 있습니다.

확인용 메타 태그 두 개는 환경 변수를 준 것만, 첫 화면에만 붙습니다 (`src/layouts/Base.astro`). 값이 없으면 아무것도 붙지 않습니다.

## 환경 변수

| 이름 | 쓰임 |
|---|---|
| `SITE_URL` | 사이트 주소. 운영 배포에 `https://nalssam-social-cloud.vercel.app` 를 넣습니다. 하위 경로는 넣지 않습니다. |
| `VERCEL_ENV` | Vercel 이 넣어 줍니다. `production` 일 때만 방문 수 세기 스크립트가 붙습니다. `preview` 이고 `SITE_URL` 이 없으면 그 배포의 주소(`VERCEL_BRANCH_URL`, 없으면 `VERCEL_URL`)를 사이트 주소로 씁니다. |
| `SHOW_DRAFTS` | `1` 이면 초안을 싣는 미리 보기 빌드. 검색에 모두 내놓지 않습니다. 미리 보기 배포에 넣습니다. |
| `GOOGLE_SITE_VERIFICATION`, `NAVER_SITE_VERIFICATION` | 소유 확인 메타 태그의 값. 없어도 됩니다. |

## 방문 수 세기

Vercel Web Analytics 를 씁니다. 쿠키를 쓰지 않고 사람을 알아볼 수 있는 정보를 모으지 않습니다 (이용 조건 페이지에 알립니다). 운영 배포를 빌드할 때만, 사이트·함께하기·학생 페이지·수업 화면에 붙습니다. 인쇄 페이지에는 붙이지 않습니다 (PDF 로 찍힙니다). 로컬과 CI 빌드에는 스크립트가 없습니다. Vercel 프로젝트에서 Web Analytics 를 한 번 켜야 숫자가 보입니다.
