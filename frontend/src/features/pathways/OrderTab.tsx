/** Pathways › Study order: the syllabus in order with what is done and open, what must come first, how practice went, and
 *  for each topic the way from Easy to Advanced. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, CheckCircle2, Circle, CircleDot, Network, TrendingUp } from 'lucide-react';
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, ProgressBar, Select, Skeleton, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import type { TopicStatus } from '../../types';
import { SubjectPicker } from '../maps/TopicLinksTab';
import { useHubSubject } from '../subjects/hubSubject';
import { useTopicProgress } from '../subjects/hooks';
import { useStudyOrder, useTopicRoute } from './hooks';
import type { MasteryWord, OrderTopic } from './types';

/** "Weak: 40% right in 5 answers": the word always stands with what it rests on. */
export function Mastery({ m }: { m: MasteryWord | null }) {
  const { t } = useTranslation();
  if (!m) return <span className="text-xs text-nexora-text-secondary">{t('pathways.not_practised')}</span>;
  if (m.word === 'few') return <span className="text-xs text-nexora-text-secondary">{t('pathways.few_answers', { count: m.answers })}</span>;
  return (
    <Badge tone={m.word === 'weak' ? 'danger' : m.word === 'strong' ? 'success' : 'primary'}>
      {t(`pathways.word_${m.word}`)}: {t('pathways.right_in', { pct: Math.round(m.score * 100), count: m.answers })}
    </Badge>
  );
}

/** Easy to Advanced for one topic; a level is reached by answers, not by reading. */
export function TopicRouteView({ topicId, subjectId }: { topicId: string; subjectId: string }) {
  const { t } = useTranslation();
  const route = useTopicRoute(topicId);
  if (route.isLoading) return <Spinner label={t('pathways.loading')} />;
  if (route.error || !route.data?.levels) return <ErrorState error={route.error} onRetry={() => void route.refetch()} />;
  const { levels, rule } = route.data;
  return (
    <div className="space-y-2" data-testid="topic-route">
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {levels.map((l) => (
          <li key={l.level} aria-current={l.state === 'now' ? 'step' : undefined}
              className={cn('rounded-xl border p-3 text-sm', l.state === 'now' ? 'border-nexora-primary bg-nexora-surface-highlight/40' : 'border-nexora-border')}>
            <p className="flex items-center gap-1 font-medium">
              {l.state === 'reached' ? <CheckCircle2 className="h-4 w-4 text-nexora-success" aria-hidden /> : l.state === 'now' ? <CircleDot className="h-4 w-4 text-nexora-primary" aria-hidden /> : <Circle className="h-4 w-4 text-nexora-text-secondary" aria-hidden />}
              {t(`maps.l_${l.level}`)} <span className="text-xs font-normal text-nexora-text-secondary">{t(`pathways.state_${l.state}`)}</span>
            </p>
            <p className="mt-1 text-xs text-nexora-text-secondary">
              {l.answers ? t('pathways.right_in', { pct: Math.round((l.score ?? 0) * 100), count: l.answers }) : t('pathways.not_practised')}
            </p>
            <ul className="mt-1 space-y-0.5 text-xs">
              <li><Link className="text-nexora-primary hover:underline" to={`/subjects/${subjectId}/topics/${topicId}`}>{l.article ? t('pathways.read_article') : t('pathways.make_article')}</Link></li>
              <li><Link className="text-nexora-primary hover:underline" to={`/practice?subject=${subjectId}&topic=${topicId}`}>{t('maps.practise', { count: l.questions })}</Link></li>
              <li><Link className="text-nexora-primary hover:underline" to="/revision">{t('maps.revise', { count: l.cards })}</Link></li>
            </ul>
          </li>
        ))}
      </ol>
      <p className="text-xs text-nexora-text-secondary">{t('pathways.level_rule', { answers: rule.answers, pct: Math.round(rule.score * 100) })}</p>
    </div>
  );
}

function TopicRow({ topic, subjectId }: { topic: OrderTopic; subjectId: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const progress = useTopicProgress(subjectId);
  const [open, setOpen] = useState(false);
  const missing = topic.needs.filter((n) => !n.done);
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {topic.status === 'completed' ? <Check className="h-4 w-4 shrink-0 text-nexora-success" aria-hidden /> : <Circle className={cn('h-4 w-4 shrink-0', topic.status === 'in_progress' ? 'text-nexora-primary' : 'text-nexora-border')} aria-hidden />}
        <div className="min-w-0 flex-1 basis-52">
          <Link to={`/subjects/${subjectId}/topics/${topic.id}`} className="break-words text-sm font-medium text-nexora-text-main hover:text-nexora-primary hover:underline">{topic.title}</Link>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-nexora-text-secondary">
            <Mastery m={topic.mastery} />
            {topic.needs.length > 0 && <span>{missing.length ? t('pathways.needs', { topics: missing.map((n) => n.title).join(', ') }) : t('pathways.needs_done')}</span>}
          </p>
        </div>
        <Select className="h-8 w-36 text-xs" aria-label={t('pathways.status_of', { topic: topic.title })} value={topic.status}
          onChange={(e) => progress.mutate({ topicId: topic.id, status: e.target.value as TopicStatus }, {
            onError: (err) => notify({ kind: 'error', title: t('subject.progress_failed'), description: (err as Error).message }) })}>
          {(['not_started', 'in_progress', 'completed'] as const).map((s) => <option key={s} value={s}>{t(`syllabus.status_${s}`)}</option>)}
        </Select>
        <Button size="sm" variant="ghost" aria-expanded={open} icon={<TrendingUp className="h-3.5 w-3.5" aria-hidden />} onClick={() => setOpen(!open)}>{t('pathways.levels')}</Button>
        <Link to={`/pathways?tab=maps&subject=${subjectId}&topic=${topic.id}`} className={buttonClass('ghost', 'sm')}><Network className="h-3.5 w-3.5" aria-hidden />{t('pathways.map')}</Link>
      </div>
      {open && <TopicRouteView topicId={topic.id} subjectId={subjectId} />}
    </li>
  );
}

export function OrderTab({ subjectId: fixed }: { subjectId?: string }) {
  const { t } = useTranslation();
  const [focus, setFocus] = useHubSubject('pathways');
  const subjectId = fixed ?? focus;
  const order = useStudyOrder(subjectId);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const d = order.data;
  return (
    <div className="space-y-4">
      {!fixed && <SubjectPicker value={subjectId} onChange={setFocus} />}
      {order.isLoading && <Skeleton className="h-64" />}
      {order.error && <ErrorState error={order.error} onRetry={() => void order.refetch()} />}
      {d?.subject && d.topics === 0 && (
        <Card><EmptyState title={t('pathways.order_empty')} action={<Link to="/subjects?tab=syllabus#import" className={buttonClass()}>{t('subjects.import_syllabus')}</Link>} /></Card>
      )}
      {d?.subject && d.topics > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[12rem] flex-1"><ProgressBar value={d.done} max={d.topics} label={t('pathways.progress')} /></div>
            <span className="text-sm">{t('subjects.completed_of', { done: d.done, total: d.topics })}</span>
            <Button size="sm" variant={onlyOpen ? 'primary' : 'secondary'} aria-pressed={onlyOpen} onClick={() => setOnlyOpen(!onlyOpen)}>{t('pathways.only_open')}</Button>
          </div>
          {d.units.map((u) => {
            const topics = u.topics.filter((x) => !onlyOpen || x.status !== 'completed');
            if (!topics.length) return null;
            return (
              <Card key={u.id}>
                <CardHeader title={`${u.number ? `${u.number}. ` : ''}${u.title}`} />
                <CardBody className="pt-1"><ol className="divide-y divide-nexora-border">{topics.map((x) => <TopicRow key={x.id} topic={x} subjectId={subjectId} />)}</ol></CardBody>
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}
