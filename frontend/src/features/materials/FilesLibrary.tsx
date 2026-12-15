/** Files: every learning file of the student, shown as the Files tab of the Subjects hub (U2 merge of the old Materials hub). */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpenText, Check, Eye, FolderOpen, Search, X } from 'lucide-react';
import { Badge, Button, Card, CardBody, EmptyState, ErrorState, Input, Select, Skeleton } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { useSubjects } from '../subjects/hooks';
import { useHubSubject } from '../subjects/hubSubject';
import { CoverageTree } from './CoverageTree';
import { ProcessingView } from '../jobs/ProcessingView';
import { useJobs } from '../jobs/hooks';
import { MaterialPanel } from './MaterialPanel';
import { InsideSearch } from './InsideSearch';
import { TrashNotice } from './TrashNotice';
import { useDataSettings } from '../settings/dataSettings';
import { formatSize, KindIcon, MappingBadge, StatusBadge, UploadPanel } from './parts';
import { useLibrary, useMappingActions, useReviewQueue, type LibraryView } from './hooks';
import type { Material } from '../../types';

type OpenMaterial = (id: string, page?: number, view?: 'original' | 'read') => void;

/** On which day a file in Trash is deleted for good (only when the student switched that on). */
function TrashDate({ deletedAt }: { deletedAt: string }) {
  const { t, i18n } = useTranslation();
  const rule = useDataSettings().data;
  if (!rule?.trash_purge || !rule.trash_starts_at) return null;
  const due = Math.max(new Date(deletedAt).getTime() + rule.trash_days * 86_400_000, new Date(rule.trash_starts_at).getTime());
  return <span className="text-nexora-warning">{` · ${t('trash.goes_on', { date: new Date(due).toLocaleDateString(i18n.language) })}`}</span>;
}

function MaterialList({ items, onOpen, empty }: { items: Material[]; onOpen: OpenMaterial; empty: string }) {
  const { t, i18n } = useTranslation();
  if (items.length === 0) return <EmptyState icon={<FolderOpen className="w-6 h-6" aria-hidden />} title={empty} />;
  return (
    <ul className="divide-y divide-nexora-border">
      {items.map((m) => (
        <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg hover:bg-nexora-surface-subtle">
          <button type="button" onClick={() => onOpen(m.id)}
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-3 px-2 py-3 text-left">
            <KindIcon kind={m.kind} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-nexora-text-main">{m.title}</span>
              <span className="block text-xs text-nexora-text-secondary">
                {m.subject_name ?? t('materials.no_subject_yet')}
                {m.current_version && ` · ${formatSize(m.current_version.size_bytes)}`}
                {m.current_version?.page_count ? ` · ${t(m.kind === 'pptx' || m.kind === 'ppt' ? 'materials.slides_count' : 'materials.pages_count', { count: m.current_version.page_count })}` : ''}
                {m.current_version && m.current_version.version_no > 1 ? ` · v${m.current_version.version_no}` : ''}
                {` · ${new Date(m.created_at).toLocaleDateString(i18n.language)}`}
                {m.deleted_at && <TrashDate deletedAt={m.deleted_at} />}
              </span>
            </span>
            <StatusBadge material={m} />
            <MappingBadge material={m} />
          </button>
          {!m.deleted_at && (
            <span className="flex gap-1 pr-2">
              <Button size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" aria-hidden />}
                      aria-label={`${t('viewer.view')}: ${m.title}`} onClick={() => onOpen(m.id, undefined, 'original')}>
                {t('viewer.view')}
              </Button>
              <Button size="sm" variant="ghost" icon={<BookOpenText className="h-3.5 w-3.5" aria-hidden />}
                      aria-label={`${t('doc.tab_read')}: ${m.title}`} onClick={() => onOpen(m.id, undefined, 'read')}>
                {t('doc.tab_read')}
              </Button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Library({ view, onOpen }: { view: LibraryView; onOpen: OpenMaterial }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [subject, setSubject] = useState('');
  const subjects = useSubjects();
  const lib = useLibrary(view, subject || undefined, debounced);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(q), 300);
    return () => window.clearTimeout(id);
  }, [q]);
  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[14rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 w-4 h-4 -translate-y-1/2 text-nexora-text-secondary" aria-hidden />
            <Input aria-label={t('materials.search')} placeholder={t(view === 'all' ? 'materials.search_placeholder' : 'materials.search_title_placeholder')} className="pl-9"
                   value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select aria-label={t('materials.filter_subject')} className="w-56" value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">{t('materials.all_subjects')}</option>
            {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>
        {lib.isLoading && <Skeleton className="h-40" />}
        {lib.isError && <ErrorState error={lib.error} onRetry={() => void lib.refetch()} />}
        {lib.data && <MaterialList items={lib.data.items} onOpen={onOpen} empty={t(`materials.empty_${view}`)} />}
        {view === 'all' && <InsideSearch q={debounced} subjectId={subject || undefined} onOpen={onOpen} />}
      </CardBody>
    </Card>
  );
}

function BySubject({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const lib = useLibrary('all');
  if (lib.isLoading) return <Skeleton className="h-40" />;
  if (!lib.data) return null;
  const groups = lib.data.overview.subjects;
  const loose = lib.data.items.filter((m) => !m.subject_id);
  return (
    <div className="space-y-4">
      {groups.map((g) => {
        const items = lib.data.items.filter((m) => m.subject_id === g.subject_id);
        return (
          <Card key={g.subject_id}>
            <CardBody>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-nexora-text-main">{g.name}</h3>
                <span className="text-xs text-nexora-text-secondary">
                  {t('materials.count', { count: g.materials })}{g.unmapped ? ` · ${t('materials.unmapped_count', { count: g.unmapped })}` : ''}
                </span>
              </div>
              <MaterialList items={items} onOpen={onOpen} empty={t('materials.empty_subject')} />
            </CardBody>
          </Card>
        );
      })}
      {loose.length > 0 && (
        <Card><CardBody>
          <h3 className="mb-2 font-semibold">{t('materials.no_subject_yet')}</h3>
          <MaterialList items={loose} onOpen={onOpen} empty="" />
        </CardBody></Card>
      )}
    </div>
  );
}

function ByTopic({ onOpen }: { onOpen: (id: string, page?: number) => void }) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const [subject, setSubject] = useHubSubject('files');
  return (
    <Card>
      <CardBody className="space-y-4">
        <Select aria-label={t('materials.filter_subject')} className="w-72" value={subject} onChange={(e) => setSubject(e.target.value)}>
          {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        {subject && <CoverageTree subjectId={subject} onOpen={onOpen} />}
      </CardBody>
    </Card>
  );
}

function ReviewQueue({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const queue = useReviewQueue();
  const { update } = useMappingActions();
  if (queue.isLoading) return <Skeleton className="h-32" />;
  return (
    <Card>
      <CardBody>
        {!queue.data?.length ? (
          <EmptyState title={t('materials.review_empty')} description={t('materials.review_empty_text')} />
        ) : (
          <ul className="divide-y divide-nexora-border">
            {queue.data.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <button type="button" className="text-sm font-medium text-nexora-primary hover:underline" onClick={() => onOpen(m.material_id)}>
                    {m.material_title}
                  </button>
                  <p className="text-xs text-nexora-text-secondary">→ {m.topic_title} · {m.subject_name}{m.note ? ` · ${m.note}` : ''}</p>
                </div>
                <div className="flex gap-1">
                  <Badge tone="warning">{t(`materials.status_${m.status}`)}</Badge>
                  <Button size="sm" variant="secondary" icon={<Check className="w-3.5 h-3.5" aria-hidden />} onClick={() => update.mutate({ id: m.id, status: 'verified' })}>{t('materials.verify')}</Button>
                  <Button size="sm" variant="ghost" icon={<X className="w-3.5 h-3.5" aria-hidden />} onClick={() => update.mutate({ id: m.id, status: 'rejected' })}>{t('materials.reject')}</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/** The Files tab. Opening a file adds `open`, `page` and `view` to the address and keeps the hub's `tab`. */
export function FilesLibrary() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const subjects = useSubjects();
  const [focus] = useHubSubject('files');
  const overview = useLibrary('all');
  const queue = useReviewQueue();
  const jobs = useJobs();
  const titles = Object.fromEntries((overview.data?.items ?? []).map((m) => [m.id, m.title]));
  const active = jobs.data?.counts ? jobs.data.counts.queued + jobs.data.counts.running : 0;
  const open = params.get('open');
  const page = params.get('page') ? Number(params.get('page')) : undefined;
  const view = params.get('view') === 'read' ? 'read' : 'original';
  const tab = params.get('tab');
  const keep: Record<string, string> = tab ? { tab } : {};
  const openMaterial: OpenMaterial = (id, p, v) =>
    setParams({ ...keep, open: id, ...(p ? { page: String(p) } : {}), ...(v === 'read' ? { view: 'read' } : {}) });

  return (
    <>
      <div className="mb-6 space-y-2">
        {overview.data && <p className="text-sm text-nexora-text-secondary" data-testid="files-count">
          {t('materials.count', { count: overview.data.overview.total })} · {t('materials.unmapped_count', { count: overview.data.overview.unmapped })}
        </p>}
        <UploadPanel key={focus || 'none'} subjects={subjects.data?.subjects ?? []} defaultSubject={focus} onUploaded={() => undefined} />
      </div>
      <Tabs defaultValue="all">
        <TabsList label={t('subjects.tab_files')}>
          <TabsTrigger value="all">{t('materials.tab_all')}</TabsTrigger>
          <TabsTrigger value="subject">{t('materials.tab_subject')}</TabsTrigger>
          <TabsTrigger value="topic">{t('materials.tab_topic')}</TabsTrigger>
          <TabsTrigger value="unmapped">{t('materials.tab_unmapped')}</TabsTrigger>
          <TabsTrigger value="review">{t('materials.tab_review')}{queue.data?.length ? ` (${queue.data.length})` : ''}</TabsTrigger>
          <TabsTrigger value="processing">{t('jobs.tab')}{active ? ` (${active})` : ''}</TabsTrigger>
          <TabsTrigger value="trash">{t('materials.tab_trash')}</TabsTrigger>
        </TabsList>
        <TabsContent value="all"><Library view="all" onOpen={openMaterial} /></TabsContent>
        <TabsContent value="subject"><BySubject onOpen={openMaterial} /></TabsContent>
        <TabsContent value="topic"><ByTopic onOpen={openMaterial} /></TabsContent>
        <TabsContent value="unmapped"><Library view="unmapped" onOpen={openMaterial} /></TabsContent>
        <TabsContent value="review"><ReviewQueue onOpen={openMaterial} /></TabsContent>
        <TabsContent value="processing"><ProcessingView titles={titles} /></TabsContent>
        <TabsContent value="trash"><TrashNotice /><Library view="trash" onOpen={openMaterial} /></TabsContent>
      </Tabs>
      <MaterialPanel materialId={open} page={page} view={view} onClose={() => setParams(keep)} />
    </>
  );
}
