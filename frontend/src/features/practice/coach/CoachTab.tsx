/** Practice, Answer coach tab (26R): choose the board pattern, marks, topic or question and level, then write. */
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PenLine, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, Select, Skeleton, Textarea } from '../../../components/ui/primitives';
import { useToast } from '../../../components/ui/toast';
import { cn } from '../../../lib/cn';
import { LANGUAGES } from '../../../i18n';
import type { PracticeLevel } from '../../../types';
import { useSubject, useSubjects } from '../../subjects/hooks';
import { relativeTime } from '../../workspace/activity';
import { useHubSubject } from '../../subjects/hubSubject';
import { LevelBadge } from '../QuestionView';
import { CoachWriting } from './CoachWriting';
import { useCoachActions, useCoachGuide, useCoachGuides, useCoachTasks, type CoachBoard, type CoachGuide } from './hooks';

const LEVELS: PracticeLevel[] = ['easy', 'moderate', 'difficult', 'advanced'];
const BOARDS: CoachBoard[] = ['anna_university', 'cbse', 'other'];
const choice = (on: boolean) => cn('cursor-pointer rounded-lg border px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-nexora-focus',
  on ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border');

/** The length guide of one mark value: what it is, where it comes from, and a way to change it. */
export function LengthGuide({ guide }: { guide: CoachGuide }) {
  const { t } = useTranslation();
  const { saveGuide, resetGuide } = useCoachActions();
  const [edit, setEdit] = useState(false);
  const [from, setFrom] = useState(String(guide.words_from));
  const [to, setTo] = useState(String(guide.words_to));
  useEffect(() => { setFrom(String(guide.words_from)); setTo(String(guide.words_to)); }, [guide.words_from, guide.words_to]);
  const low = Number(from);
  const high = Number(to);
  const ok = Number.isInteger(low) && Number.isInteger(high) && low >= 1 && high <= 2000 && low <= high;
  return (
    <div className="space-y-2 rounded-xl bg-nexora-surface-subtle p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">{t('coach.length', { from: guide.words_from, to: guide.words_to })}</p>
        {guide.yours && <Badge tone="primary">{t('coach.yours')}</Badge>}
        <Button size="sm" variant="ghost" className="ml-auto" aria-expanded={edit} onClick={() => setEdit((v) => !v)}>{t('coach.change_length')}</Button>
      </div>
      <p className="text-nexora-text-secondary">{t('coach.cap', { n: guide.cap })}</p>
      <ul className="list-disc space-y-0.5 pl-5 text-nexora-text-secondary">
        {guide.plan.map((p) => <li key={p}>{t(`coach.plan_${p}`)}</li>)}
      </ul>
      {edit && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
          e.preventDefault();
          if (ok) saveGuide.mutate({ board: guide.board, marks: guide.marks, words_from: low, words_to: high }, { onSuccess: () => setEdit(false) });
        }}>
          <Field label={t('coach.words_from')}>{(p) => <Input {...p} className="w-24" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label={t('coach.words_to')}>{(p) => <Input {...p} className="w-24" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          <Button type="submit" size="sm" loading={saveGuide.isPending} disabled={!ok}>{t('coach.save_length')}</Button>
          {guide.yours && (
            <Button size="sm" variant="ghost" loading={resetGuide.isPending}
              onClick={() => resetGuide.mutate({ board: guide.board, marks: guide.marks }, { onSuccess: () => setEdit(false) })}>
              {t('coach.reset_length')}
            </Button>
          )}
          {saveGuide.error && <p className="w-full text-xs text-nexora-danger">{saveGuide.error.message}</p>}
        </form>
      )}
      <p className="text-xs text-nexora-text-secondary">{t('coach.guide_note')}</p>
    </div>
  );
}

function NewQuestion({ subjectId: start, topicId: startTopic, onMade }: { subjectId?: string; topicId?: string; onMade: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const guides = useCoachGuides();
  const subjects = useSubjects();
  const [current, chooseHere] = useHubSubject('coach');
  const { create } = useCoachActions();
  const [board, setBoard] = useState<CoachBoard | null>(null);
  const [marks, setMarks] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [subjectId, setSubjectId] = useState(start ?? '');
  const [unitId, setUnitId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [level, setLevel] = useState<PracticeLevel>('moderate');
  const [question, setQuestion] = useState('');
  const [language, setLanguage] = useState(['ta', 'te'].includes(i18n.language) ? i18n.language : 'en');
  const detail = useSubject(subjectId);
  const units = detail.data?.syllabus?.units ?? [];
  const topics = units.find((u) => u.id === unitId)?.topics ?? [];
  const chosen = useRef(false);
  useEffect(() => { if (!chosen.current && !start && current) setSubjectId((s) => s || current); }, [current, start]);
  useEffect(() => {
    const unit = startTopic ? detail.data?.syllabus?.units.find((u) => u.topics.some((tp) => tp.id === startTopic)) : undefined;
    if (unit && startTopic) { setUnitId(unit.id); setTopicId(startTopic); }
  }, [startTopic, detail.data]);

  const at = board ?? guides.data?.suggested ?? 'other';
  const known = guides.data?.boards.find((b) => b.board === at)?.guides ?? [];
  const own = Number(typed);
  const ownOk = typed !== '' && Number.isInteger(own) && own >= 1 && own <= 30;
  const value = typed !== '' ? (ownOk ? own : null) : marks ?? known[0]?.marks ?? null;
  const listed = known.find((g) => g.marks === value);
  const other = useCoachGuide(at, value ?? 1, value !== null && !listed && Boolean(guides.data));
  const guide = listed ?? (value !== null ? other.data?.guide : undefined);

  const make = () => {
    if (value === null) return;
    create.mutate({ board: at, marks: value, level, subject_id: subjectId || null, unit_id: topicId ? null : unitId || null,
      topic_id: topicId || null, question: question.trim() || null, language }, { onSuccess: (made) => onMade(made.task.id) });
  };
  if (guides.isLoading) return <Skeleton className="h-64" />;
  if (guides.error) return <ErrorState error={guides.error} onRetry={() => void guides.refetch()} />;
  return (
    <Card>
      <CardHeader title={t('coach.new_title')} description={t('coach.new_hint')} />
      <CardBody className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('coach.board')}</legend>
          <div className="flex flex-wrap gap-2">
            {BOARDS.map((b) => (
              <label key={b} className={choice(at === b)}>
                <input type="radio" name="coach-board" className="sr-only" checked={at === b} onChange={() => { setBoard(b); setMarks(null); setTyped(''); }} />
                {t(`coach.board_${b}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('coach.marks')}</legend>
          <div className="flex flex-wrap items-center gap-2">
            {known.map((g) => (
              <label key={g.marks} className={choice(value === g.marks && typed === '')}>
                <input type="radio" name="coach-marks" className="sr-only" checked={value === g.marks && typed === ''}
                  onChange={() => { setMarks(g.marks); setTyped(''); }} />
                {t('coach.n_marks', { n: g.marks })}
              </label>
            ))}
            <Input aria-label={t('coach.own_marks')} placeholder={t('coach.own_marks')} inputMode="numeric" className="w-44"
              aria-invalid={typed !== '' && !ownOk ? true : undefined} value={typed} onChange={(e) => setTyped(e.target.value.trim())} />
          </div>
          {typed !== '' && !ownOk && <p className="mt-1 text-xs text-nexora-danger">{t('coach.marks_range')}</p>}
        </fieldset>
        {guide && <LengthGuide key={`${guide.board}-${guide.marks}`} guide={guide} />}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('practice.subject')}>{(p) => (
            <Select {...p} value={subjectId} onChange={(e) => { chosen.current = true; if (!start) chooseHere(e.target.value); setSubjectId(e.target.value); setUnitId(''); setTopicId(''); }}>
              <option value="">{t('practice.choose_subject')}</option>
              {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}</Field>
          <Field label={t('practice.unit')}>{(p) => (
            <Select {...p} value={unitId} disabled={units.length === 0} onChange={(e) => { setUnitId(e.target.value); setTopicId(''); }}>
              <option value="">{t('practice.whole_subject')}</option>
              {units.map((u) => <option key={u.id} value={u.id}>{`${u.number}. ${u.title}`}</option>)}
            </Select>
          )}</Field>
          <Field label={t('practice.topic')}>{(p) => (
            <Select {...p} value={topicId} disabled={!unitId} onChange={(e) => setTopicId(e.target.value)}>
              <option value="">{t('practice.whole_unit')}</option>
              {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.title}</option>)}
            </Select>
          )}</Field>
        </div>
        <Field label={t('coach.own_question')} hint={t('coach.own_question_hint')}>{(p) => (
          <Textarea {...p} rows={2} maxLength={1000} className="min-h-[4rem]" value={question} onChange={(e) => setQuestion(e.target.value)} />
        )}</Field>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('practice.level')}</legend>
          <div className="grid gap-2 sm:grid-cols-4">
            {LEVELS.map((lv) => (
              <label key={lv} className={choice(level === lv)}>
                <input type="radio" name="coach-level" className="sr-only" checked={level === lv} onChange={() => setLevel(lv)} />
                <span className="block font-medium">{t(`practice.l_${lv}`)}</span>
                <span className="block text-xs text-nexora-text-secondary">{t(`practice.lh_${lv}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label={t('practice.language')}>{(p) => (
          <Select {...p} className="max-w-xs" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.native}</option>)}
          </Select>
        )}</Field>
        {create.error && <Alert tone="danger">{create.error.message}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={make} loading={create.isPending} disabled={!subjectId || value === null}>{t('coach.make')}</Button>
          {create.isPending && <span role="status" className="text-sm text-nexora-text-secondary">{t('coach.making')}</span>}
        </div>
      </CardBody>
    </Card>
  );
}

function MyAnswers({ subjectId, onOpen }: { subjectId?: string; onOpen: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const tasks = useCoachTasks(subjectId);
  const { remove } = useCoachActions();
  return (
    <Card>
      <CardHeader title={t('coach.mine')} />
      <CardBody>
        {tasks.isLoading && <Skeleton className="h-20" />}
        {tasks.error && <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />}
        {tasks.data?.tasks.length === 0 && (
          <EmptyState icon={<PenLine className="h-6 w-6" aria-hidden />} title={t('coach.none_title')} description={t('coach.none_text')} />
        )}
        <ul className="divide-y divide-nexora-border">
          {tasks.data?.tasks.map((row) => (
            <li key={row.id} className="space-y-1 py-3 text-sm">
              <button type="button" className="line-clamp-2 w-full text-left font-medium hover:text-nexora-primary" onClick={() => onOpen(row.id)}>{row.question}</button>
              <div className="flex flex-wrap items-center gap-2 text-xs text-nexora-text-secondary">
                <Badge>{t('coach.n_marks', { n: row.marks })}</Badge>
                <LevelBadge level={row.level} />
                {row.waiting ? <Badge tone="warning">{t('coach.waiting_short')}</Badge>
                  : row.best !== null ? <span>{t('coach.best', { got: row.best, of: row.marks })}</span>
                    : <span>{t('coach.not_written')}</span>}
                <span>{relativeTime(row.created_at, i18n.language)}</span>
                <Button size="sm" variant="ghost" className="ml-auto" aria-label={`${t('coach.delete')}: ${row.question}`}
                  icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => {
                    if (window.confirm(t('coach.delete_confirm'))) remove.mutate(row.id, { onSuccess: () => notify({ kind: 'success', title: t('coach.deleted') }) });
                  }} />
              </div>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

export function CoachTab({ subjectId, topicId }: { subjectId?: string; topicId?: string }) {
  const [params, setParams] = useSearchParams();
  const open = params.get('task');
  const go = (id: string | null) => setParams((p) => { if (id) p.set('task', id); else p.delete('task'); return p; });
  if (open) return <CoachWriting key={open} taskId={open} onBack={() => go(null)} />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <NewQuestion subjectId={subjectId} topicId={topicId} onMade={go} />
      <MyAnswers subjectId={subjectId} onOpen={go} />
    </div>
  );
}
