/** Curriculum hub sections that control mapping quality: verification, coverage analysis, version compare. */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GitCompareArrows, ListChecks, Target } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, Select, Skeleton } from '../../components/ui/primitives';
import { CoverageTree } from '../materials/CoverageTree';
import { useCompare, useMaterialsOverview } from '../materials/hooks';
import { useSubject, useSubjects } from '../subjects/hooks';
import { useFocusSubject } from '../subjects/focus';

export function MappingVerificationCard() {
  const { t } = useTranslation();
  const overview = useMaterialsOverview();
  return (
    <Card>
      <CardHeader icon={<ListChecks className="w-5 h-5" aria-hidden />} title={t('curriculum.verification')}
                  description={t('curriculum.verification_hint')} />
      <CardBody className="pt-2 space-y-2 text-sm">
        {overview.isLoading ? <Skeleton className="h-12" /> : (
          <>
            <p>{t('curriculum.verification_counts', { review: overview.data?.needs_review ?? 0, unmapped: overview.data?.unmapped ?? 0,
              total: overview.data?.total ?? 0 })}</p>
            <Link to="/materials" className="text-nexora-primary hover:underline">{t('curriculum.open_review')}</Link>
          </>
        )}
      </CardBody>
    </Card>
  );
}

export function CoverageCard() {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const [subject, setSubject] = useFocusSubject();
  return (
    <Card>
      <CardHeader icon={<Target className="w-5 h-5" aria-hidden />} title={t('curriculum.coverage')} description={t('curriculum.coverage_hint')}
                  action={<Select aria-label={t('materials.filter_subject')} className="w-56" value={subject} onChange={(e) => setSubject(e.target.value)}>
                    {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>} />
      <CardBody>{subject && <CoverageTree subjectId={subject} compact />}</CardBody>
    </Card>
  );
}

export function CompareCard() {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const [subject, setSubject] = useState('');
  const detail = useSubject(subject);
  const [base, setBase] = useState('');
  const [target, setTarget] = useState('');
  const withVersions = useMemo(() => subjects.data?.subjects.filter((s) => (s.syllabus?.version_no ?? 0) > 1) ?? [], [subjects.data]);
  const [focus] = useFocusSubject();
  useEffect(() => {
    if (!subject && withVersions.length) setSubject((withVersions.find((s) => s.id === focus) ?? withVersions[0]).id);
  }, [withVersions, subject, focus]);
  useEffect(() => {
    const versions = detail.data?.versions ?? [];
    if (versions.length >= 2) {
      setTarget(versions[0].id);
      setBase(versions[1].id);
    }
  }, [detail.data]);
  const diff = useCompare(subject || null, base || null, target || null);

  return (
    <Card>
      <CardHeader icon={<GitCompareArrows className="w-5 h-5" aria-hidden />} title={t('curriculum.compare')} description={t('curriculum.compare_hint')} />
      <CardBody className="space-y-4">
        {withVersions.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('curriculum.compare_need_two')}</p> : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select aria-label={t('materials.filter_subject')} value={subject} onChange={(e) => setSubject(e.target.value)}>
                {withVersions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <Select aria-label={t('curriculum.compare_from')} value={base} onChange={(e) => setBase(e.target.value)}>
                {detail.data?.versions.map((v) => <option key={v.id} value={v.id}>{t('curriculum.version_n', { n: v.version_no })}</option>)}
              </Select>
              <Select aria-label={t('curriculum.compare_to')} value={target} onChange={(e) => setTarget(e.target.value)}>
                {detail.data?.versions.map((v) => <option key={v.id} value={v.id}>{t('curriculum.version_n', { n: v.version_no })}</option>)}
              </Select>
            </div>
            {diff.isLoading && <Skeleton className="h-24" />}
            {diff.data && (
              <div className="grid gap-4 sm:grid-cols-2 text-sm">
                <div>
                  <p className="font-medium text-nexora-success">{t('curriculum.added', { count: diff.data.topics_added.length })}</p>
                  <ul className="mt-1 space-y-0.5 text-nexora-text-secondary">
                    {diff.data.units_added.map((u) => <li key={`ua${u.number}`}><Badge tone="success">{t('syllabus.unit')} {u.number}</Badge> {u.title}</li>)}
                    {diff.data.topics_added.map((x) => <li key={`a${x.unit}${x.title}`}>+ {x.title} <span className="text-xs">({t('syllabus.unit')} {x.unit})</span></li>)}
                  </ul>
                </div>
                <div>
                  <p className="font-medium text-nexora-danger">{t('curriculum.removed', { count: diff.data.topics_removed.length })}</p>
                  <ul className="mt-1 space-y-0.5 text-nexora-text-secondary">
                    {diff.data.units_removed.map((u) => <li key={`ur${u.number}`}><Badge tone="danger">{t('syllabus.unit')} {u.number}</Badge> {u.title}</li>)}
                    {diff.data.topics_removed.map((x) => <li key={`r${x.unit}${x.title}`}>− {x.title} <span className="text-xs">({t('syllabus.unit')} {x.unit})</span></li>)}
                  </ul>
                </div>
                {diff.data.units_renamed.length > 0 && (
                  <div className="sm:col-span-2">
                    <p className="font-medium">{t('curriculum.renamed')}</p>
                    <ul className="mt-1 text-nexora-text-secondary">{diff.data.units_renamed.map((u) => (
                      <li key={`n${u.number}`}>{t('syllabus.unit')} {u.number}: {u.from} → {u.to}</li>))}</ul>
                  </div>
                )}
                <p className="sm:col-span-2 text-xs text-nexora-text-secondary">{t('curriculum.unchanged', { count: diff.data.topics_unchanged })}</p>
              </div>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
