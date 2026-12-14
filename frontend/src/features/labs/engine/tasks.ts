/**
 * Questions with exact answers for the labs that run an algorithm instead of a formula (17R, feature 2). Every answer
 * and every line of working comes from running our engine on the numbers shown; nothing is written by an AI.
 */
import { balance, EQUATIONS, hill, MASS, MOLECULES, readSmiles } from './chemistry';
import { heapPop, heapPush, height, passSteps, searchRun, sortRun, treeBuild, treeDelete, treeFind, treePlaces, type HeapKind, type SortName } from './cs';
import { convolve, convSteps, dist2, fitLine, fitSteps, KERNELS, kmeans, logicInputs, logicSteps, logicText, logicValue, pca, readLogic, truthTable, type Grid, type Point } from './data';
import { num } from './expr';
import type { Task, WorkStep } from './model';
import { distinct, intBetween, normal, pick, rng, type Rand } from './rng';
import type { Level } from './spec';

type Maker = (level: Level, rand: Rand) => Task;
const hard = (level: Level) => ({ easy: 0, moderate: 1, difficult: 2, advanced: 3 })[level];
const list = (a: number[]) => a.map((x) => num(x)).join(', ');
const pairs = (p: Point[]) => p.map(([x, y]) => `(${num(x)}, ${num(y)})`).join(' ');
const last = (steps: WorkStep[]) => steps[steps.length - 1].value;

export const SORTS_BY_LEVEL: Record<Level, SortName[]> = {
  easy: ['bubble', 'selection'], moderate: ['bubble', 'selection', 'insertion'],
  difficult: ['bubble', 'selection', 'insertion', 'merge', 'quick'], advanced: ['bubble', 'selection', 'insertion', 'merge', 'quick', 'heapsort'],
};

export function sortingTask(a: number[], name: SortName): Task {
  const steps = passSteps(sortRun(a, name));
  return { given: [{ what: 'algorithm', value: `=${name}` }, { what: 'list', value: list(a) }], find: { what: 'comparisons' }, steps, answer: last(steps), exact: true, settings: { algorithm: name, list: list(a) } };
}
const sorting: Maker = (level, rand) => {
  const names = SORTS_BY_LEVEL[level];
  return sortingTask(distinct(4 + Math.min(2, hard(level)), 1, 30, rand), hard(level) < 2 ? pick(names, rand) : pick(names.slice(2), rand));
};

export function searchTask(a: number[], target: number, name: 'linear' | 'binary'): Task {
  const r = searchRun(a, target, name);
  const steps: WorkStep[] = [...r.looked.map((at, i) => ({ what: 'look_n', n: i + 1, value: a[at] })), { what: 'comparisons', value: r.comparisons }];
  return {
    given: [{ what: 'algorithm', value: `=${name}` }, { what: 'list', value: list(a) }, { what: 'target', value: String(target) }],
    find: { what: 'comparisons' }, steps, answer: r.comparisons, exact: true, settings: { algorithm: name, list: list(a), target },
  };
}
const searching: Maker = (level, rand) => {
  const size = [6, 9, 12, 15][hard(level)];
  const a = distinct(size, 1, size * 5, rand).sort((x, y) => x - y);
  const missing = hard(level) >= 2 && rand() < 0.5;
  const target = missing ? [...Array(size * 5).keys()].map((x) => x + 1).find((x) => x > a[2] && !a.includes(x)) ?? a[0] : pick(a, rand);
  return searchTask(a, target, level === 'easy' && rand() < 0.5 ? 'linear' : 'binary');
};

export function treeTask(keys: number[], ask: 'comparisons' | 'height' | 'root_after', key: number): Task {
  const t = treeBuild(keys);
  const given = [{ what: 'insert_order', value: list(keys) }];
  if (ask === 'height') {
    const rows = treePlaces(t).reduce<number[]>((r, p) => { r[p.y] = (r[p.y] ?? 0) + 1; return r; }, []);
    const steps = [...rows.map((c, i) => ({ what: 'level_count_n', n: i + 1, value: c })), { what: 'tree_height', value: height(t) }];
    return { given, find: { what: 'tree_height' }, steps, answer: height(t), exact: true };
  }
  if (ask === 'root_after') {
    const after = treeDelete(t, keys[0])!;
    const right = keys.filter((k) => k > keys[0]).sort((a, b) => a - b);
    const steps: WorkStep[] = [...right.slice(0, 1).map((k) => ({ what: 'next_larger', value: k })), { what: 'root_after', value: after.key }];
    return { given: [...given, { what: 'delete_key', value: String(keys[0]) }], find: { what: 'root_after' }, steps, answer: after.key, exact: true };
  }
  const { path } = treeFind(t, key);
  const steps = [...path.map((k, i) => ({ what: 'visit_n', n: i + 1, value: k })), { what: 'comparisons', value: path.length }];
  return { given: [...given, { what: 'search_key', value: String(key) }], find: { what: 'comparisons' }, steps, answer: path.length, exact: true };
}
const bst: Maker = (level, rand) => {
  const keys = distinct(5 + hard(level), 1, 60, rand);
  if (level === 'advanced' && keys.some((k) => k > keys[0]) && rand() < 0.6) return treeTask(keys, 'root_after', keys[0]);
  return treeTask(keys, hard(level) > 0 && rand() < 0.5 ? 'height' : 'comparisons', pick(keys.slice(1), rand));
};

export function heapTask(keys: number[], kind: HeapKind, ask: 'top' | 'swaps' | 'top_after_pop'): Task {
  const given = [{ what: 'heap_kind', value: `=${kind}_heap` }, { what: 'insert_order', value: list(keys) }];
  let h: number[] = [];
  const steps: WorkStep[] = [];
  let swaps = 0;
  keys.forEach((k, i) => {
    const r = heapPush(h, k, kind);
    h = r.a;
    swaps += r.swaps;
    steps.push(ask === 'swaps' ? { what: 'swaps_n', n: k, value: r.swaps } : { what: 'top_n', n: i + 1, value: h[0] });
  });
  const out = { exact: true, given };
  if (ask === 'swaps') return { ...out, find: { what: 'swaps' }, steps: [...steps, { what: 'swaps', value: swaps }], answer: swaps };
  if (ask === 'top') return { ...out, find: { what: 'heap_top' }, steps: [...steps.slice(0, -1), { what: 'heap_top', value: h[0] }], answer: h[0] };
  const after = heapPop(h, kind).a[0];
  return { ...out, find: { what: 'top_after_pop' }, steps: [{ what: 'heap_top', value: h[0] }, { what: 'top_after_pop', value: after }], answer: after };
}
const heap: Maker = (level, rand) => heapTask(distinct(4 + hard(level), 1, 60, rand), hard(level) ? pick(['min', 'max'] as const, rand) : 'max',
  level === 'easy' ? 'top' : level === 'moderate' ? pick(['swaps', 'top_after_pop'] as const, rand) : 'swaps');

export function fitTask(points: Point[], ask: 'slope' | 'intercept' | 'predicted', x = 0): Task {
  const f = fitLine(points)!;
  const all = fitSteps(f);
  const given = [{ what: 'points', value: pairs(points) }];
  if (ask === 'slope') return { given, find: { what: 'slope' }, steps: all.slice(0, 5), answer: f.slope };
  if (ask === 'intercept') return { given, find: { what: 'intercept' }, steps: all, answer: f.intercept };
  const y = f.slope * x + f.intercept;
  return { given: [...given, { what: 'at_x', value: num(x) }], find: { what: 'predicted_y' }, answer: y,
    steps: [...all, { what: 'predicted_y', formula: 'y = m x + c', filled: `${num(f.slope)} × ${num(x)} + (${num(f.intercept)})`, value: y }] };
}
const regression: Maker = (level, rand) => {
  const n = 3 + Math.min(2, hard(level));
  const m = pick([-2, -1, 1, 2, 3], rand);
  const points: Point[] = Array.from({ length: n }, (_, i) => [i + 1, 10 + m * i + intBetween(-2, 2, rand)]);
  return fitTask(points, level === 'easy' ? 'slope' : level === 'moderate' ? pick(['slope', 'intercept'] as const, rand) : 'predicted', n + intBetween(1, 4, rand));
};

export function clusterTask(points: Point[], centres: Point[], ask: 'distance' | 'centre_x' | 'inertia'): Task {
  const given = [{ what: 'points', value: pairs(points) }, { what: 'centres', value: pairs(centres) }];
  const first = kmeans(points, centres.length, centres)[0];
  if (ask === 'distance') {
    const [p, c] = [points[points.length - 1], centres[0]];
    return { given: [{ what: 'point', value: pairs([p]) }, { what: 'centre', value: pairs([c]) }], find: { what: 'distance_2' }, answer: dist2(p, c), steps: [
      { what: 'dx', formula: `${num(p[0])} - ${num(c[0])}`, value: p[0] - c[0] }, { what: 'dy', formula: `${num(p[1])} - ${num(c[1])}`, value: p[1] - c[1] },
      { what: 'distance_2', formula: 'dx^{2} + dy^{2}', value: dist2(p, c) }] };
  }
  if (ask === 'inertia') {
    const steps = points.map((p, i) => ({ what: 'distance_n', n: pairs([p]), value: dist2(p, centres[first.groups[i]]) }));
    return { given, find: { what: 'inertia' }, steps: [...steps, { what: 'inertia', value: first.inertia }], answer: first.inertia };
  }
  const mine = points.filter((_, i) => first.groups[i] === 0);
  const mean = mine.reduce((s, p) => s + p[0], 0) / mine.length;
  return { given, find: { what: 'centre_x' }, answer: mean, steps: [
    { what: 'group_size', value: mine.length }, { what: 'sum_x', filled: mine.map((p) => num(p[0])).join(' + '), value: mean * mine.length }, { what: 'centre_x', filled: `${num(mean * mine.length)} / ${mine.length}`, value: mean }] };
}
const clusters: Maker = (level, rand) => {
  const near = (cx: number, cy: number, n: number): Point[] => Array.from({ length: n }, () => [cx + intBetween(-2, 2, rand), cy + intBetween(-2, 2, rand)]);
  const points = [...near(3, 3, 3), ...near(10, 9, 2 + Math.min(1, hard(level)))];
  const centres: Point[] = [points[0], points[points.length - 1]];
  return clusterTask(points, centres, level === 'easy' ? 'distance' : level === 'moderate' ? 'centre_x' : pick(['centre_x', 'inertia'] as const, rand));
};

/** Working for two columns: the covariance matrix and its larger eigenvalue from the quadratic formula. */
export function pcaSteps(rows: number[][]): WorkStep[] {
  const p = pca(rows);
  if (!p) return [];
  const [[a, b], [, d]] = p.cov;
  const head: WorkStep[] = [
    { what: 'mean_x', formula: 'x̄ = Σx / n', value: p.means[0] }, { what: 'mean_y', formula: 'ȳ = Σy / n', value: p.means[1] },
    { what: 'var_x', formula: 'Σ(x - x̄)^{2} / (n - 1)', value: a }, { what: 'var_y', formula: 'Σ(y - ȳ)^{2} / (n - 1)', value: d },
    { what: 'cov_xy', formula: 'Σ(x - x̄)(y - ȳ) / (n - 1)', value: b },
  ];
  if (rows[0].length > 2) return [...head, ...p.share.map((s, i) => ({ what: 'share_n', n: i + 1, value: s * 100, unit: '%' }))];
  return [...head,
    { what: 'eigen_1', formula: 'λ = (a + d)/2 + √(((a - d)/2)^{2} + b^{2})', filled: `(${num(a)} + ${num(d)})/2 + √(((${num(a)} - ${num(d)})/2)^{2} + (${num(b)})^{2})`, value: p.values[0] },
    { what: 'first_share', formula: '100 λ / (a + d)', filled: `100 × ${num(p.values[0])} / ${num(a + d)}`, value: p.share[0] * 100, unit: '%' }];
}
const components: Maker = (level, rand) => {
  for (;;) {
    const rows = Array.from({ length: 3 + Math.min(2, hard(level)) }, (_, i) => [i + 1 + intBetween(0, 1, rand), 2 * i + intBetween(0, 3, rand)]);
    const steps = pcaSteps(rows);
    const want = { easy: 2, moderate: 4, difficult: 5, advanced: 6 }[level];
    if (steps.length < 7 || Math.abs(steps[want].value) < 0.01) continue;
    const skip = level === 'easy' ? [1] : []; // the spread of x does not need the mean of y
    const used = steps.slice(0, want + 1).filter((_, i) => !skip.includes(i) && !(level === 'moderate' && (i === 2 || i === 3)));
    return { given: [{ what: 'points', value: pairs(rows as Point[]) }], find: { what: steps[want].what, unit: steps[want].unit }, steps: used, answer: steps[want].value };
  }
};

export function convTask(grid: Grid, kernel: Grid, at: number, stride = 1, pad = 0): Task {
  const { cells } = convolve(grid, kernel, stride, pad);
  const cell = cells[at];
  const show = (g: Grid) => g.map((r) => `[${r.join(' ')}]`).join(' ');
  return {
    given: [{ what: 'grid', value: show(grid) }, { what: 'kernel', value: show(kernel) }, { what: 'stride', value: String(stride) }, { what: 'padding', value: String(pad) },
      { what: 'output_place', value: `(${cell.row + 1}, ${cell.col + 1})` }],
    find: { what: 'cell_value' }, steps: convSteps(cell), answer: cell.value, exact: true,
  };
}
const convolution: Maker = (level, rand) => {
  const size = hard(level) < 2 ? 4 : 5;
  const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => intBetween(0, level === 'easy' ? 1 : 5, rand)));
  const kernel = KERNELS[pick(Object.keys(KERNELS).filter((k) => k !== 'same'), rand)];
  const [stride, pad] = [hard(level) >= 2 ? 2 : 1, level === 'advanced' ? 1 : 0];
  return convTask(grid, kernel, intBetween(0, convolve(grid, kernel, stride, pad).cells.length - 1, rand), stride, pad);
};

export const LOGIC_BY_LEVEL: Record<Level, string[]> = {
  easy: ['A AND B', 'A OR B', 'A XOR B', 'NOT A', 'A NAND B', 'A NOR B'],
  moderate: ['A AND NOT B', 'NOT (A OR B)', '(A AND B) OR C', 'A AND (B OR C)', '(A OR B) AND NOT C'],
  difficult: ['(A XOR B) XOR C', '(A AND B) OR (C AND (A XOR B))', '(A NAND B) NAND (A NAND C)', '(A AND B) OR (NOT A AND C)'],
  advanced: ['(A AND B) OR (C AND D)', '(A XOR B) AND (C NAND D)', '(A OR B) AND (NOT C OR D)', '(A AND NOT B AND C) OR (A AND B AND C) OR D'],
};
export function logicTask(text: string, v: Record<string, number>): Task {
  const g = readLogic(text);
  const gates = logicSteps(g, v);
  const steps = gates.map((s, i) => (i < gates.length - 1 ? s : { ...s, what: 'output', n: undefined }));
  return {
    given: [{ what: 'expression', value: logicText(g) }, ...logicInputs(g).map((n) => ({ what: 'input_n', n, value: String(v[n] ? 1 : 0) }))],
    find: { what: 'output' }, steps, answer: logicValue(g, v), exact: true, settings: { expression: logicText(g), ...v },
  };
}
const logic: Maker = (level, rand) => {
  const text = pick(LOGIC_BY_LEVEL[level], rand);
  const t = truthTable(readLogic(text));
  if (hard(level) < 2 || rand() < 0.5) return logicTask(text, pick(t.rows, rand).v);
  const ones = t.rows.filter((r) => r.out).length;
  const half = 2 ** (t.inputs.length - 1);
  const count = (from: number) => t.rows.slice(from, from + half).filter((r) => r.out).length;
  return { given: [{ what: 'expression', value: logicText(readLogic(text)) }], find: { what: 'ones_count' }, answer: ones, exact: true,
    steps: [{ what: 'ones_when_0', value: count(0) }, { what: 'ones_when_1', value: count(half) }, { what: 'ones_count', value: ones }] };
};

export function balanceTask(text: string, at: number): Task {
  const b = balance(text);
  const names = [...b.left, ...b.right];
  const order = [...names.keys()].filter((i) => i !== at).concat(at);
  return { given: [{ what: 'equation', value: `${b.left.join(' + ')} → ${b.right.join(' + ')}` }], find: { what: 'coefficient_of', n: names[at] }, exact: true, answer: b.coefficients[at],
    steps: order.map((i) => ({ what: 'coefficient_of', n: names[i], value: b.coefficients[i] })) };
}
const balancing: Maker = (level, rand) => {
  const text = pick(EQUATIONS[level], rand);
  const b = balance(text);
  return balanceTask(text, intBetween(0, b.coefficients.length - 1, rand));
};

export function massSteps(atoms: Record<string, number>): WorkStep[] {
  const rows = Object.entries(atoms).map(([el, n]) => ({ what: 'mass_of', n: el, formula: `${n} × ${MASS[el]}`, value: n * MASS[el], unit: 'g/mol' }));
  return [...rows, { what: 'molar_mass', filled: rows.map((r) => num(r.value, 6)).join(' + '), value: rows.reduce((s, r) => s + r.value, 0), unit: 'g/mol' }];
}
const molecule: Maker = (level, rand) => {
  const m = pick({ easy: MOLECULES.slice(0, 5), moderate: MOLECULES.slice(3, 8), difficult: MOLECULES.slice(5, 10), advanced: MOLECULES.slice(8) }[level], rand);
  const { atoms } = readSmiles(m.smiles);
  const steps = massSteps(atoms);
  return { given: [{ what: 'molecule', value: `=${m.key}` }, { what: 'formula', value: hill(atoms).replace(/([0-9]+)/g, '_{$1}') },
    { what: 'atomic_masses', value: Object.keys(atoms).map((el) => `${el} ${MASS[el]}`).join(', ') }], find: { what: 'molar_mass', unit: 'g/mol' }, steps, answer: last(steps) };
};

export const TASKS: Record<string, Maker> = {
  sorting, searching, bst, heap, regression, kmeans: clusters, pca: components, convolution, logic, balance: balancing, molecule,
};

/** Points for the data labs, drawn with a seed that the page shows. */
export function seededPoints(kind: 'line' | 'groups', seed: number, n = 12): Point[] {
  const rand = rng(seed);
  const tidy = (x: number) => Number(x.toFixed(1));
  if (kind === 'line') {
    const [m, c] = [pick([-1.5, -0.8, 0.7, 1.2, 2], rand), intBetween(2, 12, rand)];
    return Array.from({ length: n }, (_, i) => [i + 1, tidy(c + m * (i + 1) + normal(rand, 0, 1.5))]);
  }
  const centres: Point[] = [[2, 3], [9, 8], [3, 10]].map(([x, y]) => [x + rand() * 2, y + rand() * 2]);
  return Array.from({ length: n }, (_, i) => [tidy(normal(rand, centres[i % 3][0], 1.1)), tidy(normal(rand, centres[i % 3][1], 1.1))]);
}
