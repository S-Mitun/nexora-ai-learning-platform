import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarCheck2, CheckCircle2, Circle, Clock, Layers, Lock, Repeat, Sparkles } from 'lucide-react';
import { useContextAction, useMeContext } from '../academics/hooks';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { ActivityHeatmap, ActivityList, relativeTime } from './activity';
import { useHome, useLiveWorkspace } from './hooks';

function Stat({ label, value, hint }: { label: string; value: number | string; hint: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-nexora-text-secondary">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-nexora-text-main">{value}</p>
      <p className="mt-0.5 text-xs text-nexora-text-secondary">{hint}</p>
    </Card>
  );
}

interface Step { key: string; done: boolean; stage?: string; to?: string }

function GettingStarted({ steps }: { steps: Step[] }) {
  const { t } = useTranslation();
  const done = steps.filter((s) => s.done).length;
  return (
    <Card>
      <CardHeader icon={<Sparkles className="w-5 h-5" aria-hidden />} title={t('home.getting_started')}
                  description={t('home.getting_started_progress', { done, total: steps.length })} />
      <CardBody className="pt-3">
        <ul className="space-y-2">
          {steps.map((s) => (
            <li key={s.key} className="flex items-center gap-3 text-sm">
              {s.done ? <CheckCircle2 className="w-5 h-5 text-nexora-success" aria-hidden />
                : s.stage ? <Lock className="w-5 h-5 text-nexora-text-secondary/60" aria-hidden />
                  : <Circle className="w-5 h-5 text-nexora-text-secondary" aria-hidden />}
              <span className={s.done ? 'text-nexora-text-secondary line-through' : 'text-nexora-text-main'}>
                {s.to && !s.done ? <Link className="hover:underline" to={s.to}>{t(`home.step_${s.key}`)}</Link> : t(`home.step_${s.key}`)}
              </span>
              {s.stage && !s.done && <Badge className="ml-auto">{t('home.available_in', { stage: s.stage })}</Badge>}
              <span className="sr-only">{s.done ? t('home.done') : t('home.not_done')}</span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

export function HomePage() {
  const { t, i18n } = useTranslation();
  const me = useMeContext();
  const home = useHome();
  const activate = useContextAction('activate');
  const { notify } = useToast();
  useLiveWorkspace();

  if (home.isLoading) {
    return <div className="space-y-4"><Skeleton className="h-16" /><div className="grid sm:grid-cols-3 gap-4">
      <Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div><Skeleton className="h-64" /></div>;
  }
  if (home.isError || !home.data) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;

  const { context, summary, recent_activity: recent, other_contexts: others } = home.data;
  const firstName = (me.data?.profile.full_name ?? '').split(' ')[0];
  const steps: Step[] = [
    { key: 'context', done: true },
    { key: 'subjects', done: summary.subjects.length > 0, to: '/settings/academics' },
    { key: 'material', done: false, stage: '08R' },
    { key: 'ask', done: false, stage: '13R' },
    { key: 'practice', done: false, stage: '15R' },
  ];

  return (
    <>
      <PageHeader
        eyebrow={context.title}
        title={firstName ? t('home.greeting_named', { name: firstName }) : t('home.greeting')}
        description={summary.last_activity_at
          ? t('home.last_active', { when: relativeTime(summary.last_activity_at, i18n.language) })
          : t('home.no_activity_yet')}
      />

      <section aria-label={t('home.stats')} className="grid gap-4 sm:grid-cols-3 mb-6">
        <Stat label={t('home.stat_active_days')} value={summary.active_days_30} hint={t('home.stat_active_days_hint')} />
        <Stat label={t('home.stat_week')} value={summary.events_7d} hint={t('home.stat_week_hint')} />
        <Stat label={t('home.stat_subjects')} value={summary.subjects.length} hint={context.programme_name ?? context.level_name ?? ''} />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <GettingStarted steps={steps} />

          <Card>
            <CardHeader icon={<Layers className="w-5 h-5" aria-hidden />} title={t('home.your_subjects')}
                        action={<Link to="/learning" className="text-sm text-nexora-primary hover:underline">{t('home.open_my_learning')}</Link>} />
            <CardBody>
              {summary.subjects.length === 0 ? (
                <EmptyState title={t('home.no_subjects')} />
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {summary.subjects.map((s) => (
                    <li key={s.id} className="rounded-xl border border-nexora-border bg-nexora-surface-subtle px-3 py-2.5">
                      <p className="text-sm font-medium text-nexora-text-main">{s.name}</p>
                      <p className="text-xs text-nexora-text-secondary">
                        {s.last_activity_at ? t('home.subject_last', { when: relativeTime(s.last_activity_at, i18n.language) })
                          : t('home.subject_not_started')}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader icon={<CalendarCheck2 className="w-5 h-5" aria-hidden />} title={t('home.activity_calendar')}
                        description={t('home.activity_calendar_hint')} />
            <CardBody><ActivityHeatmap daily={summary.daily} /></CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader icon={<Clock className="w-5 h-5" aria-hidden />} title={t('home.recent_activity')}
                        action={<Link to="/learning" className="text-sm text-nexora-primary hover:underline">{t('home.see_all')}</Link>} />
            <CardBody className="pt-2">
              {recent.length === 0 ? <EmptyState title={t('home.no_activity_yet')} /> : <ActivityList events={recent} />}
            </CardBody>
          </Card>

          <Card>
            <CardHeader icon={<Sparkles className="w-5 h-5" aria-hidden />} title={t('home.recommendations')} />
            <CardBody className="pt-2">
              <p className="text-sm text-nexora-text-secondary">{t('home.recommendations_empty')}</p>
            </CardBody>
          </Card>

          {others.filter((o) => !o.archived).length > 0 && (
            <Card>
              <CardHeader icon={<Repeat className="w-5 h-5" aria-hidden />} title={t('home.other_contexts')} />
              <CardBody className="pt-2 space-y-2">
                {others.filter((o) => !o.archived).map((o) => (
                  <div key={o.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm">{o.title}</span>
                    <Button size="sm" variant="secondary" loading={activate.isPending && activate.variables === o.id}
                            onClick={() => activate.mutate(o.id, {
                              onSuccess: () => notify({ kind: 'success', title: t('home.switched', { title: o.title }) }),
                            })}>
                      {t('home.switch')}
                    </Button>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
