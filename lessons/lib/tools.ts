// 사이트의 도구 목록: 차시에 매이지 않고 교사가 제 내용을 넣어 바로 쓰는 것들 (/tools/ 아래의 페이지).
// 도구 페이지를 만드는 사람이 그 페이지와 함께 여기에 한 줄을 더한다. 첫 화면과 /tools/ 는 이 목록만 보고 그린다. 비어 있으면 도구 자리 자체가 나오지 않는다.
// 아직 열 수 없는 도구는 적지 않는다: 누를 수 없는 상자를 만들지 않는다. 함께하기(/live/)의 세 가지는 lib/site.ts 의 LIVE_TOOLS 에 있다.
import type { BoxTone } from './site.ts';

export interface ToolInfo {
  /** 영문 소문자·숫자·하이픈. 목록에서 하나뿐이다. */
  id: string;
  /** 화면에 찍는 이름 */
  name: string;
  /** 무엇을 하는 도구인지 한 줄 */
  line: string;
  /** 여는 곳. base 없는 사이트 안 경로라 href() 를 씌운다. 앞뒤가 "/" 다: "/tools/timer/" */
  route: string;
  /** 색 상자의 색 (R60) */
  tone: BoxTone;
  /** 선 그림: 24 × 24 칸의 path d 값 (자료 종류의 그림 TypeIcon 과 같은 꼴). 이름이 늘 곁에 있으므로 그림만으로 뜻을 전하지 않는다. */
  icon: string;
}

export const TOOLS: readonly ToolInfo[] = [];
