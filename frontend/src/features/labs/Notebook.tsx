/** My experiments (the lab notebook) and Results: only what the student really saved, counted and never estimated. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleAlert, NotebookPen, Pencil, Trash2 } from 'lucide-react';
import { Badge, Button, buttonClass, Card, CardBody, EmptyState, ErrorState, Field, IconButton, Select, Skeleton, Textarea } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { relativeTime } from '../workspace/activity';
import { useExperiments, useLabActions, useLabResults } from './hooks';
import { LABS } from './registry';
import type { Experiment, Share } from './types';
import { Value } from './ui/parts';
import { GivenList, useWords } from './ui/words';

export const TOPIC_LAB = 'topic_lab';

/** The name of a lab from its key; a lab designed for a topic and a lab that no longer exists keep honest names. */
export function useLabName() {
  const { t } = useWords();
  return (key: string) => t(key === TOPIC_LAB ? 'labs.design.mine' : `labs.lab.${key}.title`, { defaultValue: key });
}

function Outcome({ e }: { e: Experiment }) {
  const { t, w } = useWords();
  const r = e.result;
  const name = r.what ? w(r.what, r.n) : '';
  const marked = 'mistake' in r; // a lab with the Mistake Library: the server named the mistake, or could not
  const called = [...(Array.isArray(r.mistakes) ? r.mistakes : []), r.note].filter((x): x is string => typeof x === 'string');
  if (marked) {
    return (
      <dl className="space-y-1 text-sm">
        {([['labs.check.you_said', e.prediction?.text], ['labs.subnet.right_answer', r.text]] as const).map(([k, v]) => typeof v === 'string' && (
          <div key={k} className="flex flex-wrap gap-x-1.5"><dt className="text-nexora-text-secondary">{t(k)}:</dt><dd className="min-w-0 break-words font-mono">{v}</dd></div>
        ))}
        {called.length > 0 && <dd className="flex flex-wrap gap-1.5">{called.map((x) => <Badge key={x} tone="warning">{t(`labs.mistake.${x}.name`)}</Badge>)}</dd>}
      </dl>
    );
  }
  return (
    <dl className="space-y-1 text-sm">
      {e.prediction && (e.prediction.choice || typeof e.prediction.number === 'number') && (
        <div className="flex flex-wrap gap-x-1.5"><dt className="text-nexora-text-secondary">{t('labs.check.you_said')}:</dt>
          <dd>{e.prediction.choice && t(`labs.check.${e.prediction.choice}`)}{typeof e.prediction.number === 'number' && <> <Value value={e.prediction.number} unit={r.unit} /></>}</dd></div>
      )}
      <div className="flex flex-wrap gap-x-1.5"><dt className="text-nexora-text-secondary">{t('labs.check.happened')}:</dt>
        <dd className="font-medium">
          {r.change ? <>{t(`labs.check.${r.change}`)} {typeof r.before === 'number' && typeof r.after === 'number' && <>(<Value value={r.before} unit={r.unit} /> → <Value value={r.after} unit={r.unit} />)</>}</>
            : typeof r.answer === 'number' ? <>{name}: <Value value={r.answer} unit={r.unit} /></> : r.text ?? ''}
        </dd></div>
    </dl>
  );
}

function Entry({ e }: { e: Experiment }) {
  const { t } = useWords();
  const { notify } = useToast();
  const { update, remove } = useLabActions();
  const labName = useLabName();
  const { i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState(e.explanation ?? '');
  const open = e.lab_key === TOPIC_LAB ? (e.topic_lab_id ? `/labs/topic/${e.topic_lab_id}` : null) : `/labs/${e.lab_key}?level=${e.level}${e.subject_id ? `&subject=${e.subject_id}` : ''}`;
  const verdict = e.correct === null ? null : e.kind === 'experiment' ? (e.correct ? 'prediction_right' : 'prediction_wrong') : e.correct ? 'right' : 'wrong';
  return (
    <li>
      <Card>
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-nexora-text-main">{e.title}</h3>
              <p className="text-xs text-nexora-text-secondary">{labName(e.lab_key)} · {t(`labs.level.${e.level}`)} · {t(`labs.mine.kind_${e.kind}`)}{e.help && ` · ${t(`labs.mine.help_${e.help}`)}`} · {relativeTime(e.created_at, i18n.language)}</p>
            </div>
            {verdict && <Badge tone={e.correct ? 'success' : 'warning'}>{e.correct ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : <CircleAlert className="h-3 w-3" aria-hidden />}{t(`labs.mine.${verdict}`)}</Badge>}
            {e.checked_by === 'server' && <Badge>{t('labs.mine.by_server')}</Badge>}
            <IconButton label={t('labs.mine.edit')} onClick={() => { setText(e.explanation ?? ''); setEditing(true); }}><Pencil className="h-4 w-4" aria-hidden /></IconButton>
            <IconButton label={t('labs.mine.delete')} onClick={() => setAsking(true)}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
          </div>
          {e.settings.given && e.settings.given.length > 0 && <GivenList given={e.settings.given} />}
          {typeof e.settings.code === 'string' && <pre className="max-h-40 overflow-auto rounded-lg bg-nexora-surface-subtle p-3 text-xs">{e.settings.code}</pre>}
          <Outcome e={e} />
          {editing ? (
            <div className="space-y-2">
              <Textarea aria-label={t('labs.mine.explanation')} value={text} maxLength={4000} onChange={(ev) => setText(ev.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" loading={update.isPending} onClick={() => update.mutate({ id: e.id, explanation: text.trim() }, {
                  onSuccess: () => setEditing(false), onError: (err) => notify({ kind: 'error', title: t('labs.check.save_failed'), description: (err as Error).message }) })}>{t('labs.mine.save')}</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>{t('labs.mine.cancel')}</Button>
              </div>
            </div>
          ) : <p className="whitespace-pre-wrap text-sm">{e.explanation ? <><span className="text-nexora-text-secondary">{t('labs.mine.explanation')}: </span>{e.explanation}</> : <span className="text-nexora-text-secondary">{t('labs.mine.no_explanation')}</span>}</p>}
          {open && <Link to={open} className="text-sm text-nexora-primary hover:underline">{t('labs.mine.open_again')}</Link>}
        </CardBody>
      </Card>
      <Dialog open={asking} onOpenChange={setAsking} title={t('labs.mine.confirm_delete')} description={e.title}
              footer={<><Button variant="secondary" onClick={() => setAsking(false)}>{t('labs.mine.cancel')}</Button>
                <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(e.id, {
                  onSuccess: () => { setAsking(false); notify({ kind: 'success', title: t('labs.mine.deleted') }); },
                  onError: (err) => notify({ kind: 'error', title: t('labs.check.save_failed'), description: (err as Error).message }) })}>{t('labs.mine.delete')}</Button></>} />
    </li>
  );
}

/** `subjectId`: the Labs hub's subject (only what was saved on it). */
export function MyExperiments({ subjectId }: { subjectId?: string }) {
  const { t } = useWords();
  const [lab, setLab] = useState('');
  const query = useExperiments(lab, subjectId);
  const rows = query.data?.pages.flatMap((p) => p.experiments ?? []) ?? [];
  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <Field label={t('labs.res.lab')}>{(p) => (
          <Select {...p} value={lab} onChange={(e) => setLab(e.target.value)}>
            <option value="">{t('labs.mine.all_labs')}</option>
            {LABS.map((l) => <option key={l.id} value={l.id}>{t(`labs.lab.${l.id}.title`)}</option>)}
            <option value={TOPIC_LAB}>{t('labs.design.mine')}</option>
          </Select>
        )}</Field>
      </div>
      {query.isLoading && <Skeleton className="h-40" />}
      {query.error && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && rows.length === 0 && <Card><EmptyState icon={<NotebookPen className="h-6 w-6" aria-hidden />} title={t('labs.mine.empty')} description={t('labs.mine.empty_hint')} action={<Link to="/labs" className={buttonClass('secondary')}>{t('labs.see_all')}</Link>} /></Card>}
      <ul className="space-y-3">{rows.map((e) => <Entry key={e.id} e={e} />)}</ul>
      {query.hasNextPage && <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{t('labs.mine.more')}</Button>}
    </div>
  );
}

export function LabResultsView({ subjectId }: { subjectId?: string }) {
  const { t } = useWords();
  const { i18n } = useTranslation();
  const labName = useLabName();
  const query = useLabResults(subjectId);
  if (query.isLoading) return <Skeleton className="h-40" />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const r = query.data;
  if (!r.saved) return <Card><EmptyState icon={<NotebookPen className="h-6 w-6" aria-hidden />} title={t('labs.res.empty')} description={t('labs.res.empty_hint')} /></Card>;
  const of = (s: Share) => (s.total ? t('labs.res.of', { right: s.right, total: s.total }) : t('labs.res.none'));
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['saved', String(r.saved)], ['predictions', of(r.predictions)], ['questions', of(r.questions)], ['own', of(r.own_questions)]] as const).map(([k, v]) => (
          <Card key={k} className="p-4"><dt className="text-xs text-nexora-text-secondary">{t(`labs.res.${k}`)}</dt><dd className="mt-1 text-xl font-semibold">{v}</dd></Card>
        ))}
      </dl>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead><tr className="border-b border-nexora-border text-xs text-nexora-text-secondary">{['lab', 'saved', 'predictions', 'questions', 'last'].map((k) => <th key={k} className="px-4 py-2 font-medium">{t(`labs.res.${k}`)}</th>)}</tr></thead>
          <tbody>{r.labs.map((l) => (
            <tr key={l.lab_key} className="border-b border-nexora-border last:border-0">
              <td className="px-4 py-2 font-medium">{l.lab_key === TOPIC_LAB ? labName(l.lab_key) : <Link className="text-nexora-primary hover:underline" to={`/labs/${l.lab_key}`}>{labName(l.lab_key)}</Link>}</td>
              <td className="px-4">{l.saved}</td><td className="px-4">{of(l.predictions)}</td><td className="px-4">{of(l.questions)}</td><td className="px-4">{relativeTime(l.last, i18n.language)}</td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      <p className="text-xs text-nexora-text-secondary">{t('labs.res.based', { count: r.saved })}</p>
    </div>
  );
}
