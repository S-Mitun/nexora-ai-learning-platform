/** Material detail: preview, details, versions, topic mapping (many-to-many, page ranges) and audit history. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArchiveRestore, Check, ExternalLink, History, ListTree, Trash2, Upload, X } from 'lucide-react';
import type { MaterialDetail, TopicMapping } from '../../types';
import { Alert, Badge, Button, Field, Input, Select, Spinner } from '../../components/ui/primitives';
import { Dialog, Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { DocumentView } from '../documents/DocumentView';
import { useToast } from '../../components/ui/toast';
import { useSubject, useSubjects } from '../subjects/hooks';
import { formatSize, KindIcon, StatusBadge } from './parts';
import { openMaterialFile, useAddVersion, useMappingActions, useMaterial, useMaterialAction, useUpdateMaterial } from './hooks';

function Preview({ detail, page }: { detail: MaterialDetail; page?: number }) {
  const { t } = useTranslation();
  const [link, setLink] = useState<{ url: string; mime: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const m = detail.material;
  const previewable = m.kind === 'pdf' || m.kind === 'image';
  useEffect(() => {
    setLink(null);
    setError(null);
    if (!previewable || m.deleted_at) return;
    openMaterialFile(m.id, page).then(setLink).catch((e: Error) => setError(e.message));
  }, [m.id, m.deleted_at, page, previewable, m.current_version?.id]);

  if (!previewable) {
    return <Alert tone="primary">{t('materials.no_inline_preview', { kind: m.kind.toUpperCase() })}</Alert>;
  }
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!link) return <div className="grid h-64 place-items-center"><Spinner label={t('materials.opening')} /></div>;
  return m.kind === 'image'
    ? <img src={link.url} alt={m.title} className="max-h-[60vh] w-full rounded-xl border border-nexora-border object-contain" />
    : <iframe title={m.title} src={`${link.url}#page=${page ?? 1}`} className="h-[60vh] w-full rounded-xl border border-nexora-border" />;
}

function MappingForm({ detail }: { detail: MaterialDetail }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const m = detail.material;
  const subjects = useSubjects();
  const [subjectId, setSubjectId] = useState(m.subject_id ?? '');
  const subject = useSubject(subjectId);
  const [topicId, setTopicId] = useState('');
  const [kind, setKind] = useState<'page' | 'slide' | 'whole'>(m.kind === 'pptx' || m.kind === 'ppt' ? 'slide' : 'page');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { add } = useMappingActions(m.id);
  const mappedTopics = useMemo(() => new Set(detail.mappings.map((x) => x.topic_id)), [detail.mappings]);
  useEffect(() => setSubjectId(m.subject_id ?? ''), [m.subject_id]);
  const pages = m.current_version?.page_count ?? undefined;
  const units = subjectId && subject.data?.syllabus ? subject.data.syllabus.units : [];

  return (
    <form className="space-y-3 rounded-xl border border-nexora-border bg-nexora-surface-subtle p-4" onSubmit={(e) => {
      e.preventDefault();
      add.mutate({ topic_id: topicId, location_kind: kind, location_from: kind === 'whole' ? null : Number(from) || null,
        location_to: kind === 'whole' ? null : Number(to) || Number(from) || null }, {
        onSuccess: (res) => {
          notify({ kind: res.warning ? 'info' : 'success', title: t('materials.mapped_ok'), description: res.warning ?? undefined });
          setTopicId(''); setFrom(''); setTo('');
        },
        onError: (err) => notify({ kind: 'error', title: t('materials.map_failed'), description: (err as Error).message }),
      });
    }}>
      <p className="text-sm font-medium text-nexora-text-main">{t('materials.map_title')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('materials.subject')}>
          {(p) => (
            <Select {...p} value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicId(''); }}>
              <option value="">{t('materials.choose_subject')}</option>
              {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t('materials.topic')} hint={subjectId && !subject.isLoading && !subject.data?.syllabus ? t('materials.no_syllabus_for_subject') : undefined}>
          {(p) => (
            <Select {...p} value={topicId} disabled={!units.length} onChange={(e) => setTopicId(e.target.value)}>
              <option value="">{t('materials.choose_topic')}</option>
              {units.map((u) => (
                <optgroup key={u.id} label={`${t('syllabus.unit')} ${u.number}: ${u.title}`}>
                  {u.topics.map((tp) => (
                    <option key={tp.id} value={tp.id} disabled={mappedTopics.has(tp.id)}>
                      {tp.title}{mappedTopics.has(tp.id) ? ` (${t('materials.already_mapped')})` : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('materials.where')}>
          {(p) => (
            <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="page">{t('materials.pages')}</option>
              <option value="slide">{t('materials.slides')}</option>
              <option value="whole">{t('materials.whole')}</option>
            </Select>
          )}
        </Field>
        {kind !== 'whole' && (
          <>
            <Field label={t('materials.from')} hint={pages ? t('materials.of_total', { count: pages }) : undefined}>
              {(p) => <Input {...p} type="number" min={1} max={pages} value={from} onChange={(e) => setFrom(e.target.value)} />}
            </Field>
            <Field label={t('materials.to')}>
              {(p) => <Input {...p} type="number" min={Number(from) || 1} max={pages} value={to} onChange={(e) => setTo(e.target.value)} />}
            </Field>
          </>
        )}
      </div>
      <Button type="submit" size="sm" loading={add.isPending} disabled={!topicId}>{t('materials.add_mapping')}</Button>
    </form>
  );
}

function MappingRow({ mapping }: { mapping: TopicMapping }) {
  const { t } = useTranslation();
  const { update, remove } = useMappingActions(mapping.material_id);
  const where = mapping.location_kind === 'whole' ? t('materials.whole_document')
    : mapping.location_from ? `${t(mapping.location_kind === 'slide' ? 'materials.slide_short' : 'materials.page_short')} ${mapping.location_from}${mapping.location_to && mapping.location_to !== mapping.location_from ? `–${mapping.location_to}` : ''}`
      : t('materials.no_range');
  const confidence = mapping.confidence == null ? null : mapping.confidence >= 0.8 ? 'high' : mapping.confidence >= 0.5 ? 'medium' : 'low';
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-nexora-text-main">{mapping.topic_title}</p>
        <p className="text-xs text-nexora-text-secondary">
          {mapping.subject_name} · {t('syllabus.unit')} {mapping.unit_number} · {where}
          {confidence && <> · {t(`materials.confidence_${confidence}`)}</>}
        </p>
        {mapping.note && <p className="text-xs text-nexora-warning">{mapping.note}</p>}
      </div>
      <div className="flex items-center gap-1">
        {mapping.status === 'verified' && <Badge tone="success">{t('materials.status_verified')}</Badge>}
        {mapping.status === 'rejected' && <Badge>{t('materials.status_rejected')}</Badge>}
        {(mapping.status === 'suggested' || mapping.status === 'needs_review') && (
          <>
            <Badge tone="warning">{t(`materials.status_${mapping.status}`)}</Badge>
            <Button size="sm" variant="secondary" icon={<Check className="w-3.5 h-3.5" aria-hidden />}
                    onClick={() => update.mutate({ id: mapping.id, status: 'verified' })}>{t('materials.verify')}</Button>
            <Button size="sm" variant="ghost" icon={<X className="w-3.5 h-3.5" aria-hidden />}
                    onClick={() => update.mutate({ id: mapping.id, status: 'rejected' })}>{t('materials.reject')}</Button>
          </>
        )}
        <Button size="sm" variant="ghost" aria-label={t('materials.remove_mapping')} onClick={() => remove.mutate(mapping.id)}>
          <Trash2 className="w-3.5 h-3.5" aria-hidden />
        </Button>
      </div>
    </li>
  );
}

export function MaterialPanel({ materialId, onClose, page }: { materialId: string | null; onClose: () => void; page?: number }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const detail = useMaterial(materialId);
  const subjects = useSubjects();
  const action = useMaterialAction();
  const update = useUpdateMaterial(materialId ?? '');
  const addVersion = useAddVersion(materialId ?? '');
  const versionInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [tab, setTab] = useState('original');
  const [docPage, setDocPage] = useState(page ?? 1);
  useEffect(() => setTitle(detail.data?.material.title ?? ''), [detail.data?.material.title]);
  useEffect(() => { setDocPage(page ?? 1); setTab('original'); }, [materialId, page]);
  const d = detail.data;
  const m = d?.material;

  return (
    <Dialog open={Boolean(materialId)} onOpenChange={(o) => { if (!o) onClose(); }} size="xl"
            title={m ? <span className="flex items-center gap-2"><KindIcon kind={m.kind} />{m.title}</span> : t('common.loading')}
            description={m ? `${m.subject_name ?? t('materials.no_subject_yet')} · ${m.current_version ? formatSize(m.current_version.size_bytes) : ''}${m.current_version?.page_count ? ` · ${t(m.kind === 'pptx' || m.kind === 'ppt' ? 'materials.slides_count' : 'materials.pages_count', { count: m.current_version.page_count })}` : ''}` : undefined}>
      {detail.isLoading && <Spinner />}
      {d && m && (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-3 space-y-3">
            {m.deleted_at ? <Alert tone="warning">{t('materials.trash_notice')}</Alert> : (
              <Tabs value={tab} onValueChange={setTab}>
                <TabsList label={t('doc.views')}>
                  <TabsTrigger value="original">{t('doc.tab_original')}</TabsTrigger>
                  <TabsTrigger value="read">{t('doc.tab_read')}</TabsTrigger>
                </TabsList>
                <TabsContent value="original"><Preview detail={d} page={docPage} /></TabsContent>
                <TabsContent value="read">
                  <DocumentView materialId={m.id} page={docPage} onPage={setDocPage}
                                onShowOriginal={(p) => { setDocPage(p); setTab('original'); }} />
                </TabsContent>
              </Tabs>
            )}
            <div className="flex flex-wrap gap-2">
              <StatusBadge material={m} />
              {m.status === 'uploaded' && <span className="text-xs text-nexora-text-secondary">{t('materials.reading_later')}</span>}
              {m.status === 'needs_conversion' && <span className="text-xs text-nexora-text-secondary">{t('materials.conversion_later')}</span>}
            </div>
            {!m.deleted_at && (
              <Button size="sm" variant="ghost" icon={<ExternalLink className="w-3.5 h-3.5" aria-hidden />}
                      onClick={() => openMaterialFile(m.id).then((l) => window.open(l.url, '_blank', 'noopener'))}>
                {t('materials.open_new_tab')}
              </Button>
            )}
          </div>
          <div className="lg:col-span-2 space-y-5">
            <section className="space-y-3">
              <Field label={t('materials.title_label')}>
                {(p) => <Input {...p} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)}
                               onBlur={() => { if (title.trim() && title !== m.title) update.mutate({ title: title.trim() }); }} />}
              </Field>
              <Field label={t('materials.subject')} hint={t('materials.subject_hint')}>
                {(p) => (
                  <Select {...p} value={m.subject_id ?? ''} onChange={(e) => update.mutate({ subject_id: e.target.value || null }, {
                    onSuccess: () => notify({ kind: 'success', title: t('common.saved') }) })}>
                    <option value="">{t('materials.no_subject_yet')}</option>
                    {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                )}
              </Field>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><ListTree className="w-4 h-4 text-nexora-primary" aria-hidden />{t('materials.topics_heading')}</h3>
              {d.mappings.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('materials.no_mappings')}</p>
                : <ul className="divide-y divide-nexora-border">{d.mappings.map((mp) => <MappingRow key={mp.id} mapping={mp} />)}</ul>}
              {!m.deleted_at && <div className="mt-3"><MappingForm detail={d} /></div>}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">{t('materials.versions')}</h3>
              <ul className="space-y-1 text-sm">
                {d.versions.map((v) => (
                  <li key={v.id} className="flex justify-between gap-2">
                    <span>v{v.version_no} · {v.original_filename}</span>
                    <span className="text-xs text-nexora-text-secondary">{new Date(v.created_at).toLocaleDateString(i18n.language)}</span>
                  </li>
                ))}
              </ul>
              {!m.deleted_at && (
                <>
                  <input ref={versionInput} type="file" className="sr-only" aria-label={t('materials.upload_version')}
                         onChange={(e) => {
                           const f = e.target.files?.[0];
                           if (f) addVersion.mutate({ file: f }, {
                             onSuccess: () => notify({ kind: 'success', title: t('materials.version_added') }),
                             onError: (err) => notify({ kind: 'error', title: t('materials.upload_failed'), description: (err as Error).message }),
                           });
                           e.target.value = '';
                         }} />
                  <Button size="sm" variant="secondary" className="mt-2" loading={addVersion.isPending}
                          icon={<Upload className="w-3.5 h-3.5" aria-hidden />} onClick={() => versionInput.current?.click()}>
                    {t('materials.upload_version')}
                  </Button>
                  <p className="mt-1 text-xs text-nexora-text-secondary">{t('materials.version_hint')}</p>
                </>
              )}
            </section>

            {d.history.length > 0 && (
              <section>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><History className="w-4 h-4 text-nexora-primary" aria-hidden />{t('materials.history')}</h3>
                <ul className="space-y-1 text-xs text-nexora-text-secondary">
                  {d.history.slice(0, 8).map((h) => (
                    <li key={h.id}>{t(`materials.history_${h.action}`)} · {new Date(h.created_at).toLocaleString(i18n.language)}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="flex flex-wrap gap-2 border-t border-nexora-border pt-4">
              {m.deleted_at ? (
                <>
                  <Button size="sm" variant="secondary" icon={<ArchiveRestore className="w-3.5 h-3.5" aria-hidden />}
                          onClick={() => action.mutate({ id: m.id, action: 'restore' })}>{t('materials.restore')}</Button>
                  <Button size="sm" variant="danger" onClick={() => {
                    if (window.confirm(t('materials.purge_confirm', { title: m.title }))) {
                      action.mutate({ id: m.id, action: 'purge' }, { onSuccess: () => { notify({ kind: 'success', title: t('materials.purged') }); onClose(); } });
                    }
                  }}>{t('materials.delete_forever')}</Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" icon={<Trash2 className="w-3.5 h-3.5" aria-hidden />}
                        onClick={() => action.mutate({ id: m.id, action: 'trash' }, { onSuccess: () => notify({ kind: 'success', title: t('materials.moved_to_trash') }) })}>
                  {t('materials.move_to_trash')}
                </Button>
              )}
            </section>
          </div>
        </div>
      )}
    </Dialog>
  );
}
