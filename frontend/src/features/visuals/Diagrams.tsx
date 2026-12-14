/** Diagrams of syllabus topics, drawn from the topic page (18R). The server builds the Mermaid text from checked labels;
 * the shared MermaidDiagram component draws it in strict mode and cleans it again. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { Alert, Button, buttonClass, Card, CardBody, EmptyState, ErrorState, Field, IconButton, Select, Skeleton } from '../../components/ui/primitives';
import { MermaidDiagram } from '../../components/ui/MermaidDiagram';
import { useToast } from '../../components/ui/toast';
import { ApiException } from '../../lib/api';
import type { Level } from '../labs/engine/spec';
import { LevelPicker } from '../labs/ui/parts';
import { useSubject, useSubjects } from '../subjects/hooks';
import { uiLanguage } from './Compare';
import { useDiagrams, useVisualActions } from './hooks';
import type { TopicDiagram } from './types';

export function DiagramCard({ diagram: d, onDelete }: { diagram: TopicDiagram; onDelete?: () => void }) {
  const { t } = useTranslation();
  const name = (id: string) => d.parts.find((p) => p.id === id)?.label ?? d.title;
  const below = new Set(d.links.map((l) => l.target));
  return (
    <Card><CardBody className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-medium text-nexora-text-main">{d.title}</h3>
          <p className="text-xs text-nexora-text-secondary">{t(`visuals.dia.${d.kind}`)} · {t(`labs.level.${d.level}`)}</p>
        </div>
        {onDelete && <IconButton label={t('visuals.dia.delete')} onClick={onDelete}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>}
      </div>
      <MermaidDiagram code={d.code} />
      {d.article_level !== d.level && <p className="text-xs text-nexora-text-secondary">{t('visuals.dia.other_level', { level: t(`labs.level.${d.article_level}`) })}</p>}
      <details className="text-sm text-nexora-text-secondary">
        <summary className="cursor-pointer text-xs">{t('visuals.dia.as_text')}</summary>
        <ul className="mt-2 space-y-1.5">
          {d.parts.map((p) => (
            <li key={p.id}>
              <span className="font-medium text-nexora-text-main">{d.kind === 'parts' && !below.has(p.id) ? `${d.title} → ${p.label}` : p.label}</span>
              {d.links.filter((l) => l.source === p.id).map((l) => <span key={l.target}> → {name(l.target)}{l.label && ` (${l.label})`}</span>)}
              <span className="block text-xs">“{p.quote}”</span>
            </li>
          ))}
        </ul>
      </details>
      <p className="text-xs text-nexora-text-secondary">
        {t('visuals.dia.checked')} <Link to={`/subjects/${d.subject_id}/topics/${d.topic_id}`} className="text-nexora-primary hover:underline">{t('visuals.dia.open_topic')}</Link>
      </p>
    </CardBody></Card>
  );
}

export function DiagramPanel({ subjectId, onSubject, level, onLevel, topicId = '', onTopic }: {
  subjectId: string; onSubject?: (id: string) => void; level: Level; onLevel: (l: Level) => void; topicId?: string; onTopic: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const subjects = useSubjects();
  const subject = useSubject(subjectId);
  const list = useDiagrams(subjectId || undefined);
  const { draw, removeDiagram } = useVisualActions();
  const [kind, setKind] = useState<'flow' | 'parts'>('flow');
  const units = subjectId ? subject.data?.syllabus?.units ?? [] : [];
  const known = units.some((u) => u.topics.some((x) => x.id === topicId));
  const noPage = draw.error instanceof ApiException && draw.error.code === 'NO_ARTICLE';
  const make = () => draw.mutate({ topic_id: topicId, level, kind, language: uiLanguage(i18n.language) });
  const remove = (id: string) => { if (window.confirm(t('visuals.dia.confirm_delete'))) removeDiagram.mutate(id, { onSuccess: () => notify({ kind: 'success', title: t('visuals.dia.deleted') }) }); };
  return (
    <div className="space-y-5">
      <Card><CardBody className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-nexora-text-main">{t('visuals.dia.title')}</h2>
          <p className="text-sm text-nexora-text-secondary">{t('visuals.dia.text')}</p>
        </div>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (known) make(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            {onSubject && (
              <Field label={t('visuals.subject')}>{(p) => (
                <Select {...p} value={subjectId} onChange={(e) => { draw.reset(); onSubject(e.target.value); }}>
                  <option value="">{t('visuals.dia.choose_subject')}</option>
                  {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              )}</Field>
            )}
            <Field label={t('visuals.dia.topic')}>{(p) => (
              <Select {...p} value={known ? topicId : ''} disabled={!units.length} onChange={(e) => { draw.reset(); onTopic(e.target.value); }}>
                <option value="">{t('visuals.dia.choose_topic')}</option>
                {units.map((u) => <optgroup key={u.id} label={u.title}>{u.topics.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</optgroup>)}
              </Select>
            )}</Field>
            <Field label={t('visuals.dia.kind')}>{(p) => (
              <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                <option value="flow">{t('visuals.dia.flow')}</option>
                <option value="parts">{t('visuals.dia.parts')}</option>
              </Select>
            )}</Field>
          </div>
          <LevelPicker value={level} onChange={onLevel} />
          <Button type="submit" loading={draw.isPending} disabled={!known}>{t(draw.isPending ? 'visuals.dia.making' : 'visuals.dia.make')}</Button>
          {draw.isError && (
            <Alert tone={noPage ? 'primary' : 'danger'}>
              {draw.error.message}
              {noPage && <Link to={`/subjects/${subjectId}/topics/${topicId}`} className={buttonClass('secondary', 'sm', 'ml-2')}>{t('visuals.dia.open_topic')}</Link>}
            </Alert>
          )}
        </form>
        {subjectId && subject.data && !units.length && (
          <p className="text-sm text-nexora-text-secondary">{t('visuals.no_syllabus')} <Link to={`/subjects/${subjectId}`} className="text-nexora-primary hover:underline">{t('visuals.add_syllabus')}</Link></p>
        )}
      </CardBody></Card>
      <section className="space-y-3" aria-labelledby="dia-mine">
        <h2 id="dia-mine" className="text-sm font-semibold text-nexora-text-main">{t('visuals.dia.mine')}</h2>
        {list.isPending ? <Skeleton className="h-24" /> : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          : !list.data.diagrams.length ? <Card><EmptyState title={t('visuals.dia.none')} /></Card>
            : list.data.diagrams.map((d) => <DiagramCard key={d.id} diagram={d} onDelete={() => remove(d.id)} />)}
      </section>
    </div>
  );
}
