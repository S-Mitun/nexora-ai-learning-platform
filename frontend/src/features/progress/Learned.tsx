/** Progress, what you learned: topics finished, mastery in words, gaps and trends, for the course or one subject.
 * Every number says what it is based on; a share of too few answers is not shown. Also the subject workspace's tab. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, FlaskConical, Layers, ListChecks, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { Badge, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Select, Skeleton } from '../../components/ui/primitives';
import { Tooltip } from '../../components/ui/overlays';
import { cn } from '../../lib/cn';
import { useSubjects } from '../subjects/hooks';
import { LevelBadge } from '../practice/QuestionView';
import { Meter, percent, TrendChart, useDay, WORD_COLOR, WordBar } from './charts';
import { PERIODS, useProgress } from './hooks';
import type { Gap, ProgressOverview, Series, SubjectProgressRow, TopicMastery, TopicProgress } from './types';

/** The mastery word with what it rests on: "Confident · based on 8 answers". */
export function MasteryTag({ m }: { m: TopicMastery | null }) {
  const { t } = useTranslation();
  if (!m) return <span className="text-xs text-nexora-text-secondary">{t('learned.w_none')}</span>;
  const few = m.word === 'few';
  return (
    <Tooltip content={few ? t('learned.few_hint', { count: m.needed }) : t('learned.score_hint', { pct: percent(m.score), cards: m.cards })}>
      <span tabIndex={0} className="inline-flex flex-wrap items-center gap-1.5 text-xs">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: WORD_COLOR[m.word] }} aria-hidden />
        <span className="font-medium text-nexora-text-main">{t(`learned.w_${m.word}`)}</span>
        <span className="text-nexora-text-secondary">{t('learned.based_on', { count: m.answers })}</span>
      </span>
    </Tooltip>
  );
}

function Stat({ label, value, of, hint }: { label: string; value: number; of: number; hint: string }) {
  const { t } = useTranslation();
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-nexora-text-secondary">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-nexora-text-main">
        {value} <span className="text-sm font-normal text-nexora-text-secondary">{t('learned.of_topics', { count: of })}</span>
      </p>
      <div className="mt-2"><Meter value={value} max={of} label={`${label}: ${value} / ${of}`} /></div>
      <p className="mt-2 text-xs text-nexora-text-secondary">{hint}</p>
    </Card>
  );
}

function Coverage({ rows }: { rows: SubjectProgressRow[] }) {
  const { t } = useTranslation();
  const sum = (f: (s: SubjectProgressRow) => number) => rows.reduce((a, s) => a + f(s), 0);
  const topics = sum((s) => s.topics);
  if (!topics) return <Card><EmptyState title={t('learned.no_topics')} description={t('learned.no_topics_text')} action={<Link to="/subjects?tab=syllabus#import" className={buttonClass()}>{t('subjects.import_syllabus')}</Link>} /></Card>;
  return (
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label={t('learned.coverage')}>
      <Stat label={t('learned.finished')} value={sum((s) => s.completed)} of={topics} hint={t('learned.finished_hint')} />
      <Stat label={t('learned.with_files')} value={sum((s) => s.with_files)} of={topics} hint={t('learned.with_files_hint')} />
      <Stat label={t('learned.practised')} value={sum((s) => s.practised)} of={topics} hint={t('learned.practised_hint', { count: sum((s) => s.answers) })} />
      <Stat label={t('learned.known')} value={sum((s) => s.mastery.confident + s.mastery.mastered)} of={topics} hint={t('learned.known_hint')} />
    </section>
  );
}

function Subjects({ rows }: { rows: SubjectProgressRow[] }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader icon={<Layers className="h-5 w-5" aria-hidden />} title={t('learned.by_subject')} />
      <CardBody>
        <ul className="divide-y divide-nexora-border">
          {rows.map((s) => (
            <li key={s.subject_id} className="space-y-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link to={`/subjects/${s.subject_id}?tab=progress`} className="font-medium text-nexora-text-main hover:text-nexora-primary">{s.name}</Link>
                <span className="text-xs text-nexora-text-secondary">
                  {s.has_syllabus ? `${t('subjects.completed_of', { done: s.completed, total: s.topics })} · ${t('learned.based_on', { count: s.answers })}` : t('subjects.no_syllabus')}
                </span>
              </div>
              {s.topics > 0 && <WordBar counts={s.mastery} compact />}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function GapRow({ gap }: { gap: Gap }) {
  const { t } = useTranslation();
  const practise = gap.kind !== 'fading';
  return (
    <li className="flex flex-wrap items-center gap-3 py-3 text-sm first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-60">
        <Link to={`/subjects/${gap.subject_id}/topics/${gap.topic_id}`} className="font-medium text-nexora-text-main hover:text-nexora-primary">{gap.title}</Link>
        <p className="text-xs text-nexora-text-secondary">
          {gap.subject} · {t(`learned.gap_${gap.kind}`, { right: gap.right, count: gap.answers, pct: percent(gap.recall), cards: gap.cards })}
        </p>
      </div>
      <Link to={practise ? `/practice?subject=${gap.subject_id}&topic=${gap.topic_id}` : '/revision'} className={buttonClass('secondary', 'sm')}>
        {t(practise ? 'learned.practise' : 'learned.revise')}
      </Link>
    </li>
  );
}

const CHANGE_ICON = { better: TrendingUp, lower: TrendingDown, same: Minus, unknown: null } as const;

/** This period in one line, then the comparison in words. "Better" and "lower" only when it is more than chance. */
function Compared({ s, minimum, unit }: { s: Series; minimum: number; unit: 'answers' | 'reviews' | 'checks' }) {
  const { t } = useTranslation();
  const Icon = CHANGE_ICON[s.change];
  return (
    <div>
      <p className="text-2xl font-semibold text-nexora-text-main">{s.now.share === null ? '-' : percent(s.now.share)}</p>
      <p className="text-xs text-nexora-text-secondary">{t(`learned.n_${unit}`, { count: s.now.count })}</p>
      <p className={cn('mt-1 inline-flex items-center gap-1 text-xs', s.change === 'better' ? 'text-nexora-success' : s.change === 'lower' ? 'text-nexora-danger' : 'text-nexora-text-secondary')}>
        {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
        {t(`learned.change_${s.change}`, { before: percent(s.before.share), count: s.change === 'unknown' ? minimum : s.before.count })}
      </p>
    </div>
  );
}

function Trends({ data }: { data: ProgressOverview }) {
  const { t } = useTranslation();
  const { practice, revision, labs, minimum } = data;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader icon={<ListChecks className="h-5 w-5" aria-hidden />} title={t('learned.practice')} description={t('learned.practice_text')} />
        <CardBody className="space-y-3">
          {practice.now.count + practice.before.count === 0 ? <p className="text-sm text-nexora-text-secondary">{t('learned.no_practice')}</p> : (
            <>
              <Compared s={practice} minimum={minimum.compare} unit="answers" />
              <TrendChart now={practice.points_now} before={practice.points_before} label={t('learned.practice')} needed={minimum.share} />
              <ul className="space-y-2 text-sm" aria-label={t('learned.by_level')}>
                {practice.by_level.map((l) => (
                  <li key={l.level} className="grid grid-cols-[7rem_1fr_auto] items-center gap-2">
                    <LevelBadge level={l.level} />
                    <Meter value={l.share ?? 0} max={1} label={`${t(`practice.l_${l.level}`)}: ${percent(l.share)}`} />
                    <span className="text-xs text-nexora-text-secondary">
                      {l.share === null ? t('learned.too_few', { count: l.count }) : t('learned.share_of', { pct: percent(l.share), count: l.count })}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<Layers className="h-5 w-5" aria-hidden />} title={t('learned.revision')} description={t('learned.revision_text')} />
        <CardBody className="space-y-3">
          {revision.reviews.now + revision.reviews.before === 0 ? <p className="text-sm text-nexora-text-secondary">{t('learned.no_revision')}</p> : (
            <>
              <Compared s={revision} minimum={minimum.compare} unit="reviews" />
              <TrendChart now={revision.points_now} before={revision.points_before} label={t('learned.revision')} needed={minimum.share} />
              <p className="text-xs text-nexora-text-secondary">{t('learned.all_reviews', { now: revision.reviews.now, before: revision.reviews.before, cards: revision.cards })}</p>
            </>
          )}
        </CardBody>
      </Card>
      {labs && labs.done.now + labs.done.before > 0 && (
        <Card>
          <CardHeader icon={<FlaskConical className="h-5 w-5" aria-hidden />} title={t('learned.labs')} description={t('learned.labs_text')} />
          <CardBody className="space-y-3">
            <Compared s={labs} minimum={minimum.compare} unit="checks" />
            <TrendChart now={labs.points_now} before={labs.points_before} label={t('learned.labs')} needed={minimum.share} />
            <p className="text-xs text-nexora-text-secondary">
              {t('learned.labs_kinds', { experiments: labs.by_kind.experiment, questions: labs.by_kind.question, code: labs.by_kind.code })}
            </p>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function TopicLine({ topic, subjectId }: { topic: TopicProgress; subjectId: string }) {
  const { t } = useTranslation();
  const tone = topic.status === 'completed' ? 'success' : topic.status === 'in_progress' ? 'primary' : 'neutral';
  return (
    <tr className="align-top">
      <td className="py-2 pr-3"><Link to={`/subjects/${subjectId}/topics/${topic.id}`} className="font-medium text-nexora-text-main hover:text-nexora-primary">{topic.title}</Link></td>
      <td className="py-2 pr-3"><Badge tone={tone}>{t(`learned.s_${topic.status}`)}</Badge></td>
      <td className="py-2 pr-3"><MasteryTag m={topic.mastery} /></td>
      <td className="py-2 text-xs text-nexora-text-secondary">
        {[t('learned.files_n', { count: topic.files }), t('learned.cards_n', { count: topic.cards }), topic.recall !== null ? t('learned.recall_n', { pct: percent(topic.recall) }) : null].filter(Boolean).join(' · ')}
      </td>
    </tr>
  );
}

function Units({ row }: { row: SubjectProgressRow }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader title={t('learned.by_topic')} description={t('learned.by_topic_text')} />
      <CardBody className="space-y-5">
        {row.units?.map((u) => (
          <section key={u.id}>
            <h3 className="text-sm font-semibold text-nexora-text-main">{u.number ? `${u.number}. ` : ''}{u.title}</h3>
            <p className="text-xs text-nexora-text-secondary">
              {t('subjects.completed_of', { done: u.topics.filter((x) => x.status === 'completed').length, total: u.topics.length })}
            </p>
            <div className="overflow-x-auto">
              <table className="mt-2 w-full min-w-[34rem] text-left text-sm">
                <thead><tr className="text-xs text-nexora-text-secondary">
                  {['topic', 'your_mark', 'mastery', 'has'].map((k) => <th key={k} scope="col" className="py-1 pr-3 font-medium">{t(`learned.col_${k}`)}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-nexora-border">{u.topics.map((x) => <TopicLine key={x.id} topic={x} subjectId={row.subject_id} />)}</tbody>
              </table>
            </div>
          </section>
        ))}
      </CardBody>
    </Card>
  );
}

export function Learned({ subjectId }: { subjectId?: string }) {
  const { t } = useTranslation();
  const day = useDay();
  const subjects = useSubjects();
  const [days, setDays] = useState<number>(28);
  const [picked, setPicked] = useState('');
  const subject = subjectId ?? (picked || undefined);
  const progress = useProgress(days, subject);
  const data = progress.data;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <Field label={t('learned.period')} hint={data ? t('learned.compared_with', { from: day(data.period.before_from), to: day(data.period.before_to) }) : undefined}>
          {(p) => (
            <Select {...p} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {PERIODS.map((d) => <option key={d} value={d}>{t('learned.weeks', { count: d / 7 })}</option>)}
            </Select>
          )}
        </Field>
        {!subjectId && (
          <Field label={t('progress.filter_subject')}>
            {(p) => (
              <Select {...p} value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">{t('progress.all_subjects')}</option>
                {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}
          </Field>
        )}
      </div>
      {progress.isLoading && <Skeleton className="h-72" />}
      {progress.isError && <ErrorState error={progress.error} onRetry={() => void progress.refetch()} />}
      {data?.subjects && (
        <div className={cn('space-y-4 transition-opacity', progress.isPlaceholderData && 'opacity-60')} aria-busy={progress.isPlaceholderData}>
          <Coverage rows={data.subjects} />
          {!subject && data.subjects.length > 0 && <Subjects rows={data.subjects} />}
          {subject && data.subjects.map((s) => s.topics > 0 && (
            <Card key={s.subject_id}><CardHeader title={t('learned.mastery')} description={t('learned.based_on', { count: s.answers })} /><CardBody><WordBar counts={s.mastery} /></CardBody></Card>
          ))}
          <Card>
            <CardHeader icon={<AlertTriangle className="h-5 w-5" aria-hidden />} title={t('learned.gaps')} />
            <CardBody>
              {data.gaps.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('learned.no_gaps')}</p>
                : <ul className="divide-y divide-nexora-border">{data.gaps.map((g) => <GapRow key={g.topic_id} gap={g} />)}</ul>}
            </CardBody>
          </Card>
          <Trends data={data} />
          {data.subjects.map((s) => s.units && s.topics > 0 && <Units key={s.subject_id} row={s} />)}
          <details className="rounded-xl border border-nexora-border bg-white p-4 text-sm">
            <summary className="cursor-pointer font-medium text-nexora-primary">{t('learned.how')}</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-nexora-text-secondary">
              <li>{t('learned.how_1', { count: data.minimum.answers })}</li>
              <li>{t('learned.how_2')}</li>
              <li>{t('learned.how_3')}</li>
              <li>{t('learned.how_4')}</li>
              <li>{t(data.mastery_trained ? 'learned.how_trained' : 'learned.how_published')}</li>
            </ul>
          </details>
        </div>
      )}
    </div>
  );
}
