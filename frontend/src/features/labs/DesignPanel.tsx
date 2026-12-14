/** Design a lab for a topic: the AI plans from the student's pages, our engine checks and computes. "Nothing fits" is
 *  shown as an answer, never hidden. */
import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Sparkles, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, IconButton, Select, Skeleton } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { LANGUAGES } from '../../i18n';
import type { Level } from './engine/spec';
import { useDesignActions, useSubjectLabs, useTopicLabs } from './hooks';
import type { TopicLabRow } from './types';
import { LevelPicker } from './ui/parts';

function DesignRow({ row, topic }: { row: TopicLabRow; topic?: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { remove } = useDesignActions();
  const [asking, setAsking] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        {row.outcome === 'none' ? <p className="font-medium text-nexora-text-main">{row.title}</p>
          : <Link to={`/labs/topic/${row.id}`} className="font-medium text-nexora-primary hover:underline">{row.title}</Link>}
        {topic && topic !== row.title && <p className="text-xs text-nexora-text-secondary">{topic}</p>}
        {row.outcome === 'none' && <p className="text-sm text-nexora-text-secondary">{t('labs.design.no_fit')} {row.reason}</p>}
      </div>
      <Badge>{t(`labs.level.${row.level}`)}</Badge>
      {row.outcome !== 'none' && <Badge tone={row.outcome === 'model' ? 'primary' : 'neutral'}>{t(`labs.design.${row.outcome}`)}</Badge>}
      <IconButton label={`${t('labs.design.delete')}: ${row.title}`} onClick={() => setAsking(true)}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
      <Dialog open={asking} onOpenChange={setAsking} title={t('labs.design.confirm_delete')} description={row.title}
              footer={<><Button variant="secondary" onClick={() => setAsking(false)}>{t('labs.mine.cancel')}</Button>
                <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(row.id, {
                  onSuccess: () => { setAsking(false); notify({ kind: 'success', title: t('labs.design.deleted') }); },
                  onError: (err) => notify({ kind: 'error', title: t('labs.check.save_failed'), description: (err as Error).message }) })}>{t('labs.design.delete')}</Button></>} />
    </li>
  );
}

/** For a subject (with a topic list), or for one topic in the level and language its page shows (the topic page
 *  has one picker for each). */
export function DesignPanel({ subjectId, topic }: { subjectId: string; topic?: { id: string; title: string; level: Level; language: string } }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { topics, loading } = useSubjectLabs(topic ? '' : subjectId);
  const made = useTopicLabs(topic ? { topic_id: topic.id } : { subject_id: subjectId });
  const { make } = useDesignActions();
  const [chosen, setChosen] = useState('');
  const [picked, setPicked] = useState<Level>('moderate');
  const level = topic?.level ?? picked;
  const [spoken, setSpoken] = useState(i18n.language);
  const language = topic?.language ?? spoken;
  const topicId = topic?.id ?? chosen;
  const answer = make.data?.design;
  const rows = made.data?.designs ?? [];
  const units = [...new Set(topics.map((x) => x.unit))];
  if (!topic && loading) return <Skeleton className="h-40" />;
  if (!topic && topics.length === 0) return null; // no syllabus: the empty state above already says what to do
  return (
    <Card>
      <CardHeader icon={<Sparkles className="h-5 w-5" aria-hidden />} title={t('labs.design.title')} description={t('labs.design.text')} />
      <CardBody className="space-y-4">
        {!topic && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('labs.design.topic')}>{(p) => (
              <Select {...p} value={chosen} onChange={(e) => { setChosen(e.target.value); make.reset(); }}>
                <option value="">{t('labs.design.choose_topic')}</option>
                {units.map((u) => <optgroup key={u} label={u}>{topics.filter((x) => x.unit === u).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</optgroup>)}
              </Select>
            )}</Field>
            <Field label={t('labs.design.language')}>{(p) => (
              <Select {...p} value={spoken} onChange={(e) => setSpoken(e.target.value)}>{LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.native}</option>)}</Select>
            )}</Field>
          </div>
        )}
        {topic ? <p className="text-sm text-nexora-text-secondary">{t('labs.ui.level')}: {t(`labs.level.${level}`)}</p> : <LevelPicker value={level} onChange={setPicked} />}
        <Button icon={<Sparkles className="h-4 w-4" aria-hidden />} loading={make.isPending} disabled={!topicId}
                onClick={() => make.mutate({ topic_id: topicId, level, language }, { onSuccess: ({ design }) => { if (design.outcome !== 'none') navigate(`/labs/topic/${design.id}`); } })}>
          {t(make.isPending ? 'labs.design.making' : 'labs.design.make')}
        </Button>
        {answer?.outcome === 'none' && <Alert title={t('labs.design.no_fit')}>{answer.reason}</Alert>}
        {make.error && <Alert tone="warning">{(make.error as Error).message}</Alert>}
        {rows.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold">{t('labs.design.mine')}</h3>
            <ul className="divide-y divide-nexora-border">{rows.map((r) => <DesignRow key={r.id} row={r} topic={topics.find((x) => x.id === r.topic_id)?.title} />)}</ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
