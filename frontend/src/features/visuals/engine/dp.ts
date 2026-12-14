/** Dynamic programming as a table that fills itself: longest common part of two words, edit distance, 0/1 knapsack. */
import { EASY, FROM_MODERATE, type Frame } from './frames';

export interface TableState {
  rows: string[]; cols: string[]; cells: (number | null)[][];
  now: [number, number] | null; from: [number, number][]; path: [number, number][]; answer?: string;
}
export const DP_EXAMPLES = ['common', 'edit', 'knapsack'] as const;
export type DpExample = (typeof DP_EXAMPLES)[number];
export const WORDS: Record<'common' | 'edit', [string, string]> = { common: ['STONE', 'LONGEST'], edit: ['KITTEN', 'SITTING'] };
export const ITEMS = { limit: 7, weight: [1, 3, 4, 5], value: [1, 4, 5, 7] };

type Pos = [number, number];
type At = (i: number, j: number) => number;
interface Cell { v: number; from: Pos[]; key: string; values: Record<string, string | number>; work: string }

function table(rows: string[], cols: string[], start: (i: number, j: number) => number | null, cell: (i: number, j: number, at: At) => Cell,
  back: (at: (i: number, j: number) => number) => { path: Pos[]; say: Frame['say']; answer: string }): Frame<TableState>[] {
  const cells: (number | null)[][] = rows.map((_, i) => cols.map((__, j) => start(i, j)));
  const at = (i: number, j: number) => cells[i][j]!;
  const frames: Frame<TableState>[] = [];
  const state = (now: Pos | null, from: Pos[] = [], path: Pos[] = [], answer?: string): TableState => ({ rows, cols, cells: cells.map((r) => [...r]), now, from, path, answer });
  frames.push({ say: { key: 'dp_start' }, state: state(null) });
  for (let i = 1; i < rows.length; i += 1) {
    for (let j = 1; j < cols.length; j += 1) {
      const c = cell(i, j, at);
      cells[i][j] = c.v;
      frames.push({ say: { key: c.key, values: { ...c.values, v: c.v } }, work: c.work, lv: FROM_MODERATE, state: state([i, j], c.from),
        facts: [['cell', `${rows[i]} / ${cols[j]}`], ['value', String(c.v)]] });
    }
    frames.push({ say: { key: 'dp_row', values: { r: rows[i] } }, lv: EASY, state: state(null), facts: [['row', cells[i].join(', ')]] });
  }
  const end = back(at);
  frames.push({ say: end.say, state: state(null, [], end.path, end.answer), facts: [['answer', end.answer]] });
  return frames;
}

export function common([a, b]: [string, string]): Frame<TableState>[] {
  return table(['·', ...a], ['·', ...b], (i, j) => (i === 0 || j === 0 ? 0 : null), (i, j, at): Cell => {
    const [p, q] = [a[i - 1], b[j - 1]];
    if (p === q) return { v: at(i - 1, j - 1) + 1, from: [[i - 1, j - 1]], key: 'lcs_same', values: { p }, work: `${at(i - 1, j - 1)} + 1 = ${at(i - 1, j - 1) + 1}` };
    const v = Math.max(at(i - 1, j), at(i, j - 1));
    return { v, from: [[i - 1, j], [i, j - 1]], key: 'lcs_differ', values: { p, q }, work: `max(${at(i - 1, j)}, ${at(i, j - 1)}) = ${v}` };
  }, (at) => {
    const path: Pos[] = [];
    let [i, j, word] = [a.length, b.length, ''];
    while (i > 0 && j > 0) {
      path.unshift([i, j]);
      if (a[i - 1] === b[j - 1]) { word = a[i - 1] + word; i -= 1; j -= 1; } else if (at(i - 1, j) >= at(i, j - 1)) i -= 1; else j -= 1;
    }
    return { path, answer: word, say: { key: 'lcs_done', values: { word, n: word.length } } };
  });
}

export function edit([a, b]: [string, string]): Frame<TableState>[] {
  return table(['·', ...a], ['·', ...b], (i, j) => (i === 0 ? j : j === 0 ? i : null), (i, j, at): Cell => {
    const [p, q] = [a[i - 1], b[j - 1]];
    if (p === q) return { v: at(i - 1, j - 1), from: [[i - 1, j - 1]], key: 'edit_same', values: { p }, work: `${at(i - 1, j - 1)}` };
    const v = 1 + Math.min(at(i - 1, j - 1), at(i - 1, j), at(i, j - 1));
    return { v, from: [[i - 1, j - 1], [i - 1, j], [i, j - 1]], key: 'edit_differ', values: { p, q }, work: `1 + min(${at(i - 1, j - 1)}, ${at(i - 1, j)}, ${at(i, j - 1)}) = ${v}` };
  }, (at) => {
    const path: Pos[] = [];
    let [i, j] = [a.length, b.length];
    while (i > 0 || j > 0) {
      path.unshift([i, j]);
      if (i && j && at(i, j) === at(i - 1, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1)) { i -= 1; j -= 1; } else if (i && at(i, j) === at(i - 1, j) + 1) i -= 1; else j -= 1;
    }
    return { path, answer: String(at(a.length, b.length)), say: { key: 'edit_done', values: { a, b, n: at(a.length, b.length) } } };
  });
}

export function knapsack({ limit, weight, value }: typeof ITEMS): Frame<TableState>[] {
  const rows = ['·', ...weight.map((w, i) => `${w} kg, ${value[i]}`)];
  return table(rows, Array.from({ length: limit + 1 }, (_, c) => String(c)), (i, j) => (i === 0 || j === 0 ? 0 : null), (i, j, at): Cell => {
    const [w, v] = [weight[i - 1], value[i - 1]];
    if (w > j) return { v: at(i - 1, j), from: [[i - 1, j]], key: 'bag_heavy', values: { w, c: j }, work: `${at(i - 1, j)}` };
    const take = at(i - 1, j - w) + v;
    const best = Math.max(at(i - 1, j), take);
    return { v: best, from: [[i - 1, j], [i - 1, j - w]], key: take > at(i - 1, j) ? 'bag_take' : 'bag_leave', values: { w, c: j, left: j - w },
      work: `max(${at(i - 1, j)}, ${at(i - 1, j - w)} + ${v}) = ${best}` };
  }, (at) => {
    const path: Pos[] = [];
    const taken: string[] = [];
    let j = limit;
    for (let i = weight.length; i > 0; i -= 1) {
      path.unshift([i, j]);
      if (at(i, j) !== at(i - 1, j)) { taken.unshift(`${weight[i - 1]} kg`); j -= weight[i - 1]; }
    }
    return { path, answer: String(at(weight.length, limit)), say: { key: 'bag_done', values: { list: taken.join(', '), v: at(weight.length, limit), c: limit } } };
  });
}

export const dp = (example: DpExample): Frame<TableState>[] =>
  (example === 'knapsack' ? knapsack(ITEMS) : example === 'edit' ? edit(WORDS.edit) : common(WORDS.common));
