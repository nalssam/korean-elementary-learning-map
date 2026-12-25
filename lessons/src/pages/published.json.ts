// /published.json: 공개된 묶음과 곁자료의 열쇠를 차시표 순서로 늘어놓은 JSON 배열. 감싸는 칸이 없다: ["5-2/1/01","5-2/1/01#test","5-2/1/02-03"] (docs/CONTRACT.md 3절).
// 묶음은 id 그대로, 곁자료는 "<묶음 id>#<종류>"(catalog() 의 key 와 같은 글)로 묶음 바로 뒤에 온다. 차시 명세 안의 자료(학습지, 카드 …)는 묶음과 함께 공개되므로 따로 적지 않는다.
// 배포 워크플로가 지금 사이트의 이 파일과 새 빌드의 이 파일을 견주어, 새로 공개되는 것과 사이트에서 빠지는 것을 배포 요약에 적는다.
// 미리 보기 빌드(SHOW_DRAFTS=1)에서도 공개된 것만 나온다.
import { isPublic, visibleAddons, visibleLessons } from '#lib/content.ts';

export function GET(): Response {
  const keys = visibleLessons().filter(isPublic).flatMap((l) => [l.id, ...visibleAddons(l.id).filter((a) => isPublic(a.view)).map((a) => a.key)]);
  return new Response(JSON.stringify(keys), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
