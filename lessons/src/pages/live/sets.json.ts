// /live/sets.json: 실시간 퀴즈에서 고를 수 있는 문제 묶음의 목록. 교사 화면(/live/host/)이 읽는다.
// 이 빌드에 보이는 차시(visibleLessons())의 확인 퀴즈에서 만든다. 차시 번호마다 묶음 하나다 (두 차시 묶음은 둘로 나뉜다).
// 큰 단추로 답하는 문항(맞다/아니다, 보기에서 고르기)만 싣고, 답을 써넣는 문항은 뺀다 (lib/live/sets.ts).
// 공개 빌드에 공개된 차시가 없으면 빈 배열([])이다. 그때 교사 화면은 문제를 직접 쓰게 한다.
// 정답이 들어 있다. 확인 퀴즈 페이지에도 같은 정답이 실려 있으므로 새로 드러나는 것은 없다.
import { bundleOf, isPublic, quizByLesson, scored, semesterLabel, visibleLessons } from '#lib/content.ts';
import type { QuizSet } from '#lib/live/model.ts';
import { toQuizSet } from '#lib/live/sets.ts';

export function GET(): Response {
  const sets: QuizSet[] = visibleLessons().flatMap((lesson) => {
    const ref = bundleOf(lesson);
    return quizByLesson(lesson).flatMap(({ lesson: no, items }) => {
      const set = toQuizSet({
        id: `${lesson.id}#${no}`,
        title: lesson.title,
        course: `${semesterLabel(ref.semester.id)} ${ref.unit.no}단원 ${no}차시`,
        scored: scored(lesson),
        draft: !isPublic(lesson),
      }, items.map((x) => x.item));
      return set ? [set] : [];
    });
  });
  return new Response(JSON.stringify(sets), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
