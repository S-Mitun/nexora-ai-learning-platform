/** Subjects hub — every subject's dedicated workspace starts here (HUB_SPECIFICATIONS #3). */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Archive, ArchiveRestore, Layers, ListTree, Plus } from 'lucide-react';
import { Badge, Button, buttonClass, Card, EmptyState, ErrorState, Field, Input, PageHeader, ProgressBar, Skeleton, Textarea } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { useArchiveSubject, useCreateSubject, useSubjects } from './hooks';

function AddSubjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const create = useCreateSubject();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ name: name.trim(), code: code.trim() || undefined, description: description.trim() || undefined }, {
      onSuccess: (s) => {
        notify({ kind: 'success', title: t('subjects.added', { name: s.name }) });
        setName(''); setCode(''); setDescription('');
        onOpenChange(false);
      },
      onError: (err) => notify({ kind: 'error', title: t('subjects.add_failed'), description: (err as Error).message }),
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('subjects.add')} description={t('subjects.add_hint')}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('subjects.name')}>{(p) => <Input {...p} required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label={t('subjects.code')} hint={t('subjects.code_hint')}>
          {(p) => <Input {...p} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />}
        </Field>
        <Field label={t('subjects.description_label')}>
          {(p) => <Textarea {...p} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" loading={create.isPending} disabled={!name.trim()}>{t('subjects.add')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function SubjectsPage() {
  const { t } = useTranslation();
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const subjects = useSubjects(showArchived);
  const archive = useArchiveSubject();

  return (
    <>
      <PageHeader title={t('nav.subjects')} description={t('subjects.description')}
                  actions={<>
                    <Button variant="secondary" onClick={() => setShowArchived((v) => !v)}>
                      {showArchived ? t('subjects.hide_archived') : t('subjects.show_archived')}
                    </Button>
                    <Button icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setAdding(true)}>{t('subjects.add')}</Button>
                  </>} />
      {subjects.isLoading && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div>}
      {subjects.isError && <ErrorState error={subjects.error} onRetry={() => void subjects.refetch()} />}
      {subjects.data && subjects.data.subjects.length === 0 && (
        <Card><EmptyState icon={<Layers className="w-6 h-6" aria-hidden />} title={t('subjects.empty_title')} description={t('subjects.empty_text')}
                          action={<Button onClick={() => setAdding(true)}>{t('subjects.add')}</Button>} /></Card>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {subjects.data?.subjects.map((s) => {
          const syl = s.syllabus;
          const has = Boolean(syl?.version_id);
          return (
            <li key={s.id}>
              <Card className={`flex h-full flex-col p-5 ${s.archived_at ? 'opacity-70' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link to={`/subjects/${s.id}`} className="font-semibold text-nexora-text-main hover:text-nexora-primary">{s.name}</Link>
                    <p className="text-xs text-nexora-text-secondary">{s.code ?? t('subjects.no_code')}</p>
                  </div>
                  {s.archived_at ? <Badge>{t('subjects.archived')}</Badge>
                    : has ? <Badge tone="success">{t('subjects.syllabus_ready', { version: syl!.version_no })}</Badge>
                      : <Badge tone="warning">{t('subjects.no_syllabus')}</Badge>}
                </div>
                {has ? (
                  <div className="mt-4 space-y-2">
                    <p className="text-xs text-nexora-text-secondary">
                      {t('subjects.structure', { units: syl!.units, topics: syl!.topics })}
                      {syl!.regulation ? ` · ${syl!.regulation}` : ''}
                    </p>
                    <ProgressBar value={syl!.completed} max={Math.max(1, syl!.topics)} label={`${s.name} topics completed`} />
                    <p className="text-xs text-nexora-text-secondary">{t('subjects.completed_of', { done: syl!.completed, total: syl!.topics })}</p>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-nexora-text-secondary">{t('subjects.no_syllabus_text')}</p>
                )}
                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  <Link to={`/subjects/${s.id}`} className={buttonClass('primary', 'sm')}>{t('subjects.open')}</Link>
                  {!has && !s.archived_at && (
                    <Link to="/curriculum#import" className={buttonClass('secondary', 'sm')}>
                      <ListTree className="w-3.5 h-3.5" aria-hidden /> {t('subjects.import_syllabus')}
                    </Link>
                  )}
                  <Button size="sm" variant="ghost" loading={archive.isPending && archive.variables?.id === s.id}
                          icon={s.archived_at ? <ArchiveRestore className="w-3.5 h-3.5" aria-hidden /> : <Archive className="w-3.5 h-3.5" aria-hidden />}
                          onClick={() => archive.mutate({ id: s.id, archived: !s.archived_at })}>
                    {s.archived_at ? t('subjects.restore') : t('subjects.archive')}
                  </Button>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      <AddSubjectDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}
