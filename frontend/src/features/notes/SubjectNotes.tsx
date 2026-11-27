/** Subject workspace › Notes: this subject's notes, and a way to write or make more. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { NotebookPen } from 'lucide-react';
import { Badge, buttonClass, Card, CardBody, Skeleton } from '../../components/ui/primitives';
import { relativeTime } from '../workspace/activity';
import { useNotes } from './hooks';

export function SubjectNotes({ subjectId, subjectName }: { subjectId: string; subjectName: string }) {
  const { t, i18n } = useTranslation();
  const notes = useNotes({ subject_id: subjectId });
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <NotebookPen className="mt-0.5 h-5 w-5 text-nexora-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-nexora-text-main">{t('notes.subject_notes', { subject: subjectName })}</h2>
            <p className="text-sm text-nexora-text-secondary">{t('notes.subject_notes_text')}</p>
          </div>
          <Link to={`/notes?subject=${subjectId}`} className={buttonClass('primary', 'md')}>{t('nav.notes')}</Link>
        </div>
        {notes.isLoading && <Skeleton className="h-16" />}
        {notes.data && notes.data.notes.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('notes.empty_text')}</p>}
        <ul className="divide-y divide-nexora-border">
          {notes.data?.notes.slice(0, 8).map((n) => (
            <li key={n.id}>
              <Link to={`/notes?subject=${subjectId}&note=${n.id}`} className="flex items-center gap-2 py-2 text-sm hover:text-nexora-primary">
                <span className="min-w-0 flex-1 truncate">{n.title}</span>
                <Badge>{t(`notes.kind_${n.kind}`)}</Badge>
                <span className="text-xs text-nexora-text-secondary">{relativeTime(n.updated_at, i18n.language)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
