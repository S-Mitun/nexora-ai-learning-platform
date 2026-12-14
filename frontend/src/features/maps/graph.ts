/** Pure helpers for the map editor: tree, hiding, editing, layout. No React, no server. */
import * as dagre from '@dagrejs/dagre';
import type { EdgeKind, Expansion, MapEdge, MapGraph, MapNode } from './types';

/** Links that make a branch: "child part of parent". The others connect branches. */
export const TREE_KINDS: ReadonlySet<EdgeKind> = new Set(['part_of', 'example_of', 'comes_up_in', 'research']);
export const EDGE_KINDS: EdgeKind[] = ['part_of', 'example_of', 'prerequisite', 'contrasts_with', 'related', 'comes_up_in', 'research'];
/** The kinds a student can draw (the other two are only made by Nexora). */
export const DRAW_KINDS: EdgeKind[] = ['part_of', 'example_of', 'prerequisite', 'contrasts_with', 'related'];

export const NODE_WIDTH = 190;
const CHARS_PER_LINE = 24;

/** The label broken into lines that fit a node (also used for the picture). */
export function wrapLabel(label: string, max = CHARS_PER_LINE, lines = 4): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of label.split(/\s+/)) {
    const parts = word.length > max ? word.match(new RegExp(`.{1,${max}}`, 'gu')) ?? [word] : [word];
    for (const part of parts) {
      if (line && line.length + 1 + part.length > max) { out.push(line); line = part; } else line = line ? `${line} ${part}` : part;
    }
  }
  if (line) out.push(line);
  if (out.length <= lines) return out;
  return [...out.slice(0, lines - 1), `${out[lines - 1].slice(0, max - 3)}...`];
}

export const nodeHeight = (label: string) => 22 + wrapLabel(label).length * 18;

/** Places every node with dagre: branches grow to the right, what comes first stands before what needs it. */
export function layout(graph: MapGraph): MapGraph {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', nodesep: 18, ranksep: 70, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of graph.nodes) g.setNode(n.id, { width: NODE_WIDTH, height: nodeHeight(n.label) });
  const branched = new Set<string>();
  for (const e of graph.edges) {
    if (!TREE_KINDS.has(e.kind)) continue;
    g.setEdge(e.target, e.source, { weight: 3 });
    branched.add(e.source).add(e.target);
  }
  for (const e of graph.edges) {
    if (TREE_KINDS.has(e.kind) || g.hasEdge(e.source, e.target) || g.hasEdge(e.target, e.source)) continue;
    // a link between two placed branches must not pull them apart; one that holds a loose idea places it
    if (branched.has(e.source) && branched.has(e.target) && e.kind !== 'prerequisite') continue;
    g.setEdge(e.source, e.target, { weight: 0.5 });
  }
  dagre.layout(g);
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const at = g.node(n.id) as { x?: number; y?: number } | undefined;
      const height = nodeHeight(n.label);
      return { ...n, x: Math.round((at?.x ?? 0) - NODE_WIDTH / 2), y: Math.round((at?.y ?? 0) - height / 2) };
    }),
  };
}

export const placed = (graph: MapGraph) => graph.nodes.every((n) => typeof n.x === 'number' && typeof n.y === 'number');

/** parent → children along the branch links (each idea once, under its first parent; circles are cut). */
export function tree(graph: MapGraph): { roots: MapNode[]; children: Map<string, MapNode[]> } {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const parent = new Map<string, string>();
  const above = (id: string, target: string): boolean => {
    for (let at: string | undefined = id, i = 0; at && i < graph.nodes.length + 1; at = parent.get(at), i += 1) if (at === target) return true;
    return false;
  };
  for (const e of graph.edges) {
    if (!TREE_KINDS.has(e.kind) || parent.has(e.source) || !byId.has(e.source) || !byId.has(e.target)) continue;
    if (!above(e.target, e.source)) parent.set(e.source, e.target);
  }
  const children = new Map<string, MapNode[]>();
  const roots: MapNode[] = [];
  for (const n of graph.nodes) {
    const p = parent.get(n.id);
    if (p) children.set(p, [...(children.get(p) ?? []), n]);
    else roots.push(n);
  }
  return { roots, children };
}

/** Everything below a node. */
export function below(graph: MapGraph, id: string): Set<string> {
  const { children } = tree(graph);
  const out = new Set<string>();
  const queue = [...(children.get(id) ?? [])];
  while (queue.length) {
    const n = queue.pop()!;
    if (out.has(n.id)) continue;
    out.add(n.id);
    queue.push(...(children.get(n.id) ?? []));
  }
  return out;
}

export function hiddenBy(graph: MapGraph, closed: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const id of closed) for (const x of below(graph, id)) out.add(x);
  return out;
}

/** The syllabus topic an idea belongs to: itself, or the nearest one above it. */
export function topicOf(graph: MapGraph, id: string, fallback: string | null): string | null {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const at = queue.shift()!;
    if (seen.has(at)) continue;
    seen.add(at);
    const node = byId.get(at);
    if (node?.type === 'topic' && node.ref_id) return node.ref_id;
    for (const e of graph.edges) if (e.source === at && TREE_KINDS.has(e.kind)) queue.push(e.target);
  }
  return fallback;
}

let made = 0;
export const newId = () => `m-${Date.now().toString(36)}${(made++).toString(36)}`;
const edgeKey = (e: Pick<MapEdge, 'source' | 'target' | 'kind'>) => `${e.source}|${e.target}|${e.kind}`;

/** A new idea of the student, next to the node it belongs to. */
export function addNode(graph: MapGraph, label: string, parentId?: string): { graph: MapGraph; id: string } {
  const id = newId();
  const parent = graph.nodes.find((n) => n.id === parentId);
  const siblings = parent ? graph.edges.filter((e) => e.target === parent.id && TREE_KINDS.has(e.kind)).length : graph.nodes.length;
  const node: MapNode = { id, label: label.trim().slice(0, 200), type: 'own', origin: 'mine',
    x: (parent?.x ?? 0) + (parent ? NODE_WIDTH + 70 : 0), y: (parent?.y ?? 0) + siblings * 48 };
  const edges = parent ? [...graph.edges, { id: newId(), source: id, target: parent.id, kind: 'part_of' as const, origin: 'mine' as const }] : graph.edges;
  return { id, graph: { nodes: [...graph.nodes, node], edges } };
}

/** New words for a node. An AI idea whose words the student changes is the student's own from then on. */
export function renameNode(graph: MapGraph, id: string, label: string): MapGraph {
  const text = label.trim().slice(0, 200);
  if (!text) return graph;
  return { ...graph, nodes: graph.nodes.map((n) => {
    if (n.id !== id || n.label === text) return n;
    return n.origin === 'ai' || n.origin === 'phrase'
      ? { ...n, evidence: undefined, label: text, type: 'own', origin: 'mine' } : { ...n, label: text };
  }) };
}

export function removeNode(graph: MapGraph, id: string): MapGraph {
  return { nodes: graph.nodes.filter((n) => n.id !== id), edges: graph.edges.filter((e) => e.source !== id && e.target !== id) };
}

export const removeEdge = (graph: MapGraph, id: string): MapGraph => ({ ...graph, edges: graph.edges.filter((e) => e.id !== id) });

export function addEdge(graph: MapGraph, source: string, target: string, kind: EdgeKind): MapGraph {
  if (source === target || graph.edges.some((e) => edgeKey(e) === `${source}|${target}|${kind}`)) return graph;
  return { ...graph, edges: [...graph.edges, { id: newId(), source, target, kind, origin: 'mine' }] };
}

/** Adds what "Find more ideas" returned around one node; ideas already in the map are only linked. */
export function mergeExpansion(graph: MapGraph, centre: string, found: Expansion): { graph: MapGraph; added: number } {
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const byLabel = new Map(graph.nodes.map((n) => [words(n.label), n.id]));
  const ids = new Map<string, string>([['@', centre]]);
  const at = graph.nodes.find((n) => n.id === centre);
  const nodes = [...graph.nodes];
  for (const n of found.nodes) {
    const known = nodes.find((x) => x.id === n.id)?.id ?? byLabel.get(words(n.label));
    if (known) { ids.set(n.id, known); continue; }
    ids.set(n.id, n.id);
    nodes.push({ ...n, x: (at?.x ?? 0) + NODE_WIDTH + 70, y: (at?.y ?? 0) + (nodes.length - graph.nodes.length) * 56 });
  }
  const have = new Set(graph.edges.map(edgeKey));
  const edges = [...graph.edges];
  for (const e of found.edges) {
    const link = { ...e, source: ids.get(e.source) ?? e.source, target: ids.get(e.target) ?? e.target };
    if (link.source === link.target || have.has(edgeKey(link))) continue;
    have.add(edgeKey(link));
    edges.push({ ...link, id: newId() });
  }
  return { graph: { nodes, edges }, added: nodes.length - graph.nodes.length };
}
