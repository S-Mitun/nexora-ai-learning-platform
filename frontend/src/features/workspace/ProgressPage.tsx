/**
 * Progress — "How much have I actually learned?" (docs/HUB_SPECIFICATIONS.md #14).
 * Available now: the learning-activity record (calendar, totals, filterable timeline).
 * Mastery, coverage and analytics arrive in 21R; nothing is invented meanwhile.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, CalendarCheck2, History } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, PageHeader, Select, Skeleton } from '../../components/ui/primitives';
import { ActivityHeatmap, ActivityList } from './activity';
import { useActivity, useHome, useLiveWorkspace } from './hooks';

const GROUPS = ['context', 'subject', 'syllabus', 'topic', 'material', 'chat', 'note', 'practice', 'revision', 'lab', 'visual', 'map'] as const;

export function ProgressPage() {
  const { t } = useTranslation();
  const home = useHome();
  const [subject, setSubject] = useState('');
  const [group, setGroup] = useState('');
  const activity = useActivity({ subject: subject || undefined, group: group || undefined });
  useLiveWorkspace();

  if (home.isLoading) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-72" /></div>;
  if (home.isError || !home.data) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
  const { context, summary } = home.data;
  const items = activity.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader eyebrow={context.title} title={t('nav.progress')} description={t('progress.description')} />

      <section className="grid gap-4 sm:grid-cols-3 mb-6" aria-label={t('progress.activity')}>
        {[[t('progress.total'), summary.events_total], [t('progress.active_days'), summary.active_days_30], [t('progress.week'), summary.events_7d]]
          .map(([label, value]) => (
            <Card key={String(label)} className="p-4">
              <p className="text-xs font-medium text-nexora-text-secondary">{label}</p>
              <p className="mt-1 text-2xl font-semibold text-nexora-text-main">{value}</p>
            </Card>
          ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader icon={<CalendarCheck2 className="w-5 h-5" aria-hidden />} title={t('progress.calendar')} description={t('progress.calendar_hint')} />
          <CardBody><ActivityHeatmap daily={summary.daily} weeks={20} /></CardBody>
        </Card>
        <Card>
          <CardHeader icon={<BarChart3 className="w-5 h-5" aria-hidden />} title={t('progress.coming_title')}
                      action={<Badge>{t('common_stage.available', { stage: '21R' })}</Badge>} />
          <CardBody className="pt-2"><p className="text-sm text-nexora-text-secondary">{t('progress.coming_text')}</p></CardBody>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader icon={<History className="w-5 h-5" aria-hidden />} title={t('progress.activity')} description={t('progress.activity_hint')} />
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
          {items.length > 0 && <ActivityList events={items} />}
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
