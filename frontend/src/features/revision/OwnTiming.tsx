/** A student's own FSRS settings (U5). Says honestly how many reviews there are, and keeps the standard timing unless
 * the student's own numbers predicted their newest reviews better. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Timer } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Card, CardBody, CardHeader, ErrorState, ProgressBar, Skeleton } from '../../components/ui/primitives';
import { Switch } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { revisionKeys } from './hooks';

export interface OwnTimingState {
  status: 'not_enough' | 'ready' | 'working' | 'kept' | 'defaults_better';
  counted: number; needed: number; can_fit: boolean; in_use: boolean;
  result: { kept: boolean; enabled: boolean; reviews: number; held_out: number; loss_default: number; loss_personal: number; fitted_at: string } | null;
}
const KEY = ['revision', 'personal'] as const;

export function OwnTiming() {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: KEY, queryFn: () => api.get<OwnTimingState>('/revision/personal'),
    refetchInterval: (q) => (q.state.data?.status === 'working' ? 5000 : false),
  });
  const failed = (e: unknown) => notify({ kind: 'error', title: (e as Error).message });
  const fit = useMutation({
    mutationFn: () => api.post<OwnTimingState>('/revision/personal/fit'),
    onSuccess: (data) => qc.setQueryData(KEY, data), onError: failed,
  });
  const use = useMutation({
    mutationFn: (enabled: boolean) => api.patch<OwnTimingState>('/revision/personal', { enabled }),
    onSuccess: (data) => { qc.setQueryData(KEY, data); void qc.invalidateQueries({ queryKey: revisionKeys.overview }); }, onError: failed,
  });
  if (state.isLoading) return <Skeleton className="h-40" />;
  if (state.error || !state.data?.status) return <ErrorState error={state.error} onRetry={() => void state.refetch()} />;
  const d = state.data;
  const num = (x: number) => x.toLocaleString(i18n.language, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return (
    <Card>
      <CardHeader icon={<Timer className="h-5 w-5" aria-hidden />} title={t('own_fsrs.title')} description={t('own_fsrs.text')} />
      <CardBody className="space-y-3 text-sm">
        {d.status === 'not_enough' && (
          <>
            <p role="status">{t('own_fsrs.not_enough', { counted: d.counted, needed: d.needed })}</p>
            <ProgressBar value={Math.min(d.counted, d.needed)} max={d.needed} label={t('own_fsrs.title')} />
            <p className="text-xs text-nexora-text-secondary">{t('own_fsrs.counts')}</p>
          </>
        )}
        {d.status === 'ready' && <p>{t('own_fsrs.ready', { counted: d.counted })}</p>}
        {d.status === 'working' && <p role="status">{t('own_fsrs.working')}</p>}
        {(d.status === 'kept' || d.status === 'defaults_better') && <p role="status" className="font-medium">{t(`own_fsrs.${d.status}`)}</p>}
        {d.result && d.status !== 'working' && (
          <p className="text-xs text-nexora-text-secondary">
            {t('own_fsrs.based_on', { reviews: d.result.reviews, held_out: d.result.held_out, own: num(d.result.loss_personal), standard: num(d.result.loss_default) })}
          </p>
        )}
        {d.status === 'kept' && (
          <label className="flex items-center gap-3">
            <Switch checked={d.in_use} disabled={use.isPending} onCheckedChange={(v) => use.mutate(v)} label={t('own_fsrs.use')} />
            <span>{t('own_fsrs.use')} <span className="text-xs text-nexora-text-secondary">{t('own_fsrs.applies')}</span></span>
          </label>
        )}
        {d.can_fit && <Button variant="secondary" loading={fit.isPending} onClick={() => fit.mutate()}>{t(d.result ? 'own_fsrs.again' : 'own_fsrs.fit')}</Button>}
      </CardBody>
    </Card>
  );
}
