/** 10R "Prepare every topic": queue every topic's article at all four levels; the worker writes them a few at a time. */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Card, CardBody, CardHeader } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { usePrepareAll, type JobsResponse } from './hooks';
import { NightArticles } from './NightArticles';

export function PrepareAllCard() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const prepare = usePrepareAll();
  const pending = useQuery({
    queryKey: ['jobs', 'articles-pending'],
    queryFn: () => api.get<JobsResponse>('/jobs?kind=build_article&active=true&limit=100'),
    refetchInterval: (q) => ((q.state.data?.jobs?.length ?? 0) > 0 ? 15_000 : false),
  });
  const left = pending.data?.jobs?.length ?? 0;
  return (
    <Card>
      <CardHeader icon={<Sparkles className="w-5 h-5" aria-hidden />} title={t('prepare.title')} />
      <CardBody className="flex flex-wrap items-center gap-3">
        <Button loading={prepare.isPending} onClick={() => prepare.mutate({}, {
          onSuccess: (r) => notify({ kind: 'success', title: r.queued ? t('prepare.queued', { queued: r.queued, ready: r.already_ready }) : t('prepare.none') }),
          onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
        })}>
          {t('prepare.button')}
        </Button>
        {left > 0 && <span className="text-sm text-nexora-text-secondary" role="status">
          {t('prepare.progress', { left: left >= 100 ? '100+' : left })}
        </span>}
        <NightArticles />
      </CardBody>
    </Card>
  );
}
