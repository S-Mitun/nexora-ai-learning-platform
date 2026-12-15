/** The map editor: drawing or list, the concept panel, undo, auto layout, versions, export. An AI map is never changed:
 *  the first save of changes makes the student's own copy. A save never overwrites a newer version. */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronRight, Download, History, List, Network, Plus, Save, Undo2, Wand2 } from 'lucide-react';
import { ApiException } from '../../lib/api';
import { Alert, Badge, Button, Card, CardBody, IconButton, Input, Skeleton } from '../../components/ui/primitives';
import { Dialog, DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { relativeTime } from '../workspace/activity';
import { ConceptPanel, type PanelActions } from './ConceptPanel';
import { download, EDGE_STYLE, fileName, toJson, toMarkdown, toPng } from './exporters';
import { addEdge, addNode, below, EDGE_KINDS, hiddenBy, layout, mergeExpansion, placed, removeEdge, removeNode, renameNode, topicOf, tree } from './graph';
import { useMapActions, useMapVersions } from './hooks';
import type { ConceptMap, MapGraph, MapNode } from './types';

const MapCanvas = lazy(() => import('./MapCanvas'));
const FOLD_FROM = 45; // a map with more ideas opens with its units folded

/** The same map as a nested list: every idea is a button, branches open and close. */
export function MapOutline({ graph, closed, selected, onSelect, onToggle }: {
  graph: MapGraph; closed: ReadonlySet<string>; selected: string | null; onSelect: (id: string) => void; onToggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { roots, children } = useMemo(() => tree(graph), [graph]);
  const row = (n: MapNode) => {
    const kids = children.get(n.id) ?? [];
    const open = !closed.has(n.id);
    return (
      <li key={n.id}>
        <div className="flex items-center gap-1">
          {kids.length ? (
            <button type="button" aria-expanded={open} aria-label={t(open ? 'maps.fold' : 'maps.unfold', { idea: n.label })}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded text-nexora-text-secondary hover:bg-nexora-surface-secondary" onClick={() => onToggle(n.id)}>
              {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
            </button>
          ) : <span className="w-7 shrink-0" aria-hidden />}
          <button type="button" aria-current={n.id === selected || undefined} onClick={() => onSelect(n.id)}
                  className={cn('min-w-0 flex-1 break-words rounded px-2 py-1 text-left text-sm hover:bg-nexora-surface-secondary',
                    n.id === selected && 'bg-nexora-surface-highlight font-medium text-nexora-primary')}>
            {n.label} <span className="text-xs text-nexora-text-secondary">{t(`maps.type_${n.type}`)}</span>
          </button>
        </div>
        {kids.length > 0 && open && <ul className="ml-3 border-l border-nexora-border pl-1">{kids.map(row)}</ul>}
      </li>
    );
  };
  return <ul className="max-h-[60vh] overflow-y-auto rounded-xl border border-nexora-border p-2" aria-label={t('maps.list_view')} data-testid="map-outline">{roots.map(row)}</ul>;
}

function Legend() {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-nexora-text-secondary" aria-label={t('maps.legend')}>
      {EDGE_KINDS.map((k) => (
        <li key={k} className="inline-flex items-center gap-1">
          <svg width="28" height="8" aria-hidden><line x1="0" y1="4" x2="28" y2="4" stroke={EDGE_STYLE[k].colour} strokeWidth="2" strokeDasharray={EDGE_STYLE[k].dash} /></svg>
          {t(`maps.kind_${k}`)}
        </li>
      ))}
    </ul>
  );
}

function Versions({ map, dirty, onRestored, onClose }: { map: ConceptMap; dirty: boolean; onRestored: (m: ConceptMap) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const list = useMapVersions(map.id, true);
  const { restore } = useMapActions();
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={t('maps.versions')} description={t('maps.versions_text')}>
      {list.isLoading && <Skeleton className="h-24" />}
      {dirty && <Alert tone="warning" className="mb-2">{t('maps.restore_unsaved')}</Alert>}
      <ul className="max-h-80 divide-y divide-nexora-border overflow-y-auto text-sm">
        {list.data?.versions.map((v) => (
          <li key={v.rev} className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1 truncate">{t('maps.version_n', { n: v.rev })} · {v.title}
              <span className="block text-xs text-nexora-text-secondary">{relativeTime(v.saved_at, i18n.language)}</span></span>
            {v.rev === list.data.rev ? <Badge tone="success">{t('maps.version_now')}</Badge> : (
              <Button size="sm" variant="secondary" loading={restore.isPending && restore.variables?.rev === v.rev}
                onClick={() => restore.mutate({ id: map.id, rev: v.rev }, {
                  onSuccess: (d) => { onRestored(d.map); notify({ kind: 'success', title: t('maps.restored', { n: v.rev }) }); onClose(); },
                  onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
                })}>{t('maps.restore')}</Button>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** What went into an AI map, in plain words (and what was thrown out). */
function Report({ map }: { map: ConceptMap }) {
  const { t } = useTranslation();
  const r = map.report ?? {};
  if (map.origin !== 'ai') return null;
  const dropped = Object.values(r.rejected ?? {}).reduce((a, b) => a + b, 0);
  return (
    <p className="text-xs text-nexora-text-secondary">
      {[t(`maps.ground_${map.grounding}`), r.ai === 'used' ? t('maps.report_kept', { count: r.kept ?? 0 })
        : r.ai === 'no_passages' || r.ai === 'not_configured' ? t(`maps.report_${r.ai}`) : '',
        dropped ? t('maps.report_dropped', { count: dropped }) : '', r.level_match === 'nearest' ? t('maps.report_nearest') : ''].filter(Boolean).join(' ')}
    </p>
  );
}

/** `expand`: ideas can be expanded from the student's own pages (Pathways Section 2 only). */
export function MapEditor({ map, onClose, onOpen, expand: canExpand = false }: {
  map: ConceptMap; onClose: () => void; onOpen: (id: string) => void; expand?: boolean;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { create, save, expand } = useMapActions();
  const start = useCallback((m: ConceptMap) => (placed(m.graph) ? m.graph : layout(m.graph)), []);
  const [graph, setGraph] = useState<MapGraph>(() => start(map));
  const [title, setTitle] = useState(map.title);
  const [rev, setRev] = useState(map.rev);
  const [past, setPast] = useState<MapGraph[]>([]);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<'draw' | 'list'>('draw');
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(map.graph.nodes.length > FOLD_FROM ? map.graph.nodes.filter((n) => n.type === 'unit').map((n) => n.id) : []));
  const [versions, setVersions] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [adding, setAdding] = useState('');
  const isAi = map.origin === 'ai';

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = useCallback((next: MapGraph | ((g: MapGraph) => MapGraph)) => {
    const after = typeof next === 'function' ? next(graph) : next;
    if (after === graph) return;
    setPast((p) => [...p.slice(-29), graph]);
    setDirty(true);
    setGraph(after);
  }, [graph]);
  const undo = () => {
    const last = past[past.length - 1];
    if (last) { setPast(past.slice(0, -1)); setGraph(last); setDirty(true); }
  };

  const hidden = useMemo(() => hiddenBy(graph, closed), [graph, closed]);
  const folded = useMemo(() => new Map([...closed].map((id) => [id, below(graph, id).size])), [graph, closed]);
  const toggle = useCallback((id: string) => setClosed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const node = graph.nodes.find((n) => n.id === selected) ?? null;

  const asCopy = (copyTitle: string) => create.mutate({ title: copyTitle, graph, copied_from: map.id }, {
    onSuccess: (d) => { setDirty(false); notify({ kind: 'success', title: t('maps.saved_copy') }); onOpen(d.map.id); },
    onError: (e) => notify({ kind: 'error', title: t('maps.save_failed'), description: (e as Error).message }),
  });
  const onSave = () => {
    if (isAi) { asCopy(title.trim() || map.title); return; }
    save.mutate({ id: map.id, base_rev: rev, title: title.trim() || map.title, graph }, {
      onSuccess: (d) => { setRev(d.map.rev); setGraph(d.map.graph); setDirty(false); setConflict(false); notify({ kind: 'success', title: t('maps.saved', { n: d.map.rev }) }); },
      onError: (e) => {
        if (e instanceof ApiException && e.code === 'MAP_CHANGED') setConflict(true);
        else notify({ kind: 'error', title: t('maps.save_failed'), description: (e as Error).message });
      },
    });
  };
  const leave = () => { if (!dirty || window.confirm(t('maps.leave_unsaved'))) onClose(); };

  const actions: PanelActions = {
    select: setSelected,
    rename: (id, label) => change((g) => renameNode(g, id, label)),
    note: (id, text) => { setDirty(true); setGraph((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, note: text } : n)) })); },
    add: (parentId, label) => {
      const made = addNode(graph, label, parentId);
      change(made.graph);
      setClosed((c) => { const n = new Set(c); n.delete(parentId); return n; });
      setSelected(made.id);
    },
    link: (a, b, kind) => change((g) => addEdge(g, a, b, kind)),
    remove: (id) => { change((g) => removeNode(g, id)); setSelected(null); },
    removeEdge: (id) => change((g) => removeEdge(g, id)),
    more: (id) => {
      const n = graph.nodes.find((x) => x.id === id);
      if (!n) return;
      expand.mutate({ label: n.label, topic_id: topicOf(graph, id, map.topic_id), subject_id: map.subject_id, level: map.level }, {
        onSuccess: (found) => {
          const merged = mergeExpansion(graph, id, found);
          if (merged.graph.edges.length > graph.edges.length) change(merged.graph);
          notify({ kind: merged.added ? 'success' : 'info', title: merged.added ? t('maps.found_more', { count: merged.added }) : t('maps.found_none') });
        },
        onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
      });
    },
  };

  const exportAs = async (how: 'png' | 'json' | 'md') => {
    const name = title.trim() || map.title;
    try {
      if (how === 'json') download(new Blob([toJson(name, graph)], { type: 'application/json' }), fileName(name, 'json'));
      else if (how === 'md') download(new Blob([toMarkdown(name, graph, t)], { type: 'text/markdown;charset=utf-8' }), fileName(name, 'md'));
      else {
        const shown = { nodes: graph.nodes.filter((n) => !hidden.has(n.id)), edges: graph.edges };
        download(await toPng(name, shown, t), fileName(name, 'png'));
      }
    } catch {
      notify({ kind: 'error', title: t('maps.export_failed') });
    }
  };

  return (
    <section className="space-y-4" aria-label={title}
             onKeyDown={(e) => {
               const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
               if (typing) return;
               if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
               else if (e.key === 'Delete' && selected) { e.preventDefault(); actions.remove(selected); }
             }}>
      <div className="flex flex-wrap items-center gap-2">
        <IconButton label={t('maps.back')} onClick={leave}><ArrowLeft className="h-4 w-4" aria-hidden /></IconButton>
        <Input aria-label={t('maps.title')} className="w-full max-w-sm font-medium sm:w-80" maxLength={200} value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
        <Badge tone={isAi ? 'primary' : 'neutral'}>{isAi ? t('maps.ai_map') : t('maps.my_map')}</Badge>
        {isAi && <Badge>{t(`maps.l_${map.level}`)}</Badge>}
        {dirty && <Badge tone="warning">{t('maps.unsaved')}</Badge>}
        <span className="flex-1" />
        <Button icon={<Save className="h-4 w-4" aria-hidden />} loading={save.isPending || create.isPending} disabled={!dirty} onClick={onSave}>{isAi ? t('maps.save_copy') : t('maps.save')}</Button>
      </div>
      <Report map={map} />
      {conflict && (
        <Alert tone="warning" title={t('maps.conflict')}>
          <p>{t('maps.conflict_text')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => { setConflict(false); asCopy(t('maps.copy_of', { title })); }}>{t('maps.keep_both')}</Button>
            <Button size="sm" variant="ghost" onClick={() => { if (window.confirm(t('maps.leave_unsaved'))) { setDirty(false); onClose(); } }}>{t('maps.drop_mine')}</Button>
          </div>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-nexora-border p-0.5" role="group" aria-label={t('maps.view')}>
          <Button size="sm" variant={view === 'draw' ? 'primary' : 'ghost'} aria-pressed={view === 'draw'} icon={<Network className="h-3.5 w-3.5" aria-hidden />} onClick={() => setView('draw')}>{t('maps.draw_view')}</Button>
          <Button size="sm" variant={view === 'list' ? 'primary' : 'ghost'} aria-pressed={view === 'list'} icon={<List className="h-3.5 w-3.5" aria-hidden />} onClick={() => setView('list')}>{t('maps.list_view')}</Button>
        </div>
        <Button size="sm" variant="secondary" icon={<Undo2 className="h-3.5 w-3.5" aria-hidden />} disabled={!past.length} onClick={undo}>{t('maps.undo')}</Button>
        <Button size="sm" variant="secondary" icon={<Wand2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => change(layout(graph))}>{t('maps.arrange')}</Button>
        <Button size="sm" variant="secondary" icon={<History className="h-3.5 w-3.5" aria-hidden />} onClick={() => setVersions(true)}>{t('maps.versions')}</Button>
        <DropdownMenu>
          <DropdownTrigger asChild><Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" aria-hidden />}>{t('maps.export')}</Button></DropdownTrigger>
          <DropdownContent align="start">
            <DropdownItem onSelect={() => void exportAs('png')}>{t('maps.export_png')}</DropdownItem>
            <DropdownItem onSelect={() => void exportAs('md')}>{t('maps.export_md')}</DropdownItem>
            <DropdownItem onSelect={() => void exportAs('json')}>{t('maps.export_json')}</DropdownItem>
          </DropdownContent>
        </DropdownMenu>
        <form className="flex min-w-[14rem] flex-1 gap-1" onSubmit={(e) => {
          e.preventDefault();
          if (!adding.trim()) return;
          const made = addNode(graph, adding, selected ?? undefined);
          change(made.graph);
          setAdding('');
        }}>
          <Input className="h-8 text-xs" aria-label={t('maps.idea_name')} maxLength={200} value={adding} onChange={(e) => setAdding(e.target.value)}
                 placeholder={node ? t('maps.add_under', { idea: node.label }) : t('maps.idea_name')} />
          <IconButton type="submit" variant="secondary" className="h-8 w-8" label={t('maps.add_idea')} disabled={!adding.trim()}><Plus className="h-4 w-4" aria-hidden /></IconButton>
        </form>
      </div>

      <div className={cn('grid gap-4', node && 'lg:grid-cols-[minmax(0,1fr)_22rem]')}>
        <div className="min-w-0 space-y-2">
          {graph.nodes.length === 0 ? (
            <Card><CardBody className="text-sm text-nexora-text-secondary">{t('maps.empty_map')}</CardBody></Card>
          ) : view === 'draw' ? (
            <Suspense fallback={<Skeleton className="h-[60vh]" />}>
              <MapCanvas graph={graph} hidden={hidden} closed={folded} selected={selected} label={title} onSelect={setSelected} onToggle={toggle}
                onMove={(id, x, y) => change((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) }))}
                onConnect={(a, b) => change((g) => addEdge(g, a, b, 'related'))} />
            </Suspense>
          ) : <MapOutline graph={graph} closed={closed} selected={selected} onSelect={setSelected} onToggle={toggle} />}
          <Legend />
          {view === 'draw' && <p className="text-xs text-nexora-text-secondary">{t('maps.help')}</p>}
        </div>
        {node && (
          <ConceptPanel key={node.id} graph={graph} node={node} topicId={topicOf(graph, node.id, map.topic_id)} subjectId={map.subject_id} busy={expand.isPending} actions={actions} expand={canExpand} />
        )}
      </div>
      {versions && <Versions map={map} dirty={dirty} onClose={() => setVersions(false)}
        onRestored={(m) => { setGraph(start(m)); setTitle(m.title); setRev(m.rev); setPast([]); setDirty(false); setSelected(null); }} />}
    </section>
  );
}
