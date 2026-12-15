/** Labs by syllabus topic. Section 1: every topic of the subject, unit by unit and in syllabus order, with its ready lab,
 *  or a way to learn it when there is none yet. Section 2: a lab step explained by the tutor from the student's notes. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FlaskConical, MessageCircleQuestion } from 'lucide-react';
import { buttonClass, Card, EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives';
import { useSubjectLabs } from './hooks';
import { LabCard } from './LabCards';

const GRID = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';

function NoSyllabus() {
  const { t } = useTranslation();
  return (
    <Card>
      <EmptyState icon={<FlaskConical className="h-6 w-6" aria-hidden />} title={t('labs.no_syllabus')}
                  action={<Link to="/subjects?tab=syllabus#import" className={buttonClass('primary')}>{t('labs.add_syllabus')}</Link>} />
    </Card>
  );
}

export function SyllabusLabs({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const labs = useSubjectLabs(subjectId);
  if (labs.loading) return <Skeleton className="h-40" />;
  if (labs.error) return <ErrorState error={labs.error} />;
  if (!labs.hasSyllabus) return <NoSyllabus />;
  return (
    <div className="space-y-6">
      {labs.units.map((u) => (
        <section key={u.id} aria-labelledby={`labs-unit-${u.id}`} className="space-y-3">
          <h2 id={`labs-unit-${u.id}`} className="text-base font-semibold text-nexora-text-main">{t('syllabus.unit')} {u.number}: {u.title}</h2>
          <ul className="space-y-3">
            {u.topics.map((tp) => (
              <li key={tp.id} aria-labelledby={`labs-topic-${tp.id}`} className="space-y-2 rounded-xl border border-nexora-border bg-white p-3">
                <h3 id={`labs-topic-${tp.id}`} className="break-words text-sm font-semibold text-nexora-text-main">{tp.title}</h3>
                {tp.labs.length > 0 ? (
                  <div className={GRID}>{tp.labs.map((lab) => <LabCard key={lab.id} lab={lab} subjectId={subjectId} />)}</div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="mr-auto text-sm text-nexora-text-secondary">{t('labs.no_simulation')}</p>
                    <Link to={`/subjects/${subjectId}/topics/${tp.id}`} aria-label={`${t('labs.read_article')}: ${tp.title}`}
                          className={buttonClass('secondary', 'sm')}>{t('labs.read_article')}</Link>
                    <Link to={`/practice?subject=${subjectId}&topic=${tp.id}`} aria-label={`${t('labs.open_practice')}: ${tp.title}`}
                          className={buttonClass('secondary', 'sm')}>{t('labs.open_practice')}</Link>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Section 2: each lab of this subject's topics, with a way to ask the tutor about a step of it, from the student's notes. */
export function LabDoubts({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const labs = useSubjectLabs(subjectId);
  if (labs.loading) return <Skeleton className="h-40" />;
  if (labs.error) return <ErrorState error={labs.error} />;
  if (!labs.hasSyllabus) return <NoSyllabus />;
  const pairs = labs.units.flatMap((u) => u.topics.flatMap((tp) => tp.labs.map((lab) => ({ tp, lab }))));
  if (!pairs.length) return <Card><EmptyState icon={<FlaskConical className="h-6 w-6" aria-hidden />} title={t('labs.no_subject_labs')} /></Card>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-nexora-text-secondary">{t('labs.ask_line')}</p>
      <ul className={GRID}>
        {pairs.map(({ tp, lab }) => {
          const title = t(`labs.lab.${lab.id}.title`);
          return (
            <li key={`${tp.id}-${lab.id}`} className="flex flex-col gap-2 rounded-xl border border-nexora-border bg-white p-3">
              <p className="font-semibold text-nexora-text-main">{title}</p>
              <p className="break-words text-xs text-nexora-text-secondary">{tp.title}</p>
              <Link to={`/assistant?subject=${subjectId}&topic=${tp.id}&section=2`} aria-label={`${t('labs.ask_tutor')}: ${title}, ${tp.title}`}
                    className={buttonClass('secondary', 'sm', 'mt-auto gap-1.5 self-start')}>
                <MessageCircleQuestion className="h-3.5 w-3.5" aria-hidden />{t('labs.ask_tutor')}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
