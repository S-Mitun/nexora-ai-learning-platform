/** Grouping by joining the two closest groups again and again (Ward's rule), on real measurements. Checked in tests
 * against scikit-learn. (K-means is something to try out, so it belongs to the Experiment tab.) */
import { DATA, scale, type DataName } from './data';
import { FROM_DIFFICULT, FROM_MODERATE, short, type Frame } from './frames';
import { components, type XY } from './pca';

export interface Join { a: number; b: number; d: number; sizes: [number, number] }
export interface ClusterState {
  points: XY[]; group: number[]; k: number; target: number[]; classes: string[]; compare: boolean;
  joined: [XY, XY] | null; gaps: { k: number; d: number }[];
}

/** Every join in order. Groups are numbered 0..n-1 for the points, then n, n+1 ... for each new group. */
export function ward(rows: number[][]): Join[] {
  const n = rows.length;
  const d: number[][] = rows.map((r) => rows.map((q) => r.reduce((s, v, i) => s + (v - q[i]) ** 2, 0)));
  const id = rows.map((_, i) => i);
  const size = rows.map(() => 1);
  const alive = new Set(id);
  const joins: Join[] = [];
  for (let step = 0; step < n - 1; step += 1) {
    let [p, q, best] = [-1, -1, Infinity];
    const live = [...alive];
    for (let i = 0; i < live.length; i += 1) {
      const row = d[live[i]];
      for (let j = i + 1; j < live.length; j += 1) if (row[live[j]] < best) { best = row[live[j]]; p = live[i]; q = live[j]; }
    }
    for (const k of live) {
      if (k === p || k === q) continue;
      const v = ((size[p] + size[k]) * d[p][k] + (size[q] + size[k]) * d[q][k] - size[k] * best) / (size[p] + size[q] + size[k]);
      d[p][k] = v;
      d[k][p] = v;
    }
    joins.push({ a: id[p], b: id[q], d: Math.sqrt(best), sizes: [size[p], size[q]] });
    size[p] += size[q];
    id[p] = n + step;
    alive.delete(q);
  }
  return joins;
}

/** Group of every point after stopping at k groups, the largest group first. */
export function cut(n: number, joins: Join[], k: number): number[] {
  const members = new Map<number, number[]>(Array.from({ length: n }, (_, i) => [i, [i]]));
  joins.slice(0, n - k).forEach((j, i) => {
    members.set(n + i, [...members.get(j.a)!, ...members.get(j.b)!]);
    members.delete(j.a);
    members.delete(j.b);
  });
  const out = new Array<number>(n).fill(0);
  [...members.values()].sort((x, y) => y.length - x.length || x[0] - y[0]).forEach((list, g) => list.forEach((i) => { out[i] = g; }));
  return out;
}

/** How many points sit in a group whose commonest class is their own. */
export function agree(group: number[], target: number[]): number {
  const count = new Map<string, number>();
  group.forEach((g, i) => { const key = `${g}|${target[i]}`; count.set(key, (count.get(key) ?? 0) + 1); });
  const classes = [...new Set(target)];
  return [...new Set(group)].reduce((s, g) => s + Math.max(...classes.map((c) => count.get(`${g}|${c}`) ?? 0)), 0);
}

const middle = (points: XY[], ids: number[]): XY => [ids.reduce((s, i) => s + points[i][0], 0) / ids.length, ids.reduce((s, i) => s + points[i][1], 0) / ids.length];

export function clusters(name: DataName): Frame<ClusterState>[] {
  const data = DATA[name];
  const rows = scale(data.rows).rows;
  const n = rows.length;
  const points = components(rows).scores.map((r) => [r[0], r[1]] as XY);
  const joins = ward(rows);
  const state = (k: number, more: Partial<ClusterState> = {}): ClusterState => ({
    points, group: cut(n, joins, k), k, target: data.target, classes: data.classes, compare: false, joined: null,
    gaps: joins.map((j, i) => ({ k: n - i - 1, d: j.d })).filter((x) => x.k >= k && x.k <= 10), ...more });
  const frames: Frame<ClusterState>[] = [{ say: { key: 'clu_start', values: { n } }, facts: [['groups', String(n)]], state: state(n) }];
  const step = (k: number, lv?: [number, number]) => {
    const j = joins[n - k - 1];
    const before = cut(n, joins, k + 1);
    const after = state(k);
    const merged = [...new Set(after.group)].map((g) => [...new Set(before.filter((_, i) => after.group[i] === g))]).find((old) => old.length === 2)!;
    const sides = merged.map((g) => middle(points, before.flatMap((b, i) => (b === g ? [i] : []))));
    const many = k >= 12;
    frames.push({ say: { key: many ? 'clu_many' : 'clu_join', values: { k, n: n - k, d: short(j.d) } }, lv, facts: [['groups', String(k)], ['gap', short(j.d)]],
      work: many ? undefined : `√(2 × ${j.sizes[0]} × ${j.sizes[1]} / (${j.sizes[0]} + ${j.sizes[1]})) × |a - b| = ${short(j.d)}`,
      state: { ...after, joined: many ? null : [sides[0], sides[1]] } });
  };
  step(Math.round(n / 2), FROM_MODERATE);
  step(30);
  step(12, FROM_MODERATE);
  for (let k = 8; k >= 2; k -= 1) step(k, k > 5 ? FROM_DIFFICULT : k > 3 ? FROM_MODERATE : undefined);
  const three = state(3);
  const right = agree(three.group, data.target);
  frames.push({ say: { key: 'clu_jump', values: { a: short(joins[n - 3].d), b: short(joins[n - 4].d) } }, lv: FROM_MODERATE, facts: [['groups', '3']], state: three });
  frames.push({ say: { key: 'clu_done', values: { right, n } }, facts: [['agree', `${right} / ${n}`]], state: { ...three, compare: true } });
  return frames;
}
