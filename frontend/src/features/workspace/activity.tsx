import { useMemo } from 'react';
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
      units: p.units ?? '', topics: p.topics ?? '', count: Number(p.subjects ?? 0),
      pageText: p.page ? ` · p. ${p.page}` : '', defaultValue: '' });
    return text || t('events.generic', { type: e.event_type });
  };
}

export function relativeTime(iso: string, locale: string): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [[60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month']];
  let value = diff;
  for (const [size, unit] of steps) {
    if (Math.abs(value) < size) return rtf.format(Math.round(value), unit);
    value /= size;
  }
  return rtf.format(Math.round(value), 'year');
}

export function ActivityList({ events }: { events: WorkspaceEvent[] }) {
  const text = useEventText();
  const { i18n } = useTranslation();
  return (
    <ol className="divide-y divide-nexora-border">
      {events.map((e) => {
        const Icon = eventIcon(e.event_type);
        return (
          <li key={e.id} className="flex items-start gap-3 py-3">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-nexora-surface-secondary text-nexora-primary">
              <Icon className="w-4 h-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-nexora-text-main">{text(e)}</p>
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

/** 12-week activity calendar from real daily counts (no data → empty cells, never invented). */
export function ActivityHeatmap({ daily, weeks = 12 }: { daily: { day: string; events: number }[]; weeks?: number }) {
  const { t, i18n } = useTranslation();
  const { cells, max } = useMemo(() => {
    const counts = new Map(daily.map((d) => [d.day, d.events]));
    const today = new Date();
    const out: { day: string; events: number; future: boolean }[] = [];
    // Columns are Monday→Sunday weeks; the last column is the current week.
    const daysToSunday = 6 - ((today.getDay() + 6) % 7);
    const start = new Date(today);
    start.setDate(today.getDate() + daysToSunday - (weeks * 7 - 1));
    for (let i = 0; i < weeks * 7; i += 1) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = istDay(d);
      out.push({ day: key, events: counts.get(key) ?? 0, future: d > today });
    }
    return { cells: out, max: Math.max(1, ...daily.map((d) => d.events)) };
  }, [daily, weeks]);

  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
  const shades = ['bg-nexora-surface-secondary', 'bg-[#BBD6F2]', 'bg-[#8AB8E6]', 'bg-[#4F8ED3]', 'bg-nexora-primary'];
  const total = daily.reduce((s, d) => s + d.events, 0);

  return (
    <figure>
      <div role="img" aria-label={t('progress.heatmap_label', { count: total, weeks })}
           className="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-1" style={{ gridAutoColumns: '0.9rem' }}>
        {cells.map((c) => (
          <span key={c.day}
                title={`${new Date(c.day).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' })}: ${c.events}`}
                className={cn('h-[0.9rem] w-[0.9rem] rounded-[3px]', c.future ? 'bg-transparent' : shades[level(c.events)])} />
        ))}
      </div>
      <figcaption className="mt-2 flex items-center justify-end gap-1 text-[11px] text-nexora-text-secondary">
        {t('progress.less')}
        {shades.map((s) => <span key={s} className={cn('h-2.5 w-2.5 rounded-[2px]', s)} />)}
        {t('progress.more')}
      </figcaption>
    </figure>
  );
}
