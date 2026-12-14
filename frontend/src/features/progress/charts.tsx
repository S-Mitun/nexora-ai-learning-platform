/**
 * The charts of the Progress hub: plain SVG and divs, no chart package. Each one has a table with the same numbers, can
 * be read with the arrow keys, and says "not enough data yet" instead of drawing a line through missing points.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import type { MasteryWord, Point } from './types';

const NOW = '#2F6DB5';
const BEFORE = '#526B84';
/** One hue from light to dark, because the words are steps (checked with the ordinal palette test, 2026-12-14). Grey: no word yet. */
export const WORD_COLOR: Record<MasteryWord, string> = {
  none: '#E3EAF2', few: '#C3CEDA', not_yet: '#8DB8E6', getting_there: '#5E97D3', confident: '#2F6DB5', mastered: '#173F70',
};
export const WORDS: MasteryWord[] = ['mastered', 'confident', 'getting_there', 'not_yet', 'few', 'none'];

export const percent = (x: number | null | undefined) => (x === null || x === undefined ? '-' : `${Math.round(x * 100)}%`);

function useWidth(): [RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const read = () => { if (el.clientWidth > 0) setWidth(Math.max(240, el.clientWidth)); };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

export function useDay(): (iso: string) => string {
  const { i18n } = useTranslation();
  return (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Share right per part of the period (solid) against the period before (dashed). `needed`: answers a point needs. */
export function TrendChart({ now, before, label, needed }: { now: Point[]; before: Point[]; label: string; needed: number }) {
  const { t } = useTranslation();
  const day = useDay();
  const [box, width] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const span = (p: Point) => (p.from === p.to ? day(p.from) : `${day(p.from)} - ${day(p.to)}`);
  if (now.filter((p) => p.share !== null).length < 2) {
    return <p className="rounded-lg bg-nexora-surface-subtle p-3 text-sm text-nexora-text-secondary">{t('learned.trend_empty', { count: needed })}</p>;
  }
  const height = 190;
  const [left, right, top, bottom] = [40, 12, 10, 26];
  const x = (i: number) => left + (now.length === 1 ? 0.5 : i / (now.length - 1)) * (width - left - right);
  const y = (v: number) => top + (1 - v) * (height - top - bottom);
  const path = (points: Point[]) => {
    let open = false;
    return points.map((p, i) => {
      if (p.share === null) { open = false; return ''; }
      const cmd = open ? 'L' : 'M';
      open = true;
      return `${cmd}${x(i).toFixed(1)} ${y(p.share).toFixed(1)}`;
    }).join('');
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const share = (((e.clientX - rect.left) / rect.width) * width - left) / (width - left - right);
    setAt(Math.min(now.length - 1, Math.max(0, Math.round(share * (now.length - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    setAt((i) => Math.min(now.length - 1, Math.max(0, i === null ? 0 : i + (e.key === 'ArrowRight' ? 1 : -1))));
  };
  const value = (p: Point | undefined) => (p && p.share !== null ? t('learned.share_of', { pct: percent(p.share), count: p.count }) : t('learned.too_few', { count: p?.count ?? 0 }));
  const step = Math.max(1, Math.ceil(now.length / (width < 420 ? 3 : 6)));
  return (
    <figure className="space-y-2">
      <div ref={box}>
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={label} tabIndex={0}
             onPointerMove={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)} className="touch-pan-y rounded-lg">
          {[0, 0.5, 1].map((v) => (
            <g key={v}>
              <line x1={left} x2={width - right} y1={y(v)} y2={y(v)} stroke="#D7E5F5" />
              <text x={left - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#526B84">{percent(v)}</text>
            </g>
          ))}
          {now.map((p, i) => (i % step === 0 ? (
            <text key={p.from} x={x(i)} y={height - 8} textAnchor={i === 0 ? 'start' : i === now.length - 1 ? 'end' : 'middle'} fontSize={11} fill="#526B84">{day(p.from)}</text>
          ) : null))}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={top} y2={height - bottom} stroke="#526B84" strokeWidth={1} />}
          <path d={path(before)} fill="none" stroke={BEFORE} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />
          <path d={path(now)} fill="none" stroke={NOW} strokeWidth={2} strokeLinejoin="round" />
          {before.map((p, i) => (p.share === null ? null : <circle key={p.from} cx={x(i)} cy={y(p.share)} r={3} fill="#FFFFFF" stroke={BEFORE} strokeWidth={1.5} />))}
          {now.map((p, i) => (p.share === null ? null : <circle key={p.from} cx={x(i)} cy={y(p.share)} r={at === i ? 5.5 : 4} fill={NOW} stroke="#FFFFFF" strokeWidth={2} />))}
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-nexora-text-secondary">
        <span className="inline-flex items-center gap-1.5"><svg width="18" height="6" aria-hidden><line x1="0" x2="18" y1="3" y2="3" stroke={NOW} strokeWidth="2" /></svg>{t('learned.this_period')}</span>
        <span className="inline-flex items-center gap-1.5"><svg width="18" height="6" aria-hidden><line x1="0" x2="18" y1="3" y2="3" stroke={BEFORE} strokeWidth="2" strokeDasharray="5 4" /></svg>{t('learned.period_before')}</span>
      </div>
      <p aria-live="polite" className="min-h-[1.25rem] text-xs text-nexora-text-main">
        {at !== null && `${span(now[at])}: ${value(now[at])} · ${t('learned.period_before')}: ${value(before[at])}`}
      </p>
      <details className="text-xs">
        <summary className="cursor-pointer text-nexora-primary">{t('learned.show_table')}</summary>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-left">
            <thead><tr className="text-nexora-text-secondary"><th className="py-1 pr-3 font-medium">{t('learned.dates')}</th>
              <th className="py-1 pr-3 font-medium">{t('learned.this_period')}</th><th className="py-1 font-medium">{t('learned.period_before')}</th></tr></thead>
            <tbody>{now.map((p, i) => <tr key={p.from}><td className="py-0.5 pr-3">{span(p)}</td><td className="py-0.5 pr-3">{value(p)}</td><td className="py-0.5">{value(before[i])}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** How many topics are at each mastery word. The list under the bar is its text alternative. */
export function WordBar({ counts, compact }: { counts: Record<MasteryWord, number>; compact?: boolean }) {
  const { t } = useTranslation();
  const shown = WORDS.filter((w) => counts[w] > 0);
  return (
    <div>
      <div className={cn('flex gap-[2px] overflow-hidden rounded-full', compact ? 'h-2' : 'h-3')} aria-hidden>
        {shown.map((w) => (
          <div key={w} style={{ flexGrow: counts[w], backgroundColor: WORD_COLOR[w] }} title={`${t(`learned.w_${w}`)}: ${counts[w]}`} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-nexora-text-secondary">
        {shown.map((w) => (
          <li key={w} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: WORD_COLOR[w] }} aria-hidden />
            {t(`learned.w_${w}`)}: <span className="font-medium text-nexora-text-main">{counts[w]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "12 of 40" as a thin bar with the same words beside it. */
export function Meter({ value, max, label, color = 'var(--nexora-primary)' }: { value: number; max: number; label: string; color?: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-nexora-surface-highlight" role="img" aria-label={label} title={label}>
      <div className="h-full rounded-r-[4px]" style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%`, backgroundColor: color }} />
    </div>
  );
}
