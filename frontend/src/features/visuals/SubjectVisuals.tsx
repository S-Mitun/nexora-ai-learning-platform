/**
 * Subject workspace, Visuals: what suits the topics of this subject, and diagrams of its topics. Opening a visual goes
 * to the Explore tab of Labs, so there is one place where visuals play.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { Level } from '../labs/engine/spec';
import { DiagramPanel } from './Diagrams';
import { ForSubject } from './Gallery';

export const exploreLink = (values: Record<string, string>) => `/labs?${new URLSearchParams({ tab: 'explore', ...values }).toString()}`;

export function SubjectVisuals({ subjectId, subjectName }: { subjectId: string; subjectName: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [level, setLevel] = useState<Level>('moderate');
  const [topic, setTopic] = useState('');
  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="subject-visuals">
        <h2 id="subject-visuals" className="font-semibold text-nexora-text-main">{t('visuals.subject_title', { subject: subjectName })}</h2>
        <ForSubject subjectId={subjectId} onOpen={(id) => navigate(exploreLink({ visual: id, subject: subjectId }))} />
      </section>
      <DiagramPanel subjectId={subjectId} level={level} onLevel={setLevel} topicId={topic} onTopic={setTopic} />
    </div>
  );
}
