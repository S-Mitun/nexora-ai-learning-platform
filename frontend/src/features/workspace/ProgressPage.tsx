/**
 * Progress: "How much have I actually learned?" (docs/HUB_SPECIFICATIONS.md #9). Section 1, tabs (`?tab=`):
 * What I know (coverage, mastery per syllabus topic, gaps, trends, from Section 1 work) · Mistakes (patterns and
 * repair) · Activity (06R: a GitHub style contribution calendar, what the time went on, and the timeline; only
 * recorded activity, live through Supabase). Section 2: the doubts asked and which the notes answered.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarCheck2, History, X } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Select, Skeleton } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { HubFrame } from '../../app/shell/HubFrame';
import { DoubtList } from '../assistant/doubts';
import { cn } from '../../lib/cn';
import { Learned } from '../progress/Learned';
import { Mistakes } from '../progress/Mistakes';
import { ActivityHeatmap, ActivityList, ActivityOverview } from './activity';
import { useActivity, useCalendar, useHome, useLiveWorkspace } from './hooks';

const GROUPS = ['context', 'subject', 'syllabus', 'topic', 'material', 'chat', 'note', 'practice', 'revision', 'lab', 'visual', 'map', 'pathway'] as const;

function Activity() {
  const { t, i18n } = useTranslation();
  const home = useHome();
  const [year, setYear] = useState<number | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [group, setGroup] = useState('');
  const calendar = useCalendar(year);
  const activity = useActivity({ subject: subject || undefined, group: group || undefined, day: day ?? undefined });
  const live = useLiveWorkspace();

  if (home.isLoading) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-72" /></div>;
  if (home.isError || !home.data) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
  const { summary } = home.data;
  const items = activity.data?.pages.flatMap((p) => p.items) ?? [];
  const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`)
    .toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-3 mb-6" aria-label={t('progress.activity')}>
        {[[t('progress.total'), summary.events_total], [t('progress.active_days'), summary.active_days_30], [t('progress.week'), summary.events_7d]]
          .map(([label, value]) => (
            <Card key={String(label)} className="p-4">
              <p className="text-xs font-medium text-nexora-text-secondary">{label}</p>
              <p className="mt-1 text-2xl font-semibold text-nexora-text-main">{value}</p>
            </Card>
          ))}
      </section>

      <Card className="min-w-0">
        <CardHeader icon={<CalendarCheck2 className="w-5 h-5" aria-hidden />} title={t('progress.calendar')} action={
          <div className="flex flex-wrap items-center justify-end gap-1" role="group" aria-label={t('progress.pick_year')}>
            {live && (
              <span className="mr-2 inline-flex items-center gap-1.5 text-xs text-nexora-text-secondary" title={t('progress.live_hint')}>
                <span className="h-2 w-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" aria-hidden />{t('progress.live')}
              </span>
            )}
            {[null, ...(calendar.data?.years ?? [])].map((y) => (
              <button key={y ?? 'last'} type="button" aria-pressed={year === y}
                      onClick={() => { setYear(y); setDay(null); }}
                      className={cn('rounded-md px-2.5 py-1 text-xs font-medium',
                        year === y ? 'bg-nexora-primary text-white' : 'text-nexora-text-secondary hover:bg-nexora-surface-secondary')}>
                {y ?? t('progress.last_12')}
              </button>
            ))}
          </div>
        } />
        <CardBody>
          {calendar.isLoading && <Skeleton className="h-40" />}
          {calendar.isError && <ErrorState error={calendar.error} onRetry={() => void calendar.refetch()} />}
          {calendar.data && (
            <>
              <ActivityHeatmap daily={calendar.data.daily} from={calendar.data.from} to={calendar.data.to}
                               year={calendar.data.year} selected={day} onSelect={setDay} />
              <ActivityOverview groups={calendar.data.groups} onPick={(g) => setGroup(g)} />
            </>
          )}
        </CardBody>
      </Card>

      <Card className="mt-6">
        <CardHeader icon={<History className="w-5 h-5" aria-hidden />}
                    title={day ? t('progress.on_day', { date: dayLabel(day) }) : t('progress.activity')}
                    action={day && (
                      <Button variant="secondary" onClick={() => setDay(null)}>
                        <X className="w-4 h-4" aria-hidden />{t('progress.show_all')}
                      </Button>
                    )} />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 mb-4">
            <Field label={t('progress.filter_subject')}>
              {(p) => (
                <Select {...p} value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option value="">{t('progress.all_subjects')}</option>
                  {summary.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t('progress.filter_type')}>
              {(p) => (
                <Select {...p} value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">{t('progress.all_types')}</option>
                  {GROUPS.map((g) => <option key={g} value={g}>{t(`progress.group_${g}`)}</option>)}
                </Select>
              )}
            </Field>
          </div>
          {activity.isLoading && <Skeleton className="h-40" />}
          {activity.isError && <ErrorState error={activity.error} onRetry={() => void activity.refetch()} />}
          {!activity.isLoading && items.length === 0 && <EmptyState title={t('progress.no_matching')} />}
          {items.length > 0 && <ActivityList events={items} byDay={!day} />}
          {activity.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" loading={activity.isFetchingNextPage} onClick={() => void activity.fetchNextPage()}>
                {t('progress.load_more')}
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
    </>
  );
}

const TABS = ['learned', 'mistakes', 'activity'] as const;

function FromSyllabus({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab') ?? '';
  const tab = (TABS as readonly string[]).includes(asked) ? asked : 'learned';
  const choose = (v: string) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (v === 'learned') next.delete('tab'); else next.set('tab', v);
    return next;
  }, { replace: true });
  return (
    <Tabs value={tab} onValueChange={choose}>
      <TabsList label={t('nav.progress')}>
        {TABS.map((k) => <TabsTrigger key={k} value={k}>{t(`learned.tab_${k}`)}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="learned"><Learned key={subjectId} subjectId={subjectId} /></TabsContent>
      <TabsContent value="mistakes"><Mistakes subjectId={subjectId} /></TabsContent>
      <TabsContent value="activity"><Activity /></TabsContent>
    </Tabs>
  );
}

export function ProgressPage() {
  const { t } = useTranslation();
  return (
    <HubFrame hub="progress" title={t('nav.progress')} line={t('hubs.progress')}
              section1={(id) => <FromSyllabus subjectId={id} />} section2={(id) => <DoubtList subjectId={id} />} />
  );
}
