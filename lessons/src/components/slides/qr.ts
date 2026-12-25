// 수업 화면의 QR 창(R25)에 싣는 학생 페이지. 차시 안내 페이지(KitStudent.astro)와 같은 주소를 같은 absoluteUrl() 로 만든다.
// 안내 페이지의 다른 것(학습지, 인쇄물 등)은 싣지 않는다.
import { absoluteUrl, materialsOf } from '#lib/content.ts';
import { hasQr } from '#lib/site.ts';
import type { MaterialKind } from '#schema/addon.ts';
import type { Lesson } from '#schema/lesson.ts';

export interface StudentPage {
  kind: MaterialKind;
  /** 페이지 이름. 예: "확인 퀴즈" */
  name: string;
  /** 종이와 화면에 박히는 온전한 주소 (QR 에 담는 글) */
  url: string;
}

/** 이 차시에 준비된 학생 페이지. 이번 빌드에 실리는 자료 가운데 아이가 QR 로 여는 것 모두다 (종류를 여기에 적지 않는다). */
export const studentPages = (lesson: Lesson): StudentPage[] =>
  materialsOf(lesson).filter((m) => hasQr(m.kind)).map((m) => ({ kind: m.kind, name: m.label, url: absoluteUrl(m.route) }));
