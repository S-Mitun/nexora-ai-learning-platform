/** Articles hub (/notes, HUB_SPECIFICATIONS #7, 14R). Section 1: one article per syllabus topic and level, with its
 *  sources. Section 2: the notes studio, "What knowledge have I created?": the student's own notes, by topic. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Download, FileText, History, NotebookPen, Pin, PinOff, Printer, Search, Sparkles, StickyNote, Trash2, Workflow } from 'lucide-react';
import { Badge, Button, Card, CardBody, EmptyState, Input, Select, Skeleton, Textarea } from '../../components/ui/primitives';
import { HubFrame } from '../../app/shell/HubFrame';
import { TopicArticle } from '../knowledge/TopicArticle';
import { Dialog } from '../../components/ui/overlays';
import { CiteContext, Markdown } from '../../components/ui/Markdown';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { LANGUAGES } from '../../i18n';
import { useSubject, useSubjects } from '../subjects/hooks';
import { relativeTime } from '../workspace/activity';
import type { ArticleLevel, ChatSource, Language, Note, NoteFormat } from '../../types';
import { useNote, useNoteActions, useNotes, useNoteVersions } from './hooks';
import { NoteToCards } from '../revision/NoteToCards';
import { fileLink } from '../materials/links';
import { openOutside } from '../../lib/safeUrl';

const FORMATS: NoteFormat[] = ['detailed', 'revision', 'summary', 'glossary', 'formulas', 'comparison', 'examples'];
const KIND_TONE = { mine: 'neutral', quick: 'neutral', ai: 'primary', answer: 'success' } as const;

function useTopics(subjectId: string | null | undefined) {
  const subject = useSubject(subjectId ?? '');
  return useMemo(() => (subject.data?.syllabus?.units ?? []).flatMap((u) => u.topics.map((tp) => ({ ...tp, unit: u.number }))),
    [subject.data]);
}

function where(s: ChatSource, t: (k: string) => string) {
  if (s.kind === 'open') return `${s.title ?? ''} · ${s.source === 'arxiv' ? 'arXiv' : 'Wikipedia'}`;
  const slides = s.kind === 'pptx' || s.kind === 'ppt';
  const one = s.page_from === s.page_to;
  const unit = t(`assistant.${slides ? (one ? 'slide' : 'slides') : (one ? 'page' : 'pages')}`);
  return `${s.title ?? ''} · ${unit} ${one ? s.page_from : `${s.page_from}-${s.page_to}`}`;
}

// ---------------------------------------------------------------------------------------------------- AI notes
function GenerateDialog({ open, onOpenChange, subjectId, onMade }: {
  open: boolean; onOpenChange: (v: boolean) => void; subjectId: string; onMade: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const subjects = useSubjects();
  const { generate } = useNoteActions();
  const [subject, setSubject] = useState(subjectId);
  const [topic, setTopic] = useState('');
  const [format, setFormat] = useState<NoteFormat>('revision');
  const [language, setLanguage] = useState<Language>((['ta', 'te'].includes(i18n.language) ? i18n.language : 'en') as Language);
  const topics = useTopics(subject);
  useEffect(() => { if (open) { setSubject(subjectId); setTopic(''); } }, [open, subjectId]);
  const make = () => generate.mutate({ subject_id: subject || null, topic_id: topic || null, format, language }, {
    onSuccess: (data) => { onOpenChange(false); onMade(data.note.id); },
    onError: (err) => notify({ kind: 'error', title: t('notes.gen_title'), description: (err as Error).message }),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('notes.gen_title')}
            footer={<Button onClick={make} loading={generate.isPending} disabled={!subject}>{t('notes.make')}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs font-medium text-nexora-text-secondary">{t('notes.subject')}
          <Select value={subject} onChange={(e) => { setSubject(e.target.value); setTopic(''); }}>
            <option value="">-</option>
            {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
        <label className="space-y-1 text-xs font-medium text-nexora-text-secondary">{t('notes.topic')}
          <Select value={topic} disabled={!subject || !topics.length} onChange={(e) => setTopic(e.target.value)}>
            <option value="">{t('notes.no_topic')}</option>
            {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.unit}. {tp.title}</option>)}
          </Select>
        </label>
        <label className="space-y-1 text-xs font-medium text-nexora-text-secondary">{t('notes.format')}
          <Select value={format} onChange={(e) => setFormat(e.target.value as NoteFormat)}>
            {FORMATS.map((f) => <option key={f} value={f}>{t(`notes.f_${f}`)}</option>)}
          </Select>
        </label>
        <label className="space-y-1 text-xs font-medium text-nexora-text-secondary">{t('notes.language')}
          <Select value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
            {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.native}</option>)}
          </Select>
        </label>
      </div>
      {generate.isPending && <p className="mt-3 text-sm text-nexora-text-secondary" aria-live="polite">{t('notes.making')}</p>}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------- versions
function VersionsDialog({ note, open, onOpenChange }: { note: Note; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const versions = useNoteVersions(note.id, open);
  const { restore } = useNoteActions();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('notes.versions')}>
      {versions.isLoading ? <Skeleton className="h-24" /> : !versions.data?.versions.length ? (
        <p className="text-sm text-nexora-text-secondary">{t('notes.no_versions')}</p>
      ) : (
        <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
          {versions.data.versions.map((v) => (
            <li key={v.id} className="rounded-lg border border-nexora-border p-3">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{v.title}</span>
                <span className="text-xs text-nexora-text-secondary">{relativeTime(v.created_at, i18n.language)}</span>
                <Button size="sm" variant="secondary" loading={restore.isPending} onClick={() => restore.mutate(
                  { id: note.id, versionId: v.id },
                  { onSuccess: () => { notify({ kind: 'success', title: t('notes.restored') }); onOpenChange(false); } },
                )}>{t('notes.restore')}</Button>
              </div>
              <p className="mt-1 line-clamp-3 text-xs text-nexora-text-secondary">{v.body}</p>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------- editor
function Editor({ note, onDeleted, onDirty }: { note: Note; onDeleted: () => void; onDirty: (dirty: boolean) => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const subjects = useSubjects();
  const { update, remove } = useNoteActions();
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [mode, setMode] = useState<'write' | 'preview'>(note.body ? 'preview' : 'write');
  const [showVersions, setShowVersions] = useState(false);
  const topics = useTopics(note.subject_id);
  // What the server has: the loaded note, or what was just saved (the note reloads a moment later).
  const [saved, setSaved] = useState({ title: note.title, body: note.body });
  useEffect(() => {
    setTitle(note.title); setBody(note.body); setSaved({ title: note.title, body: note.body });
  }, [note.id, note.title, note.body]);
  const dirty = title !== saved.title || body !== saved.body;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const save = () => {
    if (!dirty || !title.trim()) return;
    const sent = { title: title.trim(), body };
    update.mutate({ id: note.id, ...sent }, {
      onSuccess: () => {
        setSaved(sent);
        setTitle((now) => (now.trim() === sent.title ? sent.title : now));
        notify({ kind: 'success', title: t('notes.saved') });
      },
      onError: (err) => notify({ kind: 'error', title: t('notes.unsaved'), description: (err as Error).message }),
    });
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  };
  const byRef = Object.fromEntries(note.sources.map((s) => [s.ref, s]));
  const cite = {
    known: (ref: string) => ref in byRef,
    label: (ref: string) => (byRef[ref] ? where(byRef[ref], t) : ref),
    onCite: (ref: string) => {
      const s = byRef[ref];
      if (!s) return;
      if (s.kind === 'open') { openOutside(s.url); return; }
      if (s.material_id) navigate(fileLink(s.material_id, s.page_from));
    },
  };
  // A starter diagram at the cursor (Mermaid flowchart); Preview draws it.
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const insertDiagram = () => {
    const box = editorRef.current;
    const at = box ? box.selectionEnd : body.length;
    const before = body.slice(0, at);
    const block = `${before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : ''}${t('notes.diagram_template')}\n`;
    const next = before + block + body.slice(at);
    setBody(next);
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(at + block.length, at + block.length);
    });
  };
  const download = () => {
    const blob = new Blob([`# ${title}\n\n${body}\n`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'note'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Card className="flex min-h-[70vh] flex-col" onKeyDown={onKey}>
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-nexora-border p-3">
        <Badge tone={KIND_TONE[note.kind]}>{t(`notes.kind_${note.kind}`)}</Badge>
        {dirty && <span className="text-xs text-nexora-warning">{t('notes.unsaved')}</span>}
        <div className="ml-auto flex flex-wrap gap-1">
          <Button size="sm" onClick={save} disabled={!dirty || !title.trim()} loading={update.isPending}>{t('notes.save')}</Button>
          <Button size="sm" variant="ghost" icon={note.pinned ? <PinOff className="h-3.5 w-3.5" aria-hidden /> : <Pin className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => update.mutate({ id: note.id, pinned: !note.pinned })}>{note.pinned ? t('notes.unpin') : t('notes.pin')}</Button>
          <NoteToCards noteId={note.id} disabled={dirty || !note.body.trim()} />
          <Button size="sm" variant="ghost" icon={<History className="h-3.5 w-3.5" aria-hidden />} onClick={() => setShowVersions(true)}>{t('notes.versions')}</Button>
          <Button size="sm" variant="ghost" icon={<Download className="h-3.5 w-3.5" aria-hidden />} onClick={download}>{t('notes.export_md')}</Button>
          <Button size="sm" variant="ghost" icon={<Printer className="h-3.5 w-3.5" aria-hidden />} onClick={() => window.print()}>{t('notes.print')}</Button>
          <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => {
            if (!window.confirm(t('notes.delete_confirm'))) return;
            remove.mutate(note.id, { onSuccess: () => { notify({ kind: 'success', title: t('notes.deleted') }); onDeleted(); } });
          }}>{t('notes.delete')}</Button>
        </div>
      </div>
      <div className="flex-1 space-y-3 p-4">
        <Input aria-label={t('notes.title')} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)}
               className="text-lg font-semibold" />
        <div className="no-print grid gap-2 sm:grid-cols-2">
          <Select aria-label={t('notes.subject')} value={note.subject_id ?? ''}
                  onChange={(e) => update.mutate({ id: note.id, subject_id: e.target.value || null, topic_id: null })}>
            <option value="">{t('notes.no_subject')}</option>
            {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Select aria-label={t('notes.topic')} value={note.topic_id ?? ''} disabled={!note.subject_id || !topics.length}
                  onChange={(e) => update.mutate({ id: note.id, topic_id: e.target.value || null })}>
            <option value="">{t('notes.no_topic')}</option>
            {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.unit}. {tp.title}</option>)}
          </Select>
        </div>
        <div className="no-print flex flex-wrap items-center gap-1">
          <div className="flex gap-1" role="tablist">
            {(['write', 'preview'] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                      className={cn('rounded-md px-3 py-1 text-sm', mode === m ? 'bg-nexora-primary text-white' : 'text-nexora-text-secondary hover:bg-nexora-surface-subtle')}>
                {t(`notes.${m}`)}
              </button>
            ))}
          </div>
          {mode === 'write' && (
            <Button size="sm" variant="ghost" className="ml-auto" icon={<Workflow className="h-3.5 w-3.5" aria-hidden />}
                    title={t('notes.diagram_help')} onClick={insertDiagram}>{t('notes.insert_diagram')}</Button>
          )}
        </div>
        {mode === 'write' ? (
          <Textarea ref={editorRef} aria-label={t('notes.write')} value={body} onChange={(e) => setBody(e.target.value)} rows={18}
                    placeholder={t('notes.body_placeholder')} className="font-mono text-sm" />
        ) : (
          <CiteContext.Provider value={cite}>
            <Markdown text={body || ' '} className="text-sm text-nexora-text-main" diagrams />
          </CiteContext.Provider>
        )}
        {note.kind === 'ai' && note.sources.length > 0 && !note.sources.some((s) => s.cited) && (
          <p className="text-xs text-nexora-warning">{t('notes.general_note')}</p>
        )}
        {note.sources.length > 0 && (
          <section className="border-t border-nexora-border pt-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('notes.sources')}</h3>
            <ul className="space-y-1 text-xs">
              {note.sources.filter((s) => s.cited).map((s) => (
                <li key={s.ref}><button type="button" className="text-nexora-primary hover:underline" onClick={() => cite.onCite(s.ref)}>
                  <FileText className="mr-1 inline h-3 w-3" aria-hidden />{s.ref.slice(1)} · {where(s, t)}</button></li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <VersionsDialog note={note} open={showVersions} onOpenChange={setShowVersions} />
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------- articles
/** Section 1: every topic of the syllabus, unit by unit, and the article of the chosen one (`?topic=`). */
function TopicArticles({ subjectId }: { subjectId: string }) {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const subject = useSubject(subjectId);
  const [level, setLevel] = useState<ArticleLevel>('moderate');
  const units = subject.data?.syllabus?.units ?? [];
  const topicId = params.get('topic') ?? '';
  const chosen = units.flatMap((u) => u.topics).find((tp) => tp.id === topicId);
  const language = i18n.language === 'ta' ? 'ta-IN' : i18n.language === 'te' ? 'te-IN' : 'en-IN';
  const choose = (id: string) => setParams((p) => { const next = new URLSearchParams(p); next.set('topic', id); return next; });
  if (subject.isLoading) return <Skeleton className="h-64" />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <Card>
        <CardBody className="pt-5">
          <nav aria-label={t('notes.topics')} className="space-y-4">
            {units.map((u) => (
              <section key={u.id} className="space-y-1">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('syllabus.unit')} {u.number}: {u.title}</h2>
                <ul className="space-y-0.5">
                  {u.topics.map((tp) => (
                    <li key={tp.id}>
                      <button type="button" aria-current={tp.id === topicId ? 'true' : undefined} onClick={() => choose(tp.id)}
                              className={cn('w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-nexora-surface-subtle',
                                tp.id === topicId ? 'bg-nexora-surface-secondary font-medium text-nexora-text-main' : 'text-nexora-text-main')}>
                        {tp.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </nav>
        </CardBody>
      </Card>
      {chosen ? (
        <div className="min-w-0 space-y-3">
          <h2 className="break-words text-lg font-semibold text-nexora-text-main">{chosen.title}</h2>
          <TopicArticle key={chosen.id} topicId={chosen.id} level={level} onLevel={setLevel} language={language} />
        </div>
      ) : <Card><EmptyState icon={<FileText className="h-6 w-6" aria-hidden />} title={t('notes.pick_topic')} /></Card>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------- notes studio
/** Section 2: the student's own notes (and AI notes and saved answers) of the hub's subject, by topic. */
function NoteStudio({ subjectId }: { subjectId: string }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const [params, setParams] = useSearchParams();
  const topics = useTopics(subjectId);
  const [kind, setKind] = useState<'all' | 'ai' | 'mine'>('all');
  const [topic, setTopic] = useState('');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [showGenerate, setShowGenerate] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setDebounced(q), 300); return () => window.clearTimeout(id); }, [q]);
  const notes = useNotes({ kind, subject_id: subjectId, unfiled: true, topic_id: topic || undefined, q: debounced });
  const noteId = params.get('note');
  const note = useNote(noteId);
  const { create } = useNoteActions();
  const leave = () => !dirty || window.confirm(t('notes.leave_unsaved'));
  const open = (id: string | null, asked = false) => {
    if (!asked && !leave()) return;
    setDirty(false);
    const next = new URLSearchParams(params);
    if (id) next.set('note', id); else next.delete('note');
    setParams(next);
  };
  // Ask about unsaved changes *before* making the new note, so cancelling never leaves an empty note behind.
  const start = (quick: boolean) => leave() && create.mutate({
    kind: quick ? 'quick' : 'mine', subject_id: subjectId,
    title: quick ? t('notes.quick_title', { date: new Date().toLocaleString(i18n.language) }) : t('notes.untitled'),
  }, {
    onSuccess: (data) => open(data.note.id, true),
    onError: (err) => notify({ kind: 'error', title: t('notes.new'), description: (err as Error).message }),
  });
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap justify-end gap-2">
        <Button variant="secondary" icon={<StickyNote className="h-4 w-4" aria-hidden />} onClick={() => start(true)}>{t('notes.quick')}</Button>
        <Button variant="secondary" icon={<NotebookPen className="h-4 w-4" aria-hidden />} onClick={() => start(false)}>{t('notes.new')}</Button>
        <Button icon={<Sparkles className="h-4 w-4" aria-hidden />} onClick={() => setShowGenerate(true)}>{t('notes.generate')}</Button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <Card className="no-print">
          <CardBody className="space-y-3">
            <div className="flex gap-1" role="tablist" aria-label={t('nav.notes')}>
              {(['all', 'ai', 'mine'] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
                        className={cn('flex-1 rounded-md px-2 py-1 text-xs font-medium', kind === k ? 'bg-nexora-primary text-white' : 'text-nexora-text-secondary hover:bg-nexora-surface-subtle')}>
                  {t(`notes.${k}`)}
                </button>
              ))}
            </div>
            <Select aria-label={t('notes.topic_filter')} value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">{t('notes.all_topics')}</option>
              {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.unit}. {tp.title}</option>)}
            </Select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-nexora-text-secondary" aria-hidden />
              <Input aria-label={t('notes.search')} placeholder={t('notes.search')} className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {notes.isLoading && <Skeleton className="h-32" />}
            {notes.data && notes.data.notes.length === 0 && (
              <EmptyState icon={<NotebookPen className="h-6 w-6" aria-hidden />} title={t('notes.empty_title')} description={t('notes.empty_text')} />
            )}
            <ul className="space-y-1">
              {notes.data?.notes.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => open(n.id)}
                          className={cn('w-full rounded-lg px-2 py-2 text-left hover:bg-nexora-surface-subtle', n.id === noteId && 'bg-nexora-surface-secondary')}>
                    <span className="flex items-center gap-1.5">
                      {n.pinned && <Pin className="h-3 w-3 text-nexora-primary" aria-hidden />}
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-nexora-text-main">{n.title}</span>
                      {!n.subject_id && <Badge>{t('notes.no_subject')}</Badge>}
                      <Badge tone={KIND_TONE[n.kind]}>{t(`notes.kind_${n.kind}`)}</Badge>
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-nexora-text-secondary">
                      {n.match === 'meaning' && <Badge tone="neutral" className="shrink-0">{t('notes.by_meaning')}</Badge>}
                      <span className="min-w-0 truncate">{relativeTime(n.updated_at, i18n.language)}{n.snippet ? ` · ${n.snippet}` : ''}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        {noteId && note.isLoading && <Skeleton className="h-96" />}
        {noteId && note.data ? (
          <Editor key={note.data.note.id} note={note.data.note} onDirty={setDirty} onDeleted={() => { setDirty(false); open(null); }} />
        ) : !noteId && (
          <Card><EmptyState icon={<NotebookPen className="h-6 w-6" aria-hidden />} title={t('notes.pick')} /></Card>
        )}
      </div>
      <GenerateDialog open={showGenerate} onOpenChange={setShowGenerate} subjectId={subjectId} onMade={(id) => open(id)} />
    </div>
  );
}

export function NotesPage() {
  const { t } = useTranslation();
  return (
    <HubFrame hub="articles" title={t('nav.articles')} line={t('hubs.articles')} needsFiles={false}
              section1={(id) => <TopicArticles subjectId={id} />} section2={(id) => <NoteStudio key={id} subjectId={id} />} />
  );
}
