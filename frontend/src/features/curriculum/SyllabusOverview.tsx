/** Syllabus: the source of truth for every subject's syllabus, shown as the Syllabus tab of the Subjects hub (U2 merge of the old Curriculum hub). */
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Landmark, ListTree } from 'lucide-react';
import { api } from '../../lib/api';
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, Input, ProgressBar, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useCurriculumOverview } from '../subjects/hooks';
import { SyllabusImport } from './SyllabusImport';
import { PrepareAllCard } from '../jobs/PrepareAllCard';
import { CompareCard, CoverageCard, MappingVerificationCard } from './CurriculumMapping';

function RegulationEditor({ contextId, value }: { contextId: string; value: string | null }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { notify } = useToast();
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => setDraft(value ?? ''), [value]);
  const save = useMutation({
    mutationFn: () => api.patch(`/academics/contexts/${contextId}`, { regulation: draft.trim() || null }),
    onSuccess: () => { void qc.invalidateQueries(); notify({ kind: 'success', title: t('common.saved') }); },
  });
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Input aria-label={t('curriculum.regulation')} placeholder="R2021" maxLength={60} value={draft} onChange={(e) => setDraft(e.target.value)} />
      <Button type="submit" variant="secondary" loading={save.isPending} disabled={draft === (value ?? '')}>{t('common.save')}</Button>
    </form>
  );
}

export function SyllabusOverview() {
  const { t } = useTranslation();
  const overview = useCurriculumOverview();
  const { hash } = useLocation();
  const ready = Boolean(overview.data);
  // Links such as "Import syllabus" open this tab at the import card.
  useEffect(() => {
    if (ready && hash === '#import') document.getElementById('import')?.scrollIntoView?.({ block: 'start' });
  }, [ready, hash]);

  if (overview.isLoading) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-48" /><Skeleton className="h-64" /></div>;
  if (overview.isError || !overview.data) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  const { context: c, subjects, totals } = overview.data;
  const term = c.term && c.term_kind && c.term_kind !== 'none' ? `${c.term_kind[0].toUpperCase()}${c.term_kind.slice(1)} ${c.term}` : '-';

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-3 mb-6">
        <Card className="lg:col-span-2">
          <CardHeader icon={<Landmark className="w-5 h-5" aria-hidden />} title={t('curriculum.profile')} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2 text-sm">
              <div><dt className="text-xs text-nexora-text-secondary">{t('learning.curriculum')}</dt><dd className="font-medium">{c.curriculum_name ?? '-'}</dd></div>
              <div><dt className="text-xs text-nexora-text-secondary">{t('learning.programme')}</dt>
                <dd className="font-medium">{[c.programme_name, c.department_name].filter(Boolean).join(' · ') || '-'}</dd></div>
              <div><dt className="text-xs text-nexora-text-secondary">{t('learning.term')}</dt><dd className="font-medium">{term}</dd></div>
              <div><dt className="text-xs text-nexora-text-secondary">{t('curriculum.regulation')}</dt>
                <dd className="mt-1"><RegulationEditor contextId={c.id} value={overview.data.regulation} /></dd></div>
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={<ListTree className="w-5 h-5" aria-hidden />} title={t('curriculum.totals')} />
          <CardBody className="grid grid-cols-2 gap-3 text-sm">
            {([['subjects_with_syllabus', `${totals.with_syllabus}/${totals.subjects}`], ['units', totals.units],
              ['topics', totals.topics], ['outcomes', totals.outcomes]] as const).map(([k, v]) => (
              <div key={k}><p className="text-xl font-semibold">{v}</p><p className="text-xs text-nexora-text-secondary">{t(`curriculum.total_${k}`)}</p></div>
            ))}
          </CardBody>
        </Card>
      </div>

      <div className="mb-6"><SyllabusImport /></div>

      {totals.topics > 0 && <div className="mb-6"><PrepareAllCard /></div>}

      <Card className="mb-6">
        <CardHeader icon={<ListTree className="w-5 h-5" aria-hidden />} title={t('curriculum.structure')} />
        <CardBody>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-nexora-text-secondary">
                  <th scope="col" className="py-2 pr-3 font-medium">{t('curriculum.col_subject')}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{t('curriculum.col_version')}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{t('curriculum.col_structure')}</th>
                  <th scope="col" className="py-2 font-medium w-48">{t('curriculum.col_progress')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nexora-border">
                {subjects.map((s) => (
                  <tr key={s.subject_id}>
                    <td className="py-3 pr-3">
                      <Link to={`/subjects/${s.subject_id}`} className="font-medium text-nexora-text-main hover:text-nexora-primary">{s.name}</Link>
                      <span className="block text-xs text-nexora-text-secondary">{s.course_code ?? s.code ?? ''}</span>
                    </td>
                    <td className="py-3 pr-3">{s.version_id
                      ? <Badge tone="success">v{s.version_no}{s.regulation ? ` · ${s.regulation}` : ''}</Badge>
                      : <Badge tone="warning">{t('subjects.no_syllabus')}</Badge>}</td>
                    <td className="py-3 pr-3 text-nexora-text-secondary">
                      {s.version_id ? t('curriculum.structure_cell', { units: s.units, topics: s.topics, outcomes: s.outcomes }) : '-'}
                    </td>
                    <td className="py-3">
                      {s.version_id ? (
                        <div className="space-y-1">
                          <ProgressBar value={s.completed} max={Math.max(1, s.topics)} label={`${s.name} completed topics`} />
                          <span className="text-xs text-nexora-text-secondary">{t('subjects.completed_of', { done: s.completed, total: s.topics })}</span>
                        </div>
                      ) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3 mb-6">
        <MappingVerificationCard />
        <div className="lg:col-span-2"><CompareCard /></div>
      </div>
      <CoverageCard />
    </>
  );
}
