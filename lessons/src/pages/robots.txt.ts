// /robots.txt: 공개 빌드는 검색·AI 로봇을 이름까지 불러 들이고, 미리 보기 빌드는 모두 막는다 (lib/seo.ts, docs/SEO.md).
import { robotsTxt } from '#lib/seo.ts';

export function GET(): Response {
  return new Response(robotsTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
