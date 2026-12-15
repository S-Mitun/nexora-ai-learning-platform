/** Subject workspace › Virtual Labs: only the labs that belong to this subject's topics. Also the labs of one topic. */
import { useTranslation } from 'react-i18next';
import { DesignPanel } from './DesignPanel';
import type { Level } from './engine/spec';
import { LabCard } from './LabCards';
import { labsForTopics } from './registry';
import { SyllabusLabs } from './SyllabusLabs';

export function SubjectLabs({ subjectId, subjectName }: { subjectId: string; subjectName: string }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-nexora-text-main">{t('labs.for_subject', { subject: subjectName })}</h2>
      <SyllabusLabs subjectId={subjectId} />
      <DesignPanel subjectId={subjectId} />
    </div>
  );
}

/** Topic page: ready labs for this topic (or one of its subtopics), and the lab designer for it. */
export function TopicLabs({ subjectId, topic, subtopics }: { subjectId: string; topic: { id: string; title: string; level: Level; language: string }; subtopics: string[] }) {
  const { t } = useTranslation();
  const ready = labsForTopics([topic.title, ...subtopics]);
  return (
    <section aria-labelledby="topic-labs" className="no-print space-y-3">
      <h2 id="topic-labs" className="text-base font-semibold text-nexora-text-main">{t('labs.design.topic_labs')}</h2>
      {ready.length > 0 && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{ready.map((r) => <LabCard key={r.lab.id} lab={r.lab} subjectId={subjectId} />)}</div>}
      <DesignPanel subjectId={subjectId} topic={topic} />
    </section>
  );
}
