// npm run new -- <묶음 id> [<곁자료 종류>] — 새 묶음의 명세나, 있는 차시에 보태는 곁자료를 본보기에서 만든다 (docs/CONTRACT.md 10절 '새 묶음', R56).
//
//   npm run new -- 5-2/1/02             차시 명세 (docs/template/lesson.yaml)
//   npm run new -- 5-2/1/02 coloring    그 차시의 곁자료 (docs/template/add/coloring.yaml → content/5-2/1/02/add/coloring.yaml)
//
// docs/template/lesson.yaml 을 content/<id>/lesson.yaml 로, 본보기가 가리키는 그림(docs/template/media/)을 content/<id>/media/ 로 복사한다.
// 고치는 것은 셋뿐이다: id 를 그 묶음 id 로, status 를 draft 로, 맨 위에 차시표의 값(학기, 단원, 차시, 교과서 쪽수)을 주석 한 줄로.
// 차시 번호와 쪽수는 차시표에만 있는 값이라 명세의 칸으로 적지 않는다 (1절). 그 밖의 내용은 본보기 그대로이고 아무것도 지어내지 않는다.
// 두 차시 묶음에는 단계마다의 차시 번호(lesson)와 뒤 차시의 세 단계(도입·전개·정리)를 더 적는다. 본보기는 한 차시의 것이라 그대로 두면 읽히지 않는다.
//
// 아무것도 쓰지 않고 멈추는 때 (0 이 아닌 값으로 끝난다):
//   - 차시표(content/registry.yaml)에 없는 id
//   - 이미 명세가 있는 묶음 (이름을 잘못 적은 lesson.yml 따위도 명세로 본다)
//   - content/ 밖으로 나가는 id
//   - 본보기 그림과 이름이 같은데 내용이 다른 그림이 그 묶음의 media/ 에 이미 있을 때 (덮어쓰지 않는다)
//   - 곁자료: 차시 명세가 아직 없을 때, 그 곁자료가 이미 있을 때, 본보기가 없는 종류일 때, 단원 정리가 아닌 묶음의 단원평가지
// CONTENT_DIR 을 따른다. 시험은 .cache/tests/ 아래의 복사본에 만든다.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import * as c from '#lib/content.ts';
import { ASSET_LABEL, ROLE_LABEL } from '#lib/site.ts';
import { ADDON_KINDS, isAddonKind } from '#schema/addon.ts';
import { Lesson } from '#schema/lesson.ts';
import { UsageError, parseArgs, rel } from '../checks/lib.mjs';

const USAGE = `쓰는 법: npm run new -- <묶음 id> [<곁자료 종류>]
  예: npm run new -- 5-2/1/02            차시 명세
      npm run new -- 5-2/1/02 escape     그 차시의 방탈출
  묶음 id 는 차시표(content/registry.yaml)에 적힌 학기/단원/묶음입니다.`;

const TEMPLATE = path.join(c.ROOT, 'docs', 'template', 'lesson.yaml');
const TEMPLATE_MEDIA = path.join(c.ROOT, 'docs', 'template', 'media');
// "5-2/1/02", "5-2/1/03-04". 점·빈칸·역슬래시가 든 id 는 여기에서 걸러진다 (폴더 밖으로 나가는 id).
const ID = /^[3-6]-[12]\/[1-9]\d?\/\d{2}(?:-\d{2})?$/;

/** 멈추는 까닭. 글만 보여 주고 1 로 끝낸다. */
class Stop extends Error {}

/** 차시표에 없는 id 일 때 그 단원(없으면 그 학기)에 있는 묶음 id 를 알려 준다 */
function nearby(id) {
  const [semester, unit] = id.split('/');
  const all = c.allBundles();
  const sameUnit = all.filter((b) => b.semester.id === semester && String(b.unit.no) === unit);
  if (sameUnit.length) return `이 단원의 묶음: ${sameUnit.map((b) => b.id).join(', ')}`;
  const sameSemester = all.filter((b) => b.semester.id === semester);
  if (sameSemester.length) return `${c.semesterLabel(semester)}의 단원: ${[...new Set(sameSemester.map((b) => `${b.unit.no}단원`))].join(', ')}`;
  return c.loadRegistry().semesters.some((s) => s.id === semester)
    ? `${c.semesterLabel(semester)}는 아직 차시표가 없습니다. 차시표에 단원과 묶음을 먼저 적습니다`
    : '';
}

/** 맨 위에 붙이는 주석 한 줄: 차시표에서 옮겨 적은 값 */
function headerLine(ref) {
  const role = ROLE_LABEL[ref.bundle.role];
  return `# ${c.semesterLabel(ref.semester.id)} ${ref.unit.no}단원 「${ref.unit.title}」 · ${c.lessonsLabel(ref.lessons)}${role ? ` (${role})` : ''} · 교과서 ${c.pagesLabel(ref.pages)}. 차시표에서 옮겨 적은 주석이고 명세의 칸이 아닙니다.`;
}

/** 본보기의 글에서 id 와 status 줄을 바꾼다. 두 줄은 맨 바깥에 꼭 한 번씩 있다 (tests/repo/template.test.ts 가 본보기를 지킨다). */
function fill(text, id, ref) {
  const swap = (src, key, value) => {
    const re = new RegExp(`^${key}: .*$`, 'gm');
    const hits = src.match(re) ?? [];
    if (hits.length !== 1) throw new Error(`본보기(docs/template/lesson.yaml)에 맨 바깥의 "${key}:" 줄이 ${hits.length}개 있습니다. 하나여야 합니다`);
    return src.replace(re, `${key}: ${value}`);
  };
  return `${headerLine(ref)}\n${swap(swap(text, 'id', id), 'status', 'draft')}`;
}

/**
 * 두 차시 묶음의 흐름과 퀴즈. 본보기는 한 차시의 것이라 그대로 두면 읽히지 않는다 (차시표 254묶음 가운데 98묶음이 두 차시짜리다).
 * 본보기의 단계에는 앞 차시의 번호를 적고, 뒤 차시마다 같은 단계를 이어 적는다. 뒤 차시에는 아직 띄울 장이 없으므로 uses 와 slides 는 적지 않는다.
 * 본보기의 장은 모두 앞 차시의 것이다. 그래서 그 장이 띄우는 퀴즈 문항에도 앞 차시의 번호를 적는다 (적지 않은 문항은 마지막 차시의 것이다).
 */
function spreadLessons(text, [first, ...later]) {
  if (!later.length) return text;
  const { data, lineOf } = c.parseSpecText(Lesson, text, TEMPLATE);
  // 한 줄을 여러 줄로 바꿀 때에도 제자리에 두고 마지막에 잇는다. 그래야 lineOf() 의 번호가 끝까지 맞는다.
  const lines = text.split('\n');
  const swap = (at, re, to) => { const i = lineOf(at) - 1; lines[i] = lines[i].replace(re, to); };
  data.flow.forEach((_, i) => swap(['flow', i], /^(\s*)- /, `$1- lesson: ${first}\n$1  `));
  for (const s of data.slides) if (s.layout === 'quiz') swap(['quiz', 'items', s.item - 1], /^(\s*)- .*$/, `$&\n$1  lesson: ${first}`);
  // 흐름의 끝: 마지막 단계에서 들여 쓴 줄이 이어지는 데까지
  let end = lineOf(['flow', data.flow.length - 1]) - 1;
  while (/^\s+\S/.test(lines[end + 1] ?? '')) end++;
  const steps = later.flatMap((n) => [
    `# 여기부터 ${n}차시입니다. 이 차시에 띄울 장은 slides 맨 뒤에 이어 적고, 단계마다 쓰는 자료(uses)와 slides: [첫 장, 끝 장] 을 적습니다.`,
    ...YAML.stringify(data.flow.map(({ phase, minutes, title, do: todo }) => ({ lesson: n, phase, minutes, title, do: todo })), { lineWidth: 0 }).trimEnd().split('\n'),
  ]);
  lines[end] = [lines[end], ...steps.map((l) => `  ${l}`)].join('\n');
  return lines.join('\n');
}

/** npm run new -- <묶음 id> <종류>: 곁자료의 본보기(docs/template/add/<종류>.yaml)를 그 묶음의 add/ 에 놓는다 */
function addAddon(id, kind, ref) {
  const key = `${id}#${kind}`, file = c.keyFile(key);
  if (!c.hasLesson(id)) throw new Stop(`${id} 에 차시 명세가 아직 없습니다. 곁자료는 차시에 붙습니다. 먼저 npm run new -- ${id}`);
  if (kind === 'unit_test' && ref.role !== 'review') throw new Stop(`단원평가지는 단원 정리 묶음에 만듭니다. 이 단원의 정리 묶음: ${ref.unit.bundles.filter((b) => b.role === 'review').map((b) => `${ref.semester.id}/${ref.unit.no}/${b.id}`).join(', ') || '없음'}`);
  if (fs.existsSync(file)) throw new Stop(`${rel(file)} 가 이미 있습니다. 덮어쓰지 않습니다.`);
  const template = path.join(c.ROOT, 'docs', 'template', 'add', `${kind}.yaml`);
  if (!fs.existsSync(template)) throw new Stop(`${ASSET_LABEL[kind]}의 본보기(${rel(template)})가 아직 없습니다. 지금 만들 수 있는 곁자료: ${ADDON_KINDS.filter((k) => fs.existsSync(path.join(path.dirname(template), `${k}.yaml`))).map((k) => `${k}(${ASSET_LABEL[k]})`).join(', ')}`);
  const text = fill(fs.readFileSync(template, 'utf8'), id, ref);
  c.parseKeyText(key, text, file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  console.log([`만들었습니다: ${rel(file)}`, '', '이제 할 일',
    '  1. 칸을 채웁니다. 차시의 사실은 f3, 차시의 문항은 q2, 앞 묶음의 것은 05/f3 처럼 가리킵니다. 새 사실은 f101 부터 적습니다.',
    `  2. npm run check -- --only ${id}`, `  3. npm run factsheet -- ${key}`,
    `  4. 검수 기록 넷과 새 사실의 두 확인: npm run sign -- ${key} voice --by "별명"`,
    `  5. 날쌤이 읽고 승인한 뒤 공개합니다: npm run sign -- ${key} owner --by "날쌤". status: published 는 날쌤만 적습니다.`].join('\n'));
  return 0;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    if (args._.length !== 1 && args._.length !== 2) throw new UsageError(args._.length ? `묶음 id 하나와 곁자료 종류 하나까지 적습니다 (지금: ${args._.join(' ')})` : '묶음 id 를 적습니다');
    if (args._[1] && !isAddonKind(args._[1])) throw new UsageError(`묶음 id 는 하나만 적고, 그 뒤에는 곁자료의 종류를 적습니다: ${ADDON_KINDS.map((k) => `${k}(${ASSET_LABEL[k]})`).join(', ')} (지금: ${args._.join(' ')})`);
  } catch (e) {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${USAGE}`); return 2; }
    throw e;
  }
  const id = args._[0].trim().replace(/^\/+|\/+$/g, '');

  if (!ID.test(id)) throw new Stop(`"${args._[0]}" 는 묶음 id 꼴이 아닙니다. 학기/단원/묶음 꼴로 적습니다 (예: 5-2/1/02, 5-2/1/04-05).`);
  const ref = c.findBundle(id);
  if (!ref) {
    const hint = nearby(id);
    throw new Stop(`차시표(${rel(path.join(c.contentDir(), 'registry.yaml'))})에 ${id} 가 없습니다.${hint ? ` ${hint}.` : ''}\n차시표에 없는 묶음은 만들지 않습니다. 묶음 id 를 고치거나 차시표에 먼저 적습니다.`);
  }

  if (args._[1]) return addAddon(id, args._[1], ref);

  const root = path.resolve(c.contentDir());
  const dir = path.resolve(c.lessonDir(id));
  if (!dir.startsWith(root + path.sep)) throw new Stop(`${id}: 명세 폴더(${rel(root)}) 밖을 가리킵니다. 아무것도 쓰지 않았습니다.`);
  const file = c.lessonFile(id);
  if (c.hasLesson(id)) throw new Stop(`${rel(file)} 가 이미 있습니다. 이미 있는 명세는 덮어쓰지 않습니다.`);
  // 이름을 잘못 적은 명세(lesson.yml, leson.yaml)도 명세로 본다. 새로 만들면 한 묶음에 명세가 둘이 된다. 무엇이 잘못 적은 이름인지는 검사와 같은 함수가 정한다.
  const misnamed = c.orphanLessons().filter((f) => path.posix.dirname(f) === id).map((f) => path.posix.basename(f));
  if (misnamed.length) throw new Stop(`${rel(dir)} 에 명세로 보이는 파일이 있습니다 (${misnamed.join(', ')}). 이름을 lesson.yaml 로 고쳐 씁니다. 새로 만들지 않았습니다.`);

  // 본보기가 가리키는 그림. 같은 이름의 다른 그림이 이미 있으면 덮어쓰지 않고 멈춘다 (먼저 넣어 둔 사진을 잃지 않게).
  const media = fs.existsSync(TEMPLATE_MEDIA) ? fs.readdirSync(TEMPLATE_MEDIA).filter((f) => fs.statSync(path.join(TEMPLATE_MEDIA, f)).isFile()) : [];
  const clash = media.filter((f) => {
    const to = path.join(dir, 'media', f);
    return fs.existsSync(to) && !fs.readFileSync(to).equals(fs.readFileSync(path.join(TEMPLATE_MEDIA, f)));
  });
  if (clash.length) throw new Stop(`${rel(path.join(dir, 'media'))} 에 본보기 그림과 이름이 같은 다른 파일이 있습니다 (${clash.join(', ')}). 덮어쓰지 않고 멈춥니다. 그 파일의 이름을 바꾼 뒤 다시 돌립니다.`);

  const text = fill(spreadLessons(fs.readFileSync(TEMPLATE, 'utf8'), ref.lessons), id, ref);
  // 쓰기 전에 읽어 본다. 본보기가 형식에 맞지 않으면 아무것도 쓰지 않는다.
  const lesson = c.parseLessonText(text, file);
  if (lesson.id !== id || lesson.status !== 'draft') throw new Error(`만든 명세의 id 나 status 가 맞지 않습니다 (id ${lesson.id}, status ${lesson.status})`);

  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  for (const f of media) {
    const to = path.join(dir, 'media', f);
    if (!fs.existsSync(to)) fs.copyFileSync(path.join(TEMPLATE_MEDIA, f), to);
  }
  fs.writeFileSync(file, text);

  const course = `${c.semesterLabel(ref.semester.id)} ${ref.unit.no}단원 「${ref.unit.title}」 ${c.lessonsLabel(ref.lessons)} · 교과서 ${c.pagesLabel(ref.pages)}`;
  const examples = lesson.media.map((m) => m.id).join(', ');
  console.log([
    `만들었습니다: ${rel(file)}`,
    `  ${course}`,
    `  본보기 그림 ${media.length}개를 ${rel(path.join(dir, 'media'))}/ 에 함께 복사했습니다.`,
    '',
    '이제 할 일',
    `  1. 명세를 채웁니다. 칸마다 윗줄의 주석을 읽고, 본보기의 글은 모두 이 차시의 글로 바꿉니다.${examples ? ` 본보기 그림(${examples})은 실제 그림으로 바꾸거나, 지우고 그 그림을 가리키는 칸도 함께 지웁니다.` : ''}`,
    ...(ref.lessons.length > 1 ? [`     ${c.lessonsLabel(ref.lessons)} 묶음이라 흐름(flow)에 ${ref.lessons.slice(1).map((n) => `${n}차시`).join(', ')}의 단계를 더해 두었습니다. 그 차시에 띄울 장을 slides 맨 뒤에 적고, 단계마다 그 장의 범위를 적습니다.`] : []),
    '  2. npm run check 로 검사하고, npm run dev 로 화면을 봅니다.',
    `  3. npm run factsheet -- ${id} 로 사실 대조표를 찍어, 글마다 가리킨 사실과 맞는지 봅니다.`,
    '  4. 검수 기록 넷을 남깁니다: 사실 대조(fact), 베끼기 검사(originality), 문장 다듬기(voice), 화면·인쇄 점검(print).',
    `     예: npm run sign -- ${id} voice --by "별명". 베끼기 검사 기록은 날쌤이 npm run check:originality -- ${id} --record 로 적습니다.`,
    `  5. 사실마다 서로 다른 두 확인자의 확인 기록을 남깁니다. 예: npm run sign -- ${id} check --all --by "별명"`,
    `  6. content/updates.yaml 에 새 자료 소식을 하나 적습니다 (kind: new, lessons: ["${id}"]). 차시가 공개되어야 공개 사이트에 보입니다.`,
    '  7. 날쌤이 읽고 승인한 뒤 공개합니다. 승인(owner)과 status: published 는 날쌤만 적습니다.',
    '     공개할 때 6의 소식의 date 를 공개한 날로 고칩니다 (명세를 쓴 날로 두면 올린 날이 틀리게 보입니다).',
  ].join('\n'));
  return 0;
}

try {
  process.exitCode = main();
} catch (e) {
  // 멈춘 까닭과 명세를 읽다 난 오류(SpecError)는 글만, 그 밖의 오류는 어디에서 났는지도 보여 준다
  console.error(e instanceof Stop || e?.name === 'SpecError' ? `${e.message}` : e);
  process.exitCode = 1;
}
