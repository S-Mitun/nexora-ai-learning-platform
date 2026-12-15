/** Gap Map (/gaps). Section 1: every syllabus topic of a subject with the one reason it is weak, what that rests on, and
 *  one next step. Nothing here comes from an AI: each reason is worked out from counted answers, cards and files.
 *  Section 2: the files that cover each topic, and a doubt on it asked in the tutor, from the student's notes. */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CheckCircle2, CircleAlert, CircleHelp, Clock3, FileX2, Hourglass, LifeBuoy, ListChecks, MessageCircleQuestion, ShieldCheck, TrendingUp } from 'lucide-react';
import { buttonClass, Card, CardBody, EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { HubFrame } from '../../app/shell/HubFrame';
import { useCoverage } from '../materials/hooks';
import { fileLink } from '../materials/links';
import { KindIcon } from '../materials/parts';
import type { TopicCoverage } from '../../types';
import { useGapMap } from './hooks';
import { nextLabel, nextLink } from './next';
import { REASONS, type Counted, type GapMap, type GapTopic, type Reason } from './types';

type T = (key: string, opts?: Record<string, unknown>) => string;

/** Colour never stands alone: every reason also has its own icon and its name. */
const LOOK: Record<Reason, { icon: ReactNode; tone: string; edge: string }> = {
  wrong: { icon: <CircleAlert className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-danger-bg text-nexora-danger', edge: 'border-l-nexora-danger' },
  needs_help: { icon: <LifeBuoy className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-warning-bg text-nexora-warning', edge: 'border-l-nexora-warning' },
  checking: { icon: <Hourglass className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-surface-highlight text-nexora-primary-hover', edge: 'border-l-nexora-primary' },
  fading: { icon: <Clock3 className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-warning-bg text-nexora-warning', edge: 'border-l-nexora-warning' },
  not_practised: { icon: <ListChecks className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-surface-highlight text-nexora-primary-hover', edge: 'border-l-nexora-primary' },
  few: { icon: <CircleHelp className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-surface-secondary text-nexora-text-secondary', edge: 'border-l-nexora-border' },
  no_notes: { icon: <FileX2 className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-surface-secondary text-nexora-text-secondary', edge: 'border-l-nexora-border' },
  going: { icon: <TrendingUp className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-surface-highlight text-nexora-primary-hover', edge: 'border-l-nexora-primary' },
  fixed: { icon: <CheckCircle2 className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-success-bg text-nexora-success', edge: 'border-l-nexora-success' },
  solid: { icon: <ShieldCheck className="h-4 w-4" aria-hidden />, tone: 'bg-nexora-success-bg text-nexora-success', edge: 'border-l-nexora-success' },
};

/** What the reason rests on, in one plain sentence with the real numbers. */
export function factsText(topic: GapTopic, t: T, lang: string): string {
  const f = topic.facts;
  const day = topic.check_from ? new Date(topic.check_from).toLocaleDateString(lang, { day: 'numeric', month: 'short' }) : '';
  const counted = t('gaps.right_of', { right: f.right ?? 0, answers: f.answers ?? 0 });
  switch (topic.reason) {
    case 'wrong': return [f.mistake && t(`gaps.mistake_${f.mistake}`, { defaultValue: '' }), f.sure_wrong && t('gaps.sure_wrong'), counted].filter(Boolean).join(' · ');
    case 'needs_help': return t('gaps.f_needs_help', { hright: topic.helped.right ?? 0, hanswers: topic.helped.answers ?? 0, right: topic.alone.right ?? 0, answers: topic.alone.answers ?? 0 });
    case 'checking': return topic.check_from && new Date(topic.check_from) <= new Date() ? t('gaps.f_check_now') : t('gaps.f_checking', { date: day });
    case 'fading': return t('gaps.f_fading', { count: f.cards ?? 0 });
    case 'not_practised': return t('gaps.f_not_practised', { count: f.files ?? 0 });
    case 'few': return `${counted} · ${t('gaps.f_needed', { count: f.needed ?? 0 })}`;
    case 'no_notes': return t('gaps.f_no_notes');
    default: return counted;
  }
}

function ReasonTag({ reason }: { reason: Reason }) {
  const { t } = useTranslation();
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', LOOK[reason].tone)}>{LOOK[reason].icon}{t(`gaps.r_${reason}`)}</span>;
}

function TopicCard({ topic, subjectId }: { topic: GapTopic; subjectId: string }) {
  const { t, i18n } = useTranslation();
  return (
    <li className={cn('flex flex-col gap-2 rounded-xl border border-l-4 border-nexora-border bg-white p-3', LOOK[topic.reason].edge)} data-reason={topic.reason}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Link to={`/subjects/${subjectId}/topics/${topic.id}`} className="min-w-0 flex-1 break-words text-sm font-medium text-nexora-text-main hover:text-nexora-primary hover:underline">{topic.title}</Link>
        <ReasonTag reason={topic.reason} />
      </div>
      <p className="text-xs text-nexora-text-secondary">{factsText(topic, t, i18n.language)}</p>
      {topic.next !== 'none' && (
        <Link to={nextLink(topic, subjectId)} aria-label={`${t(`gaps.n_${nextLabel(topic)}`)}: ${topic.title}`}
              className="mt-auto inline-flex items-center gap-1 self-start text-xs font-medium text-nexora-primary hover:underline">
          {t(`gaps.n_${nextLabel(topic)}`)} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      )}
    </li>
  );
}

/** The one topic to fix first. */
export function NextTopic({ map, compact }: { map: GapMap; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const topic = map.units.flatMap((u) => u.topics).find((x) => x.id === map.next);
  if (!topic) return compact ? null : <Card><CardBody><p className="text-sm text-nexora-text-secondary">{t('gaps.none_next')}</p></CardBody></Card>;
  const body = (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wide text-nexora-primary">{t('gaps.next_title')}</p>
        <p className={cn('break-words font-semibold text-nexora-text-main', compact ? 'text-base' : 'text-xl')}>{topic.title}</p>
        <p className="flex flex-wrap items-center gap-2 text-sm text-nexora-text-secondary"><ReasonTag reason={topic.reason} />{factsText(topic, t, i18n.language)}</p>
      </div>
      <Link to={nextLink(topic, map.subject.id)} className={buttonClass('primary', compact ? 'md' : 'lg')}>
        {t(`gaps.n_${nextLabel(topic)}`)} <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </div>
  );
  return compact ? body : <Card className="border-nexora-primary/40" data-testid="gap-next"><CardBody className="pt-5">{body}</CardBody></Card>;
}

function ScoreBar({ label, c }: { label: string; c: Counted }) {
  const { t } = useTranslation();
  const answers = c.answers ?? 0;
  const right = c.right ?? 0;
  return (
    <div className="min-w-0 flex-1 basis-48">
      <p className="flex items-baseline justify-between gap-2 text-sm"><span className="font-medium text-nexora-text-main">{label}</span>
        <span className="text-nexora-text-secondary">{answers ? t('gaps.right_of', { right, answers }) : t('gaps.no_answers')}</span></p>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-nexora-surface-secondary" aria-hidden>
        <div className="h-full rounded-full bg-nexora-primary" style={{ width: answers ? `${(100 * right) / answers}%` : 0 }} />
      </div>
    </div>
  );
}

function Map({ map }: { map: GapMap }) {
  const { t } = useTranslation();
  const [only, setOnly] = useState<Reason | null>(null);
  const present = REASONS.filter((r) => map.counts[r]);
  return (
    <div className="space-y-6">
      <NextTopic map={map} />
      <Card><CardBody className="space-y-3 pt-5">
        <h2 className="text-sm font-semibold text-nexora-text-main">{t('gaps.alone_title')}</h2>
        <div className="flex flex-wrap gap-6"><ScoreBar label={t('gaps.alone')} c={map.alone} /><ScoreBar label={t('gaps.helped')} c={map.helped} /></div>
        <p className="text-xs text-nexora-text-secondary">{t('gaps.alone_note')}</p>
      </CardBody></Card>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('gaps.filter')}>
        {[null, ...present].map((r) => (
          <button key={r ?? 'all'} type="button" aria-pressed={only === r} onClick={() => setOnly(r)}
                  className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium',
                    only === r ? 'border-nexora-primary bg-nexora-primary text-white' : 'border-nexora-border bg-white text-nexora-text-main hover:bg-nexora-surface-secondary')}>
            {r && LOOK[r].icon}{r ? t(`gaps.r_${r}`) : t('gaps.all')} <span>{r ? map.counts[r] : map.topics}</span>
          </button>
        ))}
      </div>
      {map.units.map((u) => {
        const shown = u.topics.filter((x) => !only || x.reason === only);
        if (!shown.length) return null;
        return (
          <section key={u.id} aria-label={u.title}>
            <h2 className="mb-2 text-sm font-semibold text-nexora-text-main">{t('syllabus.unit')} {u.number}: {u.title}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map((x) => <TopicCard key={x.id} topic={x} subjectId={map.subject.id} />)}</ul>
          </section>
        );
      })}
      <p className="text-xs text-nexora-text-secondary">{t('gaps.how', { answers: map.rules.min_answers, days: map.rules.fix_days })}</p>
    </div>
  );
}

function MapSection({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const gap = useGapMap(subjectId);
  if (gap.error) return <ErrorState error={gap.error} onRetry={() => void gap.refetch()} />;
  if (!gap.data) return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;
  if (!gap.data.topics) return <Card><EmptyState title={t('subjects.no_syllabus')} description={t('gaps.no_syllabus')} action={<Link to="/subjects?tab=syllabus#import" className={buttonClass()}>{t('subjects.import_syllabus')}</Link>} /></Card>;
  return <Map key={subjectId} map={gap.data} />;
}

type Covered = TopicCoverage['topics'][number];

/** One file on a topic, opened at its page. */
function fileText(m: Covered['materials'][number], t: T): string {
  const title = m.title || t('gaps.untitled');
  const text = m.location_from ? t(m.location_kind === 'slide' ? 'gaps.file_slide' : 'gaps.file_page', { title, page: m.location_from }) : title;
  return m.status === 'verified' ? text : `${text} · ${t(`materials.status_${m.status}`)}`;
}

/** Section 2: which of the student's files cover each topic, and a doubt on the topic asked in the tutor (notes mode). */
function DoubtsSection({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const coverage = useCoverage(subjectId);
  if (coverage.error) return <ErrorState error={coverage.error} onRetry={() => void coverage.refetch()} />;
  if (!coverage.data) return <Skeleton className="h-64" />;
  const units: { number: number; title: string; topics: Covered[] }[] = [];
  for (const tp of coverage.data.topics) {
    const unit = units.find((u) => u.number === tp.unit_number);
    if (unit) unit.topics.push(tp);
    else units.push({ number: tp.unit_number, title: tp.unit_title, topics: [tp] });
  }
  if (!units.length) return <Card><EmptyState title={t('subjects.no_syllabus')} description={t('gaps.no_syllabus')} /></Card>;
  return (
    <div className="space-y-6">
      <p className="text-sm text-nexora-text-secondary">{t('gaps.doubts_line')}</p>
      {units.map((u) => (
        <section key={u.number} aria-label={u.title}>
          <h2 className="mb-2 text-sm font-semibold text-nexora-text-main">{t('syllabus.unit')} {u.number}: {u.title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {u.topics.map((tp) => (
              <li key={tp.topic_id} className="flex flex-col gap-2 rounded-xl border border-nexora-border bg-white p-3">
                <p className="break-words text-sm font-medium text-nexora-text-main">{tp.title}</p>
                {tp.materials.length ? (
                  <ul className="space-y-0.5">
                    {tp.materials.map((m) => (
                      <li key={m.mapping_id}>
                        <Link to={fileLink(m.material_id, m.location_from)} className="inline-flex items-center gap-1.5 text-xs text-nexora-primary hover:underline">
                          <KindIcon kind={m.kind} className="h-3.5 w-3.5" />{fileText(m, t)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-xs text-nexora-text-secondary">{t('gaps.no_file')}</p>}
                <Link to={`/assistant?subject=${subjectId}&topic=${tp.topic_id}&section=2`} aria-label={`${t('gaps.ask_doubt')}: ${tp.title}`}
                      className={buttonClass('secondary', 'sm', 'mt-auto gap-1.5 self-start')}>
                  <MessageCircleQuestion className="h-3.5 w-3.5" aria-hidden />{t('gaps.ask_doubt')}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function GapMapPage() {
  const { t } = useTranslation();
  return (
    <HubFrame hub="gaps" title={t('nav.gaps')} line={t('hubs.gaps')}
              section1={(id) => <MapSection subjectId={id} />} section2={(id) => <DoubtsSection subjectId={id} />} />
  );
}
