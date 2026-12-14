/** A map as JSON, Markdown, SVG or PNG. The picture is drawn here (SVG, then a canvas): no extra package. */
import { NODE_WIDTH, nodeHeight, tree, TREE_KINDS, wrapLabel } from './graph';
import type { EdgeKind, MapGraph, MapNode, NodeType, Proof } from './types';

export type T = (key: string, opts?: Record<string, unknown>) => string;

/** Light theme colours (the values of the design tokens: a saved picture cannot read CSS variables). */
const FILL: Record<NodeType, [fill: string, border: string]> = {
  subject: ['#2F6DB5', '#245A9B'], unit: ['#DCEBFA', '#2F6DB5'], topic: ['#FFFFFF', '#2F6DB5'],
  concept: ['#F7FAFF', '#526B84'], paper: ['#E8F6EE', '#1E7A4F'], own: ['#FFF8E6', '#8A5A00'],
};
export const EDGE_STYLE: Record<EdgeKind, { colour: string; dash?: string }> = {
  part_of: { colour: '#8FA9C4' }, example_of: { colour: '#526B84', dash: '2 4' }, prerequisite: { colour: '#2F6DB5' },
  contrasts_with: { colour: '#A13D2D', dash: '7 4' }, related: { colour: '#8A5A00', dash: '1 5' },
  comes_up_in: { colour: '#B4C6DA', dash: '3 3' }, research: { colour: '#1E7A4F', dash: '7 4' },
};

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

export function fileName(title: string, ending: string): string {
  return `${title.replace(/[^\p{L}\p{M}\p{N}\- ]+/gu, '').trim().replace(/\s+/g, '_') || 'map'}.${ending}`;
}

function where(p: Proof, t: T): string {
  const pages = p.page_from ? `, ${t('maps.page_n', { page: p.page_to && p.page_to !== p.page_from ? `${p.page_from}-${p.page_to}` : p.page_from })}` : '';
  return `${p.title ?? ''}${pages}${p.url ? ` ${p.url}` : ''}`.trim();
}

/** "Stacks" is part of "Linear structures" ... in the reader's language. */
export function edgeSentence(kind: EdgeKind, from: string, to: string, t: T): string {
  return t(`maps.says_${kind}`, { from, to });
}

export function toJson(title: string, graph: MapGraph): string {
  return JSON.stringify({ app: 'Nexora', kind: 'concept map', title, nodes: graph.nodes, edges: graph.edges }, null, 2);
}

/** The branches as a list, then the other links as sentences with the words that prove them. */
export function toMarkdown(title: string, graph: MapGraph, t: T): string {
  const { roots, children } = tree(graph);
  const lines = [`# ${title}`, ''];
  const walk = (n: MapNode, depth: number) => {
    lines.push(`${'  '.repeat(depth)}- ${n.label}${n.url ? ` (${n.url})` : ''}${n.note ? `: ${n.note.replace(/\s+/g, ' ')}` : ''}`);
    (children.get(n.id) ?? []).forEach((c) => walk(c, depth + 1));
  };
  roots.forEach((r) => walk(r, 0));
  const name = new Map(graph.nodes.map((n) => [n.id, n.label]));
  const links = graph.edges.filter((e) => !TREE_KINDS.has(e.kind) || e.evidence?.length);
  if (links.length) {
    lines.push('', `## ${t('maps.links')}`, '');
    for (const e of links) {
      lines.push(`- ${edgeSentence(e.kind, name.get(e.source) ?? '', name.get(e.target) ?? '', t)}`);
      for (const p of e.evidence ?? []) lines.push(`  > "${p.quote}" (${where(p, t)})`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** The map as a standalone SVG picture, every node where it stands on the screen. */
export function toSvg(title: string, graph: MapGraph, t: T): { svg: string; width: number; height: number } {
  const pad = 40;
  const boxes = new Map(graph.nodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0, h: nodeHeight(n.label), n }]));
  const all = [...boxes.values()];
  const left = Math.min(0, ...all.map((b) => b.x)) - pad;
  const top = Math.min(0, ...all.map((b) => b.y)) - pad - 30;
  const width = Math.max(320, Math.max(0, ...all.map((b) => b.x + NODE_WIDTH)) + pad - left);
  const height = Math.max(160, Math.max(0, ...all.map((b) => b.y + b.h)) + pad - top);
  const edges = graph.edges.flatMap((e) => {
    const branch = TREE_KINDS.has(e.kind); // branches are drawn from the parent to the child, as on the screen
    const a = boxes.get(branch ? e.target : e.source);
    const b = boxes.get(branch ? e.source : e.target);
    if (!a || !b) return [];
    const [x1, y1, x2, y2] = [a.x + NODE_WIDTH, a.y + a.h / 2, b.x, b.y + b.h / 2];
    const bend = Math.max(30, Math.abs(x2 - x1) / 2);
    const s = EDGE_STYLE[e.kind];
    const label = e.kind === 'part_of' ? '' : `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 4}" font-size="11" text-anchor="middle" fill="${s.colour}" stroke="#FFFFFF" stroke-width="3" paint-order="stroke">${xml(t(`maps.kind_${e.kind}`))}</text>`;
    const arrow = e.kind === 'prerequisite' ? ' marker-end="url(#first)"' : '';
    return [`<path d="M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}" fill="none" stroke="${s.colour}" stroke-width="${e.kind === 'prerequisite' ? 2 : 1.5}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}${arrow}/>${label}`];
  });
  const nodes = all.map(({ x, y, h, n }) => {
    const [fill, border] = FILL[n.type];
    const text = wrapLabel(n.label).map((line, i) => `<tspan x="${x + NODE_WIDTH / 2}" y="${y + 25 + i * 18}">${xml(line)}</tspan>`).join('');
    return `<rect x="${x}" y="${y}" width="${NODE_WIDTH}" height="${h}" rx="10" fill="${fill}" stroke="${border}" stroke-width="1.5"/>`
      + `<text font-size="13" text-anchor="middle" fill="${n.type === 'subject' ? '#FFFFFF' : '#17324D'}">${text}</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}" font-family="Inter, 'Noto Sans Tamil', 'Noto Sans Telugu', 'Nirmala UI', sans-serif">`
    + '<defs><marker id="first" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#2F6DB5"/></marker></defs>'
    + `<rect x="${left}" y="${top}" width="${width}" height="${height}" fill="#FFFFFF"/>`
    + `<text x="${left + pad}" y="${top + 30}" font-size="18" font-weight="600" fill="#17324D">${xml(title)}</text>${edges.join('')}${nodes.join('')}</svg>`;
  return { svg, width, height };
}

const MAX_SIDE = 8000; // browsers refuse larger canvases

export async function toPng(title: string, graph: MapGraph, t: T): Promise<Blob> {
  const { svg, width, height } = toSvg(title, graph, t);
  const scale = Math.min(2, MAX_SIDE / width, MAX_SIDE / height);
  const image = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('picture'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('picture');
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/png'); });
    if (!blob) throw new Error('picture');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
