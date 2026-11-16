/** Settings › AI services — which AI capability Nexora uses for what, and whether it is ready (no secrets shown). */
import { useTranslation } from 'react-i18next';
import { Cpu } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, ErrorState, Skeleton } from '../../components/ui/primitives';
import { useAiCapabilities } from './hooks';

const PROVIDER_LABEL = { groq: 'Groq', sarvam: 'Sarvam AI', gemini: 'Google Gemini', tesseract: 'Tesseract (offline)' } as const;

export function AiServicesPage() {
  const { t } = useTranslation();
  const caps = useAiCapabilities();
  if (caps.isLoading) return <Skeleton className="h-64" />;
  if (caps.isError || !caps.data) return <ErrorState error={caps.error} onRetry={() => void caps.refetch()} />;
  const groups = (['sarvam', 'groq', 'gemini', 'tesseract'] as const).map((p) => [p, caps.data.capabilities.filter((c) => c.provider === p)] as const);
  return (
    <div className="space-y-6">
      <p className="text-sm text-nexora-text-secondary">{t('ai.settings_intro')}</p>
      {groups.map(([provider, items]) => (
        <Card key={provider}>
          <CardHeader icon={<Cpu className="w-5 h-5" aria-hidden />} title={PROVIDER_LABEL[provider]}
                      description={t(`ai.provider_${provider}`)} />
          <CardBody className="pt-2">
            <ul className="divide-y divide-nexora-border">
              {items.map((c) => (
                <li key={c.key} className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium text-nexora-text-main">{t(`ai.cap_${c.key}`)}</span>
                    <span className="block text-xs text-nexora-text-secondary">{c.used_for}</span>
                    {c.model && <span className="block text-xs text-nexora-text-secondary" title={t('ai.model')}>{c.model}</span>}
                  </span>
                  {c.configured && !c.note ? <Badge tone="success">{t('ai.ready')}</Badge>
                    : <Badge tone="warning" title={c.note ?? undefined}>{c.note ?? t('ai.not_configured')}</Badge>}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
