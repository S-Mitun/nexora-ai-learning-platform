/** The list of visuals: search, subject area, and the ones that suit the topics of a subject. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PlayCircle, Search } from 'lucide-react';
import { buttonClass, Card, EmptyState, Field, Input, Select, Skeleton } from '../../components/ui/primitives';
import type { SyllabusUnitNode } from '../../types';
import { useSubject, useSubjects } from '../subjects/hooks';
import { DISCIPLINES, VISUALS, visualsFor, type Visual } from './registry';

export interface Suited { visual: Visual; topics: { id: string; title: string }[] }

/** The visuals whose words are in the topics or subtopics of a syllabus, with those topics. */
export function suitedVisuals(units: SyllabusUnitNode[]): Suited[] {
  const found = new Map<string, Suited>();
  for (const topic of units.flatMap((u) => u.topics)) {
    const names = [topic.title, ...topic.subtopics.map((s) => s.title)];
    for (const v of new Set(names.flatMap(visualsFor))) {
      const row = found.get(v.id) ?? { visual: v, topics: [] };
      row.topics.push({ id: topic.id, title: topic.title });
      found.set(v.id, row);
    }
  }
  return VISUALS.flatMap((v) => found.get(v.id) ?? []);
}

export function VisualCard({ visual, topics, onOpen }: { visual: Visual; topics?: Suited['topics']; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  return (
    <li>
      <button type="button" onClick={() => onOpen(visual.id)} className="flex h-full w-full flex-col gap-1 rounded-2xl border border-nexora-border bg-white p-4 text-left shadow-card transition-colors hover:border-nexora-primary">
        <span className="flex items-center gap-2 font-medium text-nexora-text-main"><PlayCircle className="h-4 w-4 shrink-0 text-nexora-primary" aria-hidden />{t(`visuals.v.${visual.id}.title`)}</span>
        <span className="text-sm text-nexora-text-secondary">{t(`visuals.v.${visual.id}.shows`)}</span>
        {topics && topics.length > 0 && <span className="text-xs text-nexora-text-secondary">{t('visuals.for_topics', { topics: topics.slice(0, 3).map((x) => x.title).join(', ') })}</span>}
      </button>
    </li>
  );
}

export function Gallery({ subjectId, onSubject, onOpen }: { subjectId: string; onSubject: (id: string) => void; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const subjects = useSubjects();
  const words = text.trim().toLowerCase();
  const matching = useMemo(() => (words ? VISUALS.filter((v) => `${t(`visuals.v.${v.id}.title`)} ${t(`visuals.v.${v.id}.shows`)} ${v.id}`.toLowerCase().includes(words) || v.words.test(words)) : VISUALS), [words, t]);
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('visuals.search')}>{(p) => (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-nexora-text-secondary" aria-hidden />
            <Input {...p} type="search" value={text} placeholder={t('visuals.search_hint')} onChange={(e) => setText(e.target.value)} className="pl-9" />
          </div>
        )}</Field>
        <Field label={t('visuals.subject')}>{(p) => (
          <Select {...p} value={subjectId} onChange={(e) => onSubject(e.target.value)}>
            <option value="">{t('visuals.all_subjects')}</option>
            {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        )}</Field>
      </div>
      {subjectId && !words ? <ForSubject subjectId={subjectId} onOpen={onOpen} onAll={() => onSubject('')} /> : matching.length === 0 ? <Card><EmptyState title={t('visuals.none_match')} /></Card>
        : DISCIPLINES.filter((d) => matching.some((v) => v.discipline === d)).map((d) => (
          <section key={d} aria-labelledby={`vis-${d}`} className="space-y-2">
            <h2 id={`vis-${d}`} className="text-sm font-semibold text-nexora-text-main">{t(`labs.d.${d}`)}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{matching.filter((v) => v.discipline === d).map((v) => <VisualCard key={v.id} visual={v} onOpen={onOpen} />)}</ul>
          </section>
        ))}
    </div>
  );
}

export function ForSubject({ subjectId, onOpen, onAll }: { subjectId: string; onOpen: (id: string) => void; onAll?: () => void }) {
  const { t } = useTranslation();
  const subject = useSubject(subjectId);
  const units = subject.data?.syllabus?.units;
  const suited = useMemo(() => suitedVisuals(units ?? []), [units]);
  const all = onAll && <button type="button" onClick={onAll} className={buttonClass('secondary', 'sm')}>{t('visuals.see_all')}</button>;
  if (subject.isPending) return <div role="status" aria-label={t('visuals.loading')}><Skeleton className="h-32" /></div>;
  if (!units?.length) {
    return <Card><EmptyState title={t('visuals.no_syllabus')} action={<span className="flex flex-wrap justify-center gap-2"><Link to={`/subjects/${subjectId}`} className={buttonClass('primary', 'sm')}>{t('visuals.add_syllabus')}</Link>{all}</span>} /></Card>;
  }
  if (!suited.length) return <Card><EmptyState title={t('visuals.no_subject_visuals')} action={all} /></Card>;
  return (
    <div className="space-y-3">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{suited.map((s) => <VisualCard key={s.visual.id} visual={s.visual} topics={s.topics} onOpen={onOpen} />)}</ul>
      {all}
    </div>
  );
}
