// 곁자료(content/<id>/add/<kind>.yaml)를 쓰는 시험이 같이 쓰는 도우미와, 종류마다의 가장 작은 본보기. (*.test.ts 가 아니라서 시험으로 돌지 않는다.)
// 종류의 몸(schema/addon/<kind>.ts)을 바꾸는 담당은 아래 BODY 의 제 줄을 새 형식에 맞게 고친다.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import * as c from '#lib/content.ts';
import type { AddonKind } from '#schema/addon.ts';
import { passRows } from './helpers.ts';
import type { tempContent } from './helpers.ts';

export type Raw = Record<string, any>;
type Temp = ReturnType<typeof tempContent>;

export const BODY: Record<AddonKind, () => Raw> = {
  test: () => ({ pages: 2, items: [{ quiz: 'q3' }, { type: 'ox', q: '돌탑은 물로 만든다.', answer: false, explain: '돌로 만듭니다.', facts: ['f101'] }], key: '교사만 읽는 풀이를 여기에 적는다' }),
  unit_test: () => ({ pages: 2, items: [{ quiz: '01/q3' }] }),
  performance: () => ({ task: '돌탑을 그려 봅시다', media: 'stone', facts: ['f1'], rubric: [{ level: '잘함', what: '돌의 차례를 말한다' }, { level: '보통', what: '돌을 그린다' }] }),
  escape: () => ({ rooms: [{ room: 'one', story: '돌탑 앞에 섰습니다', media: 'stone', facts: ['f1'], locks: [{ quiz: 'q1' }] }] }),
  world: () => ({ missions: [{ say: '돌을 찾아봅시다', quiz: 'q1', facts: ['f1'] }] }),
  coloring: () => ({ media: 'stone', look_for: ['돌이 몇 개인지 세어 봅시다'], facts: ['f1'] }),
};
/** 곁자료가 스스로 데려온 사실 하나 */
export const FACT = (id = 'f101'): Raw => ({ id, claim: '돌탑은 돌로 만든다는 시험용 사실이다.', sources: [{ name: '시험용 출처', url: 'https://example.org/fact/101', quote: '시험용 근거', accessed: '2026-11-18' }] });

/** 그 종류의 가장 작은 곁자료 */
export function make(id: string, kind: AddonKind, change: (a: Raw) => void = () => {}): Raw {
  const a: Raw = { schema_version: 1, id, kind, title: `시험용 ${kind}`, status: 'draft', ...(kind === 'test' ? { facts: [FACT()] } : {}), body: BODY[kind]() };
  change(a);
  return a;
}

/** 시험용 명세의 복사본(tempContent)에 곁자료를 놓고 고치고 공개한다 */
export function addonTools(t: Temp) {
  const file = (id: string, kind: AddonKind) => path.join(t.dir, ...id.split('/'), 'add', `${kind}.yaml`);
  const put = (id: string, kind: AddonKind, raw: Raw = make(id, kind)): string => {
    const f = file(id, kind);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, YAML.stringify(raw));
    t.touch(f);
    return f;
  };
  const edit = (id: string, kind: AddonKind, change: (a: Raw) => void): void => {
    const raw = YAML.parse(fs.readFileSync(file(id, kind), 'utf8'));
    change(raw);
    put(id, kind, raw);
  };
  /** 사실마다 두 확인자의 기록을 적는다 (명세와 곁자료의 꼴이 같다) */
  const confirm = (raw: Raw, seals: Record<string, string>): void => {
    for (const f of raw.facts ?? []) f.checks = ['ai:검증자A', 'ai:검증자B'].map((by) => ({ by, date: '2026-11-19', verdict: 'confirmed', seal: seals[f.id] }));
  };
  return {
    file, put, edit, confirm,
    /** 차시를 지금 내용의 기록으로 공개한다 */
    publishLesson(id: string): void {
      t.edit(id, (l) => { const s = c.sealsOf(id); confirm(l, s.facts); l.reviews = passRows(s.lesson); l.status = 'published'; });
    },
    /** 곁자료를 지금 내용의 기록으로 공개한다 */
    publish(id: string, kind: AddonKind): void {
      const s = c.sealsOf(`${id}#${kind}`);
      edit(id, kind, (a) => { confirm(a, s.facts); a.reviews = passRows(s.lesson); a.status = 'published'; });
    },
  };
}
