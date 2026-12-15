/** Pathways › Mind maps: make an AI map of a topic, unit or subject, start an own map, and open saved ones. */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Network, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, ErrorState, Field, IconButton, Input, Select, Skeleton } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { useHubSubject } from '../subjects/hubSubject';
import { useSubject, useSubjects } from '../subjects/hooks';
import { relativeTime } from '../workspace/activity';
import { useConceptMap, useMapActions, useMaps } from './hooks';
import { MapEditor } from './MapEditor';
import type { MapHead, MapLevel } from './types';

const LEVELS: MapLevel[] = ['easy', 'moderate', 'difficult', 'advanced'];

function MapRow({ map, onOpen }: { map: MapHead; onOpen: () => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const { remove } = useMapActions();
  return (
    <li className="flex items-center gap-2 py-2">
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-medium text-nexora-primary hover:underline">{map.title}</span>
        <span className="block text-xs text-nexora-text-secondary">
          {[map.origin === 'ai' ? t(`maps.l_${map.level}`) : '', t('maps.ideas_n', { count: map.node_count }), relativeTime(map.updated_at, i18n.language)].filter(Boolean).join(' · ')}
        </span>
      </button>
      {map.grounding === 'general' && <Badge tone="warning">{t('maps.open_sources')}</Badge>}
      <IconButton label={t('maps.delete_map', { title: map.title })} onClick={() => {
        if (window.confirm(t('maps.confirm_delete', { title: map.title }))) {
          remove.mutate(map.id, { onError: (e) => notify({ kind: 'error', title: (e as Error).message }) });
        }
      }}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
    </li>
  );
}

export function BuildMap({ fixedSubject, onMade }: { fixedSubject?: string; onMade: (id: string) => void }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const subjects = useSubjects();
  const [focus] = useHubSubject('pathways');
  const [subjectId, setSubjectId] = useState(fixedSubject ?? params.get('subject') ?? '');
  const subject = subjectId || focus;
  const detail = useSubject(subject);
  const [unitId, setUnitId] = useState('');
  const asked = params.get('topic');
  const [topicId, setTopicId] = useState('');
  const [level, setLevel] = useState<MapLevel>('moderate');
  const { build } = useMapActions();
  const units = detail.data?.syllabus?.units ?? [];
  const topics = units.find((u) => u.id === unitId)?.topics ?? [];
  useEffect(() => {
    const unit = asked ? units.find((u) => u.topics.some((x) => x.id === asked)) : undefined;
    if (unit && asked) { setUnitId(unit.id); setTopicId(asked); }
    // only when the syllabus arrives or another topic is asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, detail.data]);
  return (
    <Card>
      <CardHeader icon={<Sparkles className="h-5 w-5" aria-hidden />} title={t('maps.build_title')} description={t('maps.build_text')} />
      <CardBody className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {!fixedSubject && (
            <Field label={t('maps.subject')}>{(p) => (
              <Select {...p} value={subject} onChange={(e) => { setSubjectId(e.target.value); setUnitId(''); setTopicId(''); }}>
                <option value="">{t('maps.choose_subject')}</option>
                {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>)}</Field>
          )}
          <Field label={t('maps.unit')}>{(p) => (
            <Select {...p} value={unitId} disabled={!units.length} onChange={(e) => { setUnitId(e.target.value); setTopicId(''); }}>
              <option value="">{t('maps.whole_subject')}</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.number}. {u.title}</option>)}
            </Select>)}</Field>
          <Field label={t('maps.topic')}>{(p) => (
            <Select {...p} value={topicId} disabled={!topics.length} onChange={(e) => setTopicId(e.target.value)}>
              <option value="">{t('maps.whole_unit')}</option>
              {topics.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </Select>)}</Field>
          <Field label={t('maps.level')} hint={t(`maps.lh_${level}`)}>{(p) => (
            <Select {...p} value={level} onChange={(e) => setLevel(e.target.value as MapLevel)}>
              {LEVELS.map((l) => <option key={l} value={l}>{t(`maps.l_${l}`)}</option>)}
            </Select>)}</Field>
        </div>
        <Button loading={build.isPending} disabled={!subject} icon={<Network className="h-4 w-4" aria-hidden />}
          onClick={() => build.mutate({ subject_id: subject, unit_id: topicId ? null : unitId || null, topic_id: topicId || null, level }, { onSuccess: (d) => onMade(d.map.id) })}>
          {build.isPending ? t('maps.building') : t('maps.build')}
        </Button>
        {build.error && <Alert tone="danger">{(build.error as Error).message}</Alert>}
      </CardBody>
    </Card>
  );
}

function NewMap({ subjectId, onMade, onClose }: { subjectId?: string; onMade: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { create } = useMapActions();
  const [title, setTitle] = useState('');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={t('maps.new_map')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
        <Button loading={create.isPending} disabled={!title.trim()} onClick={() => create.mutate({
          title: title.trim(), subject_id: subjectId || null,
          graph: { nodes: [{ id: 'root', label: title.trim(), type: 'own', origin: 'mine', x: 0, y: 0 }], edges: [] },
        }, { onSuccess: (d) => onMade(d.map.id) })}>{t('maps.create')}</Button></>}>
      <Field label={t('maps.main_idea')} error={create.error ? (create.error as Error).message : undefined}>
        {(p) => <Input {...p} autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />}</Field>
    </Dialog>
  );
}

function OpenMap({ id, onClose, onOpen, expand }: { id: string; onClose: () => void; onOpen: (id: string) => void; expand: boolean }) {
  const map = useConceptMap(id);
  if (map.error && !map.data) return <ErrorState error={map.error} onRetry={() => void map.refetch()} />;
  if (!map.data) return <Skeleton className="h-[60vh]" />;
  return <MapEditor key={id} map={map.data.map} onClose={onClose} onOpen={onOpen} expand={expand} />;
}

/** `expand`: map ideas can be expanded from the student's own pages (Pathways Section 2 only). */
export function MapsTab({ subjectId, expand = false }: { subjectId?: string; expand?: boolean }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [making, setMaking] = useState(false);
  const maps = useMaps(subjectId);
  const open = params.get('map');
  const go = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('map', id); else n.delete('map'); return n; });
  if (open) return <OpenMap key={open} id={open} onClose={() => go(null)} onOpen={go} expand={expand} />;
  const rows = maps.data?.maps ?? [];
  const group = (origin: 'ai' | 'mine') => rows.filter((m) => m.origin === origin);
  return (
    <div className="space-y-4">
      {/* making a map reads the syllabus sources, so it is Section 1 only; Section 2 opens and explores maps */}
      {!expand && <BuildMap fixedSubject={subjectId} onMade={go} />}
      {maps.isLoading && <Skeleton className="h-32" />}
      {maps.error && <ErrorState error={maps.error} onRetry={() => void maps.refetch()} />}
      {maps.data && (
        <div className="grid gap-4 md:grid-cols-2">
          {(['ai', 'mine'] as const).map((origin) => (
            <Card key={origin}>
              <CardHeader title={t(origin === 'ai' ? 'maps.ai_maps' : 'maps.my_maps')}
                action={origin === 'mine' ? <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => setMaking(true)}>{t('maps.new_map')}</Button> : undefined} />
              <CardBody className="pt-2">
                {group(origin).length === 0
                  ? <p className="text-sm text-nexora-text-secondary">{t(origin === 'ai' ? 'maps.no_ai_maps' : 'maps.no_my_maps')}</p>
                  : <ul className="divide-y divide-nexora-border">{group(origin).map((m) => <MapRow key={m.id} map={m} onOpen={() => go(m.id)} />)}</ul>}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      {making && <NewMap subjectId={subjectId} onMade={(id) => { setMaking(false); go(id); }} onClose={() => setMaking(false)} />}
    </div>
  );
}
