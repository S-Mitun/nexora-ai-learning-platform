/** One coach question (26R): write the answer, hand it in, then see marks per key point with your own words, what is
 * missing, advice for this size of answer, and the cited model answer. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CheckCircle2, CircleAlert, FileText } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, ErrorState, ProgressBar, Skeleton, Textarea } from '../../../components/ui/primitives';
import { CiteContext, Markdown } from '../../../components/ui/Markdown';
import { openOutside } from '../../../lib/safeUrl';
import { MaterialPanel } from '../../materials/MaterialPanel';
import { relativeTime } from '../../workspace/activity';
import { LevelBadge } from '../QuestionView';
import { countWords, keepDraft, readDraft, useCoachActions, useCoachTask, type CoachAttempt, type CoachTask } from './hooks';

type OpenSource = (ref: string) => void;

/** Advice on the length and shape, from what can be counted in the text. Nothing here is an AI opinion. */
function Advice({ attempt, task }: { attempt: CoachAttempt; task: CoachTask }) {
  const { t } = useTranslation();
  if (attempt.advice.length === 0) return null;
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">{t('coach.shape', { n: task.marks })}</h3>
      <ul className="space-y-1 text-sm">
        {attempt.advice.map((a) => (
          <li key={a.code} className="flex items-start gap-2">
            {a.good ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-nexora-success" aria-hidden />
              : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-nexora-warning" aria-hidden />}
            <span>{t(`coach.a_${a.code}`, { n: a.n ?? 0, from: task.guide.words_from, to: task.guide.words_to })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Sources({ task, onSource }: { task: CoachTask; onSource: OpenSource }) {
  const { t } = useTranslation();
  if (task.sources.length === 0) return null;
  return (
    <section className="text-xs">
      <h3 className="mb-1 font-semibold text-nexora-text-secondary">{t('coach.sources')}</h3>
      <ul className="space-y-1">
        {task.sources.map((s) => (
          <li key={s.ref}>
            <button type="button" className="text-left text-nexora-primary hover:underline" onClick={() => onSource(s.ref)}>
              <FileText className="mr-1 inline h-3 w-3" aria-hidden />
              {s.ref.slice(1)} · {s.title}{s.page_from ? ` · ${t('practice.page', { page: s.page_from })}` : ''}
            </button>
            {!s.material_id && <span className="text-nexora-text-secondary"> · {t('coach.open_source')}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Marks({ attempt }: { attempt: CoachAttempt }) {
  const { t } = useTranslation();
  const { markAgain } = useCoachActions();
  if (attempt.status === 'waiting') {
    return (
      <Alert tone="warning" title={t('coach.waiting_title')}>
        <p>{t(`coach.waiting_${attempt.waiting_reason ?? 'busy'}`)}</p>
        {markAgain.error && <p className="mt-1">{markAgain.error.message}</p>}
        <Button size="sm" className="mt-2" loading={markAgain.isPending} onClick={() => markAgain.mutate(attempt.id)}>{t('coach.mark_again')}</Button>
      </Alert>
    );
  }
  const score = attempt.score ?? 0;
  return (
    <>
      <div className="space-y-1">
        <p className="text-2xl font-semibold text-nexora-text-main">{t('coach.score', { got: score, of: attempt.max_score })}</p>
        <ProgressBar value={score} max={attempt.max_score} label={t('coach.score', { got: score, of: attempt.max_score })} />
        <p className="text-sm text-nexora-text-secondary">{t('coach.guide_only')}</p>
      </div>
      <section aria-label={t('coach.by_point')} className="space-y-2">
        <h3 className="text-sm font-semibold">{t('coach.by_point')}</h3>
        <ul className="space-y-2">
          {attempt.points.map((p, i) => (
            <li key={i} className="rounded-lg border border-nexora-border p-3 text-sm">
              <div className="flex items-start gap-2">
                <Badge tone={p.awarded === p.marks ? 'success' : p.awarded > 0 ? 'warning' : 'danger'} className="shrink-0">
                  {t('coach.point_marks', { got: p.awarded, of: p.marks })}
                </Badge>
                <Markdown text={`${p.point} [${p.source}]`} className="min-w-0 flex-1" />
              </div>
              {p.quote && <p className="mt-1 text-nexora-text-secondary">{t('coach.your_words', { quote: p.quote })}</p>}
              {p.awarded < p.marks && (
                <p className="mt-1">{p.missing ? t('coach.missing', { what: p.missing }) : t(p.awarded > 0 ? 'coach.missing_part' : 'coach.missing_all')}</p>
              )}
            </li>
          ))}
        </ul>
      </section>
      {attempt.feedback && <Markdown text={attempt.feedback} className="text-sm" />}
    </>
  );
}

function WriteBox({ task, start }: { task: CoachTask; start: string }) {
  const { t } = useTranslation();
  const { handIn } = useCoachActions();
  const [text, setText] = useState(() => readDraft(task.id) || start);
  useEffect(() => { keepDraft(task.id, text.trim() && text !== start ? text : ''); }, [task.id, text, start]);
  const { words_from: low, words_to: high, cap, needed } = task.guide;
  const words = countWords(text);
  const over = words > cap;
  const good = words >= low && words <= high;
  const send = () => handIn.mutate({ id: task.id, answer: text }, { onSuccess: () => setText('') });
  return (
    <div className="space-y-2">
      <Textarea aria-label={t('coach.your_answer')} placeholder={t('coach.write_here')} rows={Math.min(18, 4 + task.marks)} maxLength={30000}
        disabled={handIn.isPending} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="coach-words" />
      <p id="coach-words" className={`text-sm ${over ? 'text-nexora-danger' : good ? 'text-nexora-success' : 'text-nexora-text-secondary'}`}>
        {t('coach.words_now', { n: words, from: low, to: high })}
        {over ? ` ${t('coach.words_over', { n: words - cap, cap })}` : words > high ? ` ${t('coach.words_long')}` : ''}
      </p>
      {handIn.error && <Alert tone="danger">{handIn.error.message} {t('coach.kept_here')}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={send} loading={handIn.isPending} disabled={over || words < needed}>{t('coach.hand_in')}</Button>
        {handIn.isPending ? <span role="status" className="text-sm text-nexora-text-secondary">{t('coach.marking')}</span>
          : words < needed && <span className="text-sm text-nexora-text-secondary">{t('coach.needed', { n: needed })}</span>}
      </div>
    </div>
  );
}

export function CoachWriting({ taskId, onBack }: { taskId: string; onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const full = useCoachTask(taskId);
  const [showModel, setShowModel] = useState(false);
  const [again, setAgain] = useState(false);
  const [open, setOpen] = useState<{ id: string; page: number } | null>(null);
  const attempts = full.data?.attempts ?? [];
  const latest = attempts[0];
  useEffect(() => setAgain(false), [latest?.id]);
  const back = <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" aria-hidden />} onClick={onBack}>{t('coach.back')}</Button>;
  if (full.isLoading) return <Skeleton className="h-64" />;
  if (full.error || !full.data) return <div className="space-y-3">{back}<ErrorState error={full.error} onRetry={() => void full.refetch()} /></div>;
  const { task } = full.data;
  const byRef = Object.fromEntries(task.sources.map((s) => [s.ref, s]));
  const openSource: OpenSource = (ref) => {
    const s = byRef[ref];
    if (s?.material_id) setOpen({ id: s.material_id, page: s.page_from ?? 1 });
    else openOutside(s?.url);
  };
  const cite = {
    known: (ref: string) => ref in byRef,
    label: (ref: string) => `${byRef[ref]?.title ?? ref}${byRef[ref]?.page_from ? ` · ${t('practice.page', { page: byRef[ref].page_from })}` : ''}`,
    onCite: openSource,
  };
  return (
    <CiteContext.Provider value={cite}>
      <div className="space-y-4">
        {back}
        <Card>
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary">{t('coach.n_marks', { n: task.marks })}</Badge>
              <LevelBadge level={task.level} />
              <Badge>{t(`coach.board_${task.board}`)}</Badge>
              <Badge tone={task.grounding === 'material' ? 'success' : 'warning'}>{t(`coach.from_${task.grounding}`)}</Badge>
            </div>
            <Markdown text={task.question} className="text-base font-medium" />
            {task.level_match === 'nearest' && <p className="text-xs text-nexora-text-secondary">{t('practice.nearest_level')}</p>}
            <p className="text-sm text-nexora-text-secondary">
              {t('coach.looks_for', { n: task.points })} {t('coach.length', { from: task.guide.words_from, to: task.guide.words_to })}
            </p>
            <ul className="list-disc pl-5 text-sm text-nexora-text-secondary">{task.guide.plan.map((p) => <li key={p}>{t(`coach.plan_${p}`)}</li>)}</ul>
            {(!latest || again) && <WriteBox task={task} start={again && latest ? latest.answer : ''} />}
          </CardBody>
        </Card>
        {latest && (
          <Card>
            <CardHeader title={t('coach.result')} action={!again && (
              <Button size="sm" variant="secondary" onClick={() => setAgain(true)}>{t('coach.write_again')}</Button>
            )} />
            <CardBody className="space-y-4">
              <Marks attempt={latest} />
              <Advice attempt={latest} task={task} />
              <Sources task={task} onSource={openSource} />
              <details className="text-sm">
                <summary className="cursor-pointer text-nexora-primary">{t('coach.what_you_wrote', { n: latest.words })}</summary>
                <p className="mt-2 whitespace-pre-wrap rounded-lg bg-nexora-surface-subtle p-3">{latest.answer}</p>
              </details>
            </CardBody>
          </Card>
        )}
        {latest && task.model_answer && (
          <Card>
            <CardHeader title={t('coach.model')} description={t('coach.model_hint', { n: task.model_words ?? 0 })} action={(
              <Button size="sm" variant="secondary" aria-expanded={showModel} onClick={() => setShowModel((v) => !v)}>{t(showModel ? 'coach.hide' : 'coach.show')}</Button>
            )} />
            <CardBody>{showModel && <Markdown text={task.model_answer} className="text-sm" />}</CardBody>
          </Card>
        )}
        {attempts.length > 1 && (
          <Card>
            <CardHeader title={t('coach.earlier')} />
            <CardBody>
              <ul className="divide-y divide-nexora-border text-sm">
                {attempts.slice(1).map((a) => (
                  <li key={a.id} className="flex flex-wrap gap-2 py-2">
                    <span className="font-medium">{a.score === null ? t('coach.waiting_short') : t('coach.score', { got: a.score, of: a.max_score })}</span>
                    <span className="text-nexora-text-secondary">{t('coach.n_words', { n: a.words })} · {relativeTime(a.created_at, i18n.language)}</span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        )}
      </div>
      <MaterialPanel materialId={open?.id ?? null} page={open?.page} onClose={() => setOpen(null)} />
    </CiteContext.Provider>
  );
}
