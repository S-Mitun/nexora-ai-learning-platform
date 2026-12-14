/** The normal curve and what happens when many samples are taken from real measurements. */
import { FROM_DIFFICULT, FROM_MODERATE, rng, short, type Frame } from './frames';

export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Spread of a whole group (divided by n). */
export const spread = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length); };
export const normal = (x: number, m: number, s: number) => Math.exp(-(((x - m) / s) ** 2) / 2) / (s * Math.sqrt(2 * Math.PI));

/** Share of a normal curve between a and b spreads from the middle (Simpson's rule). */
export function share(a: number, b: number, n = 400): number {
  const w = (b - a) / n;
  let sum = 0;
  for (let i = 0; i <= n; i += 1) sum += normal(a + i * w, 0, 1) * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  return (sum * w) / 3;
}

export interface Hist { x0: number; x1: number; count: number }
export function histogram(xs: number[], lo: number, hi: number, bins: number): Hist[] {
  const w = (hi - lo) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ x0: lo + i * w, x1: lo + (i + 1) * w, count: 0 }));
  xs.forEach((x) => { const i = Math.min(bins - 1, Math.floor((x - lo) / w)); if (i >= 0) out[i].count += 1; });
  return out;
}

export interface BellState { m: number; s: number; shade: number | null; ghost: boolean }
export function bell(): Frame<BellState>[] {
  const pct = (k: number) => short(share(-k, k) * 100, 1);
  return [
    { say: { key: 'bell_start' }, facts: [['mean', '0'], ['spread', '1']], state: { m: 0, s: 1, shade: null, ghost: false } },
    { say: { key: 'bell_mean', values: { m: 1.5 } }, facts: [['mean', '1.5'], ['spread', '1']], state: { m: 1.5, s: 1, shade: null, ghost: true } },
    { say: { key: 'bell_wide', values: { s: 1.7 } }, facts: [['mean', '0'], ['spread', '1.7']], state: { m: 0, s: 1.7, shade: null, ghost: true } },
    { say: { key: 'bell_thin', values: { s: 0.6 } }, lv: FROM_MODERATE, facts: [['mean', '0'], ['spread', '0.6']], state: { m: 0, s: 0.6, shade: null, ghost: true } },
    ...[1, 2, 3].map((k) => ({ say: { key: 'bell_share', values: { k, pct: pct(k) } }, facts: [['share', `${pct(k)}%`]] as [string, string][],
      work: `P(-${k} < z < ${k}) = ${(share(-k, k)).toFixed(4)}`, state: { m: 0, s: 1, shade: k, ghost: false } })),
    { say: { key: 'bell_z', values: {} }, lv: FROM_DIFFICULT, work: 'z = (x - μ) / σ', state: { m: 0, s: 1, shade: null, ghost: false } },
  ];
}

export interface SampleState { hist: Hist[]; marks: number[]; m: number; s: number; n: number; curve: boolean; of: 'values' | 'means' }
export const SAMPLE_SIZE = 10;

export function sampling(values: number[], size = SAMPLE_SIZE, seed = 7): Frame<SampleState>[] {
  const draw = rng(seed);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const bins = 24;
  const [m, s] = [mean(values), spread(values)];
  const take = () => Array.from({ length: size }, () => values[Math.floor(draw() * values.length)]);
  const samples: number[][] = [];
  const frames: Frame<SampleState>[] = [{
    say: { key: 'smp_start', values: { n: values.length } }, facts: [['mean', short(m)], ['spread', short(s)]],
    state: { hist: histogram(values, lo, hi, bins), marks: [], m, s, n: values.length, curve: false, of: 'values' } }];
  const means = () => samples.map(mean);
  const wide = s / Math.sqrt(size);
  for (const upTo of [1, 2, 10, 50, 200, 1000]) {
    while (samples.length < upTo) samples.push(take());
    const all = means();
    const last = samples[samples.length - 1];
    if (upTo <= 2) frames.push({ say: { key: 'smp_one', values: { size, v: short(mean(last)) } }, lv: upTo === 1 ? undefined : FROM_MODERATE,
      facts: [['sample', last.map((v) => short(v)).join(', ')], ['mean', short(mean(last))]], work: `(${last.map((v) => short(v)).join(' + ')}) / ${size} = ${short(mean(last))}`,
      state: { hist: histogram(values, lo, hi, bins), marks: last, m, s, n: size, curve: false, of: 'values' } });
    frames.push({ say: { key: 'smp_many', values: { n: upTo } }, lv: upTo <= 2 ? FROM_MODERATE : upTo === 50 ? FROM_MODERATE : undefined,
      facts: [['samples', String(upTo)], ['mean', short(mean(all))], ...(upTo > 2 ? [['spread', short(spread(all), 3)] as [string, string]] : [])],
      state: { hist: histogram(all, lo, hi, 48), marks: [], m, s: wide, n: upTo, curve: upTo >= 200, of: 'means' } });
  }
  const all = means();
  frames.push({ say: { key: 'smp_done', values: { got: short(spread(all), 3), want: short(wide, 3) } }, facts: [['mean', `${short(mean(all))} / ${short(m)}`], ['spread', short(spread(all), 3)]],
    work: `σ / √n = ${short(s, 3)} / √${size} = ${short(wide, 3)}`, state: { hist: histogram(all, lo, hi, 48), marks: [], m, s: wide, n: 1000, curve: true, of: 'means' } });
  return frames;
}
