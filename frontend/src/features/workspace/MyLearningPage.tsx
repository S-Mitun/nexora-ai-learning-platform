import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarCheck2, History, Layers } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, PageHeader, Select, Skeleton } from '../../components/ui/primitives';
import { ActivityHeatmap, ActivityList, relativeTime } from './activity';
import { useActivity, useHome, useLiveWorkspace } from './hooks';

const GROUPS = ['context', 'subject', 'material', 'chat', 'note', 'practice', 'revision', 'lab', 'visual', 'map'] as const;

export function MyLearningPage() {
  const { t, i18n } = useTranslation();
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
      <PageHeader eyebrow={context.title} title={t('nav.learning')} description={t('learning.description')} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader icon={<Layers className="w-5 h-5" aria-hidden />} title={t('learning.subjects')}
                      description={t('learning.subjects_hint')} />
          <CardBody>
            {summary.subjects.length === 0 ? <EmptyState title={t('home.no_subjects')} /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-nexora-text-secondary">
                      <th scope="col" className="py-2 pr-3 font-medium">{t('learning.col_subject')}</th>
                      <th scope="col" className="py-2 pr-3 font-medium">{t('learning.col_activities')}</th>
                      <th scope="col" className="py-2 font-medium">{t('learning.col_last')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nexora-border">
                    {summary.subjects.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 font-medium text-nexora-text-main">{s.name}</td>
                        <td className="py-2.5 pr-3">{s.events}</td>
                        <td className="py-2.5 text-nexora-text-secondary">
                          {s.last_activity_at ? relativeTime(s.last_activity_at, i18n.language) : t('home.subject_not_started')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader icon={<CalendarCheck2 className="w-5 h-5" aria-hidden />} title={t('home.activity_calendar')} />
          <CardBody>
            <ActivityHeatmap daily={summary.daily} />
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-nexora-text-secondary">{t('learning.total')}</dt><dd className="font-semibold">{summary.events_total}</dd></div>
              <div><dt className="text-xs text-nexora-text-secondary">{t('home.stat_active_days')}</dt><dd className="font-semibold">{summary.active_days_30}</dd></div>
            </dl>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader icon={<History className="w-5 h-5" aria-hidden />} title={t('learning.timeline')} description={t('learning.timeline_hint')} />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 mb-4">
            <Field label={t('learning.filter_subject')}>
              {(p) => (
                <Select {...p} value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option value="">{t('learning.all_subjects')}</option>
                  {summary.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t('learning.filter_type')}>
              {(p) => (
                <Select {...p} value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">{t('learning.all_types')}</option>
                  {GROUPS.map((g) => <option key={g} value={g}>{t(`learning.group_${g}`)}</option>)}
                </Select>
              )}
            </Field>
          </div>
          {activity.isLoading && <Skeleton className="h-40" />}
          {activity.isError && <ErrorState error={activity.error} onRetry={() => void activity.refetch()} />}
          {!activity.isLoading && items.length === 0 && <EmptyState title={t('learning.no_matching')} />}
          {items.length > 0 && <ActivityList events={items} />}
          {activity.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" loading={activity.isFetchingNextPage} onClick={() => void activity.fetchNextPage()}>
                {t('learning.load_more')}
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
    </>
  );
}
