/**
 * LabSpec (17R) in TypeScript: the same strict rules as `backend/app/labs/spec.py`. A lab designed by the AI is data
 * only. It is checked again here before anything is drawn, and every number on the page is computed from it by our own
 * maths language (`expr.ts`). Both sides run `specCases.json`.
 */
import { evaluate, ExprError, isReserved, names, parse, tryEvaluate, type Values } from './expr';

export type Level = 'easy' | 'moderate' | 'difficult' | 'advanced';
export const LEVELS: Level[] = ['easy', 'moderate', 'difficult', 'advanced'];

export interface SpecParam { key: string; label: string; unit: string; min: number; max: number; step: number; default: number }
export interface SpecOutput { key: string; label: string; unit: string; expr: string; cite?: string | null }
export interface SpecPlot {
  x: { key: string; label: string; unit: string; start: string; end: string };
  y_label: string; y_unit: string; series: { label: string; expr: string }[];
}
export interface SpecStep { title: string; text: string; cite?: string | null; nodes: string[]; output?: string | null }
export interface SpecDiagram {
  kind: 'flow' | 'cycle' | 'layers' | 'tree' | 'sequence';
  nodes: { id: string; label: string }[];
  edges: { source: string; target: string; label: string }[];
}
export interface SpecExample { values: Record<string, number>; output: string; expected: number; cite?: string | null }
export interface SpecQuestion { param: string; start: number; end: number; output: string }
export interface LabSpec {
  version: 1; kind: 'model' | 'process'; title: string; level: Level; learn: string[]; observe: string[]; assumptions: string[];
  params: SpecParam[]; outputs: SpecOutput[]; plot: SpecPlot | null; steps: SpecStep[]; diagram: SpecDiagram | null;
  examples: SpecExample[]; predict: SpecQuestion[];
}

export class SpecError extends Error {}

type Obj = Record<string, unknown>;
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,11}$/;
const REF = /^S[0-9]{1,2}$/;
const NODE = /^[A-Za-z0-9_]{1,20}$/;
const MAX_STEPS = 2000;

function fail(where: string, why: string): never { throw new SpecError(`${where}: ${why}`); }

function obj(v: unknown, where: string, allowed: string[] | null): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(where, 'should be an object');
  const extra = allowed && Object.keys(v).find((k) => !allowed.includes(k));
  if (extra) fail(where, `${extra} is not allowed here`);
  return v as Obj;
}
function text(v: unknown, where: string, min: number, max: number): string {
  if (typeof v !== 'string') return fail(where, 'should be text');
  const s = v.trim();
  if (s.length < min || s.length > max) fail(where, 'text too short or too long');
  return s;
}
function match(v: unknown, where: string, re: RegExp): string {
  if (typeof v !== 'string' || !re.test(v)) return fail(where, 'is not a valid name');
  return v;
}
function unit(v: unknown, where: string): string {
  if (v === undefined) return '';
  if (typeof v !== 'string' || v.length > 16) return fail(where, 'is not a valid unit');
  return v;
}
function number(v: unknown, where: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e12) return fail(where, 'should be a number');
  return v;
}
function list<T>(v: unknown, where: string, min: number, max: number, item: (x: unknown, w: string) => T): T[] {
  if (v === undefined && min === 0) return [];
  if (!Array.isArray(v)) return fail(where, 'should be a list');
  if (v.length < min || v.length > max) fail(where, 'too few or too many');
  return v.map((x, i) => item(x, `${where}.${i}`));
}
const optional = (v: unknown, where: string, re: RegExp) => (v === undefined || v === null ? null : match(v, where, re));
const label = (v: unknown, w: string) => text(v, w, 1, 80);
const line = (v: unknown, w: string) => text(v, w, 3, 300);
function formula(v: unknown, where: string): string {
  if (typeof v !== 'string' || v.length < 1 || v.length > 400) return fail(where, 'should be a formula');
  return v;
}
function oneOf<T extends string>(v: unknown, where: string, allowed: readonly T[]): T {
  if (!allowed.includes(v as T)) fail(where, 'is not one of the choices');
  return v as T;
}

function param(v: unknown, w: string): SpecParam {
  const o = obj(v, w, ['key', 'label', 'unit', 'min', 'max', 'step', 'default']);
  const p = {
    key: match(o.key, `${w}.key`, KEY), label: label(o.label, `${w}.label`), unit: unit(o.unit, `${w}.unit`),
    min: number(o.min, `${w}.min`), max: number(o.max, `${w}.max`), step: number(o.step, `${w}.step`), default: number(o.default, `${w}.default`),
  };
  if (!(p.min < p.max)) fail(w, 'the smallest value must be below the largest');
  if (!(p.step > 0 && p.step <= p.max - p.min) || (p.max - p.min) / p.step > MAX_STEPS) fail(w, 'the step does not fit the range');
  if (!(p.default >= p.min && p.default <= p.max)) fail(w, 'the starting value is outside the range');
  return p;
}

function readPlot(v: unknown): SpecPlot | null {
  if (v === undefined || v === null) return null;
  const o = obj(v, 'plot', ['x', 'y_label', 'y_unit', 'series']);
  const x = obj(o.x, 'plot.x', ['key', 'label', 'unit', 'start', 'end']);
  return {
    x: {
      key: match(x.key, 'plot.x.key', KEY), label: label(x.label, 'plot.x.label'), unit: unit(x.unit, 'plot.x.unit'),
      start: formula(x.start, 'plot.x.start'), end: formula(x.end, 'plot.x.end'),
    },
    y_label: label(o.y_label, 'plot.y_label'), y_unit: unit(o.y_unit, 'plot.y_unit'),
    series: list(o.series, 'plot.series', 1, 4, (s, w) => {
      const q = obj(s, w, ['label', 'expr']);
      return { label: label(q.label, `${w}.label`), expr: formula(q.expr, `${w}.expr`) };
    }),
  };
}

function readDiagram(v: unknown): SpecDiagram | null {
  if (v === undefined || v === null) return null;
  const o = obj(v, 'diagram', ['kind', 'nodes', 'edges']);
  const out: SpecDiagram = {
    kind: oneOf(o.kind, 'diagram.kind', ['flow', 'cycle', 'layers', 'tree', 'sequence'] as const),
    nodes: list(o.nodes, 'diagram.nodes', 2, 14, (n, w) => {
      const q = obj(n, w, ['id', 'label']);
      return { id: match(q.id, `${w}.id`, NODE), label: label(q.label, `${w}.label`) };
    }),
    edges: list(o.edges, 'diagram.edges', 0, 24, (n, w) => {
      const q = obj(n, w, ['source', 'target', 'label']);
      return {
        source: match(q.source, `${w}.source`, NODE), target: match(q.target, `${w}.target`, NODE),
        label: q.label === undefined ? '' : text(q.label, `${w}.label`, 0, 60),
      };
    }),
  };
  const ids = new Set(out.nodes.map((n) => n.id));
  if (ids.size !== out.nodes.length) fail('diagram', 'two parts of the diagram have the same id');
  if (out.edges.some((e) => !ids.has(e.source) || !ids.has(e.target))) fail('diagram', 'an arrow points to a part that is not there');
  return out;
}

function uses(source: string, known: Set<string>, where: string): void {
  let found: Set<string>;
  try {
    found = names(parse(source));
  } catch (err) {
    if (err instanceof ExprError) return fail(where, `formula not understood (${err.code})`);
    throw err;
  }
  const unknown = [...found].sort().find((n) => !known.has(n));
  if (unknown) fail(where, `formula uses ${unknown}, which is not in the lab`);
}

/** Raw JSON to a LabSpec, or SpecError with the first problem. */
export function readSpec(raw: unknown): LabSpec {
  const o = obj(raw, 'lab', ['version', 'kind', 'title', 'level', 'learn', 'observe', 'assumptions', 'params', 'outputs',
    'plot', 'steps', 'diagram', 'examples', 'predict']);
  if (o.version !== undefined && o.version !== 1) fail('version', 'is not supported');
  const spec: LabSpec = {
    version: 1,
    kind: oneOf(o.kind, 'kind', ['model', 'process'] as const),
    title: label(o.title, 'title'),
    level: oneOf(o.level, 'level', LEVELS),
    learn: list(o.learn, 'learn', 1, 4, line),
    observe: list(o.observe, 'observe', 1, 5, line),
    assumptions: list(o.assumptions, 'assumptions', 0, 4, line),
    params: list(o.params, 'params', 0, 6, param),
    outputs: list(o.outputs, 'outputs', 0, 6, (v, w) => {
      const q = obj(v, w, ['key', 'label', 'unit', 'expr', 'cite']);
      return {
        key: match(q.key, `${w}.key`, KEY), label: label(q.label, `${w}.label`), unit: unit(q.unit, `${w}.unit`),
        expr: formula(q.expr, `${w}.expr`), cite: optional(q.cite, `${w}.cite`, REF),
      };
    }),
    plot: readPlot(o.plot),
    steps: list(o.steps, 'steps', 2, 10, (v, w) => {
      const q = obj(v, w, ['title', 'text', 'cite', 'nodes', 'output']);
      return {
        title: label(q.title, `${w}.title`), text: line(q.text, `${w}.text`), cite: optional(q.cite, `${w}.cite`, REF),
        nodes: list(q.nodes, `${w}.nodes`, 0, 6, (n, nw) => match(n, nw, NODE)), output: optional(q.output, `${w}.output`, KEY),
      };
    }),
    diagram: readDiagram(o.diagram),
    examples: list(o.examples, 'examples', 0, 3, (v, w) => {
      const q = obj(v, w, ['values', 'output', 'expected', 'cite']);
      const entries = Object.entries(obj(q.values, `${w}.values`, null));
      if (entries.length < 1 || entries.length > 8) fail(`${w}.values`, 'too few or too many');
      return {
        values: Object.fromEntries(entries.map(([k, x]) => [match(k, `${w}.values`, KEY), number(x, `${w}.values.${k}`)])),
        output: match(q.output, `${w}.output`, KEY), expected: number(q.expected, `${w}.expected`), cite: optional(q.cite, `${w}.cite`, REF),
      };
    }),
    predict: list(o.predict, 'predict', 0, 4, (v, w) => {
      const q = obj(v, w, ['param', 'start', 'end', 'output']);
      const out = {
        param: match(q.param, `${w}.param`, KEY), start: number(q.start, `${w}.start`), end: number(q.end, `${w}.end`),
        output: match(q.output, `${w}.output`, KEY),
      };
      if (out.start === out.end) fail(w, 'the prediction changes nothing');
      return out;
    }),
  };
  fitsTogether(spec);
  return spec;
}

function fitsTogether(spec: LabSpec): void {
  if (spec.kind === 'process') {
    if (spec.params.length || spec.outputs.length || spec.plot || spec.examples.length || spec.predict.length) fail('lab', 'a process has no calculation');
    if (!spec.diagram) fail('lab', 'a process needs a diagram');
  } else if (!spec.params.length || !spec.outputs.length) fail('lab', 'a model needs parameters and outputs');
  const keys = [...spec.params.map((p) => p.key), ...spec.outputs.map((x) => x.key), ...(spec.plot ? [spec.plot.x.key] : [])];
  if (new Set(keys).size !== keys.length) fail('lab', 'two things have the same short name');
  const taken = keys.find(isReserved);
  if (taken) fail('lab', `${taken} already means something in the maths language`);
  const known = new Set(spec.params.map((p) => p.key));
  for (const x of spec.outputs) {
    uses(x.expr, known, 'outputs');
    known.add(x.key);
  }
  if (spec.plot) {
    uses(spec.plot.x.start, known, 'plot');
    uses(spec.plot.x.end, known, 'plot');
    const inside = new Set([...known, spec.plot.x.key]);
    spec.plot.series.forEach((s) => uses(s.expr, inside, 'plot'));
  }
  const params = new Map(spec.params.map((p) => [p.key, p]));
  const outputs = new Set(spec.outputs.map((x) => x.key));
  for (const x of spec.examples) {
    if (Object.keys(x.values).some((k) => !params.has(k)) || !outputs.has(x.output)) fail('examples', 'an example names something that is not in the lab');
  }
  for (const q of spec.predict) {
    const p = params.get(q.param);
    if (!p || !outputs.has(q.output)) return fail('predict', 'a prediction names something that is not in the lab');
    if ([q.start, q.end].some((v) => v < p.min || v > p.max)) fail('predict', 'a prediction leaves the range');
  }
  const boxes = new Set(spec.diagram?.nodes.map((n) => n.id) ?? []);
  for (const s of spec.steps) {
    if (s.nodes.some((n) => !boxes.has(n))) fail('steps', 'a step lights up a part that is not in the diagram');
    if (s.output && !outputs.has(s.output)) fail('steps', 'a step names an output that is not in the lab');
  }
}

/** Every parameter and output for these settings (missing parameters take their starting value). Throws ExprError. */
export function computeSpec(spec: LabSpec, values: Values): Values {
  const env: Values = Object.fromEntries(spec.params.map((p) => [p.key, values[p.key] ?? p.default]));
  for (const o of spec.outputs) env[o.key] = evaluate(parse(o.expr), env);
  return env;
}

export interface Line { label: string; y: (number | null)[] }

/** The graph lines for these settings: null where a formula has no value. */
export function plotSpec(spec: LabSpec, values: Values, points = 160): { x: number[]; series: Line[] } | null {
  if (!spec.plot) return null;
  const env = computeSpec(spec, values);
  const start = tryEvaluate(parse(spec.plot.x.start), env);
  const end = tryEvaluate(parse(spec.plot.x.end), env);
  if (start === null || end === null || !(start < end)) return null;
  const key = spec.plot.x.key;
  const x = Array.from({ length: points + 1 }, (_, i) => start + ((end - start) * i) / points);
  return {
    x,
    series: spec.plot.series.map((s) => {
      const tree = parse(s.expr);
      return { label: s.label, y: x.map((v) => tryEvaluate(tree, { ...env, [key]: v })) };
    }),
  };
}

export type Change = 'up' | 'down' | 'same';
export function direction(before: number, after: number): Change {
  if (Math.abs(after - before) <= 1e-9 * Math.max(Math.abs(before), Math.abs(after), 1e-300)) return 'same';
  return after > before ? 'up' : 'down';
}
