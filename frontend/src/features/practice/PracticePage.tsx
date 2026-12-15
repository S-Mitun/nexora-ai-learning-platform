/** Practice hub (/practice): make a test, carry on with unfinished ones, the question bank and the mistakes to revisit.
 *  Section 1 tests come from the syllabus sources; Section 2 tests are written from the student's own files and are
 *  kept in their own list (they never move the Gap Map). */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ListChecks, RotateCcw, Trash2 } from 'lucide-react';
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Select, Skeleton } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { HubFrame, type Section } from '../../app/shell/HubFrame';
import { useToast } from '../../components/ui/toast';
import { Markdown } from '../../components/ui/Markdown';
import { MaterialPanel } from '../materials/MaterialPanel';
import { relativeTime } from '../workspace/activity';
import type { MistakeGroup, PracticeSetSummary } from '../../types';
import { useMistakes, usePracticeActions, usePracticeOverview, useQuestionBank } from './hooks';
import { NewTest, TYPES } from './NewTest';
import { Explained, LevelBadge, QuestionMeta } from './QuestionView';
import { CoachTab } from './coach/CoachTab';

export function SetRow({ set }: { set: PracticeSetSummary }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const { remove } = usePracticeActions();
  const done = set.status === 'submitted';
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-sm">
      <Link to={`/practice/${set.id}`} className="min-w-0 flex-1 truncate font-medium hover:text-nexora-primary">{set.title}</Link>
      <LevelBadge level={set.level} />
      <span className="text-xs text-nexora-text-secondary">
        {done
          ? t('practice.score', { score: Math.round((set.score ?? 0) * 10) / 10, max: set.max_score ?? set.count })
          : t('practice.answered_of', { done: set.answered, total: set.count })}
        {' · '}{relativeTime(set.submitted_at ?? set.created_at, i18n.language)}
      </span>
      <Link to={`/practice/${set.id}`} className={buttonClass('secondary', 'sm')}>{done ? t('practice.results') : t('practice.continue')}</Link>
      <Button size="sm" variant="ghost" aria-label={t('practice.delete')} icon={<Trash2 className="h-4 w-4" aria-hidden />}
        onClick={() => remove.mutate(set.id, { onSuccess: () => notify({ kind: 'success', title: t('practice.deleted') }) })} />
    </li>
  );
}

function Home({ subjectId, topicId }: { subjectId: string; topicId?: string }) {
  const { t } = useTranslation();
  const overview = usePracticeOverview(1);
  const data = overview.data;
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <div className="space-y-4">
        <NewTest key={`${subjectId}-${topicId ?? ''}`} subjectId={subjectId} topicId={topicId} section={1} />
        {overview.error && <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />}
        {data && data.unfinished.length > 0 && (
          <Card>
            <CardHeader title={t('practice.unfinished')} />
            <CardBody><ul className="divide-y divide-nexora-border">{data.unfinished.map((s) => <SetRow key={s.id} set={s} />)}</ul></CardBody>
          </Card>
        )}
        <Card>
          <CardHeader title={t('practice.recent')} />
          <CardBody>
            {overview.isLoading && <Skeleton className="h-16" />}
            {data && data.recent.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('practice.none_yet')}</p>}
            <ul className="divide-y divide-nexora-border">{data?.recent.map((s) => <SetRow key={s.id} set={s} />)}</ul>
          </CardBody>
        </Card>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader title={t('practice.your_level')} />
          <CardBody className="space-y-3 text-sm">
            {overview.isLoading && <Skeleton className="h-16" />}
            {data?.subjects.map((s) => (
              <div key={s.subject_id} className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                  <LevelBadge level={s.suggested_level} />
                </div>
                <p className="text-xs text-nexora-text-secondary">
                  {s.personal && s.accuracy !== null
                    ? `${t('practice.answered_n', { n: s.answered })} · ${t('practice.accuracy', { pct: Math.round(s.accuracy * 100) })}`
                    : t('practice.level_default')}
                </p>
              </div>
            ))}
          </CardBody>
        </Card>
        {data && (
          <Card>
            <CardBody className="space-y-1 text-sm">
              <p>{t('practice.bank_total', { n: data.bank.total })}</p>
              <p className="text-nexora-text-secondary">{t('practice.bank_unanswered', { n: data.bank.unanswered })}</p>
              <p className="text-nexora-text-secondary">{t('practice.mistakes_count', { n: data.mistakes })}</p>
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}

/** Section 2: a new test written from the student's files, and the tests made that way (their own list). */
function FromNotes({ subjectId, topicId }: { subjectId: string; topicId?: string }) {
  const { t } = useTranslation();
  const overview = usePracticeOverview(2);
  const sets = [...(overview.data?.unfinished ?? []), ...(overview.data?.recent ?? [])];
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <div className="space-y-4">
        <NewTest key={`${subjectId}-${topicId ?? ''}`} subjectId={subjectId} topicId={topicId} section={2} />
        <Card>
          <CardHeader title={t('practice.notes_tests')} />
          <CardBody>
            {overview.isLoading && <Skeleton className="h-16" />}
            {overview.error && <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />}
            {overview.data && sets.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('practice.notes_none')}</p>}
            <ul className="divide-y divide-nexora-border">{sets.map((x) => <SetRow key={x.id} set={x} />)}</ul>
          </CardBody>
        </Card>
      </div>
      <Card><CardBody className="pt-5 text-sm text-nexora-text-secondary">{t('practice.notes_line')}</CardBody></Card>
    </div>
  );
}

function Bank({ subjectId, section }: { subjectId: string; section: Section }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ level: 'all', type: 'all', state: 'all' });
  // Section 2 holds the questions written from your files; Section 1 every other question
  const bank = useQuestionBank({ ...filters, subject_id: subjectId, grounding: section === 2 ? 'material' : 'all' });
  const [picked, setPicked] = useState<string[]>([]);
  const { fromBank, removeQuestion } = usePracticeActions();
  const [open, setOpen] = useState<{ id: string; page: number } | null>(null);
  const set = (key: keyof typeof filters, value: string) => { setFilters((f) => ({ ...f, [key]: value })); setPicked([]); };
  const questions = (bank.data?.questions ?? []).filter((q) => section === 2 || q.grounding !== 'material');
  const practise = () => fromBank.mutate({ question_ids: picked.slice(0, 40) }, {
    onSuccess: (made) => navigate(`/practice/${made.set.id}`),
    onError: (err) => notify({ kind: 'error', title: (err as Error).message }),
  });
  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="grid gap-3 sm:grid-cols-3">
          <Field label={t('practice.level')}>{(p) => (
            <Select {...p} value={filters.level} onChange={(e) => set('level', e.target.value)}>
              <option value="all">{t('practice.all')}</option>
              {(['easy', 'moderate', 'difficult', 'advanced'] as const).map((l) => <option key={l} value={l}>{t(`practice.l_${l}`)}</option>)}
            </Select>
          )}</Field>
          <Field label={t('practice.types')}>{(p) => (
            <Select {...p} value={filters.type} onChange={(e) => set('type', e.target.value)}>
              <option value="all">{t('practice.all')}</option>
              {TYPES.map((ty) => <option key={ty} value={ty}>{t(`practice.t_${ty}`)}</option>)}
            </Select>
          )}</Field>
          <Field label={t('practice.result_title')}>{(p) => (
            <Select {...p} value={filters.state} onChange={(e) => set('state', e.target.value)}>
              <option value="all">{t('practice.all')}</option>
              <option value="unanswered">{t('practice.unanswered')}</option>
              <option value="wrong">{t('practice.wrong')}</option>
              <option value="right">{t('practice.right')}</option>
            </Select>
          )}</Field>
        </CardBody>
      </Card>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={picked.length === 0} loading={fromBank.isPending} onClick={practise}>
          {t('practice.practise_selected', { n: picked.length })}
        </Button>
      </div>
      {bank.isLoading && <Skeleton className="h-40" />}
      {bank.error && <ErrorState error={bank.error} onRetry={() => void bank.refetch()} />}
      {bank.data && questions.length === 0 && (
        <Card><EmptyState icon={<ListChecks className="h-6 w-6" aria-hidden />} title={t('practice.tab_bank')} description={t('practice.empty_bank')} /></Card>
      )}
      <ul className="space-y-3">
        {questions.map((q) => (
          <li key={q.id}>
            <Card>
              <CardBody className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={picked.includes(q.id)} aria-label={t('practice.select')}
                      onChange={(e) => setPicked((ps) => (e.target.checked ? [...ps, q.id] : ps.filter((x) => x !== q.id)))} />
                  </label>
                  <QuestionMeta q={q} />
                  {q.state && q.state !== 'unanswered' && (
                    <Badge tone={q.state === 'right' ? 'success' : 'danger'}>{t(`practice.${q.state === 'right' ? 'correct' : 'wrong'}`)}</Badge>
                  )}
                  <Button size="sm" variant="ghost" className="ml-auto" aria-label={t('practice.remove_question')}
                    icon={<Trash2 className="h-4 w-4" aria-hidden />}
                    onClick={() => removeQuestion.mutate(q.id, { onSuccess: () => notify({ kind: 'success', title: t('practice.removed') }) })} />
                </div>
                <Markdown text={q.stem} className="text-sm font-medium" />
                {q.answer && <Explained q={q} onOpenSource={(id, page) => setOpen({ id, page })} />}
              </CardBody>
            </Card>
          </li>
        ))}
      </ul>
      <MaterialPanel materialId={open?.id ?? null} page={open?.page} onClose={() => setOpen(null)} />
    </div>
  );
}

function Groups({ title, rows, label }: { title: string; rows: MistakeGroup[]; label: (g: MistakeGroup) => string }) {
  const { t } = useTranslation();
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody>
        <ul className="space-y-2 text-sm">
          {rows.map((g) => (
            <li key={g.key} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{label(g)}</span>
              <span className="text-xs text-nexora-text-secondary">{t('practice.accuracy', { pct: Math.round(g.accuracy * 100) })}</span>
              <div className="h-2 w-24 overflow-hidden rounded-full bg-nexora-surface-subtle" aria-hidden>
                <div className={g.accuracy < 0.5 ? 'h-full bg-nexora-danger' : 'h-full bg-nexora-success'} style={{ width: `${Math.round(g.accuracy * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function Mistakes({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const report = useMistakes(subjectId, 1);  // the Mistakes tab is Section 1's: questions from your files stay out
  const { retryMistakes } = usePracticeActions();
  const [open, setOpen] = useState<{ id: string; page: number } | null>(null);
  const data = report.data;
  if (report.isLoading) return <Skeleton className="h-40" />;
  if (report.error) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  if (!data) return null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-nexora-text-secondary">{t('practice.answered_n', { n: data.answered })}</p>
        {data.wrong.length > 0 && (
          <Button icon={<RotateCcw className="h-4 w-4" aria-hidden />} loading={retryMistakes.isPending}
            onClick={() => retryMistakes.mutate({ section: 1, subject_id: subjectId }, {
              onSuccess: (made) => navigate(`/practice/${made.set.id}`),
              onError: (err) => notify({ kind: 'error', title: (err as Error).message }),
            })}>{t('practice.retry_mistakes')}</Button>
        )}
      </div>
      {data.wrong.length === 0 && <Card><EmptyState icon={<ListChecks className="h-6 w-6" aria-hidden />} title={t('practice.no_mistakes')} /></Card>}
      <div className="grid gap-4 md:grid-cols-3">
        <Groups title={t('practice.weak_topics')} rows={data.by_topic} label={(g) => g.title || '-'} />
        <Groups title={t('practice.by_type')} rows={data.by_type} label={(g) => t(`practice.t_${g.key}`)} />
        <Groups title={t('practice.by_level')} rows={data.by_level} label={(g) => t(`practice.l_${g.key}`)} />
      </div>
      {data.often_missed.length > 0 && (
        <Card>
          <CardHeader title={t('practice.often_missed')} />
          <CardBody>
            <ul className="space-y-1 text-sm">
              {data.often_missed.map((q) => (
                <li key={q.id} className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate">{q.stem}</span>
                  <Badge tone="danger">{t('practice.times_wrong', { n: q.times_wrong })}</Badge>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
      <ul className="space-y-3">
        {data.wrong.map((q) => (
          <li key={q.id}>
            <Card>
              <CardBody className="space-y-2">
                <div className="flex flex-wrap items-center gap-2"><QuestionMeta q={q} /><Badge tone="danger">{t('practice.wrong_now')}</Badge></div>
                <Markdown text={q.stem} className="text-sm font-medium" />
                <Explained q={q} answer={{ response: q.your_answer, correct: false, feedback: q.feedback }}
                  onOpenSource={(id, page) => setOpen({ id, page })} />
              </CardBody>
            </Card>
          </li>
        ))}
      </ul>
      <MaterialPanel materialId={open?.id ?? null} page={open?.page} onClose={() => setOpen(null)} />
    </div>
  );
}

/** The tabs of one section. Mistakes count Section 1 work only, so they live there. */
function PracticeSection({ subjectId, section }: { subjectId: string; section: Section }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tabs = section === 1 ? ['home', 'coach', 'bank', 'mistakes'] : ['home', 'coach', 'bank'];
  const tab = tabs.find((x) => x === params.get('tab')) ?? 'home';
  const topicId = params.get('topic') ?? undefined;
  const choose = (v: string) => setParams((p) => { const next = new URLSearchParams(p); next.set('tab', v); return next; }, { replace: true });
  return (
    <Tabs value={tab} onValueChange={choose}>
      <TabsList label={t('nav.practice')}>
        <TabsTrigger value="home">{t('practice.tab_home')}</TabsTrigger>
        <TabsTrigger value="coach">{t('coach.tab')}</TabsTrigger>
        <TabsTrigger value="bank">{t('practice.tab_bank')}</TabsTrigger>
        {section === 1 && <TabsTrigger value="mistakes">{t('practice.tab_mistakes')}</TabsTrigger>}
      </TabsList>
      <TabsContent value="home">{section === 1 ? <Home subjectId={subjectId} topicId={topicId} /> : <FromNotes subjectId={subjectId} topicId={topicId} />}</TabsContent>
      <TabsContent value="coach"><CoachTab key={subjectId} subjectId={subjectId} topicId={topicId} section={section} /></TabsContent>
      <TabsContent value="bank"><Bank key={subjectId} subjectId={subjectId} section={section} /></TabsContent>
      {section === 1 && <TabsContent value="mistakes"><Mistakes subjectId={subjectId} /></TabsContent>}
    </Tabs>
  );
}

export function PracticePage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <HubFrame hub="practice" title={t('nav.practice')} line={t('hubs.practice')}
                section1={(id) => <PracticeSection subjectId={id} section={1} />}
                section2={(id) => <PracticeSection subjectId={id} section={2} />} />
    </div>
  );
}
