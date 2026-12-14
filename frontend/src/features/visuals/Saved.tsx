/** The visuals the student saved, each with its level and example. */
import { useTranslation } from 'react-i18next';
import { Bookmark, Trash2 } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, IconButton, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useSavedVisuals, useVisualActions } from './hooks';
import { findVisual, OWN } from './registry';
import type { SavedVisual } from './types';

export function SavedPanel({ onOpen }: { onOpen: (saved: SavedVisual) => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const saved = useSavedVisuals();
  const { removeSaved } = useVisualActions();
  if (saved.isPending) return <Skeleton className="h-32" />;
  if (saved.isError) return <ErrorState error={saved.error} onRetry={() => void saved.refetch()} />;
  // a visual that this version no longer has is not offered
  const rows = saved.data.visuals.flatMap((s) => { const visual = findVisual(s.visual_id); return visual ? [{ s, visual }] : []; });
  if (!rows.length) return <Card><EmptyState icon={<Bookmark className="h-5 w-5" aria-hidden />} title={t('visuals.sav.empty')} description={t('visuals.sav.empty_hint')} /></Card>;
  return (
    <section aria-labelledby="vis-saved" className="space-y-3">
      <h2 id="vis-saved" className="text-sm font-semibold text-nexora-text-main">{t('visuals.sav.visuals')}</h2>
      <ul className="space-y-2">
        {rows.map(({ s, visual }) => {
          const example = s.example === OWN ? s.formula : visual.names?.[s.example] ?? (visual.examples.includes(s.example) ? t(`visuals.ex.${s.example}`) : '');
          return (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-nexora-border bg-white px-4 py-3">
              <button type="button" onClick={() => onOpen(s)} className="min-w-0 text-left hover:text-nexora-primary">
                <span className="font-medium text-nexora-text-main">{t(`visuals.v.${visual.id}.title`)}</span>
                <span className="ml-2 inline-flex flex-wrap gap-1.5"><Badge tone="primary">{t(`labs.level.${s.level}`)}</Badge>{example && <Badge>{example}</Badge>}</span>
              </button>
              <IconButton label={t('visuals.sav.delete')} onClick={() => removeSaved.mutate(s.id, { onSuccess: () => notify({ kind: 'success', title: t('visuals.sav.deleted') }) })}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
