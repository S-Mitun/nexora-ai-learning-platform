/**
 * The Explore tab of Labs (18R): explainers with step, play and pause. Mounted by LabsPage.
 *
 * It only uses these values of the address, and keeps every other one (so `tab` and the labs' own values stay):
 *   show=gallery|compare|diagrams|saved, visual=<id>, level, ex=<example>, f=<formula>, subject=<id>, topic=<id>
 */
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, EmptyState } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { LEVELS, type Level } from '../labs/engine/spec';
import { ComparePanel } from './Compare';
import { DiagramPanel } from './Diagrams';
import { Gallery } from './Gallery';
import { findVisual } from './registry';
import { SavedPanel } from './Saved';
import { VisualPage, type VisualChoice } from './VisualPage';

export const SECTIONS = ['gallery', 'compare', 'diagrams', 'saved'] as const;
export type Section = (typeof SECTIONS)[number];
type Change = Record<string, string | null>;

/** Reads and changes the address without touching values that belong to others. */
export function useExploreAddress() {
  const [params, setParams] = useSearchParams();
  const change = useCallback((values: Change, replace = false) => setParams((old) => {
    const next = new URLSearchParams(old);
    Object.entries(values).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  }, { replace }), [setParams]);
  const wanted = params.get('level') as Level;
  return { params, change, level: LEVELS.includes(wanted) ? wanted : 'moderate' as Level };
}

export function ExploreTab() {
  const { t } = useTranslation();
  const { params, change, level } = useExploreAddress();
  const wanted = params.get('show') as Section;
  const section: Section = SECTIONS.includes(wanted) ? wanted : 'gallery';
  const id = params.get('visual');
  const visual = findVisual(id);
  const subjectId = params.get('subject') ?? '';
  const toList = () => change({ visual: null, ex: null, f: null });
  const onChoice = (next: Partial<VisualChoice>) => change({
    ...(next.level !== undefined && { level: next.level }), ...(next.example !== undefined && { ex: next.example, f: null }), ...(next.formula !== undefined && { f: next.formula }),
  }, true);
  return (
    <div className="space-y-5">
      <nav aria-label={t('visuals.sections')} className="flex flex-wrap gap-1.5">
        {SECTIONS.map((s) => (
          <button key={s} type="button" aria-current={s === section ? 'page' : undefined} onClick={() => change({ show: s === 'gallery' ? null : s, visual: null, ex: null, f: null })}
                  className={cn('rounded-full border px-3 py-1.5 text-sm font-medium', s === section ? 'border-nexora-primary bg-nexora-surface-highlight text-nexora-primary' : 'border-nexora-border bg-white text-nexora-text-secondary hover:bg-nexora-surface-secondary')}>
            {t(`visuals.show_${s}`)}
          </button>
        ))}
      </nav>
      {section === 'gallery' && (id && !visual ? <Card><EmptyState title={t('visuals.not_found')} action={<button type="button" className="text-sm text-nexora-primary hover:underline" onClick={toList}>{t('visuals.back')}</button>} /></Card>
        : visual ? <VisualPage key={visual.id} visual={visual} subjectId={subjectId || null} onBack={toList} onChoice={onChoice}
                               choice={{ level, example: params.get('ex') ?? '', formula: params.get('f') ?? '' }} />
          : <Gallery subjectId={subjectId} onSubject={(s) => change({ subject: s || null }, true)} onOpen={(v) => change({ visual: v, ex: null, f: null })} />)}
      {section === 'compare' && <ComparePanel subjectId={subjectId} onSubject={(s) => change({ subject: s || null }, true)} level={level} onLevel={(l) => change({ level: l }, true)} />}
      {section === 'diagrams' && (
        <DiagramPanel subjectId={subjectId} onSubject={(s) => change({ subject: s || null, topic: null }, true)} level={level} onLevel={(l) => change({ level: l }, true)}
                      topicId={params.get('topic') ?? ''} onTopic={(x) => change({ topic: x || null }, true)} />
      )}
      {section === 'saved' && <SavedPanel onOpen={(s) => change({ show: null, visual: s.visual_id, level: s.level, ex: s.example || null, f: s.formula || null })} />}
    </div>
  );
}
