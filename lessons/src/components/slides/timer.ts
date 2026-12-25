// 활동 장의 시계 (T). 활동 장에 적힌 시간(button[data-timer][data-seconds], ActivitySlide.astro)을 누르면 거꾸로 센다.
//
//   누르면 시작, 다시 누르면 멈춤      +1분, 처음부터, 끝나면 소리: 조작 단추의 윗줄
// 시계는 하나다. 장을 넘기면 오른쪽 위에 작게 이어지고, 그 활동 장으로 돌아오면 상자에서 다시 크게 보인다.
// 시간을 재지 않는 차시(scored 가 false. docs/CONTRACT.md 5절)에는 그 단추가 없으므로 시계도 없고 T 도 듣지 않는다.
// 끝나면 바깥 파일 없이 브라우저가 소리를 한 번 낸다. 화면 읽기 프로그램에는 1분마다, 그리고 끝났을 때만 알린다.
import { SLIDE_COPY, TIMER_COPY } from './copy.ts';

/** ready 켜지 않음 / run 도는 중 / stop 멈춤 / done 끝 */
export type TimerState = 'ready' | 'run' | 'stop' | 'done';

export interface Timer {
  /** 지금 장에 시계가 있거나 다른 장에서 켠 시계가 있는가 */
  here(): boolean;
  /** 지금 장의 시계를, 없으면 켜 둔 시계를 켜고 멈춘다 */
  toggle(): void;
  /** 장이 바뀌었다 */
  turned(): void;
  /** 숫자를 글자만 찍을 때의 크기로 되돌린다 (장의 글 크기를 고르기 전에) */
  small(): void;
  /** 숫자를 장에 들어가는 가장 큰 크기로 키운다 */
  fit(): void;
}

/** 초 → "4:05" */
export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const MINUTE = 60_000;
/** 상자 안 숫자의 크기 (무대 px). 큰 것부터 해 보고 장에 들어가는 것을 쓴다. 마지막은 '4분'을 찍는 크기다 */
const SIZES = [160, 136, 112, 72];

interface Stage {
  /** 지금 장 */
  slide(): HTMLElement;
  /** 장의 글과 그림이 자리를 넘지 않는가 */
  fits(slide: HTMLElement): boolean;
  /** 화면 읽기 프로그램에 알린다 */
  tell(text: string): void;
  /** 시계가 켜지거나 멈추거나 없어졌다 */
  changed(): void;
}

/** 이 차시에 시계가 있으면 만든다. 상자의 단추(disabled)도 이때부터 듣는다 */
export function createTimer(stage: HTMLElement, on: Stage): Timer | undefined {
  const boxes = [...stage.querySelectorAll<HTMLButtonElement>('button[data-timer]')];
  const chip = stage.querySelector<HTMLButtonElement>('.stage-clock');
  const bar = stage.querySelector<HTMLElement>('.hud-clock');
  if (!boxes.length || !chip || !bar) return undefined;
  const part = (name: string) => bar.querySelector<HTMLButtonElement>(`[data-clock="${name}"]`)!;

  /** 재고 있는 상자. 켠 적이 없거나 처음으로 되돌렸으면 없다 */
  let box: HTMLButtonElement | undefined;
  let state: TimerState = 'ready';
  /** 돌지 않을 때의 남은 시간 (ms) */
  let left = 0;
  /** 도는 동안 끝나는 때 (ms). 글자를 고치는 일이 밀려도 끝나는 때는 밀리지 않는다 */
  let until = 0;
  let ticking = 0;
  let toldMinute = 0;
  let sound = true;
  let audio: AudioContext | undefined;

  const planned = (b: HTMLElement) => Number(b.dataset.seconds) * 1000;
  const remaining = () => (state === 'run' ? Math.max(0, until - Date.now()) : left);
  /** 단추와 글쇠가 가리키는 상자: 지금 장의 것, 없으면 재고 있는 것 */
  const target = () => on.slide().querySelector<HTMLButtonElement>('button[data-timer]') ?? box;

  /** 끝났음을 알리는 소리 한 번 (종처럼 1.5초 동안 잦아든다) */
  function ring() {
    if (!sound || !audio) return;
    void audio.resume();
    const at = audio.currentTime;
    for (const [hz, level] of [[880, 0.4], [1760, 0.15]]) {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(level, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.5);
      tone.connect(gain).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 1.5);
    }
  }

  /** 지금 상태대로 그린다. 재지 않는 상자에는 명세에 적힌 분이 그대로 있다 */
  function paint() {
    if (state === 'run' && until <= Date.now()) { finish(); return; }
    const seconds = Math.ceil(remaining() / 1000);
    const minute = Math.ceil(seconds / 60);
    for (const b of boxes) {
      const mine = b === box;
      const now: TimerState = mine ? state : 'ready';
      const text = now === 'ready' ? `${(mine ? left : planned(b)) / MINUTE}${SLIDE_COPY.minuteUnit}` : clock(seconds);
      b.closest<HTMLElement>('.sl-aside')!.dataset.time = now;
      b.querySelector('.sl-aside-label')!.textContent = TIMER_COPY.label[now];
      b.querySelector('.sl-aside-big')!.textContent = text;
      b.setAttribute('aria-label', TIMER_COPY.name[now](now === 'run' ? `${minute}${SLIDE_COPY.minuteUnit}` : text));
    }
    chip!.dataset.time = state;
    chip!.querySelector('.stage-clock-label')!.textContent = TIMER_COPY.label[state];
    chip!.querySelector('.stage-clock-left')!.textContent = clock(seconds);
    chip!.setAttribute('aria-label', TIMER_COPY.name[state](state === 'run' ? `${minute}${SLIDE_COPY.minuteUnit}` : clock(seconds)));
    // 다른 장에 가 있는 동안에만 오른쪽 위에 보인다
    chip!.hidden = !box || state === 'ready' || on.slide().contains(box);
    part('toggle').firstElementChild!.textContent = TIMER_COPY.act[target() === box ? state : 'ready'];
    if (state === 'run' && minute < toldMinute) { toldMinute = minute; on.tell(TIMER_COPY.minutes(minute)); }
  }

  function set(next: TimerState, ms: number) {
    clearInterval(ticking);
    state = next;
    left = ms;
    if (next === 'run') {
      until = Date.now() + ms;
      toldMinute = Math.ceil(ms / MINUTE);
      ticking = window.setInterval(paint, 200);
      // 소리는 사람이 누른 때에만 준비할 수 있다 (브라우저의 규칙)
      try { audio ??= new AudioContext(); void audio.resume(); } catch { /* 소리를 낼 수 없는 기기에서는 화면으로만 알린다 */ }
    }
    paint();
    fit();
    on.changed();
  }
  function finish() { set('done', 0); ring(); on.tell(TIMER_COPY.over); }

  function toggle(which = target()) {
    if (!which) return;
    const mine = which === box;
    box = which;
    if (mine && state === 'run') set('stop', remaining());
    else set('run', !mine || state === 'done' ? planned(which) : left);
  }
  /** 1분 더. 끝난 뒤에 누르면 그 1분을 바로 잰다 */
  function more() {
    const which = target();
    if (!which) return;
    const mine = which === box;
    box = which;
    if (mine) set(state === 'done' ? 'run' : state, remaining() + MINUTE);
    else set('ready', planned(which) + MINUTE);
  }
  function reset() {
    if (!box || target() !== box) return;
    box = undefined;
    set('ready', 0);
  }

  const small = () => { for (const b of boxes) b.style.removeProperty('--clock'); };
  function fit() {
    small();
    if (!box || state === 'ready' || !on.slide().contains(box)) return;
    const big = box.querySelector<HTMLElement>('.sl-aside-big')!;
    for (const size of SIZES) {
      box.style.setProperty('--clock', String(size));
      if (big.scrollWidth <= big.clientWidth + 1 && on.fits(on.slide())) return;
    }
  }

  // 마우스로 누른 단추는 초점을 놓는다: 이어서 누른 Space 가 시계를 멈추지 않고 다음 장으로 가게
  const press = (el: HTMLElement, act: () => void) => el.addEventListener('click', (e) => { act(); if (e.detail > 0) el.blur(); });
  for (const b of boxes) { b.disabled = false; press(b, () => toggle(b)); }
  press(chip, () => toggle(box));
  press(part('toggle'), toggle);
  press(part('more'), more);
  press(part('reset'), reset);
  press(part('sound'), () => { sound = !sound; part('sound').setAttribute('aria-pressed', String(sound)); });

  return {
    here: () => !!target(),
    toggle: () => toggle(),
    small, fit,
    turned() {
      // 끝난 시계는 다음 장까지 따라가지 않는다
      if (state === 'done') { box = undefined; state = 'ready'; }
      paint();
    },
  };
}
