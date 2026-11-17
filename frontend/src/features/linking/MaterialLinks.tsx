/** The topics a material teaches: Nexora's suggestions (to confirm) and the student's links, each with its reason. */
import { useTranslation } from 'react-i18next';
import { ListTree, Search } from 'lucide-react';
import type { MaterialDetail } from '../../types';
import { Button } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useSuggestLinks, useUpdateMaterial } from '../materials/hooks';
import { LinkCard } from './LinkCard';

export function MaterialLinks({ detail, children }: { detail: MaterialDetail; children?: React.ReactNode }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const m = detail.material;
  const suggest = useSuggestLinks(m.id);
  const update = useUpdateMaterial(m.id);
  const mode = m.link_mode ?? 'suggest';
  const links = detail.mappings.filter((x) => x.status !== 'rejected');
  const waiting = links.filter((x) => x.status === 'suggested' || x.status === 'needs_review').length;

  const run = () => suggest.mutate(undefined, {
    onSuccess: (res) => {
      const s = res.suggestion;
      if (s.status !== 'done') notify({ kind: 'info', title: t(`links.suggest_status_${s.status}`) });
      else if (!s.suggested && !s.updated) notify({ kind: 'info', title: t('links.suggest_none') });
      else notify({ kind: 'success', title: t('links.suggest_done', { n: s.suggested ?? 0, u: s.updated ?? 0 }) });
    },
    onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
  });

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <ListTree className="h-4 w-4 text-nexora-primary" aria-hidden />{t('links.in_material')}
      </h3>
      {!m.deleted_at && (
        <fieldset className="space-y-1 text-sm">
          <legend className="mb-1 text-xs font-medium text-nexora-text-secondary">{t('links.mode_label')}</legend>
          {(['suggest', 'manual'] as const).map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input type="radio" name={`link-mode-${m.id}`} checked={mode === value}
                     onChange={() => update.mutate({ link_mode: value })} />
              {t(`links.mode_${value}`)}
            </label>
          ))}
        </fieldset>
      )}
      {!m.deleted_at && mode === 'suggest' && (
        <Button size="sm" variant="secondary" loading={suggest.isPending} icon={<Search className="h-3.5 w-3.5" aria-hidden />} onClick={run}>
          {suggest.isPending ? t('links.suggesting') : t('links.suggest')}
        </Button>
      )}
      {waiting > 0 && <p className="text-sm font-medium text-nexora-warning">{t('links.waiting', { count: waiting })}</p>}
      {links.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('materials.no_mappings')}</p> : (
        <ul className="space-y-2">
          {links.map((x) => (
            <LinkCard key={x.id} heading={`${x.topic_title ?? ''}${x.unit_number ? ` · ${t('syllabus.unit')} ${x.unit_number}` : ''}`}
                      link={{ ...x, mapping_id: x.id, title: m.title, kind: m.kind }} />
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}
