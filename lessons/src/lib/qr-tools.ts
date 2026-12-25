// QR 곁의 단추 줄(src/components/QrTools.astro)을 움직인다: 주소 복사 · QR 그림 저장 · 보내기.
// 결석한 아이와 집에서 복습할 반에는 주소를 학급 앱에 붙이고, 알림장에는 QR 그림을 넣는다. 자료 카드, 수업 화면, 함께하기가 같은 줄을 쓴다.
//
// 빌드할 때 그린 QR: 단추 줄을 그 QR 과 같은 상자에 두면 끝이다. 스크립트를 따로 적지 않는다.
//   <Qr url={url} label="확인 퀴즈 QR 코드" />
//   <QrTools url={url} file={downloadName(id, '확인퀴즈_QR', 'png')} label="확인 퀴즈" />
// 브라우저에서 나중에 그린 QR: 주소 없이 그려 두면 숨어 있다가, 채우면 나타난다. box 는 단추 줄이거나 그것을 담은 상자다.
//   <QrTools label="함께하기" />
//   setQrTools(box, { url, file: `함께하기_${code}_QR.png`, svg });
// <template> 에서 베낀 줄도 setQrTools() 하나로 이어진다. bindQrTools(root) 는 주소가 이미 든 줄을 나중에 붙였을 때만 부른다.
// 글씨를 키우려면 .qrt 의 font-size 하나만 바꾼다 (단추의 안쪽 여백이 따라온다). 누르는 자리의 높이는 --tap 이다.

/** 저장하는 그림의 한 변 (px). 안내문에 크게 넣어도 흐려지지 않는다 */
const SIDE = 1024;
/** 단추의 글을 '복사했습니다'로 바꿔 두는 시간 (ms) */
const SAID_MS = 2000;

const ROW = '[data-qr-tools]';
const drawn = new WeakMap<HTMLElement, SVGSVGElement>();
const timers = new WeakMap<HTMLElement, number>();

export interface QrToolsData {
  /** 온전한 주소. 빈 글이면 줄을 숨긴다 */
  url: string;
  /** 저장할 그림의 이름 (.png 까지) */
  file?: string;
  /** 브라우저에서 그린 QR. 주지 않으면 줄에서 가장 가까운 svg.qr 을 쓴다 */
  svg?: SVGSVGElement;
  /** 무엇의 주소인지. 화면 읽기 프로그램이 '주소 복사: 확인 퀴즈'로 읽는다 */
  label?: string;
}

const rows = (root: ParentNode): HTMLElement[] =>
  [...(root instanceof HTMLElement && root.matches(ROW) ? [root] : []), ...root.querySelectorAll<HTMLElement>(ROW)];
const part = <T extends HTMLElement = HTMLElement>(row: HTMLElement, name: string): T => row.querySelector<T>(`[data-qrt="${name}"]`)!;

/** root 안의 단추 줄을 모두 잇는다. 여러 번 불러도 된다. 주소가 아직 없는 줄은 숨은 채로 둔다. */
export function bindQrTools(root: ParentNode = document): void {
  rows(root).forEach(bind);
}

/** root(단추 줄이거나 그것을 담은 상자)의 단추 줄을 채우고 보인다. 다시 부르면 새 주소와 새 QR 로 바뀐다. */
export function setQrTools(root: ParentNode, { url, file, svg, label }: QrToolsData): void {
  const row = rows(root)[0];
  if (!row) return;
  // 같은 주소로 다시 부르면(대기 화면은 아이가 들어올 때마다 그린다) 보이던 말과 골라 놓은 주소를 지우지 않는다.
  // 주소가 바뀌면 앞의 QR 도 잊는다. 새 QR 을 넘기지 않고 부른 줄이 앞 방의 QR 을 저장해 주면 아이가 닫힌 방으로 간다.
  if (row.dataset.url !== url) {
    quiet(row);
    drawn.delete(row);
  }
  row.dataset.url = url;
  if (file !== undefined) row.dataset.file = file;
  if (svg) drawn.set(row, svg);
  if (label !== undefined) {
    row.dataset.label = label;
    for (const el of row.querySelectorAll('[data-qrt="label"]')) el.textContent = label;
  }
  bind(row);
}

function bind(row: HTMLElement): void {
  // 같은 함수는 여러 번 달아도 하나다
  row.addEventListener('click', press);
  // 눌러도 아무 일이 없는 단추는 보이지 않는다
  part(row, 'save').hidden = !qrOf(row);
  part(row, 'share').hidden = typeof navigator.share !== 'function';
  row.hidden = !row.dataset.url;
}

/** 이 줄의 QR: 넘겨받은 것, 없으면 감싼 상자를 하나씩 올라가며 처음 만나는 것 */
function qrOf(row: HTMLElement): SVGSVGElement | undefined {
  const given = drawn.get(row);
  if (given) return given;
  for (let box = row.parentElement; box; box = box.parentElement) {
    const found = box.querySelectorAll<SVGSVGElement>('svg.qr');
    // 한 상자에 둘이 있으면 어느 것인지 알 수 없다. 남의 QR 을 저장해 주느니 고르지 않는다.
    if (found.length) return found.length === 1 ? found[0] : undefined;
  }
}

function press(e: MouseEvent): void {
  const row = e.currentTarget as HTMLElement;
  const name = (e.target as Element).closest<HTMLElement>('button[data-qrt]')?.dataset.qrt;
  if (name === 'copy') void copy(row);
  else if (name === 'save') save(row);
  else if (name === 'share') void share(row);
}

// ───────── 주소 복사 ─────────

async function copy(row: HTMLElement): Promise<void> {
  const url = row.dataset.url!;
  let done = false;
  if (navigator.clipboard) {
    try { await navigator.clipboard.writeText(url); done = true; } catch { /* 막혀 있다 (앱 안에서 연 화면). 아래로 물러선다 */ }
  }
  // http 로 연 화면과 옛 브라우저에는 clipboard 가 없다. 그때는 기다리지 않고 곧바로 해야 누른 것으로 쳐 준다.
  if (done || copyByField(row, url)) return say(row, 'copy', '주소를 복사했습니다');
  // 그것도 막혀 있으면 주소를 골라 놓은 채로 보여 준다
  const note = part(row, 'note');
  note.classList.remove('visually-hidden');
  note.textContent = '주소를 길게 눌러 복사합니다. 컴퓨터에서는 Ctrl+C를 누릅니다.';
  // 낮은 화면의 QR 창에서는 이 자리가 접힌 곳 아래에 있다
  part(row, 'field').scrollIntoView({ block: 'nearest' });
}

/** 숨은 글상자에 주소를 넣어 고르고 옛 방법으로 복사한다. 되면 도로 숨기고, 안 되면 고른 채로 둔다. */
function copyByField(row: HTMLElement, url: string): boolean {
  quiet(row);
  const field = part<HTMLTextAreaElement>(row, 'field');
  const before = document.activeElement;
  field.value = url;
  field.hidden = false;
  field.focus({ preventScroll: true });
  // 아이폰은 읽기만 하는 글상자에서 select() 를 듣지 않는다
  field.setSelectionRange(0, url.length);
  let done = false;
  try { done = document.execCommand('copy'); } catch { /* 이 길도 막혀 있다 */ }
  if (!done) return false;
  field.hidden = true;
  if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  return true;
}

// ───────── QR 그림 저장 ─────────

function save(row: HTMLElement): void {
  const svg = qrOf(row);
  // 두 번 이어 누르면 같은 그림이 두 벌 생긴다. '내려받습니다'가 보이는 동안의 누름은 앞의 누름과 하나로 본다.
  if (!svg || 'said' in part(row, 'save').dataset) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(toPng(svg));
  a.download = row.dataset.file || 'QR.png';
  a.click();
  // 곧바로 거두면 내려받기를 묻고 시작하는 브라우저(아이패드)가 빈 파일을 받는다
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  say(row, 'save', 'QR 그림을 내려받습니다');
}

/**
 * QR(Qr.astro 와 같은 꼴의 SVG)을 1024×1024 PNG 로 그린다.
 * 한 칸을 온전한 픽셀 수로 맞춘다: 소수로 늘리면 칸의 가장자리가 흐려진다. 나누고 남는 픽셀은 흰 테두리로 간다 (테두리는 늘 네 칸 이상이다).
 */
function toPng(svg: SVGSVGElement): Blob {
  // viewBox 의 한 단위가 QR 의 한 칸이다. 둘레의 흰 네 칸이 이미 들어 있다.
  const cells = svg.viewBox.baseVal.width;
  const px = Math.floor(SIDE / cells);
  const edge = Math.floor((SIDE - px * cells) / 2);
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const pen = canvas.getContext('2d')!;
  // 바탕은 늘 희게: 투명하면 어두운 화면의 앱에서 읽히지 않는다
  pen.fillStyle = 'white';
  pen.fillRect(0, 0, SIDE, SIDE);
  pen.setTransform(px, 0, 0, px, edge, edge);
  pen.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--navy').trim();
  pen.fill(new Path2D(svg.querySelector('.qr-ink')!.getAttribute('d')!));
  // toBlob() 은 쓰지 않는다. 크롬이 한가할 때까지 미루어, 눌러도 1~2초 동안 아무 일이 없을 때가 있다.
  const bytes = atob(canvas.toDataURL('image/png').split(',')[1]!);
  return new Blob([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], { type: 'image/png' });
}

// ───────── 보내기 ─────────

/** 보내기 창을 부른 때 (ms). 창이 닫히면 0 이다. 창은 기기에 하나뿐이라 줄마다 두지 않는다 */
let sharing = 0;

async function share(row: HTMLElement): Promise<void> {
  // 창이 뜨는 사이에 한 번 더 누른 것은 앞의 누름과 하나로 본다. 창이 닫혔다는 답을 주지 않는 기기에서 단추가 죽지 않게 2초까지만 그런다.
  if (Date.now() - sharing < SAID_MS) return;
  sharing = Date.now();
  try {
    await navigator.share({ title: row.dataset.label, url: row.dataset.url });
  } catch (e) {
    // 고르다가 그만둔 것은 그대로 둔다. 보내지 못하는 기기면 주소라도 복사해 준다.
    if ((e as Error).name !== 'AbortError') await copy(row);
  }
  sharing = 0;
}

// ───────── 알리기 ─────────

/** 단추의 글을 2초 동안 바꾸고, 화면 읽기 프로그램에는 role=status 로 한 번 알린다 (단추의 이름은 그대로라 두 번 읽히지 않는다) */
function say(row: HTMLElement, name: string, text: string): void {
  quiet(row);
  part(row, name).dataset.said = '';
  part(row, 'note').textContent = text;
  timers.set(row, window.setTimeout(() => quiet(row), SAID_MS));
}

/** 처음 모습으로 되돌린다 */
function quiet(row: HTMLElement): void {
  clearTimeout(timers.get(row));
  for (const b of row.querySelectorAll<HTMLElement>('[data-said]')) delete b.dataset.said;
  const note = part(row, 'note');
  note.textContent = '';
  note.classList.add('visually-hidden');
  part(row, 'field').hidden = true;
}
