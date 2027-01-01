// 단계를 넘기는 단추를 두 번 누른 것을 가려낸다 (교사 화면 host.ts).
// 앞 단계의 단추와 다음 단계의 단추가 화면 아래 같은 자리에 온다. 교실 컴퓨터에서 바탕 화면의 그림을 열 때처럼 두 번 누르면
// 둘째 누름이 다음 단계의 단추에 떨어져, 투표가 0명으로 마감되거나 다음 문제의 정답이 공개되었다.
// 그래서 단계가 바뀐 뒤 잠깐은 단계 단추를 받지 않고, 두 번 누르기의 둘째 누름(click 의 detail 이 2)도 받지 않는다.
// 목록에서 하나를 빼는 단추('가리기', '내보내기', '지우기')도 둘째 누름을 받지 않는다: 빠진 자리로 다음 것이 당겨 올라와 엉뚱한 것까지 빠진다.
// '문제 더하기'나 '다음 의견'처럼 빠르게 여러 번 누르는 단추는 그대로 둔다.

/** 단계를 넘기는 단추 (data-act) */
export const STEP_ACTS: readonly string[] = ['create-set', 'create-quiz', 'create-poll', 'create-board', 'resume', 'start', 'quiz-next', 'finish', 'finish-now', 'reopen'];

/** 목록에서 하나를 빼는 단추 (data-act) */
export const LIST_ACTS: readonly string[] = ['kick', 'hide', 'unhide', 'post-hide', 'post-allow', 'post-remove', 'remove-question'];

/** 단계가 바뀐 뒤 누르기를 받지 않는 시간 (ms). 두 번 누르는 사이는 길어야 0.5초 남짓이다. */
export const STEP_WAIT_MS = 800;

export class StepGuard {
  #root: ParentNode;
  #stage = '';
  #until = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(root: ParentNode) {
    this.#root = root;
  }

  /** 지금 단계를 알린다 (화면 이름, 회차, 정답 공개 여부를 이은 글). 앞과 다를 때만 잠깐 잠근다. */
  at(stage: string): void {
    if (stage === this.#stage) return;
    this.#stage = stage;
    this.#until = performance.now() + STEP_WAIT_MS;
    this.#mark(true);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#mark(false), STEP_WAIT_MS);
  }

  /** 이 누름을 받아도 되는가 */
  accepts(act: string, e: MouseEvent): boolean {
    if (e.detail > 1 && (STEP_ACTS.includes(act) || LIST_ACTS.includes(act))) return false;
    return !STEP_ACTS.includes(act) || performance.now() >= this.#until;
  }

  /** 잠긴 동안 aria-disabled 를 단다. 화면 낭독기와 시험이 기다릴 수 있다. 모양은 그대로 둔다 (data-wait): 단계마다 단추가 회색으로 깜빡이면 고장처럼 보인다. */
  #mark(on: boolean): void {
    for (const button of this.#root.querySelectorAll<HTMLElement>(STEP_ACTS.map((act) => `[data-act="${act}"]`).join())) {
      if (on) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      button.toggleAttribute('data-wait', on);
    }
  }
}
