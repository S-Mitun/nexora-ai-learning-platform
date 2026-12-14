/** Principal component analysis on real measurements, checked in tests against scikit-learn. */
import { DATA, scale, type DataName } from './data';
import { FROM_DIFFICULT, FROM_MODERATE, short, type Frame } from './frames';

export type XY = [number, number];
export interface PcaState {
  kind: 'points' | 'bars' | 'weights'; points: XY[]; target: number[]; classes: string[];
  axes: [string, string]; line: number | null; drop: boolean; scaled: boolean; bars: { label: string; value: number }[];
}

/** How every pair of columns moves together (columns already scaled). */
export function covariance(rows: number[][]): number[][] {
  const k = rows[0].length;
  return Array.from({ length: k }, (_, a) => Array.from({ length: k }, (__, b) => rows.reduce((s, r) => s + r[a] * r[b], 0) / rows.length));
}

/** Eigenvalues (largest first) and directions of a symmetric matrix, by Jacobi turns. */
export function symmetricEigen(m: number[][]): { value: number; v: number[] }[] {
  const n = m.length;
  const a = m.map((r) => [...r]);
  const v: number[][] = m.map((_, i) => m.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep += 1) {
    let off = 0;
    for (let p = 0; p < n; p += 1) for (let q = p + 1; q < n; q += 1) off += a[p][q] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p += 1) {
      for (let q = p + 1; q < n; q += 1) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let i = 0; i < n; i += 1) { const [x, y] = [a[i][p], a[i][q]]; a[i][p] = c * x - s * y; a[i][q] = s * x + c * y; }
        for (let i = 0; i < n; i += 1) { const [x, y] = [a[p][i], a[q][i]]; a[p][i] = c * x - s * y; a[q][i] = s * x + c * y; }
        for (let i = 0; i < n; i += 1) { const [x, y] = [v[i][p], v[i][q]]; v[i][p] = c * x - s * y; v[i][q] = s * x + c * y; }
      }
    }
  }
  return a.map((_, i) => {
    const raw = v.map((r) => r[i]);
    const big = raw.reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x), 0); // the same side every time
    return { value: a[i][i], v: raw.map((x) => (big < 0 ? -x : x)) };
  }).sort((x, y) => y.value - x.value);
}

export function components(rows: number[][]): { ratio: number[]; parts: { value: number; v: number[] }[]; scores: number[][] } {
  const parts = symmetricEigen(covariance(rows));
  const total = parts.reduce((s, p) => s + p.value, 0);
  return { parts, ratio: parts.map((p) => p.value / total), scores: rows.map((r) => parts.map((p) => p.v.reduce((s, w, i) => s + w * r[i], 0))) };
}

/** Spread of the points measured along a line at this angle. */
export const along = (points: XY[], angle: number) => points.reduce((s, [x, y]) => s + (x * Math.cos(angle) + y * Math.sin(angle)) ** 2, 0) / points.length;

export const PAIR: Record<DataName, [string, string]> = { iris: ['sepal_length', 'petal_length'], wine: ['alcohol', 'proline'] };
const TURNS = 12;

export function pca(name: DataName): Frame<PcaState>[] {
  const d = DATA[name];
  const pair = PAIR[name];
  const ids = pair.map((p) => d.features.indexOf(p));
  const scaled = scale(d.rows).rows;
  const two = (rows: number[][]): XY[] => rows.map((r) => [r[ids[0]], r[ids[1]]]);
  const flat = two(scaled);
  const s = (more: Partial<PcaState>): PcaState => ({ kind: 'points', points: flat, target: d.target, classes: d.classes, axes: pair, line: null, drop: false, scaled: true, bars: [], ...more });
  const frames: Frame<PcaState>[] = [
    { say: { key: 'pca_raw', values: { n: d.rows.length } }, state: s({ points: two(d.rows), scaled: false }) },
    { say: { key: 'pca_scale' }, work: 'z = (x - μ) / σ', state: s({}) },
  ];
  for (let i = 0; i <= TURNS; i += 1) { // from flat to straight up
    const angle = (Math.PI * i) / TURNS / 2;
    const v = along(flat, angle);
    const middle = i === 4 || i === 8;
    frames.push({ say: { key: 'pca_try', values: { a: Math.round((angle * 180) / Math.PI), v: short(v) } }, facts: [['spread_along', short(v)]],
      tween: i % 4 !== 0, lv: middle ? FROM_MODERATE : undefined, state: s({ line: angle }) });
  }
  const best = components(flat);
  const angle = Math.atan2(best.parts[0].v[1], best.parts[0].v[0]);
  frames.push({ say: { key: 'pca_best', values: { v: short(best.parts[0].value), a: Math.round((angle * 180) / Math.PI) } }, facts: [['spread_along', short(best.parts[0].value)]], state: s({ line: angle, drop: true }) });
  frames.push({ say: { key: 'pca_second', values: { v: short(best.parts[1].value) } }, lv: FROM_MODERATE, facts: [['spread_along', short(best.parts[1].value)]], state: s({ line: angle + Math.PI / 2, drop: true }) });
  const all = components(scaled);
  const pct = all.ratio.map((r) => r * 100);
  frames.push({ say: { key: 'pca_all', values: { k: d.features.length, p: short(pct[0], 1), q: short(pct[1], 1) } }, facts: [['share', pct.slice(0, 5).map((p) => `${short(p, 1)}%`).join(', ')]],
    work: `λ_{1} / (λ_{1} + … + λ_{${d.features.length}}) = ${short(all.parts[0].value, 3)} / ${d.features.length} = ${short(all.ratio[0], 3)}`,
    state: s({ kind: 'bars', bars: pct.slice(0, 8).map((value, i) => ({ label: `PC${i + 1}`, value })) }) });
  frames.push({ say: { key: 'pca_weights' }, lv: FROM_DIFFICULT,
    state: s({ kind: 'weights', bars: d.features.map((f, i) => ({ label: f, value: all.parts[0].v[i] })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 8) }) });
  frames.push({ say: { key: 'pca_map', values: { p: short(pct[0] + pct[1], 1), k: d.features.length } }, facts: [['share', `${short(pct[0] + pct[1], 1)}%`]],
    state: s({ points: all.scores.map((r) => [r[0], r[1]] as XY), axes: ['PC1', 'PC2'] }) });
  return frames;
}
