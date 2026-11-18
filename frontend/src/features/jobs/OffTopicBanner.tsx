/** 10R relevance guard: a material that does not fit the workspace — Keep, Move or Trash (the student decides). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Select } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useContexts } from '../academics/hooks';
import { useMaterialAction } from '../materials/hooks';
import type { Material } from '../../types';
import { useNotifications, useRelevanceDecision } from './hooks';

export function OffTopicBanner({ material, onTrashed }: { material: Material; onTrashed?: () => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const contexts = useContexts();
  const inbox = useNotifications();
  const decide = useRelevanceDecision(material.id);
  const trash = useMaterialAction();
  const others = (contexts.data ?? []).filter((c) => !c.is_active && !c.archived_at);
  // Nexora's suggestion of a better workspace travels with the off-topic notification
  const hint = inbox.data?.items?.find((n) => n.kind === 'off_topic' && n.data.material_id === material.id)?.data
    .move_to as { context_id: string; title: string } | null | undefined;
  const [target, setTarget] = useState(hint?.context_id ?? '');
  const chosen = target || hint?.context_id || '';
  if (material.relevance_status !== 'quarantined' || material.deleted_at) return null;
  const fail = (e: unknown) => notify({ kind: 'error', title: (e as Error).message });

  return (
    <Alert tone="warning" title={t('relevance.banner_title')}>
      <p>{material.relevance_reason ?? ''} {t('relevance.banner_text')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" loading={decide.isPending && decide.variables?.decision === 'keep'}
                onClick={() => decide.mutate({ decision: 'keep' }, { onSuccess: () => notify({ kind: 'success', title: t('relevance.kept') }), onError: fail })}>
          {t('relevance.keep')}
        </Button>
        {others.length > 0 ? (
          <span className="flex items-center gap-1">
            <Select aria-label={t('relevance.choose_context')} className="h-8 w-48 text-xs" value={chosen}
                    onChange={(e) => setTarget(e.target.value)}>
              <option value="">{t('relevance.choose_context')}</option>
              {others.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </Select>
            <Button size="sm" variant="secondary" disabled={!chosen}
                    loading={decide.isPending && decide.variables?.decision === 'move'}
                    onClick={() => decide.mutate({ decision: 'move', context_id: chosen }, {
                      onSuccess: () => { notify({ kind: 'success', title: t('relevance.moved') }); onTrashed?.(); }, onError: fail })}>
              {chosen ? t('relevance.move_to', { title: others.find((c) => c.id === chosen)?.title ?? '' }) : t('relevance.move')}
            </Button>
          </span>
        ) : <span className="text-xs">{t('relevance.no_other_context')}</span>}
        <Button size="sm" variant="ghost" loading={trash.isPending}
                onClick={() => trash.mutate({ id: material.id, action: 'trash' }, {
                  onSuccess: () => { notify({ kind: 'success', title: t('materials.moved_to_trash') }); onTrashed?.(); }, onError: fail })}>
          {t('relevance.remove')}
        </Button>
      </div>
    </Alert>
  );
}
