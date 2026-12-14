import { describe, expect, it } from 'vitest';
import { agree, clusters, cut, ward } from '../features/visuals/engine/cluster';
import { column, DATA, scale } from '../features/visuals/engine/data';
import { autoencoder, backward, flowers, forward, irisCoder, irisNet, loss, network, plainError, type Net } from '../features/visuals/engine/nn';
import { along, components, pca } from '../features/visuals/engine/pca';
import { bell, histogram, mean, sampling, share, spread } from '../features/visuals/engine/stats';

/** Printed by ml/visual_data/export.py (scikit-learn 1.10, standardised values). */
const SKLEARN = {
  iris: { rows: 150, columns: 4, ratio: [0.729624, 0.228508, 0.036689, 0.005179], ward: [30, 49, 71], own: 124 },
  wine: { rows: 178, columns: 13, ratio: [0.361988, 0.192075, 0.111236, 0.07069], ward: [56, 58, 64], own: 165 },
} as const;
const names = ['iris', 'wine'] as const;

describe('real measurements', () => {
  it.each(names)('%s is complete and names its source and licence', (name) => {
    const d = DATA[name];
    expect([d.rows.length, d.features.length, d.target.length]).toEqual([SKLEARN[name].rows, SKLEARN[name].columns, SKLEARN[name].rows]);
    expect(d.rows.every((r) => r.length === d.features.length && r.every(Number.isFinite))).toBe(true);
    expect(d.source.license).toBe('CC BY 4.0');
    expect(d.source.url).toMatch(/^https:\/\/doi\.org\//);
  });

  it.each(names)('%s: our PCA gives the same shares as scikit-learn', (name) => {
    const { ratio, parts, scores } = components(scale(DATA[name].rows).rows);
    SKLEARN[name].ratio.forEach((r, i) => expect(ratio[i]).toBeCloseTo(r, 5));
    expect(ratio.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(parts[0].v.reduce((s, v, i) => s + v * parts[1].v[i], 0)).toBeCloseTo(0, 10); // at right angles
    expect(spread(scores.map((s) => s[0])) ** 2).toBeCloseTo(parts[0].value, 8);
  });
  it('no other line spreads the points more than the first component', () => {
    const frames = pca('iris');
    const best = frames.find((f) => f.say.key === 'pca_best')!.state;
    const top = along(best.points, best.line!);
    for (let a = 0; a < Math.PI; a += 0.05) expect(along(best.points, a)).toBeLessThanOrEqual(top + 1e-9);
  });

  it.each(names)('%s: our groups are the groups of scikit-learn', (name) => {
    const rows = scale(DATA[name].rows).rows;
    const joins = ward(rows);
    const group = cut(rows.length, joins, 3);
    const sizes = [0, 1, 2].map((g) => group.filter((x) => x === g).length).sort((a, b) => a - b);
    expect(sizes).toEqual(SKLEARN[name].ward);
    expect(agree(group, DATA[name].target)).toBe(SKLEARN[name].own);
    const gaps = joins.map((j) => j.d);
    expect([...gaps].sort((a, b) => a - b)).toEqual(gaps); // each join is at least as far as the one before
    expect(clusters(name).filter((f) => f.say.key === 'clu_join').map((f) => f.state.k)).toEqual([8, 7, 6, 5, 4, 3, 2]);
  });
});

describe('the normal curve and sampling', () => {
  it('68, 95 and 99.7 percent', () => {
    expect([1, 2, 3].map((k) => Number(share(-k, k).toFixed(4)))).toEqual([0.6827, 0.9545, 0.9973]);
    expect(bell().map((f) => f.say.key)).toContain('bell_share');
  });
  it('a histogram loses no value', () => {
    const v = column(DATA.wine, 'proline');
    expect(histogram(v, Math.min(...v), Math.max(...v), 24).reduce((s, b) => s + b.count, 0)).toBe(178);
  });
  it('means of samples are narrower by the square root of the sample size', () => {
    const v = column(DATA.iris, 'petal_length');
    const end = sampling(v).at(-1)!;
    const [got, want] = [Number(end.say.values!.got), Number(end.say.values!.want)];
    expect(want).toBeCloseTo(spread(v) / Math.sqrt(10), 2);
    expect(Math.abs(got - want) / want).toBeLessThan(0.08);
    expect(sampling(v).at(-1)!.say).toEqual(end.say); // the same seed, the same samples
    expect(mean([1, 2, 6])).toBe(3);
  });
});

describe('networks that learn here', () => {
  const net: Net = { layers: [{ w: [[0.5, -1], [2, 0]], b: [0, 1], act: 'tanh' }, { w: [[1, 1]], b: [0.5], act: 'linear' }] };
  it('works out a hand-checked answer', () => {
    const p = forward(net, [2, 1]);
    expect(p.z[0]).toEqual([0, 5]);
    expect(p.a[2][0]).toBeCloseTo(0.5 + Math.tanh(5), 12);
  });
  it('the chain rule gives the slope that small changes give', () => {
    for (const act of ['linear', 'softmax'] as const) {
      const one: Net = { layers: [net.layers[0], { w: [[1, -0.5], [0.3, 2]], b: [0.1, 0], act }] };
      const [x, y] = [[0.3, -0.7], act === 'softmax' ? [0, 1] : [0.4, -1]];
      const g = backward(one, x, y);
      one.layers.forEach((l, k) => l.w.forEach((row, i) => row.forEach((w, j) => {
        const e = 1e-6;
        row[j] = w + e;
        const up = loss(one, x, y);
        row[j] = w - e;
        const down = loss(one, x, y);
        row[j] = w;
        expect(g.w[k][i][j]).toBeCloseTo((up - down) / (2 * e), 6);
      })));
    }
  });
  it('the flower network learns: 120 to learn from, 30 it never saw', () => {
    const f = flowers();
    expect([f.train.length, f.valid.length]).toEqual([120, 30]);
    expect(f.train.some((i) => f.valid.includes(i))).toBe(false);
    const { curve } = irisNet();
    expect(Math.min(...curve.map((c) => c.valid))).toBeLessThan(0.2);
    const first = network(0)[0].say.values!;
    expect(Number(first.right)).toBeGreaterThanOrEqual(27);
    for (const kind of [0, 1, 2]) {
      const end = network(kind).find((x) => /^net_(right|wrong)$/.test(x.say.key))!;
      expect(end.say.key === 'net_right').toBe(end.say.values!.name === end.say.values!.truth); // what it says is what it got
    }
  });
  it('the autoencoder rebuilds better than always saying "average flower"', () => {
    const best = Math.min(...irisCoder().curve.map((c) => c.valid));
    expect(best).toBeLessThan(plainError() * 0.25);
    const pairs = autoencoder(0).find((x) => x.state.kind === 'compare')!.state.pairs!;
    pairs.forEach((p) => expect(Math.abs(p.was - p.now)).toBeLessThan(1));
  });
});
