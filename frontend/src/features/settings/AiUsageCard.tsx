/** Today's AI use (U5): every daily limit next to what is used, and the budget all AI help shares. */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Gauge } from 'lucide-react';
import { api } from '../../lib/api';
import { Alert, Card, CardBody, CardHeader, ErrorState, ProgressBar, Skeleton } from '../../components/ui/primitives';

export interface AiUsage {
  activities: { key: 'assistant' | 'notes' | 'practice' | 'cards'; used: number; limit: number }[];
  /** `share` is null when today's use could not be read */
  budget: { tokens: number | null; limit: number; share: number | null; calls: number | null };
  resets_at: string;
}

export const useAiUsage = () => useQuery({ queryKey: ['ai', 'usage'], queryFn: () => api.get<AiUsage>('/ai/usage'), staleTime: 0 });

export function AiUsageCard() {
  const { t, i18n } = useTranslation();
  const usage = useAiUsage();
  if (usage.isLoading) return <Skeleton className="h-44" />;
  if (usage.error || !usage.data?.activities) return <ErrorState error={usage.error} onRetry={() => void usage.refetch()} />;
  const { activities, budget, resets_at } = usage.data;
  const pct = budget.share === null ? null : Math.round(budget.share * 100);
  const time = new Date(resets_at).toLocaleTimeString(i18n.language, { hour: 'numeric', minute: '2-digit' });
  return (
    <Card>
      <CardHeader icon={<Gauge className="h-5 w-5" aria-hidden />} title={t('ai_use.title')} description={t('ai_use.resets', { time })} />
      <CardBody className="space-y-4 text-sm">
        {pct === 100 && <Alert tone="warning">{t('ai_use.used_up')}</Alert>}
        <div className="space-y-1">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="font-medium">{t('ai_use.budget')}</span>
            <span className="text-nexora-text-secondary">{pct === null ? t('ai_use.unknown') : t('ai_use.budget_used', { pct })}</span>
          </div>
          {pct !== null && <ProgressBar value={pct} label={t('ai_use.budget')} />}
          <p className="text-xs text-nexora-text-secondary">{t('ai_use.budget_text')}</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {activities.map((a) => (
            <li key={a.key} className="space-y-1">
              <div className="flex justify-between gap-2">
                <span>{t(`ai_use.${a.key}`)}</span>
                <span className="text-nexora-text-secondary">{t('ai_use.of', { used: a.used, limit: a.limit })}</span>
              </div>
              <ProgressBar value={a.used} max={a.limit} label={t(`ai_use.${a.key}`)} />
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
