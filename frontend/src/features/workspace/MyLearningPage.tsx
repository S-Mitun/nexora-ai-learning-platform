/**
 * My Learning — "Where is my complete learning environment?" (docs/HUB_SPECIFICATIONS.md #2).
 * Academic command centre: profile, structure & subjects, curriculum/materials/pathways/knowledge
 * overviews and academic history. No quick-action dashboard, no file library, no activity timeline.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArchiveRestore, FolderOpen, GraduationCap, History, Layers, ListTree, NotebookPen, Pencil, Repeat,
} from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, PageHeader, ProgressBar, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useContextAction, useContexts } from '../academics/hooks';
import { relativeTime } from './activity';
import { useHome } from './hooks';
import { useMaterialsOverview } from '../materials/hooks';
import { useNotesOverview } from '../notes/hooks';
import { useRevisionOverview } from '../revision/hooks';

export function MyLearningPage() {
  const { t, i18n } = useTranslation();
  const home = useHome();
  const materials = useMaterialsOverview();
  const notes = useNotesOverview();
  const revision = useRevisionOverview();
  const contexts = useContexts();
  const activate = useContextAction('activate');
  const restore = useContextAction('restore');
  const { notify } = useToast();

  if (home.isLoading) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-48" /><Skeleton className="h-64" /></div>;
  if (home.isError || !home.data) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
  const { context: c, summary, curriculum } = home.data;
  const coverage = new Map(curriculum.map((x) => [x.subject_id, x]));
  const term = c.term && c.term_kind && c.term_kind !== 'none' ? `${c.term_kind[0].toUpperCase()}${c.term_kind.slice(1)} ${c.term}` : null;
  const history = (contexts.data ?? []).filter((x) => !x.is_active);

  const profile: [string, string | null][] = [
    [t('learning.institution'), c.institution],
    [t('learning.programme'), c.programme_name ?? c.level_name],
    [t('learning.department'), c.department_name ?? c.stream],
    [t('learning.term'), term],
    [t('learning.curriculum'), c.curriculum_name],
  ];

  return (
    <>
      <PageHeader eyebrow={c.level_name ?? undefined} title={t('nav.learning')} description={t('learning.description')} />

      {/* Academic profile */}
      <Card className="mb-6">
        <CardHeader icon={<GraduationCap className="w-5 h-5" aria-hidden />} title={t('learning.profile')}
                    description={c.title}
                    action={<Link to="/settings/academics" className="inline-flex items-center gap-1 text-sm text-nexora-primary hover:underline">
                      <Pencil className="w-3.5 h-3.5" aria-hidden />{t('learning.edit_profile')}</Link>} />
        <CardBody>
          <dl className="grid gap-4 sm:grid-cols-3 text-sm">
            {profile.map(([label, value]) => (
              <div key={label}><dt className="text-xs text-nexora-text-secondary">{label}</dt>
                <dd className="font-medium text-nexora-text-main">{value || <span className="text-nexora-text-secondary">{t('learning.not_set')}</span>}</dd></div>
            ))}
            <div><dt className="text-xs text-nexora-text-secondary">{t('learning.regulation')}</dt>
              <dd className="font-medium text-nexora-text-main">{c.regulation
                || <Link to="/curriculum" className="text-xs font-normal text-nexora-primary hover:underline">{t('learning.regulation_set')}</Link>}</dd></div>
          </dl>
        </CardBody>
      </Card>

      {/* Academic structure — my subjects */}
      <Card className="mb-6">
        <CardHeader icon={<Layers className="w-5 h-5" aria-hidden />} title={t('learning.subjects')}
                    description={t('learning.subjects_count', { count: summary.subjects.length })} />
        <CardBody>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {summary.subjects.map((s) => (
              <li key={s.id}>
                <Link to={`/subjects/${s.id}`} className="block h-full rounded-xl border border-nexora-border bg-nexora-surface-subtle p-4 hover:border-nexora-primary hover:bg-white">
                  <p className="font-medium text-nexora-text-main">{s.name}</p>
                  <p className="mt-1 text-xs text-nexora-text-secondary">
                    {s.last_activity_at ? t('learning.subject_last', { when: relativeTime(s.last_activity_at, i18n.language) })
                      : t('learning.subject_not_started')}
                  </p>
                  {coverage.get(s.id)?.has_syllabus ? (
                    <div className="mt-2">
                      <ProgressBar value={coverage.get(s.id)!.completed} max={Math.max(1, coverage.get(s.id)!.topics)} label={`${s.name} topics completed`} />
                      <p className="mt-1 text-xs text-nexora-text-secondary">
                        {t('subjects.completed_of', { done: coverage.get(s.id)!.completed, total: coverage.get(s.id)!.topics })}
                      </p>
                    </div>
                  ) : <p className="mt-2 text-xs text-nexora-warning">{t('subjects.no_syllabus')}</p>}
                  <p className="mt-3 text-xs font-medium text-nexora-primary">{t('learning.open_subject')} →</p>
                </Link>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3 mb-6">
        <Card>
          <CardHeader icon={<ListTree className="w-5 h-5" aria-hidden />} title={t('learning.curriculum_overview')}
                      action={<Link to="/curriculum" className="text-sm text-nexora-primary hover:underline">{t('nav.curriculum')}</Link>} />
          <CardBody className="pt-2 space-y-1 text-sm">
            <p>{t('learning.coverage_line', { with: curriculum.filter((x) => x.has_syllabus).length, total: curriculum.length })}</p>
            <p className="text-nexora-text-secondary">{t('learning.coverage_topics', {
              done: curriculum.reduce((n, x) => n + x.completed, 0), total: curriculum.reduce((n, x) => n + x.topics, 0) })}</p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={<FolderOpen className="w-5 h-5" aria-hidden />} title={t('learning.materials_overview')}
                      action={<Link to="/materials" className="text-sm text-nexora-primary hover:underline">{t('nav.materials')}</Link>} />
          <CardBody className="pt-2 text-sm">
            {!materials.data ? <Skeleton className="h-12" /> : materials.data.total === 0
              ? <p className="text-nexora-text-secondary">{t('learning.materials_none')}</p> : (
                <>
                  <p>{t('learning.materials_line', { total: materials.data.total, unmapped: materials.data.unmapped })}</p>
                  <ul className="mt-2 space-y-0.5 text-xs text-nexora-text-secondary">
                    {materials.data.subjects.filter((s) => s.materials > 0).map((s) => (
                      <li key={s.subject_id}>{s.name}: {s.materials}{s.unmapped ? ` (${t('materials.unmapped_count', { count: s.unmapped })})` : ''}</li>
                    ))}
                  </ul>
                </>
              )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={<NotebookPen className="w-5 h-5" aria-hidden />} title={t('learning.saved_knowledge')}
                      action={<Link to="/notes" className="text-sm text-nexora-primary hover:underline">{t('nav.notes')}</Link>} />
          <CardBody className="pt-2 text-sm">
            {!notes.data ? <Skeleton className="h-12" /> : notes.data.total === 0
              ? <p className="text-nexora-text-secondary">{t('learning.saved_none')}</p> : (
                <>
                  <p>{t('learning.saved_line', { total: notes.data.total, ai: notes.data.ai, mine: notes.data.mine })}</p>
                  {notes.data.last_at && <p className="text-xs text-nexora-text-secondary">{t('learning.saved_last', { when: relativeTime(notes.data.last_at, i18n.language) })}</p>}
                  <ul className="mt-2 space-y-0.5 text-xs text-nexora-text-secondary">
                    {notes.data.subjects.map((s) => (
                      <li key={s.subject_id ?? 'none'}>
                        {s.subject_id ? <Link to={`/subjects/${s.subject_id}?tab=notes`} className="hover:text-nexora-primary hover:underline">
                          {summary.subjects.find((x) => x.id === s.subject_id)?.name ?? t('learning.no_subject')}</Link> : t('learning.no_subject')}: {s.notes}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            {(revision.data?.counts?.total ?? 0) > 0 && revision.data && (
              <div className="mt-3 border-t border-nexora-border pt-2" data-testid="learning-revision">
                <Link to="/revision?tab=cards" className="font-medium hover:text-nexora-primary hover:underline">{t('revision.learning_cards')}</Link>
                <p className="text-xs text-nexora-text-secondary">
                  {t('revision.learning_cards_text', { total: revision.data.counts.total, mature: revision.data.counts.mature })}
                </p>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Academic history */}
      <Card>
        <CardHeader icon={<History className="w-5 h-5" aria-hidden />} title={t('learning.history')} description={t('learning.history_text')} />
        <CardBody className="pt-3">
          {history.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('learning.history_empty')}</p> : (
            <ul className="divide-y divide-nexora-border">
              {history.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="text-sm">{x.title} {x.archived_at && <Badge className="ml-1">{t('learning.archived')}</Badge>}</span>
                  {x.archived_at ? (
                    <Button size="sm" variant="ghost" icon={<ArchiveRestore className="w-3.5 h-3.5" aria-hidden />}
                            onClick={() => restore.mutate(x.id)}>{t('learning.restore')}</Button>
                  ) : (
                    <Button size="sm" variant="secondary" icon={<Repeat className="w-3.5 h-3.5" aria-hidden />}
                            onClick={() => activate.mutate(x.id, { onSuccess: () => notify({ kind: 'success', title: t('learning.switched', { title: x.title }) }) })}>
                      {t('learning.switch')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}
