/**
 * Run My Mistake, first lab: IP subnetting. Try, then run your OWN answer and watch where it fails, name the mistake,
 * fix it with a slider, and prove it on a new question. Our engine decides everything: no AI, and no database is needed.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, CircleAlert, FlaskConical } from 'lucide-react';
import { Alert, Button, Card, CardBody, Input } from '../../../components/ui/primitives';
import { cn } from '../../../lib/cn';
import { newSeed, rng } from '../engine/rng';
import { showNetwork } from '../engine/subnet';
import { blockOf, drawTask, FIELDS, FIRST_PROOF, keyOf, levelOf, readTyped, TRY_TASK, type Bad, type SubnetAnswer, type SubnetTask, type Typed } from '../engine/subnetTasks';
import { noteLabEvent, useLabActions } from '../hooks';
import { judgeSubnet, solveSubnet } from '../mistakes/subnet';
import type { Help } from '../types';
import type { LabProps } from '../ui/LabFrame';
import { LevelPicker } from '../ui/parts';
import { useWords } from '../ui/words';
import { answerText, FixIt, intoView, Lines, NameIt, RunView, still } from './subnetViews';

const LAB = 'subnet';
const STEPS = ['try', 'run', 'name', 'fix', 'prove'] as const;
type Step = (typeof STEPS)[number];
const WORD: Record<(typeof FIELDS)[number], string> = { network: 'network_address', broadcast: 'broadcast_address', first: 'first_address', last: 'last_address' };

/** The numbers of a question for its sentence and its title. */
function wordsOf(task: SubnetTask): Record<string, string | number> {
  if (task.kind === 'size') return { hosts: task.hosts };
  if (task.kind === 'range') return { address: task.address, prefix: task.prefix };
  return task.kind === 'split' ? { block: showNetwork(blockOf(task)), hosts: task.hosts.join(', ') } : {};
}

// ---------------------------------------------------------------- saving: the server marks it again, and a failure never stops the lab
type SaveState = 'saving' | 'saved' | 'not_saved' | null;
function useSubnetSave() {
  const { t } = useWords();
  const { save } = useLabActions();
  const [params] = useSearchParams();
  const [state, setState] = useState<SaveState>(null);
  const newest = useRef(0);
  const send = (task: SubnetTask, answer: SubnetAnswer, step: 'try' | 'prove', help: Help) => {
    const { correct, mistakes, note } = judgeSubnet(task, answer);
    const turn = (newest.current += 1);
    const settle = (s: SaveState) => { if (turn === newest.current) setState(s); };
    setState('saving');
    save.mutate({
      lab_key: LAB, kind: 'question', level: levelOf(task), help, title: t(`labs.subnet.t_${task.kind}`, wordsOf(task)).slice(0, 200), subject_id: params.get('subject'), topic_id: params.get('topic'),
      settings: { task, step }, prediction: { answer: { ...answer } }, result: { mistake: mistakes[0] ?? null, mistakes, note }, correct,
    }, { onSuccess: () => settle('saved'), onError: () => settle('not_saved') });
  };
  return { send, state, clear: () => { newest.current += 1; setState(null); } };
}

function SaveNote({ state }: { state: SaveState }) {
  const { t } = useWords();
  return <p role="status" className="min-h-[1rem] text-xs text-nexora-text-secondary">{state && t(`labs.subnet.${state}`)}</p>;
}

// ---------------------------------------------------------------- one step on the screen
function StepCard({ step, n, children }: { step: Step; n: number; children: ReactNode }) {
  const { t } = useWords();
  return (
    <Card>
      <section aria-labelledby={`subnet-${step}`}>
        <CardBody className="space-y-4">
          <h2 id={`subnet-${step}`} tabIndex={-1} className="flex scroll-mt-20 items-center gap-2 text-base font-semibold text-nexora-text-main">
            <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-nexora-primary text-xs font-semibold text-white">{n}</span>{t(`labs.subnet.${step}`)}
          </h2>
          {children}
        </CardBody>
      </section>
    </Card>
  );
}

/** Moves the screen and the keyboard to a step. */
function goTo(step: Step) {
  const head = document.getElementById(`subnet-${step}`);
  head?.focus({ preventScroll: true });
  head?.scrollIntoView({ block: 'start', behavior: still() ? 'auto' : 'smooth' });
}

// ---------------------------------------------------------------- the answer boxes of every kind of question
function Box({ label, value, onChange, bad, hint, disabled }: { label: string; value: string; onChange: (v: string) => void; bad?: Bad; hint?: string; disabled?: boolean }) {
  const { t } = useWords();
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-nexora-text-main">{label}</label>
      <Input id={id} value={value} placeholder={hint} disabled={disabled} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={24} aria-invalid={bad ? true : undefined} aria-describedby={bad ? `${id}-e` : undefined}
             onChange={(e) => onChange(e.target.value)} className="max-w-[16rem] font-mono" />
      {bad && <p id={`${id}-e`} role="alert" className="text-xs text-nexora-danger">{t(`labs.subnet.bad_${bad}`)}</p>}
    </div>
  );
}

const PREFIXES = [24, 25, 26, 27, 28];
interface Draft { fields: string[]; picked: number[] }
const EMPTY: Draft = { fields: [], picked: [] };

/** The question's inputs. Picking a size writes it in the box, so there is one answer, not two. */
function AnswerBoxes({ task, draft, onChange, bad, disabled }: { task: SubnetTask; draft: Draft; onChange: (d: Draft) => void; bad: Typed['bad']; disabled?: boolean }) {
  const { t, w } = useWords();
  const set = (i: number, v: string) => onChange({ ...draft, fields: Object.assign([...draft.fields], { [i]: v }) });
  if (task.kind === 'size') {
    const typed = (draft.fields[0] ?? '').trim().replace(/^\//, '');
    return (
      <div className="space-y-3">
        <div role="group" aria-label={t('labs.subnet.size')} className="flex flex-wrap gap-2">
          {PREFIXES.map((p) => (
            <button key={p} type="button" aria-pressed={typed === String(p)} disabled={disabled} onClick={() => set(0, `/${p}`)}
                    className={cn('h-11 rounded-lg border px-4 font-mono text-base disabled:opacity-60', typed === String(p) ? 'border-nexora-primary bg-nexora-surface-highlight font-semibold text-nexora-primary' : 'border-nexora-border bg-white hover:bg-nexora-surface-subtle')}>/{p}</button>
          ))}
        </div>
        <Box label={t('labs.subnet.type_size')} value={draft.fields[0] ?? ''} onChange={(v) => set(0, v)} bad={bad[0]} disabled={disabled} hint="/" />
        <p className="text-xs text-nexora-text-secondary">{t('labs.subnet.size_hint')}</p>
      </div>
    );
  }
  if (task.kind === 'find_overlap') {
    return (
      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="sr-only">{t('labs.subnet.q_find_overlap')}</legend>
        {task.networks.map((n, i) => (
          <label key={n} className={cn('flex h-11 max-w-sm cursor-pointer items-center gap-3 rounded-lg border px-3 font-mono text-sm', draft.picked.includes(i) ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border bg-white')}>
            <input type="checkbox" className="h-4 w-4 accent-[#2F6DB5]" checked={draft.picked.includes(i)} onChange={() => onChange({ ...draft, picked: draft.picked.includes(i) ? draft.picked.filter((x) => x !== i) : [...draft.picked, i] })} />{n}
          </label>
        ))}
        {bad[0] && <p role="alert" className="text-xs text-nexora-danger">{t(`labs.subnet.bad_${bad[0]}`)}</p>}
      </fieldset>
    );
  }
  const labels = task.kind === 'range' ? FIELDS.map((f) => w(WORD[f])) : task.hosts.map((n) => t(n === 2 ? 'labs.subnet.link' : 'labs.subnet.group', { n }));
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {labels.map((label, i) => <Box key={i} label={label} value={draft.fields[i] ?? ''} onChange={(v) => set(i, v)} bad={bad[i]} disabled={disabled} />)}
      </div>
      {task.kind === 'split' && <p className="text-xs text-nexora-text-secondary">{t('labs.subnet.format')}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- step 5
/** `fresh`: a check days later gets a new question, not the one from the first time. */
function Prove({ level, fresh }: LabProps & { fresh?: boolean }) {
  const { t } = useWords();
  const [, setParams] = useSearchParams();
  const saving = useSubnetSave();
  const [task, setTask] = useState<SubnetTask>(() => (fresh ? drawTask(level, rng(newSeed())) : FIRST_PROOF));
  const [draft, setDraft] = useState(EMPTY);
  const [bad, setBad] = useState<Typed['bad']>({});
  const [checked, setChecked] = useState<SubnetAnswer | null>(null);
  const [ran, setRan] = useState(false);
  const [tries, setTries] = useState(0);
  const [worked, setWorked] = useState(false); // the worked solution of this question was opened
  const [used, setUsed] = useState<Help>('own');

  const renew = (at: LabProps['level']) => {
    setTask(drawTask(at, rng(newSeed())));
    setDraft(EMPTY); setBad({}); setChecked(null); setRan(false); setTries(0); setWorked(false);
    saving.clear();
  };
  const shown = useRef(level);
  useEffect(() => { // the level was changed, here or at the top of the page
    if (shown.current === level) return;
    shown.current = level;
    renew(level);
  }, [level]); // eslint-disable-line react-hooks/exhaustive-deps

  const verdict = checked && judgeSubnet(task, checked);
  const check = (e: FormEvent) => {
    e.preventDefault();
    const typed = readTyped(task, draft.fields, draft.picked);
    setBad(typed.bad);
    if (!typed.answer) return;
    const help: Help = worked ? 'full' : tries > 0 ? 'partial' : 'own'; // after a run the student has seen where it fails
    setUsed(help); setChecked(typed.answer); setRan(false); setTries(tries + 1);
    saving.send(task, typed.answer, 'prove', help);
  };
  const usual = answerText(task, keyOf(task));
  const another = verdict?.correct && task.kind === 'split' && answerText(task, checked!) !== usual;
  const Mark = verdict?.correct ? CheckCircle2 : CircleAlert;
  return (
    <div className="space-y-4">
      <p className="text-sm text-nexora-text-secondary">{t('labs.subnet.prove_hint')}</p>
      <p className="break-words text-lg font-medium text-nexora-text-main">{t(`labs.subnet.q_${task.kind}`, wordsOf(task))}</p>
      <form onSubmit={check} noValidate className="space-y-3">
        <AnswerBoxes task={task} draft={draft} onChange={setDraft} bad={bad} disabled={checked !== null} />
        {!checked && <Button type="submit">{t('labs.subnet.check')}</Button>}
      </form>
      {verdict && (
        <Alert tone={verdict.correct ? 'success' : 'warning'}>
          <span className="flex items-start gap-2"><Mark className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{t(verdict.correct ? 'labs.subnet.right' : verdict.note === 'larger' ? 'labs.subnet.works' : 'labs.subnet.wrong')} {t('labs.subnet.help_is', { help: t(`labs.mine.help_${used}`) })}
              {another && <><br />{t('labs.subnet.usual_plan', { plan: usual })}</>}</span></span>
        </Alert>
      )}
      <SaveNote state={saving.state} />
      {checked && !verdict!.correct && (
        <>
          <h3 className="text-sm font-semibold">{t('labs.subnet.run')}</h3>
          <RunView key={tries} task={task} answer={checked} onDone={() => setRan(true)} />
          {ran && <div ref={intoView} className="space-y-4"><h3 className="text-sm font-semibold">{t('labs.subnet.name')}</h3><NameIt task={task} answer={checked} /></div>}
        </>
      )}
      {worked && (
        <div className="space-y-2 rounded-xl border border-nexora-border bg-nexora-surface-subtle p-3">
          <h3 className="text-sm font-semibold">{t('labs.subnet.work')}</h3>
          <Lines lines={solveSubnet(task)} label={t('labs.subnet.work')} />
          <p className="break-words text-sm"><b>{t('labs.subnet.right_answer')}:</b> <span className="font-mono">{usual}</span></p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {checked && !verdict!.correct && <Button onClick={() => { setChecked(null); saving.clear(); }}>{t('labs.subnet.retry')}</Button>}
        {!worked && <Button variant="secondary" onClick={() => setWorked(true)}>{t('labs.subnet.show_work')}</Button>}
        <Button variant={verdict?.correct ? 'primary' : 'secondary'} onClick={() => { renew(level); goTo('prove'); }}>{t('labs.subnet.new')}</Button>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-nexora-text-secondary">{t('labs.subnet.next_level')}</p>
        <LevelPicker value={level} onChange={(l) => setParams((old) => { const next = new URLSearchParams(old); next.set('level', l); return next; }, { replace: true })} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the lab
export function SubnetLab({ level }: LabProps) {
  const { t } = useWords();
  const [params] = useSearchParams();
  const saving = useSubnetSave();
  const [draft, setDraft] = useState(EMPTY);
  const [bad, setBad] = useState<Typed['bad']>({});
  const [run, setRun] = useState<{ answer: SubnetAnswer; n: number } | null>(null);
  const again = params.get('step') === 'prove'; // from the Gap Map: "check again" goes straight to a new question
  const [open, setOpen] = useState<Step[]>(again ? ['try', 'prove'] : ['try']);
  const [going, setGoing] = useState<{ step: Step } | null>(again ? { step: 'prove' } : null);
  useEffect(() => { if (going) goTo(going.step); }, [going]);

  const isOpen = (s: Step) => open.includes(s);
  const show = (step: Step) => { setOpen((old) => (old.includes(step) ? old : [...old, step])); setGoing({ step }); };
  const runMine = (e: FormEvent) => {
    e.preventDefault();
    const typed = readTyped(TRY_TASK, draft.fields);
    setBad(typed.bad);
    if (!typed.answer) return;
    saving.send(TRY_TASK, typed.answer, 'try', run ? 'partial' : 'own'); // a second try comes after seeing the first one run
    noteLabEvent(LAB, 'predicted', level, params.get('subject'));
    setRun({ answer: typed.answer, n: (run?.n ?? 0) + 1 });
    setOpen((old) => ['try', 'run', ...old.filter((s) => s === 'prove')]);
    setGoing({ step: 'run' });
  };
  const ran = useCallback(() => setOpen((old) => (old.includes('name') ? old : [...old, 'name'])), []);
  return (
    <div className="space-y-4">
      <nav aria-label={t('labs.subnet.steps')}>
        <ol className="flex flex-wrap gap-1.5">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button type="button" disabled={!isOpen(s) && s !== 'prove'} onClick={() => show(s)} aria-label={t('labs.subnet.step_n', { n: i + 1, name: t(`labs.subnet.${s}`) })}
                      className={cn('inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-55', isOpen(s) ? 'border-nexora-primary bg-nexora-surface-highlight text-nexora-primary' : 'border-nexora-border bg-white text-nexora-text-secondary')}>
                <span aria-hidden>{i + 1}</span>{t(`labs.subnet.${s}`)}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <StepCard step="try" n={1}>
        <div><p className="text-lg font-medium text-nexora-text-main">{t('labs.subnet.q_try', { hosts: TRY_TASK.hosts })}</p><p className="text-sm text-nexora-text-secondary">{t('labs.subnet.q_try_hint')}</p></div>
        <form onSubmit={runMine} noValidate className="space-y-3">
          <AnswerBoxes task={TRY_TASK} draft={draft} onChange={setDraft} bad={bad} />
          <Button type="submit" icon={<FlaskConical className="h-4 w-4" aria-hidden />}>{t('labs.subnet.run_mine')}</Button>
        </form>
      </StepCard>

      {run && isOpen('run') && (
        <StepCard step="run" n={2}>
          <p className="text-sm">{t('labs.subnet.your_answer', { answer: answerText(TRY_TASK, run.answer) })}</p>
          <RunView key={run.n} task={TRY_TASK} answer={run.answer} onDone={ran} />
          <SaveNote state={saving.state} />
        </StepCard>
      )}
      {run && isOpen('name') && (
        <div ref={intoView} className="scroll-mb-4">
          <StepCard step="name" n={3}>
            <NameIt task={TRY_TASK} answer={run.answer} />
            {!isOpen('fix') && <Button onClick={() => show('fix')}>{t('labs.subnet.to_fix')}</Button>}
          </StepCard>
        </div>
      )}
      {run && isOpen('fix') && (
        <StepCard step="fix" n={4}>
          <FixIt key={run.n} network={TRY_TASK.network} hosts={TRY_TASK.hosts} start={run.answer.prefix!} />
          {!isOpen('prove') && <Button onClick={() => show('prove')}>{t('labs.subnet.to_prove')}</Button>}
        </StepCard>
      )}
      {isOpen('prove') && <StepCard step="prove" n={5}><Prove level={level} fresh={again} /></StepCard>}
      <p className="text-xs text-nexora-text-secondary">{t('labs.computed')}</p>
    </div>
  );
}
