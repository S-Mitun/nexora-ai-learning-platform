/**
 * Diagrams for labs (17R) and later for Explore (18R): flow, layers, tree, cycle and sequence, drawn by us from plain
 * data (a list of parts and arrows). Nothing from the AI is drawn as HTML or SVG: labels are text only.
 */
import dagre from '@dagrejs/dagre';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SpecDiagram } from '../engine/spec';

interface Placed { id: string; lines: string[]; x: number; y: number; w: number; h: number }
interface Arrow { label: string; points: { x: number; y: number }[] }
export interface DiagramLayout { width: number; height: number; nodes: Placed[]; edges: Arrow[]; lifelines?: { x: number; y1: number; y2: number }[] }

const LINE = 17;

/** Breaks a label into short lines. Tamil and Telugu letters are wider, so their lines are shorter. */
export function wrap(text: string, max = 18): string[] {
  const limit = /[஀-౿]/.test(text) ? Math.round(max * 0.75) : max;
  const out: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + word.length + 1 <= limit) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out.length > 4 ? [...out.slice(0, 3), `${out[3]}…`] : out;
}

const size = (lines: string[]) => {
  const wide = /[஀-౿]/.test(lines.join('')) ? 10.5 : 7.6;
  return { w: Math.max(72, Math.max(...lines.map((l) => l.length)) * wide + 24), h: lines.length * LINE + 18 };
};

/** Where every part and arrow goes. Pure, so it is tested without a screen. */
export function layoutDiagram(d: SpecDiagram): DiagramLayout {
  const parts = d.nodes.map((n) => { const lines = wrap(n.label); return { id: n.id, lines, ...size(lines) }; });
  if (d.kind === 'cycle') {
    const place = (r: number) => parts.map((p, i) => {
      const a = (2 * Math.PI * i) / parts.length - Math.PI / 2;
      return { ...p, x: r * 1.25 * Math.cos(a), y: r * Math.sin(a) };
    });
    const touching = (list: Placed[]) => list.some((a, i) => list.slice(i + 1).some((b) =>
      Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 14 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 22));
    let r = 80;
    while (r < 900 && touching(place(r))) r += 10; // a wider ring until the boxes have room for arrows
    const ring = place(r);
    const cx = Math.max(...ring.map((p) => Math.abs(p.x) + p.w / 2)) + 10;
    const cy = Math.max(...ring.map((p) => Math.abs(p.y) + p.h / 2)) + 10;
    const nodes = ring.map((p) => ({ ...p, x: p.x + cx, y: p.y + cy }));
    const links = d.edges.length ? d.edges : parts.map((p, i) => ({ source: p.id, target: parts[(i + 1) % parts.length].id, label: '' }));
    return { width: cx * 2, height: cy * 2, nodes, edges: links.map((e) => straight(nodes, e)) };
  }
  if (d.kind === 'sequence') {
    const gap = Math.max(130, Math.max(...parts.map((p) => p.w)) + 40);
    const nodes = parts.map((p, i) => ({ ...p, x: gap / 2 + i * gap, y: 30 }));
    const height = 80 + d.edges.length * 42 + 20;
    const at = (id: string) => nodes.find((n) => n.id === id)!.x;
    return {
      width: gap * parts.length, height, nodes,
      lifelines: nodes.map((n) => ({ x: n.x, y1: n.y + n.h / 2, y2: height - 10 })),
      edges: d.edges.map((e, i) => {
        const y = 84 + i * 42;
        const a = at(e.source);
        const b = at(e.target);
        return { label: e.label, points: a === b ? [{ x: a, y }, { x: a + 34, y }, { x: a + 34, y: y + 16 }, { x: a, y: y + 16 }] : [{ x: a, y }, { x: b, y }] };
      }),
    };
  }
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: d.kind === 'flow' && parts.length <= 4 ? 'LR' : 'TB', nodesep: 26, ranksep: 46, marginx: 10, marginy: 10 });
  g.setDefaultEdgeLabel(() => ({}));
  parts.forEach((p) => g.setNode(p.id, { width: p.w, height: p.h }));
  // layers without arrows still stack in the order given
  const links = d.edges.length || d.kind !== 'layers' ? d.edges : parts.slice(1).map((p, i) => ({ source: parts[i].id, target: p.id, label: '' }));
  links.forEach((e, i) => g.setEdge(e.source, e.target, { width: e.label.length * 6.5, height: e.label ? 16 : 0, labelpos: 'c' }, `e${i}`));
  dagre.layout(g);
  const graph = g.graph() as { width?: number; height?: number };
  return {
    width: graph.width ?? 300, height: graph.height ?? 100,
    nodes: parts.map((p) => { const n = g.node(p.id) as { x: number; y: number }; return { ...p, x: n.x, y: n.y }; }),
    edges: links.map((e, i) => ({ label: e.label, points: (g.edge(e.source, e.target, `e${i}`) as { points: { x: number; y: number }[] }).points })),
  };
}

/** A straight arrow between two boxes, cut at their edges. */
function straight(nodes: Placed[], e: { source: string; target: string; label: string }): Arrow {
  const a = nodes.find((n) => n.id === e.source)!;
  const b = nodes.find((n) => n.id === e.target)!;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const cut = (n: Placed) => Math.min(n.w / 2 / Math.max(Math.abs(dx), 1e-6), n.h / 2 / Math.max(Math.abs(dy), 1e-6), 0.5);
  return { label: e.label, points: [{ x: a.x + dx * cut(a), y: a.y + dy * cut(a) }, { x: b.x - dx * cut(b), y: b.y - dy * cut(b) }] };
}

export function Diagram({ diagram, lit = [], label }: { diagram: SpecDiagram; lit?: string[]; label: string }) {
  const { t } = useTranslation();
  const place = useMemo(() => layoutDiagram(diagram), [diagram]);
  const name = (id: string) => diagram.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <figure className="space-y-2">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${place.width} ${place.height}`} role="img" aria-label={label} className="mx-auto block h-auto"
             style={{ width: place.width, maxWidth: place.width > 520 ? undefined : '100%', minWidth: Math.min(place.width, 320) }}>
          <defs>
            <marker id="lab-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="#526B84" />
            </marker>
          </defs>
          {place.lifelines?.map((l, i) => <line key={i} x1={l.x} x2={l.x} y1={l.y1} y2={l.y2} stroke="#D7E5F5" strokeWidth={2} strokeDasharray="5 5" />)}
          {place.edges.map((e, i) => {
            const mid = e.points.length === 2
              ? { x: (e.points[0].x + e.points[1].x) / 2, y: (e.points[0].y + e.points[1].y) / 2 - 4 }
              : e.points[Math.floor(e.points.length / 2)];
            return (
              <g key={i}>
                <path d={e.points.map((p, j) => `${j ? 'L' : 'M'}${p.x} ${p.y}`).join('')} fill="none" stroke="#526B84" strokeWidth={1.5} markerEnd="url(#lab-arrow)" />
                {e.label && <text x={mid.x} y={mid.y} textAnchor="middle" fontSize={11} fill="#17324D" stroke="#FFFFFF" strokeWidth={4} paintOrder="stroke">{e.label}</text>}
              </g>
            );
          })}
          {place.nodes.map((n) => {
            const on = lit.includes(n.id);
            return (
              <g key={n.id} data-lit={on || undefined}>
                <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx={10} fill={on ? '#DCEBFA' : '#F7FAFF'} stroke={on ? '#2F6DB5' : '#B9CFE6'} strokeWidth={on ? 2.5 : 1.25} />
                {n.lines.map((l, i) => (
                  <text key={i} x={n.x} y={n.y - ((n.lines.length - 1) * LINE) / 2 + i * LINE + 4.5} textAnchor="middle" fontSize={13} fontWeight={on ? 600 : 400} fill="#17324D">{l}</text>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
      <details className="text-xs text-nexora-text-secondary">
        <summary className="cursor-pointer">{t('labs.ui.as_text')}</summary>
        <ul className="mt-1 list-disc pl-5">
          {diagram.edges.length
            ? diagram.edges.map((e, i) => <li key={i}>{name(e.source)} → {name(e.target)}{e.label && `: ${e.label}`}</li>)
            : diagram.nodes.map((n) => <li key={n.id}>{n.label}</li>)}
        </ul>
      </details>
    </figure>
  );
}
