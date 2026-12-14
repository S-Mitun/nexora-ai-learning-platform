/** Home › My learning: the next exam and the student's own pathways, with the way into the hub. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Route } from 'lucide-react';
import { Card, CardBody, CardHeader, Skeleton } from '../../components/ui/primitives';
import { useExamPlans, useMyPaths } from './hooks';

export function LearningPathwaysCard() {
  const { t } = useTranslation();
  const exams = useExamPlans();
  const mine = useMyPaths();
  const coming = (exams.data?.plans ?? []).filter((p) => p.days_left > 0);
  const own = mine.data?.paths?.length ?? 0;
  const when = (days: number) => t('pathways.days_left', { count: days });
  return (
    <Card data-testid="learning-pathways">
      <CardHeader icon={<Route className="w-5 h-5" aria-hidden />} title={t('pathways.card_title')}
                  action={<Link to="/pathways" className="text-sm text-nexora-primary hover:underline">{t('pathways.see_all')}</Link>} />
      <CardBody className="pt-2 space-y-1 text-sm">
        {exams.isLoading || mine.isLoading ? <Skeleton className="h-12" /> : (
          <>
            {coming.slice(0, 3).map((p) => (
              <p key={p.id}><Link to={`/pathways?tab=exam&plan=${p.id}`} className="hover:text-nexora-primary hover:underline">{t('pathways.card_exam', { title: p.title, when: when(p.days_left) })}</Link></p>
            ))}
            {own > 0 && <p><Link to="/pathways?tab=mine" className="hover:text-nexora-primary hover:underline">{t('pathways.card_paths', { count: own })}</Link></p>}
            {coming.length === 0 && own === 0 && <p className="text-nexora-text-secondary">{t('pathways.card_none')}</p>}
          </>
        )}
      </CardBody>
    </Card>
  );
}
