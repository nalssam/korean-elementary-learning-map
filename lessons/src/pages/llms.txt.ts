// /llms.txt: AI 검색이 사이트를 한눈에 읽도록 짧게 정리한 안내 (llmstxt.org). 공개된 내용만 담는다 (lib/seo.ts).
import { llmsTxt } from '#lib/seo.ts';

export function GET(): Response {
  return new Response(llmsTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
