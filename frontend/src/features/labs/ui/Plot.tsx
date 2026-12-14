/**
 * One graph for every lab: lines and points on one pair of axes, drawn from numbers our engines computed.
 * Move the pointer (or the arrow keys) over it to read the values; the same numbers are there as a table.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { num } from '../engine/expr';

/** Axis text cannot raise a power, so 2 × 10^5 is written 2e5. */
const plain = (v: number, digits: number) => num(v, digits).replace(/ × 10\^\{(-?\d+)\}/, 'e$1');

/** Categorical order checked for colour-blind separation and contrast on white (dataviz validator, 2026-12-14). */
export const COLORS = ['#2F6DB5', '#C2571A', '#0E8A6A', '#8B4FB5'] as const;

export interface PlotSeries { label: string; points: [number, number | null][]; dots?: boolean; color?: number; dashed?: boolean }
export interface PlotMark { x: number; y: number; label: string }

/** Round steps (1, 2, 5 × 10^n) that cover the range. */
export function ticks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * size).find((s) => s >= raw * 0.999) ?? size * 10;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

function useWidth(): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => { if (el.clientWidth > 0) setWidth(Math.max(260, el.clientWidth)); };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

export function Plot({ series, xLabel, yLabel, label, marks = [], xRange, yRange, height = 280, floor }: {
  series: PlotSeries[]; xLabel: string; yLabel: string; label: string; marks?: PlotMark[];
  xRange?: [number, number]; yRange?: [number, number]; height?: number; floor?: number;
}) {
  const { t } = useTranslation();
  const clip = useId();
  const [box, width] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const left = 52;
  const bottom = 40;
  const top = 10;
  const right = 12;

  const { x0, x1, y0, y1 } = useMemo(() => {
    const xs = [...series.flatMap((s) => s.points.map((p) => p[0])), ...marks.map((m) => m.x)];
    const ys = [...series.flatMap((s) => s.points.flatMap((p) => (p[1] === null ? [] : [p[1]]))), ...marks.map((m) => m.y)];
    let [a, b] = xRange ?? [Math.min(...xs), Math.max(...xs)];
    let [c, d] = yRange ?? [Math.min(...ys, floor ?? Infinity), Math.max(...ys, floor ?? -Infinity)];
    if (!Number.isFinite(a) || !Number.isFinite(b)) [a, b] = [0, 1];
    if (!Number.isFinite(c) || !Number.isFinite(d)) [c, d] = [0, 1];
    if (a === b) { a -= 1; b += 1; }
    if (c === d) { c -= 1; d += 1; }
    if (!xRange && series.some((s) => s.dots)) { const pad = (b - a) * 0.03; a -= pad; b += pad; } // whole dots at the edges
    if (!yRange) { const pad = (d - c) * 0.06; if (c !== floor) c -= pad; d += pad; }
    return { x0: a, x1: b, y0: c, y1: d };
  }, [series, marks, xRange, yRange, floor]);

  const px = (x: number) => left + ((x - x0) / (x1 - x0)) * (width - left - right);
  const py = (y: number) => height - bottom - ((y - y0) / (y1 - y0)) * (height - bottom - top);
  const inside = (y: number) => Math.min(Math.max(y, y0 - (y1 - y0)), y1 + (y1 - y0)); // keep far points off the picture, not in the numbers

  const path = (points: [number, number | null][]) => {
    let open = false;
    return points.map(([x, y]) => {
      if (y === null) { open = false; return ''; }
      const cmd = open ? 'L' : 'M';
      open = true;
      return `${cmd}${px(x).toFixed(1)} ${py(inside(y)).toFixed(1)}`;
    }).join('');
  };

  const lines = series.filter((s) => !s.dots);
  const main = lines[0] ?? series[0];
  const readout = at !== null && main ? main.points[Math.min(at, main.points.length - 1)] : null;
  const near = (x: number) => {
    let best = 0;
    main?.points.forEach((p, i) => { if (Math.abs(p[0] - x) < Math.abs(main.points[best][0] - x)) best = i; });
    return best;
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !main?.points.length) return;
    setAt(near(x0 + (((e.clientX - rect.left) * (width / rect.width) - left) / (width - left - right)) * (x1 - x0)));
  };
  const key = (e: KeyboardEvent) => {
    if (!main?.points.length || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const size = Math.max(1, Math.round(main.points.length / 40));
    setAt((i) => Math.min(main.points.length - 1, Math.max(0, (i ?? 0) + (e.key === 'ArrowRight' ? size : -size))));
  };
  const valueAt = (s: PlotSeries, x: number) => s.points.find((p) => p[0] === x)?.[1] ?? null;
  const rows = main ? main.points.filter((_, i) => main.points.length <= 24 || i % Math.ceil(main.points.length / 16) === 0) : [];

  return (
    <figure className="space-y-2">
      <div ref={box} className="w-full">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={label} tabIndex={0}
             onPointerMove={move} onPointerLeave={() => setAt(null)} onKeyDown={key} className="touch-pan-y rounded-lg bg-white">
          {ticks(y0, y1).map((v) => (
            <g key={`y${v}`}>
              <line x1={left} x2={width - right} y1={py(v)} y2={py(v)} stroke="#D7E5F5" strokeWidth={1} />
              <text x={left - 6} y={py(v) + 4} textAnchor="end" fontSize={11} fill="#526B84">{plain(v, 3)}</text>
            </g>
          ))}
          {ticks(x0, x1, width < 420 ? 4 : 7).map((v) => (
            <text key={`x${v}`} x={px(v)} y={height - bottom + 16} textAnchor="middle" fontSize={11} fill="#526B84">{plain(v, 3)}</text>
          ))}
          {y0 < 0 && y1 > 0 && <line x1={left} x2={width - right} y1={py(0)} y2={py(0)} stroke="#9DB3C9" strokeWidth={1} />}
          {x0 < 0 && x1 > 0 && <line x1={px(0)} x2={px(0)} y1={top} y2={height - bottom} stroke="#9DB3C9" strokeWidth={1} />}
          <line x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} stroke="#9DB3C9" strokeWidth={1} />
          <text x={(left + width - right) / 2} y={height - 6} textAnchor="middle" fontSize={12} fill="#526B84">{xLabel}</text>
          <text transform={`translate(12 ${(top + height - bottom) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fill="#526B84">{yLabel}</text>
          <clipPath id={clip}><rect x={left} y={top - 4} width={Math.max(1, width - left - right + 4)} height={height - bottom - top + 8} /></clipPath>
          <g clipPath={`url(#${clip})`}>
            {series.map((s, i) => (s.dots
              ? s.points.map(([x, y], j) => y !== null && (
                <circle key={`${i}-${j}`} cx={px(x)} cy={py(y)} r={4.5} fill={COLORS[(s.color ?? i) % COLORS.length]} stroke="#FFFFFF" strokeWidth={1.5} />
              ))
              : <path key={i} d={path(s.points)} fill="none" stroke={COLORS[(s.color ?? i) % COLORS.length]} strokeWidth={2} strokeDasharray={s.dashed ? '6 4' : undefined} strokeLinejoin="round" />))}
            {readout && <line x1={px(readout[0])} x2={px(readout[0])} y1={top} y2={height - bottom} stroke="#526B84" strokeWidth={1} strokeDasharray="3 3" />}
            {readout && lines.map((s, i) => {
              const y = valueAt(s, readout[0]);
              return y === null ? null : <circle key={i} cx={px(readout[0])} cy={py(inside(y))} r={4} fill={COLORS[(s.color ?? series.indexOf(s)) % COLORS.length]} stroke="#fff" strokeWidth={2} />;
            })}
          </g>
          {marks.map((m, i) => {
            const crowded = marks.slice(0, i).some((o) => Math.abs(px(o.x) - px(m.x)) < 80 && Math.abs(py(o.y) - py(m.y)) < 16);
            return (
              <g key={m.label}>
                <circle cx={px(m.x)} cy={py(m.y)} r={5} fill="#17324D" stroke="#fff" strokeWidth={2} />
                <text x={Math.min(Math.max(px(m.x), left + 40), width - right - 40)} y={crowded ? py(m.y) + 20 : Math.max(py(m.y) - 10, 12)} textAnchor="middle" fontSize={12} fill="#17324D">{m.label}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <figcaption className="flex min-h-[1.25rem] flex-wrap items-center gap-x-4 gap-y-1 text-xs text-nexora-text-secondary">
        {readout && <span className="font-medium text-nexora-text-main">{xLabel}: {plain(readout[0], 3)}</span>}
        {(series.length > 1 || readout) && series.map((s, i) => {
          const y = readout && !s.dots ? valueAt(s, readout[0]) : null;
          return (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={s.dots ? 'h-2.5 w-2.5 rounded-full' : 'h-0.5 w-4'} style={{ backgroundColor: COLORS[(s.color ?? i) % COLORS.length] }} />
              {s.label}{y !== null && `: ${plain(y, 4)}`}
            </span>
          );
        })}
      </figcaption>
      {rows.length > 0 && (
        <details className="text-xs text-nexora-text-secondary">
          <summary className="cursor-pointer">{t('labs.ui.as_table')}</summary>
          <div className="mt-2 max-h-56 overflow-auto">
            <table className="w-full text-left tabular-nums">
              <thead><tr><th className="pr-3 font-medium">{xLabel}</th>{(lines.length ? lines : series).map((s, i) => <th key={i} className="pr-3 font-medium">{s.label}</th>)}</tr></thead>
              <tbody>
                {rows.map(([x], i) => (
                  <tr key={i} className="border-t border-nexora-border">
                    <td className="py-0.5 pr-3">{plain(x, 4)}</td>
                    {(lines.length ? lines : series).map((s, j) => { const y = lines.length ? valueAt(s, x) : s.points[i]?.[1] ?? null; return <td key={j} className="pr-3">{y === null ? '·' : plain(y, 4)}</td>; })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}
