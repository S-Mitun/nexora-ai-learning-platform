/** Revision hub (/revision): "What must I remember?" (docs/HUB_SPECIFICATIONS.md #9).
 * Section 1: today's revision, collections by subject and topic, cards from the syllabus sources, difficult concepts,
 * the schedule, history and how well the student remembers. Section 2: cards from the student's own files, made on
 * request, and cards the student writes. Practice checks what you can apply; Revision keeps it from fading. */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Flame, Layers, PenLine, Play } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, Input, Select, Skeleton } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { HubFrame, type Section } from '../../app/shell/HubFrame';
import { relativeTime } from '../workspace/activity';
import type { RevisionCollection } from '../../types';
import { gapText, useDifficultCards, useRevisionCards, useRevisionHistory, useRevisionOverview, useRevisionStats } from './hooks';
import { CardEditor, CardRow, MakeCards } from './RevisionParts';
import { ReviewSession } from './ReviewSession';
import { MemoryForecast } from '../progress/MemoryForecast';

const TABS = ['today', 'cards', 'difficult', 'schedule', 'exam', 'history', 'stats'] as const;
type Tab = (typeof TABS)[number];
/** `subject`: left out, the hub's subject (with the cards in no subject); null, the collection of cards in no subject. */
type Session = { subject?: string | null; topic?: string; mode: 'today' | 'difficult' };

/** Single-series bars (one hue), hover tooltip on each bar, and the same numbers as a table. */
function Bars({ rows, label, highlightFirst }: { rows: { key: string; label: string; value: number; tip: string }[]; label: string; highlightFirst?: boolean }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <figure className="space-y-2">
      <div className="flex h-32 items-end gap-[2px]" role="img" aria-label={label}>
        {rows.map((r, i) => (
          <div key={r.key} className="flex h-full flex-1 items-end" title={r.tip}>
            <div className="w-full rounded-t-[4px]"
                 style={{ height: `${r.value ? Math.max(4, (r.value / max) * 100) : 0}%`, backgroundColor: 'var(--nexora-primary)',
                          opacity: highlightFirst && i !== 0 ? 0.65 : 1 }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-nexora-text-secondary">
        <span>{rows[0]?.label}</span><span>{rows[rows.length - 1]?.label}</span>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-nexora-primary">{t('revision.show_table')}</summary>
        <table className="mt-2 w-full text-left">
          <tbody>{rows.map((r) => <tr key={r.key}><td className="py-0.5">{r.label}</td><td className="py-0.5 text-right">{r.value}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-nexora-border p-3">
      <p className="text-xs text-nexora-text-secondary">{label}</p>
      <p className="text-2xl font-semibold text-nexora-text-main">{value}</p>
      {hint && <p className="text-xs text-nexora-text-secondary">{hint}</p>}
    </div>
  );
}

function Today({ subjectId, onStart }: { subjectId: string; onStart: (s: Session) => void }) {
  const { t, i18n } = useTranslation();
  const overview = useRevisionOverview();
  const data = overview.data;
  if (overview.isLoading) return <Skeleton className="h-48" />;
  if (overview.error || !data?.counts) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  const c = data.counts;
  const ready = c.due + c.new_today;
  const name = (g: RevisionCollection) => g.name || t('revision.no_subject');
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <div className="space-y-4">
        <Card>
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{t('revision.due_now', { count: c.due })}</h2>
              {c.new_today > 0 && <Badge tone="primary">{t('revision.new_today', { count: c.new_today })}</Badge>}
              {data.streak > 0 && <Badge tone="success"><Flame className="mr-1 inline h-3 w-3" aria-hidden />{t('revision.streak', { count: data.streak })}</Badge>}
            </div>
            <p className="text-sm text-nexora-text-secondary">
              {/* "10 reviewed today · Next card in 8 days" — the dot only between two parts (found live: a dangling dot) */}
              {[
                c.reviewed_today > 0 ? t('revision.reviewed_today', { count: c.reviewed_today }) : null,
                ready > 0 ? null : data.next_due
                  ? t('revision.next_due', { when: gapText((new Date(data.next_due).getTime() - Date.now()) / 1000, i18n.language) })
                  : c.total === 0 ? t('revision.no_cards') : t('revision.nothing_due'),
              ].filter(Boolean).join(' · ')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button icon={<Play className="h-4 w-4" aria-hidden />} disabled={ready === 0} onClick={() => onStart({ mode: 'today' })}>{t('revision.start')}</Button>
              {c.difficult > 0 && <Button variant="secondary" onClick={() => onStart({ mode: 'difficult' })}>{t('revision.start_difficult')}</Button>}
            </div>
          </CardBody>
        </Card>
        <MakeCards key={subjectId} subjectId={subjectId} section={1} />
      </div>
      <Card>
        <CardHeader icon={<Layers className="h-5 w-5" aria-hidden />} title={t('revision.collections')} />
        <CardBody className="space-y-3 text-sm">
          {data.collections.length === 0 && <p className="text-nexora-text-secondary">{t('revision.no_cards')}</p>}
          {data.collections.map((g) => (
            <details key={g.subject_id ?? 'none'} className="rounded-lg border border-nexora-border p-2">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{name(g)}</span>
                <span className="text-xs text-nexora-text-secondary">{t('revision.cards_n', { count: g.total })}</span>
                {g.due > 0 && <Badge tone="primary">{t('revision.due_n', { count: g.due })}</Badge>}
              </summary>
              <div className="mt-2 space-y-1">
                <p className="text-xs text-nexora-text-secondary">
                  {t('revision.new_n', { count: g.new })}{g.difficult ? ` · ${t('revision.difficult_n', { count: g.difficult })}` : ''}
                </p>
                {g.subject_id && (g.due > 0 || g.new > 0) && (
                  <Button size="sm" variant="secondary" onClick={() => onStart({ subject: g.subject_id, mode: 'today' })}>
                    {t('revision.start_subject', { subject: name(g) })}
                  </Button>
                )}
                <ul className="space-y-1">
                  {g.topics.map((tp) => (
                    <li key={tp.topic_id} className="flex items-center gap-2 text-xs">
                      <span className="min-w-0 flex-1 truncate">{tp.title}</span>
                      <span className="text-nexora-text-secondary">{t('revision.cards_n', { count: tp.total })}</span>
                      {tp.due > 0 && (
                        <button type="button" className="text-nexora-primary hover:underline"
                          onClick={() => onStart({ subject: g.subject_id, topic: tp.topic_id, mode: 'today' })}>
                          {t('revision.due_n', { count: tp.due })}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}

/** The cards of one subject (of one section when given); a note's cards when a note is given. */
/** `unfiled`: also the cards in no subject (the Revision hub; a subject's own workspace lists its subject alone). */
export function CardsList({ subjectId, noteId, section, unfiled = false }: { subjectId: string; noteId?: string; section?: Section; unfiled?: boolean }) {
  const { t } = useTranslation();
  const [origin, setOrigin] = useState('all');
  const [state, setState] = useState('all');
  const [q, setQ] = useState('');
  const cards = useRevisionCards({ subject_id: noteId ? undefined : subjectId, note_id: noteId, origin, state, q: q.trim() || undefined,
    section: section ? String(section) : undefined, unfiled: unfiled && !noteId ? 'true' : undefined });
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <Select aria-label={t('revision.origin_all')} value={origin} onChange={(e) => setOrigin(e.target.value)}>
            {['all', 'ai', 'mine'].map((o) => <option key={o} value={o}>{t(`revision.origin_${o}`)}</option>)}
          </Select>
          <Select aria-label={t('revision.filter_all')} value={state} onChange={(e) => setState(e.target.value)}>
            {['all', 'due', 'new', 'learning', 'review', 'difficult', 'suspended'].map((s) => <option key={s} value={s}>{t(`revision.filter_${s}`)}</option>)}
          </Select>
          <Input aria-label={t('revision.search')} placeholder={t('revision.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {cards.isLoading && <Skeleton className="h-24" />}
        {cards.error && <ErrorState error={cards.error} onRetry={() => void cards.refetch()} />}
        {cards.data && cards.data.cards.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('revision.none_match')}</p>}
        <ul className="divide-y divide-nexora-border">{cards.data?.cards.map((c) => <CardRow key={c.id} card={c} />)}</ul>
      </CardBody>
    </Card>
  );
}

function Difficult({ subjectId, onStart }: { subjectId: string; onStart: (s: Session) => void }) {
  const { t } = useTranslation();
  const hard = useDifficultCards(subjectId, true);
  if (hard.isLoading) return <Skeleton className="h-24" />;
  if (hard.error || !hard.data) return <ErrorState error={hard.error} onRetry={() => void hard.refetch()} />;
  return (
    <Card>
      <CardHeader title={t('revision.tab_difficult')}
        action={hard.data.cards.length > 0 ? <Button size="sm" onClick={() => onStart({ mode: 'difficult' })}>{t('revision.start_difficult')}</Button> : undefined} />
      <CardBody>
        {hard.data.cards.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('revision.no_difficult')}</p> : (
          <>
            <p className="text-sm text-nexora-text-secondary">{t('revision.forgotten_total', { count: hard.data.forgotten })}</p>
            <ul className="divide-y divide-nexora-border">{hard.data.cards.map((c) => <CardRow key={c.id} card={c} />)}</ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function Schedule({ subjectId }: { subjectId: string }) {
  const { t, i18n } = useTranslation();
  const stats = useRevisionStats(30, subjectId, true);
  if (stats.isLoading) return <Skeleton className="h-48" />;
  if (stats.error || !stats.data) return <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />;
  const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' });
  const rows = stats.data.forecast.map((f, i) => ({ key: f.date, label: i === 0 ? t('revision.today_label') : day(f.date), value: f.due,
    tip: t('revision.due_on', { count: f.due, date: i === 0 ? t('revision.today_label') : day(f.date) }) }));
  return (
    <Card>
      <CardHeader title={t('revision.tab_schedule')} />
      <CardBody className="space-y-4">
        <Bars rows={rows} label={t('revision.tab_schedule')} highlightFirst />
        <ol className="grid gap-2 text-sm sm:grid-cols-7">
          {stats.data.forecast.map((f, i) => (
            <li key={f.date} className={`rounded-lg border p-2 ${i === 0 ? 'border-nexora-primary' : 'border-nexora-border'}`}>
              <span className="block text-xs text-nexora-text-secondary">{i === 0 ? t('revision.today_label') : day(f.date)}</span>
              <span className="font-semibold">{f.due}</span>
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

function History() {
  const { t, i18n } = useTranslation();
  const history = useRevisionHistory();
  if (history.isLoading) return <Skeleton className="h-48" />;
  if (history.error || !history.data) return <ErrorState error={history.error} onRetry={() => void history.refetch()} />;
  const names = ['again', 'hard', 'good', 'easy'];
  return (
    <Card>
      <CardBody>
        {history.data.reviews.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('revision.history_empty')}</p> : (
          <ul className="divide-y divide-nexora-border text-sm">
            {history.data.reviews.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate">{r.front}</span>
                <Badge tone={r.rating === 1 ? 'danger' : r.rating === 2 ? 'warning' : 'success'}>{t(`revision.r_${names[r.rating - 1]}`)}</Badge>
                <span className="text-xs text-nexora-text-secondary">
                  {t('revision.next_review', { when: gapText(r.interval_s, i18n.language) })}
                  {' · '}{relativeTime(r.reviewed_at, i18n.language)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function Stats({ subjectId }: { subjectId: string }) {
  const { t, i18n } = useTranslation();
  const stats = useRevisionStats(30, subjectId, true);
  if (stats.isLoading) return <Skeleton className="h-48" />;
  if (stats.error || !stats.data) return <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />;
  const s = stats.data;
  const pct = (x: number | null) => (x === null ? '-' : `${Math.round(x * 100)}%`);
  const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' });
  const total = Object.values(s.ratings).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label={t('revision.retention')} value={pct(s.retention)} hint={t('revision.target', { pct: Math.round(s.target * 100) })} />
        <Stat label={t('revision.average_recall')} value={pct(s.average_recall)} />
        <Stat label={t('revision.mature')} value={String(s.mature)} />
        <Stat label={t('revision.reviews')} value={String(s.reviews)} hint={t('revision.reviews_n', { count: s.reviews })} />
      </div>
      <p className="text-xs text-nexora-text-secondary">{t('revision.retention_text', { days: s.days })}</p>
      <Card>
        <CardHeader title={t('revision.per_day')} />
        <CardBody>
          {s.reviews === 0 ? <p className="text-sm text-nexora-text-secondary">{t('revision.not_enough')}</p> : (
            <Bars label={t('revision.per_day')} rows={s.daily.map((d) => ({ key: d.date, label: day(d.date), value: d.reviews,
              tip: `${day(d.date)}: ${t('revision.reviews_n', { count: d.reviews })}${d.retention !== null ? ` · ${t('revision.retention')} ${pct(d.retention)}` : ''}` }))} />
          )}
        </CardBody>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader title={t('revision.ratings')} />
          <CardBody className="space-y-2 text-sm">
            {(['again', 'hard', 'good', 'easy'] as const).map((r) => (
              <div key={r} className="flex items-center gap-2">
                <span className="w-24">{t(`revision.r_${r}`)}</span>
                <div className="h-2 flex-1 rounded bg-nexora-surface-subtle">
                  <div className="h-2 rounded" style={{ width: `${total ? (s.ratings[r] / total) * 100 : 0}%`, backgroundColor: 'var(--nexora-primary)' }} />
                </div>
                <span className="w-10 text-right">{s.ratings[r]}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t('revision.by_subject')} />
          <CardBody className="text-sm">
            {s.subjects.length === 0 ? <p className="text-nexora-text-secondary">{t('revision.not_enough')}</p> : (
              <ul className="space-y-1">
                {s.subjects.map((x) => (
                  <li key={x.subject_id} className="flex gap-2">
                    <span className="min-w-0 flex-1 truncate">{x.name}</span>
                    <span className="font-medium">{pct(x.retention)}</span>
                    <span className="text-xs text-nexora-text-secondary">{t('revision.reviews_n', { count: x.checked })}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function FromSyllabus({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'today';
  const [session, setSession] = useState<Session | null>(null);
  const setTab = (value: string) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', value); return n; }, { replace: true });
  // a session is on the hub's subject (with the cards in no subject) unless a collection was started: then that
  // collection's subject, or, for the cards in no subject, no subject filter at all
  if (session) {
    const own = session.subject === undefined;
    return <ReviewSession subjectId={own ? subjectId : session.subject ?? undefined} unfiled={own} topicId={session.topic}
                          mode={session.mode} onClose={() => setSession(null)} />;
  }
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList label={t('nav.revision')}>
        {TABS.map((k) => <TabsTrigger key={k} value={k}>{t(`revision.tab_${k}`)}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="today"><Today subjectId={subjectId} onStart={setSession} /></TabsContent>
      <TabsContent value="cards"><CardsList key={subjectId} subjectId={subjectId} section={1} unfiled /></TabsContent>
      <TabsContent value="difficult"><Difficult subjectId={subjectId} onStart={setSession} /></TabsContent>
      <TabsContent value="schedule"><Schedule subjectId={subjectId} /></TabsContent>
      <TabsContent value="exam"><MemoryForecast subjectId={subjectId} onStart={() => setSession({ mode: 'today' })} /></TabsContent>
      <TabsContent value="history"><History /></TabsContent>
      <TabsContent value="stats"><Stats subjectId={subjectId} /></TabsContent>
    </Tabs>
  );
}

/** Section 2: cards from the student's own files, made only when asked, and cards the student writes. */
function FromNotes({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [writing, setWriting] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm text-nexora-text-secondary">{t('revision.notes_line')}</p>
        <Button variant="secondary" icon={<PenLine className="h-4 w-4" aria-hidden />} onClick={() => setWriting(true)}>{t('revision.write_own')}</Button>
      </div>
      <MakeCards key={subjectId} subjectId={subjectId} section={2} />
      <CardsList key={`${subjectId}-${params.get('note') ?? ''}`} subjectId={subjectId} section={2} unfiled noteId={params.get('note') ?? undefined} />
      {writing && <CardEditor open onOpenChange={setWriting} subjectId={subjectId} />}
    </div>
  );
}

export function RevisionPage() {
  const { t } = useTranslation();
  return (
    <HubFrame hub="revision" title={t('nav.revision')} line={t('hubs.revision')}
              section1={(id) => <FromSyllabus subjectId={id} />} section2={(id) => <FromNotes subjectId={id} />} />
  );
}
