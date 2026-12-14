/** The derivative as a moving tangent and the integral as a sum of bars, for any formula the safe maths language reads. */
import { parse, tryEvaluate, type Expr } from '../../labs/engine/expr';
import { FROM_DIFFICULT, FROM_MODERATE, rank, short, type Frame } from './frames';
import type { Level } from '../../labs/engine/spec';

export type Point = [number, number | null];
export interface TangentState { curve: Point[]; x: number; y: number; slope: number; gap: number | null; trace: Point[]; range: [number, number] }
export interface AreaState { curve: Point[]; bars: { x0: number; x1: number; h: number }[]; sum: number; exact: number; range: [number, number] }

export interface Curve { f: string; range: [number, number] }
export const SLOPES: Record<string, Curve> = {
  square: { f: 'x^2', range: [-3, 3] }, cubic: { f: 'x^3 - 3*x', range: [-2.2, 2.2] }, wave: { f: 'sin(x)', range: [-4, 4] },
  growth: { f: 'exp(x)', range: [-2, 2] }, log: { f: 'ln(x)', range: [0.2, 5] },
};
export const AREAS: Record<string, Curve> = {
  square: { f: 'x^2', range: [0, 3] }, wave: { f: 'sin(x)', range: [0, Math.PI] }, inverse: { f: '1/x', range: [1, 5] }, root: { f: 'sqrt(x)', range: [0, 4] },
};

const at = (f: Expr, x: number) => tryEvaluate(f, { x });
export function curveOf(f: Expr, [a, b]: [number, number], n = 120): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => { const x = a + ((b - a) * i) / n; return [x, at(f, x)] as Point; });
}

/** Slope from two close points, one on each side. null where the curve has a gap, or a corner (the two sides disagree). */
export function slopeAt(f: Expr, x: number, h = 1e-5): number | null {
  const [l, m, r] = [at(f, x - h), at(f, x), at(f, x + h)];
  if (l === null || m === null || r === null) return null;
  const slope = (r - l) / (2 * h);
  return Math.abs((r - m) / h - (m - l) / h) > 0.01 * (1 + Math.abs(slope)) ? null : slope;
}

/** Where the slope is 0 between two points, by halving. null when it jumps over 0 instead (a corner or a gap). */
export function turningPoint(f: Expr, from: number, to: number): number | null {
  let [lo, hi] = [from, to];
  const first = slopeAt(f, lo);
  if (first === null) return null;
  for (let i = 0; i < 50; i += 1) {
    const mid = (lo + hi) / 2;
    const s = slopeAt(f, mid);
    if (s === null) return null;
    if (s * first > 0) lo = mid; else hi = mid;
  }
  const s = slopeAt(f, hi);
  return s !== null && Math.abs(s) < 1e-3 && at(f, hi) !== null ? hi : null;
}

/** A formula in x for a picture: every other name is refused. Throws ExprError for text it cannot read. */
export function readCurve(text: string): Expr { return parse(text); }

export function tangent({ f: text, range }: Curve): Frame<TangentState>[] {
  const f = readCurve(text);
  const [a, b] = range;
  const curve = curveOf(f, range);
  const frames: Frame<TangentState>[] = [];
  const trace: Point[] = [];
  const add = (key: string, x: number, slope: number, gap: number | null, more: Partial<Frame<TangentState>> = {}, values: Record<string, string | number> = {}) => {
    const y = at(f, x)!;
    frames.push({ say: { key, values: { x: short(x), y: short(y), s: short(slope), ...values } }, ...more,
      facts: [['point', `(${short(x)}, ${short(y)})`], ['slope', short(slope)]], state: { curve, x, y, slope, gap, trace: [...trace], range } });
  };
  // a point with room on the right for the gap
  const spots = Array.from({ length: 41 }, (_, i) => a + ((b - a) * (i + 8)) / 60).filter((x) => slopeAt(f, x) !== null);
  const first = spots.find((x) => Math.abs(slopeAt(f, x)!) > 0.3) ?? spots[0];
  if (first === undefined) return [];
  const gaps = [2, 1, 0.5, 0.1, 0.01].map((g) => (g * (b - a)) / 6);
  gaps.forEach((g, i) => {
    const y2 = at(f, first + g);
    if (y2 === null) return;
    const s = (y2 - at(f, first)!) / g;
    add('der_gap', first, s, g, { lv: i % 2 ? FROM_MODERATE : undefined, work: `(${short(y2, 4)} - ${short(at(f, first)!, 4)}) / ${short(g, 4)} = ${short(s, 4)}` }, { g: short(g, 3) });
  });
  add('der_limit', first, slopeAt(f, first)!, null);
  const steps = 60;
  let last: number | null = null;
  for (let i = 0; i <= steps; i += 1) {
    const x = a + ((b - a) * i) / steps;
    const s = slopeAt(f, x);
    trace.push([x, s]);
    if (s === null || at(f, x) === null) { last = null; continue; }
    const still = i % 12 === 0;
    const flat = Math.abs(s) < 1e-4;
    if (last !== null && !flat && last * s < 0) { // it turned between the last point and this one: show the place itself
      const zero = turningPoint(f, x - (b - a) / steps, x);
      if (zero !== null) add('der_flat', zero, 0, null);
    }
    if (still || (flat && last !== 0)) add(flat ? 'der_flat' : s > 0 ? 'der_up' : 'der_down', x, flat ? 0 : s, null);
    else add('der_move', x, s, null, { tween: true });
    last = flat ? 0 : s;
  }
  const end = frames[frames.length - 1].state;
  add('der_done', end.x, end.slope, null);
  return frames;
}

/** Area by Simpson's rule with many strips, used as the value the bars come close to. */
export function area(f: Expr, a: number, b: number, n = 2000): number | null {
  let sum = 0;
  for (let i = 0; i <= n; i += 1) {
    const y = at(f, a + ((b - a) * i) / n);
    if (y === null) return null;
    sum += y * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  }
  return (sum * (b - a)) / n / 3;
}

export function bars(f: Expr, [a, b]: [number, number], n: number, side: 'left' | 'middle' | 'right'): { list: AreaState['bars']; sum: number } {
  const w = (b - a) / n;
  const shift = { left: 0, middle: 0.5, right: 1 }[side];
  const list = Array.from({ length: n }, (_, i) => ({ x0: a + i * w, x1: a + (i + 1) * w, h: at(f, a + (i + shift) * w) ?? 0 }));
  return { list, sum: list.reduce((s, r) => s + r.h * w, 0) };
}

export function areaFrames({ f: text, range }: Curve): Frame<AreaState>[] {
  const f = readCurve(text);
  const exact = area(f, ...range);
  if (exact === null) return [];
  const curve = curveOf(f, range);
  const frames: Frame<AreaState>[] = [{ say: { key: 'int_start', values: { a: short(range[0]), b: short(range[1]) } }, state: { curve, bars: [], sum: 0, exact, range } }];
  for (const n of [4, 8, 16, 32, 64]) {
    for (const side of ['left', 'right', 'middle'] as const) {
      const { list, sum } = bars(f, range, n, side);
      const w = (range[1] - range[0]) / n;
      frames.push({
        say: { key: `int_${side}`, values: { n, w: short(w, 3), s: short(sum, 3) } }, work: `${short(w, 4)} × (h_{1} + … + h_{${n}}) = ${short(sum, 4)}`,
        lv: side === 'left' ? undefined : side === 'right' ? FROM_MODERATE : FROM_DIFFICULT,
        facts: [['bars', String(n)], ['sum', short(sum, 4)], ['off', short(Math.abs(sum - exact), 4)]], state: { curve, bars: list, sum, exact, range },
      });
    }
  }
  const { list, sum } = bars(f, range, 200, 'middle');
  frames.push({ say: { key: 'int_done', values: { v: short(exact, 4) } }, facts: [['sum', short(sum, 4)]], state: { curve, bars: list, sum, exact, range } });
  return frames;
}

/** Own formula: usable when the picture can be drawn at this level. */
export const drawable = (frames: Frame[], level: Level) => frames.some((x) => !x.lv || rank(level) >= x.lv[0]);
