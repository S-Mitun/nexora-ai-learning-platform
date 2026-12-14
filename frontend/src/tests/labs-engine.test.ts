/** 17R: the maths language and LabSpec, run on the same cases as the Python side (backend/tests/test_labs.py). */
import { describe, expect, it } from 'vitest';
import cases from '../features/labs/engine/exprCases.json';
import specs from '../features/labs/engine/specCases.json';
import { calculate, ExprError, names, num, parse, show } from '../features/labs/engine/expr';
import { computeSpec, direction, plotSpec, readSpec, SpecError } from '../features/labs/engine/spec';
import { layoutDiagram, wrap } from '../features/labs/ui/Diagram';
import { ticks } from '../features/labs/ui/Plot';

type Values = Record<string, number>;
const code = (fn: () => unknown) => {
  try { fn(); } catch (err) { return err instanceof ExprError ? err.code : String(err); }
  return 'no error';
};

describe('the maths language', () => {
  it.each((cases.value as { x: string; values?: Values; value: number }[]).map((c) => [c.x, c] as const))('%s', (_x, c) => {
    const got = calculate(c.x, c.values);
    expect(Math.abs(got - c.value)).toBeLessThanOrEqual(Math.max(1e-12, 1e-12 * Math.abs(c.value)));
  });

  it.each((cases.error as { x: string; values?: Values; code: string }[]).map((c) => [c.x || '(empty)', c] as const))('refuses %s', (_x, c) => {
    expect(code(() => calculate(c.x, c.values))).toBe(c.code);
  });

  it('lists the names and keeps formulas short', () => {
    for (const c of cases.names) expect([...names(parse(c.x))].sort()).toEqual(c.names);
    for (const x of [`1${'+1'.repeat(250)}`, `${'('.repeat(60)}1${')'.repeat(60)}`, `${'-'.repeat(60)}1`]) expect(code(() => parse(x))).toBe('too_long');
  });

  it('writes a formula for reading, with and without the numbers', () => {
    const f = parse('u^2*sin(2*rad(a))/g');
    expect(show(f)).toBe('u^{2} × sin(2 × a°) / g');
    expect(show(f, { u: 20, a: 30, g: 9.8 })).toBe('20^{2} × sin(2 × 30°) / 9.8');
    expect(show(parse('(a + b)*c - (d - e1)'), { a: -1, b: 2 })).toBe('((-1) + 2) × c - (d - e_{1})');
    expect([num(0.1 + 0.2), num(1234567), num(0.00002), num(40.8163), num(12345)]).toEqual(['0.3', '1.235 × 10^{6}', '2 × 10^{-5}', '40.82', '12345']);
  });
});

function changed(c: { set?: Record<string, unknown>; drop?: string[] }): unknown {
  const raw = structuredClone(specs.valid[0]) as Record<string, unknown>;
  (c.drop ?? []).forEach((k) => delete raw[k]);
  for (const [path, value] of Object.entries(c.set ?? {})) {
    const parts = path.split('.');
    const last = parts.pop()!;
    const at = parts.reduce<Record<string, unknown>>((o, k) => o[k] as Record<string, unknown>, raw);
    at[last] = value;
  }
  return raw;
}

describe('LabSpec', () => {
  it('accepts the good ones and computes them', () => {
    const [lab, process] = specs.valid.map(readSpec);
    const env = computeSpec(lab, { u: 20, a: 45 });
    expect(env.R).toBeCloseTo((20 ** 2 * Math.sin(Math.PI / 2)) / 9.8, 10);
    const graph = plotSpec(lab, {})!;
    expect(graph.x[graph.x.length - 1]).toBeCloseTo(env.T, 10);
    expect(Math.max(...(graph.series[0].y as number[]))).toBeCloseTo((20 * Math.SQRT1_2) ** 2 / 19.6, 2);
    expect(process.kind).toBe('process');
    expect([direction(1, 2), direction(2, 1), direction(5, 5 + 1e-12)]).toEqual(['up', 'down', 'same']);
  });

  it.each((specs.invalid as { why: string; set?: Record<string, unknown>; drop?: string[] }[]).map((c) => [c.why, c] as const))('refuses: %s', (_why, c) => {
    expect(() => readSpec(changed(c))).toThrow(SpecError);
  });
});

describe('drawing', () => {
  it('places every part of a diagram without overlap', () => {
    const nodes = ['Request', 'Server', 'Database', 'A much longer name for one part', 'Cache'].map((label, i) => ({ id: `n${i}`, label }));
    const edges = [[0, 1], [1, 2], [1, 4], [2, 3]].map(([a, b]) => ({ source: `n${a}`, target: `n${b}`, label: 'sends' }));
    for (const kind of ['flow', 'cycle', 'layers', 'tree', 'sequence'] as const) {
      const p = layoutDiagram({ kind, nodes, edges });
      expect(p.nodes).toHaveLength(5);
      for (const a of p.nodes) {
        expect(a.x - a.w / 2).toBeGreaterThanOrEqual(0);
        expect(a.x + a.w / 2).toBeLessThanOrEqual(p.width + 0.5);
        for (const b of p.nodes) if (a !== b) expect(Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2).toBe(false);
      }
      expect(p.edges.every((e) => e.points.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)))).toBe(true);
    }
    expect(wrap('A much longer name for one part')).toEqual(['A much longer name', 'for one part']);
  });

  it('puts round numbers on the axes', () => {
    expect(ticks(0, 10)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(ticks(-1, 1, 4)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(ticks(3, 3)).toEqual([3]);
  });
});
