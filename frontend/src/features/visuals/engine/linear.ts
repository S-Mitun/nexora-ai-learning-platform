/** A 2 by 2 matrix as a movement of the plane. */
import { FROM_DIFFICULT, FROM_MODERATE, short, type Frame } from './frames';

export type M2 = [[number, number], [number, number]];
export type V2 = [number, number];
export const MATRICES: Record<string, M2> = {
  turn: [[0, -1], [1, 0]], stretch: [[2, 0], [0, 0.5]], shear: [[1, 1], [0, 1]], mirror: [[-1, 0], [0, 1]], mix: [[2, 1], [1, 2]], flat: [[1, 2], [0.5, 1]],
};
export interface MatrixState { m: M2; target: M2; show: ('i' | 'j' | 'point' | 'area' | 'eigen')[]; eigen: { value: number; v: V2 }[]; point: V2 }

export const times = (m: M2, [x, y]: V2): V2 => [m[0][0] * x + m[0][1] * y, m[1][0] * x + m[1][1] * y];
export const det = (m: M2): number => m[0][0] * m[1][1] - m[0][1] * m[1][0];

/** Directions the matrix only stretches. Empty when there is no real one (a turn), or when every direction is one. */
export function eigen(m: M2): { value: number; v: V2 }[] {
  const [[a, b], [c, d]] = m;
  const half = (a + d) / 2;
  const under = half * half - det(m);
  if (under < -1e-12) return [];
  if (Math.abs(b) < 1e-12 && Math.abs(c) < 1e-12 && Math.abs(a - d) < 1e-12) return [];
  const root = Math.sqrt(Math.max(0, under));
  return [...new Set([half + root, half - root])].map((value) => {
    const raw: V2 = Math.abs(b) > 1e-12 ? [b, value - a] : Math.abs(c) > 1e-12 ? [value - d, c] : Math.abs(value - a) < 1e-9 ? [1, 0] : [0, 1];
    const size = Math.hypot(...raw);
    const sign = raw[0] < 0 || (raw[0] === 0 && raw[1] < 0) ? -1 : 1;
    return { value, v: [(sign * raw[0]) / size, (sign * raw[1]) / size] };
  });
}

/** Part of the way from "nothing moved" to the matrix: the turn and the stretch are followed separately, so a turn turns. */
export function between(m: M2, t: number): M2 {
  const mixWith = (g: M2): M2 => [[1 - t + t * g[0][0], t * g[0][1]], [t * g[1][0], 1 - t + t * g[1][1]]];
  if (det(m) <= 0) return mixWith(m);
  const angle = Math.atan2(m[1][0] - m[0][1], m[0][0] + m[1][1]);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const s = mixWith([[cos * m[0][0] + sin * m[1][0], cos * m[0][1] + sin * m[1][1]], [-sin * m[0][0] + cos * m[1][0], -sin * m[0][1] + cos * m[1][1]]]);
  const [c, k] = [Math.cos(angle * t), Math.sin(angle * t)];
  return [[c * s[0][0] - k * s[1][0], c * s[0][1] - k * s[1][1]], [k * s[0][0] + c * s[1][0], k * s[0][1] + c * s[1][1]]];
}

const pair = ([x, y]: V2) => `(${short(x)}, ${short(y)})`;

export function matrix(target: M2): Frame<MatrixState>[] {
  const point: V2 = [2, 1];
  const eig = eigen(target);
  const unit: M2 = [[1, 0], [0, 1]];
  const s = (m: M2, show: MatrixState['show']): MatrixState => ({ m, target, show, eigen: eig, point });
  const [i, j]: [V2, V2] = [[target[0][0], target[1][0]], [target[0][1], target[1][1]]];
  const frames: Frame<MatrixState>[] = [{ say: { key: 'mat_start' }, facts: [['i', '(1, 0)'], ['j', '(0, 1)']], state: s(unit, ['i', 'j']) }];
  for (let k = 1; k < 12; k += 1) frames.push({ say: { key: 'mat_move' }, tween: true, state: s(between(target, k / 12), ['i', 'j']) });
  frames.push({ say: { key: 'mat_i', values: { p: pair(i) } }, facts: [['i', pair(i)]], state: s(target, ['i']) });
  frames.push({ say: { key: 'mat_j', values: { p: pair(j) } }, facts: [['j', pair(j)]], state: s(target, ['j']) });
  const p = times(target, point);
  frames.push({ say: { key: 'mat_point', values: { p: pair(point), q: pair(p) } }, lv: FROM_MODERATE, facts: [['point', `${pair(point)} → ${pair(p)}`]],
    work: `${point[0]} × ${pair(i)} + ${point[1]} × ${pair(j)} = ${pair(p)}`, state: s(target, ['i', 'j', 'point']) });
  const d = det(target);
  frames.push({ say: { key: Math.abs(d) < 1e-9 ? 'mat_flat' : d < 0 ? 'mat_turned_over' : 'mat_area', values: { d: short(Math.abs(d)) } }, facts: [['area', short(d)]],
    work: `${target[0][0]} × ${target[1][1]} - ${target[0][1]} × ${target[1][0]} = ${short(d)}`, state: s(target, ['area']) });
  if (eig.length) frames.push({ say: { key: 'mat_eigen', values: { list: eig.map((e) => `${pair(e.v)} × ${short(e.value)}`).join(', ') } }, lv: FROM_DIFFICULT,
    facts: [['eigen', eig.map((e) => short(e.value)).join(', ')]], state: s(target, ['eigen']) });
  else frames.push({ say: { key: 'mat_no_eigen' }, lv: FROM_DIFFICULT, state: s(target, ['i', 'j']) });
  return frames;
}
