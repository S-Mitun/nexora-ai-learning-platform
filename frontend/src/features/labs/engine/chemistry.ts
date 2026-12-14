/** Chemistry engines (17R): reading formulas, balancing equations with exact whole numbers, counting atoms in SMILES. */

/** Standard atomic weights (IUPAC, abridged values), g/mol. */
export const MASS: Record<string, number> = {
  H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Ne: 20.18, Na: 22.99, Mg: 24.305,
  Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.95, K: 39.098, Ca: 40.078, Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996,
  Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Ga: 69.723, Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904,
  Kr: 83.798, Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224, Nb: 92.906, Mo: 95.95, Ru: 101.07, Rh: 102.91, Pd: 106.42, Ag: 107.87,
  Cd: 112.41, In: 114.82, Sn: 118.71, Sb: 121.76, Te: 127.6, I: 126.9, Xe: 131.29, Cs: 132.91, Ba: 137.33, La: 138.91, Ce: 140.12,
  W: 183.84, Pt: 195.08, Au: 196.97, Hg: 200.59, Tl: 204.38, Pb: 207.2, Bi: 208.98, Th: 232.04, U: 238.03,
};

export class ChemError extends Error {
  /** code: labs.chem.* */
  constructor(public code: 'formula' | 'element' | 'arrow' | 'one_side' | 'impossible' | 'many_ways' | 'too_big' | 'smiles', public detail = '') { super(code); }
}

export type Atoms = Record<string, number>;

/** "Ca(OH)2", "CuSO4.5H2O", "MnO4^-", "Fe^3+" → atoms and charge. */
export function readFormula(text: string): { atoms: Atoms; charge: number } {
  const bad = () => new ChemError('formula', text);
  const m = /^(.*?)(?:\^?\(?([0-9]*)([+-])\)?)?$/.exec(text.trim());
  if (!m || (!m[1] && !m[3])) throw bad();
  const charge = m[3] ? (m[3] === '+' ? 1 : -1) * (m[2] ? Number(m[2]) : 1) : 0;
  // without "^" the digits before the sign belong to the formula: "NO3-" is NO3 with charge -1
  const bare = m[3] && m[2] && !text.includes('^') ? { body: m[1] + m[2], charge: m[3] === '+' ? 1 : -1 } : { body: m[1], charge };
  const atoms: Atoms = {};
  if (bare.body === 'e') return { atoms, charge: bare.charge }; // an electron
  for (const part of bare.body.split(/[.·*]/)) {
    const lead = /^([0-9]*)(.+)$/.exec(part);
    if (!lead) throw bad();
    const times = lead[1] ? Number(lead[1]) : 1;
    let i = 0;
    const src = lead[2];
    const number = () => { const d = /^[0-9]+/.exec(src.slice(i)); if (d) i += d[0].length; const n = d ? Number(d[0]) : 1; if (n < 1 || n > 999) throw bad(); return n; };
    const group = (close: string | null): Atoms => {
      const out: Atoms = {};
      const put = (more: Atoms, n: number) => Object.entries(more).forEach(([k, c]) => { out[k] = (out[k] ?? 0) + c * n; });
      while (i < src.length) {
        const ch = src[i];
        if (ch === '(' || ch === '[') { i += 1; const inner = group(ch === '(' ? ')' : ']'); put(inner, number()); }
        else if (ch === ')' || ch === ']') { if (ch !== close) throw bad(); i += 1; return out; }
        else {
          const el = /^[A-Z][a-z]?/.exec(src.slice(i));
          if (!el) throw bad();
          if (!Object.prototype.hasOwnProperty.call(MASS, el[0])) throw new ChemError('element', el[0]);
          i += el[0].length;
          put({ [el[0]]: 1 }, number());
        }
      }
      if (close) throw bad();
      return out;
    };
    Object.entries(group(null)).forEach(([k, c]) => { atoms[k] = (atoms[k] ?? 0) + c * times; });
  }
  return { atoms, charge: bare.charge };
}

export const molarMass = (atoms: Atoms) => Object.entries(atoms).reduce((sum, [el, n]) => sum + MASS[el] * n, 0);

/** C first, then H, then the rest A to Z (Hill order). */
export function hill(atoms: Atoms): string {
  const keys = Object.keys(atoms).filter((k) => atoms[k] > 0).sort();
  const order = atoms.C ? ['C', ...(atoms.H ? ['H'] : []), ...keys.filter((k) => k !== 'C' && k !== 'H')] : keys;
  return order.map((k) => `${k}${atoms[k] > 1 ? atoms[k] : ''}`).join('');
}

// ---------------------------------------------------------------- balancing
interface Frac { n: bigint; d: bigint }
const gcd = (a: bigint, b: bigint): bigint => { let [x, y] = [a < 0n ? -a : a, b < 0n ? -b : b]; while (y) [x, y] = [y, x % y]; return x || 1n; };
const frac = (n: bigint, d = 1n): Frac => { const s = d < 0n ? -1n : 1n; const g = gcd(n, d); return { n: (s * n) / g, d: (s * d) / g }; };
const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
const sub = (a: Frac, b: Frac) => frac(a.n * b.d - b.n * a.d, a.d * b.d);

export interface Balanced {
  left: string[]; right: string[]; coefficients: number[]; rows: { element: string; counts: number[] }[];
  /** atoms of each element on each side after balancing: always equal */
  totals: { element: string; left: number; right: number }[];
}

/** Balances by exact linear algebra: one equation per element (and one for charge), solved with whole fractions. */
export function balance(text: string): Balanced {
  const sides = text.split(/\s*(?:->|=>|→|⇌|=)\s*/);
  if (sides.length !== 2) throw new ChemError('arrow');
  // a plus between substances has spaces or a capital letter after it; "Fe^3+" keeps its own
  const split = (s: string) => s.split(/\s+\+\s+|\+(?=\s*[0-9]*[A-Z([])/).map((x) => x.trim().replace(/^[0-9]+\s*(?=[A-Z([])/, '').replace(/\((?:s|l|g|aq)\)$/, '')).filter(Boolean);
  const [left, right] = sides.map(split);
  if (!left.length || !right.length) throw new ChemError('one_side');
  if (left.length + right.length > 10) throw new ChemError('too_big');
  const parts = [...left, ...right].map(readFormula);
  const elements = [...new Set(parts.flatMap((p) => Object.keys(p.atoms)))].sort();
  const side = (i: number) => (i < left.length ? 1 : -1);
  const rows = elements.map((el) => ({ element: el, counts: parts.map((p) => p.atoms[el] ?? 0) }));
  if (parts.some((p) => p.charge !== 0)) rows.push({ element: 'charge', counts: parts.map((p) => p.charge) });

  const m: Frac[][] = rows.map((r) => r.counts.map((c, i) => frac(BigInt(c * side(i)))));
  const width = parts.length;
  const pivots: number[] = [];
  let row = 0;
  for (let col = 0; col < width && row < m.length; col += 1) {
    const found = m.findIndex((r, i) => i >= row && r[col].n !== 0n);
    if (found < 0) continue;
    [m[row], m[found]] = [m[found], m[row]];
    const inv = frac(m[row][col].d, m[row][col].n);
    m[row] = m[row].map((x) => mul(x, inv));
    m.forEach((r, i) => { if (i !== row && r[col].n !== 0n) { const f = r[col]; m[i] = r.map((x, j) => sub(x, mul(f, m[row][j]))); } });
    pivots.push(col);
    row += 1;
  }
  const free = Array.from({ length: width }, (_, i) => i).filter((i) => !pivots.includes(i));
  if (free.length === 0) throw new ChemError('impossible');
  if (free.length > 1) throw new ChemError('many_ways');
  const solution: Frac[] = Array.from({ length: width }, () => frac(0n));
  solution[free[0]] = frac(1n);
  pivots.forEach((col, i) => { solution[col] = frac(-m[i][free[0]].n, m[i][free[0]].d); });
  if (solution.some((x) => x.n <= 0n)) throw new ChemError('impossible');
  const lcm = solution.reduce((acc, x) => (acc * x.d) / gcd(acc, x.d), 1n);
  const whole = solution.map((x) => (x.n * lcm) / x.d);
  const shared = whole.reduce((acc, x) => gcd(acc, x));
  const coefficients = whole.map((x) => Number(x / shared));
  if (coefficients.some((c) => !Number.isSafeInteger(c) || c > 1e6)) throw new ChemError('too_big');
  const total = (counts: number[], s: number) => counts.reduce((sum, c, i) => (side(i) === s ? sum + c * coefficients[i] : sum), 0);
  return { left, right, coefficients, rows, totals: rows.map((r) => ({ element: r.element, left: total(r.counts, 1), right: total(r.counts, -1) })) };
}

export function equationText(b: Balanced): string {
  const term = (f: string, c: number) => `${c === 1 ? '' : `${c} `}${f}`;
  return `${b.left.map((f, i) => term(f, b.coefficients[i])).join(' + ')} → ${b.right.map((f, i) => term(f, b.coefficients[b.left.length + i])).join(' + ')}`;
}

// ---------------------------------------------------------------- SMILES
const VALENCE: Record<string, number[]> = { B: [3], C: [4], N: [3, 5], O: [2], P: [3, 5], S: [2, 4, 6], F: [1], Cl: [1], Br: [1], I: [1] };

/** Counts the atoms of a molecule written in SMILES, with the hydrogens it leaves out. */
export function readSmiles(text: string): { atoms: Atoms; rings: number; charge: number } {
  const src = text.trim();
  const bad = () => new ChemError('smiles', text);
  if (!src || src.length > 200) throw bad();
  interface A { el: string; aromatic: boolean; bonds: number; h: number | null }
  const list: A[] = [];
  const stack: (number | null)[] = [];
  const open = new Map<string, { atom: number; order: number | null }>();
  let last: number | null = null;
  let order: number | null = null;
  let charge = 0;
  let rings = 0;
  let i = 0;
  const join = (a: number, b: number, o: number | null) => { const n = o ?? 1; list[a].bonds += n; list[b].bonds += n; };
  const add = (atom: A) => { list.push(atom); if (last !== null) join(last, list.length - 1, order); last = list.length - 1; order = null; };
  while (i < src.length) {
    const ch = src[i];
    const rest = src.slice(i);
    const organic = /^(Cl|Br|B|C|N|O|P|S|F|I|b|c|n|o|p|s)/.exec(rest);
    if (ch === '[') {
      const m = /^\[([0-9]+)?([A-Z][a-z]?|[bcnops]|se|as)(@{0,2})(H[0-9]*)?(?:([+-])([0-9]+)|(\++|-+))?(?::[0-9]+)?\]/.exec(rest);
      if (!m) throw bad();
      const el = m[2][0].toUpperCase() + m[2].slice(1);
      if (!Object.prototype.hasOwnProperty.call(MASS, el)) throw new ChemError('element', el);
      charge += m[5] ? (m[5] === '+' ? 1 : -1) * Number(m[6]) : m[7] ? (m[7][0] === '+' ? m[7].length : -m[7].length) : 0;
      add({ el, aromatic: /^[a-z]/.test(m[2]), bonds: 0, h: m[4] ? Number(m[4].slice(1) || 1) : 0 });
      i += m[0].length;
    } else if (organic) {
      const s = organic[0];
      add({ el: s[0].toUpperCase() + s.slice(1), aromatic: /^[a-z]/.test(s), bonds: 0, h: null });
      i += s.length;
    } else if ('-=#$:/\\'.includes(ch)) {
      order = { '=': 2, '#': 3, $: 4 }[ch as '='] ?? 1;
      i += 1;
    } else if (/[0-9%]/.test(ch)) {
      const m = /^(?:%([0-9]{2})|([0-9]))/.exec(rest);
      if (!m || last === null) throw bad();
      const id = m[1] ?? m[2];
      const first = open.get(id);
      if (first) { join(first.atom, last, order ?? first.order); open.delete(id); rings += 1; } else open.set(id, { atom: last, order });
      order = null;
      i += m[0].length;
    } else if (ch === '(') {
      if (last === null) throw bad();
      stack.push(last);
      i += 1;
    } else if (ch === ')') {
      if (!stack.length) throw bad();
      last = stack.pop()!;
      i += 1;
    } else if (ch === '.') {
      last = null;
      i += 1;
    } else throw bad();
  }
  if (open.size || stack.length || !list.length) throw bad();
  const atoms: Atoms = {};
  for (const a of list) {
    atoms[a.el] = (atoms[a.el] ?? 0) + 1;
    const used = a.bonds + (a.aromatic && ['C', 'N', 'B', 'P'].includes(a.el) ? 1 : 0);
    const room = (VALENCE[a.el] ?? []).find((v) => v >= used);
    const h = a.h ?? Math.max(0, (room ?? used) - used);
    if (h) atoms.H = (atoms.H ?? 0) + h;
  }
  return { atoms, rings, charge };
}

/** Well-known molecules to start from (SMILES from their structures). */
export const MOLECULES: { key: string; smiles: string }[] = [
  { key: 'water', smiles: 'O' }, { key: 'co2', smiles: 'O=C=O' }, { key: 'methane', smiles: 'C' }, { key: 'ethanol', smiles: 'CCO' },
  { key: 'acetic', smiles: 'CC(=O)O' }, { key: 'benzene', smiles: 'c1ccccc1' }, { key: 'glucose', smiles: 'OCC1OC(O)C(O)C(O)C1O' },
  { key: 'urea', smiles: 'NC(=O)N' }, { key: 'aspirin', smiles: 'CC(=O)Oc1ccccc1C(=O)O' }, { key: 'caffeine', smiles: 'CN1C=NC2=C1C(=O)N(C)C(=O)N2C' },
  { key: 'paracetamol', smiles: 'CC(=O)Nc1ccc(O)cc1' }, { key: 'vitamin_c', smiles: 'OCC(O)C1OC(=O)C(O)=C1O' },
];

/** Equations asked in questions, from simple to ionic. The coefficients are always computed, never stored. */
export const EQUATIONS: Record<'easy' | 'moderate' | 'difficult' | 'advanced', string[]> = {
  easy: ['H2 + O2 -> H2O', 'N2 + H2 -> NH3', 'Mg + O2 -> MgO', 'Na + Cl2 -> NaCl', 'CH4 + O2 -> CO2 + H2O', 'Zn + HCl -> ZnCl2 + H2'],
  moderate: ['Fe + O2 -> Fe2O3', 'Al + HCl -> AlCl3 + H2', 'C3H8 + O2 -> CO2 + H2O', 'CaCO3 + HCl -> CaCl2 + CO2 + H2O', 'Fe + H2O -> Fe3O4 + H2', 'Ca(OH)2 + HNO3 -> Ca(NO3)2 + H2O'],
  difficult: ['C6H12O6 + O2 -> CO2 + H2O', 'Pb(NO3)2 -> PbO + NO2 + O2', 'NH3 + O2 -> NO + H2O', 'FeS2 + O2 -> Fe2O3 + SO2', 'Al2(SO4)3 + NaOH -> Al(OH)3 + Na2SO4', 'C2H6 + O2 -> CO2 + H2O'],
  advanced: ['KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2', 'Cu + HNO3 -> Cu(NO3)2 + NO + H2O', 'MnO4^- + Fe^2+ + H^+ -> Mn^2+ + Fe^3+ + H2O', 'Cr2O7^2- + Fe^2+ + H^+ -> Cr^3+ + Fe^3+ + H2O', 'K2Cr2O7 + HCl -> KCl + CrCl3 + H2O + Cl2'],
};
