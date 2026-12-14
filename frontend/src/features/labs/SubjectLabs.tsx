/** Subject workspace › Virtual Labs: only the labs that belong to this subject's topics. */
import { useTranslation } from 'react-i18next';
import { ForSubject } from './ExperimentTab';

export function SubjectLabs({ subjectId, subjectName }: { subjectId: string; subjectName: string }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-nexora-text-main">{t('labs.for_subject', { subject: subjectName })}</h2>
      <ForSubject subjectId={subjectId} />
    </div>
  );
}
