/** Labs › Experiment: the ready labs by discipline, or only those for one subject's topics. */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FlaskConical, Search } from 'lucide-react';
import { buttonClass, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton } from '../../components/ui/primitives';
import { useSubjects } from '../subjects/hooks';
import { useSubjectLabs } from './hooks';
import { DesignPanel } from './DesignPanel';
import { LabCard } from './LabCards';
import { LabResultsView, MyExperiments } from './Notebook';
import { DISCIPLINES, LABS } from './registry';

const GRID = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';

export function ForSubject({ subjectId, onSeeAll }: { subjectId: string; onSeeAll?: () => void }) {
  const { t } = useTranslation();
  const labs = useSubjectLabs(subjectId);
  if (labs.loading) return <Skeleton className="h-40" />;
  if (labs.error) return <ErrorState error={labs.error} />;
  if (labs.matches.length) return <div className={GRID}>{labs.matches.map((m) => <LabCard key={m.lab.id} lab={m.lab} topics={m.topics} subjectId={subjectId} />)}</div>;
  const seeAll = onSeeAll ? <Button variant="secondary" onClick={onSeeAll}>{t('labs.see_all')}</Button> : <Link to="/labs" className={buttonClass('secondary')}>{t('labs.see_all')}</Link>;
  return (
    <Card>
      <EmptyState icon={<FlaskConical className="h-6 w-6" aria-hidden />} title={t(labs.hasSyllabus ? 'labs.no_subject_labs' : 'labs.no_syllabus')}
                  action={labs.hasSyllabus ? seeAll : <Link to="/subjects?tab=syllabus#import" className={buttonClass('primary')}>{t('labs.add_syllabus')}</Link>} />
    </Card>
  );
}

const VIEWS = ['labs', 'mine', 'results'] as const;

export function ExperimentTab() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v === params.get('view')) ?? 'labs';
  return (
    <div className="space-y-5">
      <nav aria-label={t('labs.tab_experiment')} className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Button key={v} size="sm" variant={view === v ? 'primary' : 'secondary'} aria-current={view === v ? 'page' : undefined}
                  onClick={() => setParams((old) => { const next = new URLSearchParams(old); if (v === 'labs') next.delete('view'); else next.set('view', v); return next; })}>{t(`labs.view_${v}`)}</Button>
        ))}
      </nav>
      {view === 'labs' ? <Catalogue /> : view === 'mine' ? <MyExperiments /> : <LabResultsView />}
    </div>
  );
}

function Catalogue() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const subjects = useSubjects();
  const list = subjects.data?.subjects ?? [];
  const subject = list.find((s) => s.id === params.get('subject'))?.id ?? '';
  const finding = Boolean(params.get('subject')) && subjects.isLoading; // the subject is asked for but not known yet
  const [q, setQ] = useState('');
  const set = (key: string, value: string) => setParams((old) => { const next = new URLSearchParams(old); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return LABS.filter((l) => {
      const text = [t(`labs.lab.${l.id}.title`), t(`labs.lab.${l.id}.learn`), t(`labs.d.${l.discipline}`), ...l.topics].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [q, t]);
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('labs.subject')}>{(p) => (
          <Select {...p} value={subject} onChange={(e) => set('subject', e.target.value)}>
            <option value="">{t('labs.all_subjects')}</option>
            {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        )}</Field>
        {!subject && (
          <Field label={t('labs.search')} hint={t('labs.search_hint')}>{(p) => (
            <span className="relative block"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-nexora-text-secondary" aria-hidden /><Input {...p} value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" /></span>
          )}</Field>
        )}
      </div>
      {finding ? <Skeleton className="h-40" /> : subject ? <><ForSubject subjectId={subject} onSeeAll={() => set('subject', '')} /><DesignPanel key={subject} subjectId={subject} /></> : (
        <>
          {shown.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('labs.none_match')}</p>}
          {DISCIPLINES.filter((d) => shown.some((l) => l.discipline === d)).map((d) => (
            <section key={d} aria-labelledby={`d-${d}`} className="space-y-3">
              <h2 id={`d-${d}`} className="text-base font-semibold text-nexora-text-main">{t(`labs.d.${d}`)}</h2>
              <div className={GRID}>{shown.filter((l) => l.discipline === d).map((l) => <LabCard key={l.id} lab={l} />)}</div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
