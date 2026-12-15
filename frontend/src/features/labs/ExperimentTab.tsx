/** Labs › Experiment: every topic of the subject's syllabus with its lab, every ready lab by discipline, and the
 *  student's own experiments and results. */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { Button, Field, Input } from '../../components/ui/primitives';
import { DesignPanel } from './DesignPanel';
import { LabCard } from './LabCards';
import { LabResultsView, MyExperiments } from './Notebook';
import { DISCIPLINES, LABS } from './registry';
import { SyllabusLabs } from './SyllabusLabs';
import type { HubTabProps } from './tabs';

const GRID = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';
const VIEWS = ['labs', 'all', 'mine', 'results'] as const;

export function ExperimentTab({ subjectId }: HubTabProps) {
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
      {view === 'labs' ? <><SyllabusLabs subjectId={subjectId} /><DesignPanel key={subjectId} subjectId={subjectId} /></>
        : view === 'all' ? <Catalogue /> : view === 'mine' ? <MyExperiments subjectId={subjectId} /> : <LabResultsView subjectId={subjectId} />}
    </div>
  );
}

/** Every ready lab, by discipline, found by a word. */
function Catalogue() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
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
        <Field label={t('labs.search')} hint={t('labs.search_hint')}>{(p) => (
          <span className="relative block"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-nexora-text-secondary" aria-hidden /><Input {...p} value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" /></span>
        )}</Field>
      </div>
      {shown.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('labs.none_match')}</p>}
      {DISCIPLINES.filter((d) => shown.some((l) => l.discipline === d)).map((d) => (
        <section key={d} aria-labelledby={`d-${d}`} className="space-y-3">
          <h2 id={`d-${d}`} className="text-base font-semibold text-nexora-text-main">{t(`labs.d.${d}`)}</h2>
          <div className={GRID}>{shown.filter((l) => l.discipline === d).map((l) => <LabCard key={l.id} lab={l} />)}</div>
        </section>
      ))}
    </div>
  );
}
