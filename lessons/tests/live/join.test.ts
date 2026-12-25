// 학생 화면(/live/join/)을 Chromium 으로 눌러 본다. 두 번 빌드한다 (.cache/tests/join-<pid>/):
//   practice  서버 설정이 없는 빌드(연습 모드). 교사 화면을 띄우지 않고, 시험이 교사 대신 방의 자료를 브라우저의 저장소에 써넣는다.
//   server    서버 설정을 지어내 넣은 빌드. 화면이 내려받은 진짜 SDK 를 시험이 세운 서버에 잇는다 (wire.ts). 규칙은 올릴 규칙 파일 그대로다.
// 기다리는 시간을 보는 시험은 화면의 시계를 멈추고 시험이 돌린다 (page.clock). 느린 컴퓨터에서도 결과가 같다.
// 교사 화면과 함께 처음부터 끝까지 도는 시험은 pages.test.ts 에 있다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { ROOT } from '#lib/content.ts';
import { LOCAL_PREFIX } from '#lib/live/local.ts';
import { LIVE_COPY, endState, lobbyState, openState } from '#lib/live/model.ts';
import type { Mode, Question, RoomConfig, RoomState } from '#lib/live/model.ts';
import { MARK } from '#lib/site.ts';
import { FIXTURES, buildSite, noChromium } from '../contract/helpers.ts';
import { NO_SERVER, PHONE, TV, el, open, shown } from './site.ts';
import type { Site } from './site.ts';
import { WIRED, wire } from './wire.ts';

const skip = await noChromium();
const OUT = path.join(ROOT, '.cache', 'tests', `join-${process.pid}`);
const PRACTICE = path.join(OUT, 'practice'), SERVER = path.join(OUT, 'server');

before(() => {
  buildSite(PRACTICE, { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1', ...NO_SERVER });
  buildSite(SERVER, { CONTENT_DIR: FIXTURES, SHOW_DRAFTS: '1', ...WIRED });
});
after(() => fs.rmSync(OUT, { recursive: true, force: true }));

/** 사이트를 띄워 시험하고, 끝나면 닫는다. 잡지 못한 오류가 있거나 밖으로 나간 요청이 있으면 떨어진다. */
async function visit(dir: string, work: (site: Site) => Promise<void>): Promise<void> {
  const site = await open(dir);
  try {
    await work(site);
    assert.deepEqual(site.errors, []);
    assert.deepEqual(site.outside, []);
  } finally {
    await site.close();
  }
}

// ───────────────────────── 시험이 여는 방 ─────────────────────────

const QUESTIONS: Question[] = [
  { kind: 'choice', text: '돌탑은 무엇을 쌓아 만들까요?', choices: ['돌', '나무', '종이', '유리'], answer: 0 },
  { kind: 'choice', text: '돌탑은 언제 가장 잘 넘어질까요?', choices: ['센 바람이 불 때', '해가 질 때', '비가 그친 뒤', '아무도 없을 때'], answer: 0 },
  { kind: 'ox', text: '돌탑의 맨 아래에는 작은 돌을 놓습니다.', choices: ['맞다', '아니다'], answer: 1 },
];
const QUIZ = { mode: 'quiz', title: '돌탑 퀴즈', scored: true, questions: QUESTIONS } satisfies RoomConfig;
const POLL = { mode: 'poll', question: '운동회에서 무엇을 하고 싶은가요?', options: ['줄넘기', '이어달리기', '보물찾기', '줄다리기', '공 굴리기', '잘 모르겠다'] } satisfies RoomConfig;
const BOARD = { mode: 'board', prompt: '돌탑을 어디에 쌓으면 좋을까요?' } satisfies RoomConfig;

/** 정답을 공개한 상태 */
const revealed = (index: number): RoomState => ({ ...openState(QUIZ, index), revealed: true, closed: true, answer: QUESTIONS[index].answer, counts: QUESTIONS[index].choices.map(() => 0) });

/** 연습 모드의 방 하나. 저장소의 열쇠는 방마다 달라서 한 브라우저에서 여럿을 이어 열어도 섞이지 않는다. */
async function room(site: Site, code: string, mode: Mode = 'quiz') {
  const desk = await site.context.newPage();
  await desk.goto(`${site.origin}/live/sets.json`);
  const put = (key: string, value: unknown) => desk.evaluate(([prefix, room, k, v]) => {
    if (v === null) localStorage.removeItem(`${prefix}${room}:${k}`);
    else localStorage.setItem(`${prefix}${room}:${k}`, v);
    const channel = new BroadcastChannel('nalssam-live');
    channel.postMessage({ code: room });
    channel.close();
  }, [LOCAL_PREFIX, code, key, value === null ? null : JSON.stringify(value)] as const);
  await put('meta', { host: 'a'.repeat(24), mode, createdAt: Date.now() });
  await put('state', lobbyState(QUIZ));
  return {
    code,
    put,
    /** 방의 상태를 쓰고, 학생 화면이 그 화면으로 바뀔 때까지 기다린다 */
    async show(page: Page, state: RoomState, screen: string): Promise<void> {
      await put('state', state);
      await page.waitForSelector(shown(screen));
    },
    /** 이 방의 자료에서 kind 로 시작하는 것. 열쇠는 방 안에서의 이름이다 (p:<id>, a:<회차>:<id>, post:<id>_<칸>). */
    find: (kind: string) => desk.evaluate(([base, k]) => Object.fromEntries(Object.keys(localStorage).filter((key) => key.startsWith(`${base}${k}:`)).map((key) => [key.slice(base.length), JSON.parse(localStorage.getItem(key)!)])), [`${LOCAL_PREFIX}${code}:`, kind] as const) as Promise<Record<string, any>>,
  };
}
type Room = Awaited<ReturnType<typeof room>>;

/** 코드가 실린 주소로 열어 별명을 넣고, 기다리는 화면까지 간다 */
async function enter(site: Site, page: Page, code: string, nickname = '3번'): Promise<void> {
  await page.goto(`${site.origin}/live/join/?code=${code}`);
  await page.waitForSelector(shown('name'));
  await say(page, nickname);
  await page.waitForSelector(shown('wait'));
}
async function say(page: Page, nickname: string): Promise<void> {
  await el(page, 'name-input').fill(nickname);
  await page.locator(shown('name')).getByRole('button', { name: '들어가기' }).click();
}

/** 화면의 시계를 멈춘다 (page.clock.install() 을 먼저 부른다). 이 뒤로는 page.clock.runFor() 로만 시간이 간다. */
const stopClock = (page: Page) => page.clock.pauseAt(Date.now() + 100);
/** 문제가 열린 뒤 누를 수 있을 때까지 */
const unlocked = (page: Page) => page.waitForSelector('.lv-answer:not([disabled])');
const text = async (page: Page, name: string): Promise<string> => ((await el(page, name).textContent()) ?? '').trim();
/** 보이는 글을 줄마다. 빈 줄은 뺀다. */
const lines = async (page: Page, selector: string): Promise<string[]> => (await page.locator(selector).innerText()).split('\n').map((t) => t.trim()).filter(Boolean);
const has = (page: Page, name: string, words: string) => page.waitForFunction(([n, w]) => document.querySelector(`[data-el="${n}"]`)?.textContent?.trim() === w, [name, words] as const);
/** 토큰의 색을 브라우저가 읽은 꼴로 */
const token = (page: Page, name: string) => page.evaluate((n) => {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.color = `var(${n})`;
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}, name);
/** 화면이 바뀌며 초점을 받은 머리 글과 그 둘레의 선. 자판으로 온 사람에게만 선이 그려지므로, 자판으로 온 것이 맞는지도 본다. */
const headRing = (page: Page) => page.evaluate(() => {
  const head = document.activeElement as HTMLElement;
  return [head.matches(':focus-visible') ? head.textContent!.trim() : '자판으로 온 초점이 아닙니다', getComputedStyle(head).outlineStyle];
});
const style = (page: Page, name: string, props: string[]) => el(page, name).evaluate((node, list) => list.map((p) => getComputedStyle(node).getPropertyValue(p)), props);

// ───────────────────────── 들어가기 ─────────────────────────

test('참여 코드 칸: 무엇을 치는지 말하고, 한글 자판으로 친 코드와 통째로 붙여 넣은 주소를 알아보며, 틀리면 까닭을 말한다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const page = await site.page(PHONE);
    const url = `${site.origin}/live/join/`;
    await page.goto(url);
    await page.waitForSelector(shown('code'));
    assert.match(await page.locator('.lv-field', { has: el(page, 'code-input') }).innerText(), /^선생님 화면에 보이는 영어 글자와 숫자 6개/);

    const answers: [typed: string, code: string, says: string][] = [
      ['뮻234', 'ABC234', LIVE_COPY.practiceNotFound],
      ['ㅁㅠㅊ234', 'ABC234', LIVE_COPY.practiceNotFound],
      [`https://nalssam-social-cloud.example.org/live/join/?code=ABC234&utm_source=kakaotalk_message_from_teacher#top`, 'ABC234', LIVE_COPY.practiceNotFound],
      ['가나다라마바', '가나다라마바', '한글 자판입니다. 영어 자판으로 바꿔 다시 쳐 봅시다.'],
      ['ABC2', 'ABC2', '참여 코드는 6글자입니다. 지금 4글자입니다.'],
      ['ABC10O', 'ABC10O', '코드에는 숫자 0·1 과 글자 O·I·L 이 없습니다. 화면의 코드를 다시 봅시다.'],
    ];
    for (const [typed, code, says] of answers) {
      await el(page, 'code-input').fill('');
      await el(page, 'code-input').pressSequentially(typed); // 한 글자씩 친다. maxlength 를 넘는 글자는 들어가지 않는다.
      await page.keyboard.press('Enter');
      await has(page, 'alert-code', says);
      assert.equal(await el(page, 'code-input').inputValue(), code, typed);
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.el), 'code-input', `${typed}: 고칠 칸에 초점이 있다`);
    }

    // 주소에 실려 온 코드가 틀렸을 때도 빈 칸만 보여 주지 않는다
    await page.goto(`${url}?code=ABCD2`);
    await has(page, 'alert-code', '참여 코드는 6글자입니다. 지금 5글자입니다.');
    assert.equal(await el(page, 'alert-code').isVisible(), true);
    assert.equal(await el(page, 'code-input').inputValue(), 'ABCD2');
    // 고쳐 치기 시작하면 알림을 치운다
    await el(page, 'code-input').press('End');
    await page.keyboard.type('3');
    assert.equal(await el(page, 'alert-code').isVisible(), false);
    // 코드 없이 그냥 연 화면은 나무라지 않는다
    await page.goto(url);
    await page.waitForSelector(shown('code'));
    assert.equal(await el(page, 'alert-code').isVisible(), false);
  });
});

test('별명: 실제 이름을 쓰지 말라고 하고 쓸 것을 보여 준다. 내보내면 칸을 비우고, 같은 별명으로는 돌아오지 못한다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const page = await site.page(PHONE);
    const r = await room(site, 'NAM234');
    await page.goto(`${site.origin}/live/join/?code=${r.code}`);
    await page.waitForSelector(shown('name'));
    const screen = await page.locator(shown('name')).innerText();
    assert.ok(screen.includes('실제 이름 전체를 쓰지 않습니다. 3번, 해모둠 2번처럼 써 봅시다.'), screen);
    assert.ok(screen.includes('예: 3번, 해모둠 2번'), screen);

    await say(page, '방구 대장');
    await page.waitForSelector(shown('wait'));
    const [mine] = Object.keys(await r.find('p'));
    await r.put(mine, null);
    await page.waitForSelector(shown('name'));
    assert.equal(await el(page, 'name-input').inputValue(), '');
    await has(page, 'alert-name', '선생님이 별명을 다시 정해 달라고 했습니다. 다른 별명을 써 봅시다.');
    // 빈칸만 바꾼 것도 같은 별명이다
    for (const again of ['방구 대장', '방구대장', ' 방 구 대 장 ']) {
      await say(page, again);
      await has(page, 'alert-name', '앞에서 쓴 별명입니다. 다른 별명을 써 봅시다.');
      assert.deepEqual(await r.find('p'), {}, `'${again}'로 다시 들어왔습니다`);
    }
    // 휴대폰 자판의 '완료'로 낸다. 머리 글에 초점의 네모가 그려지지 않는다.
    await el(page, 'name-input').fill('7번');
    await el(page, 'name-input').press('Enter');
    await page.waitForSelector(shown('wait'));
    assert.deepEqual(await headRing(page), ['들어왔습니다', 'none']);
    assert.deepEqual(Object.values(await r.find('p')).map((p) => p.nickname), ['7번']);
    assert.equal(await text(page, 'me'), '7번');
  });
});

test('별명 화면은 개인정보 안내 페이지가 있을 때만 그리로 가는 링크를 건다', () => {
  const page = fs.readFileSync(path.join(PRACTICE, 'live', 'join', 'index.html'), 'utf8');
  assert.equal(page.includes('href="/privacy/"'), fs.existsSync(path.join(PRACTICE, 'privacy', 'index.html')));
});

// ───────────────────────── 문제가 열린 때 ─────────────────────────

for (const every of [250, 700]) {
  test(`막 열린 문제: 앞의 화면을 ${every / 1000}초마다 두드리던 손은 답을 내지 못한다. 1.5초가 지나면 누른 것이 답이 된다`, { skip }, async () => {
    await visit(PRACTICE, async (site) => {
      const page = await site.page(PHONE);
      await page.clock.install();
      const r = await room(site, 'TAP234');
      await enter(site, page, r.code);
      await stopClock(page);
      const spot = { x: 180, y: 380 };
      const tap = () => page.mouse.click(spot.x, spot.y);
      const before = [['기다리는 화면', openState(QUIZ, 0)], ['정답 공개 화면', openState(QUIZ, 1)]] as const;
      for (const [where, state] of before) {
        for (let i = 0; i < 3; i++) await tap();
        await r.show(page, state, 'ask');
        // 두드리는 자리에 보기가 놓여 있어야 이 시험이 뜻이 있다
        const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest<HTMLElement>('.lv-answer')?.dataset.choice, spot);
        assert.ok(under !== undefined, `${where}: 두드리는 자리에 보기가 없습니다`);
        // 누를 수 없는 동안에도 물음과 보기는 또렷하다 (읽는 때다)
        assert.equal(await page.locator('.lv-answer').first().evaluate((b) => getComputedStyle(b).opacity), '1', where);

        let ms = 0;
        for (; ms < 1500; ms += every) {
          await tap();
          await page.clock.runFor(Math.min(every, 1499 - ms));
        }
        assert.deepEqual(await r.find(`a:${state.round}`), {}, `${where}: 읽기 전에 답이 들어갔습니다`);
        assert.equal(await page.locator(shown('ask')).count(), 1);

        await page.clock.runFor(2);
        await tap();
        await page.waitForSelector(shown('sent'));
        assert.deepEqual(Object.values(await r.find(`a:${state.round}`)).map((a) => String(a.choice)), [under]);
        await r.show(page, revealed(state.index), 'result');
      }
    });
  });
}

test('정답 공개: 맞음은 초록에 체크, 틀림은 주황에 느낌표, 답을 내지 않음은 흰 바탕이다. 글과 그림이 색과 함께 뜻을 전한다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const page = await site.page(PHONE);
    const r = await room(site, 'RES234');
    await enter(site, page, r.code);
    // 문제마다의 답: 맞힌다, 틀린다, 내지 않는다
    const cases = [
      { pick: 0, verdict: 'right', mark: ['right'], colour: '--box-green', says: ['맞았습니다', '정답: 돌'] },
      { pick: 1, verdict: 'wrong', mark: ['wrong'], colour: '--box-orange', says: ['아쉽습니다', '내가 고른 것: 해가 질 때', '정답: 센 바람이 불 때'] },
      { pick: undefined, verdict: 'none', mark: [], colour: '--card', says: ['이번에는 답을 내지 않았습니다', '정답: 아니다'] },
    ];
    for (const [i, c] of cases.entries()) {
      await r.show(page, openState(QUIZ, i), 'ask');
      if (c.pick !== undefined) {
        await unlocked(page);
        await page.locator('.lv-answer').nth(c.pick).press('Enter');
        await page.waitForSelector(shown('sent'));
        assert.deepEqual(await headRing(page), ['답을 냈습니다', 'none']);
      }
      await r.show(page, revealed(i), 'result');
      const box = el(page, 'verdict');
      assert.equal(await box.getAttribute('data-verdict'), c.verdict);
      assert.deepEqual(await style(page, 'verdict', ['background-color', 'border-top-style', 'border-top-color']), [await token(page, c.colour), 'solid', await token(page, '--navy')], c.verdict);
      assert.deepEqual(await lines(page, '[data-el="verdict"]'), c.says);
      const marks = await box.locator('svg').evaluateAll((all) => all.filter((m) => m.getClientRects().length).map((m) => [m.getAttribute('data-mark'), m.getBoundingClientRect().width, m.getBoundingClientRect().height]));
      assert.deepEqual(marks, c.mark.map((m) => [m, 120, 120]));
      // ○ 와 × 는 '맞다·아니다' 문제의 정답이다. 아이의 답이 맞았는지를 이 글자로 알리지 않는다.
      const words = await box.innerText();
      assert.ok(!words.includes(MARK.yes) && !words.includes(MARK.no), words);
      // 밀지 않아도 상자가 한 화면에 다 보인다
      const place = (await box.boundingBox())!;
      assert.ok(place.y + place.height <= PHONE.height, `상자의 끝: ${place.y + place.height}`);
      assert.deepEqual(await headRing(page), [c.says[0], 'none']);
    }
  });
});

test('보기의 색: 퀴즈의 보기에는 맞음의 초록과 틀림의 주황이 없다. 정답이 없는 투표는 여섯 색을 쓴다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const page = await site.page(PHONE);
    const r = await room(site, 'HUE234');
    await enter(site, page, r.code);
    const colours = () => page.locator('.lv-answer').evaluateAll((all) => all.map((b) => getComputedStyle(b).backgroundColor));
    const names = (list: string[]) => Promise.all(list.map((n) => token(page, `--box-${n}`)));
    await r.show(page, openState(QUIZ, 0), 'ask');
    assert.deepEqual(await colours(), await names(['yellow', 'blue', 'purple', 'pink']));
    await r.put('meta', { host: 'a'.repeat(24), mode: 'poll', createdAt: Date.now() });
    await r.put('state', openState(POLL, 0, 1));
    await has(page, 'ask-text', '운동회에서 무엇을 하고 싶은가요?');
    assert.deepEqual(await colours(), await names(['yellow', 'green', 'blue', 'purple', 'pink', 'orange']));
  });
});

// ───────────────────────── 의견 ─────────────────────────

const POSTED = (n: number) => `의견을 냈습니다. 하나 더 낼 수 있습니다. ${n} / 5`;

/** 의견 모으기가 열린 화면 */
async function board(site: Site, code: string, viewport = PHONE): Promise<{ page: Page; r: Room; send: ReturnType<Page['getByRole']>; write: (words: string) => Promise<void> }> {
  const page = await site.page(viewport);
  const r = await room(site, code, 'board');
  await enter(site, page, r.code);
  await r.show(page, openState(BOARD, 0), 'board');
  const send = page.getByRole('button', { name: '의견 내기' });
  return { page, r, send, write: async (words) => { await el(page, 'post-input').fill(words); await send.click(); } };
}

test('의견 내기: 낸 것과 남은 수를 단추 바로 위의 한 줄이 알린다. 두 번 눌러도 그 말을 덮지 않는다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const { page, r, send, write } = await board(site, 'PST234');
    const note = el(page, 'post-closed');
    // 알리는 줄은 처음부터 문서에 있다. 나중에 끼워 넣으면 화면 낭독기가 첫 글을 읽지 않는다.
    assert.equal(await note.getAttribute('role'), 'status');
    assert.equal(await text(page, 'post-closed'), '');

    let n = 0;
    for (const gap of [100, 700]) {
      await write(`의견 ${++n}`);
      await page.waitForTimeout(gap);
      await send.click();
      await has(page, 'post-closed', POSTED(n));
      assert.equal(await el(page, 'alert-post').isVisible(), false, `${gap}ms 뒤에 한 번 더 누르자 알림이 떴습니다`);
      assert.equal(Object.keys(await r.find('post')).length, n, `${gap}ms`);
      assert.equal(await el(page, 'post-input').inputValue(), '');
    }
    // 새로 쓰기 시작하면 앞의 말은 물러난다. 그 뒤에 비우고 누르면 왜 안 되는지 말한다.
    await el(page, 'post-input').press('a');
    assert.equal(await text(page, 'post-closed'), '');
    await el(page, 'post-input').fill('');
    await send.click();
    await has(page, 'alert-post', '의견을 써 봅시다.');

    // 다섯 편째: 칸과 단추가 사라지고, 초점은 까닭을 적은 줄로 간다
    for (; n < 5;) { await write(`의견 ${++n}`); if (n < 5) await has(page, 'post-closed', POSTED(n)); }
    await has(page, 'post-closed', '의견을 5편 모두 냈습니다.');
    assert.equal(await el(page, 'post-form').isVisible(), false);
    assert.equal(await send.isVisible(), false);
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.el), 'post-closed');
    assert.equal(await text(page, 'mine-title'), '내가 낸 의견 5 / 5');
  });
});

test('의견 내기: 자판이 올라와 화면이 낮아져도(420) 단추와 바로 위의 알림이 함께 보인다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const { page, send, write } = await board(site, 'KEY234');
    await page.setViewportSize({ width: PHONE.width, height: 420 });
    await write('학교 뒤뜰');
    await has(page, 'post-closed', POSTED(1));
    const [note, button] = [(await el(page, 'post-closed').boundingBox())!, (await send.boundingBox())!];
    assert.ok(note.y >= 0 && note.y + note.height <= button.y && button.y - (note.y + note.height) <= 24, `알림 ${JSON.stringify(note)}, 단추 ${JSON.stringify(button)}`);
    assert.ok(button.y + button.height <= 420, `단추의 끝: ${button.y + button.height}`);
  });
});

test('의견 마감: 쓰던 글이 사라지지 않고 읽을 수 있게 남으며, 초점은 마감을 알리는 줄로 간다. 가린 의견에는 선생님이 가렸다고 적는다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const { page, r, send, write } = await board(site, 'END234');
    await write('운동장 구석');
    await has(page, 'post-closed', POSTED(1));
    const [[key, post]] = Object.entries(await r.find('post'));
    await r.put(key, { ...post, hidden: true });
    await page.waitForFunction(() => document.querySelector('[data-el="mine"] li')?.textContent?.includes('선생님이 가렸습니다'));
    assert.deepEqual(await lines(page, '[data-el="mine"]'), ['운동장 구석', '선생님이 가렸습니다']);

    await el(page, 'post-input').fill('쓰다 만 글');
    await r.put('state', { ...openState(BOARD, 0), closed: true });
    await has(page, 'post-closed', '선생님이 의견 받기를 마쳤습니다.');
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.el), 'post-closed');
    assert.equal(await send.isVisible(), false);
    assert.equal(await el(page, 'post-form').isVisible(), false);
    assert.deepEqual(await lines(page, '[data-el="post-left"]'), ['내지 못한 글', '쓰다 만 글']);
    assert.equal(await el(page, 'post-left').locator('input, textarea, button').count(), 0, '읽기만 된다');

    // 다시 받으면 쓰던 글이 칸에 그대로 있다
    await r.put('state', openState(BOARD, 0));
    await send.waitFor();
    assert.equal(await el(page, 'post-input').inputValue(), '쓰다 만 글');
    assert.equal(await el(page, 'post-left').isVisible(), false);

    // 선생님이 의견을 비우고 다른 주제를 열면 앞 주제의 것이 남지 않는다
    await r.put(key, null);
    await r.put('state', openState({ mode: 'board', prompt: '돌탑에 어떤 이름을 붙일까요?' }, 0, 1));
    await has(page, 'board-text', '돌탑에 어떤 이름을 붙일까요?');
    assert.equal(await el(page, 'post-input').inputValue(), '');
    assert.equal(await el(page, 'mine').innerText(), '');
    assert.equal(await el(page, 'mine-title').isVisible(), false);
    assert.equal(await text(page, 'post-closed'), '');
  });
});

// ───────────────────────── 끝 ─────────────────────────

test('퀴즈의 끝: 제가 맞힌 수와, 틀렸거나 내지 않은 문제의 물음과 정답을 보인다. 순위도 남의 것도 없다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const page = await site.page(PHONE);
    const r = await room(site, 'FNS234');
    await enter(site, page, r.code);
    const uid = Object.keys(await r.find('p'))[0].slice(2);
    // 내 답을 저장소에 바로 적어 둔다: 첫 문제는 맞고, 둘째는 틀리고, 셋째는 내지 않았다
    const answer = (round: number, choice: number) => r.put(`a:r${round}:${uid}`, { choice, at: 1 });
    await answer(0, 0);
    await answer(1, 2);
    const end = endState(QUIZ, 2);
    const list = () => el(page, 'review').locator('li').evaluateAll((all) => all.map((li) => (li as HTMLElement).innerText.split('\n').map((t) => t.trim()).filter(Boolean).join(' / ')));
    await r.show(page, end, 'end');
    assert.equal(await text(page, 'end-title'), '3문제 가운데 1문제를 맞혔습니다');
    assert.ok((await page.locator(shown('end')).innerText()).includes('선생님이 다음 물음을 열면 이 화면이 바뀝니다. 그대로 둡시다.'));
    assert.equal(await text(page, 'review-title'), '다시 읽어 볼 문제');
    assert.deepEqual(await list(), [
      '2번 문제 / 돌탑은 언제 가장 잘 넘어질까요? / 정답 / 센 바람이 불 때',
      '3번 문제 / 돌탑의 맨 아래에는 작은 돌을 놓습니다. / 정답 / 아니다 / 답을 내지 않았습니다.',
    ]);
    assert.ok(!/순위|등/.test(await page.locator(shown('end')).innerText()));

    // 가운데에 화면을 다시 연 사람도 첫 문제부터 센다
    await page.reload();
    await page.waitForSelector(shown('end'));
    assert.equal(await text(page, 'end-title'), '3문제 가운데 1문제를 맞혔습니다');

    // 점수를 보이지 않기로 한 퀴즈(무게가 있는 차시)는 수를 적지 않고 다시 읽어 볼 것만 보인다
    await r.put('state', { ...end, scored: false });
    await has(page, 'end-title', '끝났습니다');
    assert.equal((await list()).length, 2);
    assert.equal(await el(page, 'review-none').isVisible(), false);

    // 앞의 두 문제만 풀고 끝냈다. 하나도 못 맞혔으면 수부터 보이지 않고 다시 읽어 볼 것을 먼저 보인다.
    await answer(0, 3);
    await page.reload();
    await page.waitForSelector(shown('end'));
    await r.put('state', endState(QUIZ, 1));
    await has(page, 'end-title', '끝났습니다');
    assert.deepEqual((await list()).map((row) => row.slice(0, 5)), ['1번 문제', '2번 문제']);
    const [review, none] = [(await el(page, 'review').boundingBox())!, (await el(page, 'review-none').boundingBox())!];
    assert.ok(review.y < none.y, '다시 읽어 볼 문제가 먼저다');
    assert.ok(!/0문제/.test(await page.locator(shown('end')).innerText()));

    // 모두 맞혔으면 다시 읽어 볼 문제가 없다
    await answer(0, 0);
    await answer(1, 0);
    await page.reload();
    await has(page, 'end-title', '2문제를 모두 맞혔습니다');
    assert.equal(await el(page, 'review-title').isVisible(), false);
    assert.equal(await el(page, 'review').isVisible(), false);

    // 끝난 화면을 그대로 두면, 선생님이 같은 방에서 연 다음 물음이 이 화면에 온다
    await r.put('meta', { host: 'a'.repeat(24), mode: 'poll', createdAt: Date.now() });
    await r.show(page, openState(POLL, 0, 3), 'ask');
    await unlocked(page);
    await page.locator('.lv-answer').nth(1).click();
    await page.waitForSelector(shown('sent'));
    assert.deepEqual(Object.values(await r.find('a:r3')).map((a) => a.choice), [1]);
  });
});

test('퀴즈의 끝: 정답 묶음이 없으면 끝났다고만 말하고 지어내지 않는다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const page = await site.page(PHONE);
    const r = await room(site, 'NAN234');
    await enter(site, page, r.code);
    const { answers: _, scored: __, ...plain } = endState(QUIZ, 2);
    await r.show(page, plain, 'end');
    assert.deepEqual(await lines(page, shown('end')), ['끝났습니다', '선생님이 다음 물음을 열면 이 화면이 바뀝니다. 그대로 둡시다.']);
  });
});

test('답을 고르다 화면을 아래로 당겨도 새로 고쳐지지 않는다. 교사 화면은 그대로 둔다', { skip }, async () => {
  await visit(PRACTICE, async (site) => {
    const pull = async (route: string, viewport: typeof PHONE) => {
      const page = await site.page(viewport);
      await page.goto(`${site.origin}${route}`);
      return page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY);
    };
    assert.equal(await pull('/live/join/', PHONE), 'contain');
    assert.equal(await pull('/live/host/', TV), 'auto');
  });
});

// ───────────────────────── 서버에 이어서 ─────────────────────────

test('서버: 바른 코드를 넣기 전에는 잇지 않고, 방이 닫히면 곧바로 자리를 내준다', { skip }, async () => {
  await visit(SERVER, async (site) => {
    const w = await wire(site.context);
    const page = await site.page(PHONE);
    assert.equal(await w.teacher.createRoom('ABC234', 'quiz', lobbyState(QUIZ)), true);
    let here: Record<string, { online?: boolean }> = {};
    w.teacher.watchPlayers('ABC234', (p) => { here = p; });

    // 코드 없이 열거나 틀린 코드를 넣은 화면은 SDK 도 내려받지 않는다
    await page.goto(`${site.origin}/live/join/`);
    await page.waitForSelector(shown('code'));
    await el(page, 'code-input').fill('ABC2');
    await page.keyboard.press('Enter');
    await has(page, 'alert-code', '참여 코드는 6글자입니다. 지금 4글자입니다.');
    await page.goto(`${site.origin}/live/join/?code=ABC2`);
    await has(page, 'alert-code', '참여 코드는 6글자입니다. 지금 4글자입니다.');
    assert.deepEqual([site.sdk, w.opened], [[], 0]);

    // 바른 꼴이지만 그런 방이 없다
    await el(page, 'code-input').fill('ZZZ234');
    await page.keyboard.press('Enter');
    await has(page, 'alert-code', '그 코드로 열린 방이 없습니다. 선생님 화면의 코드를 다시 봅시다.');
    assert.equal(w.opened, 1);
    // 같은 연결로 다시 찾는다
    await el(page, 'code-input').fill('ABC234');
    await page.keyboard.press('Enter');
    await page.waitForSelector(shown('name'));
    await say(page, '3번');
    await page.waitForSelector(shown('wait'));
    assert.deepEqual([w.opened, w.lines], [1, 1]);

    // 퀴즈가 끝난 것만으로는 끊지 않는다. 다음 물음을 받아야 한다.
    await w.teacher.writeState('ABC234', endState(QUIZ, 0));
    await page.waitForSelector(shown('end'));
    assert.equal(w.lines, 1);
    assert.deepEqual(Object.values(here).map((p) => p.online ?? true), [true]);

    await w.teacher.closeRoom('ABC234');
    await page.waitForSelector(shown('closed'));
    await until(() => w.lines === 0, '닫힌 방의 화면이 연결을 쥐고 있습니다');
    // 스스로 놓은 것을 '연결이 끊겼다'고 알리지 않는다
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-el="offline"]').isVisible(), false);
    assert.equal(w.opened, 1, '다시 이었습니다');
  });
});

/** 조건이 될 때까지 3초까지 기다린다 (화면이 아니라 시험의 서버를 볼 때) */
async function until(ok: () => boolean, message: string): Promise<void> {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((done) => setTimeout(done, 10));
  assert.ok(ok(), message);
}

test('서버: 닿지 않거나, 막혔거나, 느리면 정한 시간 안에 까닭을 말하고 다시 해 보기를 보인다. 연결은 쥐고 있지 않는다', { skip }, async () => {
  const cases: { name: string; fault: (w: Awaited<ReturnType<typeof wire>>) => void; wait: number; says: string }[] = [
    { name: '로그인하는 서버에 닿지 못한다', fault: (w) => { w.faults.login = 'cut'; }, wait: 0, says: LIVE_COPY.connect.unreachable },
    { name: '한 주소에서 너무 많이 들어왔다', fault: (w) => { w.faults.login = 'TOO_MANY_ATTEMPTS_TRY_LATER'; }, wait: 0, says: LIVE_COPY.connect.quota },
    { name: '이 사이트를 받아 주지 않는다', fault: (w) => { w.faults.login = 'ADMIN_ONLY_OPERATION'; }, wait: 0, says: LIVE_COPY.connect.denied },
    { name: '데이터베이스가 막혔거나 자리가 없다', fault: (w) => { w.faults.silent = true; }, wait: 8000, says: LIVE_COPY.connect.slow },
    { name: '이어졌지만 방을 읽지 못한다', fault: (w) => { w.faults.slowReads = true; }, wait: 10_000, says: LIVE_COPY.connect.crowded },
  ];
  assert.equal(new Set(cases.map((c) => c.says)).size, cases.length, '까닭마다 다른 말을 한다');
  for (const c of cases) {
    const site = await open(SERVER);
    try {
      const w = await wire(site.context);
      await w.teacher.createRoom('ABC234', 'quiz', lobbyState(QUIZ));
      c.fault(w);
      const page = await site.page(PHONE);
      await page.clock.install();
      await page.goto(`${site.origin}/live/join/?code=ABC234`);
      if (c.wait) {
        await until(() => w.lines === 1, `${c.name}: 잇지 않았습니다`);
        await stopClock(page);
        await page.clock.runFor(c.wait - 2000);
        assert.equal(await page.locator(shown('loading')).count(), 1, `${c.name}: ${c.wait - 2000}ms 만에 그만두었습니다`);
        assert.equal(await text(page, 'wait-loading'), '아직 잇고 있습니다. 조금 더 기다려 봅시다.', c.name);
        await page.clock.runFor(2500);
      }
      await page.waitForSelector(shown('error'), { timeout: 5000 });
      const screen = await page.locator(shown('error')).innerText();
      assert.ok(screen.includes('이어지지 않았습니다') && screen.includes(c.says), `${c.name}: ${screen}`);
      assert.equal(await page.locator(shown('error')).getByRole('button', { name: '다시 해 보기' }).count(), 1, c.name);
      await until(() => w.lines === 0, `${c.name}: 연결을 쥐고 있습니다`);
    } finally {
      await site.close();
    }
  }
});

test('서버: 답을 보내는 데 1초가 넘으면 보내는 중이라고 알리고, 늦은 답은 몇 번 문제의 것인지 말한다', { skip }, async () => {
  await visit(SERVER, async (site) => {
    const w = await wire(site.context);
    const page = await site.page(PHONE);
    await w.teacher.createRoom('ABC234', 'quiz', lobbyState(QUIZ));
    await enter(site, page, 'ABC234');
    await w.teacher.writeState('ABC234', openState(QUIZ, 0));
    await unlocked(page);

    w.hold();
    const picked = page.locator('.lv-answer').nth(1);
    await picked.click();
    assert.equal(await text(page, 'wait-ask'), '', '곧바로 받아 주는 때에는 깜박이지 않는다');
    await has(page, 'wait-ask', '보내는 중…');
    assert.equal(await page.locator('.lv-answer:not([disabled])').count(), 0, '보내는 동안에는 다시 누를 수 없다');
    assert.deepEqual(await page.locator('.lv-answer').evaluateAll((all) => all.map((b) => getComputedStyle(b).opacity === '1')), [false, true, false, false], '고른 것만 또렷하다');

    // 그 사이에 선생님이 마감하고 정답을 공개하고 다음 문제를 열었다
    await w.teacher.writeState('ABC234', { ...openState(QUIZ, 0), closed: true });
    await page.waitForSelector(shown('sent'));
    assert.equal(await text(page, 'sent-title'), '답이 아직 닿지 않았습니다');
    await w.teacher.writeState('ABC234', revealed(0));
    await page.waitForSelector(shown('result'));
    assert.equal(await text(page, 'verdict-text'), '답이 아직 닿지 않았습니다');
    await w.teacher.writeState('ABC234', openState(QUIZ, 1));
    await page.waitForSelector(shown('ask'));
    assert.equal(await text(page, 'wait-ask'), '', '새 문제에는 앞의 답을 보내는 중이라는 말이 남지 않는다');
    w.letGo();
    await has(page, 'alert-ask', '1번 답은 늦어서 들어가지 않았습니다. 이 문제에 답해 봅시다.');
    assert.equal(await el(page, 'alert-ask').isVisible(), true);

    // 1초가 되기 전에 다음 문제가 열려도, 뒤늦게 그 말이 새 문제에 뜨지 않는다
    await unlocked(page);
    w.hold();
    await page.locator('.lv-answer').first().click();
    await w.teacher.writeState('ABC234', openState(QUIZ, 2));
    await has(page, 'ask-text', QUESTIONS[2].text);
    await page.waitForTimeout(1200);
    assert.equal(await text(page, 'wait-ask'), '', '앞의 답을 보내는 중이라는 말이 새 문제에 떴습니다');
    w.letGo();
    await has(page, 'alert-ask', '2번 답은 늦어서 들어가지 않았습니다. 이 문제에 답해 봅시다.');
    await unlocked(page);
    await page.locator('.lv-answer').nth(QUESTIONS[2].answer).click();
    await page.waitForSelector(shown('sent'));
    // 서버에 남은 답은 때맞춰 낸 하나뿐이다
    const kept = await Promise.all(['r0', 'r1', 'r2'].map(async (round) => Object.keys((await w.server.as('teacher').get(`rooms/ABC234/answers/${round}`) ?? {}) as object).length));
    assert.deepEqual(kept, [0, 0, 1]);

    await w.teacher.writeState('ABC234', endState(QUIZ, 2));
    await has(page, 'end-title', '3문제 가운데 1문제를 맞혔습니다');
    assert.match(await el(page, 'review').innerText(), /^1번 문제\n[\s\S]*답이 늦어서 들어가지 않았습니다\.\n+2번 문제\n[\s\S]*답이 늦어서 들어가지 않았습니다\.$/);
  });
});

test('서버: 의견은 서버가 받아 준 뒤에야 냈다고 말한다. 가린 의견을 곧 알리고, 마감에 걸린 글은 남긴다', { skip }, async () => {
  await visit(SERVER, async (site) => {
    const w = await wire(site.context);
    const page = await site.page(PHONE);
    await w.teacher.createRoom('ABC234', 'board', lobbyState(BOARD));
    await enter(site, page, 'ABC234');
    await w.teacher.writeState('ABC234', openState(BOARD, 0));
    await page.waitForSelector(shown('board'));
    const send = page.getByRole('button', { name: '의견 내기' });
    const write = async (words: string) => { await el(page, 'post-input').fill(words); await send.click(); };

    w.hold();
    await write('운동장 구석');
    await send.click();
    await has(page, 'post-closed', '보내는 중…');
    assert.equal(await el(page, 'mine').innerText(), '', '아직 받지 않은 의견을 낸 것처럼 보였습니다');
    w.letGo();
    await has(page, 'post-closed', POSTED(1));
    assert.equal(await el(page, 'mine').innerText(), '운동장 구석');

    await w.teacher.hidePost('ABC234', 'student1_0', true);
    await page.waitForFunction(() => document.querySelector('[data-el="mine"]')?.textContent?.includes('선생님이 가렸습니다'));

    w.hold();
    await write('늦은 글');
    await w.teacher.writeState('ABC234', { ...openState(BOARD, 0), closed: true });
    await has(page, 'post-closed', '선생님이 의견 받기를 마쳤습니다.');
    w.letGo();
    await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-el="post-left"]')?.innerText.includes('늦은 글'));
    assert.equal(await text(page, 'mine-title'), '내가 낸 의견 1 / 5');
  });
});

test('서버: 인터넷이 끊기면 알리고, 다시 이어지면 그 사이에 열린 문제로 간다. 교사는 지금 이어진 사람을 안다', { skip }, async () => {
  await visit(SERVER, async (site) => {
    const w = await wire(site.context);
    const page = await site.page(PHONE);
    await w.teacher.createRoom('ABC234', 'quiz', lobbyState(QUIZ));
    let here: Record<string, { nickname: string; online?: boolean }> = {};
    w.teacher.watchPlayers('ABC234', (p) => { here = p; });
    await enter(site, page, 'ABC234');
    const banner = page.locator('[data-el="offline"]');
    assert.equal(await banner.isVisible(), false);

    await w.cut();
    await banner.waitFor();
    assert.equal(here.student1.online, false);
    await w.teacher.writeState('ABC234', openState(QUIZ, 0));
    w.back();
    await banner.waitFor({ state: 'hidden' });
    await page.waitForSelector(shown('ask'));
    await until(() => here.student1.online !== false, '다시 이어졌는데 없는 사람으로 남았습니다');

    // 내보내면 별명을 다시 묻고, 새 별명으로 돌아온다
    await w.teacher.removePlayer('ABC234', 'student1');
    await page.waitForSelector(shown('name'));
    await say(page, '3번');
    await has(page, 'alert-name', '앞에서 쓴 별명입니다. 다른 별명을 써 봅시다.');
    await say(page, '해모둠 2번');
    await page.waitForSelector(shown('ask'));
    assert.equal(here.student1.nickname, '해모둠 2번');
  });
});
