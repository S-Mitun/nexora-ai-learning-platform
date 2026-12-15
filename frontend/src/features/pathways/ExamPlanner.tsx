/** Pathways › Exam plan (feature 8): exam date, minutes a day and days off in, a day by day plan out. The plan respects
 *  what must be learned first, spaces revision, says when the time is not enough and what it left out, and is worked out
 *  again after missed days. All of it is calculated by fixed rules on the server; no AI guesses here. */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CalendarClock, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, ErrorState, Field, IconButton, Input, ProgressBar, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { useHubSubject } from '../subjects/hubSubject';
import { useSubject, useSubjects } from '../subjects/hooks';
import { useExamActions, useExamPlan, useExamPlans } from './hooks';
import type { ExamPlan, PlanHead, PlanTask } from './types';

const DAY_MS = 86_400_000;
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayText = (iso: string, locale: string, weekday: 'short' | 'long' = 'short') =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(locale, { weekday, day: 'numeric', month: 'short' });
/** Monday = 0, as the server counts. 2024-01-01 was a Monday. */
const weekdayName = (i: number, locale: string) => new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' });

function useHours() {
  const { t } = useTranslation();
  return (minutes: number) => (minutes < 60 ? t('pathways.min', { n: minutes })
    : minutes % 60 ? t('pathways.h_min', { h: Math.floor(minutes / 60), n: minutes % 60 }) : t('pathways.h', { h: minutes / 60 }));
}

interface FormValues { title: string; exam_date: string; daily_minutes: number; topic_minutes: number; days_off: number[]; off_dates: string[] }

function PlanFields({ value, onChange }: { value: FormValues; onChange: (v: FormValues) => void }) {
  const { t, i18n } = useTranslation();
  const set = (patch: Partial<FormValues>) => onChange({ ...value, ...patch });
  const [off, setOff] = useState('');
  const tomorrow = isoDay(new Date(Date.now() + DAY_MS));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('pathways.exam_date')}>{(p) => <Input {...p} type="date" required min={tomorrow} value={value.exam_date} onChange={(e) => set({ exam_date: e.target.value })} />}</Field>
        <Field label={t('pathways.daily_minutes')}>{(p) => <Input {...p} type="number" required min={15} max={720} step={5} value={value.daily_minutes || ''} onChange={(e) => set({ daily_minutes: Number(e.target.value) })} />}</Field>
        <Field label={t('pathways.topic_minutes')} hint={t('pathways.topic_minutes_hint')}>
          {(p) => <Input {...p} type="number" required min={15} max={480} step={5} value={value.topic_minutes || ''} onChange={(e) => set({ topic_minutes: Number(e.target.value) })} />}</Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-nexora-text-main">{t('pathways.days_off')}</legend>
        <div className="mt-1 flex flex-wrap gap-1">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const on = value.days_off.includes(i);
            return (
              <Button key={i} size="sm" variant={on ? 'primary' : 'secondary'} aria-pressed={on} disabled={!on && value.days_off.length >= 6}
                      onClick={() => set({ days_off: on ? value.days_off.filter((d) => d !== i) : [...value.days_off, i].sort() })}>{weekdayName(i, i18n.language)}</Button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t('pathways.off_dates')}>{(p) => <Input {...p} type="date" min={isoDay(new Date())} value={off} onChange={(e) => setOff(e.target.value)} />}</Field>
        <Button variant="secondary" disabled={!off || value.off_dates.includes(off)} onClick={() => { set({ off_dates: [...value.off_dates, off].sort() }); setOff(''); }}>{t('pathways.add_day')}</Button>
        <ul className="flex flex-wrap gap-1">
          {value.off_dates.map((d) => (
            <li key={d}><Button size="sm" variant="ghost" aria-label={t('pathways.remove_day', { day: dayText(d, i18n.language) })}
              onClick={() => set({ off_dates: value.off_dates.filter((x) => x !== d) })}>{dayText(d, i18n.language)} ×</Button></li>
          ))}
        </ul>
      </div>
    </>
  );
}

function NewPlan({ subjectId: fixed, onMade }: { subjectId?: string; onMade: (id: string) => void }) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const [focus] = useHubSubject('pathways');
  const [chosen, setChosen] = useState(fixed ?? '');
  const subjectId = chosen || focus;
  const detail = useSubject(subjectId);
  const [units, setUnits] = useState<string[]>([]);
  const [value, setValue] = useState<FormValues>({ title: '', exam_date: '', daily_minutes: 60, topic_minutes: 60, days_off: [], off_dates: [] });
  const { create } = useExamActions();
  const all = detail.data?.syllabus?.units ?? [];
  return (
    <Card>
      <CardHeader icon={<CalendarClock className="h-5 w-5" aria-hidden />} title={t('pathways.new_plan')} description={t('pathways.new_plan_text')} />
      <CardBody>
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ ...value, title: value.title.trim(), subject_id: subjectId, unit_ids: units }, { onSuccess: (d) => onMade(d.plan.id) });
        }}>
          <div className="grid gap-3 sm:grid-cols-2">
            {!fixed && (
              <Field label={t('maps.subject')}>{(p) => (
                <Select {...p} value={subjectId} onChange={(e) => { setChosen(e.target.value); setUnits([]); }}>
                  {!subjectId && <option value="">{t('maps.choose_subject')}</option>}
                  {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>)}</Field>
            )}
            <Field label={t('pathways.plan_name')} hint={t('pathways.plan_name_hint')}>{(p) => <Input {...p} maxLength={200} value={value.title} onChange={(e) => setValue({ ...value, title: e.target.value })} />}</Field>
          </div>
          <PlanFields value={value} onChange={setValue} />
          {all.length > 1 && (
            <fieldset>
              <legend className="text-sm font-medium text-nexora-text-main">{t('pathways.units_in_exam')}</legend>
              <p className="text-xs text-nexora-text-secondary">{t('pathways.units_hint')}</p>
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                {all.map((u) => (
                  <label key={u.id} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--nexora-primary)]" checked={units.includes(u.id)}
                           onChange={(e) => setUnits(e.target.checked ? [...units, u.id] : units.filter((x) => x !== u.id))} />
                    <span>{u.number}. {u.title}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {create.error && <Alert tone="danger">{(create.error as Error).message}</Alert>}
          <Button type="submit" loading={create.isPending} disabled={!subjectId || !value.exam_date || !value.daily_minutes || !value.topic_minutes}>{t('pathways.make_plan')}</Button>
        </form>
      </CardBody>
    </Card>
  );
}

/** What the calculation found, said plainly: enough time or not, what was left out, what was pulled in. */
function Summary({ data }: { data: ExamPlan }) {
  const { t } = useTranslation();
  const hours = useHours();
  const s = data.plan.summary;
  if (!s || s.days === undefined) return null;
  return (
    <div className="space-y-3">
      <Alert tone={s.enough ? 'success' : 'warning'} title={t(s.enough ? 'pathways.enough' : 'pathways.not_enough')}>
        <p>{t('pathways.time_line', { have: hours(s.minutes_available), days: s.days, need: hours(s.minutes_needed) })}</p>
        {!s.enough && s.extra_daily > 0 && <p className="mt-1">{t('pathways.extra_daily', { more: hours(s.extra_daily) })}</p>}
        {s.left_out.length > 0 && (
          <details className="mt-1" open={s.left_out.length <= 6}>
            <summary className="cursor-pointer font-medium">{t('pathways.left_out', { count: s.left_out.length })}</summary>
            <ul className="ml-4 list-disc">{s.left_out.map((x) => <li key={x.topic_id}>{x.title} ({hours(x.minutes)})</li>)}</ul>
          </details>
        )}
        {s.revisions_skipped > 0 && <p className="mt-1">{t('pathways.revisions_skipped', { count: s.revisions_skipped, done: s.revisions })}</p>}
      </Alert>
      {s.rescued.length > 0 && (
        <Alert title={t('pathways.rescue_title')}>
          <ul className="ml-4 list-disc">{s.rescued.map((x) => <li key={x.topic_id}>{t(x.weak ? 'pathways.rescue_weak_line' : 'pathways.rescue_line', { topic: x.title, for: x.for })}</li>)}</ul>
        </Alert>
      )}
    </div>
  );
}

function reasonText(task: PlanTask, t: (k: string, o?: Record<string, unknown>) => string): string {
  const r = task.reason ?? {};
  const part = task.parts > 1 ? ` · ${t('pathways.part_of_topic', { n: task.part, total: task.parts })}` : '';
  return `${r.key ? t(`pathways.task_${r.key}`, { topic: r.topic ?? '', count: r.days ?? 0 }) : ''}${part}`;
}

function TaskRow({ task, plan }: { task: PlanTask; plan: ExamPlan['plan'] }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const hours = useHours();
  const { tick } = useExamActions();
  const name = task.title || t('pathways.final_look');
  const label = `${t(`pathways.kind_${task.kind}`)}: ${name}`;
  return (
    <li className="flex items-start gap-2 py-2 text-sm">
      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--nexora-primary)]" aria-label={label} checked={Boolean(task.done_at)} disabled={tick.isPending}
             onChange={(e) => tick.mutate({ plan: plan.id, task: task.id, done: e.target.checked }, { onError: (err) => notify({ kind: 'error', title: (err as Error).message }) })} />
      <div className="min-w-0 flex-1">
        <p className={cn('break-words', task.done_at && 'text-nexora-text-secondary line-through')}>
          <Badge tone={task.kind === 'rescue' ? 'warning' : task.kind === 'study' ? 'primary' : 'neutral'} className="mr-1">{t(`pathways.kind_${task.kind}`)}</Badge>
          {task.topic_id ? <Link to={task.kind === 'revise' ? '/revision' : `/subjects/${plan.subject_id}/topics/${task.topic_id}`} className="hover:text-nexora-primary hover:underline">{name}</Link> : name}
        </p>
        <p className="text-xs text-nexora-text-secondary">{reasonText(task, t)}</p>
      </div>
      <span className="shrink-0 text-xs text-nexora-text-secondary">{hours(task.minutes)}</span>
    </li>
  );
}

function PlanView({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const plan = useExamPlan(id);
  const { replan, update, remove } = useExamActions();
  const [editing, setEditing] = useState<FormValues | null>(null);
  const [earlier, setEarlier] = useState(false);
  const failed = { onError: (e: unknown) => notify({ kind: 'error' as const, title: (e as Error).message }) };
  if (plan.isLoading) return <Skeleton className="h-96" />;
  if (plan.error || !plan.data?.plan) return <ErrorState error={plan.error} onRetry={() => void plan.refetch()} />;
  const { plan: p, tasks, today, missed, missed_days: missedDays } = plan.data;
  const days = [...new Set(tasks.map((x) => x.day))].sort();
  const shown = days.filter((d) => earlier || d >= today);
  const done = tasks.filter((x) => x.done_at).length;
  return (
    <div className="space-y-4" data-testid="exam-plan">
      <div className="flex flex-wrap items-center gap-2">
        <IconButton label={t('pathways.all_plans')} onClick={onClose}><ArrowLeft className="h-4 w-4" aria-hidden /></IconButton>
        <h2 className="min-w-0 flex-1 break-words text-lg font-semibold">{p.title}</h2>
        <Badge tone="primary">{p.days_left > 0 ? t('pathways.days_left', { count: p.days_left }) : t('pathways.exam_over')}</Badge>
        <Button size="sm" variant="secondary" aria-expanded={Boolean(editing)} icon={<Settings2 className="h-3.5 w-3.5" aria-hidden />}
          onClick={() => setEditing(editing ? null : { title: p.title, exam_date: p.exam_date, daily_minutes: p.daily_minutes, topic_minutes: p.topic_minutes, days_off: p.days_off, off_dates: p.off_dates })}>{t('pathways.change')}</Button>
        <IconButton label={t('pathways.delete_plan')} onClick={() => {
          if (window.confirm(t('pathways.confirm_delete', { title: p.title }))) remove.mutate(id, { ...failed, onSuccess: onClose });
        }}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
      </div>
      <p className="text-sm text-nexora-text-secondary">{dayText(p.exam_date, i18n.language, 'long')}</p>
      {editing && (
        <Card><CardBody>
          <form className="space-y-4" onSubmit={(e) => {
            e.preventDefault();
            update.mutate({ id, ...editing, title: editing.title.trim() || p.title }, { onSuccess: () => setEditing(null) });
          }}>
            <Field label={t('pathways.plan_name')}>{(f) => <Input {...f} maxLength={200} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />}</Field>
            <PlanFields value={editing} onChange={setEditing} />
            {update.error && <Alert tone="danger">{(update.error as Error).message}</Alert>}
            <Button type="submit" loading={update.isPending}>{t('pathways.plan_again')}</Button>
          </form>
        </CardBody></Card>
      )}
      {missed > 0 && p.days_left > 0 && (
        <Alert tone="warning" title={t('pathways.missed', { count: missed })}>
          <p>{t('pathways.missed_text', { count: missedDays })}</p>
          <Button size="sm" className="mt-2" loading={replan.isPending} icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />}
            onClick={() => replan.mutate(id, { ...failed, onSuccess: () => notify({ kind: 'success', title: t('pathways.replanned') }) })}>{t('pathways.plan_again')}</Button>
        </Alert>
      )}
      <Summary data={plan.data} />
      {tasks.length > 0 && <div className="flex items-center gap-3 text-sm"><div className="flex-1"><ProgressBar value={done} max={tasks.length} label={t('pathways.progress')} /></div>{t('pathways.tasks_done', { done, total: tasks.length })}</div>}
      {days.some((d) => d < today) && <Button size="sm" variant="ghost" aria-pressed={earlier} onClick={() => setEarlier(!earlier)}>{t('pathways.show_earlier')}</Button>}
      <ol className="space-y-3">
        {shown.map((day) => {
          const list = tasks.filter((x) => x.day === day);
          return (
            <li key={day}>
              <Card className={cn(day === today && 'border-nexora-primary')}>
                <CardHeader title={day === today ? t('pathways.today_is', { day: dayText(day, i18n.language) }) : dayText(day, i18n.language)} />
                <CardBody className="pt-1"><ul className="divide-y divide-nexora-border">{list.map((x) => <TaskRow key={x.id} task={x} plan={p} />)}</ul></CardBody>
              </Card>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-nexora-text-secondary">{t('pathways.plan_rules')}</p>
    </div>
  );
}

function PlanRow({ plan, onOpen }: { plan: PlanHead; onOpen: () => void }) {
  const { t, i18n } = useTranslation();
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-center gap-2 py-3 text-left">
        <span className="min-w-0 flex-1"><span className="block truncate font-medium text-nexora-primary">{plan.title}</span>
          <span className="block text-xs text-nexora-text-secondary">{dayText(plan.exam_date, i18n.language)} · {t('pathways.tasks_done', { done: plan.done, total: plan.tasks })}</span></span>
        {plan.missed > 0 && plan.days_left > 0 && <Badge tone="warning">{t('pathways.missed', { count: plan.missed })}</Badge>}
        <Badge tone={plan.days_left > 0 ? 'primary' : 'neutral'}>{plan.days_left > 0 ? t('pathways.days_left', { count: plan.days_left }) : t('pathways.exam_over')}</Badge>
      </button>
    </li>
  );
}

export function ExamTab({ subjectId }: { subjectId?: string }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const plans = useExamPlans(subjectId);
  const open = params.get('plan');
  const go = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('plan', id); else n.delete('plan'); return n; });
  if (open) return <PlanView key={open} id={open} onClose={() => go(null)} />;
  return (
    <div className="space-y-4">
      {plans.isLoading && <Skeleton className="h-24" />}
      {plans.error && <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />}
      {(plans.data?.plans?.length ?? 0) > 0 && (
        <Card><CardHeader title={t('pathways.your_plans')} /><CardBody className="pt-1"><ul className="divide-y divide-nexora-border">{plans.data!.plans.map((x) => <PlanRow key={x.id} plan={x} onOpen={() => go(x.id)} />)}</ul></CardBody></Card>
      )}
      <NewPlan subjectId={subjectId} onMade={go} />
    </div>
  );
}
