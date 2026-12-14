/** The forward pass of a small convolutional network, worked out here from the weights the server sends (never by the server). */
import { FROM_DIFFICULT, FROM_MODERATE, short, type Frame } from './frames';

export type CnnLayer =
  | { type: 'conv'; in: number; out: number; size: number; w: number[]; b: number[] }  // w[out][in][row][column], flat
  | { type: 'relu' } | { type: 'pool'; size: number } | { type: 'flatten' }
  | { type: 'dense'; in: number; out: number; w: number[]; b: number[] };              // w[out][in], flat
export interface CnnModel { format: 1; height: number; width: number; mean: number; std: number; classes: string[]; layers: CnnLayer[] }
export interface Maps { c: number; h: number; w: number; v: Float64Array }             // channel, row, column
export interface Digit { pixels: number[]; label: number; index: number }

export class ModelError extends Error {}
const must = (ok: boolean, what: string) => { if (!ok) throw new ModelError(what); };

/** Each filter slides over the maps: multiply, add up, add the bias. No padding, one step at a time. */
export function conv(x: Maps, l: Extract<CnnLayer, { type: 'conv' }>): Maps {
  must(l.in === x.c && l.w.length === l.out * l.in * l.size * l.size && l.b.length === l.out, 'conv');
  const [h, w] = [x.h - l.size + 1, x.w - l.size + 1];
  must(h > 0 && w > 0, 'conv size');
  const out = new Float64Array(l.out * h * w);
  for (let o = 0; o < l.out; o += 1) {
    for (let r = 0; r < h; r += 1) {
      for (let c = 0; c < w; c += 1) {
        let s = l.b[o];
        for (let i = 0; i < l.in; i += 1) {
          for (let a = 0; a < l.size; a += 1) {
            for (let b = 0; b < l.size; b += 1) s += l.w[((o * l.in + i) * l.size + a) * l.size + b] * x.v[(i * x.h + r + a) * x.w + c + b];
          }
        }
        out[(o * h + r) * w + c] = s;
      }
    }
  }
  return { c: l.out, h, w, v: out };
}

export const relu = (x: Maps): Maps => ({ ...x, v: x.v.map((v) => Math.max(0, v)) });

/** The largest value of each square; a row or column that does not fill a square is left out (as in PyTorch). */
export function pool(x: Maps, size: number): Maps {
  const [h, w] = [Math.floor(x.h / size), Math.floor(x.w / size)];
  must(h > 0 && w > 0, 'pool size');
  const out = new Float64Array(x.c * h * w);
  for (let k = 0; k < x.c; k += 1) {
    for (let r = 0; r < h; r += 1) {
      for (let c = 0; c < w; c += 1) {
        let top = -Infinity;
        for (let a = 0; a < size; a += 1) for (let b = 0; b < size; b += 1) top = Math.max(top, x.v[(k * x.h + r * size + a) * x.w + c * size + b]);
        out[(k * h + r) * w + c] = top;
      }
    }
  }
  return { c: x.c, h, w, v: out };
}

export function dense(x: Maps, l: Extract<CnnLayer, { type: 'dense' }>): Maps {
  must(l.in === x.v.length && l.w.length === l.in * l.out && l.b.length === l.out, 'dense');
  const out = new Float64Array(l.out);
  for (let o = 0; o < l.out; o += 1) {
    let s = l.b[o];
    for (let i = 0; i < l.in; i += 1) s += l.w[o * l.in + i] * x.v[i];
    out[o] = s;
  }
  return { c: 1, h: 1, w: l.out, v: out };
}

export function softmax(x: Float64Array): number[] {
  const top = Math.max(...x);
  const e = Array.from(x, (v) => Math.exp(v - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

/** Every stage of the pipeline for one picture (pixels 0 to 255). stages[0] is the scaled picture, then one per layer. */
export function runCnn(model: CnnModel, pixels: number[]): { stages: Maps[]; probs: number[] } {
  must(model.format === 1 && pixels.length === model.height * model.width, 'picture');
  let x: Maps = { c: 1, h: model.height, w: model.width, v: Float64Array.from(pixels, (p) => (p / 255 - model.mean) / model.std) };
  const stages = [x];
  for (const l of model.layers) {
    if (l.type === 'conv') x = conv(x, l);
    else if (l.type === 'relu') x = relu(x);
    else if (l.type === 'pool') x = pool(x, l.size);
    else if (l.type === 'dense') x = dense(x, l);
    else x = { c: 1, h: 1, w: x.v.length, v: x.v };
    stages.push(x);
  }
  must(x.w === model.classes.length && x.h === 1 && x.c === 1, 'classes');
  return { stages, probs: softmax(x.v) };
}

export interface Window { r: number; c: number; size: number; values: number[]; kernel: number[]; result: number }
export interface CnnState {
  model: CnnModel; digit: Digit; stages: Maps[]; probs: number[];
  at: number;                       // the stage on show
  layer: CnnLayer['type'] | 'input' | 'answer';
  map: number;                      // the map looked at closely
  window: Window | null;
}

/** Where one map is strongest: the place the close-up shows. */
export function strongest(m: Maps, map: number): [number, number] {
  const from = map * m.h * m.w;
  let best = 0;
  for (let i = 1; i < m.h * m.w; i += 1) if (m.v[from + i] > m.v[from + best]) best = i;
  return [Math.floor(best / m.w), best % m.w];
}

const sign = (v: number) => (v < 0 ? `(${short(v)})` : short(v));

export function cnnFrames(model: CnnModel, digit: Digit): Frame<CnnState>[] {
  const { stages, probs } = runCnn(model, digit.pixels);
  const base = { model, digit, stages, probs, map: 0, window: null };
  const frames: Frame<CnnState>[] = [{ say: { key: 'cnn_input', values: { h: model.height, w: model.width } }, facts: [['size', `${model.height} × ${model.width}`]], state: { ...base, at: 0, layer: 'input' } }];
  let convs = 0;
  model.layers.forEach((l, i) => {
    const [x, y] = [stages[i], stages[i + 1]];
    const size = `${y.c} × ${y.h} × ${y.w}`;
    const first = convs <= 1;
    if (l.type === 'conv') {
      convs += 1;
      const area = y.h * y.w;
      const peaks = Array.from({ length: y.c }, (_, k) => Math.max(...y.v.subarray(k * area, (k + 1) * area)));
      const map = peaks.indexOf(Math.max(...peaks)); // the filter with the strongest answer is shown close up
      if (convs === 1) {
        const [r, c] = strongest(y, map);
        const cells = Array.from({ length: l.size * l.size }, (_, n) => n);
        const values = cells.map((n) => x.v[(r + Math.floor(n / l.size)) * x.w + c + (n % l.size)]);
        const kernel = cells.map((n) => l.w[map * l.in * l.size * l.size + n]);
        const result = y.v[(map * y.h + r) * y.w + c];
        frames.push({ say: { key: 'cnn_window', values: { s: l.size, v: short(result) } }, lv: FROM_MODERATE, facts: [['result', short(result)]],
          work: `${values.map((v, n) => `${sign(v)} × ${sign(kernel[n])}`).join(' + ')} + ${sign(l.b[map])} = ${short(result)}`,
          state: { ...base, at: i, layer: 'conv', map, window: { r, c, size: l.size, values, kernel, result } } });
      }
      frames.push({ say: { key: convs === 1 ? 'cnn_maps' : 'cnn_maps_2', values: { n: l.out } }, facts: [['size', size]], state: { ...base, at: i + 1, layer: 'conv', map } });
    } else if (l.type === 'relu') {
      frames.push({ say: { key: 'cnn_relu' }, lv: first ? FROM_MODERATE : FROM_DIFFICULT, facts: [['size', size]], work: 'max(0, x)', state: { ...base, at: i + 1, layer: 'relu' } });
    } else if (l.type === 'pool') {
      frames.push({ say: { key: 'cnn_pool', values: { s: l.size, h: y.h, w: y.w } }, lv: first ? undefined : FROM_MODERATE, facts: [['size', size]], state: { ...base, at: i + 1, layer: 'pool' } });
    } else if (l.type === 'flatten') {
      frames.push({ say: { key: 'cnn_flat', values: { n: y.w } }, lv: FROM_MODERATE, facts: [['size', String(y.w)]], work: `${x.c} × ${x.h} × ${x.w} = ${y.w}`, state: { ...base, at: i + 1, layer: 'flatten' } });
    } else {
      frames.push({ say: { key: 'cnn_dense', values: { n: y.w } }, lv: FROM_MODERATE, facts: [['score', Array.from(y.v, (v, k) => `${model.classes[k] ?? k}: ${short(v, 1)}`).join(', ')]], state: { ...base, at: i + 1, layer: 'dense' } });
    }
  });
  const said = probs.indexOf(Math.max(...probs));
  frames.push({ say: { key: said === digit.label ? 'cnn_right' : 'cnn_wrong', values: { d: model.classes[said], p: short(probs[said] * 100, 1), truth: model.classes[digit.label] } },
    facts: [['share', probs.map((p, k) => `${model.classes[k]}: ${short(p * 100, 1)}%`).join(', ')]], state: { ...base, at: stages.length - 1, layer: 'answer' } });
  return frames;
}
