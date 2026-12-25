// 곁자료 형식: 검수를 마친 차시 옆에 하나씩 보태는 자료 (content/<id>/add/<kind>.yaml).
//
// 파일 하나 = 자료 하나 = 검수 하나 = 공개 하나. 차시 명세(lesson.yaml)는 건드리지 않는다.
// 겉(id·제목·검수·사실·그림·민감도·인쇄)은 모두 같고 몸(body)만 종류마다 다르다. 몸의 형식은 schema/addon/<kind>.ts 에 하나씩 둔다.
//
// 이 파일은 곁자료 파일 하나만 보고 알 수 있는 것을 검사한다. 차시와 맞는지, 가리킨 것이 있는지, 지문은 lib/content.ts 의 loadAddon() 이 본다.
import { z } from 'zod';
import { AddonFactId, DateStr, LessonId, PrintSpec, SchemaVersion, T, Text } from './common.ts';
import { Fact, Media, Review, Status, recordOrder } from './lesson.ts';
import type { AssetKind, FactUse, MediaUse } from './lesson.ts';
import { coloring } from './addon/coloring.ts';
import { escape } from './addon/escape.ts';
import { performance } from './addon/performance.ts';
import { test } from './addon/test.ts';
import { unit_test } from './addon/unit-test.ts';
import { world } from './addon/world.ts';

const so = z.strictObject;

/** 곁자료의 종류. 파일 이름(add/<kind>.yaml)이자 catalog() 의 kind 다. */
export const ADDON_KINDS = ['test', 'performance', 'unit_test', 'escape', 'world', 'coloring'] as const;
export type AddonKind = (typeof ADDON_KINDS)[number];
/** 사이트가 늘어놓는 자료 종류 전부: 차시 명세의 것과 곁자료의 것 */
export type MaterialKind = AssetKind | AddonKind;
export const isAddonKind = (k: string): k is AddonKind => (ADDON_KINDS as readonly string[]).includes(k);

/** 인쇄물의 벌. main 은 아이에게 주는 것, short 는 그 짧은 판, teacher 는 교사용(정답·채점 기준). 벌마다 PDF 하나다. */
export const SHEET_PARTS = ['main', 'short', 'teacher'] as const;
export type SheetPart = (typeof SHEET_PARTS)[number];
/** 벌마다의 쪽수. main 은 꼭 있다. */
export type Sheets = { main: number } & Partial<Record<SheetPart, number>>;

/** 놀이 자료의 장면 코드를 두는 폴더 (lessons/ 에서 본 경로). 자료 하나에만 맞는 코드라 전개도 모듈처럼 지문에 든다. */
export const SCENE_DIR = 'src/play/scenes';

/** 종류 하나가 내놓는 것 (schema/addon/<kind>.ts). 종류를 만드는 사람은 이것만 채운다. */
export interface AddonSpec<B = unknown> {
  /** body 의 형식. 가리키는 칸 이름은 facts·media·quiz·passage 만 쓴다 (addonRefs 가 이름으로 찾는다). */
  body: z.ZodType<B>;
  /** body 에서 교사만 읽는 칸의 이름 (정답 풀이, 채점 기준). 적지 않은 글은 모두 아이가 읽는 글로 검사한다. */
  teacher: readonly string[];
  /** body 에서 글이 아닌 칸의 이름 (선택값, 방 id). 가리키는 네 칸(facts·media·quiz·passage)은 적지 않아도 빠진다. */
  notProse: readonly string[];
  /** 만들 PDF 의 벌과 쪽수. PDF 가 없는 종류는 적지 않는다. */
  sheets?: (body: B) => Sheets;
  /** 이 자료만 쓰는 장면 코드의 이름 (SCENE_DIR/<이름>.ts). 함께 쓰는 엔진은 적지 않는다 (R20). 글은 장면 코드가 아니라 body 에 둔다. */
  scenes?: (body: B) => string[];
  /** 자료 카드의 한 줄 설명에 붙는 말. 예: "10문항". 없으면 빈 글 */
  format: (body: B) => string;
}

const SPECS = { test, performance, unit_test, escape, world, coloring };
type BodyOf<K extends AddonKind> = z.infer<(typeof SPECS)[K]['body']>;
/** 종류의 표. 종류가 하나 빠지거나 남으면 형식 검사(tsc)가 멈춘다. */
export const ADDON: { readonly [K in AddonKind]: AddonSpec<BodyOf<K>> } = SPECS;

const HEAD = {
  schema_version: SchemaVersion,
  /** 붙는 차시 묶음의 id. 파일이 놓인 폴더와 같아야 한다. */
  id: LessonId,
  /** 자료의 이름. 자료 카드와 인쇄물 머리에 찍힌다. */
  title: T(30),
  status: Status,
  reviews: z.array(Review).default([]),
  /** 공개한 뒤에 고친 것 */
  corrections: z.array(so({ date: DateStr, text: Text })).default([]),
  /** 적지 않으면 차시의 것을 그대로 잇는다. 차시보다 무겁게만 적을 수 있다. */
  sensitivity: so({ level: z.enum(['care', 'no_play']), note: Text.optional() }).optional(),
  /** 이 자료가 스스로 데려온 사실 (f101 부터). 차시의 사실은 여기에 옮겨 적지 않고 "f3" 으로 가리킨다. */
  facts: z.array(Fact.extend({ id: AddonFactId })).default([]),
  /** 이 자료만 쓰는 그림 (add/media/ 아래). 차시의 그림은 옮겨 적지 않고 id 로 가리킨다. */
  media: z.array(Media).default([]),
  print: PrintSpec.optional(),
  teacher_notes: z.array(so({ title: Text, body: z.array(Text).min(1) })).default([]),
};
const Head = so(HEAD);
/** 곁자료 하나. kind 로 갈라지므로 if (a.kind === 'test') 안에서는 a.body 가 평가지의 몸이다. */
export type Addon<K extends AddonKind = AddonKind> = { [P in K]: z.infer<typeof Head> & { kind: P; body: BodyOf<P> } }[K];

type Path = (string | number)[];

// 종류마다 몸의 꼴이 달라서 표에서 꺼낸 함수를 부를 때 한 번만 풀어 준다
const spec = (kind: AddonKind) => ADDON[kind] as unknown as AddonSpec<unknown>;
/** PDF 의 벌과 쪽수. PDF 가 없는 종류는 undefined */
export const sheetsOf = (a: Addon): Sheets | undefined => spec(a.kind).sheets?.(a.body);
/** 이 자료만 쓰는 장면 코드 (lessons/ 에서 본 경로) */
export const scenesOf = (a: Addon): string[] => (spec(a.kind).scenes?.(a.body) ?? []).map((name) => `${SCENE_DIR}/${name}.ts`);
/** 자료 카드의 한 줄 설명에 붙는 말 */
export const formatOf = (a: Addon): string => spec(a.kind).format(a.body);

const schemaOf = <K extends AddonKind>(kind: K) => so({
  ...HEAD,
  kind: z.literal(kind, { error: `파일 이름(${kind}.yaml)과 같은 "${kind}" 를 적습니다` }),
  body: ADDON[kind].body as z.ZodType<unknown>,
}).superRefine((a, ctx) => {
  const issue = (path: Path, message: string) => ctx.addIssue({ code: 'custom', path, message });
  recordOrder(a, issue);
  const dups = (xs: string[]) => [...new Set(xs.filter((x, i) => xs.indexOf(x) !== i))];
  for (const d of dups(a.facts.map((f) => f.id))) issue(['facts'], `사실 id 가 겹칩니다: ${d}`);
  for (const d of dups(a.media.map((m) => m.id))) issue(['media'], `그림 id 가 겹칩니다: ${d}`);
  const sheets = sheetsOf(a as Addon);
  if (a.print && sheets === undefined) issue(['print'], '인쇄물이 없는 종류입니다. print 를 지웁니다');
  if (sheets?.main === 1 && a.print?.sides === 'duplex') issue(['print', 'sides'], '한 쪽짜리 인쇄물입니다. sides 를 지웁니다');
});
/** 종류마다의 온전한 형식. 로더가 파일 이름으로 고른다. */
export const ADDON_SCHEMA = Object.fromEntries(ADDON_KINDS.map((k) => [k, schemaOf(k)])) as unknown as { [K in AddonKind]: z.ZodType<Addon<K>> };

// ───────────── 가리키는 곳 모으기 ─────────────

/** 곁자료가 무엇을 가리키는가. 칸 이름이 곧 갈래다. */
const REF_TO = ['facts', 'media', 'quiz', 'passage'] as const;
export type RefTo = (typeof REF_TO)[number];
const isRefTo = (k: string): k is RefTo => (REF_TO as readonly string[]).includes(k);
export interface AddonRef {
  path: Path;
  ref: string;
  to: RefTo;
  /** 맞고 틀림이 있는 문항(answer 칸이 있는 묶음) 안에서 가리켰다 */
  graded: boolean;
}

/** 곁자료가 가리키는 것 전부: body 의 facts·media·quiz·passage 칸과, 스스로 데려온 그림이 근거로 삼은 사실 */
export function addonRefs(a: Addon): AddonRef[] {
  const out: AddonRef[] = [];
  const walk = (node: unknown, path: Path, graded: boolean): void => {
    if (Array.isArray(node)) { node.forEach((v, i) => walk(v, [...path, i], graded)); return; }
    if (!node || typeof node !== 'object') return;
    const here = graded || 'answer' in node;
    for (const [k, v] of Object.entries(node)) {
      if (!isRefTo(k)) { walk(v, [...path, k], here); continue; }
      // 하나만 적는 칸(media: stone)과 여럿을 늘어놓는 칸(facts: [f1, f2])을 다 받는다
      if (typeof v === 'string') out.push({ path: [...path, k], ref: v, to: k, graded: here });
      else if (Array.isArray(v)) v.forEach((ref, i) => (typeof ref === 'string' ? out.push({ path: [...path, k, i], ref, to: k, graded: here }) : walk(ref, [...path, k, i], here)));
      else walk(v, [...path, k], here);
    }
  };
  walk(a.body, ['body'], false);
  a.media.forEach((m, i) => m.facts.forEach((ref, j) => out.push({ path: ['media', i, 'facts', j], ref, to: 'facts', graded: false })));
  return out;
}

/** 놀이 자료인가. no_play 차시에 둘 수 없고, 피해를 담은 사실이나 실제 사람이 나오는 그림을 가리킬 수 없다. */
const PLAY: readonly AddonKind[] = ['escape', 'world', 'coloring'];
export const isPlay = (kind: AddonKind): boolean => PLAY.includes(kind);
/** 가리킨 자리를 차시 명세의 말(FactUse·MediaUse)로 옮긴다. painfulUseProblem()·mediaUseProblem() 이 그대로 판단한다. */
export const factUseOf = (kind: AddonKind, r: AddonRef): FactUse => (r.path[0] === 'media' ? 'media' : r.graded ? 'quiz' : isPlay(kind) ? `asset:${kind}` : 'worksheet');
export const mediaUseOf = (kind: AddonKind): MediaUse => (isPlay(kind) ? `asset:${kind}` : 'figure');
