/** A small neural network of ours: it learns here in the browser, from real flowers, the same way every time. */
import { DATA, scale } from './data';
import { EASY, FROM_DIFFICULT, FROM_MODERATE, rng, short, type Frame } from './frames';

export interface Layer { w: number[][]; b: number[]; act: 'tanh' | 'linear' | 'softmax' }  // w[neuron][input]
export interface Net { layers: Layer[] }
export interface Pass { z: number[][]; a: number[][] }  // a[0] is the input

export function activate(z: number[], act: Layer['act']): number[] {
  if (act === 'tanh') return z.map(Math.tanh);
  if (act === 'linear') return [...z];
  const top = Math.max(...z);
  const e = z.map((v) => Math.exp(v - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

export function forward(net: Net, x: number[]): Pass {
  const pass: Pass = { z: [], a: [x] };
  for (const l of net.layers) {
    const input = pass.a[pass.a.length - 1];
    const z = l.w.map((row, i) => row.reduce((s, w, j) => s + w * input[j], l.b[i]));
    pass.z.push(z);
    pass.a.push(activate(z, l.act));
  }
  return pass;
}

/** Error of one answer: cross entropy for softmax, mean of the squares otherwise. */
export function loss(net: Net, x: number[], y: number[]): number {
  const out = forward(net, x).a[net.layers.length];
  return net.layers[net.layers.length - 1].act === 'softmax'
    ? -y.reduce((s, t, i) => s + (t ? t * Math.log(Math.max(out[i], 1e-12)) : 0), 0)
    : out.reduce((s, o, i) => s + (o - y[i]) ** 2, 0) / out.length;
}

/** Slope of the error for every weight and bias, by the chain rule from the last layer back. */
export function backward(net: Net, x: number[], y: number[]): { w: number[][][]; b: number[][] } {
  const { a } = forward(net, x);
  const last = net.layers.length - 1;
  const grad = { w: [] as number[][][], b: [] as number[][] };
  let delta = net.layers[last].act === 'softmax' ? a[last + 1].map((o, i) => o - y[i]) : a[last + 1].map((o, i) => (2 * (o - y[i])) / y.length);
  for (let k = last; k >= 0; k -= 1) {
    if (k < last) {
      const next = net.layers[k + 1];
      const above = delta;
      delta = a[k + 1].map((v, i) => next.w.reduce((s, row, n) => s + row[i] * above[n], 0) * (net.layers[k].act === 'tanh' ? 1 - v * v : 1));
    }
    const now = delta;
    grad.w[k] = now.map((d) => a[k].map((v) => d * v));
    grad.b[k] = [...now];
  }
  return grad;
}

export interface Trained { net: Net; curve: { epoch: number; train: number; valid: number }[]; rate: number }
interface Rows { x: number[][]; y: number[][] }

/** Learning with Adam over all training rows each round; the weights with the lowest validation error are kept. */
export function train(sizes: number[], last: 'softmax' | 'linear', data: Rows, valid: Rows, { epochs = 200, rate = 0.03, seed = 3 } = {}): Trained {
  const draw = rng(seed);
  const net: Net = {
    layers: sizes.slice(1).map((n, i) => ({
      w: Array.from({ length: n }, () => Array.from({ length: sizes[i] }, () => (draw() * 2 - 1) * Math.sqrt(2 / sizes[i]))),
      b: new Array<number>(n).fill(0), act: i === sizes.length - 2 ? last : 'tanh',
    })),
  };
  const copy = (): Net => ({ layers: net.layers.map((l) => ({ ...l, w: l.w.map((r) => [...r]), b: [...l.b] })) });
  const zero = () => net.layers.map((l) => ({ w: l.w.map((r) => r.map(() => 0)), b: l.b.map(() => 0) }));
  const [m, v] = [zero(), zero()];
  const average = (d: Rows) => d.x.reduce((s, r, i) => s + loss(net, r, d.y[i]), 0) / d.x.length;
  const curve = [{ epoch: 0, train: average(data), valid: average(valid) }];
  let best = { valid: curve[0].valid, net: copy() };
  for (let t = 1; t <= epochs; t += 1) {
    const g = zero();
    data.x.forEach((row, r) => {
      const one = backward(net, row, data.y[r]);
      one.w.forEach((lw, k) => lw.forEach((rw, i) => {
        rw.forEach((d, j) => { g[k].w[i][j] += d / data.x.length; });
        g[k].b[i] += one.b[k][i] / data.x.length;
      }));
    });
    const step = (grad: number, mm: number, vv: number): [number, number, number] => {
      const [m1, v1] = [0.9 * mm + 0.1 * grad, 0.999 * vv + 0.001 * grad * grad];
      return [m1, v1, (rate * (m1 / (1 - 0.9 ** t))) / (Math.sqrt(v1 / (1 - 0.999 ** t)) + 1e-8)];
    };
    net.layers.forEach((l, k) => l.w.forEach((row, i) => {
      row.forEach((_, j) => {
        const [a, b, s] = step(g[k].w[i][j], m[k].w[i][j], v[k].w[i][j]);
        m[k].w[i][j] = a;
        v[k].w[i][j] = b;
        row[j] -= s;
      });
      const [a, b, s] = step(g[k].b[i], m[k].b[i], v[k].b[i]);
      m[k].b[i] = a;
      v[k].b[i] = b;
      l.b[i] -= s;
    }));
    const now = { epoch: t, train: average(data), valid: average(valid) };
    curve.push(now);
    if (now.valid < best.valid) best = { valid: now.valid, net: copy() };
  }
  return { net: best.net, curve, rate };
}

/** 120 flowers to learn from and 30 it never sees: every fifth flower of each kind is kept back. */
export function flowers() {
  const d = DATA.iris;
  const ids = d.rows.map((_, i) => i);
  const [trainIds, validIds] = [ids.filter((i) => i % 5 !== 4), ids.filter((i) => i % 5 === 4)];
  const learn = scale(trainIds.map((i) => d.rows[i]));
  return { d, learn, fit: (r: number[]) => r.map((v, j) => (v - learn.m[j]) / learn.s[j]), train: trainIds, valid: validIds };
}
const hot = (c: number) => [0, 1, 2].map((i) => (i === c ? 1 : 0));

let classifier: Trained | null = null;
export function irisNet(): Trained {
  if (classifier) return classifier;
  const f = flowers();
  const get = (ids: number[]): Rows => ({ x: ids.map((i) => f.fit(f.d.rows[i])), y: ids.map((i) => hot(f.d.target[i])) });
  classifier = train([4, 4, 3], 'softmax', get(f.train), get(f.valid), { epochs: 200, rate: 0.03 });
  return classifier;
}
let coder: Trained | null = null;
export function irisCoder(): Trained {
  if (coder) return coder;
  const f = flowers();
  const get = (ids: number[]): Rows => { const x = ids.map((i) => f.fit(f.d.rows[i])); return { x, y: x }; };
  coder = train([4, 2, 4], 'linear', get(f.train), get(f.valid), { epochs: 300, rate: 0.03 });
  return coder;
}

export interface NetState {
  kind: 'net' | 'curve' | 'compare' | 'map';
  net: Net; pass: Pass; shown: number[];           // how many neurons of each layer are worked out
  focus: [number, number] | null;                  // layer (1 = first hidden), neuron
  inputs: string[]; outputs: string[]; back: boolean;
  curve: Trained['curve'];
  pairs?: { feature: string; was: number; now: number }[];
  codes?: { points: [number, number][]; target: number[]; classes: string[]; here: [number, number] };
}

const sign = (v: number) => (v < 0 ? `(${short(v)})` : short(v));
const sum = (row: number[], input: number[], b: number) => `${row.map((w, j) => `${sign(w)} × ${sign(input[j])}`).join(' + ')} + ${sign(b)}`;
const lowest = (curve: Trained['curve']) => Math.min(...curve.map((c) => c.valid));

export function network(kind: number): Frame<NetState>[] {
  const f = flowers();
  const { net, curve, rate } = irisNet();
  const row = f.valid.find((i) => f.d.target[i] === kind)!;
  const pass = forward(net, f.fit(f.d.rows[row]));
  const sizes = pass.a.map((a) => a.length);
  const answer = (out: number[]) => out.indexOf(Math.max(...out));
  const right = f.valid.filter((i) => answer(forward(net, f.fit(f.d.rows[i])).a[2]) === f.d.target[i]).length;
  const s = (shown: number[], more: Partial<NetState> = {}): NetState => ({ kind: 'net', net, pass, shown, focus: null, inputs: f.d.features, outputs: f.d.classes, back: false, curve, ...more });
  const frames: Frame<NetState>[] = [
    { say: { key: 'net_learn', values: { n: f.train.length, e: curve.length - 1, right, all: f.valid.length } }, facts: [['error_first', short(curve[0].valid, 3)], ['error_last', short(lowest(curve), 3)]], state: s([0, 0, 0], { kind: 'curve' }) },
    { say: { key: 'net_input' }, facts: [['input', pass.a[0].map((v) => short(v)).join(', ')]], work: 'z = (x - μ) / σ', state: s([sizes[0], 0, 0]) },
  ];
  for (let i = 0; i < sizes[1]; i += 1) {
    const l = net.layers[0];
    frames.push({ say: { key: 'net_hidden', values: { i: i + 1, z: short(pass.z[0][i]), a: short(pass.a[1][i]) } }, lv: FROM_MODERATE, facts: [['output', short(pass.a[1][i])]],
      work: `tanh(${sum(l.w[i], pass.a[0], l.b[i])}) = tanh(${short(pass.z[0][i])}) = ${short(pass.a[1][i])}`, state: s([sizes[0], i + 1, 0], { focus: [1, i] }) });
  }
  frames.push({ say: { key: 'net_layer' }, lv: EASY, facts: [['output', pass.a[1].map((v) => short(v)).join(', ')]], state: s([sizes[0], sizes[1], 0]) });
  for (let i = 0; i < sizes[2]; i += 1) {
    const l = net.layers[1];
    frames.push({ say: { key: 'net_score', values: { name: f.d.classes[i], z: short(pass.z[1][i]) } }, lv: FROM_DIFFICULT, facts: [['score', short(pass.z[1][i])]],
      work: `${sum(l.w[i], pass.a[1], l.b[i])} = ${short(pass.z[1][i])}`, state: s([sizes[0], sizes[1], i + 1], { focus: [2, i] }) });
  }
  const out = pass.a[2];
  frames.push({ say: { key: 'net_softmax' }, facts: [['output', out.map((v, i) => `${f.d.classes[i]} ${short(v * 100, 1)}%`).join(', ')]],
    work: `e^{${short(pass.z[1][0])}} / (${pass.z[1].map((z) => `e^{${short(z)}}`).join(' + ')}) = ${short(out[0], 4)}`, state: s(sizes) });
  const [said, truth] = [answer(out), f.d.target[row]];
  frames.push({ say: { key: said === truth ? 'net_right' : 'net_wrong', values: { name: f.d.classes[said], p: short(out[said] * 100, 1), truth: f.d.classes[truth] } }, state: s(sizes, { focus: [2, said] }) });
  const g = backward(net, pass.a[0], hot(truth));
  const slopes = g.b[1].map((v) => short(v, 4)).join(', ');
  const [w, dw] = [net.layers[1].w[truth][0], g.w[1][truth][0]];
  frames.push({ say: { key: 'net_back' }, lv: FROM_DIFFICULT, facts: [['error_out', slopes]], work: `p - y = (${slopes})`, state: s(sizes, { back: true }) });
  frames.push({ say: { key: 'net_update', values: { rate } }, lv: FROM_DIFFICULT, work: `${short(w, 4)} - ${rate} × (${short(dw, 4)}) = ${short(w - rate * dw, 4)}`, state: s(sizes, { back: true, focus: [2, truth] }) });
  return frames;
}

/** Error of always answering the average flower: what the autoencoder has to beat. */
export function plainError(): number {
  const f = flowers();
  return f.valid.reduce((t, i) => t + f.fit(f.d.rows[i]).reduce((a, v) => a + v * v, 0) / f.d.features.length, 0) / f.valid.length;
}

export function autoencoder(kind: number): Frame<NetState>[] {
  const f = flowers();
  const { net, curve } = irisCoder();
  const row = f.valid.find((i) => f.d.target[i] === kind)!;
  const pass = forward(net, f.fit(f.d.rows[row]));
  const s = (shown: number[], more: Partial<NetState> = {}): NetState => ({ kind: 'net', net, pass, shown, focus: null, inputs: f.d.features, outputs: f.d.features, back: false, curve, ...more });
  const frames: Frame<NetState>[] = [
    { say: { key: 'ae_learn', values: { n: f.train.length, e: curve.length - 1 } }, facts: [['error_last', short(lowest(curve), 3)], ['error_plain', short(plainError(), 3)]], state: s([0, 0, 0], { kind: 'curve' }) },
    { say: { key: 'ae_input' }, facts: [['input', pass.a[0].map((v) => short(v)).join(', ')]], state: s([4, 0, 0]) },
  ];
  for (let i = 0; i < 2; i += 1) {
    frames.push({ say: { key: 'ae_code', values: { i: i + 1, a: short(pass.a[1][i]) } }, lv: FROM_MODERATE, facts: [['code', short(pass.a[1][i])]],
      work: `tanh(${sum(net.layers[0].w[i], pass.a[0], net.layers[0].b[i])}) = ${short(pass.a[1][i])}`, state: s([4, i + 1, 0], { focus: [1, i] }) });
  }
  frames.push({ say: { key: 'ae_squeezed', values: { a: short(pass.a[1][0]), b: short(pass.a[1][1]) } }, facts: [['code', pass.a[1].map((v) => short(v)).join(', ')]], state: s([4, 2, 0]) });
  for (let i = 0; i < 4; i += 1) {
    frames.push({ say: { key: 'ae_out', values: { i: i + 1, a: short(pass.a[2][i]) } }, lv: FROM_DIFFICULT, facts: [['output', short(pass.a[2][i])]],
      work: `${sum(net.layers[1].w[i], pass.a[1], net.layers[1].b[i])} = ${short(pass.a[2][i])}`, state: s([4, 2, i + 1], { focus: [2, i] }) });
  }
  const pairs = f.d.features.map((feature, j) => ({ feature, was: f.d.rows[row][j], now: pass.a[2][j] * f.learn.s[j] + f.learn.m[j] }));
  frames.push({ say: { key: 'ae_compare' }, facts: [['was', pairs.map((p) => short(p.was, 1)).join(', ')], ['now', pairs.map((p) => short(p.now, 1)).join(', ')]], state: s([4, 2, 4], { kind: 'compare', pairs }) });
  const codes = f.d.rows.map((r) => forward(net, f.fit(r)).a[1] as [number, number]);
  frames.push({ say: { key: 'ae_map', values: { n: codes.length } }, state: s([4, 2, 4], { kind: 'map', codes: { points: codes, target: f.d.target, classes: f.d.classes, here: pass.a[1] as [number, number] } }) });
  return frames;
}
