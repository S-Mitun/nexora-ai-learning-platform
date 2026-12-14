import { describe, expect, it } from 'vitest';
import { area, areaFrames, AREAS, bars, SLOPES, slopeAt, tangent } from '../features/visuals/engine/calculus';
import { conv, cnnFrames, dense, pool, relu, runCnn, softmax, type CnnModel } from '../features/visuals/engine/cnn';
import { descent, gradient, SURFACES } from '../features/visuals/engine/descent';
import { common, dp, DP_EXAMPLES, edit, ITEMS, knapsack } from '../features/visuals/engine/dp';
import { forLevel, rng, short, type Frame } from '../features/visuals/engine/frames';
import { bfs, cheapest, dfs, GRAPHS, neighbours, type Graph } from '../features/visuals/engine/graph';
import { hashTable, KEYS, SIZE } from '../features/visuals/engine/hash';
import { between, det, eigen, matrix, MATRICES, times } from '../features/visuals/engine/linear';
import { recursion, RECURSIONS } from '../features/visuals/engine/recursion';
import { parse } from '../features/labs/engine/expr';

const last = <T,>(xs: T[]): T => xs[xs.length - 1];

/** Every shortest way, worked out another way (Floyd and Warshall). */
function allPairs(g: Graph, weighted: boolean): Record<string, Record<string, number>> {
  const ids = g.nodes.map((n) => n.id);
  const d = Object.fromEntries(ids.map((a) => [a, Object.fromEntries(ids.map((b) => [b, a === b ? 0 : Infinity]))]));
  g.edges.forEach((e) => { d[e.a][e.b] = weighted ? e.w : 1; d[e.b][e.a] = weighted ? e.w : 1; });
  for (const k of ids) for (const a of ids) for (const b of ids) d[a][b] = Math.min(d[a][b], d[a][k] + d[k][b]);
  return d;
}
/** A random connected map whose roads are never shorter than the straight line. */
function randomGraph(seed: number): Graph {
  const draw = rng(seed);
  const nodes = [...'ABCDEFGH'].map((id) => ({ id, x: Math.floor(draw() * 10), y: Math.floor(draw() * 7) }));
  const edges = nodes.slice(1).map((n, i) => ({ a: nodes[Math.floor(draw() * (i + 1))].id, b: n.id }));
  for (let i = 0; i < 6; i += 1) {
    const [a, b] = [nodes[Math.floor(draw() * 8)].id, nodes[Math.floor(draw() * 8)].id];
    if (a !== b && !edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))) edges.push({ a, b });
  }
  const at = (id: string) => nodes.find((n) => n.id === id)!;
  return { nodes, start: 'A', goal: 'H', edges: edges.map((e) => ({ ...e, w: Math.ceil(Math.hypot(at(e.a).x - at(e.b).x, at(e.a).y - at(e.b).y)) + 1 + Math.floor(draw() * 4) })) };
}
const maps = [...Object.values(GRAPHS), ...Array.from({ length: 40 }, (_, i) => randomGraph(i + 1))];

describe('graph search', () => {
  it('breadth first finds the fewest steps to every place', () => {
    for (const g of maps) {
      const end = last(bfs(g)).state;
      const real = allPairs(g, false)[g.start];
      expect(end.labels).toEqual(Object.fromEntries(Object.entries(real).map(([k, v]) => [k, String(v)])));
      expect(Object.values(end.status).every((s) => s === 'done')).toBe(true);
    }
  });
  it('depth first visits every place once, always along a road', () => {
    for (const g of maps) {
      const end = last(dfs(g));
      const order = String(end.say.values!.list).split(' → ');
      expect([...order].sort()).toEqual(g.nodes.map((n) => n.id).sort());
      expect(end.state.tree).toHaveLength(g.nodes.length - 1);
      end.state.tree.forEach(([a, b]) => expect(neighbours(g, a).map((n) => n.id)).toContain(b));
    }
  });
  it('Dijkstra and A* find the cheapest way, and A* never finishes more places', () => {
    for (const g of maps) {
      const want = allPairs(g, true)[g.start][g.goal];
      const [d, a] = [last(cheapest(g, false)), last(cheapest(g, true))];
      for (const end of [d, a]) {
        expect(end.say.values!.c).toBe(want);
        const path = end.state.path;
        const length = path.slice(1).reduce((s, id, i) => s + neighbours(g, path[i]).find((n) => n.id === id)!.w, 0);
        expect([path[0], last(path), length]).toEqual([g.start, g.goal, want]);
      }
      expect(Number(a.say.values!.n)).toBeLessThanOrEqual(Number(d.say.values!.n));
    }
  });
  it('the ready maps show A* doing less work', () => {
    const counts = Object.values(GRAPHS).map((g) => [last(cheapest(g, true)).say.values!.n, last(cheapest(g, false)).say.values!.n] as [number, number]);
    expect(counts.some(([a, d]) => a < d)).toBe(true);
  });
});

describe('recursion, tables and hashing', () => {
  it('the tree of calls gives the right answers', () => {
    const value = (e: (typeof RECURSIONS)[number]) => last(recursion(e));
    expect(value('factorial').say.values).toMatchObject({ v: 120, n: 5 });
    expect(value('fibonacci').say.values).toMatchObject({ v: 5, n: 15 });
    expect(value('fibonacci_memo').say.values).toMatchObject({ v: 5, n: 9 });
    expect(value('power').say.values).toMatchObject({ v: 1024, n: 5 });
    for (const e of RECURSIONS) {
      const end = value(e).state;
      expect(end.calls.every((c) => c.value !== null)).toBe(true);
      const seats = new Set(end.calls.map((c) => `${c.depth}:${c.x}`));
      expect(seats.size).toBe(end.calls.length); // no two calls are drawn on top of each other
    }
  });
  it('a call shows its answer only after it is worked out', () => {
    const frames = recursion('fibonacci');
    expect(frames[0].state.calls).toEqual([expect.objectContaining({ label: 'fib(5)', value: null })]);
    expect(last(frames).state.stack).toEqual([0]);
  });

  const subsequences = (w: string) => Array.from({ length: 2 ** w.length }, (_, m) => [...w].filter((__, i) => m & (1 << i)).join(''));
  it('the longest common part equals the one found by trying every choice', () => {
    for (const [a, b] of [['STONE', 'LONGEST'], ['ABCB', 'BDCAB'], ['AAA', 'B'], ['HOUSE', 'HORSE']] as [string, string][]) {
      const end = last(common([a, b]));
      const other = new Set(subsequences(b));
      const best = Math.max(...subsequences(a).filter((s) => other.has(s)).map((s) => s.length));
      expect(end.say.values!.n).toBe(best);
      expect(other.has(end.state.answer!) && subsequences(a).includes(end.state.answer!)).toBe(true);
    }
  });
  it('edit distance and the knapsack are right', () => {
    const slow = (a: string, b: string): number => (!a ? b.length : !b ? a.length : a[0] === b[0] ? slow(a.slice(1), b.slice(1))
      : 1 + Math.min(slow(a.slice(1), b), slow(a, b.slice(1)), slow(a.slice(1), b.slice(1))));
    for (const [a, b] of [['KITTEN', 'SITTING'], ['FLAW', 'LAWN'], ['A', 'A']] as [string, string][]) expect(last(edit([a, b])).say.values!.n).toBe(slow(a, b));
    const best = (limit: number, w: number[], v: number[]) => Math.max(...Array.from({ length: 2 ** w.length }, (_, m) => {
      const on = w.map((__, i) => i).filter((i) => m & (1 << i));
      return on.reduce((s, i) => s + w[i], 0) <= limit ? on.reduce((s, i) => s + v[i], 0) : 0;
    }));
    for (const bag of [ITEMS, { limit: 10, weight: [5, 4, 6, 3], value: [10, 40, 30, 50] }]) {
      const end = last(knapsack(bag));
      expect(Number(end.state.answer)).toBe(best(bag.limit, bag.weight, bag.value));
    }
    DP_EXAMPLES.forEach((e) => expect(forLevel(dp(e), 'easy').length).toBeLessThan(forLevel(dp(e), 'moderate').length));
  });
  it('both hash tables keep every key where a search finds it', () => {
    const chain = last(hashTable('chaining')).state.slots;
    KEYS.forEach((k) => expect(chain[k % SIZE]).toContain(k));
    const probe = last(hashTable('probing')).state.slots;
    expect(probe.every((s) => s.length <= 1)).toBe(true);
    KEYS.forEach((k) => {
      let at = k % SIZE;
      for (let i = 0; i < SIZE && probe[at][0] !== k; i += 1) { expect(probe[at]).toHaveLength(1); at = (at + 1) % SIZE; }
      expect(probe[at][0]).toBe(k);
    });
  });
});

describe('maths', () => {
  it('the slope under the tangent is the derivative', () => {
    const known: Record<string, (x: number) => number> = { square: (x) => 2 * x, cubic: (x) => 3 * x * x - 3, wave: Math.cos, growth: Math.exp, log: (x) => 1 / x };
    for (const [name, curve] of Object.entries(SLOPES)) {
      const f = parse(curve.f);
      for (const x of [0.5, 1, 1.7]) expect(slopeAt(f, x)).toBeCloseTo(known[name](x), 5);
      const end = last(tangent(curve)).state;
      end.trace.slice(1, -1).forEach(([x, s]) => expect(s).toBeCloseTo(known[name](x), 4));
    }
  });
  it('the line through two points comes closer to the tangent as the gap shrinks', () => {
    const gaps = tangent(SLOPES.square).filter((f) => f.say.key === 'der_gap').map((f) => f.state);
    const off = gaps.map((s) => Math.abs(s.slope - 2 * s.x));
    expect([...off].sort((a, b) => b - a)).toEqual(off);
    expect(last(off)).toBeLessThan(0.02);
  });
  it('a flat place is shown exactly where the slope is 0, and only once', () => {
    const flat = (f: string, range: [number, number]) => tangent({ f, range }).filter((x) => x.say.key === 'der_flat' && !x.tween).map((x) => [Number(x.state.x.toFixed(3)), x.state.slope]);
    expect(flat('x^2', [-3, 3])).toEqual([[0, 0]]);
    expect(flat('x^3 - 3*x', [-2.2, 2.2])).toEqual([[-1, 0], [1, 0]]);
    expect(flat('abs(x - 0.03)', [-3, 3])).toEqual([]); // a corner has no slope of 0
    expect(flat('3', [-3, 3]).length).toBeLessThan(8);
  });
  it('a formula with a gap draws what exists, and nothing at all gives no frames', () => {
    expect(tangent({ f: 'sqrt(x)', range: [-5, 5] }).length).toBeGreaterThan(5);
    expect(tangent({ f: 'sqrt(0 - 1 - x^2)', range: [-5, 5] })).toEqual([]);
    expect(areaFrames({ f: '1/x', range: [-1, 1] })).toEqual([]);
  });
  it('the bars come close to the exact area', () => {
    const exact: Record<string, number> = { square: 9, wave: 2, inverse: Math.log(5), root: 16 / 3 };
    for (const [name, c] of Object.entries(AREAS)) {
      const f = parse(c.f);
      expect(area(f, ...c.range)).toBeCloseTo(exact[name], 2);
      const off = [4, 16, 64].map((n) => Math.abs(bars(f, c.range, n, 'left').sum - exact[name]));
      expect(off[0]).toBeGreaterThan(off[1]);
      expect(off[1]).toBeGreaterThan(off[2]);
    }
    expect(bars(parse('x'), [0, 4], 4, 'left').sum).toBe(6); // 0 + 1 + 2 + 3
  });
  it('a matrix moves the plane from where it was to where it ends', () => {
    for (const m of Object.values(MATRICES)) {
      between(m, 0).flat().forEach((v, i) => expect(v).toBeCloseTo([1, 0, 0, 1][i], 10));
      between(m, 1).flat().forEach((v, i) => expect(v).toBeCloseTo(m.flat()[i], 10));
      eigen(m).forEach((e) => { const w = times(m, e.v); expect(w[0]).toBeCloseTo(e.value * e.v[0], 10); expect(w[1]).toBeCloseTo(e.value * e.v[1], 10); });
    }
    expect(Math.hypot(between(MATRICES.turn, 0.5)[0][0], between(MATRICES.turn, 0.5)[1][0])).toBeCloseTo(1, 10); // a turn keeps lengths
    expect(eigen(MATRICES.turn)).toEqual([]);
    expect(eigen(MATRICES.mix).map((e) => e.value)).toEqual([3, 1]);
    expect(det(MATRICES.flat)).toBe(0);
    expect(matrix(MATRICES.flat).map((f) => f.say.key)).toContain('mat_flat');
    expect(matrix(MATRICES.mirror).map((f) => f.say.key)).toContain('mat_turned_over');
  });
  it('going downhill reaches the lowest point, gets stuck, or is lost, as it really happens', () => {
    const f = parse('x^2 + 2*y^2');
    const [gx, gy] = gradient(f, 1.5, -2);
    expect(gx).toBeCloseTo(3, 5);
    expect(gy).toBeCloseTo(-8, 5);
    const end = (n: string) => last(descent(SURFACES[n])).say.key;
    expect([end('bowl'), end('narrow'), end('two'), end('fast')]).toEqual(['gd_done', 'gd_done', 'gd_stuck', 'gd_lost']);
    const heights = descent(SURFACES.bowl).map((x) => x.state.path).map((p) => { const [x, y] = last(p); return x * x + 2 * y * y; });
    expect([...heights].sort((a, b) => b - a)).toEqual(heights);
  });
});

describe('the convolutional network, by hand', () => {
  const map = (rows: number[][]) => ({ c: 1, h: rows.length, w: rows[0].length, v: Float64Array.from(rows.flat()) });
  it('convolution, relu, pooling and the last layer', () => {
    const x = map([[1, 2, 0], [0, 1, 3], [4, 0, 1]]);
    // the filter looks at the top left minus the bottom right, plus a bias of 0.5
    const y = conv(x, { type: 'conv', in: 1, out: 1, size: 2, w: [1, 0, 0, -1], b: [0.5] });
    expect([y.h, y.w, ...y.v]).toEqual([2, 2, 0.5, -0.5, 0.5, 0.5]); // 1-1, 2-3, 0-0, 1-1
    expect([...relu(y).v]).toEqual([0.5, 0, 0.5, 0.5]);
    expect([...pool(map([[1, 5, 9], [2, 3, 9], [9, 9, 9]]), 2).v]).toEqual([5]); // the row and column left over are dropped
    expect([...dense(map([[1, 2]]), { type: 'dense', in: 2, out: 2, w: [1, 1, 0, -1], b: [0, 10] }).v]).toEqual([3, 8]);
    const p = softmax(Float64Array.from([0, Math.log(3)]));
    expect(p[0]).toBeCloseTo(0.25, 12);
    expect(p[1]).toBeCloseTo(0.75, 12);
  });
  it('two input maps and two filters are added up in the right order', () => {
    const x = { c: 2, h: 1, w: 2, v: Float64Array.from([1, 2, 10, 20]) };
    const y = conv(x, { type: 'conv', in: 2, out: 2, size: 1, w: [1, 1, 2, -1], b: [0, 0] });
    expect([...y.v]).toEqual([11, 22, -8, -16]);
  });

  const tiny: CnnModel = {
    format: 1, height: 3, width: 3, mean: 0, std: 1, classes: ['0', '1'],
    layers: [{ type: 'conv', in: 1, out: 1, size: 2, w: [1, 1, 1, 1], b: [-1] }, { type: 'relu' }, { type: 'pool', size: 2 }, { type: 'flatten' },
      { type: 'dense', in: 1, out: 2, w: [-1, 1], b: [1, 0] }],
  };
  const digit = { pixels: [255, 255, 0, 255, 255, 0, 0, 0, 0], label: 1, index: 0 };
  it('a whole picture: 4 bright dots, minus 1, is 3; the scores are -2 and 3', () => {
    const { stages, probs } = runCnn(tiny, digit.pixels);
    expect([...stages[1].v]).toEqual([3, 1, 1, 0]);
    expect([...stages[5].v]).toEqual([-2, 3]);
    expect(probs[1]).toBeCloseTo(1 / (1 + Math.exp(-5)), 12);
    const frames = cnnFrames(tiny, digit);
    expect(last(frames).say.key).toBe('cnn_right');
    const close = frames.find((f) => f.say.key === 'cnn_window')!;
    expect(close.state.window).toMatchObject({ r: 0, c: 0, values: [1, 1, 1, 1], kernel: [1, 1, 1, 1], result: 3 });
    expect(last(cnnFrames(tiny, { ...digit, label: 0 })).say.key).toBe('cnn_wrong');
  });
  it('a model that does not fit is refused, not guessed', () => {
    expect(() => runCnn(tiny, [1, 2, 3])).toThrow('picture');
    expect(() => runCnn({ ...tiny, layers: [{ type: 'dense', in: 4, out: 2, w: [1], b: [1] }] }, digit.pixels)).toThrow('dense');
  });
});

describe('frames', () => {
  const all = (): [string, Frame[]][] => [
    ...Object.entries(GRAPHS).flatMap(([n, g]) => [[`bfs ${n}`, bfs(g)], [`dfs ${n}`, dfs(g)], [`dij ${n}`, cheapest(g, false)], [`astar ${n}`, cheapest(g, true)]] as [string, Frame[]][]),
    ...RECURSIONS.map((e) => [e, recursion(e)] as [string, Frame[]]), ['chaining', hashTable('chaining')], ['probing', hashTable('probing')],
  ];
  it('every level has a first and a last picture, and Difficult has the most steps', () => {
    for (const [, frames] of all()) {
      const n = (['easy', 'moderate', 'difficult', 'advanced'] as const).map((l) => forLevel(frames, l).length);
      expect(n[0]).toBeGreaterThan(1);
      expect(n[1]).toBeGreaterThanOrEqual(n[0] - 4);
      expect(n[2]).toBeGreaterThanOrEqual(n[1]);
      expect(n[3]).toBe(n[2]);
    }
  });
  it('short numbers have no tail and no negative zero', () => {
    expect([short(2), short(0.1 + 0.2), short(-0.0001), short(1 / 3, 3)]).toEqual(['2', '0.3', '0', '0.333']);
  });
});
