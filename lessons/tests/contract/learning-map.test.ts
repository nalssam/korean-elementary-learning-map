// 배움 지도 (content/learning-map.yaml, schema/learning-map.ts, loadLearningMap()·mapUnits()·learningOf(). R67).
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as c from '#lib/content.ts';
import { failsWith, tempContent } from './helpers.ts';

const t = tempContent('learning-map');
after(() => t.cleanup());
beforeEach(() => t.reset());
const REAL = path.join(c.ROOT, 'content');
/** 실제 차시표와 배움 지도로 본다 */
function real<T>(fn: () => T): T {
  const was = process.env.CONTENT_DIR;
  process.env.CONTENT_DIR = REAL;
  try { return fn(); } finally { process.env.CONTENT_DIR = was; }
}

test('실제 지도: 단원 스물두 개가 네 갈래에 한 번씩, 모든 성취기준에 선이 하나는 닿는다', () => real(() => {
  const map = c.loadLearningMap();
  const units = c.mapUnits();
  assert.equal(map.strands.length, 4);
  assert.equal(units.length, 22);
  assert.deepEqual(map.strands.flatMap((s) => s.units).sort(), units.map((u) => u.key).sort());
  const ends = new Set(map.links.flatMap((l) => [l.from, l.to]));
  for (const u of units) {
    for (const code of u.unit.standards) assert.ok(ends.has(code), `${u.key} ${code} 에 닿는 선이 없습니다`);
  }
}));

test('실제 지도: 앞뒤가 서로 맞물리고, 차시의 이음은 단원의 이음 안에 있다', () => real(() => {
  const units = c.mapUnits();
  for (const u of units) {
    const { before, after: next } = c.learningOf(u.unit.standards);
    for (const x of next) assert.ok(c.learningOf(x.unit.unit.standards).before.some((y) => y.unit.key === u.key), `${u.key} → ${x.unit.key}`);
    for (const x of [...before, ...next]) assert.notEqual(x.unit.key, u.key);
    // 배우는 차례대로
    const at = (key: string) => units.findIndex((y) => y.key === key);
    for (const x of before) assert.ok(at(x.unit.key) < at(u.key));
    for (const x of next) assert.ok(at(x.unit.key) > at(u.key));
  }
  const unit = c.learningOf(['6사04-01', '6사04-02', '6사04-03']);
  assert.deepEqual(unit.before.map((x) => x.unit.key), ['3-1/2', '4-1/2']);
  assert.deepEqual(c.learningOf(['6사04-01']).before.map((x) => x.unit.key), ['3-1/2']);
}));

test('파일이 없으면 지도가 없는 것이다', () => {
  assert.ok(!fs.existsSync(c.learningMapFile()));
  assert.deepEqual(c.loadLearningMap(), { strands: [], links: [] });
  assert.deepEqual(c.learningOf(['6사04-01']), { before: [], after: [] });
  assert.ok(c.mapUnits().every((u) => u.strand === ''));
});

test('틀리게 적으면 줄 번호와 함께 멈춘다', () => {
  const units = c.mapUnits().map((u) => u.key);
  const [a, b] = [c.mapUnits()[0], c.mapUnits()[1]];
  const write = (keys: string[], links = '[]') => {
    fs.writeFileSync(c.learningMapFile(), `schema_version: 1\nstrands:\n  - id: one\n    title: 갈래\n    note: 설명\n    areas: [영역]\n    units: ${JSON.stringify(keys)}\nlinks: ${links}\n`);
    t.touch(c.learningMapFile());
  };
  const link = (from: string, to: string, why = '까닭입니다.') => `[{ from: ${from}, to: ${to}, why: ${JSON.stringify(why)} }]`;
  write(units);
  assert.equal(c.loadLearningMap().strands.length, 1);
  write([...units, '3-1/9']); failsWith(() => c.loadLearningMap(), '7번째 줄', '차시표(registry.yaml)에 없는 단원입니다: 3-1/9');
  write([...units, units[0]]); failsWith(() => c.loadLearningMap(), `한 단원은 한 갈래에만 넣습니다: ${units[0]}`);
  write(units.slice(1)); failsWith(() => c.loadLearningMap(), `어느 갈래에도 없는 단원입니다: ${units[0]}`);
  write(units, link('6사99-01', b.unit.standards[0])); failsWith(() => c.loadLearningMap(), '차시표의 단원에 없는 성취기준입니다: 6사99-01');
  write(units, link(b.unit.standards[0], a.unit.standards[0])); failsWith(() => c.loadLearningMap(), '선은 먼저 배우는 단원에서 나중에 배우는 단원으로 긋습니다');
  const same = a.unit.standards;
  if (same.length > 1) { write(units, link(same[0], same[1])); failsWith(() => c.loadLearningMap(), '선은 먼저 배우는 단원에서'); }
  write(units, link(a.unit.standards[0], b.unit.standards[0], '가'.repeat(61))); failsWith(() => c.loadLearningMap(), 'why');
});
