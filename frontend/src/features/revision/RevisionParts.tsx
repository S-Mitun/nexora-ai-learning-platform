/** 16R building blocks: where a card came from, a card in a list, writing a card, making AI cards. */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { Markdown } from '../../components/ui/Markdown';
import { ApiException } from '../../lib/api';
import { cn } from '../../lib/cn';
import type { PracticeLevel, RevisionCard, RevisionMade } from '../../types';
import { useSubject, useSubjects } from '../subjects/hooks';
import { useHubSubject } from '../subjects/hubSubject';
import { LevelBadge } from '../practice/QuestionView';
import { gapText, useRevisionActions } from './hooks';
import { safeUrl } from '../../lib/safeUrl';

export const LEVELS: PracticeLevel[] = ['easy', 'moderate', 'difficult', 'advanced'];

/** "From your material · DS book p. 4", "From your note · …", "General (open source)", "Your card". */
export function SourceLabel({ card }: { card: RevisionCard }) {
  const { t } = useTranslation();
  const s = card.sources[0];
  const tone = card.grounding === 'general' ? 'warning' : card.grounding === 'mine' ? 'neutral' : 'primary';
  let where: React.ReactNode = null;
  if (s?.kind === 'note' && s.note_id) {
    where = <Link to={`/notes?note=${s.note_id}`} className="hover:underline">{s.title}</Link>;
  } else if (s?.url) {
    where = <a href={safeUrl(s.url)} target="_blank" rel="noreferrer" className="hover:underline">{s.title}</a>;
  } else if (s?.title) {
    where = <span>{s.title}{s.page_from ? ` · ${t('revision.page', { page: s.page_from })}` : ''}</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-nexora-text-secondary">
      <Badge tone={tone}>{t(`revision.g_${card.grounding}`)}</Badge>
      {where}
    </span>
  );
}

export function StageBadge({ card }: { card: RevisionCard }) {
  const { t } = useTranslation();
  if (card.suspended) return <Badge>{t('revision.paused')}</Badge>;
  return (
    <>
      <Badge tone={card.stage === 'review' ? 'success' : card.stage === 'new' ? 'neutral' : 'primary'}>{t(`revision.stage_${card.stage}`)}</Badge>
      {card.difficult && card.reps > 0 && <Badge tone="danger">{t('revision.difficult')}</Badge>}
    </>
  );
}

export function CardRow({ card }: { card: RevisionCard }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const { update, remove } = useRevisionActions();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const seconds = (new Date(card.due).getTime() - Date.now()) / 1000;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start gap-2">
        <button type="button" className="min-w-0 flex-1 text-left" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="block font-medium text-nexora-text-main">{card.front}</span>
        </button>
        {card.origin === 'ai' && <LevelBadge level={card.level} />}
        <StageBadge card={card} />
      </div>
      {open && <div className="mt-2 rounded-lg bg-nexora-surface-subtle p-3 text-sm"><Markdown text={card.back} /></div>}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-nexora-text-secondary">
        <SourceLabel card={card} />
        {card.reps > 0 && !card.suspended && <span>{t('revision.next_review', { when: gapText(Math.max(0, seconds), i18n.language) })}</span>}
        {card.recall !== null && <span>{t('revision.recall', { pct: Math.round(card.recall * 100) })}</span>}
        {card.lapses > 0 && <span>{t('revision.lapses', { count: card.lapses })}</span>}
        <span className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" aria-label={t('revision.edit')} icon={<Pencil className="h-4 w-4" aria-hidden />} onClick={() => setEditing(true)} />
          <Button size="sm" variant="ghost" aria-label={card.suspended ? t('revision.resume') : t('revision.pause')}
            icon={card.suspended ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
            onClick={() => update.mutate({ id: card.id, suspended: !card.suspended })} />
          <Button size="sm" variant="ghost" aria-label={t('revision.delete')} icon={<Trash2 className="h-4 w-4" aria-hidden />}
            onClick={() => {
              if (window.confirm(t('revision.confirm_delete'))) remove.mutate(card.id, { onSuccess: () => notify({ kind: 'success', title: t('revision.deleted') }) });
            }} />
        </span>
      </div>
      {editing && <CardEditor open onOpenChange={setEditing} card={card} />}
    </li>
  );
}

/** Write a new card, or edit one (front and back). */
export function CardEditor({ open, onOpenChange, card, subjectId }: {
  open: boolean; onOpenChange: (open: boolean) => void; card?: RevisionCard; subjectId?: string;
}) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const subjects = useSubjects();
  const { create, update } = useRevisionActions();
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [subject, setSubject] = useState(card?.subject_id ?? subjectId ?? '');
  const [error, setError] = useState<string | null>(null);
  const busy = create.isPending || update.isPending;
  const save = () => {
    setError(null);
    const done = { onSuccess: () => { notify({ kind: 'success', title: t('revision.saved') }); onOpenChange(false); },
      onError: (e: Error) => setError(e.message) };
    if (card) update.mutate({ id: card.id, front, back }, done);
    else create.mutate({ front, back, subject_id: subject || null, language: ['ta', 'te'].includes(i18n.language) ? i18n.language : 'en' }, done);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={card ? t('revision.edit') : t('revision.write_own')}
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>{t('revision.cancel')}</Button>
        <Button onClick={save} loading={busy} disabled={front.trim().length < 3 || !back.trim()}>{t('revision.save')}</Button>
      </>}>
      <div className="space-y-3">
        <Field label={t('revision.front')}>{(p) => <Input {...p} value={front} maxLength={1000} onChange={(e) => setFront(e.target.value)} />}</Field>
        <Field label={t('revision.back')}>{(p) => <Textarea {...p} rows={4} value={back} maxLength={3000} onChange={(e) => setBack(e.target.value)} />}</Field>
        {!card && !subjectId && (
          <Field label={t('revision.subject')}>{(p) => (
            <Select {...p} value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">{t('revision.no_subject')}</option>
              {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}</Field>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}

export function MadeSummary({ made }: { made: RevisionMade['made'] }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2" role="status">
      <Alert tone={made.new ? 'success' : 'primary'}>{made.new ? t('revision.made', { count: made.new }) : t('revision.made_none_new')}</Alert>
      {made.grounding === 'general' && <Alert tone="warning">{t('revision.general_warning')}</Alert>}
    </div>
  );
}

/** "Make cards": subject → unit → topic, level (Easy definitions … Advanced proofs), number, language. */
export function MakeCards({ subjectId: fixedSubject, topicId: initialTopic, compact }: {
  subjectId?: string; topicId?: string; compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const subjects = useSubjects();
  const [subjectId, setSubjectId] = useState(fixedSubject ?? '');
  const detail = useSubject(subjectId);
  const [unitId, setUnitId] = useState('');
  const [topicId, setTopicId] = useState(initialTopic ?? '');
  const [level, setLevel] = useState<PracticeLevel>('moderate');
  const [count, setCount] = useState(10);
  const [language, setLanguage] = useState(['ta', 'te'].includes(i18n.language) ? i18n.language : 'en');
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<RevisionMade['made'] | null>(null);
  const { generate } = useRevisionActions();
  const [current, chooseHere] = useHubSubject('revision');
  const chosen = useRef(false);
  useEffect(() => { if (!chosen.current && !fixedSubject && current) setSubjectId((s) => s || current); }, [current, fixedSubject]);
  useEffect(() => {
    if (!initialTopic || !detail.data?.syllabus) return;
    const unit = detail.data.syllabus.units.find((u) => u.topics.some((tp) => tp.id === initialTopic));
    if (unit) { setUnitId(unit.id); setTopicId(initialTopic); }
  }, [initialTopic, detail.data]);
  const units = detail.data?.syllabus?.units ?? [];
  const topics = units.find((u) => u.id === unitId)?.topics ?? [];
  const make = () => {
    setError(null);
    setMade(null);
    generate.mutate({ subject_id: subjectId || null, unit_id: topicId ? null : unitId || null, topic_id: topicId || null, level, count, language }, {
      onSuccess: (data) => setMade(data.made),
      onError: (err) => {
        setError((err as Error).message);
        if (!(err instanceof ApiException) || err.status >= 500) notify({ kind: 'error', title: (err as Error).message });
      },
    });
  };
  return (
    <Card>
      {!compact && <CardHeader title={t('revision.make_title')} />}
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {!fixedSubject && (
            <Field label={t('revision.subject')}>{(p) => (
              <Select {...p} value={subjectId} onChange={(e) => { chosen.current = true; if (!fixedSubject) chooseHere(e.target.value); setSubjectId(e.target.value); setUnitId(''); setTopicId(''); }}>
                <option value="">{t('revision.choose_subject')}</option>
                {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}</Field>
          )}
          <Field label={t('revision.unit')}>{(p) => (
            <Select {...p} value={unitId} disabled={!subjectId || units.length === 0} onChange={(e) => { setUnitId(e.target.value); setTopicId(''); }}>
              <option value="">{t('revision.whole_subject')}</option>
              {units.map((u) => <option key={u.id} value={u.id}>{`${u.number}. ${u.title}`}</option>)}
            </Select>
          )}</Field>
          <Field label={t('revision.topic')}>{(p) => (
            <Select {...p} value={topicId} disabled={!unitId} onChange={(e) => setTopicId(e.target.value)}>
              <option value="">{t('revision.whole_unit')}</option>
              {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.title}</option>)}
            </Select>
          )}</Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('revision.level')}</legend>
          <div className="grid gap-2 sm:grid-cols-4">
            {LEVELS.map((lv) => (
              <label key={lv} className={cn('cursor-pointer rounded-lg border p-2 text-sm',
                level === lv ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border')}>
                <input type="radio" name="revision-level" className="sr-only" checked={level === lv} onChange={() => setLevel(lv)} />
                <span className="block font-medium">{t(`revision.l_${lv}`)}</span>
                <span className="block text-xs text-nexora-text-secondary">{t(`revision.lh_${lv}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('revision.count')}>{(p) => (
            <Select {...p} value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          )}</Field>
          <Field label={t('revision.language')}>{(p) => (
            <Select {...p} value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="en">English</option><option value="ta">தமிழ்</option><option value="te">తెలుగు</option>
            </Select>
          )}</Field>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {made && <MadeSummary made={made} />}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={make} loading={generate.isPending} disabled={!subjectId}>{t('revision.make')}</Button>
          {generate.isPending && <span className="text-sm text-nexora-text-secondary" role="status">{t('revision.making')}</span>}
        </div>
      </CardBody>
    </Card>
  );
}
