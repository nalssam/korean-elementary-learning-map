// /llms-full.txt: llms.txt 에 공개된 차시마다 성취기준, 학습 목표, 자료와 주소를 덧붙인 안내 (lib/seo.ts).
import { llmsFullTxt } from '#lib/seo.ts';

export function GET(): Response {
  return new Response(llmsFullTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
