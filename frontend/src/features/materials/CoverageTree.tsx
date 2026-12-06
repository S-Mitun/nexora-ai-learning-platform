/** Unit → topic view of a subject's current syllabus with the materials mapped to each topic. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { Badge, EmptyState, ProgressBar, Skeleton } from '../../components/ui/primitives';
import { useCoverage } from './hooks';
import { KindIcon } from './parts';

export function CoverageTree({ subjectId, onOpen, compact }: { subjectId: string; onOpen?: (materialId: string, page?: number) => void; compact?: boolean }) {
  const { t } = useTranslation();
  const coverage = useCoverage(subjectId);
  if (coverage.isLoading) return <Skeleton className="h-48" />;
  if (!coverage.data?.version_id) return <EmptyState title={t('materials.no_syllabus_for_subject')} description={t('materials.no_syllabus_cov_hint')} />;
  const { topics, summary } = coverage.data;
  const units = new Map<number, { title: string; topics: typeof topics }>();
  topics.forEach((tp) => {
    const u = units.get(tp.unit_number) ?? { title: tp.unit_title, topics: [] };
    u.topics.push(tp);
    units.set(tp.unit_number, u);
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>{t('materials.coverage_summary', { covered: summary.covered, total: summary.topics })}</span>
        {summary.pending_review > 0 && <Badge tone="warning">{t('materials.pending_topics', { count: summary.pending_review })}</Badge>}
        <span className="w-40"><ProgressBar value={summary.covered} max={Math.max(1, summary.topics)} label={t('materials.coverage')} /></span>
      </div>
      {[...units.entries()].map(([number, u]) => (
        <section key={number} className="rounded-xl border border-nexora-border bg-white">
          <h3 className="border-b border-nexora-border px-4 py-2 text-sm font-semibold">{t('syllabus.unit')} {number}: {u.title}</h3>
          <ul className="divide-y divide-nexora-border">
            {u.topics.map((tp) => (
              <li key={tp.topic_id} className="px-4 py-2.5">
                <div className="flex items-start gap-2">
                  {tp.verified > 0 ? <CircleCheck className="mt-0.5 w-4 h-4 text-nexora-success" aria-hidden />
                    : <CircleAlert className="mt-0.5 w-4 h-4 text-nexora-warning" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <Link to={`/subjects/${subjectId}/topics/${tp.topic_id}`} className="text-sm text-nexora-text-main hover:text-nexora-primary hover:underline">{tp.title}</Link>
                    {tp.materials.length === 0 ? (
                      <p className="text-xs text-nexora-warning">{t('materials.topic_missing')}</p>
                    ) : !compact && (
                      <ul className="mt-1 space-y-0.5">
                        {tp.materials.map((m) => (
                          <li key={m.mapping_id}>
                            <button type="button" className="inline-flex items-center gap-1.5 text-xs text-nexora-primary hover:underline"
                                    onClick={() => onOpen?.(m.material_id, m.location_from ?? undefined)}>
                              <KindIcon kind={m.kind} className="w-3.5 h-3.5" /> {m.title}
                              {m.location_from ? ` · ${m.location_kind === 'slide' ? t('materials.slide_short') : t('materials.page_short')} ${m.location_from}${m.location_to && m.location_to !== m.location_from ? `-${m.location_to}` : ''}` : ''}
                              {m.status !== 'verified' && ` · ${t(`materials.status_${m.status}`)}`}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
