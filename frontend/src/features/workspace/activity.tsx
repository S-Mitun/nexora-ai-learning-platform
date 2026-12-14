import { Fragment, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Archive, ArchiveRestore, BookOpenText, Bot, CheckCircle2, FlaskConical, FolderOpen, GraduationCap, Layers, ListChecks,
  ListTree, Network, Repeat, Route, Sparkles, type LucideIcon,
} from 'lucide-react';
import type { WorkspaceEvent } from '../../types';
import { cn } from '../../lib/cn';

const ICONS: Record<string, LucideIcon> = {
  'context.created': GraduationCap, 'context.activated': Repeat, 'context.archived': Archive,
  'context.restored': ArchiveRestore, subject: Layers, material: FolderOpen, chat: Bot, note: BookOpenText,
  syllabus: ListTree, topic: CheckCircle2, practice: ListChecks, revision: Repeat, lab: FlaskConical, visual: Sparkles, map: Network, pathway: Route,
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

export function ActivityList({ events, limit, byDay = false }: { events: WorkspaceEvent[]; limit?: number; byDay?: boolean }) {
  const text = useEventText();
  const { i18n } = useTranslation();
  const rows = groupRepeats(events).slice(0, limit ?? Infinity);
  const dayLabel = (iso: string) => new Date(`${istDay(new Date(iso))}T00:00:00Z`)
    .toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return (
    <ol className="divide-y divide-nexora-border">
      {rows.map(({ event: e, count }, i) => {
        const Icon = eventIcon(e.event_type);
        const newDay = byDay && (i === 0 || istDay(new Date(rows[i - 1].event.occurred_at)) !== istDay(new Date(e.occurred_at)));
        return (
          <Fragment key={e.id}>
            {newDay && (
              <li className="pt-4 pb-1 text-xs font-semibold text-nexora-text-secondary first:pt-0">{dayLabel(e.occurred_at)}</li>
            )}
            <li className="flex items-start gap-3 py-3">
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
          </Fragment>
        );
      })}
    </ol>
  );
}

export function istDay(date: Date): string {
  // Days are bucketed in India Standard Time on the server; mirror that here.
  return new Date(date.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

/**
 * Contribution calendar in the style of GitHub: one column per week (Sunday to Saturday), month labels on top,
 * Mon/Wed/Fri on the left, a count per day on hover, colour by quartile of real activity, plus streaks.
 * Shows one calendar year (`from`/`to`) or, by default, the last 53 weeks. Built only from recorded learning
 * events, so empty days stay empty. With `onSelect`, a day can be picked to filter the timeline.
 */
export function ActivityHeatmap({ daily, from, to, year = null, selected, onSelect }: {
  daily: { day: string; events: number }[]; from?: string; to?: string; year?: number | null;
  selected?: string | null; onSelect?: (day: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const data = useMemo(() => {
    const counts = new Map(daily.map((d) => [d.day, d.events]));
    const todayKey = istDay(new Date());
    const toKey = to ?? todayKey;
    const fromKey = from ?? addDays(todayKey, -weekday(todayKey) - 52 * 7);
    const startKey = addDays(fromKey, -weekday(fromKey));  // the Sunday on or before the first day
    const endKey = addDays(toKey, 6 - weekday(toKey));     // the Saturday on or after the last day
    const columns: { day: string; events: number; hidden: boolean; date: Date }[][] = [];
    for (let key = startKey; key <= endKey; key = addDays(key, 7)) {
      columns.push([0, 1, 2, 3, 4, 5, 6].map((d) => {
        const day = addDays(key, d);
        return { day, events: counts.get(day) ?? 0, hidden: day < fromKey || day > toKey || day > todayKey,
          date: new Date(`${day}T00:00:00Z`) };
      }));
    }
    const months: { col: number; label: string }[] = [];
    columns.forEach((col, i) => {
      const first = col.find((c) => c.date.getUTCDate() === 1 && c.day >= fromKey && c.day <= toKey);
      if (first || i === 0) {
        const label = (first ?? col.find((c) => c.day >= fromKey) ?? col[0]).date
          .toLocaleDateString(i18n.language, { month: 'short', timeZone: 'UTC' });
        if (!months.length || i - months[months.length - 1].col >= 3) months.push({ col: i, label });
        else if (first) months[months.length - 1] = { col: i, label };  // a real 1st of the month wins over a partial start
      }
    });
    // Colour levels by quartiles of the non-zero days (as GitHub does), so one busy day doesn't wash out the rest.
    const nonZero = daily.map((d) => d.events).filter((n) => n > 0).sort((a, b) => a - b);
    const q = (p: number) => nonZero[Math.min(nonZero.length - 1, Math.floor(p * nonZero.length))] ?? 1;
    const cuts = [q(0.25), q(0.5), q(0.75)];
    const flat = columns.flat().filter((c) => !c.hidden);
    const total = flat.reduce((s, c) => s + c.events, 0);
    let longest = 0;
    let run = 0;
    for (const c of flat) { run = c.events > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
    let current = 0;
    if (toKey >= todayKey) {
      for (let i = flat.length - 1; i >= 0; i -= 1) {
        if (flat[i].events > 0) current += 1;
        else if (i === flat.length - 1) continue; // today without activity yet doesn't break the streak
        else break;
      }
    }
    const best = flat.reduce((b, c) => (c.events > b.events ? c : b), { day: '', events: 0, hidden: false, date: new Date() });
    return { columns, months, cuts, total, longest, current, showCurrent: toKey >= todayKey, best, todayKey,
      activeDays: flat.filter((c) => c.events > 0).length };
  }, [daily, from, to, i18n.language]);

  useEffect(() => {
    // Like GitHub, start scrolled to the most recent weeks on narrow screens.
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [data.columns.length, from]);

  const level = (n: number) => (n === 0 ? 0 : n >= data.best.events ? 4 : n <= data.cuts[0] ? 1 : n <= data.cuts[1] ? 2 : n <= data.cuts[2] ? 3 : 4);
  const shades = ['bg-nexora-surface-secondary', 'bg-[#BBD6F2]', 'bg-[#8AB8E6]', 'bg-[#4F8ED3]', 'bg-nexora-primary'];
  const cell = 11;
  const gap = 3;
  const fmt = (d: Date) => d.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const weekdayLabel = (i: number) =>
    [1, 3, 5].includes(i) ? new Date(Date.UTC(2023, 0, 1 + i)).toLocaleDateString(i18n.language, { weekday: 'short', timeZone: 'UTC' }) : '';
  const pick = (day: string) => onSelect?.(selected === day ? null : day);

  return (
    <figure className="min-w-0 max-w-full">
      <p className="mb-3 text-sm text-nexora-text-main">
        {year ? t('progress.year_total_in', { count: data.total, year }) : t('progress.year_total', { count: data.total })}
      </p>
      <div ref={scroller} className="overflow-x-auto p-0.5 pb-1">
        <div className="inline-grid" style={{ gridTemplateColumns: `2rem repeat(${data.columns.length}, ${cell}px)`, columnGap: gap, rowGap: gap }}
             role="grid" aria-label={t('progress.heatmap_label', { count: data.total, weeks: data.columns.length })}>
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
                return c.hidden ? <span key={c.day} /> : (
                  <span key={c.day} role="gridcell" aria-label={label} title={label}
                        aria-selected={onSelect ? selected === c.day : undefined} tabIndex={onSelect ? 0 : undefined}
                        onClick={onSelect ? () => pick(c.day) : undefined}
                        onKeyDown={onSelect ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(c.day); } } : undefined}
                        className={cn('rounded-[2px] outline-1 -outline-offset-1 outline-black/5', shades[level(c.events)],
                          onSelect && 'cursor-pointer focus-visible:outline-2 focus-visible:outline-nexora-text-main',
                          c.day === data.todayKey && 'outline-nexora-primary',
                          selected === c.day && 'outline-2 outline-offset-0 outline-nexora-text-main')}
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
          {data.showCurrent && <span>{t('progress.current_streak', { count: data.current })}</span>}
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

/** What the activity was spent on, as GitHub's "Activity overview": one bar per group, largest first. */
export function ActivityOverview({ groups, onPick }: { groups: { group: string; events: number }[]; onPick?: (group: string) => void }) {
  const { t } = useTranslation();
  const total = groups.reduce((s, g) => s + g.events, 0);
  if (!total) return null;
  return (
    <section className="mt-6" aria-labelledby="activity-overview">
      <h3 id="activity-overview" className="mb-2 text-sm font-semibold text-nexora-text-main">{t('progress.overview')}</h3>
      <ul className="space-y-1.5">
        {groups.map((g) => {
          const Icon = eventIcon(g.group);
          const pct = Math.round((g.events / total) * 100);
          return (
            <li key={g.group}>
              <button type="button" onClick={() => onPick?.(g.group)} disabled={!onPick}
                      className="grid w-full grid-cols-[1.25rem_8rem_1fr_3.5rem] items-center gap-2 rounded-md px-1 py-1 text-left text-xs hover:bg-nexora-surface-secondary disabled:hover:bg-transparent">
                <Icon className="h-4 w-4 text-nexora-primary" aria-hidden />
                <span className="truncate text-nexora-text-main">{t(`progress.group_${g.group}`, { defaultValue: g.group })}</span>
                <span className="h-2 rounded-full bg-nexora-surface-secondary">
                  <span className="block h-2 rounded-full bg-nexora-primary" style={{ width: `${Math.max(pct, 2)}%` }} />
                </span>
                <span className="text-right tabular-nums text-nexora-text-secondary">{g.events} · {pct}%</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
