/** Pathways, Section 2: for each step of the syllabus order, the pages of the student's own notes to read. */
import { useTranslation } from 'react-i18next';
import { Card, CardBody, CardHeader, EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives';
import { FileLinks } from '../materials/FileLinks';
import { useCoverage } from '../materials/hooks';
import { useStudyOrder } from './hooks';

export function StepPages({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const order = useStudyOrder(subjectId);
  const coverage = useCoverage(subjectId);
  const error = order.error ?? coverage.error;
  if (error) return <ErrorState error={error} onRetry={() => { void order.refetch(); void coverage.refetch(); }} />;
  if (!order.data || !coverage.data) return <Skeleton className="h-64" />;
  if (!order.data.topics) return <Card><EmptyState title={t('pathways.order_empty')} /></Card>;
  const pages = new Map(coverage.data.topics.map((tp) => [tp.topic_id, tp.materials]));
  return (
    <div className="space-y-4">
      <p className="text-sm text-nexora-text-secondary">{t('pathways.pages_line')}</p>
      {order.data.units.map((u) => {
        const name = `${u.number ? `${u.number}. ` : ''}${u.title}`;
        return (
          <section key={u.id} aria-label={name}>
            <Card>
              <CardHeader title={name} />
              <CardBody className="pt-1">
                <ol className="divide-y divide-nexora-border">
                  {u.topics.map((x) => (
                    <li key={x.id} aria-labelledby={`step-${x.id}`} className="space-y-1.5 py-3">
                      <h3 id={`step-${x.id}`} className="break-words text-sm font-medium text-nexora-text-main">{x.title}</h3>
                      <FileLinks files={(pages.get(x.id) ?? []).map((m) => ({ ...m, key: m.mapping_id }))} empty={t('pathways.no_pages')} />
                    </li>
                  ))}
                </ol>
              </CardBody>
            </Card>
          </section>
        );
      })}
    </div>
  );
}
