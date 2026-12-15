/** Doubts: what the student asked the tutor in the notes mode (Section 2), and whether their notes answered it.
 *  "Answered from your notes" means the answer was found in the student's files, with the page; it is not a claim
 *  that the doubt is gone. */
import { useQueries } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MessageCircleQuestion } from 'lucide-react';
import { Badge, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives';
import { api } from '../../lib/api';
import type { Chat, ChatMessageRow, ChatSource } from '../../types';
import { FileLinks } from '../materials/FileLinks';
import { relativeTime } from '../workspace/activity';
import { chatKeys, modeOf, useChats } from './hooks';

export type DoubtState = 'answered' | 'not_found' | 'open';
export interface Doubt { chat: Chat; state: DoubtState | null; page: ChatSource | null }

function stateOf(messages: ChatMessageRow[] | undefined): Pick<Doubt, 'state' | 'page'> {
  if (!messages) return { state: null, page: null };  // still loading
  const answer = [...messages].reverse().find((m) => m.role === 'assistant');
  if (answer?.grounding === 'materials' || answer?.grounding === 'mixed') {
    const page = answer.sources.find((s) => s.cited && s.material_id) ?? answer.sources.find((s) => s.material_id) ?? null;
    return { state: 'answered', page };
  }
  return { state: answer?.grounding === 'none' ? 'not_found' : 'open', page: null };
}

/** The newest `limit` doubts on this subject (chats with no subject count for every subject). */
export function useDoubts(subjectId: string, limit: number) {
  const chats = useChats();
  const list = (chats.data?.chats ?? [])
    .filter((c) => modeOf(c.mode) === 'notes' && (!c.subject_id || c.subject_id === subjectId)).slice(0, limit);
  const details = useQueries({
    queries: list.map((c) => ({
      queryKey: chatKeys.chat(c.id),
      queryFn: () => api.get<{ chat: Chat; messages: ChatMessageRow[] }>(`/assistant/chats/${c.id}`),
    })),
  });
  const doubts: Doubt[] = list.map((chat, i) => ({ chat, ...stateOf(details[i]?.data?.messages) }));
  return { chats, doubts };
}

const TONE = { answered: 'success', not_found: 'warning', open: 'neutral' } as const;

function DoubtRow({ doubt }: { doubt: Doubt }) {
  const { t, i18n } = useTranslation();
  const id = `doubt-${doubt.chat.id}`;
  const page = doubt.page;
  return (
    <li aria-labelledby={id} className="space-y-1.5 py-3">
      <div className="flex flex-wrap items-start gap-2">
        <p id={id} className="min-w-0 flex-1 break-words text-sm font-medium text-nexora-text-main">{doubt.chat.title}</p>
        {doubt.state && <Badge tone={TONE[doubt.state]}>{t(`assistant.doubt_${doubt.state}`)}</Badge>}
      </div>
      {page?.material_id && (
        <FileLinks files={[{ key: page.ref, material_id: page.material_id, title: page.title, kind: page.kind, location_from: page.page_from }]} empty="" />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-nexora-text-secondary">{relativeTime(doubt.chat.updated_at, i18n.language)}</span>
        <Link to={`/assistant?section=2&chat=${doubt.chat.id}`} className={buttonClass('secondary', 'sm')}>{t('assistant.open_in_tutor')}</Link>
      </div>
    </li>
  );
}

function NoDoubts({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  return (
    <Card>
      <EmptyState icon={<MessageCircleQuestion className="h-6 w-6" aria-hidden />} title={t('assistant.no_doubts')}
        action={<Link to={`/assistant?section=2&subject=${subjectId}`} className={buttonClass()}>{t('assistant.ask_doubt')}</Link>} />
    </Card>
  );
}

/** Progress, Section 2: the doubts asked on this subject and which of them the notes answered. */
export function DoubtList({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const { chats, doubts } = useDoubts(subjectId, 20);
  if (chats.error) return <ErrorState error={chats.error} onRetry={() => void chats.refetch()} />;
  if (chats.isLoading) return <Skeleton className="h-40" />;
  if (!doubts.length) return <NoDoubts subjectId={subjectId} />;
  const answered = doubts.filter((d) => d.state === 'answered').length;
  return (
    <Card>
      <CardHeader icon={<MessageCircleQuestion className="h-5 w-5" aria-hidden />} title={t('assistant.doubts_title')}
        description={t('assistant.doubts_count', { answered, total: doubts.length })} />
      <CardBody><ul className="divide-y divide-nexora-border">{doubts.map((d) => <DoubtRow key={d.chat.id} doubt={d} />)}</ul></CardBody>
    </Card>
  );
}

/** Home, Section 2: the last doubt asked on this subject. */
export function LastDoubt({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const { chats, doubts } = useDoubts(subjectId, 1);
  if (chats.error) return <ErrorState error={chats.error} onRetry={() => void chats.refetch()} />;
  if (chats.isLoading) return <Skeleton className="h-32" />;
  if (!doubts.length) return <NoDoubts subjectId={subjectId} />;
  return (
    <Card>
      <CardHeader icon={<MessageCircleQuestion className="h-5 w-5" aria-hidden />} title={t('assistant.last_doubt')} />
      <CardBody><ul><DoubtRow doubt={doubts[0]} /></ul></CardBody>
    </Card>
  );
}
