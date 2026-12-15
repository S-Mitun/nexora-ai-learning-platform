import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, buttonClass } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { SubjectPicker } from '../../features/maps/TopicLinksTab';
import { useSubjects } from '../../features/subjects/hooks';
import { useHubSubject, type HubKey } from '../../features/subjects/hubSubject';
import { useSetupSteps } from './setup';

export type Section = 1 | 2;

function NeedsSyllabus({ subjectId, name }: { subjectId: string; name: string }) {
  const { t } = useTranslation();
  return (
    <Card>
      <EmptyState title={t('sections.needs_syllabus', { subject: name })}
        action={<Link to={`/subjects?subject=${subjectId}&tab=syllabus`} className={buttonClass()}>{t('sections.upload_syllabus')}</Link>} />
    </Card>
  );
}

function NeedsFiles() {
  const { t } = useTranslation();
  return (
    <Card>
      <EmptyState title={t('sections.needs_files')}
        action={<Link to="/files" className={buttonClass()}>{t('sections.add_files')}</Link>} />
    </Card>
  );
}

/** The same header for every hub: title, one line, its own subject, and the two sections (kept in `?section=`).
 *  `needsFiles={false}`: Section 2 opens before any file is added (the student's own typed notes need none). */
export function HubFrame({ hub, title, line, section1, section2, needsSyllabus = true, needsFiles = true }: {
  hub: HubKey; title: string; line: string;
  section1: (subjectId: string) => ReactNode;
  section2: (subjectId: string) => ReactNode;
  needsSyllabus?: boolean;
  needsFiles?: boolean;
}) {
  const { t } = useTranslation();
  const [subjectId, choose] = useHubSubject(hub);
  const [params, setParams] = useSearchParams();
  const subjects = useSubjects();
  const { files, loading: setupLoading } = useSetupSteps();
  const section: Section = params.get('section') === '2' ? 2 : 1;
  const subject = subjects.data?.subjects.find((s) => s.id === subjectId);
  const setSection = (value: string) => setParams((p) => {
    const next = new URLSearchParams(p);
    next.set('section', value === '2' ? '2' : '1');
    return next;
  }, { replace: true });

  let first: ReactNode;
  if (subjects.error) first = <ErrorState error={subjects.error} onRetry={() => void subjects.refetch()} />;
  else if (!subject) first = subjects.isLoading ? <Skeleton className="h-48" /> : <Card><EmptyState title={t('sections.no_subjects')} /></Card>;
  else if (needsSyllabus && !subject.syllabus?.version_id) first = <NeedsSyllabus subjectId={subject.id} name={subject.name} />;
  else first = section1(subject.id);

  return (
    <>
      <PageHeader title={title} description={line} actions={<SubjectPicker value={subjectId} onChange={choose} />} />
      <Tabs value={String(section)} onValueChange={setSection}>
        <TabsList label={t('sections.label')}>
          <TabsTrigger value="1">{t('sections.syllabus')}</TabsTrigger>
          <TabsTrigger value="2">{t('sections.notes')}</TabsTrigger>
        </TabsList>
        <TabsContent value="1">{first}</TabsContent>
        <TabsContent value="2">{!subject ? first : !needsFiles ? section2(subject.id) : setupLoading ? <Skeleton className="h-48" /> : files ? section2(subject.id) : <NeedsFiles />}</TabsContent>
      </Tabs>
    </>
  );
}
