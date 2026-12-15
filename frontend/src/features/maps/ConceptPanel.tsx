/** Everything about the chosen idea: what it is and where it comes from, the student's own pages, notes, questions and
 *  cards, its links, and the editing actions (all usable from the keyboard). */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpenText, ExternalLink, FileText, Layers, Link2, ListChecks, Pencil, Plus, Quote, Sparkles, Trash2, X } from 'lucide-react';
import { Badge, Button, buttonClass, Card, CardBody, IconButton, Input, Select, Skeleton, Textarea } from '../../components/ui/primitives';
import { Markdown } from '../../components/ui/Markdown';
import { safeUrl } from '../../lib/safeUrl';
import { fileLink } from '../materials/links';
import { DRAW_KINDS, TREE_KINDS } from './graph';
import { edgeSentence } from './exporters';
import { useConcept } from './hooks';
import type { EdgeKind, MapEdge, MapGraph, MapNode, Proof } from './types';

/** The exact words from the student's page (or an open source) that prove an idea or a link. */
export function ProofList({ proofs }: { proofs?: Proof[] | null }) {
  const { t } = useTranslation();
  if (!proofs?.length) return null;
  return (
    <ul className="space-y-2">
      {proofs.map((p, i) => (
        <li key={`${p.chunk_ids.join()}-${i}`} className="rounded-lg border-l-4 border-nexora-border bg-nexora-surface-subtle px-3 py-2 text-xs">
          <p className="flex gap-1 text-nexora-text-main"><Quote className="mt-0.5 h-3 w-3 shrink-0 text-nexora-primary" aria-hidden /><span className="break-words">{p.quote}</span></p>
          {p.material_id ? (
            <Link to={fileLink(p.material_id, p.page_from)} className="mt-1 inline-flex items-center gap-1 text-nexora-primary hover:underline">
              <FileText className="h-3 w-3" aria-hidden />{p.title || t('maps.your_file')}{p.page_from ? ` · ${t('maps.page_n', { page: p.page_from })}` : ''}
            </Link>
          ) : safeUrl(p.url) ? (
            <a href={safeUrl(p.url)} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-flex items-center gap-1 text-nexora-primary hover:underline">
              <ExternalLink className="h-3 w-3" aria-hidden />{p.title || p.url}{p.license ? ` (${p.license})` : ''}
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Connection({ edge, graph, node, onSelect, onRemove }: {
  edge: MapEdge; graph: MapGraph; node: MapNode; onSelect: (id: string) => void; onRemove: (id: string) => void;
}) {
  const { t } = useTranslation();
  const name = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? '';
  const other = edge.source === node.id ? edge.target : edge.source;
  const sentence = edgeSentence(edge.kind, name(edge.source), name(edge.target), t);
  return (
    <li className="rounded-lg border border-nexora-border p-2 text-sm">
      <div className="flex items-start gap-2">
        <button type="button" className="min-w-0 flex-1 text-left text-nexora-text-main hover:text-nexora-primary" onClick={() => onSelect(other)}>{sentence}</button>
        <IconButton label={t('maps.remove_link', { link: sentence })} className="h-7 w-7" onClick={() => onRemove(edge.id)}><X className="h-3.5 w-3.5" aria-hidden /></IconButton>
      </div>
      <p className="mt-0.5 text-xs text-nexora-text-secondary">
        {edge.origin === 'syllabus' && edge.kind === 'prerequisite' ? t('maps.from_order') : t(`maps.origin_${edge.origin}`)}
        {edge.confidence ? ` · ${t(`maps.sure_${edge.confidence}`)}` : ''}
      </p>
      {edge.evidence?.length ? (
        <details className="mt-1 text-xs"><summary className="cursor-pointer text-nexora-primary">{t('maps.show_quote')}</summary><div className="mt-1"><ProofList proofs={edge.evidence} /></div></details>
      ) : null}
    </li>
  );
}

export interface PanelActions {
  select: (id: string | null) => void;
  rename: (id: string, label: string) => void;
  note: (id: string, text: string) => void;
  add: (parentId: string, label: string) => void;
  link: (source: string, target: string, kind: EdgeKind) => void;
  remove: (id: string) => void;
  removeEdge: (id: string) => void;
  more: (id: string) => void;
}

/** `expand`: offer "Find more ideas", which reads the student's own pages (Pathways Section 2 only). */
export function ConceptPanel({ graph, node, topicId, subjectId, busy, actions, expand = false }: {
  graph: MapGraph; node: MapNode; topicId: string | null; subjectId: string | null; busy: boolean; actions: PanelActions;
  expand?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = ['ta', 'te'].includes(i18n.language) ? i18n.language : 'en';
  const info = useConcept(topicId, node.label, lang);
  const [mode, setMode] = useState<'' | 'rename' | 'add' | 'link'>('');
  const [text, setText] = useState('');
  const [kind, setKind] = useState<EdgeKind>('part_of');
  const [target, setTarget] = useState('');
  useEffect(() => { setMode(''); setText(''); setTarget(''); }, [node.id]);
  const edges = graph.edges.filter((e) => e.source === node.id || e.target === node.id);
  const subject = info.data?.topic?.subject_id ?? subjectId;
  const practice = `/practice?${new URLSearchParams({ ...(subject ? { subject } : {}), ...(topicId ? { topic: topicId } : {}) }).toString()}`;
  const open = (next: typeof mode, value = '') => { setMode(mode === next ? '' : next); setText(value); };
  const submit = () => {
    if (mode === 'rename' && text.trim()) actions.rename(node.id, text);
    if (mode === 'add' && text.trim()) actions.add(node.id, text);
    if (mode === 'link' && target) actions.link(node.id, target, kind);
    setMode(''); setText(''); setTarget('');
  };
  const pages = info.data?.pages ?? [];

  return (
    <Card data-testid="concept-panel">
      <CardBody className="space-y-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="break-words font-semibold text-nexora-text-main">{node.label}</h3>
            <p className="mt-1 flex flex-wrap gap-1 text-xs"><Badge tone="primary">{t(`maps.type_${node.type}`)}</Badge><Badge>{t(`maps.origin_${node.origin}`)}</Badge></p>
          </div>
          <IconButton label={t('common.close')} onClick={() => actions.select(null)}><X className="h-4 w-4" aria-hidden /></IconButton>
        </div>

        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="secondary" aria-expanded={mode === 'add'} icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => open('add')}>{t('maps.add_idea')}</Button>
          <Button size="sm" variant="secondary" aria-expanded={mode === 'rename'} icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => open('rename', node.label)}>{t('maps.rename')}</Button>
          <Button size="sm" variant="secondary" aria-expanded={mode === 'link'} icon={<Link2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => open('link')}>{t('maps.link_to')}</Button>
          {expand && node.type !== 'paper' && (
            <Button size="sm" variant="secondary" loading={busy} disabled={!subjectId} icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />} onClick={() => actions.more(node.id)}>{t('maps.more_ideas')}</Button>
          )}
          <Button size="sm" variant="ghost" className="text-nexora-danger" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => actions.remove(node.id)}>{t('maps.delete')}</Button>
        </div>
        {(mode === 'rename' || mode === 'add') && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Input autoFocus aria-label={mode === 'rename' ? t('maps.new_name') : t('maps.idea_name')} placeholder={mode === 'rename' ? t('maps.new_name') : t('maps.idea_name')}
                   value={text} maxLength={200} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" disabled={!text.trim()}>{t('maps.ok')}</Button>
          </form>
        )}
        {mode === 'link' && (
          <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Select aria-label={t('maps.link_kind')} value={kind} onChange={(e) => setKind(e.target.value as EdgeKind)}>
              {DRAW_KINDS.map((k) => <option key={k} value={k}>{edgeSentence(k, node.label, '...', t)}</option>)}
            </Select>
            <Select aria-label={t('maps.link_target')} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">{t('maps.link_target')}</option>
              {graph.nodes.filter((n) => n.id !== node.id).map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
            </Select>
            <Button type="submit" disabled={!target}>{t('maps.ok')}</Button>
          </form>
        )}

        {safeUrl(node.url) && (
          <a href={safeUrl(node.url)} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-sm text-nexora-primary hover:underline">
            <ExternalLink className="h-4 w-4" aria-hidden />{t('maps.open_paper')}
          </a>
        )}
        {node.evidence?.length ? <section className="space-y-1"><h4 className="text-xs font-medium text-nexora-text-secondary">{t('maps.proof')}</h4><ProofList proofs={node.evidence} /></section> : null}

        {info.isLoading && <Skeleton className="h-20" />}
        {info.data && node.type !== 'paper' && (
          <>
            <section className="space-y-1 text-sm">
              <h4 className="text-xs font-medium text-nexora-text-secondary">{t('maps.explanation')}</h4>
              {info.data.explanation ? (
                <>
                  <Markdown text={info.data.explanation.text} className="text-sm" />
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {info.data.explanation.sources.map((s) => (
                      <li key={s.id}>{s.material_id
                        ? <Link to={fileLink(s.material_id, s.page)} className="text-nexora-primary hover:underline">{s.id}: {s.title}{s.page ? ` · ${t('maps.page_n', { page: s.page })}` : ''}</Link>
                        : safeUrl(s.url) ? <a href={safeUrl(s.url)} target="_blank" rel="noopener noreferrer nofollow" className="text-nexora-primary hover:underline">{s.id}: {s.title}</a> : null}</li>
                    ))}
                  </ul>
                </>
              ) : <p className="text-nexora-text-secondary">{info.data.has_article ? t('maps.no_explanation') : t('maps.no_article')}</p>}
              {info.data.topic && subject && (
                <Link to={`/subjects/${subject}/topics/${info.data.topic.id}`} className="inline-flex items-center gap-1 text-nexora-primary hover:underline">
                  <BookOpenText className="h-4 w-4" aria-hidden />{t('maps.open_topic', { topic: info.data.topic.title })}
                </Link>
              )}
            </section>
            {pages.length > 0 && (
              <section className="space-y-1 text-sm">
                <h4 className="text-xs font-medium text-nexora-text-secondary">{t('maps.pages')}</h4>
                <ul className="space-y-1">{pages.map((p) => (
                  <li key={p.material_id}><Link to={fileLink(p.material_id, p.page_from)} className="inline-flex items-center gap-1 text-nexora-primary hover:underline">
                    <FileText className="h-4 w-4" aria-hidden />{p.title || t('maps.your_file')}{p.page_from ? ` · ${t('maps.page_n', { page: p.page_to && p.page_to !== p.page_from ? `${p.page_from}-${p.page_to}` : p.page_from })}` : ''}</Link></li>))}</ul>
              </section>
            )}
            {info.data.notes.length > 0 && (
              <section className="space-y-1 text-sm">
                <h4 className="text-xs font-medium text-nexora-text-secondary">{t('maps.notes')}</h4>
                <ul className="space-y-1">{info.data.notes.map((n) => <li key={n.id}><Link to={`/notes?section=2&note=${n.id}`} className="text-nexora-primary hover:underline">{n.title}</Link></li>)}</ul>
              </section>
            )}
            {topicId && (
              <div className="flex flex-wrap gap-2">
                <Link to={practice} className={buttonClass('secondary', 'sm')}><ListChecks className="h-3.5 w-3.5" aria-hidden />{t('maps.practise', { count: info.data.practice_questions })}</Link>
                <Link to="/revision" className={buttonClass('secondary', 'sm')}><Layers className="h-3.5 w-3.5" aria-hidden />{t('maps.revise', { count: info.data.revision_cards })}</Link>
              </div>
            )}
          </>
        )}

        <section className="space-y-1">
          <label htmlFor={`note-${node.id}`} className="text-xs font-medium text-nexora-text-secondary">{t('maps.my_note')}</label>
          <Textarea id={`note-${node.id}`} rows={2} className="min-h-[3.5rem]" maxLength={1000} value={node.note ?? ''} onChange={(e) => actions.note(node.id, e.target.value)} />
        </section>

        {edges.length > 0 && (
          <section className="space-y-1">
            <h4 className="text-xs font-medium text-nexora-text-secondary">{t('maps.links')}</h4>
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {[...edges].sort((a, b) => Number(TREE_KINDS.has(a.kind)) - Number(TREE_KINDS.has(b.kind))).map((e) => (
                <Connection key={e.id} edge={e} graph={graph} node={node} onSelect={actions.select} onRemove={actions.removeEdge} />
              ))}
            </ul>
          </section>
        )}
      </CardBody>
    </Card>
  );
}
