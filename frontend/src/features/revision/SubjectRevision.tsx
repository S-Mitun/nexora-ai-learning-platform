/** Subject workspace › Revision: revise this subject, make cards for it, and its cards. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Layers, Play } from 'lucide-react';
import { Badge, Button, Card, CardBody } from '../../components/ui/primitives';
import { useRevisionOverview } from './hooks';
import { CardsList } from './RevisionPage';
import { MakeCards } from './RevisionParts';
import { ReviewSession } from './ReviewSession';

export function SubjectRevision({ subjectId, subjectName }: { subjectId: string; subjectName: string }) {
  const { t } = useTranslation();
  const overview = useRevisionOverview();
  const [revising, setRevising] = useState(false);
  const mine = overview.data?.collections?.find((g) => g.subject_id === subjectId);
  if (revising) return <ReviewSession subjectId={subjectId} onClose={() => setRevising(false)} />;
  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="flex flex-wrap items-start gap-3">
          <Layers className="mt-0.5 h-5 w-5 text-nexora-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-nexora-text-main">{t('revision.subject_title', { subject: subjectName })}</h2>
            <p className="text-sm text-nexora-text-secondary">{t('revision.subject_text')}</p>
            {mine && (
              <p className="mt-1 flex flex-wrap gap-2 text-xs">
                <Badge>{t('revision.cards_n', { count: mine.total })}</Badge>
                {mine.due > 0 && <Badge tone="primary">{t('revision.due_n', { count: mine.due })}</Badge>}
                {mine.new > 0 && <Badge>{t('revision.new_n', { count: mine.new })}</Badge>}
              </p>
            )}
          </div>
          <Button icon={<Play className="h-4 w-4" aria-hidden />} disabled={!mine || mine.due + mine.new === 0}
                  onClick={() => setRevising(true)}>{t('revision.start')}</Button>
        </CardBody>
      </Card>
      <MakeCards subjectId={subjectId} compact />
      <CardsList subjectId={subjectId} />
    </div>
  );
}
