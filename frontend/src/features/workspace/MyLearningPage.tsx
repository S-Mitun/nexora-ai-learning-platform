/**
 * My Learning — "Where is my complete learning environment?" (docs/HUB_SPECIFICATIONS.md #2).
 * Academic command centre: profile, structure & subjects, curriculum/materials/pathways/knowledge
 * overviews and academic history. No quick-action dashboard, no file library, no activity timeline.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArchiveRestore, BookOpenText, FolderOpen, GraduationCap, History, Layers, ListTree, Pencil, Repeat, Route,
} from 'lucide-react';
import { NAV_ITEMS } from '../../app/shell/nav';
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, PageHeader, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useContextAction, useContexts } from '../academics/hooks';
import { relativeTime } from './activity';
import { useHome } from './hooks';

function StageCard({ icon, title, text, hub }: { icon: ReactNode; title: string; text: string; hub: string }) {
  const { t } = useTranslation();
  const item = NAV_ITEMS.find((n) => n.key === hub)!;
  return (
    <Card>
      <CardHeader icon={icon} title={title}
                  action={item.ready ? <Link to={item.path} className="text-sm text-nexora-primary hover:underline">{t(`nav.${hub}`)}</Link>
                    : <Badge>{t('common_stage.available', { stage: item.stage })}</Badge>} />
      <CardBody className="pt-2"><p className="text-sm text-nexora-text-secondary">{text}</p></CardBody>
    </Card>
  );
}

export function MyLearningPage() {
  const { t, i18n } = useTranslation();
  const home = useHome();
  const contexts = useContexts();
  const activate = useContextAction('activate');
  const restore = useContextAction('restore');
  const { notify } = useToast();

  if (home.isLoading) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-48" /><Skeleton className="h-64" /></div>;
  if (home.isError || !home.data) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
  const { context: c, summary } = home.data;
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
              <dd className="text-xs text-nexora-text-secondary">{t('learning.regulation_pending')}</dd></div>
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
                <Link to="/subjects" className="block h-full rounded-xl border border-nexora-border bg-nexora-surface-subtle p-4 hover:border-nexora-primary hover:bg-white">
                  <p className="font-medium text-nexora-text-main">{s.name}</p>
                  <p className="mt-1 text-xs text-nexora-text-secondary">
                    {s.last_activity_at ? t('learning.subject_last', { when: relativeTime(s.last_activity_at, i18n.language) })
                      : t('learning.subject_not_started')}
                  </p>
                  <p className="mt-3 text-xs font-medium text-nexora-primary">{t('learning.open_subject')} →</p>
                </Link>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <div className="grid gap-6 md:grid-cols-2 mb-6">
        <StageCard icon={<ListTree className="w-5 h-5" aria-hidden />} title={t('learning.curriculum_overview')}
                   text={t('learning.curriculum_overview_text')} hub="curriculum" />
        <StageCard icon={<FolderOpen className="w-5 h-5" aria-hidden />} title={t('learning.materials_overview')}
                   text={t('learning.materials_overview_text')} hub="materials" />
        <StageCard icon={<Route className="w-5 h-5" aria-hidden />} title={t('learning.pathways')}
                   text={t('learning.pathways_text')} hub="pathways" />
        <StageCard icon={<BookOpenText className="w-5 h-5" aria-hidden />} title={t('learning.saved_knowledge')}
                   text={t('learning.saved_knowledge_text')} hub="notes" />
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
