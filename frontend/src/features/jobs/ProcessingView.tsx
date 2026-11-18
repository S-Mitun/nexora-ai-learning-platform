/** 10R "Processing" — every background step Nexora takes with the student's files, in plain words. */
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Circle, Loader2, X } from 'lucide-react';
import { HelpHint } from '../../components/ui/HelpHint';
import { Badge, Button, Card, CardBody, EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useCancelJob, useJobs, type Job, type JobStatus } from './hooks';

const TONE: Record<JobStatus, 'neutral' | 'primary' | 'success' | 'warning' | 'danger'> = {
  queued: 'neutral', running: 'primary', done: 'success', failed: 'danger', cancelled: 'neutral',
};

function StageIcon({ status }: { status: string }) {
  if (status === 'done') return <CheckCircle2 className="h-3.5 w-3.5 text-nexora-success" aria-hidden />;
  if (status === 'running') return <Loader2 className="h-3.5 w-3.5 animate-spin text-nexora-primary" aria-hidden />;
  return <Circle className="h-3.5 w-3.5 text-nexora-text-secondary" aria-hidden />;
}

export function JobRow({ job, titles }: { job: Job; titles: Record<string, string> }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const cancel = useCancelJob();
  const subject = job.target.material_id ? titles[job.target.material_id] : undefined;
  const level = job.target.level ? t(`jobs.level_${job.target.level}`) : undefined;
  const retrying = job.status === 'queued' && job.attempts > 0 && job.error;
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-nexora-text-main">{t(`jobs.kind_${job.kind}`)}</span>
          {(subject || level) && <span className="text-nexora-text-secondary"> · {[subject, level].filter(Boolean).join(' · ')}</span>}
          <span className="block text-xs text-nexora-text-secondary">{new Date(job.created_at).toLocaleString(i18n.language)}</span>
        </span>
        <Badge tone={TONE[job.status]}>{t(`jobs.status_${job.status}`)}</Badge>
        {job.status === 'queued' && (
          <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" aria-hidden />} loading={cancel.isPending}
                  aria-label={`${t('jobs.cancel')}: ${t(`jobs.kind_${job.kind}`)}`}
                  onClick={() => cancel.mutate(job.id, { onSuccess: () => notify({ kind: 'success', title: t('jobs.cancelled') }) })}>
            {t('jobs.cancel')}
          </Button>
        )}
      </div>
      {job.status !== 'cancelled' && job.stages.length > 0 && (
        <ol className="flex flex-wrap gap-x-4 gap-y-1" aria-label={t(`jobs.kind_${job.kind}`)}>
          {job.stages.map((s) => (
            <li key={s.name} className="flex items-center gap-1 text-xs text-nexora-text-secondary"
                title={s.note ?? undefined}>
              <StageIcon status={s.status} />
              <span>{s.name}</span>
              <span className="sr-only">({t(`jobs.stage_${s.status}`)})</span>
            </li>
          ))}
        </ol>
      )}
      {retrying && <p className="text-xs text-nexora-warning">{t('jobs.retry_note', { n: job.attempts + 1, max: job.max_attempts })}</p>}
      {job.status === 'failed' && job.error && <p className="text-xs text-nexora-danger">{job.error}</p>}
    </li>
  );
}

export function ProcessingView({ titles }: { titles: Record<string, string> }) {
  const { t } = useTranslation();
  const jobs = useJobs();
  return (
    <Card>
      <CardBody className="space-y-3">
        <p className="text-sm text-nexora-text-secondary">{t('jobs.purpose')}</p>
        <HelpHint steps={[t('jobs.how_1'), t('jobs.how_2'), t('jobs.how_3')]} />
        {jobs.isLoading && <Skeleton className="h-32" />}
        {jobs.isError && <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />}
        {jobs.data && (!jobs.data.jobs?.length ? <EmptyState title={t('jobs.empty')} /> : (
          <>
            <p className="text-xs font-medium text-nexora-text-secondary">
              {t('jobs.counts', { running: jobs.data.counts.running, queued: jobs.data.counts.queued })}
            </p>
            <ul className="divide-y divide-nexora-border">
              {jobs.data.jobs.map((j) => <JobRow key={j.id} job={j} titles={titles} />)}
            </ul>
          </>
        ))}
      </CardBody>
    </Card>
  );
}
