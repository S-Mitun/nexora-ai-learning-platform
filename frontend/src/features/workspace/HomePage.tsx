/**
 * Home (docs/HUB_SPECIFICATIONS.md #1). Section 1 has two tabs since U2:
 * Today: "What should I do today?", action-oriented and light (no subject catalogue, library or full analytics), with
 * the next syllabus topic and why. My learning: the old My Learning hub (profile, subjects, overviews, academic
 * history), in `?tab=learning`. Section 2: the last doubt asked from the notes.
 */
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bot, CalendarClock, FlaskConical, FolderUp, History, ListTree, NotebookPen, PlayCircle, Sparkles, Target,
} from 'lucide-react';
import { LANGUAGES } from '../../i18n';
import { useMeContext } from '../academics/hooks';
import { NAV_ITEMS } from '../../app/shell/nav';
import { Card, CardBody, CardHeader, ErrorState, Skeleton } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { cn } from '../../lib/cn';
import { ActivityList, relativeTime } from './activity';
import { useHome, useLiveWorkspace } from './hooks';
import { HubFrame } from '../../app/shell/HubFrame';
import { LastDoubt } from '../assistant/doubts';
import { UnfinishedPractice } from '../practice/UnfinishedPractice';
import { DueRevision } from '../revision/DueRevision';
import { HomeNextStep } from '../pathways/HomeNextStep';
import { HomeNext } from '../gaps/HomeNext';
import { LearningOverview } from './LearningOverview';
import { fileLink } from '../materials/links';

function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

const QUICK_ACTIONS: { key: string; hub: string; to?: string; icon: typeof Bot }[] = [
  { key: 'qa_gaps', hub: 'gaps', icon: Target },
  { key: 'qa_lab', hub: 'labs', icon: FlaskConical },
  { key: 'qa_syllabus', hub: 'syllabus', to: '/subjects?tab=syllabus#import', icon: ListTree },
  { key: 'qa_upload', hub: 'files', to: '/files', icon: FolderUp },
  { key: 'qa_ask', hub: 'tutor', icon: Bot },
  { key: 'qa_notes', hub: 'articles', icon: NotebookPen },
];

function QuickActions() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader icon={<Sparkles className="w-5 h-5" aria-hidden />} title={t('home.quick_actions')} />
      <CardBody className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {QUICK_ACTIONS.filter((a) => NAV_ITEMS.find((n) => n.key === a.hub)?.ready).map((a) => {
          const hub = NAV_ITEMS.find((n) => n.key === a.hub)!;
          const Icon = a.icon;
          const body = (
            <>
              <Icon className="w-5 h-5" aria-hidden />
              <span className="text-sm font-medium">{t(`home.${a.key}`)}</span>
            </>
          );
          const cls = 'flex flex-col items-center gap-1.5 rounded-xl border px-3 py-4 text-center transition-colors';
          return hub.ready ? (
            <Link key={a.key} to={a.to ?? hub.path}
                  className={cn(cls, 'border-nexora-border bg-nexora-surface-subtle text-nexora-primary hover:bg-nexora-surface-secondary')}>
              {body}
            </Link>
          ) : (
            <div key={a.key} aria-disabled="true"
                 className={cn(cls, 'border-dashed border-nexora-border bg-white text-nexora-text-secondary')}>
              {body}
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}

/** Section 1. `focus`: the subject Home is showing (its own, in the header). */
function Today({ focus }: { focus: string }) {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'learning' ? 'learning' : 'today';
  const me = useMeContext();
  const home = useHome();

  if (home.isLoading) {
    return <div className="space-y-4"><Skeleton className="h-20" /><Skeleton className="h-32" />
      <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-48 lg:col-span-2" /><Skeleton className="h-48" /></div></div>;
  }
  if (home.isError || !home.data) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;

  const { context, summary, recent_activity: recent, curriculum } = home.data;
  const aiLanguage = LANGUAGES.find((l) => l.value === me.data?.profile.ai_language)?.native ?? 'English';
  const todayCount = summary.daily.find((d) => d.day === istToday())?.events ?? 0;
  const lastOpened = recent.find((e) => e.event_type === 'material.opened' && e.entity_id);
  const resume = recent.find((e) => e.subject_id && e.subject_name);
  const term = context.term && context.term_kind && context.term_kind !== 'none'
    ? `${context.term_kind[0].toUpperCase()}${context.term_kind.slice(1)} ${context.term}` : null;
  // The next step comes from the Pathways engine (22R). This rule, derived from real state (subjects -> syllabus ->
  // topics), is what the card shows while the engine has no signals.
  // The subject the student is focused on comes first; others only when it needs nothing.
  const focusFirst = <T extends { subject_id: string }>(items: T[]) =>
    [...items].sort((a, b) => Number(b.subject_id === focus) - Number(a.subject_id === focus));
  const focused = curriculum.find((c) => c.subject_id === focus);
  const missing = focusFirst(curriculum.filter((c) => !c.has_syllabus));
  const inProgress = curriculum.filter((c) => c.has_syllabus && c.in_progress > 0)
    .sort((a, b) => b.in_progress - a.in_progress)[0];
  const remaining = curriculum.filter((c) => c.has_syllabus && c.completed < c.topics)
    .sort((a, b) => (a.completed / Math.max(1, a.topics)) - (b.completed / Math.max(1, b.topics)))[0];
  const focusedIncomplete = focused && focused.has_syllabus && focused.completed < focused.topics ? focused : null;
  const next = curriculum.length === 0
    ? { title: t('home.next_subjects'), why: t('home.next_subjects_why'), to: '/subjects' }
    : focusedIncomplete
      ? { title: t('home.next_study', { subject: focusedIncomplete.name }),
          why: t('home.next_focus_why', { done: focusedIncomplete.completed, total: focusedIncomplete.topics }),
          to: `/subjects/${focusedIncomplete.subject_id}` }
    : missing.length > 0
      ? { title: t('home.next_syllabus_for', { subject: missing[0].name }),
          why: t('home.next_syllabus_why_count', { count: missing.length }), to: '/subjects?tab=syllabus#import' }
      : inProgress
        ? { title: t('home.next_finish', { subject: inProgress.name }),
            why: t('home.next_finish_why', { count: inProgress.in_progress }), to: `/subjects/${inProgress.subject_id}` }
        : remaining
          ? { title: t('home.next_study', { subject: remaining.name }),
              why: t('home.next_study_why', { done: remaining.completed, total: remaining.topics }), to: `/subjects/${remaining.subject_id}` }
          : { title: t('home.next_done'), why: t('home.next_done_why'), to: '/progress' };

  const setTab = (v: string) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (v === 'today') next.delete('tab'); else next.set('tab', v);
    return next;
  });

  return (
    <>
      <p className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-nexora-text-secondary">
        <span className="font-medium text-nexora-text-main">{context.title}</span>
        {term && !context.title.includes(term) && <><span aria-hidden>·</span><span>{term}</span></>}
        <span aria-hidden>·</span><span>{t('home.answers_in', { language: aiLanguage })}</span>
      </p>

      <Tabs value={tab} onValueChange={setTab}>
      <TabsList label={t('nav.home')}>
        <TabsTrigger value="today">{t('home.tab_today')}</TabsTrigger>
        <TabsTrigger value="learning">{t('home.tab_learning')}</TabsTrigger>
      </TabsList>
      <TabsContent value="learning"><LearningOverview /></TabsContent>
      <TabsContent value="today">
      {/* Recommended next step: one explained, data-driven suggestion */}
      <Card className="mb-6 border-nexora-primary/40">
        <CardHeader icon={<Sparkles className="w-5 h-5" aria-hidden />} title={t('home.next_step')} />
        <CardBody className="pt-3">
          <HomeNext subjectId={focus}><HomeNextStep focus={focus} fallback={next} /></HomeNext>
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Continue learning + Today */}
          <div className="grid gap-6 sm:grid-cols-2">
            <Card>
              <CardHeader icon={<PlayCircle className="w-5 h-5" aria-hidden />} title={t('home.continue')} />
              <CardBody className="pt-3">
                {lastOpened ? (
                  <Link to={fileLink(String(lastOpened.entity_id), Number(lastOpened.payload.page) || undefined)}
                        className="group block rounded-xl border border-nexora-border bg-nexora-surface-subtle p-3 hover:bg-nexora-surface-secondary">
                    <p className="text-sm font-medium text-nexora-text-main">{t('home.resume_material', { title: String(lastOpened.payload.title ?? '') })}</p>
                    <p className="text-xs text-nexora-text-secondary">
                      {lastOpened.payload.page ? `${t('home.at_page', { page: String(lastOpened.payload.page) })} · ` : ''}
                      {relativeTime(lastOpened.occurred_at, i18n.language)}
                    </p>
                  </Link>
                ) : resume ? (
                  <Link to={`/subjects/${resume.subject_id}`} className="group block rounded-xl border border-nexora-border bg-nexora-surface-subtle p-3 hover:bg-nexora-surface-secondary">
                    <p className="text-sm font-medium text-nexora-text-main">{t('home.resume_subject', { subject: resume.subject_name })}</p>
                    <p className="text-xs text-nexora-text-secondary">{t('home.last_touched', { when: relativeTime(resume.occurred_at, i18n.language) })}</p>
                  </Link>
                ) : <p className="text-sm text-nexora-text-secondary">{t('home.continue_empty')}</p>}
              </CardBody>
            </Card>
            <Card>
              <CardHeader icon={<CalendarClock className="w-5 h-5" aria-hidden />} title={t('home.today')} />
              <CardBody className="pt-3 space-y-2">
                <p className="text-sm text-nexora-text-main">
                  {todayCount > 0 ? t('home.today_count', { count: todayCount }) : t('home.today_none')}
                </p>
                <DueRevision />
                <UnfinishedPractice />
              </CardBody>
            </Card>
          </div>

          <QuickActions />

          <Card>
            <CardHeader icon={<History className="w-5 h-5" aria-hidden />} title={t('home.recent')}
                        action={<Link to="/progress?tab=activity" className="text-sm text-nexora-primary hover:underline">{t('home.see_all')}</Link>} />
            <CardBody className="pt-2">
              {recent.length === 0
                ? <p className="text-sm text-nexora-text-secondary">{t('home.no_activity')}</p>
                : <ActivityList events={recent} limit={5} />}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          {/* Snapshot only — detailed analytics live in Progress */}
          <Card>
            <CardHeader title={t('home.snapshot')}
                        action={<Link to="/progress" className="text-sm text-nexora-primary hover:underline">{t('home.view_progress')}</Link>} />
            <CardBody className="grid grid-cols-2 gap-3 pt-3" aria-label={t('home.snapshot')}>
              <div><p className="text-2xl font-semibold" data-testid="snap-active-days">{summary.active_days_30}</p>
                <p className="text-xs text-nexora-text-secondary">{t('home.snap_active_days')}</p></div>
              <div><p className="text-2xl font-semibold" data-testid="snap-week">{summary.events_7d}</p>
                <p className="text-xs text-nexora-text-secondary">{t('home.snap_week')}</p></div>
            </CardBody>
          </Card>
        </div>
      </div>
      </TabsContent>
      </Tabs>
    </>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const me = useMeContext();
  useLiveWorkspace();
  const firstName = (me.data?.profile.full_name ?? '').split(' ')[0];
  return (
    <HubFrame hub="home" title={firstName ? t('home.greeting_named', { name: firstName }) : t('home.greeting')} line={t('hubs.home')}
              section1={(id) => <Today focus={id} />} section2={(id) => <LastDoubt subjectId={id} />} />
  );
}
