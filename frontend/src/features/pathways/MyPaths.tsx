/** Pathways › My pathways: the student's own lists of steps. Make, add, reorder (buttons, so the keyboard works too),
 *  tick and delete. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, ErrorState, Field, IconButton, Input, ProgressBar, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { useSubject, useSubjects } from '../subjects/hooks';
import { useMyPaths, usePathActions } from './hooks';
import type { LearningPath } from './types';

function useFailed() {
  const { notify } = useToast();
  return { onError: (e: unknown) => notify({ kind: 'error', title: (e as Error).message }) };
}

/** Adds a syllabus topic or a step in the student's own words. */
function AddStep({ path }: { path: LearningPath }) {
  const { t } = useTranslation();
  const failed = useFailed();
  const subject = useSubject(path.subject_id ?? '');
  const { addStep } = usePathActions();
  const [title, setTitle] = useState('');
  const units = subject.data?.syllabus?.units ?? [];
  const used = new Set(path.steps.map((s) => s.topic_id));
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {units.length > 0 && (
        <Select aria-label={t('pathways.add_topic')} value="" disabled={addStep.isPending}
          onChange={(e) => { if (e.target.value) addStep.mutate({ id: path.id, topic_id: e.target.value }, failed); }}>
          <option value="">{t('pathways.add_topic')}</option>
          {units.map((u) => (
            <optgroup key={u.id} label={`${u.number}. ${u.title}`}>
              {u.topics.filter((x) => !used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </optgroup>
          ))}
        </Select>
      )}
      <form className="flex gap-1" onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) addStep.mutate({ id: path.id, title: title.trim() }, { ...failed, onSuccess: () => setTitle('') });
      }}>
        <Input aria-label={t('pathways.own_step')} placeholder={t('pathways.own_step')} maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
        <IconButton type="submit" variant="secondary" className="h-10 w-10" label={t('pathways.add_step')} disabled={!title.trim() || addStep.isPending}><Plus className="h-4 w-4" aria-hidden /></IconButton>
      </form>
    </div>
  );
}

function PathCard({ path }: { path: LearningPath }) {
  const { t } = useTranslation();
  const failed = useFailed();
  const { update, tick, removeStep, remove } = usePathActions();
  const done = path.steps.filter((s) => s.done_at).length;
  const move = (from: number, to: number) => {
    const ids = path.steps.map((s) => s.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    update.mutate({ id: path.id, order: ids }, failed);
  };
  return (
    <Card data-testid="my-path">
      <CardHeader title={path.title} description={path.steps.length ? t('pathways.steps_done', { done, total: path.steps.length }) : undefined}
        action={<IconButton label={t('pathways.delete_path', { title: path.title })} onClick={() => {
          if (window.confirm(t('pathways.confirm_delete', { title: path.title }))) remove.mutate(path.id, failed);
        }}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>} />
      <CardBody className="space-y-3 pt-3">
        {path.steps.length > 0 && <ProgressBar value={done} max={path.steps.length} label={path.title} />}
        <ol className="divide-y divide-nexora-border">
          {path.steps.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 py-2 text-sm">
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--nexora-primary)]" aria-label={s.title} checked={Boolean(s.done_at)} disabled={tick.isPending}
                     onChange={(e) => tick.mutate({ id: path.id, step: s.id, done: e.target.checked }, failed)} />
              <span className={cn('min-w-0 flex-1 break-words', s.done_at && 'text-nexora-text-secondary line-through')}>
                {s.topic_id && path.subject_id
                  ? <Link to={`/subjects/${path.subject_id}/topics/${s.topic_id}`} className="hover:text-nexora-primary hover:underline">{s.title}</Link> : s.title}
              </span>
              <IconButton label={t('pathways.move_up', { step: s.title })} className="h-7 w-7" disabled={i === 0 || update.isPending} onClick={() => move(i, i - 1)}><ArrowUp className="h-3.5 w-3.5" aria-hidden /></IconButton>
              <IconButton label={t('pathways.move_down', { step: s.title })} className="h-7 w-7" disabled={i === path.steps.length - 1 || update.isPending} onClick={() => move(i, i + 1)}><ArrowDown className="h-3.5 w-3.5" aria-hidden /></IconButton>
              <IconButton label={t('pathways.remove_step', { step: s.title })} className="h-7 w-7" onClick={() => removeStep.mutate({ id: path.id, step: s.id }, failed)}><X className="h-3.5 w-3.5" aria-hidden /></IconButton>
            </li>
          ))}
        </ol>
        <AddStep path={path} />
      </CardBody>
    </Card>
  );
}

export function MyPathsTab({ subjectId: fixed }: { subjectId?: string }) {
  const { t } = useTranslation();
  const failed = useFailed();
  const subjects = useSubjects();
  const paths = useMyPaths(fixed);
  const { create } = usePathActions();
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(fixed ?? '');
  const rows = paths.data?.paths ?? [];
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={t('pathways.new_path')} />
        <CardBody className="pt-3">
          <form className="grid items-end gap-3 sm:grid-cols-[1fr_14rem_auto]" onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) create.mutate({ title: title.trim(), subject_id: subject || null, steps: [] }, { ...failed, onSuccess: () => setTitle('') });
          }}>
            <Field label={t('pathways.path_name')}>{(p) => <Input {...p} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
            {!fixed && (
              <Field label={t('maps.subject')}>{(p) => (
                <Select {...p} value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option value="">{t('pathways.any_subject')}</option>
                  {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>)}</Field>
            )}
            <Button type="submit" loading={create.isPending} disabled={!title.trim()} icon={<Plus className="h-4 w-4" aria-hidden />}>{t('pathways.create')}</Button>
          </form>
        </CardBody>
      </Card>
      {paths.isLoading && <Skeleton className="h-32" />}
      {paths.error && <ErrorState error={paths.error} onRetry={() => void paths.refetch()} />}
      {paths.data?.paths && rows.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('pathways.no_paths')}</p>}
      {rows.map((p) => <PathCard key={p.id} path={p} />)}
    </div>
  );
}
