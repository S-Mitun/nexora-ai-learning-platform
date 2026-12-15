/** "New test": subject → unit → topic, level (or "Right for me"), number, types, optional time limit, language. */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, CardBody, CardHeader, Field, Select } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { ApiException } from '../../lib/api';
import { cn } from '../../lib/cn';
import type { PracticeLevel, QuestionType } from '../../types';
import { useSubject, useSubjects } from '../subjects/hooks';
import { useHubSubject } from '../subjects/hubSubject';
import { usePracticeActions } from './hooks';

const LEVELS: PracticeLevel[] = ['easy', 'moderate', 'difficult', 'advanced'];
export const TYPES: QuestionType[] = ['single', 'multi', 'true_false', 'fill_blank', 'matching', 'ordering', 'numerical', 'short', 'long'];
const COUNTS = [5, 8, 10, 15];
const LIMITS = [0, 5, 10, 15, 30, 60];

export function NewTest({ subjectId: fixedSubject, initialSubject, unitId: initialUnit, topicId: initialTopic, compact }: {
  /** a fixed subject (subject workspace) hides the subject choice; initialSubject only pre-selects it */
  subjectId?: string; initialSubject?: string; unitId?: string; topicId?: string; compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const subjects = useSubjects();
  const [subjectId, setSubjectId] = useState(fixedSubject ?? initialSubject ?? '');
  const detail = useSubject(subjectId);
  const [unitId, setUnitId] = useState(initialUnit ?? '');
  const [topicId, setTopicId] = useState(initialTopic ?? '');
  const [level, setLevel] = useState<PracticeLevel | 'auto'>('auto');
  const [count, setCount] = useState(8);
  const [types, setTypes] = useState<QuestionType[]>([]);
  const [limit, setLimit] = useState(0);
  const [language, setLanguage] = useState(['ta', 'te'].includes(i18n.language) ? i18n.language : 'en');
  const { create } = usePracticeActions();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (fixedSubject) setSubjectId(fixedSubject); }, [fixedSubject]);
  // Nothing given: start with this hub's subject, unless they already chose one.
  const [current, chooseHere] = useHubSubject('practice');
  const chosen = useRef(false);
  useEffect(() => {
    if (!chosen.current && !fixedSubject && !initialSubject && current) setSubjectId((s) => s || current);
  }, [current, fixedSubject, initialSubject]);
  useEffect(() => { // a topic given from outside (e.g. "Practise this topic") picks its unit
    if (!initialTopic || !detail.data?.syllabus) return;
    const unit = detail.data.syllabus.units.find((u) => u.topics.some((tp) => tp.id === initialTopic));
    if (unit) { setUnitId(unit.id); setTopicId(initialTopic); }
  }, [initialTopic, detail.data]);
  const units = detail.data?.syllabus?.units ?? [];
  const topics = units.find((u) => u.id === unitId)?.topics ?? [];
  const toggle = (type: QuestionType) => setTypes((ts) => (ts.includes(type) ? ts.filter((x) => x !== type) : [...ts, type]));

  const make = () => {
    setError(null);
    create.mutate({
      subject_id: subjectId || null, unit_id: topicId ? null : unitId || null, topic_id: topicId || null, level, count, types,
      time_limit_min: limit || null, language,
    }, {
      onSuccess: (data) => navigate(`/practice/${data.set.id}`, { state: { made: data.made } }),
      onError: (err) => {
        const message = (err as Error).message;
        setError(message);
        if (!(err instanceof ApiException) || err.status >= 500) notify({ kind: 'error', title: message });
      },
    });
  };

  return (
    <Card>
      {!compact && <CardHeader title={t('practice.new_title')} />}
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {!fixedSubject && (
            <Field label={t('practice.subject')}>{(p) => (
              <Select {...p} value={subjectId} onChange={(e) => { chosen.current = true; if (!fixedSubject) chooseHere(e.target.value); setSubjectId(e.target.value); setUnitId(''); setTopicId(''); }}>
                <option value="">{t('practice.choose_subject')}</option>
                {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}</Field>
          )}
          <Field label={t('practice.unit')}>{(p) => (
            <Select {...p} value={unitId} disabled={!subjectId || units.length === 0}
              onChange={(e) => { setUnitId(e.target.value); setTopicId(''); }}>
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
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('practice.level')}</legend>
          <div className="grid gap-2 sm:grid-cols-5">
            {(['auto', ...LEVELS] as const).map((lv) => (
              <label key={lv} className={cn('cursor-pointer rounded-lg border p-2 text-sm',
                level === lv ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border')}>
                <input type="radio" name="practice-level" className="sr-only" checked={level === lv} onChange={() => setLevel(lv)} />
                <span className="block font-medium">{lv === 'auto' ? t('practice.level_auto') : t(`practice.l_${lv}`)}</span>
                <span className="block text-xs text-nexora-text-secondary">{lv === 'auto' ? t('practice.level_auto_hint') : t(`practice.lh_${lv}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('practice.types')}</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={types.length === 0} onClick={() => setTypes([])}
              className={cn('rounded-full border px-3 py-1 text-xs', types.length === 0 ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border')}>
              {t('practice.types_mixed')}
            </button>
            {TYPES.map((type) => (
              <button key={type} type="button" aria-pressed={types.includes(type)} onClick={() => toggle(type)}
                className={cn('rounded-full border px-3 py-1 text-xs', types.includes(type) ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border')}>
                {t(`practice.t_${type}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('practice.count')}>{(p) => (
            <Select {...p} value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          )}</Field>
          <Field label={t('practice.time_limit')}>{(p) => (
            <Select {...p} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {LIMITS.map((n) => <option key={n} value={n}>{n ? t('practice.minutes', { n }) : t('practice.no_limit')}</option>)}
            </Select>
          )}</Field>
          <Field label={t('practice.language')}>{(p) => (
            <Select {...p} value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="en">English</option><option value="ta">தமிழ்</option><option value="te">తెలుగు</option>
            </Select>
          )}</Field>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={make} loading={create.isPending} disabled={!subjectId}>{t('practice.make')}</Button>
          {create.isPending && <span className="text-sm text-nexora-text-secondary" role="status">{t('practice.making')}</span>}
        </div>
      </CardBody>
    </Card>
  );
}
