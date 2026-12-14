/**
 * Check it (17R): predict, observe, explain (feature 1) and lab-made questions whose working fades (feature 2).
 * The engine knows every answer exactly; nothing here is marked or written by an AI. What the student did is saved in
 * the lab notebook.
 */
import { useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, CircleAlert, FlaskConical } from 'lucide-react';
import { Alert, Button, Card, CardBody, Input, Textarea } from '../../../components/ui/primitives';
import { useToast } from '../../../components/ui/toast';
import { cn } from '../../../lib/cn';
import { noteLabEvent, useLabActions } from '../hooks';
import type { ExperimentIn, Help } from '../types';
import { gaps, GUESS_SHARE, isRight, lessHelp, QUESTION_SHARE, readNumber, veiled } from '../engine/marking';
import type { ChangeTask, Task } from '../engine/model';
import { newSeed, rng } from '../engine/rng';
import type { Change, Level } from '../engine/spec';
import type { CheckSource } from './LabFrame';
import { MathLine, Value } from './parts';
import { GivenList, plainUnit, useWords, Working } from './words';
import { num } from '../engine/expr';

interface Place { labId: string; level: Level; topicLab?: CheckSource['topicLab'] }

/** Saves to the notebook with the lab, level, subject and topic filled in. */
function useSave({ labId, level, topicLab }: Place) {
  const { t } = useWords();
  const { notify } = useToast();
  const { save } = useLabActions();
  const [params] = useSearchParams();
  const subject = params.get('subject');
  return {
    subject,
    pending: save.isPending,
    send: (body: Omit<ExperimentIn, 'lab_key' | 'level'>, done?: () => void, quiet = false) => save.mutate(
      { ...body, lab_key: labId, level, ...(topicLab ? { topic_lab_id: topicLab.id } : { subject_id: subject, topic_id: params.get('topic') }) },
      {
        onSuccess: () => { done?.(); if (!quiet) notify({ kind: 'success', title: t('labs.check.saved') }); },
        onError: (err) => notify({ kind: 'error', title: t('labs.check.save_failed'), description: (err as Error).message }),
      }),
  };
}

function NumberBox({ label, value, onChange, unit, bad }: { label: string; value: string; onChange: (v: string) => void; unit?: string; bad?: boolean }) {
  const { t } = useWords();
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <span className="flex items-center gap-2"><Input id={id} inputMode="decimal" autoComplete="off" value={value} aria-invalid={bad || undefined} aria-describedby={bad ? `${id}-e` : undefined} onChange={(e) => onChange(e.target.value)} className="w-40" />{unit && <MathLine>{unit}</MathLine>}</span>
      {bad && <p id={`${id}-e`} className="text-xs text-nexora-danger">{t('labs.q.need_number')}</p>}
    </div>
  );
}

function Explain({ onSave, pending, saved, onNext }: { onSave: (text: string) => void; pending: boolean; saved: boolean; onNext: () => void }) {
  const { t } = useWords();
  const id = useId();
  const [text, setText] = useState('');
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{t('labs.check.explain_title')}</h3>
      <label htmlFor={id} className="block text-sm">{t('labs.check.why')}</label>
      <Textarea id={id} value={text} maxLength={4000} placeholder={t('labs.check.why_hint')} onChange={(e) => setText(e.target.value)} disabled={saved} />
      <div className="flex flex-wrap gap-2">
        <Button loading={pending} disabled={saved} onClick={() => onSave(text.trim())}>{t(saved ? 'labs.check.saved' : 'labs.check.save')}</Button>
        <Button variant="secondary" onClick={onNext}>{t('labs.check.another')}</Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- predict what a change does
function PredictChange({ task, place, onNext }: { task: ChangeTask; place: Place; onNext: () => void }) {
  const { t, w } = useWords();
  const save = useSave(place);
  const [choice, setChoice] = useState<Change | null>(null);
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [ran, setRan] = useState(false);
  const [saved, setSaved] = useState(false);
  const wantsNumber = place.level === 'difficult' || place.level === 'advanced';
  const guess = readNumber(text);
  const direction = choice === task.change;
  const close = !wantsNumber || (guess !== null && isRight(guess, task.after, false, GUESS_SHARE));
  const right = direction && close;
  const amount = (v: number, unit?: string) => `${num(v)}${unit ? ` ${plainUnit(unit)}` : ''}`;
  const run = () => {
    if (wantsNumber && guess === null) { setBad(true); return; }
    setBad(false);
    setRan(true);
    noteLabEvent(place.labId, 'predicted', place.level, save.subject);
  };
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h3 className="text-sm font-semibold">{t('labs.check.predict_title')}</h3>
        <GivenList given={task.others} />
        <p className="text-base">{t('labs.check.change', { param: w(task.param.what), from: amount(task.param.from, task.param.unit), to: amount(task.param.to, task.param.unit), output: w(task.output.what) })}</p>
        <div role="radiogroup" aria-label={w(task.output.what)} className="flex flex-wrap gap-2">
          {(['up', 'same', 'down'] as const).map((c) => (
            <button key={c} type="button" role="radio" aria-checked={choice === c} disabled={ran} onClick={() => setChoice(c)}
                    className={cn('rounded-lg border px-4 py-2 text-sm', choice === c ? 'border-nexora-primary bg-nexora-surface-highlight font-medium text-nexora-primary' : 'border-nexora-border bg-white hover:bg-nexora-surface-subtle disabled:opacity-60')}>
              {t(`labs.check.${c}`)}
            </button>
          ))}
        </div>
        {wantsNumber && !ran && <div><NumberBox label={t('labs.check.number_after', { unit: plainUnit(task.output.unit) || w(task.output.what) })} value={text} onChange={setText} bad={bad} /><p className="mt-1 text-xs text-nexora-text-secondary">{t('labs.check.within', { pct: GUESS_SHARE * 100 })}</p></div>}
        {!ran && <Button icon={<FlaskConical className="h-4 w-4" aria-hidden />} disabled={!choice} onClick={run}>{t('labs.check.run')}</Button>}
      </section>
      {ran && (
        <>
          <section className="space-y-3" aria-live="polite">
            <h3 className="text-sm font-semibold">{t('labs.check.run_title')}</h3>
            <dl className="grid grid-cols-2 gap-2 sm:max-w-md">
              {([['before', task.before], ['after', task.after]] as const).map(([k, v]) => (
                <div key={k} className="rounded-xl border border-nexora-border bg-nexora-surface-subtle px-3 py-2"><dt className="text-xs text-nexora-text-secondary">{t(`labs.check.${k}`)} · {w(task.output.what)}</dt><dd className="text-lg font-semibold"><Value value={v} unit={task.output.unit} /></dd></div>
              ))}
            </dl>
            <p className="text-sm">{t('labs.check.happened')}: <b>{t(`labs.check.${task.change}`)}</b> · {t('labs.check.you_said')}: {t(`labs.check.${choice}`)}{wantsNumber && guess !== null && `, ${amount(guess, task.output.unit)}`}</p>
            <Alert tone={right ? 'success' : 'warning'}>{t(right ? 'labs.check.right' : direction ? 'labs.check.half' : 'labs.check.wrong')}</Alert>
            <details open={!right}>
              <summary className="cursor-pointer text-sm font-medium">{t('labs.working')}</summary>
              <div className="mt-2 grid gap-4 md:grid-cols-2">
                <div><p className="mb-1 text-xs font-medium">{t('labs.check.before')}</p><Working steps={task.stepsBefore} /></div>
                <div><p className="mb-1 text-xs font-medium">{t('labs.check.after')}</p><Working steps={task.stepsAfter} /></div>
              </div>
            </details>
          </section>
          <Explain pending={save.pending} saved={saved} onNext={onNext} onSave={(explanation) => save.send({
            kind: 'experiment', title: t('labs.check.tried', { param: w(task.param.what), from: amount(task.param.from, task.param.unit), to: amount(task.param.to, task.param.unit), output: w(task.output.what) }).slice(0, 200),
            settings: { given: task.others, change: task.param }, correct: right, explanation: explanation || null,
            prediction: { choice: choice!, ...(wantsNumber ? { number: guess } : {}), ...(place.topicLab && task.keys ? { param: task.keys.param, output: task.keys.output, start: task.param.from, end: task.param.to, values: task.settings } : {}) },
            result: { what: task.output.what, unit: task.output.unit ?? '', before: task.before, after: task.after, change: task.change },
          }, () => setSaved(true))} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- predict a number, then run
function PredictNumber({ task, place, onNext }: { task: Task; place: Place; onNext: () => void }) {
  const { t, w } = useWords();
  const save = useSave(place);
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [ran, setRan] = useState(false);
  const [saved, setSaved] = useState(false);
  const guess = readNumber(text);
  const right = guess !== null && isRight(guess, task.answer, task.exact, GUESS_SHARE);
  const name = w(task.find.what, task.find.n);
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h3 className="text-sm font-semibold">{t('labs.check.predict_title')}</h3>
        {task.given.length > 0 && <GivenList given={task.given} />}
        <p className="text-base">{t('labs.check.guess', { output: name })}</p>
        {!ran && (
          <>
            <NumberBox label={t('labs.check.your_number')} value={text} onChange={setText} unit={task.find.unit} bad={bad} />
            <p className="text-xs text-nexora-text-secondary">{t(task.exact ? 'labs.check.exact' : 'labs.check.within', { pct: GUESS_SHARE * 100 })}</p>
            <Button icon={<FlaskConical className="h-4 w-4" aria-hidden />} onClick={() => {
              setBad(guess === null);
              if (guess === null) return;
              setRan(true);
              noteLabEvent(place.labId, 'predicted', place.level, save.subject);
            }}>{t('labs.check.run')}</Button>
          </>
        )}
      </section>
      {ran && (
        <>
          <section className="space-y-3" aria-live="polite">
            <h3 className="text-sm font-semibold">{t('labs.check.run_title')}</h3>
            <p className="text-lg">{name}: <b><Value value={task.answer} unit={task.find.unit} /></b> <span className="text-sm text-nexora-text-secondary">· {t('labs.check.you_said')}: {text.trim()}</span></p>
            <Alert tone={right ? 'success' : 'warning'}>{t(right ? 'labs.check.right' : 'labs.check.wrong')}</Alert>
            <details open={!right}><summary className="cursor-pointer text-sm font-medium">{t('labs.working')}</summary><div className="mt-2"><Working steps={task.steps} /></div></details>
          </section>
          <Explain pending={save.pending} saved={saved} onNext={onNext} onSave={(explanation) => save.send({
            kind: 'experiment', title: name.slice(0, 200), settings: { given: task.given }, prediction: { number: guess }, correct: right,
            result: { what: task.find.what, n: task.find.n ?? '', unit: task.find.unit ?? '', answer: task.answer }, explanation: explanation || null,
          }, () => setSaved(true))} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- questions with fading help
export function LabQuestion({ task, help, place, onNext }: { task: Task; help: Help; place: Place; onNext: (help: Help) => void }) {
  const { t, w } = useWords();
  const save = useSave(place);
  const last = task.steps.length - 1;
  const hidden = useMemo(() => gaps(task.steps, help), [task, help]);
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [done, setDone] = useState(false);
  const [missing, setMissing] = useState(false);
  // on your own only the answer is asked; with some help every gap is
  const asked = help === 'own' ? [last] : [...hidden];
  const right = (i: number) => { const x = readNumber(typed[i] ?? ''); return x !== null && isRight(x, task.steps[i].value, task.exact, QUESTION_SHARE); };
  const correct = right(last);
  const name = w(task.find.what, task.find.n);
  const check = () => {
    const empty = asked.some((i) => readNumber(typed[i] ?? '') === null);
    setMissing(empty);
    if (empty) return;
    setDone(true);
    save.send({
      kind: 'question', help, title: name.slice(0, 200), settings: { given: task.given }, prediction: { number: readNumber(typed[last]) }, correct,
      result: { what: task.find.what, n: task.find.n ?? '', unit: task.find.unit ?? '', answer: task.answer, gaps: asked.length, gaps_right: asked.filter(right).length },
    }, undefined, true);
  };
  const steps = done || help === 'full' ? task.steps : veiled(task, hidden);
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-medium text-nexora-text-secondary">{t('labs.q.given')}</p>
        <GivenList given={task.given} />
        <p className="text-base">{t('labs.q.find')}: <b>{name}</b>{task.find.unit && <> (<MathLine>{task.find.unit}</MathLine>)</>}</p>
        <p className="text-xs text-nexora-text-secondary">{t(`labs.q.help_${help}`)} {!task.exact && help !== 'full' && t('labs.q.tolerance')}</p>
      </div>
      {help === 'full' || done ? <Working steps={steps} /> : help === 'own' ? (
        <NumberBox label={t('labs.q.answer')} value={typed[last] ?? ''} unit={task.find.unit} onChange={(v) => setTyped({ [last]: v })} bad={missing} />
      ) : (
        <ol className="space-y-2">
          {steps.map((s, i) => (hidden.has(i) ? (
            <li key={i} className="rounded-lg border border-dashed border-nexora-primary bg-white px-3 py-2">
              {s.formula && <p className="mb-1 overflow-x-auto"><MathLine>{s.formula}</MathLine></p>}
              {s.filled && <p className="mb-1 overflow-x-auto">= <MathLine>{s.filled}</MathLine></p>}
              <NumberBox label={t('labs.q.gap', { what: w(s.what, s.n) })} value={typed[i] ?? ''} unit={s.unit} onChange={(v) => setTyped((o) => ({ ...o, [i]: v }))} bad={missing && readNumber(typed[i] ?? '') === null} />
            </li>
          ) : <li key={i} className="list-none"><Working steps={[s]} /></li>))}
        </ol>
      )}
      {done && (
        <div aria-live="polite">
          <Alert tone={correct ? 'success' : 'warning'}>
            <span className="inline-flex flex-wrap items-center gap-2">{correct ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <CircleAlert className="h-4 w-4" aria-hidden />}
              {t(correct ? 'labs.q.correct' : 'labs.q.incorrect')} {t('labs.q.answer_is', { value: `${num(task.answer)}${task.find.unit ? ` ${plainUnit(task.find.unit)}` : ''}` })}
              {asked.length > 1 && ` · ${t('labs.q.steps_right', { right: asked.filter(right).length, total: asked.length })}`}</span>
          </Alert>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {help === 'full' ? <Button onClick={() => onNext('partial')}>{t('labs.q.next_less')}</Button>
          : !done ? <Button onClick={check}>{t('labs.q.check')}</Button>
            : correct && help !== 'own' ? <Button onClick={() => onNext(lessHelp(help))}>{t('labs.q.next_less')}</Button> : <Button onClick={() => onNext(help)}>{t('labs.q.next')}</Button>}
        <span className="text-xs text-nexora-text-secondary">{t('labs.q.exact')}</span>
      </div>
    </div>
  );
}

export function CheckPart({ labId, level, check }: { labId: string; level: Level; check: CheckSource }) {
  const { t } = useWords();
  const place = { labId, level, topicLab: check.topicLab };
  const canPredict = Boolean(check.change || check.guess || check.question);
  const [mode, setMode] = useState<'predict' | 'question'>(canPredict ? 'predict' : 'question');
  const [seed, setSeed] = useState(newSeed);
  const [round, setRound] = useState(0);
  const [help, setHelp] = useState<Help>('full');
  // a task is drawn once per round and kept while the student works on it, even if the lab behind it changes
  const predict = useMemo(() => (check.change ? { change: check.change(rng(seed)) } : { number: round === 0 && check.guess ? check.guess : check.question?.(rng(seed)) }), [seed, round]); // eslint-disable-line react-hooks/exhaustive-deps
  const question = useMemo(() => check.question?.(rng(seed + 5000)), [seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = () => { setSeed(newSeed()); setRound((r) => r + 1); };
  return (
    <Card>
      <CardBody className="space-y-5">
        {check.question && canPredict && (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('labs.part.check')}>
            {(['predict', 'question'] as const).map((m) => <Button key={m} size="sm" role="tab" aria-selected={mode === m} variant={mode === m ? 'primary' : 'secondary'} onClick={() => setMode(m)}>{t(`labs.check.${m}_tab`)}</Button>)}
          </div>
        )}
        {mode === 'predict' && 'change' in predict && predict.change && <PredictChange key={round} task={predict.change} place={place} onNext={next} />}
        {mode === 'predict' && 'number' in predict && predict.number && <PredictNumber key={round} task={predict.number} place={place} onNext={next} />}
        {!(mode === 'question' ? question : 'change' in predict ? predict.change : predict.number) && <Alert>{t('labs.no.nothing')}</Alert>}
        {mode === 'question' && question && (
          <>
            <div role="radiogroup" aria-label={t('labs.q.help')} className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-nexora-text-secondary">{t('labs.q.help')}:</span>
              {(['full', 'partial', 'own'] as const).map((h) => (
                <button key={h} type="button" role="radio" aria-checked={help === h} onClick={() => { if (h !== help) { setHelp(h); next(); } }}
                        className={cn('rounded-full border px-3 py-1 text-xs font-medium', help === h ? 'border-nexora-primary bg-nexora-surface-highlight text-nexora-primary' : 'border-nexora-border bg-white text-nexora-text-secondary hover:bg-nexora-surface-secondary')}>
                  {t(`labs.q.show_${h}`)}
                </button>
              ))}
            </div>
            <LabQuestion key={`${round}-${help}`} task={question} help={help} place={place} onNext={(h) => { setHelp(h); next(); }} />
          </>
        )}
      </CardBody>
    </Card>
  );
}
