// 서버 규칙(backend/firebase/database.rules.json)을 그대로 읽어, 그 규칙이 지키는 서버를 메모리에 하나 세운다.
// 통로의 시험이 '이 쓰기를 서버가 정말 받아 주는가'까지 보게 하려는 것이다. 진짜 에뮬레이터는 자바와 내려받기가 있어야 해서 시험에 넣지 않는다.
//
// 규칙의 식은 자바스크립트로 그대로 읽힌다. 우리 규칙에 쓰인 말(data·newData·root·auth·now·query·$이름, matches·beginsWith)만 갖추었다.
// 규칙의 뜻은 이렇다.
//   .read .write  맨 위에서 그 자리까지 내려가며 하나라도 참이면 된다. 그보다 아래의 것은 보지 않는다.
//   .validate     쓰고 난 자료에서, 맨 위부터 그 자리까지와 쓴 것 안의 모든 자리가 참이어야 한다. 지워진 자리는 보지 않는다.
//   식이 던지면 거짓이다.
//   여러 길을 한 번에 쓰면 newData 는 모두 쓰고 난 자료이고, 하나라도 막히면 아무것도 쓰이지 않는다.
//   query 의 startAt·endAt·equalTo 는 어떤 값과 같은지만 볼 수 있다. 크기를 견주거나 셈하는 규칙은 진짜 서버가 받지 않아서, 여기서도 읽을 때 던진다.
// 이 넷은 공식 에뮬레이터(4.11.2)와 진짜 SDK 로 견주어 보았다.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '#lib/content.ts';
import type { Db } from '#lib/live/firebase.ts';

interface Rules { [key: string]: Rules | string | boolean }
/** 규칙 나무에서 길 하나가 닿은 자리. vars 는 지나온 $이름 의 값이다. */
interface Place { at: string[]; rules: Rules; vars: Record<string, string> }

/** 시험의 화면 하나: Db 에 연결을 끊고 잇는 손잡이를 더했다 */
export interface Screen extends Db {
  /** 연결이 끊긴다. 돌려준 것을 부르면 그제야 서버가 알고, 맡겨 둔 것(onDisconnect)을 쓴다. 와이파이를 옮기면 서버는 늦게 안다. */
  cut(): () => void;
  /** 다시 이어진다. 끊긴 동안 쓰려던 것이 이때 간다. */
  back(): void;
  readonly connected: boolean;
}

const RULES = (JSON.parse(fs.readFileSync(path.join(ROOT, 'backend', 'firebase', 'database.rules.json'), 'utf8')) as { rules: Rules }).rules;

(function check(rules: Rules): void {
  for (const rule of Object.values(rules)) {
    if (typeof rule === 'object') check(rule);
    else if (typeof rule === 'string' && /query\.(startAt|endAt|equalTo)\s*(<|>|[-+*/%])|(<=?|>=?|[-+*/%])\s*query\.(startAt|endAt|equalTo)/.test(rule)) throw new Error(`진짜 서버가 받지 않는 규칙입니다 (물음의 끝은 같은지만 볼 수 있습니다): ${rule}`);
  }
})(RULES);

const split = (p: string): string[] => p.split('/').filter(Boolean);
const isTree = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const read = (tree: unknown, at: string[]): unknown => at.reduce<unknown>((node, key) => (isTree(node) ? node[key] ?? null : null), tree);

/** at 의 자리를 value 로 바꾼 새 나무. 빈 묶음은 남지 않는다 (서버가 그렇다). */
function write(tree: unknown, at: string[], value: unknown): unknown {
  if (!at.length) return value;
  const [key, ...rest] = at;
  const next: Record<string, unknown> = { ...(isTree(tree) ? tree : {}) };
  const child = write(next[key] ?? null, rest, value);
  if (child === null) delete next[key];
  else next[key] = child;
  return Object.keys(next).length ? next : null;
}

/** 보낸 값을 서버가 두는 꼴로: 배열은 차례를 열쇠로 하는 묶음, 서버의 때는 now, 빈 묶음은 없는 것 */
function stored(value: unknown, now: number): unknown {
  if (value === undefined) throw new Error('서버는 undefined 를 받지 않습니다');
  if (!isTree(value)) return value;
  if (value['.sv'] === 'timestamp') return now;
  const entries = Object.entries(value).map(([k, v]) => [k, stored(v, now)] as const).filter(([, v]) => v !== null);
  return entries.length ? Object.fromEntries(entries) : null;
}

/** 규칙의 식이 보는 자료 (data, newData, root) */
class Snapshot {
  private readonly tree: unknown;
  private readonly at: string[];
  constructor(tree: unknown, at: string[]) {
    this.tree = tree;
    this.at = at;
  }
  val(): unknown { return read(this.tree, this.at); }
  exists(): boolean { return this.val() !== null; }
  child(p: string): Snapshot { return new Snapshot(this.tree, [...this.at, ...split(p)]); }
  parent(): Snapshot { return new Snapshot(this.tree, this.at.slice(0, -1)); }
  hasChildren(keys: string[]): boolean { return keys.every((k) => this.child(k).exists()); }
  isString(): boolean { return typeof this.val() === 'string'; }
  isNumber(): boolean { return typeof this.val() === 'number'; }
  isBoolean(): boolean { return typeof this.val() === 'boolean'; }
}

// 식은 따로 둔 자리에서 돌린다. 글에 matches 와 beginsWith 를 더해도 이 과정의 String 은 그대로다.
const context = vm.createContext({});
vm.runInContext('String.prototype.matches = function (re) { return re.test(this); }; String.prototype.beginsWith = String.prototype.startsWith;', context);
const compiled = new Map<string, (...values: unknown[]) => unknown>();

function holds(rule: Rules | string | boolean | undefined, scope: Record<string, unknown>): boolean {
  if (typeof rule !== 'string') return rule === true;
  const names = Object.keys(scope);
  const key = `(function (${names.join(', ')}) { return (${rule}); })`;
  if (!compiled.has(key)) compiled.set(key, vm.runInContext(key, context) as (...values: unknown[]) => unknown);
  try {
    return compiled.get(key)!(...Object.values(scope)) === true;
  } catch {
    return false;
  }
}

/** 길을 따라 내려가며 규칙이 있는 자리를 모은다. 이름이 같은 자리가 먼저이고, 없으면 $이름 이 받는다. */
function places(at: string[]): Place[] {
  const out: Place[] = [{ at: [], rules: RULES, vars: {} }];
  for (const [i, key] of at.entries()) {
    const { rules, vars } = out[i];
    const name = Object.hasOwn(rules, key) ? key : Object.keys(rules).find((k) => k.startsWith('$'));
    const next = name === undefined ? undefined : rules[name];
    if (typeof next !== 'object') break;
    out.push({ at: at.slice(0, i + 1), rules: next, vars: name!.startsWith('$') ? { ...vars, [name!]: key } : vars });
  }
  return out;
}

/** 나무에서 at 과 그 아래에 있는 모든 자리의 길 */
const under = (tree: unknown, at: string[]): string[][] => {
  const node = read(tree, at);
  return node === null ? [] : [at, ...(isTree(node) ? Object.keys(node).flatMap((k) => under(tree, [...at, k])) : [])];
};

/** 묶음을 통째로 읽을 때의 query. 끝을 정해 물을 때는 여기에 덮어쓴다. */
const PLAIN = { orderByValue: false, orderByKey: true, orderByPriority: false, orderByChild: null, startAt: null, endAt: null, equalTo: null, limitToFirst: null, limitToLast: null };

/** 규칙이 지키는 서버 하나. as(uid) 는 그 사람으로 로그인한 화면의 Db 다. */
export function rulesServer(start = 1_800_000_000_000) {
  let tree: unknown = null;
  let now = start;
  const watchers = new Set<() => void>();
  const tellAll = () => { for (const tell of [...watchers]) tell(); };

  const scope = (place: Place, uid: string | null, after: unknown, query: object) => ({
    auth: uid === null ? null : { uid }, now, query, root: new Snapshot(tree, []), data: new Snapshot(tree, place.at), newData: new Snapshot(after, place.at), ...place.vars,
  });
  const may = (kind: '.read' | '.write', at: string[], uid: string | null, after: unknown, query: object = PLAIN): boolean =>
    places(at).some((place) => holds(place.rules[kind], scope(place, uid, after, query)));
  const valid = (at: string[], uid: string | null, after: unknown): boolean => {
    const above = at.map((_, i) => at.slice(0, i)).filter((p) => read(after, p) !== null);
    return [...above, ...under(after, at)].every((p) => {
      const place = places(p).at(-1)!;
      return place.at.length < p.length || place.rules['.validate'] === undefined || holds(place.rules['.validate'], scope(place, uid, after, PLAIN));
    });
  };
  const refuse = (p: string) => Object.assign(new Error(`PERMISSION_DENIED: Permission denied at /${p}`), { code: 'PERMISSION_DENIED' });

  return {
    /** 시간이 흐른다 */
    later: async (ms: number): Promise<void> => { now += ms; },
    as(uid: string | null): Screen {
      let connected = true;
      let line = new Set<() => void>();
      const waiting: (() => void)[] = [];
      const listening = new Set<(on: boolean) => void>();

      /** 쓰고 난 자료. 규칙이 막으면 던진다. */
      const tried = (values: Record<string, unknown>): unknown => {
        const list = Object.entries(values).map(([p, value]) => [split(p), value] as const);
        const after = list.reduce<unknown>((t, [at, value]) => write(t, at, stored(value, now)), tree);
        for (const [at] of list) if (!may('.write', at, uid, after) || !valid(at, uid, after)) throw refuse(at.join('/'));
        return after;
      };
      const put = async (values: Record<string, unknown>): Promise<void> => {
        if (!connected) await new Promise<void>((go) => { waiting.push(go); });
        now += 1; // 쓸 때마다 시간이 간다. 멈춰 있으면 '지금'이라고 고쳐 쓴 때가 옛것과 같아서 바꾸지 않은 것으로 읽힌다.
        tree = tried(values);
        tellAll();
      };
      const get = (p: string, query?: object): unknown => {
        if (!may('.read', split(p), uid, tree, query)) throw refuse(p);
        return read(tree, split(p));
      };
      const turn = (on: boolean) => {
        connected = on;
        for (const cb of [...listening]) cb(on);
      };
      const cut = () => {
        const left = line;
        line = new Set();
        if (connected) turn(false);
        return () => {
          for (const run of left) run();
          left.clear();
        };
      };
      return {
        get: async (p) => get(p),
        set: (p, value) => put({ [p]: value }),
        remove: (p) => put({ [p]: null }),
        update: put,
        async upTo(p, end, limit) {
          const all = get(p, { ...PLAIN, orderByKey: false, orderByValue: true, endAt: end, limitToFirst: limit });
          const rows = Object.entries(isTree(all) ? all as Record<string, number> : {}).filter(([, v]) => v <= end).sort((a, b) => a[1] - b[1]).slice(0, limit);
          return rows.length ? Object.fromEntries(rows) : null;
        },
        async onDisconnect(p, value) {
          tried({ [p]: value });
          line.add(() => {
            try { tree = tried({ [p]: value }); } catch { return; }
            tellAll();
          });
        },
        watch(p, cb, onDenied) {
          if (p === '.info/connected') {
            listening.add(cb);
            queueMicrotask(() => { if (listening.has(cb)) cb(connected); });
            return () => { listening.delete(cb); };
          }
          let last: string | undefined;
          const tell = () => {
            if (!connected) return;
            let value: unknown;
            try { value = get(p); } catch { watchers.delete(tell); onDenied(); return; }
            if (JSON.stringify(value) === last) return;
            last = JSON.stringify(value);
            cb(value);
          };
          watchers.add(tell);
          queueMicrotask(() => { if (watchers.has(tell)) tell(); });
          return () => { watchers.delete(tell); };
        },
        serverTime: () => ({ '.sv': 'timestamp' }),
        release: () => { cut()(); },
        cut,
        back() {
          turn(true);
          for (const go of waiting.splice(0)) go();
          tellAll();
        },
        get connected() { return connected; },
      };
    },
  };
}
