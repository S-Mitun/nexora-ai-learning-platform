/**
 * Labs made of formulas (17R). A lab lists its parameters and a chain of formulas in our maths language; everything
 * else comes from that chain by computing it: the results, the worked steps, the picture of how the quantities
 * connect, the predictions and the questions. So the working a student reads can never differ from the result.
 */
import { evaluate, ExprError, names, num, parse, show, type Values } from './expr';
import { intBetween, pick, type Rand } from './rng';
import { direction, LEVELS, type Change, type Level, type SpecDiagram } from './spec';

export type Discipline = 'physics' | 'chemistry' | 'maths' | 'cs' | 'data' | 'ai' | 'engineering';

/** One line of working. `what` names the quantity (labs.w.*, or plain text after "~"); `value` is the exact number the
 *  engine computed; numbers taken from earlier lines stand only in `filled`, so a question can leave gaps. */
export interface WorkStep { what: string; n?: string | number; formula?: string; filled?: string; value: number; unit?: string }
export interface Given { what: string; n?: string | number; value: string; unit?: string }
/** A question whose answer the engine knows exactly. */
export interface Task { given: Given[]; find: { what: string; n?: string | number; unit?: string }; steps: WorkStep[]; answer: number; exact?: boolean; settings?: Record<string, string | number> }
/** Predict what one change does to one result. */
export interface ChangeTask {
  param: { what: string; unit?: string; from: number; to: number }; output: { what: string; unit?: string };
  keys?: { param: string; output: string }; // for a designed lab: lets the server compute the same prediction
  before: number; after: number; change: Change; others: Given[]; stepsBefore: WorkStep[]; stepsAfter: WorkStep[]; settings: Record<string, string | number>;
}

export interface LabParam {
  key: string; what: string; unit?: string; min: number; max: number; step: number; default: number;
  from?: Level;                                    // shown from this level on; below it the starting value is used
  options?: { value: number; what: string }[];     // a choice instead of a slider
  steady?: boolean;                                // never the thing a prediction changes
}
export interface ChainStep { key: string; what: string; unit?: string; expr: string; from?: Level }
export interface GraphSeries { what: string; points: [number, number | null][]; dots?: boolean; dashed?: boolean; color?: number }
export interface Graph {
  x: { what: string; unit?: string }; y: { what: string; unit?: string }; series: GraphSeries[];
  marks?: { x: number; y: number; what: string }[]; yRange?: [number, number]; floor?: number;
}
export interface Extra { what: string; value: number; unit?: string }

export interface ModelLab {
  id: string; discipline: Discipline;
  params: LabParam[];
  chain: (v: Values, level: Level, text: string) => ChainStep[];
  ask: Record<Level, string[]>;                              // the results a question may ask for
  graph: (env: Values, level: Level, text: string) => Graph;
  extra?: (env: Values, level: Level, text: string) => Extra[]; // solved step by step by the computer, no single formula
  refuse?: (v: Values) => string | null;                     // settings with no answer, said in words (labs.no.*)
  text?: { what: string; default: string; presets: string[] }; // a formula the student may type
  tidy?: (v: Values) => Values;                              // keeps settings that belong together valid (k up to n)
  anySize?: boolean;                                         // ask about very large and very small results too
  draw?: (v: Values, rand: Rand) => Values;                  // better random settings for questions, where needed
}

export const reaches = (level: Level, from?: Level) => !from || LEVELS.indexOf(level) >= LEVELS.indexOf(from);
export const paramsAt = (lab: ModelLab, level: Level) => lab.params.filter((p) => reaches(level, p.from));
export const startValues = (lab: ModelLab): Values => Object.fromEntries(lab.params.map((p) => [p.key, p.default]));

/** The settings really used: parameters hidden at this level keep their starting value. */
export function settingsAt(lab: ModelLab, level: Level, v: Values): Values {
  const out = Object.fromEntries(lab.params.map((p) => [p.key, reaches(level, p.from) ? v[p.key] ?? p.default : p.default]));
  return lab.tidy ? lab.tidy(out) : out;
}

export interface Run { env: Values; chain: ChainStep[]; refused: string | null }

/** Compute the chain. `refused` says why there is no answer (never a made-up number). */
export function run(lab: ModelLab, level: Level, values: Values, text = lab.text?.default ?? ''): Run {
  const v = settingsAt(lab, level, values);
  const env: Values = { ...v };
  const refused = lab.refuse?.(v) ?? null;
  if (refused) return { env, chain: [], refused };
  try {
    const chain = lab.chain(v, level, text).filter((c) => reaches(level, c.from));
    for (const c of chain) env[c.key] = evaluate(parse(c.expr), env);
    return { env, chain, refused: null };
  } catch (err) {
    if (err instanceof ExprError) return { env, chain: [], refused: err.code === 'div_zero' || err.code === 'domain' ? 'no_value' : 'formula' };
    throw err;
  }
}

/** The lines of working that lead to one result, in order, each with its formula and its numbers. */
export function working(chain: ChainStep[], env: Values, target: string): WorkStep[] {
  const need = new Set([target]);
  for (const c of [...chain].reverse()) if (need.has(c.key)) names(parse(c.expr)).forEach((n) => need.add(n));
  return chain.filter((c) => need.has(c.key)).map((c) => {
    const tree = parse(c.expr);
    return { what: c.what, formula: `${show({ t: 'name', n: c.key })} = ${show(tree)}`, filled: show(tree, env), value: env[c.key], unit: c.unit };
  });
}

/** How the quantities feed each other, read from the formulas themselves. */
export function chainDiagram(lab: ModelLab, level: Level, r: Run, word: (what: string) => string): SpecDiagram {
  const used = new Set(r.chain.flatMap((c) => [...names(parse(c.expr))]));
  const params = paramsAt(lab, level).filter((p) => used.has(p.key));
  const nodes = [...params, ...r.chain].slice(0, 14).map((q) => ({ id: q.key, label: word(q.what) }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = r.chain.flatMap((c) => [...names(parse(c.expr))].filter((n) => ids.has(n) && ids.has(c.key)).map((n) => ({ source: n, target: c.key, label: '' })));
  return { kind: 'layers', nodes, edges };
}

function drawValue(p: LabParam, rand: Rand): number {
  if (p.options) return pick(p.options, rand).value;
  const stops = Math.round((p.max - p.min) / p.step);
  const jump = Math.max(1, Math.round(stops / 20)); // round-looking numbers, not every slider stop
  const v = p.min + p.step * jump * intBetween(0, Math.floor(stops / jump), rand);
  return Number(v.toPrecision(8));
}

function drawSettings(lab: ModelLab, level: Level, rand: Rand): { v: Values; text: string } {
  const drawn = Object.fromEntries(paramsAt(lab, level).map((p) => [p.key, drawValue(p, rand)]));
  const v = lab.draw ? lab.draw(drawn, rand) : drawn;
  return { v: settingsAt(lab, level, v), text: lab.text ? pick(lab.text.presets, rand) : '' };
}

/** The settings a student needs to know: choices, the typed formula, and the numbers the working really uses. */
export function givens(lab: ModelLab, level: Level, r: Run, text: string, target: string, except?: string): Given[] {
  const need = new Set([target]);
  for (const c of [...r.chain].reverse()) if (need.has(c.key)) names(parse(c.expr)).forEach((n) => need.add(n));
  const list: Given[] = paramsAt(lab, level).filter((p) => p.key !== except && (p.options || need.has(p.key))).map((p) => (p.options
    ? { what: p.what, value: `=${p.options.find((o) => o.value === r.env[p.key])?.what ?? ''}` } // "=" marks a word to translate
    : { what: p.what, value: num(r.env[p.key]), unit: p.unit }));
  return lab.text ? [{ what: lab.text.what, value: show(parse(text)) }, ...list] : list;
}

const usable = (x: number, lab: ModelLab) => Number.isFinite(x) && (lab.anySize ? x !== 0 : Math.abs(x) > 1e-4 && Math.abs(x) < 1e7);

/** A question with an exact answer, drawn from the same formulas the lab runs on. */
export function drawQuestion(lab: ModelLab, level: Level, rand: Rand): Task {
  for (let i = 0; i < 400; i += 1) {
    const { v, text } = drawSettings(lab, level, rand);
    const r = run(lab, level, v, text);
    const open = lab.ask[level].filter((k) => r.chain.some((c) => c.key === k) && usable(r.env[k], lab));
    if (r.refused || !open.length) continue;
    const target = pick(open, rand);
    const c = r.chain.find((x) => x.key === target)!;
    const steps = working(r.chain, r.env, target);
    if (steps.some((s) => !usable(s.value, lab) && s.value !== 0)) continue;
    const given = givens(lab, level, r, text, target);
    return { given, find: { what: c.what, unit: c.unit }, steps, answer: r.env[target], settings: { ...v, ...(text ? { text } : {}) } };
  }
  throw new Error(`no question found for ${lab.id}`); // the tests draw many of each, so this cannot ship
}

/** What one change does to one result, computed on both sides; undefined when a side has no value. */
export function changeTask(lab: ModelLab, level: Level, v: Values, text: string, key: string, from: number, to: number, output: string): ChangeTask | undefined {
  const p = lab.params.find((q) => q.key === key);
  const a = run(lab, level, { ...v, [key]: from }, text);
  const b = run(lab, level, { ...v, [key]: to }, text);
  const out = a.chain.find((c) => c.key === output);
  // the same formula on both sides: otherwise the working of "before" would not explain "after"
  if (!p || !out || a.refused || b.refused || !b.chain.some((d) => d.key === output && d.expr === out.expr)) return undefined;
  return {
    keys: { param: key, output }, param: { what: p.what, unit: p.unit, from, to }, output: { what: out.what, unit: out.unit }, before: a.env[output], after: b.env[output],
    change: direction(a.env[output], b.env[output]), others: givens(lab, level, a, text, output, key), stepsBefore: working(a.chain, a.env, output), stepsAfter: working(b.chain, b.env, output),
    settings: { ...v, [key]: from, ...(text ? { text } : {}) },
  };
}

/** A prediction: one parameter changes, the rest stay; the engine computes both sides. */
export function drawChange(lab: ModelLab, level: Level, rand: Rand): ChangeTask {
  for (let i = 0; i < 400; i += 1) {
    const { v, text } = drawSettings(lab, level, rand);
    const p = pick(paramsAt(lab, level).filter((q) => !q.options && !q.steady), rand);
    const mid = (p.min + p.max) / 2;
    const from = drawValue(p, rand);
    const to = from <= mid && from > 0 && from * 2 <= p.max ? from * 2 : drawValue(p, rand); // doubling is easy to reason about
    if (from === to) continue;
    const tasks = lab.ask[level].map((k) => changeTask(lab, level, v, text, p.key, from, to, k))
      .filter((x): x is ChangeTask => x !== undefined && usable(x.before, lab) && usable(x.after, lab));
    if (!tasks.length) continue;
    const task = pick(tasks, rand);
    if (task.change === 'same' && rand() < 0.75) continue; // "it stays the same" is a good surprise, but a rare one
    return task;
  }
  throw new Error(`no prediction found for ${lab.id}`);
}
