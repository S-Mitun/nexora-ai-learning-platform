/** Taking a practice test (/practice/:setId) and, once submitted, its results with explanations and sources. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Clock, RotateCcw } from 'lucide-react';
import { Alert, Badge, Button, buttonClass, Card, CardBody, ErrorState, PageHeader, ProgressBar, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { Markdown } from '../../components/ui/Markdown';
import { MaterialPanel } from '../materials/MaterialPanel';
import { useTopicProgress } from '../subjects/hooks';
import type { PracticeSetFull, TopicStatus } from '../../types';
import { usePracticeActions, usePracticeSet } from './hooks';
import { FixIt, HowSure, ReportQuestion, ShowPage } from './Loop';
import { AnswerInput, Explained, LevelBadge, QuestionMeta, Verdict, type Response } from './QuestionView';

const SAVE_DELAY = 700;

function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function MadeNotice({ made }: { made: NonNullable<PracticeSetFull['made']> }) {
  const { t } = useTranslation();
  const kept = made.new + made.reused;
  return (
    <div className="space-y-2">
      <Alert tone="primary">{t('practice.made', { new: made.new, reused: made.reused })}{kept < made.asked ? ` ${t('practice.fewer', { n: kept })}` : ''}</Alert>
      {made.grounding === 'general' && made.new > 0 && <Alert tone="warning">{t('practice.general_warning')}</Alert>}
      {made.level_match === 'nearest' && made.new > 0 && <Alert tone="warning">{t('practice.nearest_level')}</Alert>}
    </div>
  );
}

function Taking({ data }: { data: PracticeSetFull }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { save, submit, start } = usePracticeActions();
  const location = useLocation();
  const made = (location.state as { made?: PracticeSetFull['made'] } | null)?.made ?? data.made;
  const [index, setIndex] = useState(0);
  const [responses, setResponses] = useState<Record<string, Response>>(
    () => Object.fromEntries(Object.entries(data.answers).map(([id, a]) => [id, a.response])));
  const [sure, setSure] = useState<Record<string, number>>(
    () => Object.fromEntries(Object.entries(data.answers).filter(([, a]) => a.sure).map(([id, a]) => [id, a.sure!])));
  const [helped, setHelped] = useState<Record<string, boolean>>(
    () => Object.fromEntries(Object.entries(data.answers).map(([id, a]) => [id, a.help === 'page'])));
  const [page, setPage] = useState<{ id: string; page: number } | null>(null);
  const timers = useRef<Record<string, number>>({});
  const opened = useRef(Date.now());
  const [now, setNow] = useState(Date.now());
  const setId = data.set.id;
  const deadline = data.set.deadline ? new Date(data.set.deadline).getTime() : null;
  const startTimer = start.mutate;

  useEffect(() => { // a timed test starts its clock when it is first opened
    if (data.set.time_limit_s && !data.set.started_at) startTimer(setId);
  }, [data.set.time_limit_s, data.set.started_at, setId, startTimer]);

  const finish = useCallback(() => {
    Object.values(timers.current).forEach((id) => window.clearTimeout(id));
    submit.mutate({ id: setId, answers: responses }, {
      onError: (err) => notify({ kind: 'error', title: (err as Error).message }),
    });
  }, [notify, responses, setId, submit]);

  useEffect(() => {
    if (!deadline) return undefined;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [deadline]);
  const left = deadline ? deadline - now : null;
  const timeUp = left !== null && left <= 0;
  const autoSubmitted = useRef(false);
  useEffect(() => { // time is up: hand in what was written
    if (timeUp && !autoSubmitted.current && !submit.isPending) { autoSubmitted.current = true; finish(); }
  }, [timeUp, finish, submit.isPending]);

  const change = (questionId: string, response: Response) => {
    setResponses((r) => ({ ...r, [questionId]: response }));
    window.clearTimeout(timers.current[questionId]);
    timers.current[questionId] = window.setTimeout(() => {
      save.mutate({ setId, questionId, response, seconds: Math.round((Date.now() - opened.current) / 1000) });
    }, SAVE_DELAY);
  };

  const q = data.questions[index];
  const answered = data.questions.filter((x) => {
    const r = responses[x.id];
    return r !== undefined && r !== null && r !== '' && !(Array.isArray(r) && r.length === 0);
  }).length;
  if (!q) return null;
  return (
    <div className="space-y-4">
      {made && index === 0 && <MadeNotice made={made} />}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium">{t('practice.question_n', { n: index + 1, total: data.questions.length })}</span>
        <div className="min-w-40 flex-1"><ProgressBar value={answered} max={data.questions.length} label={t('practice.answered_of', { done: answered, total: data.questions.length })} /></div>
        {left !== null && (
          <Badge tone={left < 60_000 ? 'danger' : 'neutral'}>
            <Clock className="mr-1 inline h-3.5 w-3.5" aria-hidden />
            <span role="timer" aria-live="off">{t('practice.time_left', { time: clock(left) })}</span>
          </Badge>
        )}
      </div>
      {timeUp && <Alert tone="warning">{t('practice.time_up')}</Alert>}
      <Card>
        <CardBody className="space-y-4">
          <QuestionMeta q={q} />
          <Markdown text={q.stem} className="text-base font-medium text-nexora-text-main" />
          <AnswerInput key={q.id} q={q} response={responses[q.id]} disabled={timeUp || submit.isPending} onChange={(r) => change(q.id, r)} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nexora-border pt-3">
            <HowSure value={sure[q.id] ?? null} disabled={timeUp || submit.isPending} onChange={(v) => {
              setSure((s) => ({ ...s, [q.id]: v }));
              save.mutate({ setId, questionId: q.id, response: responses[q.id] ?? null, sure: v });
            }} />
            <ShowPage q={q} used={Boolean(helped[q.id])} openPage={(id, n) => setPage({ id, page: n })} onShow={() => {
              setHelped((h) => ({ ...h, [q.id]: true }));
              save.mutate({ setId, questionId: q.id, response: responses[q.id] ?? null, page_shown: true });
            }} />
          </div>
        </CardBody>
      </Card>
      <nav className="flex flex-wrap items-center gap-2" aria-label={t('practice.question_n', { n: index + 1, total: data.questions.length })}>
        <Button variant="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>{t('practice.prev')}</Button>
        <div className="flex flex-1 flex-wrap justify-center gap-1">
          {data.questions.map((x, i) => (
            <button key={x.id} type="button" onClick={() => setIndex(i)} aria-label={t('practice.question_n', { n: i + 1, total: data.questions.length })}
              aria-current={i === index ? 'step' : undefined}
              className={`h-8 w-8 rounded-full border text-xs ${i === index ? 'border-nexora-primary font-semibold' : 'border-nexora-border'} ${responses[x.id] !== undefined && responses[x.id] !== '' ? 'bg-nexora-surface-highlight' : ''}`}>
              {i + 1}
            </button>
          ))}
        </div>
        {index < data.questions.length - 1
          ? <Button onClick={() => setIndex(index + 1)}>{t('practice.next')}</Button>
          : <Button loading={submit.isPending} onClick={() => {
              if (answered === data.questions.length || window.confirm(t('practice.submit_confirm'))) finish();
            }}>{t('practice.submit')}</Button>}
      </nav>
      <p className="text-xs text-nexora-text-secondary">{submit.isPending ? t('practice.submitting') : t('practice.saved_auto')}</p>
      <MaterialPanel materialId={page?.id ?? null} page={page?.page} onClose={() => setPage(null)} />
    </div>
  );
}

function Results({ data }: { data: PracticeSetFull }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const { regrade, retryMistakes } = usePracticeActions();
  const progress = useTopicProgress(data.set.subject_id ?? '');
  const [open, setOpen] = useState<{ id: string; page: number } | null>(null);
  const [applied, setApplied] = useState<Record<string, boolean>>({});
  const score = data.set.score ?? 0;
  const max = data.set.max_score ?? data.questions.length;
  const wrong = data.questions.filter((q) => !data.answers[q.id]?.correct).length;
  const apply = (topicId: string, status: TopicStatus) => progress.mutate({ topicId, status }, {
    onSuccess: () => { setApplied((a) => ({ ...a, [topicId]: true })); notify({ kind: 'success', title: t('practice.applied') }); },
    onError: (err) => notify({ kind: 'error', title: (err as Error).message }),
  });
  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="flex flex-wrap items-center gap-4">
          <div>
            <p className="text-sm text-nexora-text-secondary">{t('practice.result_title')}</p>
            <p className="text-3xl font-semibold text-nexora-text-main">{t('practice.score', { score: Math.round(score * 10) / 10, max })}</p>
            <p className="text-sm">{t('practice.accuracy', { pct: Math.round((score / Math.max(1, max)) * 100) })}</p>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            {wrong > 0 && (
              <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" aria-hidden />} loading={retryMistakes.isPending}
                onClick={() => retryMistakes.mutate({ subject_id: data.set.subject_id }, {
                  onSuccess: (made) => navigate(`/practice/${made.set.id}`),
                  onError: (err) => notify({ kind: 'error', title: (err as Error).message }),
                })}>{t('practice.retry_mistakes')}</Button>
            )}
            <Link to="/practice" className={buttonClass('primary', 'md')}>{t('practice.new_test')}</Link>
          </div>
        </CardBody>
      </Card>
      {(data.pending ?? 0) > 0 && (
        <Alert tone="warning" title={t('practice.pending', { n: data.pending })}>
          <Button size="sm" variant="secondary" loading={regrade.isPending} onClick={() => regrade.mutate(data.set.id)}>{t('practice.regrade')}</Button>
        </Alert>
      )}
      {(data.topics ?? []).some((tp) => tp.suggestion) && (
        <Card>
          <CardBody className="space-y-2">
            <h2 className="font-semibold">{t('practice.topics_title')}</h2>
            {data.topics!.filter((tp) => tp.suggestion).map((tp) => (
              <div key={tp.topic_id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{tp.title}</span>
                <span className="flex-1">{t(tp.suggestion === 'completed' ? 'practice.suggest_completed' : 'practice.suggest_review', { pct: Math.round(tp.accuracy * 100) })}</span>
                {applied[tp.topic_id]
                  ? <Badge tone="success">{t('practice.applied')}</Badge>
                  : <Button size="sm" variant="secondary" onClick={() => apply(tp.topic_id, tp.suggestion!)}>{t('practice.apply')}</Button>}
              </div>
            ))}
          </CardBody>
        </Card>
      )}
      <ol className="space-y-3">
        {data.questions.map((q, i) => {
          const a = data.answers[q.id];
          return (
            <li key={q.id}>
              <Card>
                <CardBody className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{i + 1}.</span>
                    <QuestionMeta q={q} />
                    <span className="ml-auto"><Verdict answer={a} /></span>
                  </div>
                  <Markdown text={q.stem} className="font-medium" />
                  <AnswerInput q={q} response={a?.response} disabled onChange={() => undefined} />
                  <FixIt q={q} answer={a} topic={data.topics?.find((tp) => tp.topic_id === q.topic_id)?.title} />
                  <Explained q={q} answer={a} onOpenSource={(id, page) => setOpen({ id, page })} />
                  <ReportQuestion q={q} setId={data.set.id} />
                </CardBody>
              </Card>
            </li>
          );
        })}
      </ol>
      <MaterialPanel materialId={open?.id ?? null} page={open?.page} onClose={() => setOpen(null)} />
    </div>
  );
}

export function TestPage() {
  const { t } = useTranslation();
  const { setId = '' } = useParams();
  const set = usePracticeSet(setId);
  const title = useMemo(() => set.data?.set.title ?? '', [set.data]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/practice" className="inline-flex items-center gap-1 text-sm text-nexora-text-secondary hover:text-nexora-primary">
        <ArrowLeft className="h-4 w-4" aria-hidden />{t('practice.back')}
      </Link>
      {set.isLoading && <Skeleton className="h-64" />}
      {set.error && <ErrorState error={set.error} onRetry={() => void set.refetch()} />}
      {set.data && (
        <>
          <PageHeader title={title} actions={<LevelBadge level={set.data.set.level} />} />
          {set.data.set.status === 'submitted' ? <Results data={set.data} /> : <Taking data={set.data} />}
        </>
      )}
    </div>
  );
}
