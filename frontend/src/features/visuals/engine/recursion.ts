/** A function that calls itself, drawn as a tree of calls. The calls really happen: the tree is a record of our own code. */
import { FROM_MODERATE, type Frame } from './frames';

export interface Call { id: number; label: string; parent: number | null; depth: number; x: number; value: string | null; known: boolean }
export interface TreeState { calls: Call[]; now: number; stack: number[]; width: number; depth: number }

interface Rule<A, V> {
  first: A;
  name: (a: A) => string;
  base: (a: A) => V | null;
  calls: (a: A) => A[];
  join: (a: A, parts: V[]) => V;
  work: (a: A, parts: V[]) => string;
  memo?: boolean;
}

const fib: Rule<number, number> = {
  first: 5, name: (n) => `fib(${n})`, base: (n) => (n < 2 ? n : null), calls: (n) => [n - 1, n - 2],
  join: (_, [a, b]) => a + b, work: (_, [a, b]) => `${a} + ${b}`,
};
const RULES = {
  factorial: {
    first: 5, name: (n: number) => `fact(${n})`, base: (n: number) => (n <= 1 ? 1 : null), calls: (n: number) => [n - 1],
    join: (n: number, [a]: number[]) => n * a, work: (n: number, [a]: number[]) => `${n} × ${a}`,
  } as Rule<number, number>,
  fibonacci: fib,
  fibonacci_memo: { ...fib, memo: true },
  power: {
    first: 10, name: (n: number) => `2^${n}`, base: (n: number) => (n === 0 ? 1 : null), calls: (n: number) => [Math.floor(n / 2)],
    join: (n: number, [a]: number[]) => a * a * (n % 2 ? 2 : 1), work: (n: number, [a]: number[]) => `${a} × ${a}${n % 2 ? ' × 2' : ''}`,
  } as Rule<number, number>,
};
export type RecursionExample = keyof typeof RULES;
export const RECURSIONS = Object.keys(RULES) as RecursionExample[];

export function recursion(example: RecursionExample): Frame<TreeState>[] {
  const rule = RULES[example];
  const calls: Call[] = [];
  const stack: number[] = [];
  const known = new Map<number, number>();
  const raw: { say: Frame['say']; work?: string; lv?: [number, number]; now: number; shown: number; values: (string | null)[]; stack: number[] }[] = [];
  const add = (key: string, values: Record<string, string | number>, now: number, more: { work?: string; lv?: [number, number] } = {}) =>
    raw.push({ say: { key, values }, ...more, now, shown: calls.length, values: calls.map((c) => c.value), stack: [...stack] });
  const run = (arg: number, parent: number | null): number => {
    const call: Call = { id: calls.length, label: rule.name(arg), parent, depth: parent === null ? 0 : calls[parent].depth + 1, x: 0, value: null, known: false };
    calls.push(call);
    stack.push(call.id);
    const out = (value: number) => { call.value = String(value); stack.pop(); return value; };
    if (rule.memo && known.has(arg)) {
      const value = known.get(arg)!;
      call.known = true;
      call.value = String(value);
      add('rec_known', { f: call.label, v: value }, call.id);
      return out(value);
    }
    const base = rule.base(arg);
    if (base !== null) {
      call.value = String(base);
      add('rec_base', { f: call.label, v: base }, call.id);
      return out(base);
    }
    add(parent === null ? 'rec_start' : 'rec_call', { f: call.label, list: rule.calls(arg).map(rule.name).join(', ') }, call.id);
    const parts = rule.calls(arg).map((a) => run(a, call.id));
    const value = rule.join(arg, parts);
    call.value = String(value);
    if (rule.memo) known.set(arg, value);
    add(parent === null ? 'rec_done' : 'rec_return', { f: call.label, v: value, n: calls.length }, call.id,
      { work: `${rule.work(arg, parts)} = ${value}`, lv: parent === null ? undefined : FROM_MODERATE });
    return out(value);
  };
  run(rule.first, null);
  // a tidy tree: leaves side by side, a parent over the middle of its children
  let next = 0;
  const place = (id: number): number => {
    const kids = calls.filter((c) => c.parent === id).map((c) => place(c.id));
    calls[id].x = kids.length ? (kids[0] + kids[kids.length - 1]) / 2 : next++;
    return calls[id].x;
  };
  place(0);
  const depth = Math.max(...calls.map((c) => c.depth));
  return raw.map((r) => ({
    say: r.say, work: r.work, lv: r.lv,
    facts: [['stack', r.stack.map((id) => calls[id].label).join(' → ') || '·'], ['calls', String(r.shown)]],
    state: { now: r.now, stack: r.stack, width: next, depth,
      calls: calls.slice(0, r.shown).map((c, i) => ({ ...c, value: r.values[i], known: c.known && r.values[i] !== null })) },
  }));
}
