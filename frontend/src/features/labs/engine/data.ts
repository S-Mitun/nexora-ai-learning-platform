/** Data science, deep learning and logic engines (17R). Pure functions on the numbers the student typed or drew. */
import type { WorkStep } from './model';
import { num } from './expr';

export type Point = [number, number];
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const mean = (a: number[]) => sum(a) / a.length;

// ---------------------------------------------------------------- least squares line
export interface Fit { n: number; mx: number; my: number; sxx: number; sxy: number; syy: number; slope: number; intercept: number; r: number; sse: number; residuals: number[] }

/** Null when every x is the same (no line fits y on x). */
export function fitLine(points: Point[]): Fit | null {
  if (points.length < 2) return null;
  const mx = mean(points.map((p) => p[0]));
  const my = mean(points.map((p) => p[1]));
  const sxx = sum(points.map(([x]) => (x - mx) ** 2));
  const sxy = sum(points.map(([x, y]) => (x - mx) * (y - my)));
  const syy = sum(points.map(([, y]) => (y - my) ** 2));
  if (sxx < 1e-12) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const residuals = points.map(([x, y]) => y - (slope * x + intercept));
  return { n: points.length, mx, my, sxx, sxy, syy, slope, intercept, r: syy < 1e-12 ? 0 : sxy / Math.sqrt(sxx * syy), sse: sum(residuals.map((e) => e * e)), residuals };
}

export function fitSteps(f: Fit): WorkStep[] {
  return [
    { what: 'mean_x', formula: 'x̄ = Σx / n', value: f.mx },
    { what: 'mean_y', formula: 'ȳ = Σy / n', value: f.my },
    { what: 'sxx', formula: 'Sxx = Σ(x - x̄)^{2}', value: f.sxx },
    { what: 'sxy', formula: 'Sxy = Σ(x - x̄)(y - ȳ)', value: f.sxy },
    { what: 'slope', formula: 'm = Sxy / Sxx', filled: `${num(f.sxy)} / ${num(f.sxx)}`, value: f.slope },
    { what: 'intercept', formula: 'c = ȳ - m x̄', filled: `${num(f.my)} - (${num(f.slope)}) × ${num(f.mx)}`, value: f.intercept },
  ];
}

/** The same line found step by step downhill (batch gradient descent on the mean squared error). */
export function descend(points: Point[], rate: number, steps: number): { m: number; c: number; mse: number }[] {
  let m = 0;
  let c = 0;
  const out = [];
  for (let i = 0; i <= steps; i += 1) {
    const errors = points.map(([x, y]) => m * x + c - y);
    const mse = mean(errors.map((e) => e * e));
    out.push({ m, c, mse });
    if (!Number.isFinite(mse) || mse > 1e12) break; // the rate was too large: it runs away, and that is the lesson
    const gm = 2 * mean(errors.map((e, j) => e * points[j][0]));
    const gc = 2 * mean(errors);
    m -= rate * gm;
    c -= rate * gc;
  }
  return out;
}

// ---------------------------------------------------------------- k-means
export interface KStep { centres: Point[]; groups: number[]; inertia: number; phase: 'assign' | 'move' }
export const dist2 = (a: Point, b: Point) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** Lloyd's algorithm from the first k different points. Each round: every point joins its nearest centre, then every
 *  centre moves to the mean of its points. An empty group keeps its centre. */
export function kmeans(points: Point[], k: number, start?: Point[]): KStep[] {
  let centres = start ?? points.filter((p, i) => points.findIndex((q) => dist2(p, q) === 0) === i).slice(0, k);
  const steps: KStep[] = [];
  let old: number[] = [];
  for (let round = 0; round < 60; round += 1) {
    const groups = points.map((p) => centres.reduce((best, c, i) => (dist2(p, c) < dist2(p, centres[best]) ? i : best), 0));
    const inertia = (cs: Point[]) => sum(points.map((p, i) => dist2(p, cs[groups[i]])));
    steps.push({ centres, groups, inertia: inertia(centres), phase: 'assign' });
    if (groups.every((g, i) => g === old[i])) break;
    centres = centres.map((c, i) => { const mine = points.filter((_, j) => groups[j] === i); return mine.length ? [mean(mine.map((p) => p[0])), mean(mine.map((p) => p[1]))] : c; });
    steps.push({ centres, groups, inertia: inertia(centres), phase: 'move' });
    old = groups;
  }
  return steps;
}

// ---------------------------------------------------------------- PCA
export interface Pca { means: number[]; cov: number[][]; values: number[]; vectors: number[][]; share: number[]; scores: number[][] }

/** Principal components from the sample covariance matrix, by Jacobi rotations (exact for symmetric matrices). */
export function pca(rows: number[][]): Pca | null {
  const n = rows.length;
  const d = rows[0]?.length ?? 0;
  if (n < 2 || d < 2 || rows.some((r) => r.length !== d)) return null;
  const means = Array.from({ length: d }, (_, j) => mean(rows.map((r) => r[j])));
  const centred = rows.map((r) => r.map((x, j) => x - means[j]));
  const cov = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_2, j) => sum(centred.map((r) => r[i] * r[j])) / (n - 1)));
  const a = cov.map((r) => [...r]);
  const v: number[][] = a.map((_, i) => a.map((_2, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep += 1) {
    let off = 0;
    for (let p = 0; p < d; p += 1) for (let q = p + 1; q < d; q += 1) off += a[p][q] ** 2;
    if (off < 1e-24) break;
    for (let p = 0; p < d; p += 1) {
      for (let q = p + 1; q < d; q += 1) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < d; k += 1) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]];
        for (let k = 0; k < d; k += 1) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]];
        for (let k = 0; k < d; k += 1) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]];
      }
    }
  }
  const order = a.map((_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  const values = order.map((i) => Math.max(0, a[i][i]));
  const total = sum(values);
  if (total < 1e-12) return null; // every row is the same
  const vectors = order.map((i) => { const col = v.map((r) => r[i]); const big = col.reduce((m, x) => (Math.abs(x) > Math.abs(m) + 1e-12 ? x : m), 0); return big < 0 ? col.map((x) => -x) : col; });
  return { means, cov, values, vectors, share: values.map((x) => x / total), scores: centred.map((r) => vectors.map((w) => sum(r.map((x, j) => x * w[j])))) };
}

// ---------------------------------------------------------------- convolution
export type Grid = number[][];
export const KERNELS: Record<string, Grid> = {
  same: [[0, 0, 0], [0, 1, 0], [0, 0, 0]],
  vertical: [[1, 0, -1], [1, 0, -1], [1, 0, -1]],
  horizontal: [[1, 1, 1], [0, 0, 0], [-1, -1, -1]],
  sharpen: [[0, -1, 0], [-1, 5, -1], [0, -1, 0]],
  outline: [[-1, -1, -1], [-1, 8, -1], [-1, -1, -1]],
};
export interface ConvCell { row: number; col: number; terms: { x: number; w: number }[][]; value: number }

/** Slides the kernel over the grid the way deep learning libraries do (cross-correlation, the kernel is not flipped). */
export function convolve(grid: Grid, kernel: Grid, stride = 1, pad = 0): { out: Grid; cells: ConvCell[]; padded: Grid } {
  const wide = grid[0].length + 2 * pad;
  const blank = () => Array.from({ length: wide }, () => 0);
  const padded = [...Array.from({ length: pad }, blank), ...grid.map((r) => [...Array(pad).fill(0), ...r, ...Array(pad).fill(0)] as number[]), ...Array.from({ length: pad }, blank)];
  const k = kernel.length;
  const size = (n: number) => Math.floor((n - k) / stride) + 1;
  const cells: ConvCell[] = [];
  const out = Array.from({ length: Math.max(0, size(padded.length)) }, (_, row) => Array.from({ length: Math.max(0, size(wide)) }, (_2, col) => {
    const terms = kernel.map((r, i) => r.map((w, j) => ({ x: padded[row * stride + i][col * stride + j], w })));
    const value = sum(terms.flat().map((t) => t.x * t.w));
    cells.push({ row, col, terms, value });
    return value;
  }));
  return { out, cells, padded };
}
export const relu = (g: Grid): Grid => g.map((r) => r.map((x) => Math.max(0, x)));
export function maxPool(g: Grid, size = 2): Grid {
  return Array.from({ length: Math.floor(g.length / size) }, (_, i) => Array.from({ length: Math.floor(g[0].length / size) }, (_2, j) =>
    Math.max(...g.slice(i * size, i * size + size).flatMap((r) => r.slice(j * size, j * size + size)))));
}
export function convSteps(cell: ConvCell): WorkStep[] {
  const term = (n: number) => (n < 0 ? `(${n})` : `${n}`);
  const rows = cell.terms.map((r) => sum(r.map((t) => t.x * t.w)));
  return [
    ...cell.terms.map((r, i) => ({ what: 'row_n', n: i + 1, formula: r.map((t) => `${term(t.x)} × ${term(t.w)}`).join(' + '), value: rows[i] })),
    { what: 'cell_value', formula: rows.map(term).join(' + '), value: cell.value },
  ];
}

// ---------------------------------------------------------------- logic
export type Gate = { t: 'in'; n: string } | { t: 'const'; v: 0 | 1 } | { t: 'NOT'; a: Gate } | { t: 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR' | 'XNOR'; a: Gate; b: Gate };
export class LogicError extends Error {}

/** Reads "A AND (B OR NOT C)", also & | ^ ! and the words NAND, NOR, XOR, XNOR. NOT first, then AND, XOR, OR. */
export function readLogic(text: string): Gate {
  if (text.length > 200) throw new LogicError('long');
  const tokens = text.toUpperCase().replace(/[&·]/g, ' AND ').replace(/\|/g, ' OR ').replace(/\^/g, ' XOR ').replace(/[!~¬]/g, ' NOT ').match(/[A-Z]+|[01()]|[^\s]/g) ?? [];
  let at = 0;
  const peek = () => tokens[at];
  const binary = (words: string[], next: () => Gate) => (): Gate => {
    let left = next();
    while (words.includes(peek())) { const t = tokens[at] as 'AND'; at += 1; left = { t, a: left, b: next() }; }
    return left;
  };
  const atom = (): Gate => {
    const t = tokens[at];
    at += 1;
    if (t === 'NOT') return { t: 'NOT', a: atom() };
    if (t === '(') { const inner = any(); if (tokens[at] !== ')') throw new LogicError('bracket'); at += 1; return inner; }
    if (t === '0' || t === '1') return { t: 'const', v: t === '1' ? 1 : 0 };
    if (t && /^[A-D]$/.test(t)) return { t: 'in', n: t };
    throw new LogicError('syntax');
  };
  const any: () => Gate = binary(['OR', 'NOR'], binary(['XOR', 'XNOR'], binary(['AND', 'NAND'], atom)));
  const tree = any();
  if (at !== tokens.length) throw new LogicError('syntax');
  return tree;
}

const WORK: Record<string, (a: number, b: number) => number> = {
  AND: (a, b) => a & b, OR: (a, b) => a | b, XOR: (a, b) => a ^ b, NAND: (a, b) => 1 - (a & b), NOR: (a, b) => 1 - (a | b), XNOR: (a, b) => 1 - (a ^ b),
};
export function logicValue(g: Gate, v: Record<string, number>): number {
  if (g.t === 'in') return v[g.n] ? 1 : 0;
  if (g.t === 'const') return g.v;
  if (g.t === 'NOT') return 1 - logicValue(g.a, v);
  return WORK[g.t](logicValue(g.a, v), logicValue(g.b, v));
}
export function logicInputs(g: Gate): string[] {
  if (g.t === 'in') return [g.n];
  if (g.t === 'const') return [];
  return [...new Set([...logicInputs(g.a), ...('b' in g ? logicInputs(g.b) : [])])].sort();
}
export function logicText(g: Gate, inner = false): string {
  if (g.t === 'in') return g.n;
  if (g.t === 'const') return String(g.v);
  if (g.t === 'NOT') return `NOT ${logicText(g.a, true)}`;
  const s = `${logicText(g.a, true)} ${g.t} ${logicText(g.b, true)}`;
  return inner ? `(${s})` : s;
}
export function truthTable(g: Gate): { inputs: string[]; rows: { v: Record<string, number>; out: number }[] } {
  const inputs = logicInputs(g);
  const rows = Array.from({ length: 2 ** inputs.length }, (_, i) => {
    const v = Object.fromEntries(inputs.map((n, j) => [n, (i >> (inputs.length - 1 - j)) & 1]));
    return { v, out: logicValue(g, v) };
  });
  return { inputs, rows };
}
/** One line per gate, inside out: the working for one row of the truth table. */
export function logicSteps(g: Gate, v: Record<string, number>): WorkStep[] {
  const out: WorkStep[] = [];
  const go = (x: Gate): number => {
    const value = logicValue(x, v);
    if (x.t === 'in' || x.t === 'const') return value;
    const a = go(x.a);
    const b = 'b' in x ? go(x.b) : null;
    out.push({ what: 'gate_n', n: out.length + 1, formula: logicText(x), filled: b === null ? `NOT ${a}` : `${a} ${x.t} ${b}`, value });
    return value;
  };
  go(g);
  return out;
}

/** The shortest sum of products (Quine-McCluskey, then the smallest cover). At most 4 inputs. */
export function simplify(g: Gate): string {
  const { inputs, rows } = truthTable(g);
  const ones = rows.flatMap((r, i) => (r.out ? [i] : []));
  if (!ones.length) return '0';
  if (ones.length === rows.length) return '1';
  type Term = { bits: number; dash: number };
  let terms: Term[] = ones.map((bits) => ({ bits, dash: 0 }));
  const primes: Term[] = [];
  while (terms.length) {
    const used = new Set<number>();
    const next = new Map<string, Term>();
    terms.forEach((a, i) => terms.forEach((b, j) => {
      const diff = a.bits ^ b.bits;
      if (j > i && a.dash === b.dash && diff && (diff & (diff - 1)) === 0) {
        used.add(i);
        used.add(j);
        next.set(`${a.bits & ~diff}/${a.dash | diff}`, { bits: a.bits & ~diff, dash: a.dash | diff });
      }
    }));
    terms.forEach((x, i) => { if (!used.has(i)) primes.push(x); });
    terms = [...next.values()];
  }
  const covers = (t: Term, m: number) => (m & ~t.dash) === t.bits;
  const letters = (t: Term) => inputs.length - t.dash.toString(2).replace(/0/g, '').length;
  let best: Term[] = primes;
  const cost = (list: Term[]) => list.length * 100 + sum(list.map(letters));
  const search = (chosen: Term[], left: number[]) => {
    if (cost(chosen) >= cost(best)) return;
    if (!left.length) { best = chosen; return; }
    primes.filter((p) => covers(p, left[0])).forEach((p) => search([...chosen, p], left.filter((m) => !covers(p, m))));
  };
  search([], ones);
  const write = (t: Term) => inputs.flatMap((n, j) => {
    const bit = 1 << (inputs.length - 1 - j);
    return t.dash & bit ? [] : [t.bits & bit ? n : `NOT ${n}`];
  });
  const parts = best.map(write).sort((a, b) => a.join().localeCompare(b.join()));
  return parts.map((p) => (p.length > 1 && parts.length > 1 ? `(${p.join(' AND ')})` : p.join(' AND '))).join(' OR ');
}
