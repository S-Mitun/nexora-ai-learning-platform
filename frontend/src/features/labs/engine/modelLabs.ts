/** The labs made of formulas (17R): physics, chemistry, maths and engineering. The formulas are written in our maths
 *  language, so the working shown to the student is the calculation itself. */
import { evaluate, num, parse, tryEvaluate, type Values } from './expr';
import type { ChainStep, Graph, ModelLab } from './model';
import { intBetween, rng } from './rng';
import { exactPH, flight, pendulumPeriod, simulateBinomial, swing } from './science';

const line = (a: number, b: number, f: (x: number) => number | null, n = 160): [number, number | null][] =>
  Array.from({ length: n + 1 }, (_, i) => { const x = a + ((b - a) * i) / n; return [x, f(x)]; });

const projectile: ModelLab = {
  id: 'projectile', discipline: 'physics',
  params: [
    { key: 'u', what: 'speed', unit: 'm/s', min: 1, max: 60, step: 1, default: 20 },
    { key: 'a', what: 'angle', unit: '°', min: 5, max: 85, step: 1, default: 45 },
    { key: 'g', what: 'gravity', unit: 'm/s^{2}', min: 1.6, max: 25, step: 0.1, default: 9.8, from: 'moderate' },
    { key: 'h', what: 'launch_height', unit: 'm', min: 0, max: 50, step: 1, default: 0, from: 'difficult' },
    { key: 'k', what: 'drag', unit: '1/m', min: 0, max: 0.05, step: 0.001, default: 0, from: 'advanced', steady: true },
  ],
  chain: () => [
    { key: 'vx', what: 'speed_across', unit: 'm/s', expr: 'u*cos(rad(a))' },
    { key: 'vy', what: 'speed_up', unit: 'm/s', expr: 'u*sin(rad(a))' },
    { key: 'H', what: 'max_height', unit: 'm', expr: 'h + vy^2/(2*g)' },
    { key: 'T', what: 'flight_time', unit: 's', expr: '(vy + sqrt(vy^2 + 2*g*h))/g' },
    { key: 'R', what: 'range', unit: 'm', expr: 'vx*T' },
  ],
  ask: { easy: ['vx', 'vy', 'H'], moderate: ['H', 'T', 'R'], difficult: ['T', 'R'], advanced: ['R', 'H'] },
  extra: (v) => (v.k > 0 ? [{ what: 'range_drag', unit: 'm', value: flight(v.u, v.a, v.h, v.g, v.k).range }] : []),
  graph: (v) => ({
    x: { what: 'distance', unit: 'm' }, y: { what: 'height', unit: 'm' }, floor: 0,
    series: [
      { what: 'path', points: line(0, v.T, (t) => t, 80).map(([t]) => [v.vx * t, Math.max(0, v.h + v.vy * t - (v.g * t * t) / 2)]) },
      ...(v.k > 0 ? [{ what: 'path_drag', dashed: true, points: flight(v.u, v.a, v.h, v.g, v.k).path }] : []),
    ],
    marks: [{ x: (v.vx * v.vy) / v.g, y: v.H, what: 'max_height' }],
  }),
};

const pendulum: ModelLab = {
  id: 'pendulum', discipline: 'physics',
  params: [
    { key: 'L', what: 'length', unit: 'm', min: 0.1, max: 3, step: 0.05, default: 1 },
    { key: 'g', what: 'gravity', unit: 'm/s^{2}', min: 1.6, max: 25, step: 0.1, default: 9.8 },
    { key: 'A', what: 'swing_angle', unit: '°', min: 2, max: 120, step: 1, default: 10, from: 'moderate' },
    { key: 'c', what: 'damping', unit: '1/s', min: 0, max: 1, step: 0.05, default: 0, from: 'advanced', steady: true },
  ],
  chain: () => [
    { key: 'T', what: 'period', unit: 's', expr: '2*pi*sqrt(L/g)' },
    { key: 'f', what: 'frequency', unit: 'Hz', expr: '1/T' },
    { key: 'T2', what: 'period_corrected', unit: 's', expr: 'T*(1 + (A*pi/180)^2/16)', from: 'difficult' },
  ],
  ask: { easy: ['T'], moderate: ['T', 'f'], difficult: ['T2', 'f'], advanced: ['T2'] },
  extra: (v, level) => (level === 'easy' ? [] : [
    { what: 'period_exact', unit: 's', value: pendulumPeriod(v.L, v.g, v.A) },
    { what: 'formula_error', unit: '%', value: (1 - v.T / pendulumPeriod(v.L, v.g, v.A)) * 100 },
  ]),
  graph: (v, level) => ({
    x: { what: 'time', unit: 's' }, y: { what: 'angle', unit: '°' },
    series: [
      { what: 'swing_real', points: swing(v.L, v.g, v.A, v.c, 4 * v.T) },
      ...(level === 'easy' ? [] : [{ what: 'swing_simple', dashed: true, points: line(0, 4 * v.T, (t) => v.A * Math.cos((2 * Math.PI * t) / v.T)) }]),
    ],
  }),
};

const lens: ModelLab = {
  id: 'lens', discipline: 'physics',
  params: [
    { key: 's', what: 'lens_type', min: -1, max: 1, step: 2, default: 1, from: 'moderate', options: [{ value: 1, what: 'convex' }, { value: -1, what: 'concave' }] },
    { key: 'p', what: 'focal_size', unit: 'cm', min: 5, max: 40, step: 1, default: 15 },
    { key: 'd', what: 'object_distance', unit: 'cm', min: 5, max: 100, step: 1, default: 40 },
    { key: 'h', what: 'object_height', unit: 'cm', min: 1, max: 10, step: 0.5, default: 4, from: 'moderate' },
  ],
  chain: (v) => [
    { key: 'f', what: 'focal_length', unit: 'cm', expr: v.s > 0 ? 'p' : '-p' },
    { key: 'u', what: 'object_signed', unit: 'cm', expr: '-d' },
    { key: 'v', what: 'image_distance', unit: 'cm', expr: '1/(1/f + 1/u)' },
    { key: 'm', what: 'magnification', expr: 'v/u' },
    { key: 'hi', what: 'image_height', unit: 'cm', expr: 'm*h', from: 'moderate' },
    { key: 'P', what: 'power', unit: 'D', expr: '100/f', from: 'difficult' },
  ],
  refuse: (v) => (v.s > 0 && v.p === v.d ? 'parallel' : null),
  ask: { easy: ['v'], moderate: ['v', 'm'], difficult: ['hi', 'm'], advanced: ['hi', 'P'] },
  graph: (v) => ({
    x: { what: 'object_distance', unit: 'cm' }, y: { what: 'image_distance', unit: 'cm' }, yRange: [-120, 120],
    series: [{ what: 'image_distance', points: line(1, 100, (d) => { const x = 1 / (v.s * v.p) - 1 / d; return Math.abs(x) < 1 / 400 ? null : 1 / x; }, 198) }],
    marks: Math.abs(v.v) <= 118 ? [{ x: v.d, y: v.v, what: 'now' }] : [],
  }),
};

const circuit: ModelLab = {
  id: 'circuit', discipline: 'physics',
  params: [
    { key: 'w', what: 'connection', min: 0, max: 1, step: 1, default: 1, options: [{ value: 1, what: 'series' }, { value: 0, what: 'parallel' }] },
    { key: 'V', what: 'voltage', unit: 'V', min: 1, max: 24, step: 0.5, default: 12 },
    { key: 'R1', what: 'resistor_1', unit: 'Ω', min: 1, max: 100, step: 1, default: 20 },
    { key: 'R2', what: 'resistor_2', unit: 'Ω', min: 1, max: 100, step: 1, default: 30 },
    { key: 'R3', what: 'resistor_3', unit: 'Ω', min: 1, max: 100, step: 1, default: 10, from: 'difficult' },
    { key: 'r', what: 'inner_resistance', unit: 'Ω', min: 0, max: 5, step: 0.1, default: 0.5, from: 'advanced' },
  ],
  chain: (v, level) => {
    const three = level === 'difficult' || level === 'advanced';
    const inner = level === 'advanced';
    const pair = v.w === 1 ? 'R1 + R2' : '1/(1/R1 + 1/R2)';
    const steps: ChainStep[] = [{ key: 'Rp', what: three ? 'pair_resistance' : 'total_resistance', unit: 'Ω', expr: pair }];
    if (three) steps.push({ key: 'R', what: 'total_resistance', unit: 'Ω', expr: inner ? 'Rp + R3 + r' : 'Rp + R3' });
    steps.push({ key: 'I', what: 'current', unit: 'A', expr: three ? 'V/R' : 'V/Rp' });
    if (inner) steps.push({ key: 'Vt', what: 'terminal_voltage', unit: 'V', expr: 'V - I*r' });
    if (v.w === 1) steps.push({ key: 'V1', what: 'voltage_1', unit: 'V', expr: 'I*R1' }, { key: 'V2', what: 'voltage_2', unit: 'V', expr: 'I*R2' });
    else steps.push({ key: 'Vp', what: 'pair_voltage', unit: 'V', expr: 'I*Rp' }, { key: 'I1', what: 'current_1', unit: 'A', expr: 'Vp/R1' }, { key: 'I2', what: 'current_2', unit: 'A', expr: 'Vp/R2' });
    steps.push({ key: 'P', what: 'power_used', unit: 'W', expr: inner ? 'Vt*I' : 'V*I' });
    return steps;
  },
  ask: { easy: ['Rp', 'I'], moderate: ['I', 'V1', 'I1', 'P'], difficult: ['I', 'V2', 'I2'], advanced: ['Vt', 'P', 'I1', 'V1'] },
  graph: (v) => ({
    x: { what: 'voltage', unit: 'V' }, y: { what: 'current', unit: 'A' }, floor: 0,
    series: [{ what: 'current', points: line(0, 24, (x) => (x * v.I) / v.V, 48) }], marks: [{ x: v.V, y: v.I, what: 'now' }],
  }),
};

const ka = (v: Values) => (v.w === 1 ? 10 ** -v.pKa : null);
const titration: ModelLab = {
  id: 'titration', discipline: 'chemistry',
  params: [
    { key: 'w', what: 'acid_type', min: 0, max: 1, step: 1, default: 0, from: 'moderate', options: [{ value: 0, what: 'strong_acid' }, { value: 1, what: 'weak_acid' }] },
    { key: 'Ca', what: 'acid_conc', unit: 'mol/L', min: 0.01, max: 1, step: 0.01, default: 0.1 },
    { key: 'Va', what: 'acid_volume', unit: 'mL', min: 5, max: 50, step: 1, default: 25, steady: true },
    { key: 'Cb', what: 'base_conc', unit: 'mol/L', min: 0.01, max: 1, step: 0.01, default: 0.1 },
    { key: 'Vb', what: 'base_volume', unit: 'mL', min: 0, max: 100, step: 0.5, default: 12.5 },
    { key: 'pKa', what: 'pka', min: 2, max: 10, step: 0.05, default: 4.75, from: 'moderate' },
  ],
  chain: (v) => {
    const na = v.Ca * v.Va;
    const nb = v.Cb * v.Vb;
    const steps: ChainStep[] = [
      { key: 'na', what: 'acid_amount', unit: 'mmol', expr: 'Ca*Va' }, { key: 'nb', what: 'base_amount', unit: 'mmol', expr: 'Cb*Vb' },
      { key: 'Ve', what: 'equivalence', unit: 'mL', expr: 'na/Cb' },
    ];
    if (nb > na * (1 + 1e-9)) {
      steps.push({ key: 'OH', what: 'oh_conc', unit: 'mol/L', expr: '(nb - na)/(Va + Vb)' }, { key: 'pH', what: 'ph', expr: '14 + log10(OH)' });
    } else if (v.w !== 1) {
      if (nb < na * (1 - 1e-9)) steps.push({ key: 'Hc', what: 'h_conc', unit: 'mol/L', expr: '(na - nb)/(Va + Vb)' }, { key: 'pH', what: 'ph', expr: '-log10(Hc)' });
      else steps.push({ key: 'pH', what: 'ph', expr: '7' });
    } else if (nb < 1e-9) {
      steps.push({ key: 'Hc', what: 'h_conc', unit: 'mol/L', expr: 'sqrt(10^(-pKa)*Ca)' }, { key: 'pH', what: 'ph', expr: '-log10(Hc)' });
    } else if (nb < na * (1 - 1e-9)) {
      steps.push({ key: 'q', what: 'salt_ratio', expr: 'nb/(na - nb)' }, { key: 'pH', what: 'ph', expr: 'pKa + log10(q)' });
    } else {
      steps.push({ key: 'Cs', what: 'salt_conc', unit: 'mol/L', expr: 'na/(Va + Vb)' }, { key: 'OH', what: 'oh_conc', unit: 'mol/L', expr: 'sqrt(10^(pKa - 14)*Cs)' }, { key: 'pH', what: 'ph', expr: '14 + log10(OH)' });
    }
    return steps;
  },
  ask: { easy: ['Ve', 'na'], moderate: ['Ve', 'pH'], difficult: ['pH'], advanced: ['pH'] },
  extra: (v) => [{ what: 'ph_exact', value: exactPH(v.Ca, v.Va, v.Cb, v.Vb, ka(v)) }],
  graph: (v) => {
    const end = Math.max(Math.min(100, Math.max(2 * v.Ve, 10)), v.Vb);
    return {
      x: { what: 'base_volume', unit: 'mL' }, y: { what: 'ph' }, yRange: [0, 14],
      series: [{ what: 'ph_exact', points: line(0, end, (x) => exactPH(v.Ca, v.Va, v.Cb, x, ka(v)), 240) }],
      marks: [{ x: v.Vb, y: exactPH(v.Ca, v.Va, v.Cb, v.Vb, ka(v)), what: 'now' }],
    };
  },
};

const kinetics: ModelLab = {
  id: 'kinetics', discipline: 'chemistry',
  params: [
    { key: 'A0', what: 'start_conc', unit: 'mol/L', min: 0.1, max: 2, step: 0.1, default: 1 },
    { key: 'k', what: 'rate_constant', unit: '1/s', min: 0.005, max: 0.5, step: 0.005, default: 0.05 },
    { key: 't', what: 'time', unit: 's', min: 0, max: 100, step: 1, default: 10 },
    { key: 'Ea', what: 'activation_energy', unit: 'kJ/mol', min: 10, max: 120, step: 1, default: 50, from: 'difficult' },
    { key: 'Te', what: 'temperature', unit: 'K', min: 273, max: 353, step: 1, default: 298, from: 'difficult' },
  ],
  chain: (_v, level) => {
    const warm = level === 'difficult' || level === 'advanced';
    const k = warm ? 'kT' : 'k';
    return [
      ...(warm ? [{ key: 'kT', what: 'rate_at_temp', unit: '1/s', expr: 'k*exp(Ea*1000/8.314*(1/298 - 1/Te))' }] : []),
      { key: 'hl', what: 'half_life', unit: 's', expr: `ln(2)/${k}` },
      { key: 'At', what: 'conc_left', unit: 'mol/L', expr: `A0*exp(-${k}*t)` },
      { key: 'rt', what: 'rate_now', unit: 'mol/(L s)', expr: `${k}*At`, from: 'moderate' as const },
    ];
  },
  ask: { easy: ['hl'], moderate: ['At', 'rt', 'hl'], difficult: ['kT', 'hl'], advanced: ['At', 'rt'] },
  graph: (v) => {
    const k = v.kT ?? v.k;
    const end = Math.max(5 * v.hl, v.t);
    return {
      x: { what: 'time', unit: 's' }, y: { what: 'conc_left', unit: 'mol/L' }, floor: 0,
      series: [{ what: 'conc_left', points: line(0, end, (t) => v.A0 * Math.exp(-k * t)) }],
      marks: [{ x: v.t, y: v.At, what: 'now' }, { x: v.hl, y: v.A0 / 2, what: 'half_life' }],
    };
  },
};

const rc: ModelLab = {
  id: 'rc', discipline: 'engineering',
  params: [
    { key: 'w', what: 'switch', min: 0, max: 1, step: 1, default: 1, from: 'moderate', options: [{ value: 1, what: 'charging' }, { value: 0, what: 'discharging' }] },
    { key: 'V', what: 'voltage', unit: 'V', min: 1, max: 24, step: 0.5, default: 5 },
    { key: 'R', what: 'resistance', unit: 'kΩ', min: 0.5, max: 100, step: 0.5, default: 10 },
    { key: 'C', what: 'capacitance', unit: 'µF', min: 1, max: 500, step: 1, default: 100 },
    { key: 't', what: 'time', unit: 'ms', min: 0, max: 5000, step: 10, default: 1000 },
  ],
  chain: (v) => [
    { key: 'tau', what: 'time_constant', unit: 'ms', expr: 'R*C' },
    { key: 'Vc', what: 'capacitor_voltage', unit: 'V', expr: v.w === 1 ? 'V*(1 - exp(-t/tau))' : 'V*exp(-t/tau)' },
    { key: 'I', what: 'current', unit: 'mA', expr: 'V/R*exp(-t/tau)', from: 'moderate' },
    { key: 'E', what: 'stored_energy', unit: 'µJ', expr: 'C*Vc^2/2', from: 'difficult' },
    { key: 'fc', what: 'cutoff', unit: 'Hz', expr: '1000/(2*pi*tau)', from: 'advanced' },
  ],
  ask: { easy: ['tau'], moderate: ['tau', 'Vc'], difficult: ['Vc', 'I', 'E'], advanced: ['E', 'fc'] },
  graph: (v) => ({
    x: { what: 'time', unit: 'ms' }, y: { what: 'capacitor_voltage', unit: 'V' }, floor: 0,
    series: [{ what: 'capacitor_voltage', points: line(0, Math.max(5 * v.tau, v.t), (t) => v.V * (v.w === 1 ? 1 - Math.exp(-t / v.tau) : Math.exp(-t / v.tau))) }],
    marks: [{ x: v.t, y: v.Vc, what: 'now' }, { x: v.tau, y: v.V * (v.w === 1 ? 1 - Math.exp(-1) : Math.exp(-1)), what: 'time_constant' }],
  }),
};

/** f(x) with x swapped for another name, so the working can say f(p). */
export const inside = (text: string, name: string) => text.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (word) => (word === 'x' ? name : word));

const functions: ModelLab = {
  id: 'functions', discipline: 'maths',
  text: { what: 'base_function', default: 'x^2', presets: ['x^2', 'x^3 - 3*x', 'abs(x)', 'sqrt(x + 10)', 'sin(x)', 'exp(x/4)'] },
  params: [
    { key: 'a', what: 'stretch_up', min: -4, max: 4, step: 0.5, default: 1 },
    { key: 'h', what: 'shift_right', min: -5, max: 5, step: 0.5, default: 0 },
    { key: 'k', what: 'shift_up', min: -10, max: 10, step: 0.5, default: 0 },
    { key: 'b', what: 'squeeze', min: -3, max: 3, step: 0.5, default: 1, from: 'moderate' },
    { key: 'q', what: 'at_x', min: -6, max: 6, step: 0.5, default: 2 },
  ],
  chain: (_v, _level, text) => [
    { key: 'p', what: 'inside_value', expr: 'b*(q - h)' },
    { key: 'fp', what: 'base_value', expr: inside(text, 'p') },
    { key: 'y', what: 'new_value', expr: 'a*fp + k' },
  ],
  refuse: (v) => (v.b === 0 ? 'flat' : null),
  ask: { easy: ['y', 'p'], moderate: ['y'], difficult: ['y'], advanced: ['y'] },
  extra: (v, level, text) => {
    if (level === 'easy' || level === 'moderate') return [];
    const tree = parse(text);
    const at = (q: number) => tryEvaluate(tree, { x: v.b * (q - v.h) });
    const [l, r] = [at(v.q - 1e-4), at(v.q + 1e-4)];
    const slope = l === null || r === null ? [] : [{ what: 'slope_there', value: Number(((v.a * (r - l)) / 2e-4).toPrecision(7)) }];
    if (level === 'difficult') return slope;
    const n = 2000; // Simpson's rule between 0 and the chosen x
    let area: number | null = 0;
    for (let i = 0; i <= n && area !== null; i += 1) {
      const y = at((v.q * i) / n);
      area = y === null ? null : area + (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * (v.a * y + v.k);
    }
    return area === null ? slope : [...slope, { what: 'area_0_x', value: (area * v.q) / n / 3 }];
  },
  graph: (v, _level, text) => {
    const tree = parse(text);
    const f = (x: number) => tryEvaluate(tree, { x });
    const base = line(-10, 10, f, 240);
    const now = line(-10, 10, (x) => { const y = f(v.b * (x - v.h)); return y === null ? null : v.a * y + v.k; }, 240);
    const g: Graph = {
      x: { what: 'x' }, y: { what: 'y' }, yRange: [-15, 15],
      series: [{ what: 'new_graph', points: now }, { what: 'base_graph', points: base, dashed: true }],
    };
    if (Math.abs(v.y) <= 15) g.marks = [{ x: v.q, y: v.y, what: 'now' }];
    return g;
  },
};

const probability: ModelLab = {
  id: 'probability', discipline: 'maths',
  params: [
    { key: 'n', what: 'tries', min: 1, max: 40, step: 1, default: 10 },
    { key: 'p', what: 'chance', min: 0, max: 1, step: 0.05, default: 0.5, from: 'moderate' },
    { key: 'k', what: 'successes', min: 0, max: 40, step: 1, default: 5, steady: true },
    { key: 'N', what: 'runs', min: 10, max: 5000, step: 10, default: 200, steady: true },
    { key: 'seed', what: 'seed', min: 1, max: 9999, step: 1, default: 17, steady: true },
  ],
  tidy: (v) => ({ ...v, n: Math.round(v.n), k: Math.min(Math.round(v.k), Math.round(v.n)) }),
  draw: (v, rand) => ({ ...v, n: intBetween(2, 12, rand), k: intBetween(0, 12, rand) }),
  chain: () => [
    { key: 'W', what: 'ways', expr: 'comb(n, k)' },
    { key: 'P', what: 'probability', expr: 'W*p^k*(1 - p)^(n - k)' },
    { key: 'm', what: 'expected', expr: 'n*p', from: 'moderate' },
    { key: 'sd', what: 'spread', expr: 'sqrt(n*p*(1 - p))', from: 'difficult' },
  ],
  ask: { easy: ['W', 'P'], moderate: ['P', 'm'], difficult: ['P', 'sd'], advanced: ['P', 'sd'] },
  extra: (v) => [{ what: 'share_seen', value: simulateBinomial(v.n, v.p, v.N, rng(v.seed))[v.k] }],
  graph: (v, level) => {
    const formula = parse('comb(n, k)*p^k*(1 - p)^(n - k)');
    const counts = Array.from({ length: v.n + 1 }, (_, i) => i);
    const seen = simulateBinomial(v.n, v.p, v.N, rng(v.seed));
    const bell = level === 'advanced' && v.sd > 0
      ? [{ what: 'bell', dashed: true, color: 2, points: line(0, v.n, (x) => Math.exp(-((x - v.m) ** 2) / (2 * v.sd ** 2)) / (v.sd * Math.sqrt(2 * Math.PI))) }] : [];
    return {
      x: { what: 'successes' }, y: { what: 'probability' }, floor: 0,
      series: [
        { what: 'theory', color: 0, points: counts.map((k) => [k, evaluate(formula, { ...v, k })]) },
        { what: 'simulated', color: 1, dots: true, points: counts.map((k) => [k, seen[k]]) }, ...bell,
      ],
    };
  },
};

export const MODEL_LABS: ModelLab[] = [projectile, pendulum, lens, circuit, titration, kinetics, functions, probability, rc];
export const modelLab = (id: string) => MODEL_LABS.find((l) => l.id === id);
export const unitText = (value: number, unit?: string) => `${num(value)}${unit ? ` ${unit}` : ''}`;
