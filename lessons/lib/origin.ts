// 사이트 주소(origin)를 정하는 한 곳. astro.config.mjs 와 lib/content.ts 의 absoluteUrl() 이 함께 쓴다.
// 의존하는 파일이 없다 (astro.config.mjs 가 부를 수 있도록).
//
// 1순위는 SITE_URL 이다 (빈 글은 주지 않은 것으로 본다).
// 없으면 Vercel 의 미리 보기 배포(VERCEL_ENV=preview)에서만 그 배포의 주소를 쓴다: VERCEL_BRANCH_URL, 없으면 VERCEL_URL.
// 두 환경 변수는 https:// 없이 호스트만 준다. Vercel 밖에서는 이 함수가 하는 일이 없다.
export function siteUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  if (env.SITE_URL) return env.SITE_URL;
  if (env.VERCEL_ENV === 'preview') {
    const host = env.VERCEL_BRANCH_URL || env.VERCEL_URL;
    if (host) return `https://${host}`;
  }
  return undefined;
}
