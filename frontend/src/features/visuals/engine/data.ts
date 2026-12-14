/** The real Iris and Wine measurements (source and licence inside the file; made by ml/visual_data/export.py). */
import raw from '../data/irisWine.json';
import { mean, spread } from './stats';

export interface Dataset {
  source: { title: string; by: string; url: string; license: string; via: string };
  features: string[]; classes: string[]; rows: number[][]; target: number[];
}
export type DataName = 'iris' | 'wine';
export const DATA = raw as unknown as Record<DataName, Dataset>;

export const column = (d: Dataset, name: string): number[] => { const i = d.features.indexOf(name); return d.rows.map((r) => r[i]); };

/** Every column moved to a middle of 0 and a spread of 1, so centimetres and grams count the same. */
export function scale(rows: number[][]): { rows: number[][]; m: number[]; s: number[] } {
  const cols = rows[0].map((_, j) => rows.map((r) => r[j]));
  const m = cols.map(mean);
  const s = cols.map(spread);
  return { m, s, rows: rows.map((r) => r.map((v, j) => (v - m[j]) / s[j])) };
}
