/** Pathways › What next: suggestions from real signals. Each says why, shows the points behind it, and can be turned
 *  down. The sentences come from i18n templates filled with the real numbers, never from an AI. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, BookOpenText, CalendarClock, Check, FolderOpen, Layers, Link2, ListChecks, Play, TrendingUp, X } from 'lucide-react';
import { Badge, Button, buttonClass, Card, CardBody, EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { fileLink } from '../materials/links';
import { useHubSubject } from '../subjects/hubSubject';
import { useSubjects, useTopicProgress } from '../subjects/hooks';
import { useNextSteps, useSuggestionFeedback } from './hooks';
import type { Suggestion, SuggestionKind } from './types';

const ICON: Record<SuggestionKind, ReactNode> = {
  plan_today: <CalendarClock className="h-5 w-5" aria-hidden />, revise_due: <Layers className="h-5 w-5" aria-hidden />,
  revise_difficult: <Layers className="h-5 w-5" aria-hidden />, learn_first: <BookOpenText className="h-5 w-5" aria-hidden />,
  practise_weak: <ListChecks className="h-5 w-5" aria-hidden />, continue_topic: <Play className="h-5 w-5" aria-hidden />,
  next_topic: <BookOpenText className="h-5 w-5" aria-hidden />, stretch: <TrendingUp className="h-5 w-5" aria-hidden />,
  link_file: <Link2 className="h-5 w-5" aria-hidden />, open_file: <FolderOpen className="h-5 w-5" aria-hidden />,
};
const STUDY: ReadonlySet<SuggestionKind> = new Set(['learn_first', 'continue_topic', 'next_topic']);

type T = (key: string, opts?: Record<string, unknown>) => string;

/** Where a suggestion leads. */
export function suggestionLink(s: Suggestion): string {
  if (s.kind === 'plan_today') return `/pathways?tab=exam&plan=${s.plan_id}`;
  if (s.kind === 'revise_due') return '/revision';
  if (s.kind === 'revise_difficult') return '/revision?tab=difficult';
  if (s.kind === 'practise_weak' || s.kind === 'stretch') return `/practice?subject=${s.subject_id}&topic=${s.topic_id}`;
  if (s.kind === 'link_file' || s.kind === 'open_file') return fileLink(s.material_id, s.page);
  return `/subjects/${s.subject_id}/topics/${s.topic_id}`;
}

/** "Practise Stacks": what to do, in the reader's language. */
export const suggestionTitle = (s: Suggestion, t: T): string =>
  t(`pathways.do_${s.kind}`, { title: s.title || t('pathways.no_subject'), count: s.count ?? 0, level: s.level ? t(`maps.l_${s.level}`) : '' });

/** "You got 40% right in 5 answers. 2 later topics need it." */
export const suggestionWhy = (s: Suggestion, t: T): string => s.why.map((w) => t(`pathways.${w.key}`, w.params)).join(' ');

function SuggestionCard({ s }: { s: Suggestion }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const feedback = useSuggestionFeedback();
  const progress = useTopicProgress(s.subject_id ?? '');
  const failed = (e: unknown) => notify({ kind: 'error', title: (e as Error).message });
  const busy = feedback.isPending || progress.isPending;
  const done = () => {
    const tell = () => feedback.mutate({ key: s.key, status: 'done' }, { onError: failed });
    if (STUDY.has(s.kind) && s.topic_id) progress.mutate({ topicId: s.topic_id, status: 'completed' }, { onSuccess: tell, onError: failed });
    else tell();
  };
  return (
    <li>
      <Card data-testid="suggestion">
        <CardBody className="flex flex-wrap items-start gap-3">
          <span className="mt-0.5 text-nexora-primary">{ICON[s.kind]}</span>
          <div className="min-w-0 flex-1 basis-60">
            <h3 className="break-words font-medium text-nexora-text-main">{suggestionTitle(s, t)}</h3>
            <p className="mt-0.5 text-sm text-nexora-text-secondary">{suggestionWhy(s, t)}</p>
            {s.subject && s.subject !== s.title && <Badge className="mt-1">{s.subject}</Badge>}
            <details className="mt-1 text-xs text-nexora-text-secondary">
              <summary className="cursor-pointer text-nexora-primary">{t('pathways.why_this')}</summary>
              <ul className="mt-1 space-y-0.5">
                {s.parts.map((p) => (
                  <li key={p.name} className="flex max-w-xs justify-between gap-4"><span>{t(`pathways.part_${p.name}`)}</span><span>+{p.points}</span></li>
                ))}
                <li className="flex max-w-xs justify-between gap-4 border-t border-nexora-border pt-0.5 font-medium"><span>{t('pathways.points')}</span><span>{s.score}</span></li>
              </ul>
            </details>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={suggestionLink(s)} className={buttonClass('primary', 'sm')} onClick={() => feedback.mutate({ key: s.key, status: 'opened' })}>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />{t('pathways.start')}
            </Link>
            <Button size="sm" variant="secondary" disabled={busy} icon={<Check className="h-3.5 w-3.5" aria-hidden />} onClick={done}>
              {STUDY.has(s.kind) ? t('pathways.topic_done') : t('pathways.done')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} icon={<X className="h-3.5 w-3.5" aria-hidden />}
                    onClick={() => feedback.mutate({ key: s.key, status: 'dismissed' }, { onError: failed })}>{t('pathways.not_now')}</Button>
          </div>
        </CardBody>
      </Card>
    </li>
  );
}

export function NextStepsList({ subjectId, limit }: { subjectId?: string; limit?: number }) {
  const { t } = useTranslation();
  const [focus] = useHubSubject('pathways');
  const subjects = useSubjects();
  // wait for the subject you work on, so the engine (a heavy request) is asked once, not once without it and once with
  const next = useNextSteps({ subjectId, focus: subjectId ? undefined : focus || undefined, limit,
    enabled: Boolean(subjectId) || !subjects.isLoading });
  if (next.isPending) return <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>;
  if (next.error || !next.data?.basis) return <ErrorState error={next.error} onRetry={() => void next.refetch()} />;
  const { suggestions, basis } = next.data;
  return (
    <div className="space-y-3">
      {suggestions.length === 0 ? (
        <Card>
          <EmptyState title={basis.topics ? t('pathways.all_clear') : t('pathways.no_signals')} description={basis.topics ? undefined : t('pathways.no_signals_text')}
            action={basis.topics ? undefined : <Link to="/subjects?tab=syllabus#import" className={buttonClass()}>{t('subjects.import_syllabus')}</Link>} />
        </Card>
      ) : <ol className="space-y-3" aria-label={t('pathways.tab_next')}>{suggestions.map((s) => <SuggestionCard key={s.key} s={s} />)}</ol>}
      {basis.topics > 0 && (
        <p className="text-xs text-nexora-text-secondary">
          {t('pathways.based_on', { done: basis.done, topics: basis.topics, answers: basis.answers, due: basis.due })}
        </p>
      )}
    </div>
  );
}
