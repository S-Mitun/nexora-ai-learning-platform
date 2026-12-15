/** "Ask the assistant" entry for a subject or a topic: opens the assistant already focused there. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bot, MessageSquare } from 'lucide-react';
import { buttonClass, Card, CardBody } from '../../components/ui/primitives';
import { relativeTime } from '../workspace/activity';
import { modeOf, useChats } from './hooks';

export function AskCard({ subjectId, subjectName, topicId }: { subjectId: string; subjectName: string; topicId?: string }) {
  const { t, i18n } = useTranslation();
  const chats = useChats();
  const query = new URLSearchParams({ subject: subjectId, ...(topicId ? { topic: topicId } : {}) });
  const recent = (chats.data?.chats ?? [])
    .filter((c) => c.subject_id === subjectId && (!topicId || c.topic_id === topicId)).slice(0, 5);
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <Bot className="mt-0.5 h-5 w-5 text-nexora-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-nexora-text-main">
              {topicId ? t('assistant.ask_topic') : t('assistant.ask_subject', { subject: subjectName })}
            </h2>
            <p className="text-sm text-nexora-text-secondary">
              {topicId ? t('assistant.ask_topic_text') : t('assistant.ask_subject_text')}
            </p>
          </div>
          <Link to={`/assistant?${query.toString()}`} className={buttonClass('primary', 'md')}>{t('assistant.new_chat')}</Link>
        </div>
        {recent.length > 0 && (
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('assistant.recent')}</h3>
            <ul className="divide-y divide-nexora-border">
              {recent.map((c) => (
                <li key={c.id}>
                  <Link to={`/assistant?chat=${c.id}&section=${modeOf(c.mode) === 'notes' ? 2 : 1}`} className="flex items-center gap-2 py-2 text-sm hover:text-nexora-primary">
                    <MessageSquare className="h-3.5 w-3.5 text-nexora-text-secondary" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    <span className="text-xs text-nexora-text-secondary">{relativeTime(c.updated_at, i18n.language)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
