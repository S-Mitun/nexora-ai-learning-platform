/** Pictures of the algorithm explainers: a map with roads, a tree of calls, a table, a hash table. */
import { useTranslation } from 'react-i18next';
import { cn } from '../../../lib/cn';
import type { TableState } from '../engine/dp';
import type { GraphState, Status } from '../engine/graph';
import type { HashState } from '../engine/hash';
import type { TreeState } from '../engine/recursion';
import { Chart, INK } from './Chart';

export interface ViewProps<S> { state: S; label: string }

const HOT = '#C2571A';   // what happens now
const GOOD = '#0E8A6A';  // the answer
const NODE: Record<Status, { fill: string; stroke: string; text: string; width: number; dash?: string }> = {
  new: { fill: INK.white, stroke: '#9DB3C9', text: INK.text, width: 1.5 },
  waiting: { fill: INK.fill, stroke: INK.primary, text: INK.text, width: 2, dash: '4 3' },
  now: { fill: HOT, stroke: INK.text, text: INK.white, width: 3 },
  done: { fill: INK.primary, stroke: INK.primary, text: INK.white, width: 2 },
};

export function GraphView({ state, label }: ViewProps<GraphState>) {
  const { t } = useTranslation();
  const { graph, status, tree, edge, path, labels, weighted } = state;
  const at = (id: string) => graph.nodes.find((n) => n.id === id)!;
  const same = (a: string, b: string, [p, q]: [string, string]) => (a === p && b === q) || (a === q && b === p);
  const xs = graph.nodes.map((n) => n.x);
  const ys = graph.nodes.map((n) => -n.y);
  const steps = path.slice(1).map((id, i) => [path[i], id] as [string, string]);
  return (
    <div className="space-y-2">
      <Chart quiet square x={[Math.min(...xs) - 1, Math.max(...xs) + 1]} y={[Math.min(...ys) - 1.1, Math.max(...ys) + 0.9]} label={label} height={330}>
        {({ px, py }) => (
          <>
            {graph.edges.map((e) => {
              const [a, b] = [at(e.a), at(e.b)];
              const onPath = steps.some((s) => same(e.a, e.b, s));
              const inTree = tree.some((s) => same(e.a, e.b, s));
              const now = edge && same(e.a, e.b, edge);
              const [mx, my] = [(px(a.x) + px(b.x)) / 2, (py(-a.y) + py(-b.y)) / 2];
              return (
                <g key={`${e.a}${e.b}`}>
                  <line x1={px(a.x)} y1={py(-a.y)} x2={px(b.x)} y2={py(-b.y)} stroke={onPath ? GOOD : now ? HOT : inTree ? INK.primary : '#B9CFE6'}
                        strokeWidth={onPath ? 7 : now ? 5 : inTree ? 3.5 : 1.5} />
                  {weighted && (
                    <>
                      <circle cx={mx} cy={my} r={10} fill={INK.white} />
                      <text x={mx} y={my + 4} textAnchor="middle" fontSize={12} fontWeight={600} fill={INK.soft}>{e.w}</text>
                    </>
                  )}
                </g>
              );
            })}
            {graph.nodes.map((n) => {
              const s = path.includes(n.id) ? { ...NODE.done, fill: GOOD, stroke: GOOD } : NODE[status[n.id]];
              return (
                <g key={n.id} data-status={status[n.id]}>
                  <circle cx={px(n.x)} cy={py(-n.y)} r={16} fill={s.fill} stroke={s.stroke} strokeWidth={s.width} strokeDasharray={s.dash} />
                  <text x={px(n.x)} y={py(-n.y) + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill={s.text}>{n.id}</text>
                  {labels[n.id] !== undefined && (
                    <text x={px(n.x)} y={py(-n.y) + 31} textAnchor="middle" fontSize={12} fontWeight={600} fill={INK.text} stroke={INK.white} strokeWidth={4} paintOrder="stroke">{labels[n.id]}</text>
                  )}
                </g>
              );
            })}
          </>
        )}
      </Chart>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-nexora-text-secondary">
        {(['new', 'waiting', 'now', 'done'] as const).map((k) => (
          <li key={k} className="inline-flex items-center gap-1.5">
            <svg width="16" height="16" aria-hidden><circle cx="8" cy="8" r="6" fill={NODE[k].fill} stroke={NODE[k].stroke} strokeWidth="2" strokeDasharray={NODE[k].dash ? '3 2' : undefined} /></svg>
            {t(`visuals.legend.${k}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TreeView({ state, label }: ViewProps<TreeState>) {
  const { calls, now, stack, width, depth } = state;
  const gap = width > 6 ? 74 : 110;
  const [w, h] = [Math.max(260, width * gap + 20), (depth + 1) * 74 + 10];
  const x = (v: number) => (w - (width - 1) * gap) / 2 + v * gap;
  const y = (d: number) => 30 + d * 74;
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="mx-auto block h-auto w-full" style={{ maxWidth: w, minWidth: Math.min(w, 420) }}>
        {calls.filter((c) => c.parent !== null).map((c) => (
          <line key={c.id} x1={x(calls[c.parent!].x)} y1={y(c.depth - 1) + 20} x2={x(c.x)} y2={y(c.depth) - 20} stroke={stack.includes(c.id) ? INK.primary : '#B9CFE6'} strokeWidth={stack.includes(c.id) ? 3 : 1.5} />
        ))}
        {calls.map((c) => {
          const here = c.id === now;
          const open = stack.includes(c.id);
          return (
            <g key={c.id}>
              <rect x={x(c.x) - 33} y={y(c.depth) - 20} width={66} height={40} rx={9} fill={here ? HOT : c.value !== null ? (c.known ? '#E6F4EF' : INK.fill) : INK.white}
                    stroke={here ? INK.text : open ? INK.primary : '#B9CFE6'} strokeWidth={here || open ? 2.5 : 1.25} strokeDasharray={c.known ? '4 3' : undefined} />
              <text x={x(c.x)} y={y(c.depth) - 3} textAnchor="middle" fontSize={12} fontWeight={600} fill={here ? INK.white : INK.text}>{c.label}</text>
              <text x={x(c.x)} y={y(c.depth) + 13} textAnchor="middle" fontSize={12} fill={here ? INK.white : INK.soft}>{c.value === null ? '…' : `= ${c.value}`}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function TableView({ state, label }: ViewProps<TableState>) {
  const { rows, cols, cells, now, from, path } = state;
  const has = (list: [number, number][], i: number, j: number) => list.some(([a, b]) => a === i && b === j);
  const look = (i: number, j: number) => {
    if (now?.[0] === i && now[1] === j) return 'border-nexora-text-main bg-[#C2571A] font-bold text-white';
    if (has(from, i, j)) return 'border-2 border-dashed border-nexora-primary bg-nexora-surface-highlight font-semibold text-nexora-text-main';
    if (has(path, i, j)) return 'border-2 border-[#0E8A6A] bg-[#E6F4EF] font-semibold text-nexora-text-main';
    return 'border-nexora-border bg-white text-nexora-text-secondary';
  };
  return (
    <div className="overflow-x-auto">
      <table className="mx-auto border-separate border-spacing-1 text-center tabular-nums" aria-label={label}>
        <thead>
          <tr><td />{cols.map((c, j) => <th key={j} scope="col" className={cn('min-w-[2.25rem] px-1 text-sm font-semibold text-nexora-text-main', now?.[1] === j && 'text-nexora-primary')}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <th scope="row" className={cn('whitespace-nowrap px-2 text-right text-sm font-semibold text-nexora-text-main', now?.[0] === i && 'text-nexora-primary')}>{r}</th>
              {cols.map((_, j) => <td key={j} data-cell={`${i}-${j}`} className={cn('h-9 rounded-md border text-sm', look(i, j))}>{cells[i][j] ?? ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HashView({ state, label }: ViewProps<HashState>) {
  const { slots, now, key, hit } = state;
  return (
    <div className="space-y-2" role="img" aria-label={label}>
      <div className="flex min-h-[2.25rem] items-center justify-center" aria-hidden>
        {key !== null && <span className="rounded-lg border-2 border-nexora-text-main bg-[#C2571A] px-3 py-1 text-sm font-bold text-white">{key}</span>}
      </div>
      <ol className="mx-auto max-w-md space-y-1.5" aria-hidden>
        {slots.map((list, i) => (
          <li key={i} className={cn('flex items-center gap-2 rounded-lg border px-2 py-1.5', i !== now ? 'border-nexora-border bg-white'
            : hit === 'busy' ? 'border-2 border-nexora-danger bg-nexora-danger-bg' : 'border-2 border-nexora-primary bg-nexora-surface-highlight')}>
            <span className="w-7 shrink-0 text-right text-xs tabular-nums text-nexora-text-secondary">{i}</span>
            <span className="flex min-h-[1.75rem] flex-wrap items-center gap-1">
              {list.map((k, n) => (
                <span key={k} className="inline-flex items-center gap-1 text-sm">
                  {n > 0 && <span className="text-nexora-text-secondary">→</span>}
                  <span className={cn('rounded-md border px-2 py-0.5 font-semibold tabular-nums', k === key ? 'border-nexora-text-main bg-[#C2571A] text-white' : 'border-nexora-primary bg-white text-nexora-text-main')}>{k}</span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
