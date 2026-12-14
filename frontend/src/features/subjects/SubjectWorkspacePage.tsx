/**
 * Subject workspace — the central context for one subject (HUB_SPECIFICATIONS #3).
 * Tabs are scoped *views* of shared records; modules not yet built say which stage delivers them.
 */
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, BookOpen, History, ListTree, Pencil, Target } from 'lucide-react';
import { NAV_ITEMS } from '../../app/shell/nav';
import {
  Alert, Badge, Button, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, ProgressBar, Skeleton, Textarea,
} from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import type { SubjectDetail, SyllabusExtras } from '../../types';
import { useActivateVersion, useSaveSyllabus, useSubject, useSubjects, useTopicProgress, useUpdateSubject, type SyllabusPayload } from './hooks';
import { UploadPanel } from '../materials/parts';
import { CoverageTree } from '../materials/CoverageTree';
import { MaterialPanel } from '../materials/MaterialPanel';
import { useFocusSubject } from './focus';
import { AskCard } from '../assistant/AskCard';
import { SubjectNotes } from '../notes/SubjectNotes';
import { SubjectPractice } from '../practice/SubjectPractice';
import { SubjectRevision } from '../revision/SubjectRevision';
import { SubjectLabs } from '../labs/SubjectLabs';
import { SubjectPathways } from '../pathways/PathwaysPage';
import { cleanPayloadUnits, extrasFrom, levelWord, SyllabusDetails, SyllabusEditor, SyllabusTree } from './syllabus';

function SubjectMaterialsTab({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const [open, setOpen] = useState<{ id: string; page?: number } | null>(null);
  return (
    <div className="space-y-6">
      <UploadPanel subjects={subjects.data?.subjects ?? []} defaultSubject={subjectId} />
      <Card><CardHeader title={t('materials.by_topic_title')} />
        <CardBody><CoverageTree subjectId={subjectId} onOpen={(id, page) => setOpen({ id, page })} /></CardBody></Card>
      <MaterialPanel materialId={open?.id ?? null} page={open?.page} onClose={() => setOpen(null)} />
    </div>
  );
}

const SCOPED_TABS = (['assistant', 'notes', 'practice', 'revision', 'labs', 'pathways'] as const)
  .filter((key) => NAV_ITEMS.find((n) => n.key === key)?.ready);

function OverviewTab({ detail }: { detail: SubjectDetail }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const update = useUpdateSubject(detail.subject.id);
  const [code, setCode] = useState(detail.subject.code ?? '');
  const [credits, setCredits] = useState(detail.subject.credits?.toString() ?? '');
  const [description, setDescription] = useState(detail.subject.description ?? '');
  useEffect(() => {
    setCode(detail.subject.code ?? ''); setCredits(detail.subject.credits?.toString() ?? ''); setDescription(detail.subject.description ?? '');
  }, [detail.subject]);
  const syl = detail.syllabus;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title={t('subject.details')} />
        <CardBody>
          <form className="space-y-4" onSubmit={(e) => {
            e.preventDefault();
            update.mutate({ code: code.trim() || null, credits: credits ? Number(credits) : null, description: description.trim() || null }, {
              onSuccess: () => notify({ kind: 'success', title: t('common.saved') }),
              onError: (err) => notify({ kind: 'error', title: t('subject.save_failed'), description: (err as Error).message }),
            });
          }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('subjects.code')}>{(p) => <Input {...p} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />}</Field>
              <Field label={t('subject.credits')}>{(p) => <Input {...p} type="number" min={0} max={40} step={0.5} value={credits} onChange={(e) => setCredits(e.target.value)} />}</Field>
            </div>
            <Field label={t('subjects.description_label')}>{(p) => <Textarea {...p} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
            <Button type="submit" loading={update.isPending}>{t('subject.save')}</Button>
          </form>
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<Target className="w-5 h-5" aria-hidden />} title={t('subject.progress')} />
        <CardBody className="space-y-3">
          {syl ? (
            <>
              <ProgressBar value={syl.completed_count} max={Math.max(1, syl.topic_count)} label={t('subject.progress')} />
              <p className="text-sm">{t('subjects.completed_of', { done: syl.completed_count, total: syl.topic_count })}</p>
            </>
          ) : <p className="text-sm text-nexora-text-secondary">{t('subjects.no_syllabus_text')}</p>}
        </CardBody>
      </Card>
    </div>
  );
}

/** Objectives, lab experiments, books, links and credits — shown only when the syllabus has them. */
function SyllabusDetailsCard({ extras }: { extras: SyllabusExtras }) {
  const { t } = useTranslation();
  const empty = !extras.objectives.length && !extras.practicals.length && !extras.resources.length
    && [extras.lecture, extras.credits, extras.theory_hours, extras.practical_hours].every((v) => v === null);
  if (empty) return null;
  return (
    <Card>
      <CardHeader icon={<BookOpen className="w-5 h-5" aria-hidden />} title={t('details.title')} />
      <CardBody className="pt-2"><SyllabusDetails extras={extras} /></CardBody>
    </Card>
  );
}

function SyllabusTab({ detail }: { detail: SubjectDetail }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const [params, setParams] = useSearchParams();
  const viewing = params.get('version');
  const old = useSubject(detail.subject.id, viewing ?? undefined);
  const shown = viewing ? old.data : detail;
  const progress = useTopicProgress(detail.subject.id);
  const activate = useActivateVersion();
  const save = useSaveSyllabus();
  const [editing, setEditing] = useState<null | { units: SyllabusPayload['units']; outcomes: SyllabusPayload['outcomes'];
    extras: SyllabusExtras }>(null);

  const startEdit = () => {
    const syl = detail.syllabus;
    setEditing({
      units: syl ? syl.units.map((u) => ({ number: u.number, title: u.title, hours: u.hours, tools: u.tools ?? [],
        topics: u.topics.map((tp) => ({ title: tp.title, subtopics: tp.subtopics.map((s) => s.title) })) }))
        : [{ number: 1, title: '', hours: null, topics: [{ title: '', subtopics: [] }] }],
      outcomes: syl ? syl.outcomes.map((o) => ({ code: o.code, description: o.description, level: o.level ?? null })) : [],
      extras: extrasFrom(syl ? { ...syl.version, ...syl } : null),
    });
  };

  if (editing) {
    const v = detail.syllabus?.version;
    return (
      <Card>
        <CardHeader title={t('subject.edit_syllabus')} />
        <CardBody className="space-y-4">
          <SyllabusEditor units={editing.units} onChange={(units) => setEditing({ ...editing, units })}
                          outcomes={editing.outcomes} onOutcomesChange={(outcomes) => setEditing({ ...editing, outcomes })}
                          extras={editing.extras} onExtrasChange={(extras) => setEditing({ ...editing, extras })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button loading={save.isPending} onClick={() => {
              const units = cleanPayloadUnits(editing.units);
              save.mutate({ subjectId: detail.subject.id, payload: {
                regulation: v?.regulation ?? null, course_code: v?.course_code ?? detail.subject.code, course_title: v?.course_title ?? null,
                source: 'manual', units, outcomes: editing.outcomes.filter((o) => o.description.trim()), ...editing.extras,
              } }, {
                onSuccess: () => { notify({ kind: 'success', title: t('subject.version_saved') }); setEditing(null); },
                onError: (err) => notify({ kind: 'error', title: t('subject.save_failed'), description: (err as Error).message }),
              });
            }}>{t('subject.save_new_version')}</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2 space-y-4">
        {viewing && shown?.syllabus && (
          <Alert tone="warning" title={t('subject.viewing_old', { version: shown.syllabus.version.version_no })}>
            <button type="button" className="underline" onClick={() => setParams({})}>{t('subject.back_to_current')}</button>
          </Alert>
        )}
        {!shown?.syllabus ? (
          <Card><EmptyState icon={<ListTree className="w-6 h-6" aria-hidden />} title={t('subjects.no_syllabus')} description={t('subject.no_syllabus_hint')}
                            action={<div className="flex gap-2"><Link to="/subjects?tab=syllabus#import" className={buttonClass('primary')}>{t('subjects.import_syllabus')}</Link>
                              <Button variant="secondary" onClick={startEdit}>{t('subject.create_manually')}</Button></div>} /></Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-nexora-text-secondary">
                {t('subject.version_line', { version: shown.syllabus.version.version_no })}
                {shown.syllabus.version.regulation ? ` · ${shown.syllabus.version.regulation}` : ''}
                {shown.syllabus.version.course_code ? ` · ${shown.syllabus.version.course_code}` : ''}
              </p>
              {!viewing && <Button size="sm" variant="secondary" icon={<Pencil className="w-3.5 h-3.5" aria-hidden />} onClick={startEdit}>{t('subject.edit_syllabus')}</Button>}
            </div>
            <SyllabusTree units={shown.syllabus.units} readOnly={Boolean(viewing)}
                          topicHref={(id) => `/subjects/${detail.subject.id}/topics/${id}`}
                          onStatus={(topicId, status) => progress.mutate({ topicId, status }, {
                            onError: (err) => notify({ kind: 'error', title: t('subject.progress_failed'), description: (err as Error).message }),
                          })} />
            <SyllabusDetailsCard extras={extrasFrom({ ...shown.syllabus.version, ...shown.syllabus })} />
          </>
        )}
      </div>
      <div className="space-y-6">
        <Card>
          <CardHeader icon={<Target className="w-5 h-5" aria-hidden />} title={t('syllabus.outcomes')} />
          <CardBody className="pt-2">
            {shown?.syllabus?.outcomes.length ? (
              <ul className="space-y-2 text-sm">{shown.syllabus.outcomes.map((o) => (
                <li key={o.id}><span className="font-medium text-nexora-primary">{o.code}</span> {o.description}
                  {o.level && <> <Badge tone="primary" title={o.level}>{levelWord(o.level, t)}</Badge></>}</li>))}</ul>
            ) : <p className="text-sm text-nexora-text-secondary">{t('subject.no_outcomes')}</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={<History className="w-5 h-5" aria-hidden />} title={t('subject.versions')} />
          <CardBody className="pt-2">
            {detail.versions.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('subject.no_versions')}</p> : (
              <ul className="divide-y divide-nexora-border">
                {detail.versions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      v{v.version_no} {v.is_active && <Badge tone="success">{t('subject.current')}</Badge>}
                      <span className="block text-xs text-nexora-text-secondary">
                        {t(`subject.source_${v.source}`)} · {new Date(v.created_at).toLocaleDateString(i18n.language)}
                      </span>
                    </span>
                    {!v.is_active && (
                      <span className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setParams({ version: v.id })}>{t('subject.view')}</Button>
                        <Button size="sm" variant="secondary" loading={activate.isPending && activate.variables === v.id}
                                onClick={() => activate.mutate(v.id, { onSuccess: () => { setParams({}); notify({ kind: 'success', title: t('subject.version_activated', { version: v.version_no }) }); } })}>
                          {t('subject.make_current')}
                        </Button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export function SubjectWorkspacePage() {
  const { t } = useTranslation();
  const { subjectId = '' } = useParams();
  const detail = useSubject(subjectId);
  const [search] = useSearchParams();
  const tabParam = search.get('tab');
  const [focus, setFocus] = useFocusSubject();
  // Opening a subject makes it the focus for every other hub (coverage, materials by topic, Home's next step).
  useEffect(() => {
    if (detail.data && focus && focus !== subjectId) setFocus(subjectId);
  }, [detail.data, focus, subjectId, setFocus]);

  if (detail.isLoading) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-80" /></div>;
  if (detail.isError || !detail.data) return <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />;
  const { subject, syllabus } = detail.data;

  return (
    <>
      <Link to="/subjects" className="mb-3 inline-flex items-center gap-1 text-sm text-nexora-primary hover:underline">
        <ArrowLeft className="w-4 h-4" aria-hidden /> {t('nav.subjects')}
      </Link>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-nexora-primary">{subject.code ?? t('subjects.no_code')}</p>
          <h1 className="text-2xl font-semibold text-nexora-text-main">{subject.name}</h1>
          {subject.description && <p className="mt-1 max-w-2xl text-sm text-nexora-text-secondary">{subject.description}</p>}
        </div>
        {syllabus && <Badge tone="primary">{t('subjects.completed_of', { done: syllabus.completed_count, total: syllabus.topic_count })}</Badge>}
      </header>
      {subject.archived_at && <Alert tone="warning" className="mb-4">{t('subject.archived_notice')}</Alert>}

      <Tabs defaultValue={tabParam === 'files' ? 'materials' : tabParam ?? (syllabus ? 'syllabus' : 'overview')}>
        <TabsList label={subject.name}>
          <TabsTrigger value="overview">{t('subject.tab_overview')}</TabsTrigger>
          <TabsTrigger value="syllabus">{t('subject.tab_syllabus')}</TabsTrigger>
          <TabsTrigger value="materials">{t('subjects.tab_files')}</TabsTrigger>
          {SCOPED_TABS.map((key) => <TabsTrigger key={key} value={key}>{t(`nav.${key}`)}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="overview"><OverviewTab detail={detail.data} /></TabsContent>
        <TabsContent value="syllabus"><SyllabusTab detail={detail.data} /></TabsContent>
        <TabsContent value="materials"><SubjectMaterialsTab subjectId={subject.id} /></TabsContent>
        {SCOPED_TABS.map((key) => {
          const hub = NAV_ITEMS.find((n) => n.key === key)!;
          if (key === 'notes') {
            return <TabsContent key={key} value={key}><SubjectNotes subjectId={subject.id} subjectName={subject.name} /></TabsContent>;
          }
          if (key === 'practice') {
            return <TabsContent key={key} value={key}><SubjectPractice subjectId={subject.id} subjectName={subject.name} /></TabsContent>;
          }
          if (key === 'revision') {
            return <TabsContent key={key} value={key}><SubjectRevision subjectId={subject.id} subjectName={subject.name} /></TabsContent>;
          }
          if (key === 'labs') {
            return <TabsContent key={key} value={key}><SubjectLabs subjectId={subject.id} subjectName={subject.name} /></TabsContent>;
          }
          if (key === 'pathways') {
            return <TabsContent key={key} value={key}><SubjectPathways subjectId={subject.id} /></TabsContent>;
          }
          if (key === 'assistant') {
            return <TabsContent key={key} value={key}><AskCard subjectId={subject.id} subjectName={subject.name} /></TabsContent>;
          }
          return (
            <TabsContent key={key} value={key}>
              <Card><EmptyState icon={<hub.icon className="w-6 h-6" aria-hidden />}
                                title={t(`nav.${key}`)}
                                description={t('subject.scoped_text', { subject: subject.name })} /></Card>
            </TabsContent>
          );
        })}
      </Tabs>
    </>
  );
}
