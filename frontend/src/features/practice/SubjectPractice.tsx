/** Subject workspace › Practice: a test for this subject (or one of its units/topics) and its recent tests. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ListChecks } from 'lucide-react';
import { buttonClass, Card, CardBody, Skeleton } from '../../components/ui/primitives';
import { usePracticeSets } from './hooks';
import { NewTest } from './NewTest';
import { SetRow } from './PracticePage';

export function SubjectPractice({ subjectId, subjectName }: { subjectId: string; subjectName: string }) {
  const { t } = useTranslation();
  const sets = usePracticeSets(subjectId);
  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="flex flex-wrap items-start gap-3">
          <ListChecks className="mt-0.5 h-5 w-5 text-nexora-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-nexora-text-main">{t('practice.subject_title', { subject: subjectName })}</h2>
            <p className="text-sm text-nexora-text-secondary">{t('practice.subject_text')}</p>
          </div>
          <Link to={`/practice?subject=${subjectId}&tab=mistakes`} className={buttonClass('secondary', 'md')}>{t('practice.tab_mistakes')}</Link>
        </CardBody>
      </Card>
      <NewTest subjectId={subjectId} compact />
      <Card>
        <CardBody>
          {sets.isLoading && <Skeleton className="h-16" />}
          {sets.data && sets.data.sets.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('practice.none_yet')}</p>}
          <ul className="divide-y divide-nexora-border">{sets.data?.sets.slice(0, 8).map((s) => <SetRow key={s.id} set={s} />)}</ul>
        </CardBody>
      </Card>
    </div>
  );
}
