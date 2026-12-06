import { Fragment, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Archive, ArchiveRestore, BookOpenText, Bot, CheckCircle2, FlaskConical, FolderOpen, GraduationCap, Layers, ListChecks,
  ListTree, Network, Repeat, Sparkles, type LucideIcon,
} from 'lucide-react';
import type { WorkspaceEvent } from '../../types';
import { cn } from '../../lib/cn';

const ICONS: Record<string, LucideIcon> = {
  'context.created': GraduationCap, 'context.activated': Repeat, 'context.archived': Archive,
  'context.restored': ArchiveRestore, subject: Layers, material: FolderOpen, chat: Bot, note: BookOpenText,
  syllabus: ListTree, topic: CheckCircle2, practice: ListChecks, revision: Repeat, lab: FlaskConical, visual: Sparkles, map: Network,
};

export function eventIcon(type: string): LucideIcon {
  return ICONS[type] ?? ICONS[type.split('.')[0]] ?? Sparkles;
}

/** Human sentence for an event. Unknown future event types fall back to a generic label. */
export function useEventText() {
  const { t } = useTranslation();
  return (e: WorkspaceEvent): string => {
    const title = typeof e.payload.title === 'string' ? e.payload.title : '';
    const key = `events.${e.event_type.replace('.', '_')}`;
    const p = e.payload as Record<string, string | number | undefined>;
    const text = t(key, { title, subject: e.subject_name ?? p.subject ?? '', topic: p.topic ?? '', version: p.version ?? '',
      units: p.units ?? '', topics: p.topics ?? '', count: Number(p.subjects ?? p.count ?? p.reviewed ?? 0), score: p.score ?? '', max: p.max_score ?? '',
      pageText: p.page ? ` · p. ${p.page}` : '', defaultValue: '' });
    return text || t('events.generic', { type: e.event_type });
  };
}

export function relativeTime(iso: string, locale: string): string {
  // things already happened: a server clock a few seconds ahead must not show "in 7 seconds"
  const diff = Math.min(0, (new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [[60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month']];
  let value = diff;
  for (const [size, unit] of steps) {
    if (Math.abs(value) < size) return rtf.format(Math.round(value), unit);
    value /= size;
  }
  return rtf.format(Math.round(value), 'year');
}

/** The same action on the same thing, one after another (e.g. opening one file five times), is one line "×5". */
export function groupRepeats(events: WorkspaceEvent[]): { event: WorkspaceEvent; count: number }[] {
  const out: { event: WorkspaceEvent; count: number }[] = [];
  for (const e of events) {
    const last = out[out.length - 1];
    if (last && e.entity_id && last.event.entity_id === e.entity_id && last.event.event_type === e.event_type) last.count += 1;
    else out.push({ event: e, count: 1 });
  }
  return out;
}

export function ActivityList({ events, limit }: { events: WorkspaceEvent[]; limit?: number }) {
  const text = useEventText();
  const { i18n } = useTranslation();
  const rows = groupRepeats(events).slice(0, limit ?? Infinity);
  return (
    <ol className="divide-y divide-nexora-border">
      {rows.map(({ event: e, count }) => {
        const Icon = eventIcon(e.event_type);
        return (
          <li key={e.id} className="flex items-start gap-3 py-3">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-nexora-surface-secondary text-nexora-primary">
              <Icon className="w-4 h-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-nexora-text-main">{text(e)}{count > 1 && <span className="ml-1 text-xs text-nexora-text-secondary">×{count}</span>}</p>
              <p className="text-xs text-nexora-text-secondary">
                <time dateTime={e.occurred_at} title={new Date(e.occurred_at).toLocaleString(i18n.language)}>
                  {relativeTime(e.occurred_at, i18n.language)}
                </time>
                {e.subject_name && <> · {e.subject_name}</>}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function istDay(date: Date): string {
  // Days are bucketed in India Standard Time on the server; mirror that here.
  return new Date(date.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * Contribution calendar in the style of GitHub: one column per week (Sunday → Saturday), the last 53 weeks,
 * month labels on top, Mon/Wed/Fri on the left, a count per day on hover, colour by quartile of real activity,
 * plus streaks. Built only from recorded learning events — empty days stay empty.
 */
export function ActivityHeatmap({ daily, weeks = 53 }: { daily: { day: string; events: number }[]; weeks?: number }) {
  const { t, i18n } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const data = useMemo(() => {
    const counts = new Map(daily.map((d) => [d.day, d.events]));
    const todayKey = istDay(new Date());
    const today = new Date(`${todayKey}T00:00:00Z`);
    const start = new Date(today);
    start.setUTCDate(today.getUTCDate() - today.getUTCDay() - (weeks - 1) * 7); // Sunday, `weeks` weeks ago
    const columns: { day: string; events: number; future: boolean; date: Date }[][] = [];
    for (let w = 0; w < weeks; w += 1) {
      const col = [];
      for (let d = 0; d < 7; d += 1) {
        const date = new Date(start);
        date.setUTCDate(start.getUTCDate() + w * 7 + d);
        const key = date.toISOString().slice(0, 10);
        col.push({ day: key, events: counts.get(key) ?? 0, future: key > todayKey, date });
      }
      columns.push(col);
    }
    const months: { col: number; label: string }[] = [];
    columns.forEach((col, i) => {
      const first = col.find((c) => c.date.getUTCDate() === 1);
      if (first || i === 0) {
        const label = (first ?? col[0]).date.toLocaleDateString(i18n.language, { month: 'short', timeZone: 'UTC' });
        if (!months.length || i - months[months.length - 1].col >= 3) months.push({ col: i, label });
      }
    });
    // Colour levels by quartiles of the non-zero days (as GitHub does), so one busy day doesn't wash out the rest.
    const nonZero = daily.map((d) => d.events).filter((n) => n > 0).sort((a, b) => a - b);
    const q = (p: number) => nonZero[Math.min(nonZero.length - 1, Math.floor(p * nonZero.length))] ?? 1;
    const cuts = [q(0.25), q(0.5), q(0.75)];
    const flat = columns.flat().filter((c) => !c.future);
    const total = flat.reduce((s, c) => s + c.events, 0);
    let longest = 0;
    let run = 0;
    for (const c of flat) { run = c.events > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
    let current = 0;
    for (let i = flat.length - 1; i >= 0; i -= 1) {
      if (flat[i].events > 0) current += 1;
      else if (i === flat.length - 1) continue; // today without activity yet doesn't break the streak
      else break;
    }
    const best = flat.reduce((b, c) => (c.events > b.events ? c : b), { day: '', events: 0, future: false, date: today });
    return { columns, months, cuts, total, longest, current, best, activeDays: flat.filter((c) => c.events > 0).length };
  }, [daily, weeks, i18n.language]);

  useEffect(() => {
    // Like GitHub, start scrolled to the most recent weeks on narrow screens.
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [data.columns.length]);

  const level = (n: number) => (n === 0 ? 0 : n >= data.best.events ? 4 : n <= data.cuts[0] ? 1 : n <= data.cuts[1] ? 2 : n <= data.cuts[2] ? 3 : 4);
  const shades = ['bg-nexora-surface-secondary', 'bg-[#BBD6F2]', 'bg-[#8AB8E6]', 'bg-[#4F8ED3]', 'bg-nexora-primary'];
  const cell = 11;
  const gap = 3;
  const fmt = (d: Date) => d.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const weekdayLabel = (i: number) =>
    [1, 3, 5].includes(i) ? new Date(Date.UTC(2023, 0, 1 + i)).toLocaleDateString(i18n.language, { weekday: 'short', timeZone: 'UTC' }) : '';

  return (
    <figure className="min-w-0 max-w-full">
      <p className="mb-3 text-sm text-nexora-text-main">{t('progress.year_total', { count: data.total })}</p>
      <div ref={scroller} className="overflow-x-auto pb-1">
        <div className="inline-grid" style={{ gridTemplateColumns: `2rem repeat(${data.columns.length}, ${cell}px)`, columnGap: gap, rowGap: gap }}
             role="grid" aria-label={t('progress.heatmap_label', { count: data.total, weeks })}>
          <span className="sticky left-0 z-10 bg-white" />
          {data.columns.map((_, i) => {
            const m = data.months.find((x) => x.col === i);
            return <span key={`m${i}`} className="relative h-4 text-[10px] leading-4 text-nexora-text-secondary">
              {m && <span className="absolute left-0 whitespace-nowrap">{m.label}</span>}</span>;
          })}
          {[0, 1, 2, 3, 4, 5, 6].map((row) => (
            <Fragment key={`r${row}`}>
              <span className="sticky left-0 z-10 bg-white pr-1 text-right text-[10px] leading-[11px] text-nexora-text-secondary">{weekdayLabel(row)}</span>
              {data.columns.map((col) => {
                const c = col[row];
                const label = c.events === 0 ? t('progress.no_activity_on', { date: fmt(c.date) })
                  : t('progress.activity_on', { count: c.events, date: fmt(c.date) });
                return c.future ? <span key={c.day} /> : (
                  <span key={c.day} role="gridcell" aria-label={label} title={label}
                        className={cn('rounded-[2px] outline-1 -outline-offset-1 outline-black/5', shades[level(c.events)])}
                        style={{ width: cell, height: cell }} />
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[11px] text-nexora-text-secondary">
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          <span>{t('progress.active_days_year', { count: data.activeDays })}</span>
          <span>{t('progress.current_streak', { count: data.current })}</span>
          <span>{t('progress.longest_streak', { count: data.longest })}</span>
          {data.best.events > 0 && <span>{t('progress.best_day', { count: data.best.events, date: fmt(data.best.date) })}</span>}
        </span>
        <span className="flex items-center gap-1">
          {t('progress.less')}
          {shades.map((s) => <span key={s} className={cn('h-[11px] w-[11px] rounded-[2px]', s)} />)}
          {t('progress.more')}
        </span>
      </figcaption>
    </figure>
  );
}
