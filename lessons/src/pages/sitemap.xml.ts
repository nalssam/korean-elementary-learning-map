// /sitemap.xml: 이 빌드에서 검색에 내놓는 페이지의 온전한 주소. 미리 보기 빌드는 비어 있다 (lib/seo.ts).
import { sitemapXml } from '#lib/seo.ts';

export function GET(): Response {
  return new Response(sitemapXml(), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
