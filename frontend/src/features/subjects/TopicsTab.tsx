/** Subject workspace, Topics: every topic of the active syllabus in one list. Find one by name, unit or status, open
 *  its topic page, or change its status. (The Syllabus tab keeps the unit tree, versions and editing.) */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ListChecks, Search } from 'lucide-react';
import type { SubjectDetail, TopicStatus } from '../../types';
import { Card, CardBody, CardHeader, EmptyState, Field, Input, Select } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useTopicProgress } from './hooks';

const STATUSES: TopicStatus[] = ['not_started', 'in_progress', 'completed'];
/** The same letters typed in any case or accent form match ("Fourier" finds "fourier series"). */
const plain = (s: string) => s.normalize('NFKC').toLowerCase();

export function TopicsTab({ detail }: { detail: SubjectDetail }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const progress = useTopicProgress(detail.subject.id);
  const [find, setFind] = useState('');
  const [unit, setUnit] = useState('');
  const [status, setStatus] = useState('');
  const units = useMemo(() => detail.syllabus?.units ?? [], [detail.syllabus]);
  const all = useMemo(() => units.flatMap((u) => u.topics.map((topic) => ({ unit: u, topic }))), [units]);
  const wanted = plain(find.trim());
  const shown = all.filter(({ unit: u, topic }) => (!unit || u.id === unit) && (!status || topic.status === status)
    && (!wanted || plain([topic.title, ...topic.subtopics.map((s) => s.title)].join(' ')).includes(wanted)));

  if (!all.length) {
    return (
      <Card><EmptyState icon={<ListChecks className="w-6 h-6" aria-hidden />} title={t('subjects.no_syllabus')}
                        description={t('subject.no_syllabus_hint')} /></Card>
    );
  }
  return (
    <Card>
      <CardHeader icon={<ListChecks className="w-5 h-5" aria-hidden />} title={t('topicsTab.title')} />
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('topicsTab.find')}>{(p) => (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 w-4 h-4 text-nexora-text-secondary" aria-hidden />
              <Input {...p} type="search" className="pl-9" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
          )}</Field>
          <Field label={t('syllabus.unit')}>{(p) => (
            <Select {...p} value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">{t('topicsTab.all_units')}</option>
              {units.map((u) => <option key={u.id} value={u.id}>{`${u.number}: ${u.title}`}</option>)}
            </Select>
          )}</Field>
          <Field label={t('topicsTab.status')}>{(p) => (
            <Select {...p} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">{t('topicsTab.any_status')}</option>
              {STATUSES.map((s) => <option key={s} value={s}>{t(`syllabus.status_${s}`)}</option>)}
            </Select>
          )}</Field>
        </div>
        <p className="text-xs text-nexora-text-secondary" role="status">
          {t('topicsTab.shown', { shown: shown.length, total: all.length })}
        </p>
        {shown.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('topicsTab.none')}</p> : (
          <ul className="divide-y divide-nexora-border">
            {shown.map(({ unit: u, topic }) => (
              <li key={topic.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <Link to={`/subjects/${detail.subject.id}/topics/${topic.id}`}
                        className="text-sm font-medium text-nexora-text-main hover:text-nexora-primary hover:underline">{topic.title}</Link>
                  <p className="text-xs text-nexora-text-secondary">
                    {[`${t('syllabus.unit')} ${u.number}`, ...topic.subtopics.map((s) => s.title)].join(' · ')}
                  </p>
                </div>
                <Select aria-label={t('topicsTab.change', { topic: topic.title })} className="w-40 shrink-0" value={topic.status}
                        onChange={(e) => progress.mutate({ topicId: topic.id, status: e.target.value as TopicStatus }, {
                          onError: (err) => notify({ kind: 'error', title: t('subject.save_failed'), description: (err as Error).message }),
                        })}>
                  {STATUSES.map((s) => <option key={s} value={s}>{t(`syllabus.status_${s}`)}</option>)}
                </Select>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
