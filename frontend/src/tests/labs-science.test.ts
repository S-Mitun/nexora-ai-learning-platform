/** 17R: every engine against results that are known from physics, chemistry, maths and computer science. */
import { describe, expect, it } from 'vitest';
import { balance, ChemError, EQUATIONS, equationText, hill, MOLECULES, molarMass, readFormula, readSmiles } from '../features/labs/engine/chemistry';
import { heapBuild, heapPop, height, isHeap, searchRun, SORTS, sortRun, treeBuild, treeDelete, treeFind, treePlaces, treeWalk, type HeapFrame, type TreeFrame } from '../features/labs/engine/cs';
import { convolve, descend, fitLine, KERNELS, kmeans, logicSteps, logicValue, maxPool, pca, readLogic, relu, simplify, truthTable, type Point } from '../features/labs/engine/data';
import { calculate } from '../features/labs/engine/expr';
import { drawChange, drawQuestion, run, startValues, type ModelLab } from '../features/labs/engine/model';
import { inside, MODEL_LABS, modelLab } from '../features/labs/engine/modelLabs';
import { distinct, normal, readNumbers, rng } from '../features/labs/engine/rng';
import { exactPH, flight, pendulumPeriod, simulateBinomial, swing } from '../features/labs/engine/science';
import { LEVELS } from '../features/labs/engine/spec';
import { balanceTask, clusterTask, convTask, fitTask, logicTask, pcaSteps, searchTask, seededPoints, sortingTask, TASKS, treeTask } from '../features/labs/engine/tasks';

const at = (id: string, values: Record<string, number>, level: (typeof LEVELS)[number] = 'advanced', text?: string) =>
  run(modelLab(id) as ModelLab, level, { ...startValues(modelLab(id) as ModelLab), ...values }, text);

describe('physics', () => {
  it('projectile: range is v² sin(2a)/g, largest at 45°, and drag shortens it', () => {
    for (const [u, a] of [[20, 45], [35, 20], [12, 70]]) {
      const { env } = at('projectile', { u, a });
      expect(env.R).toBeCloseTo((u ** 2 * Math.sin((2 * a * Math.PI) / 180)) / 9.8, 9);
      expect(env.H).toBeCloseTo((u * Math.sin((a * Math.PI) / 180)) ** 2 / 19.6, 9);
      expect(flight(u, a, 0, 9.8, 0).range).toBeCloseTo(env.R, 2); // the step by step engine agrees without drag
      expect(flight(u, a, 0, 9.8, 0.01).range).toBeLessThan(env.R);
    }
    const ranges = [30, 40, 45, 50, 60].map((a) => at('projectile', { a }).env.R);
    expect(Math.max(...ranges)).toBe(ranges[2]);
    expect(ranges[0]).toBeCloseTo(ranges[4], 9); // 30° and 60° land in the same place
    const high = at('projectile', { u: 10, a: 30, h: 15 }).env; // from a 15 m roof: y(T) = 0
    expect(15 + high.vy * high.T - 4.9 * high.T ** 2).toBeCloseTo(0, 9);
  });

  it('pendulum: 2π√(L/g) for small swings, the exact period for large ones', () => {
    expect(at('pendulum', { L: 1, g: 9.8 }).env.T).toBeCloseTo(2.00709, 5);
    expect(pendulumPeriod(1, 9.8, 1)).toBeCloseTo(2.00709, 3);
    expect(pendulumPeriod(1, 9.8, 90) / 2.0070899).toBeCloseTo(1.18034, 5); // 2K(sin 45°)/π
    const path = swing(1, 9.8, 90, 0, pendulumPeriod(1, 9.8, 90));
    expect(path[path.length - 1][1]).toBeCloseTo(90, 3); // back where it started after one exact period
    expect(Math.abs(swing(1, 9.8, 30, 0.5, 20).at(-1)![1])).toBeLessThan(1);
    const four = at('pendulum', { L: 2 }).env.T / at('pendulum', { L: 0.5 }).env.T;
    expect(four).toBeCloseTo(2, 12);
  });

  it('lens: thin lens equation, sign of the image, and no image at the focus', () => {
    const real = at('lens', { p: 15, d: 30 }).env; // object at 2f: image at 2f, same size, upside down
    expect([real.v, real.m]).toEqual([expect.closeTo(30, 9), expect.closeTo(-1, 9)]);
    const glass = at('lens', { p: 15, d: 10 }).env; // inside the focus: upright and larger
    expect(glass.v).toBeCloseTo(-30, 9);
    expect(glass.m).toBeCloseTo(3, 9);
    const concave = at('lens', { s: -1, p: 15, d: 30 }).env;
    expect(concave.v).toBeCloseTo(-10, 9);
    expect(concave.P).toBeCloseTo(-100 / 15, 9);
    expect(at('lens', { p: 20, d: 20 }).refused).toBe('parallel');
  });

  it('circuits: Ohm, series, parallel and inner resistance', () => {
    const s = at('circuit', { w: 1, V: 12, R1: 20, R2: 30 }, 'easy').env;
    expect([s.Rp, s.I, s.V1 + s.V2, s.P]).toEqual([50, 0.24, expect.closeTo(12, 12), expect.closeTo(2.88, 12)]);
    const p = at('circuit', { w: 0, V: 12, R1: 20, R2: 30 }, 'easy').env;
    expect([p.Rp, p.I1, p.I2]).toEqual([expect.closeTo(12, 12), expect.closeTo(0.6, 12), expect.closeTo(0.4, 12)]);
    expect(p.I1 + p.I2).toBeCloseTo(p.I, 12);
    const real = at('circuit', { w: 0, V: 12, R1: 20, R2: 30, R3: 7, r: 1 }).env;
    expect([real.I, real.Vt]).toEqual([expect.closeTo(0.6, 12), expect.closeTo(11.4, 12)]);
  });

  it('RC: one time constant charges to 63.2%', () => {
    const { env } = at('rc', { V: 10, R: 10, C: 100, t: 1000 });
    expect(env.tau).toBe(1000);
    expect(env.Vc).toBeCloseTo(6.3212, 4);
    expect(at('rc', { w: 0, V: 10, R: 10, C: 100, t: 1000 }).env.Vc).toBeCloseTo(3.6788, 4);
    expect(env.fc).toBeCloseTo(0.15915, 5);
  });
});

describe('chemistry', () => {
  it('titration: strong acid, half equivalence, equivalence of a weak acid', () => {
    expect(at('titration', { Vb: 0 }).env.pH).toBeCloseTo(1, 10);
    expect(at('titration', { Vb: 25 }).env.pH).toBe(7);
    expect(at('titration', { Vb: 50 }).env.pH).toBeCloseTo(14 + Math.log10(2.5 / 75), 10);
    const half = at('titration', { w: 1, Vb: 12.5 }).env; // Henderson-Hasselbalch: pH = pKa half way
    expect(half.pH).toBeCloseTo(4.75, 10);
    const end = at('titration', { w: 1, Vb: 25 }).env;
    expect(end.pH).toBeCloseTo(8.72, 2); // 0.05 M acetate
    for (const Vb of [5, 12.5, 20, 25, 30, 60]) { // the exact charge balance agrees with the textbook formulas
      for (const w of [0, 1]) expect(exactPH(0.1, 25, 0.1, Vb, w ? 10 ** -4.75 : null)).toBeCloseTo(at('titration', { w, Vb }).env.pH, 1);
    }
    expect(exactPH(1e-8, 100, 0.1, 0, null)).toBeCloseTo(6.98, 2); // very weak acid solution never passes 7
  });

  it('kinetics: one half-life leaves half, and heat speeds it up', () => {
    const { env } = at('kinetics', { A0: 2, k: 0.05 }, 'moderate');
    expect(env.hl).toBeCloseTo(13.8629, 4);
    expect(at('kinetics', { A0: 2, k: 0.05, t: 200 }, 'moderate').env.At).toBeCloseTo(2 * Math.exp(-10), 12);
    expect(at('kinetics', { Ea: 53, Te: 308 }).env.kT / 0.05).toBeCloseTo(2, 1); // about double for 10 K at 53 kJ/mol
  });

  it.each([
    ['H2 + O2 -> H2O', '2 H2 + O2 → 2 H2O'], ['Fe + O2 = Fe2O3', '4 Fe + 3 O2 → 2 Fe2O3'],
    ['C3H8 + O2 -> CO2 + H2O', 'C3H8 + 5 O2 → 3 CO2 + 4 H2O'], ['2 Al + HCl -> AlCl3 + H2', '2 Al + 6 HCl → 2 AlCl3 + 3 H2'],
    ['KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2', '2 KMnO4 + 16 HCl → 2 KCl + 2 MnCl2 + 8 H2O + 5 Cl2'],
    ['MnO4^- + Fe^2+ + H^+ -> Mn^2+ + Fe^3+ + H2O', 'MnO4^- + 5 Fe^2+ + 8 H^+ → Mn^2+ + 5 Fe^3+ + 4 H2O'],
    ['Cr2O7^2- + H^+ + e^- -> Cr^3+ + H2O', 'Cr2O7^2- + 14 H^+ + 6 e^- → 2 Cr^3+ + 7 H2O'],
    ['CuSO4.5H2O -> CuSO4 + H2O', 'CuSO4.5H2O → CuSO4 + 5 H2O'],
  ])('balances %s', (text, want) => {
    const b = balance(text);
    expect(equationText(b)).toBe(want);
    b.totals.forEach((r) => expect(r.left).toBe(r.right));
  });

  it('balances every equation it asks about, and refuses what cannot be balanced', () => {
    for (const l of LEVELS) EQUATIONS[l].forEach((e) => balance(e).totals.forEach((r) => expect(r.left).toBe(r.right)));
    const code = (t: string) => { try { balance(t); } catch (e) { return (e as ChemError).code; } return 'fine'; };
    expect(['H2 + O2', 'H2 -> O2', 'Xx -> Xx', 'H2O2 + KMnO4 + H2SO4 -> MnSO4 + K2SO4 + O2 + H2O', '-> H2O', 'h2 -> H2'].map(code))
      .toEqual(['arrow', 'impossible', 'element', 'many_ways', 'one_side', 'formula']);
  });

  it('reads formulas and SMILES, with the hydrogens', () => {
    expect(readFormula('Ca(OH)2').atoms).toEqual({ Ca: 1, O: 2, H: 2 });
    expect(readFormula('K4[Fe(CN)6]').atoms).toEqual({ K: 4, Fe: 1, C: 6, N: 6 });
    expect([readFormula('NO3-').charge, readFormula('SO4^2-').charge, readFormula('Fe^3+').charge]).toEqual([-1, -2, 3]);
    expect(molarMass(readFormula('H2O').atoms)).toBeCloseTo(18.015, 3);
    const want: Record<string, string> = {
      water: 'H2O', co2: 'CO2', methane: 'CH4', ethanol: 'C2H6O', acetic: 'C2H4O2', benzene: 'C6H6', glucose: 'C6H12O6', urea: 'CH4N2O',
      aspirin: 'C9H8O4', caffeine: 'C8H10N4O2', paracetamol: 'C8H9NO2', vitamin_c: 'C6H8O6',
    };
    for (const m of MOLECULES) expect(hill(readSmiles(m.smiles).atoms)).toBe(want[m.key]);
    expect(hill(readSmiles('c1cc[nH]c1').atoms)).toBe('C4H5N'); // pyrrole
    expect(hill(readSmiles('c1ccncc1').atoms)).toBe('C5H5N'); // pyridine
    expect(hill(readSmiles('N[C@@H](C)C(=O)O').atoms)).toBe('C3H7NO2'); // alanine
    expect(readSmiles('[NH4+]')).toMatchObject({ atoms: { N: 1, H: 4 }, charge: 1 });
    for (const bad of ['', 'C1CC', 'C(', 'C)', 'Q', '<svg>']) expect(() => readSmiles(bad)).toThrow(ChemError);
  });
});

describe('maths', () => {
  it('transforms a function and measures its slope and area', () => {
    const { env } = at('functions', { a: 2, h: 1, k: 3, b: 1, q: 4 }, 'advanced', 'x^2');
    expect(env.y).toBe(21);
    const extra = modelLab('functions')!.extra!(env, 'advanced', 'x^2');
    expect(extra[0].value).toBeCloseTo(12, 5);
    expect(extra[1].value).toBeCloseTo((2 * 27) / 3 + 2 / 3 + 12, 8);
    expect(inside('exp(x) + x*x', 'p')).toBe('exp(p) + p*p');
    expect(at('functions', { b: 0 }).refused).toBe('flat');
    expect(at('functions', { q: -6, h: 5, b: 3 }, 'advanced', 'sqrt(x)').refused).toBe('no_value');
  });

  it('binomial chances add to 1, and many runs come close to them', () => {
    const p = (k: number) => at('probability', { n: 10, p: 0.5, k }).env.P;
    expect(p(5)).toBeCloseTo(252 / 1024, 12);
    expect(Array.from({ length: 11 }, (_, k) => p(k)).reduce((a, b) => a + b)).toBeCloseTo(1, 12);
    const seen = simulateBinomial(10, 0.5, 20000, rng(1));
    seen.forEach((s, k) => expect(Math.abs(s - p(k))).toBeLessThan(0.015));
    expect(simulateBinomial(10, 0.5, 50, rng(7))).toEqual(simulateBinomial(10, 0.5, 50, rng(7)));
  });

  it('the random numbers are fair and repeatable', () => {
    const r = rng(42);
    const xs = Array.from({ length: 20000 }, () => normal(r, 5, 2));
    const m = xs.reduce((a, b) => a + b) / xs.length;
    expect(m).toBeCloseTo(5, 1);
    expect(Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length)).toBeCloseTo(2, 1);
    expect(new Set(distinct(8, 1, 10, rng(3))).size).toBe(8);
    expect([readNumbers('3, 5 8', 2, 5), readNumbers('3', 2, 5), readNumbers('3, x', 2, 5), readNumbers('1.5 2', 2, 5, true)]).toEqual([[3, 5, 8], null, null, null]);
  });
});

describe('computer science', () => {
  it('every sort really sorts, and counts honestly', () => {
    const r = rng(9);
    for (let i = 0; i < 40; i += 1) {
      const a = Array.from({ length: 1 + (i % 9) }, () => Math.floor(r() * 12));
      const want = [...a].sort((x, y) => x - y);
      for (const name of SORTS) {
        const got = sortRun(a, name);
        expect(got.sorted).toEqual(want);
        expect(got.frames.at(-1)!.a).toEqual(want);
        expect(got.passes.reduce((x, y) => x + y, 0)).toBe(got.comparisons);
        for (const f of got.frames) if (name !== 'merge') expect([...f.a].sort((x, y) => x - y)).toEqual(want); // nothing is lost on the way
      }
    }
    expect(sortRun([5, 4, 3, 2, 1], 'bubble')).toMatchObject({ comparisons: 10, moves: 10 }); // n(n-1)/2
    expect(sortRun([1, 2, 3, 4, 5], 'bubble').comparisons).toBe(4); // one clean pass
    expect(sortRun([3, 1, 4, 1, 5], 'selection').comparisons).toBe(10);
    expect(sortRun([1, 2, 3, 4, 5], 'insertion').comparisons).toBe(4);
  });

  it('binary search halves the list each time', () => {
    const a = Array.from({ length: 100 }, (_, i) => i * 3);
    for (const [i, x] of a.entries()) {
      const b = searchRun(a, x, 'binary');
      expect(b.index).toBe(i);
      expect(b.comparisons).toBeLessThanOrEqual(7);
      expect(searchRun(a, x, 'linear').comparisons).toBe(i + 1);
    }
    expect(searchRun(a, 4, 'binary').index).toBe(-1);
  });

  it('tree: sorted walk, search path, height, delete', () => {
    const frames: TreeFrame[] = [];
    const t = treeBuild([50, 30, 70, 20, 40, 60, 80], frames);
    expect(treeWalk(t, 'inorder')).toEqual([20, 30, 40, 50, 60, 70, 80]);
    expect(treeWalk(t, 'preorder')).toEqual([50, 30, 20, 40, 70, 60, 80]);
    expect(treeWalk(t, 'postorder')).toEqual([20, 40, 30, 60, 80, 70, 50]);
    expect(treeWalk(t, 'levelorder')).toEqual([50, 30, 70, 20, 40, 60, 80]);
    expect([height(t), height(treeBuild([1, 2, 3, 4, 5]))]).toEqual([3, 5]);
    expect(treeFind(t, 60).path).toEqual([50, 70, 60]);
    for (const k of [20, 30, 50, 80]) expect(treeWalk(treeDelete(t, k), 'inorder')).toEqual([20, 30, 40, 50, 60, 70, 80].filter((x) => x !== k));
    expect(treeDelete(t, 50)!.key).toBe(60);
    expect(treeWalk(t, 'inorder')).toHaveLength(7); // the old tree is untouched
    expect(treePlaces(t).find((p) => p.key === 70)).toEqual({ key: 70, x: 5, y: 1, parent: 50 });
    expect(frames.at(-1)).toMatchObject({ note: 'tree_put_right', at: 80 });
  });

  it('heap: keeps its order after every push and pop', () => {
    const r = rng(5);
    for (const kind of ['min', 'max'] as const) {
      const keys = Array.from({ length: 12 }, () => Math.floor(r() * 50));
      const frames: HeapFrame[] = [];
      let h = heapBuild(keys, kind, frames);
      expect(isHeap(h, kind)).toBe(true);
      const out: number[] = [];
      while (h.length) { const p = heapPop(h, kind, frames); out.push(p.top!); h = p.a; expect(isHeap(h, kind)).toBe(true); }
      expect(out).toEqual([...keys].sort((a, b) => (kind === 'min' ? a - b : b - a)));
    }
  });
});

describe('data, deep learning and logic', () => {
  const pts: Point[] = [[1, 2], [2, 3], [3, 5], [4, 4], [5, 6]];
  it('regression: the textbook line, and gradient descent reaches it', () => {
    const f = fitLine(pts)!;
    expect([f.slope, f.intercept, f.r]).toEqual([expect.closeTo(0.9, 12), expect.closeTo(1.3, 12), expect.closeTo(0.9, 12)]);
    expect(f.residuals.reduce((a, b) => a + b)).toBeCloseTo(0, 12);
    const end = descend(pts, 0.05, 3000).at(-1)!;
    expect([end.m, end.c]).toEqual([expect.closeTo(0.9, 6), expect.closeTo(1.3, 6)]);
    expect(descend(pts, 0.5, 200).at(-1)!.mse).toBeGreaterThan(1e6); // too large a step runs away
    expect(fitLine([[2, 1], [2, 5]])).toBeNull();
  });

  it('k-means: finds two clear groups and never gets worse', () => {
    const two: Point[] = [[1, 1], [8, 8], [1, 2], [2, 1], [9, 8], [8, 9]];
    const steps = kmeans(two, 2);
    const last = steps.at(-1)!;
    expect(last.groups).toEqual([0, 1, 0, 0, 1, 1]);
    expect(last.centres[0]).toEqual([expect.closeTo(4 / 3, 12), expect.closeTo(4 / 3, 12)]);
    steps.slice(1).forEach((s, i) => expect(s.inertia).toBeLessThanOrEqual(steps[i].inertia + 1e-9));
  });

  it('PCA: direction, share and scores', () => {
    const p = pca([[1, 1], [2, 2], [3, 3], [4, 4]])!;
    expect(p.share[0]).toBeCloseTo(1, 12);
    expect(p.vectors[0]).toEqual([expect.closeTo(Math.SQRT1_2, 12), expect.closeTo(Math.SQRT1_2, 12)]);
    // Lindsay Smith's well known PCA example: eigenvalues 1.28403 and 0.0490834
    const s = pca([[2.5, 2.4], [0.5, 0.7], [2.2, 2.9], [1.9, 2.2], [3.1, 3.0], [2.3, 2.7], [2, 1.6], [1, 1.1], [1.5, 1.6], [1.1, 0.9]])!;
    expect(s.values).toEqual([expect.closeTo(1.28402771, 7), expect.closeTo(0.0490833989, 9)]);
    expect(s.vectors[0]).toEqual([expect.closeTo(0.6778734, 6), expect.closeTo(0.73517866, 6)]);
    const three = pca([[1, 2, 0], [3, 1, 4], [2, 5, 1], [6, 2, 2], [4, 4, 4]])!;
    const trace = three.cov[0][0] + three.cov[1][1] + three.cov[2][2];
    expect(three.values.reduce((a, b) => a + b)).toBeCloseTo(trace, 10);
    expect(pca([[1, 1], [1, 1]])).toBeNull();
  });

  it('convolution: hand-worked cell, output size, pooling', () => {
    const g = [[1, 2, 3, 0], [4, 5, 6, 0], [7, 8, 9, 0], [1, 1, 1, 0]];
    const { out, cells } = convolve(g, KERNELS.vertical);
    expect(out).toEqual([[1 + 4 + 7 - 3 - 6 - 9, 15], [12 - 16, 14]]);
    expect(cells[0].terms[0]).toEqual([{ x: 1, w: 1 }, { x: 2, w: 0 }, { x: 3, w: -1 }]);
    expect(convolve(g, KERNELS.same, 1, 1).out).toEqual(g);
    expect(convolve(g, KERNELS.same, 2, 1).out).toEqual([[1, 3], [7, 9]]);
    expect([relu([[-1, 2]]), maxPool(g)]).toEqual([[[0, 2]], [[5, 6], [8, 9]]]);
  });

  it('logic: truth tables, De Morgan, and the shortest form', () => {
    const t = truthTable(readLogic('A AND (B OR NOT C)'));
    expect(t.inputs).toEqual(['A', 'B', 'C']);
    expect(t.rows.map((r) => r.out)).toEqual([0, 0, 0, 0, 1, 0, 1, 1]);
    const same = (a: string, b: string) => [0, 1].forEach((A) => [0, 1].forEach((B) => [0, 1].forEach((C) =>
      expect(logicValue(readLogic(a), { A, B, C })).toBe(logicValue(readLogic(b), { A, B, C })))));
    same('NOT (A AND B)', 'NOT A OR NOT B');
    same('A NAND B', '!(A & B)');
    same('A XOR B', '(A AND NOT B) OR (NOT A AND B)');
    same('(A AND B) OR (A AND NOT B)', simplify(readLogic('(A AND B) OR (A AND NOT B)')));
    expect(simplify(readLogic('(A AND B) OR (A AND NOT B)'))).toBe('A');
    expect(simplify(readLogic('(A AND B) OR (NOT A AND C) OR (B AND C)'))).toBe('(A AND B) OR (NOT A AND C)');
    expect(simplify(readLogic('A OR NOT A'))).toBe('1');
    expect(logicSteps(readLogic('A AND NOT B'), { A: 1, B: 0 }).map((s) => s.value)).toEqual([1, 1]);
    for (const bad of ['A AND', '(A', 'E', 'A B', '']) expect(() => readLogic(bad)).toThrow();
  });
});

describe('questions and predictions from formulas', () => {
  it.each(MODEL_LABS.map((l) => [l.id, l] as const))('%s: exact answers and honest working at every level', (_id, lab) => {
    for (const level of LEVELS) {
      for (let seed = 1; seed <= 25; seed += 1) {
        const q = drawQuestion(lab, level, rng(seed));
        expect(q.steps.at(-1)!.value).toBe(q.answer);
        expect(Number.isFinite(q.answer)).toBe(true);
        expect(q.given.length).toBeGreaterThan(0);
        const c = drawChange(lab, level, rng(seed));
        expect(c.param.from).not.toBe(c.param.to);
        if (c.change === 'same') expect(c.after).toBeCloseTo(c.before, 6);
        else expect(c.after > c.before ? 'up' : 'down').toBe(c.change);
        expect(c.stepsAfter.at(-1)!.value).toBe(c.after);
      }
    }
  });

  it('gives different questions for different seeds, and the working uses the shown numbers', () => {
    const lab = modelLab('projectile')!;
    const some = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(drawQuestion(lab, 'moderate', rng(i + 1)).given)));
    expect(some.size).toBeGreaterThan(10);
    const q = drawQuestion(lab, 'easy', rng(4));
    expect(q.steps[0].formula).toContain('=');
    expect(calculate('2 + 2')).toBe(4);
  });
});

describe('questions from algorithms', () => {
  it.each(Object.entries(TASKS))('%s: the last line of working is the answer, at every level', (_id, make) => {
    for (const level of LEVELS) {
      for (let seed = 1; seed <= 40; seed += 1) {
        const q = make(level, rng(seed));
        expect(q.steps.at(-1)!.value).toBe(q.answer);
        expect(q.steps.at(-1)!.what).toBe(q.find.what);
        expect(q.steps.every((s) => Number.isFinite(s.value))).toBe(true);
        if (q.exact) expect(Number.isInteger(q.answer)).toBe(true);
      }
    }
  });

  it('gets small hand-worked cases right', () => {
    expect(sortingTask([3, 2, 1], 'bubble').steps.map((s) => s.value)).toEqual([2, 1, 3]);
    expect(searchTask([2, 4, 6, 8, 10, 12, 14], 10, 'binary').steps.map((s) => s.value)).toEqual([8, 12, 10, 3]);
    expect(treeTask([50, 30, 70, 60], 'comparisons', 60).steps.map((s) => s.value)).toEqual([50, 70, 60, 3]);
    expect(treeTask([50, 30, 70, 60], 'root_after', 50).answer).toBe(60);
    expect(fitTask([[1, 2], [2, 3], [3, 5], [4, 4], [5, 6]], 'predicted', 10).answer).toBeCloseTo(10.3, 12);
    expect(clusterTask([[1, 1], [3, 1], [9, 9]], [[1, 1], [9, 9]], 'centre_x').answer).toBe(2);
    expect(clusterTask([[1, 1], [3, 1], [9, 9]], [[1, 1], [9, 9]], 'inertia').answer).toBe(4);
    expect(convTask([[1, 2, 3], [4, 5, 6], [7, 8, 9]], KERNELS.vertical, 0).answer).toBe(-6);
    expect(logicTask('A AND NOT B', { A: 1, B: 1 }).answer).toBe(0);
    expect(balanceTask('Fe + O2 -> Fe2O3', 1).answer).toBe(3);
    expect(pcaSteps([[2.5, 2.4], [0.5, 0.7], [2.2, 2.9], [1.9, 2.2], [3.1, 3.0], [2.3, 2.7], [2, 1.6], [1, 1.1], [1.5, 1.6], [1.1, 0.9]]).at(-2)!.value).toBeCloseTo(1.28402771, 7);
    expect(seededPoints('line', 5)).toEqual(seededPoints('line', 5));
  });
});
