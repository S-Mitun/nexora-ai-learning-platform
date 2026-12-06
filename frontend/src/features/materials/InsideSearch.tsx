/** 12R — search inside the student's files: passages that answer the words typed, with their pages. */
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { FileSearch } from 'lucide-react';
import { Skeleton } from '../../components/ui/primitives';
import { ApiException } from '../../lib/api';
import type { MaterialKind } from '../../types';
import { KindIcon } from './parts';
import { useInsideSearch, type InsideHit } from './hooks';

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The question's words, highlighted where they appear in the passage. */
export function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  const words = terms.filter((w) => w.length > 1).sort((a, b) => b.length - a.length);
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.map(escapeRegExp).join('|')})`, 'giu'));
  return (
    <>
      {parts.map((part, i) =>
        words.some((w) => w.toLowerCase() === part.toLowerCase())
          ? <mark key={i} className="rounded bg-nexora-primary/15 px-0.5 text-nexora-text-main">{part}</mark>
          : <Fragment key={i}>{part}</Fragment>)}
    </>
  );
}

function where(hit: InsideHit, t: (k: string) => string) {
  const unit = hit.kind === 'pptx' || hit.kind === 'ppt' ? t('materials.slide_short') : t('materials.page_short');
  return hit.page_from === hit.page_to ? `${unit} ${hit.page_from}` : `${unit} ${hit.page_from}-${hit.page_to}`;
}

export function InsideSearch({ q, subjectId, onOpen }: {
  q: string; subjectId?: string; onOpen: (id: string, page?: number, view?: 'original' | 'read') => void;
}) {
  const { t } = useTranslation();
  const search = useInsideSearch(q, subjectId);
  if (q.trim().length < 3) return null;
  return (
    <section aria-label={t('materials.inside_heading')} className="space-y-2 border-t border-nexora-border pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-nexora-text-main">
        <FileSearch className="h-4 w-4 text-nexora-primary" aria-hidden />
        {t('materials.inside_heading')}
      </h3>
      {search.isLoading && <Skeleton className="h-24" />}
      {search.isError && (
        <p className="text-sm text-nexora-text-secondary">
          {search.error instanceof ApiException && search.error.status === 503 ? t('materials.inside_busy') : t('materials.inside_none')}
        </p>
      )}
      {search.data && search.data.results.length === 0 && (
        <p className="text-sm text-nexora-text-secondary">{t('materials.inside_none')}</p>
      )}
      {search.data && search.data.results.length > 0 && (
        <>
          {search.data.evidence === 'none' && (
            <p className="text-sm text-nexora-text-secondary">{t('materials.inside_weak')}</p>
          )}
          <ul className="space-y-2">
            {search.data.results.map((hit, i) => (
              <li key={`${hit.material_id}-${hit.page_from}-${i}`}>
                <button type="button" onClick={() => onOpen(hit.material_id, hit.page_from, 'original')}
                        className="w-full rounded-lg border border-nexora-border p-3 text-left hover:bg-nexora-surface-subtle">
                  <span className="flex items-center gap-2 text-sm">
                    <KindIcon kind={(hit.kind ?? 'pdf') as MaterialKind} />
                    <span className="min-w-0 flex-1 truncate font-medium text-nexora-text-main">{hit.title}</span>
                    <span className="shrink-0 text-xs text-nexora-primary">{where(hit, t)}</span>
                  </span>
                  <span className="mt-1 line-clamp-3 block text-sm text-nexora-text-secondary">
                    <Highlighted text={hit.text} terms={search.data.terms} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
