/** One pair of axes for every picture in Explore. The words and numbers of a picture are always also in the caption and
 * the facts under it, so the drawing itself only needs a name for a screen reader. */
import { useId, type ReactNode } from 'react';
import { COLORS, ticks } from '../../labs/ui/Plot';
import { cn } from '../../../lib/cn';

export const INK = { text: '#17324D', soft: '#526B84', line: '#D7E5F5', axis: '#9DB3C9', fill: '#DCEBFA', primary: '#2F6DB5', white: '#FFFFFF' } as const;
export { COLORS };

export interface Place { px: (x: number) => number; py: (y: number) => number; unit: number }

/** Room at the edges, so no point sits on the frame. */
export const room = (lo: number, hi: number, part = 0.06): [number, number] => {
  const pad = (hi - lo || 1) * part;
  return [lo - pad, hi + pad];
};
export const reach = (xs: number[]): [number, number] => room(Math.min(...xs), Math.max(...xs));

const tick = (v: number) => String(Number(v.toPrecision(6)));

export function Chart({ x, y, xLabel, yLabel, label, square, height = 320, width = 560, children, quiet, clip, className }: {
  x: [number, number]; y: [number, number]; xLabel?: string; yLabel?: string; label: string; square?: boolean; height?: number; width?: number;
  children: (place: Place) => ReactNode; quiet?: boolean; clip?: boolean; className?: string;
}) {
  const box = useId();
  const [left, right, top, bottom] = [quiet ? 10 : 50, 12, 10, quiet ? 10 : 42];
  let [w, h] = [width - left - right, height - top - bottom];
  if (square) { const unit = Math.min(w / (x[1] - x[0]), h / (y[1] - y[0])); w = unit * (x[1] - x[0]); h = unit * (y[1] - y[0]); }
  const full = w + left + right;
  const tall = h + top + bottom;
  const px = (v: number) => left + ((v - x[0]) / (x[1] - x[0])) * w;
  const py = (v: number) => top + h - ((v - y[0]) / (y[1] - y[0])) * h;
  return (
    <svg viewBox={`0 0 ${full} ${tall}`} role="img" aria-label={label} className={cn('mx-auto block h-auto w-full', className)} style={{ maxWidth: full * 1.15 }}>
      {!quiet && ticks(y[0], y[1]).map((v) => (
        <g key={`y${v}`}>
          <line x1={left} x2={left + w} y1={py(v)} y2={py(v)} stroke={INK.line} />
          <text x={left - 6} y={py(v) + 4} textAnchor="end" fontSize={11} fill={INK.soft}>{tick(v)}</text>
        </g>
      ))}
      {!quiet && ticks(x[0], x[1], 6).map((v) => <text key={`x${v}`} x={px(v)} y={top + h + 16} textAnchor="middle" fontSize={11} fill={INK.soft}>{tick(v)}</text>)}
      {!quiet && <line x1={left} x2={left + w} y1={top + h} y2={top + h} stroke={INK.axis} />}
      {!quiet && y[0] < 0 && y[1] > 0 && <line x1={left} x2={left + w} y1={py(0)} y2={py(0)} stroke={INK.axis} />}
      {!quiet && x[0] < 0 && x[1] > 0 && <line x1={px(0)} x2={px(0)} y1={top} y2={top + h} stroke={INK.axis} />}
      {xLabel && <text x={left + w / 2} y={tall - 6} textAnchor="middle" fontSize={12} fill={INK.soft}>{xLabel}</text>}
      {yLabel && <text transform={`translate(12 ${top + h / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fill={INK.soft}>{yLabel}</text>}
      {clip && <clipPath id={box}><rect x={left} y={top} width={w} height={h} /></clipPath>}
      <g clipPath={clip ? `url(#${box})` : undefined}>{children({ px, py, unit: w / (x[1] - x[0]) })}</g>
    </svg>
  );
}

/** A line through the points, broken where there is no value or where it leaves the picture far behind. */
export function linePath(points: [number, number | null][], { px, py }: Place, y: [number, number]): string {
  const far = (y[1] - y[0]) * 1.5;
  let open = false;
  return points.map(([a, b]) => {
    if (b === null || b < y[0] - far || b > y[1] + far) { open = false; return ''; }
    const cmd = open ? 'L' : 'M';
    open = true;
    return `${cmd}${px(a).toFixed(1)} ${py(b).toFixed(1)}`;
  }).join('');
}

/** A point whose kind shows in its shape as well as its colour. */
export function Dot({ x, y, kind, r = 4.2, plain, opacity = 0.9 }: { x: number; y: number; kind: number; r?: number; plain?: boolean; opacity?: number }) {
  const fill = plain ? '#7F96AD' : COLORS[kind % COLORS.length];
  const common = { fill, fillOpacity: opacity, stroke: INK.white, strokeWidth: 1 };
  if (plain || kind % 3 === 0) return <circle cx={x} cy={y} r={r} {...common} />;
  if (kind % 3 === 1) return <path d={`M${x} ${y - r * 1.25}L${x + r * 1.2} ${y + r * 0.9}L${x - r * 1.2} ${y + r * 0.9}z`} {...common} />;
  return <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} {...common} />;
}

/** What each colour and shape stands for. */
export function Legend({ items }: { items: { label: string; kind?: number; color?: string; dashed?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-nexora-text-secondary">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <svg width="16" height="14" aria-hidden>
            {it.kind !== undefined ? <Dot x={8} y={7} kind={it.kind} /> : <line x1="0" x2="16" y1="7" y2="7" stroke={it.color} strokeWidth="3" strokeDasharray={it.dashed ? '4 3' : undefined} />}
          </svg>
          {it.label}
        </li>
      ))}
    </ul>
  );
}
