/** A checked LabSpec as a formula lab: the same sliders, working, predictions and questions as the built-in labs. */
import { evaluate, parse, type Values } from './expr';
import type { Graph, ModelLab } from './model';
import { LEVELS, plotSpec, type LabSpec, type Level } from './spec';

const said = (label: string) => `~${label}`; // plain text from the spec, not a key of our word list

/** With no graph in the plan: the last output against the first parameter. */
function ownGraph(spec: LabSpec, env: Values): Graph {
  const p = spec.params[0];
  const out = spec.outputs[spec.outputs.length - 1];
  const at = (x: number): number | null => {
    const v: Values = { ...Object.fromEntries(spec.params.map((q) => [q.key, env[q.key]])), [p.key]: x };
    try { for (const o of spec.outputs) v[o.key] = evaluate(parse(o.expr), v); return v[out.key]; } catch { return null; }
  };
  return {
    x: { what: said(p.label), unit: p.unit }, y: { what: said(out.label), unit: out.unit },
    series: [{ what: said(out.label), points: Array.from({ length: 121 }, (_, i) => { const x = p.min + ((p.max - p.min) * i) / 120; return [x, at(x)] as [number, number | null]; }) }],
    marks: [{ x: env[p.key], y: env[out.key], what: 'now' }],
  };
}

export function labFromSpec(spec: LabSpec): ModelLab {
  const outputs = spec.outputs.map((o) => o.key);
  return {
    id: 'topic_lab', discipline: 'maths', anySize: true,
    params: spec.params.map((p) => ({ key: p.key, what: said(p.label), unit: p.unit || undefined, min: p.min, max: p.max, step: p.step, default: p.default })),
    chain: () => spec.outputs.map((o) => ({ key: o.key, what: said(o.label), unit: o.unit || undefined, expr: o.expr })),
    ask: Object.fromEntries(LEVELS.map((l) => [l, outputs])) as Record<Level, string[]>,
    graph: (env) => {
      const g = plotSpec(spec, env);
      if (!g || !spec.plot) return ownGraph(spec, env);
      return {
        x: { what: said(spec.plot.x.label), unit: spec.plot.x.unit }, y: { what: said(spec.plot.y_label), unit: spec.plot.y_unit },
        series: g.series.map((s) => ({ what: said(s.label), points: g.x.map((x, i) => [x, s.y[i]] as [number, number | null]) })),
      };
    },
  };
}
