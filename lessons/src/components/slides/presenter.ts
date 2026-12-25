// 발표자 창 (P). 화면이 둘인 교실에서 교사만 보는 창: 지금 장, 다음 장, 교사 메모, 지난 시간.
//
// 같은 수업 화면 주소를 ?presenter=<열쇠> 로 한 번 더 연 창이다. 두 창은 BroadcastChannel 로만 이야기하고, 아무것도 저장하거나 보내지 않는다.
//   수업 화면 → 발표자 창   몇 번 장인지, 항목이 몇 개 드러났는지, 정답을 열었는지
//   발표자 창 → 수업 화면   누른 글쇠. 발표용 리모컨은 앞에 있는 창에만 글쇠를 보내므로, 그 창이 어느 쪽이든 수업 화면이 넘어간다
// 장을 넘기는 일은 언제나 수업 화면이 한다. 발표자 창은 따라 그리기만 한다.
// 열쇠는 창의 이름(window.name)에 둔다: 수업 화면을 새로 고치거나 나갔다 돌아와도 열어 둔 발표자 창과 다시 이어지고, 창을 닫으면 없어진다.
import { DESK_COPY } from './copy.ts';

/** 두 창이 맞추는 것의 전부 */
export interface StageState {
  /** 장 번호 (1부터) */
  no: number;
  /** 드러난 항목의 수 */
  step: number;
  /** 퀴즈의 정답을 열었는가 */
  open: boolean;
}
type Message = { state: StageState } | { key: string; shift: boolean } | { ask: true } | { bye: true };

const PARAM = 'presenter';
const NAME = 'nalssam-stage-';

/** 이 브라우저에서 발표자 창을 쓸 수 있는가 (iPadOS 15.3 까지는 BroadcastChannel 이 없다) */
export const canPresent = (): boolean => 'BroadcastChannel' in window;

/** 이 페이지가 발표자 창으로 열렸으면 그 열쇠 */
export const presenterRoom = (): string | null => (canPresent() ? new URLSearchParams(location.search).get(PARAM) : null);

const channel = (room: string) => new BroadcastChannel(`${room}:${location.pathname}`);

/** 수업 화면 쪽. tell() 은 장이 바뀔 때마다, open() 은 P 를 누를 때 부른다. */
export function hostPresenter(on: { state(): StageState; key(key: string, shift: boolean): void }): { tell(): void; open(): boolean } {
  let line: BroadcastChannel | undefined;
  const say = (m: Message) => line?.postMessage(m);
  const tell = () => say({ state: on.state() });
  function connect() {
    line = channel(window.name);
    line.addEventListener('message', ({ data }: MessageEvent<Message>) => {
      if ('ask' in data) tell();
      else if ('key' in data) on.key(data.key, data.shift);
    });
  }
  // 새로 고치거나 돌아온 창: 열어 둔 발표자 창이 있으면 다시 잇는다
  if (canPresent() && window.name.startsWith(NAME)) connect();
  addEventListener('pagehide', () => say({ bye: true }));
  addEventListener('pageshow', (e) => { if (e.persisted) tell(); });
  return {
    tell,
    /** 발표자 창을 열거나, 열려 있으면 앞으로 가져온다. 브라우저가 막으면 false */
    open() {
      if (!line) {
        window.name = NAME + Math.random().toString(36).slice(2, 10);
        connect();
      }
      // 빈 주소로 부르면 열려 있던 창을 새로 싣지 않고 그대로 돌려준다 (지난 시간이 0 이 되지 않는다)
      const win = window.open('', `${window.name}-desk`, 'popup,width=1180,height=720');
      if (!win) return false;
      const url = new URL(location.href);
      url.search = new URLSearchParams({ [PARAM]: window.name }).toString();
      if (win.location.pathname !== url.pathname || !win.location.search) win.location.replace(url.href);
      win.focus();
      return true;
    },
  };
}

/** 흐름 단계 하나: 첫 장, 이름, 시작하고 끝나는 때 (묶음의 처음부터 센 분) */
export interface PlanStep { from: number; name: string; start: number; end: number }

/** 초 → "4:05" */
export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** 발표자 창 쪽. draw 는 받은 대로 지금 장과 다음 장을 그리고, isKey 는 수업 화면이 듣는 글쇠인지 답한다. */
export function runPresenter(room: string, desk: HTMLElement, on: { draw(state: StageState): void; isKey(key: string): boolean }): void {
  const part = <T extends HTMLElement>(name: string) => desk.querySelector<T>(`.desk-${name}`);
  const line = channel(room);
  const send = (key: string, shift = false) => line.postMessage({ key, shift } satisfies Message);

  // ───── 지난 시간과 이 단계 남은 시간 ─────
  // 남은 시간은 흐름의 분에서 셈한다. 시간을 재지 않는 차시(scored 가 false)에는 data-plan 이 없어 지난 시간만 센다.
  const plan: PlanStep[] = JSON.parse(desk.dataset.plan ?? '[]');
  const stepAt = (no: number) => [...plan].reverse().find((p) => p.from <= no) ?? plan[0];
  let no = 1;
  let since = Date.now();
  /** 시계를 켠 때에 하던 단계가 시작하는 분. 수업 가운데나 묶음의 둘째 차시에서 창을 열어도 그 단계의 처음부터 센다 */
  let base: number | undefined;
  const elapsed = part('elapsed')!;
  const left = part('left');
  function tick() {
    const s = Math.floor((Date.now() - since) / 1000);
    elapsed.textContent = clock(s);
    const step = stepAt(no);
    if (!left || !step || base === undefined) return;
    const rest = (step.end - base) * 60 - s;
    part('phase')!.textContent = step.name;
    part('left-label')!.textContent = rest < 0 ? DESK_COPY.over : DESK_COPY.left;
    left.textContent = clock(Math.abs(rest));
  }
  function restart() { since = Date.now(); base = stepAt(no)?.start; tick(); }
  setInterval(tick, 500);

  // ───── 수업 화면을 따라 그린다 ─────
  const tip = part('tip')!;
  const note = (text: string) => { tip.textContent = text; tip.hidden = !text; };
  // 새로 고친 것이면 곧 다시 말을 건다. 1.5초가 지나도 말이 없으면 이어지지 않은 것이다
  const wait = () => window.setTimeout(() => note(DESK_COPY.lost), 1500);
  let waiting = wait();
  let opened: number | undefined;
  let turned = false;
  line.addEventListener('message', ({ data }: MessageEvent<Message>) => {
    if ('bye' in data) { clearTimeout(waiting); waiting = wait(); return; }
    if (!('state' in data)) return;
    clearTimeout(waiting);
    no = data.state.no;
    opened ??= no;
    base ??= stepAt(no)?.start;
    // 창을 어디에 두는지는 장을 한 번 넘길 때까지만 알린다
    turned ||= no !== opened;
    note(turned ? '' : DESK_COPY.tip);
    on.draw(data.state);
    tick();
  });
  line.postMessage({ ask: true } satisfies Message);

  // ───── 누르면 수업 화면으로 보낸다 ─────
  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement).closest('button')) return;
    if (!on.isKey(e.key)) return;
    send(e.key, e.shiftKey);
    e.preventDefault();
  });
  desk.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    if (button.dataset.key) send(button.dataset.key); else restart();
    // 마우스로 누른 단추는 초점을 놓는다: 이어서 누른 Space 가 그 단추를 또 누르지 않게
    if (e.detail > 0) button.blur();
  });
}
