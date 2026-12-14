/** Gradient descent on a surface z = f(x, y): each step goes against the slope. */
import { parse, tryEvaluate, type Expr } from '../../labs/engine/expr';
import { FROM_MODERATE, short, type Frame } from './frames';

export interface Surface { f: string; start: [number, number]; rate: number; span: number }
export const SURFACES: Record<string, Surface> = {
  bowl: { f: 'x^2 + 2*y^2', start: [-2.4, 1.9], rate: 0.12, span: 3 },
  narrow: { f: '0.5*x^2 + 6*y^2', start: [-2.6, 1.2], rate: 0.155, span: 3 },
  two: { f: '(x^2 - 2)^2/2 + y^2 + 0.5*x', start: [2.5, 1.8], rate: 0.06, span: 3 },
  fast: { f: 'x^2 + 2*y^2', start: [-0.6, 0.3], rate: 0.53, span: 3 },
};
export interface DescentState { surface: Surface; heights: number[][]; lo: number; hi: number; path: [number, number][]; arrow: [number, number] | null }

const z = (f: Expr, x: number, y: number) => tryEvaluate(f, { x, y });
export function gradient(f: Expr, x: number, y: number, h = 1e-4): [number, number] {
  return [(z(f, x + h, y)! - z(f, x - h, y)!) / (2 * h), (z(f, x, y + h)! - z(f, x, y - h)!) / (2 * h)];
}

export const CELLS = 30;
export function descent(surface: Surface, most = 24): Frame<DescentState>[] {
  const f = parse(surface.f);
  const { span, rate } = surface;
  const heights = Array.from({ length: CELLS }, (_, r) => Array.from({ length: CELLS }, (__, c) =>
    z(f, -span + ((c + 0.5) * 2 * span) / CELLS, span - ((r + 0.5) * 2 * span) / CELLS) ?? 0));
  const flat = heights.flat();
  const [lo, hi] = [Math.min(...flat), Math.max(...flat)];
  const frames: Frame<DescentState>[] = [];
  let [x, y] = surface.start;
  const path: [number, number][] = [[x, y]];
  const add = (key: string, values: Record<string, string | number>, arrow: [number, number] | null, more: Partial<Frame<DescentState>> = {}) =>
    frames.push({ say: { key, values }, ...more, facts: [['step', String(path.length - 1)], ['point', `(${short(x)}, ${short(y)})`], ['height', short(z(f, x, y)!, 3)]],
      state: { surface, heights, lo, hi, path: [...path], arrow } });
  add('gd_start', { x: short(x), y: short(y), z: short(z(f, x, y)!) }, null);
  const first = z(f, x, y)!;
  for (let n = 1; n <= most; n += 1) {
    const [gx, gy] = gradient(f, x, y);
    if (Math.hypot(gx, gy) < 0.02) break;
    if (n <= 3) add('gd_slope', { gx: short(gx), gy: short(gy) }, [gx, gy], { lv: FROM_MODERATE });
    const [nx, ny] = [x - rate * gx, y - rate * gy];
    const work = `(${short(x)}, ${short(y)}) - ${rate} × (${short(gx)}, ${short(gy)}) = (${short(nx)}, ${short(ny)})`;
    const before = z(f, x, y)!;
    [x, y] = [nx, ny];
    const now = z(f, x, y);
    if (now === null || Math.abs(x) > span * 1.6 || Math.abs(y) > span * 1.6) { path.push([x, y]); add('gd_lost', { n, rate }, null, { work }); return frames; }
    path.push([x, y]);
    add(now > before + 1e-12 ? 'gd_worse' : 'gd_step', { n, z: short(now, 3) }, null, { work, lv: n <= 4 || n % 6 === 0 ? undefined : FROM_MODERATE });
  }
  const end = z(f, x, y)!;
  const at = path.length - 1;
  // another starting point tells whether a lower valley exists: the lowest of the drawn heights is compared
  const lower = lo < end - 0.1;
  add(end >= first ? 'gd_lost' : lower ? 'gd_stuck' : 'gd_done', { n: at, x: short(x), y: short(y), z: short(end, 3), rate, lo: short(lo, 2) }, null);
  return frames;
}
