/** AI Tutor (HUB_SPECIFICATIONS #6, 13R). The two sections are its two modes: Section 1 answers from the syllabus
 *  sources (official books and open references, with links), Section 2 answers a doubt from the student's own files,
 *  with the exact page. A chat lives in the section of its mode. */
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bot, Check, Copy, CornerDownRight, FileText, Globe, MessageSquarePlus, NotebookPen, Pencil, RefreshCw, Search, SlidersHorizontal, Square, Trash2, X } from 'lucide-react';
import { Badge, Button, buttonClass, Card, CardBody, EmptyState, IconButton, Input, Select, Skeleton, Textarea } from '../../components/ui/primitives';
import { HubFrame } from '../../app/shell/HubFrame';
import { CiteContext, Markdown } from '../../components/ui/Markdown';
import { useToast } from '../../components/ui/toast';
import { cn } from '../../lib/cn';
import { LANGUAGES } from '../../i18n';
import { useSubject, useSubjects } from '../subjects/hooks';
import { useLibrary, useMaterialsOverview } from '../materials/hooks';
import { MaterialPanel } from '../materials/MaterialPanel';
import { relativeTime } from '../workspace/activity';
import { useMeContext } from '../academics/hooks';
import type { AiLevel, AiMode, Chat, ChatMessageRow, ChatSource, Grounding, Language } from '../../types';
import { modeOf, useAsk, useChat, useChatActions, useChats, type ChatFocus, type Live } from './hooks';
import { useNoteActions } from '../notes/hooks';
import { FILES_PATH } from '../materials/links';
import { openOutside } from '../../lib/safeUrl';

const LEVELS: AiLevel[] = ['simple', 'detailed', 'technical', 'exam'];
type Open = (id: string, page?: number) => void;

const isOutside = (s: Pick<ChatSource, 'kind'>) => s.kind === 'open' || s.kind === 'web';

function openSource(s: ChatSource, onOpen: Open) {
  if (isOutside(s)) { openOutside(s.url); return; }
  if (s.material_id) onOpen(s.material_id, s.page_from ?? undefined);
}

function useWhere() {
  const { t } = useTranslation();
  return (s: Pick<ChatSource, 'kind' | 'page_from' | 'page_to' | 'title' | 'source'>) => {
    if (s.kind === 'web') return `${s.title ?? ''} · ${s.source ?? t('assistant.web')}`;
    if (s.kind === 'open') return `${s.title ?? ''} · ${s.source === 'arxiv' ? 'arXiv' : 'Wikipedia'}`;
    const slides = s.kind === 'pptx' || s.kind === 'ppt';
    const one = s.page_from === s.page_to;
    const unit = t(`assistant.${slides ? (one ? 'slide' : 'slides') : (one ? 'page' : 'pages')}`);
    return `${s.title ?? ''} · ${unit} ${one ? s.page_from : `${s.page_from}-${s.page_to}`}`;
  };
}

/** "Searched … · mode · language · level" — what an answer was asked with, in plain words (13R clarity). */
type Describe = (a: NonNullable<ChatMessageRow['asked_with']>) => string;

function useDescribe(subjectId: string | null | undefined): Describe {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const subject = useSubject(subjectId ?? '');
  const files = useLibrary('all');
  const topics = Object.fromEntries((subject.data?.syllabus?.units ?? []).flatMap((u) => u.topics).map((tp) => [tp.id, tp.title]));
  const subjectName = (id: string | null) => subjects.data?.subjects.find((x) => x.id === id)?.name ?? t('assistant.this_subject');
  const fileNames = (ids: string[]) => {
    const names = ids.map((id) => files.data?.items.find((m) => m.id === id)?.title).filter(Boolean) as string[];
    if (!names.length) return t('assistant.chosen_files');
    return names.length <= 2 ? names.join(', ') : t('assistant.and_more', { first: names.slice(0, 2).join(', '), count: names.length - 2 });
  };
  return (a) => {
    const topic = (a.topic_id && topics[a.topic_id]) || t('assistant.this_topic');
    const where = !a.scope ? '' : a.scope === 'materials' ? t('assistant.searched_materials', { files: fileNames(a.material_ids) })
      : a.scope === 'subject' ? t('assistant.searched_subject', { subject: subjectName(a.subject_id) })
      : a.scope === 'topic_confirmed' ? t('assistant.searched_topic_confirmed', { topic })
      : a.scope === 'topic' ? t('assistant.searched_topic', { topic })
      : t('assistant.searched_library');
    const language = LANGUAGES.find((l) => l.value === a.language)?.native ?? a.language;
    return [where && (a.widened ? `${where} (${t('assistant.widened')})` : where), t(`assistant.mode_${modeOf(a.mode)}`), language,
      t(`assistant.level_${a.level}`)].filter(Boolean).join(' · ');
  };
}

const TONE: Record<Grounding, 'success' | 'primary' | 'warning' | 'neutral' | 'danger'> = {
  materials: 'success', mixed: 'primary', general: 'warning', none: 'neutral', blocked: 'neutral', error: 'danger',
};

// ---------------------------------------------------------------------------------------------------- chat list
function ChatList({ chats, current, onPick, onNew }: {
  chats: Chat[]; current: string | null; onPick: (id: string) => void; onNew: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { update, remove } = useChatActions();
  const { notify } = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  return (
    <Card>
      <CardBody className="space-y-3">
        <Button className="w-full" icon={<MessageSquarePlus className="h-4 w-4" aria-hidden />} onClick={onNew}>
          {t('assistant.new_chat')}
        </Button>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('assistant.chats')}</h2>
        {chats.length === 0 && <p className="text-sm text-nexora-text-secondary">{t('assistant.no_chats')}</p>}
        <ul className="space-y-1">
          {chats.map((c) => (
            <li key={c.id} className={cn('group flex items-center gap-1 rounded-lg', c.id === current && 'bg-nexora-surface-secondary')}>
              {editing === c.id ? (
                <form className="flex flex-1 items-center gap-1 p-1" onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (title.trim()) update.mutate({ id: c.id, title: title.trim() });
                  setEditing(null);
                }}>
                  <Input aria-label={t('assistant.rename')} value={title} autoFocus maxLength={120}
                         onChange={(e) => setTitle(e.target.value)} className="h-8 text-sm" />
                  <IconButton type="submit" label={t('assistant.done')} icon={<Check className="h-4 w-4" />} size="sm" variant="ghost" />
                </form>
              ) : (
                <>
                  <button type="button" onClick={() => onPick(c.id)} className="min-w-0 flex-1 px-2 py-2 text-left">
                    <span className="block truncate text-sm font-medium text-nexora-text-main">{c.title}</span>
                    <span className="block text-xs text-nexora-text-secondary">{relativeTime(c.updated_at, i18n.language)}</span>
                  </button>
                  <IconButton label={`${t('assistant.rename')}: ${c.title}`} size="sm" variant="ghost"
                              icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => { setEditing(c.id); setTitle(c.title); }} />
                  <IconButton label={`${t('assistant.delete')}: ${c.title}`} size="sm" variant="ghost"
                              icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => {
                                if (!window.confirm(t('assistant.delete_confirm'))) return;
                                remove.mutate(c.id, { onSuccess: () => {
                                  notify({ kind: 'success', title: t('assistant.deleted') });
                                  if (c.id === current) onNew();
                                } });
                              }} />
                </>
              )}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------- focus
function Chip({ label, onClear }: { label: string; onClear: () => void }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-nexora-surface-secondary px-2.5 py-1 text-xs text-nexora-text-main">
      {label}
      <button type="button" aria-label={`${t('assistant.clear')}: ${label}`} onClick={onClear}
              className="text-nexora-text-secondary hover:text-nexora-text-main"><X className="h-3 w-3" /></button>
    </span>
  );
}

/** The files a notes-mode answer reads (the syllabus mode never reads them, so it never loads them). */
function FileChips({ focus, onChange }: { focus: ChatFocus; onChange: (f: ChatFocus) => void }) {
  const files = useLibrary('all', focus.subject_id ?? undefined);
  const chosen = (files.data?.items ?? []).filter((m) => focus.material_ids?.includes(m.id));
  return <>{chosen.map((m) => <Chip key={m.id} label={m.title} onClear={() => onChange({ material_ids: (focus.material_ids ?? []).filter((x) => x !== m.id) })} />)}</>;
}

function FileChoice({ focus, onChange }: { focus: ChatFocus; onChange: (f: ChatFocus) => void }) {
  const { t } = useTranslation();
  const files = useLibrary('all', focus.subject_id ?? undefined);
  return (
    <fieldset className="sm:col-span-2">
      <legend className="mb-1 text-xs font-medium text-nexora-text-secondary">{t('assistant.files')}</legend>
      {(files.data?.items ?? []).length === 0 ? (
        <p className="text-sm text-nexora-text-secondary">{t('assistant.no_files')}</p>
      ) : (
        <div className="flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">
          {files.data?.items.map((m) => (
            <label key={m.id} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={focus.material_ids?.includes(m.id) ?? false} onChange={(e) => {
                const now = new Set(focus.material_ids ?? []);
                if (e.target.checked) now.add(m.id); else now.delete(m.id);
                onChange({ material_ids: [...now] });
              }} />
              {m.title}
            </label>
          ))}
        </div>
      )}
      {!focus.material_ids?.length && <p className="mt-1 text-xs text-nexora-text-secondary">{t('assistant.any_file')}</p>}
    </fieldset>
  );
}

function FocusBar({ focus, mode, onChange }: { focus: ChatFocus; mode: AiMode; onChange: (f: ChatFocus) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const subjects = useSubjects();
  const subject = useSubject(focus.subject_id ?? '');
  const notes = mode === 'notes';
  const topics = useMemo(() => (subject.data?.syllabus?.units ?? []).flatMap((u) => u.topics.map((tp) => ({ ...tp, unit: u.number }))),
    [subject.data]);
  const subjectName = subjects.data?.subjects.find((s) => s.id === focus.subject_id)?.name;
  const topicTitle = topics.find((tp) => tp.id === focus.topic_id)?.title;

  return (
    <div className="space-y-3 border-b border-nexora-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-nexora-text-secondary">{t('assistant.focus')}:</span>
        <Badge>{subjectName ?? t('assistant.focus_all')}</Badge>
        {topicTitle && <Chip label={topicTitle} onClear={() => onChange({ topic_id: null })} />}
        {notes && <FileChips focus={focus} onChange={onChange} />}
        <span className="text-xs font-medium text-nexora-text-secondary">{t('assistant.next_answer')}:</span>
        <Badge tone={notes ? 'success' : 'primary'}>{t(`assistant.mode_${mode}`)}</Badge>
        <Badge>{LANGUAGES.find((l) => l.value === (focus.language ?? 'en'))?.native}</Badge>
        <Badge>{t(`assistant.level_${focus.level ?? 'detailed'}`)}</Badge>
        <Button size="sm" variant="ghost" className="ml-auto" icon={<SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />}
                aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? t('assistant.done') : t('assistant.change_focus')}
        </Button>
      </div>
      {open && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-medium text-nexora-text-secondary">{t('assistant.topic')}
            <Select value={focus.topic_id ?? ''} disabled={!focus.subject_id || topics.length === 0}
                    onChange={(e) => onChange({ topic_id: e.target.value || null })}>
              <option value="">{t('assistant.any_topic')}</option>
              {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.unit}. {tp.title}</option>)}
            </Select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium text-nexora-text-secondary">{t('assistant.level')}
              <Select value={focus.level ?? 'detailed'} onChange={(e) => onChange({ level: e.target.value as AiLevel })}>
                {LEVELS.map((l) => <option key={l} value={l}>{t(`assistant.level_${l}`)}</option>)}
              </Select>
            </label>
            <label className="space-y-1 text-xs font-medium text-nexora-text-secondary">{t('assistant.language')}
              <Select value={focus.language ?? 'en'} onChange={(e) => onChange({ language: e.target.value as Language })}>
                {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.native}</option>)}
              </Select>
            </label>
          </div>
          {notes && focus.subject_id && <FileChoice focus={focus} onChange={onChange} />}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------- messages
/** Source cards above an answer (every screen size): the ones the answer cites first, the rest behind "+N more". */
function SourceStrip({ sources, onOpen }: { sources: ChatSource[]; onOpen: Open }) {
  const { t } = useTranslation();
  const where = useWhere();
  const [all, setAll] = useState(false);
  if (!sources.length) return null;
  const ordered = [...sources.filter((s) => s.cited), ...sources.filter((s) => !s.cited)];
  const shown = all ? ordered : ordered.slice(0, 4);
  return (
    <div className="mb-3">
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('assistant.sources')}</h3>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {shown.map((s) => (
          <button key={s.ref} type="button" onClick={(e) => { e.stopPropagation(); openSource(s, onOpen); }} title={s.snippet}
                  className={cn('flex min-w-0 items-start gap-2 rounded-lg border p-2 text-left hover:bg-nexora-surface-subtle',
                    s.cited ? 'border-nexora-primary/30 bg-white' : 'border-nexora-border bg-nexora-surface-subtle/50')}>
            <span className="mt-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-nexora-surface-secondary px-1 text-[11px] font-semibold text-nexora-primary">
              {s.ref.slice(1)}
            </span>
            {isOutside(s) ? <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nexora-text-secondary" aria-hidden />
              : <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nexora-text-secondary" aria-hidden />}
            <span className="min-w-0 text-xs">
              <span className="block truncate font-medium text-nexora-text-main">{where(s)}</span>
              <span className="line-clamp-2 text-nexora-text-secondary">{s.snippet}</span>
            </span>
          </button>
        ))}
      </div>
      {ordered.length > 4 && (
        <button type="button" className="mt-1 text-xs text-nexora-primary hover:underline" onClick={(e) => { e.stopPropagation(); setAll((v) => !v); }}>
          {all ? t('assistant.fewer_sources') : t('assistant.more_sources', { count: ordered.length - 4 })}
        </button>
      )}
    </div>
  );
}

function Related({ questions, onAsk }: { questions: string[]; onAsk: (q: string) => void }) {
  const { t } = useTranslation();
  if (!questions.length) return null;
  return (
    <div className="mt-3 border-t border-nexora-border pt-3">
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('assistant.related')}</h3>
      <ul className="space-y-1">
        {questions.map((q) => (
          <li key={q}>
            <button type="button" onClick={(e) => { e.stopPropagation(); onAsk(q); }}
                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-nexora-text-main hover:bg-nexora-surface-subtle">
              <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nexora-primary" aria-hidden />{q}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Answer({ m, mode, onOpen, selected, onSelect, describe, last, onAsk, onRegenerate, onWorld }: {
  m: ChatMessageRow; mode: AiMode; onOpen: Open; selected: boolean; onSelect: () => void; describe: Describe;
  last: boolean; onAsk: (q: string) => void; onRegenerate?: () => void; onWorld?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const where = useWhere();
  const [copied, setCopied] = useState(false);
  const { fromAnswer } = useNoteActions();
  const { notify } = useToast();
  const [noteId, setNoteId] = useState<string | null>(null);
  const savable = ['materials', 'mixed', 'general'].includes(m.grounding ?? 'materials');
  const byRef = Object.fromEntries(m.sources.map((s) => [s.ref, s]));
  const cite = {
    onCite: (ref: string) => { const s = byRef[ref]; if (s) openSource(s, onOpen); },
    label: (ref: string) => (byRef[ref] ? `${t('assistant.open_source')}: ${where(byRef[ref])}` : ref),
  };
  const g = m.grounding ?? 'materials';
  // Section 1 names what an answer rests on: the syllabus's sources (official books, open references) when it cites
  // one, else world knowledge (web pages only, or no source at all: then the student is told to check it)
  const answered = mode === 'syllabus' && (g === 'general' || g === 'mixed' || g === 'materials');
  const fromSyllabus = m.sources.some((s) => s.cited && s.kind === 'open');
  const noSource = answered && !m.sources.some((s) => s.cited);
  const label = answered ? (fromSyllabus ? 'assistant.label_syllabus_sources' : 'assistant.label_world')
    : mode === 'syllabus' && g === 'none' ? 'assistant.label_error' : `assistant.label_${g}`;
  return (
    <div onClick={onSelect} className={cn('rounded-2xl border bg-white p-4', selected ? 'border-nexora-primary/40' : 'border-nexora-border')}>
      <div className="mb-2 flex items-center gap-2">
        <Bot className="h-4 w-4 text-nexora-primary" aria-hidden />
        <Badge tone={answered ? (fromSyllabus ? 'primary' : 'warning') : TONE[g]}>{t(label)}</Badge>
        {m.stopped && <Badge>{t('assistant.stopped')}</Badge>}
        <button type="button" className="ml-auto text-xs text-nexora-text-secondary hover:text-nexora-text-main" onClick={(e) => {
          e.stopPropagation();
          void navigator.clipboard?.writeText(m.content.replace(/\s*\[S\d+\]/g, ''));
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}>
          <Copy className="mr-1 inline h-3 w-3" aria-hidden />{copied ? t('assistant.copied') : t('assistant.copy')}
        </button>
        {savable && (noteId ? (
          <Link to={`/notes?section=2&note=${noteId}`} onClick={(e) => e.stopPropagation()}
                className="text-xs text-nexora-primary hover:underline">{t('notes.open_note')}</Link>
        ) : (
          <button type="button" disabled={fromAnswer.isPending} className="text-xs text-nexora-text-secondary hover:text-nexora-text-main"
                  onClick={(e) => {
                    e.stopPropagation();
                    fromAnswer.mutate(m.id, {
                      onSuccess: (data) => { setNoteId(data.note.id); notify({ kind: 'success', title: t(data.existing ? 'notes.already_saved' : 'notes.saved_answer') }); },
                      onError: (err) => notify({ kind: 'error', title: t('notes.save_answer'), description: (err as Error).message }),
                    });
                  }}>
            <NotebookPen className="mr-1 inline h-3 w-3" aria-hidden />{t('notes.save_answer')}
          </button>
        ))}
      </div>
      {m.asked_with && (
        <p className="mb-2 flex items-start gap-1.5 text-xs text-nexora-text-secondary">
          <Search className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />{describe(m.asked_with)}
        </p>
      )}
      {m.asked_with?.reused_at && (
        <p className="mb-2 text-xs text-nexora-text-secondary">
          {t('assistant.reused', { date: new Date(m.asked_with.reused_at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }) })}
          {last && onRegenerate && (
            <button type="button" className="ml-1 text-nexora-primary hover:underline" onClick={(e) => { e.stopPropagation(); onRegenerate(); }}>
              {t('assistant.ask_again')}
            </button>
          )}
        </p>
      )}
      <SourceStrip sources={m.sources} onOpen={onOpen} />
      <CiteContext.Provider value={cite}>
        <Markdown text={m.content} className="text-sm text-nexora-text-main" />
      </CiteContext.Provider>
      {noSource && <p className="mt-2 text-xs text-nexora-warning">{t('assistant.no_source_line')}</p>}
      {last && onWorld && g === 'none' && (
        <Button size="sm" className="mt-3" onClick={(e) => { e.stopPropagation(); onWorld(); }}>
          <Globe className="mr-1.5 h-4 w-4" aria-hidden />{t('assistant.world')}
        </Button>
      )}
      {last && onRegenerate && !m.asked_with?.reused_at && (
        <div className="mt-2 flex">
          <button type="button" className="text-xs text-nexora-text-secondary hover:text-nexora-text-main"
                  onClick={(e) => { e.stopPropagation(); onRegenerate(); }}>
            <RefreshCw className="mr-1 inline h-3 w-3" aria-hidden />{t('assistant.regenerate')}
          </button>
        </div>
      )}
      {last && <Related questions={m.related ?? []} onAsk={onAsk} />}
    </div>
  );
}

function Question({ text, onEdit }: { text: string; onEdit?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="group flex items-start justify-end gap-1">
      {onEdit && (
        <IconButton label={t('assistant.edit')} size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />}
                    className="opacity-60 group-hover:opacity-100" onClick={onEdit} />
      )}
      <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-nexora-primary px-4 py-2.5 text-sm text-white">{text}</p>
    </div>
  );
}

/** The step being worked on. Section 1 never searches the student's files, so its search says what it reads. */
const stepKey = (step: string, mode: AiMode) => (step === 'searching' && mode === 'syllabus' ? 'searching_syllabus' : step);

function LiveAnswer({ live, mode, onOpen }: { live: Live; mode: AiMode; onOpen: Open }) {
  const { t } = useTranslation();
  return (
    <>
      <Question text={live.question} />
      <div className="rounded-2xl border border-nexora-border bg-white p-4" aria-live="polite">
        {live.error ? (
          <p className="text-sm text-nexora-danger">{live.error}</p>
        ) : (
          <>
            {live.step && (
              <p className="mb-2 flex items-center gap-2 text-xs text-nexora-text-secondary">
                <span className="h-2 w-2 animate-pulse rounded-full bg-nexora-primary" />{t(`assistant.step_${stepKey(live.step, mode)}`)}
              </p>
            )}
            {live.stopped && <Badge className="mb-2">{t('assistant.stopped')}</Badge>}
            <SourceStrip sources={live.sources} onOpen={onOpen} />
            {live.text && <Markdown text={live.text} className="text-sm text-nexora-text-main" />}
          </>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------- page
/** One section of the tutor: the chats of its mode, and a new chat on the hub's subject. */
function Tutor({ subjectId, mode }: { subjectId: string; mode: AiMode }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const me = useMeContext();
  const chats = useChats();
  const subjects = useSubjects();
  const overview = useMaterialsOverview();
  const chatId = params.get('chat');
  const chat = useChat(chatId);
  const { create, update } = useChatActions();
  const { ask, stop, live } = useAsk(chatId);
  const { notify } = useToast();
  const [draft, setDraft] = useState<ChatFocus>({});
  // a doubt the notes did not cover arrives here with its question ready (nothing is sent until the student sends it)
  // a doubt the notes did not cover arrives here from Section 2 ("Answer from world knowledge") and is sent at once
  const carried = location.state as { ask?: string } | null;
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ id: string; page?: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  // a fresh chat starts from the student's AI preferences and any focus passed in the link (subject / topic page) —
  // once per new chat: a background refresh of the profile must not wipe the focus the student is choosing
  const started = useRef<string | null>(null);
  const profile = me.data?.profile;
  useEffect(() => {
    if (chatId || !profile) return;
    const key = `new:${subjectId}:${params.toString()}`;
    if (started.current === key) return;
    started.current = key;
    setDraft({
      subject_id: subjectId || null, topic_id: params.get('topic') || null,
      material_ids: mode === 'notes' && params.get('material') ? [params.get('material') as string] : [],
      mode, level: profile.ai_level ?? 'detailed', language: profile.ai_language ?? 'en',
    });
  }, [chatId, profile, params, subjectId, mode]);
  useEffect(() => { if (chatId) started.current = null; }, [chatId]);
  const carriedSent = useRef(false);
  useEffect(() => {
    const question = carried?.ask;
    if (!question || carriedSent.current || chatId || draft.mode !== mode) return;
    carriedSent.current = true;
    setParams((p) => p, { replace: true, state: null });  // Back or a reload never sends it again
    void send(question);
  }, [carried, chatId, draft.mode, mode]); // eslint-disable-line react-hooks/exhaustive-deps -- send once, when the new chat's focus is ready
  useEffect(() => { setEditing(false); }, [chatId]);

  const focus: ChatFocus = chat.data ? chat.data.chat : draft;
  const describe = useDescribe(focus.subject_id);
  let messages = chat.data?.messages ?? [];
  if (live?.replace) {  // regenerate / edit: the turn being replaced is hidden while the new one is written
    const lastUser = messages.map((m) => m.role).lastIndexOf('user');
    if (lastUser >= 0) messages = messages.slice(0, lastUser);
  } else if (live && messages.at(-1)?.role === 'user' && messages.at(-1)?.content === live.question) {
    messages = messages.slice(0, -1);  // the question is saved at once; while it is answered the live copy shows it
  }
  const lastAnswer = [...messages].reverse().find((m) => m.role === 'assistant');
  const lastQuestion = [...messages].reverse().find((m) => m.role === 'user');

  // follow the answer only while the student is reading the end of the chat (scrolling up to read stays put)
  const near = useRef(true);
  const onScroll = () => {
    const el = scroller.current;
    if (el) near.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
  };
  useEffect(() => { if (near.current) bottom.current?.scrollIntoView?.({ block: 'end' }); },
    [messages.length, live?.text, live?.step, live?.sources.length]);

  /** Open a chat, or go back to a new one, in this section and on this subject. */
  const open = (id: string) => setParams((p) => { const next = new URLSearchParams(p); next.set('chat', id); return next; });
  const startNew = () => setParams((p) => {
    const next = new URLSearchParams(p);
    for (const k of ['chat', 'topic', 'material']) next.delete(k);
    return next;
  });
  const changeFocus = (values: ChatFocus) => {
    if (chat.data) update.mutate({ id: chat.data.chat.id, ...values });
    else setDraft((d) => ({ ...d, ...values }));
  };
  const sending = useRef(false);  // one question at a time, even when a click and Enter arrive together
  const send = async (raw?: string, replace = false) => {
    const question = (raw ?? text).trim();
    if (question.length < 2 || live?.step || sending.current) return;
    sending.current = true;
    try { await sendNow(question, raw, replace); } finally { sending.current = false; }
  };
  const sendNow = async (question: string, raw: string | undefined, replace: boolean) => {
    if (raw === undefined) setText('');
    near.current = true;
    let id = chatId;
    if (!id) {
      try {
        const created = await create.mutateAsync(draft);
        id = created.chat.id;
      } catch (err) {
        if (raw === undefined) setText(question);  // nothing is lost: the question stays in the box
        notify({ kind: 'error', title: t('assistant.not_started'), description: (err as Error).message });
        return;
      }
      open(id);
    }
    setEditing(false);
    await ask(question, id, { replace });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(undefined, editing); }
    if (e.key === 'Escape' && editing) { setEditing(false); setText(''); }
  };
  const openSource: Open = (id, page) => setOpened({ id, page });
  const busy = Boolean(live?.step);
  // In the notes mode the starters come from a subject that has materials: a question about a subject with
  // nothing uploaded could only answer "not found" (found in the 2026-12-06 in-app test).
  const strict = mode === 'notes';
  const stocked = new Set((overview.data?.subjects ?? []).filter((s) => s.materials > 0).map((s) => s.subject_id));
  const pool = (subjects.data?.subjects ?? []).filter((s) => !focus.subject_id || s.id === focus.subject_id);
  const starterSubject = strict ? pool.find((s) => stocked.has(s.id)) : pool[0];
  const starters = starterSubject
    ? ['starter_explain', 'starter_exam', 'starter_compare'].map((k) => t(`assistant.${k}`, { subject: starterSubject.name }))
    : [];
  const noMaterialsHint = strict && !starterSubject && overview.data !== undefined && pool.length > 0;
  const mine = (chats.data?.chats ?? []).filter((c) => modeOf(c.mode) === mode && (!c.subject_id || c.subject_id === subjectId));
  // a chat of the other mode is not shown here: the student is told where it is and opens it there
  const elsewhere = chat.data && modeOf(chat.data.chat.mode) !== mode ? (mode === 'notes' ? 1 : 2) : null;
  const elsewhereName = t(elsewhere === 2 ? 'sections.notes' : 'sections.syllabus');
  const there = new URLSearchParams(params);
  if (elsewhere) there.set('section', String(elsewhere));
  // "Answer from world knowledge" when the notes do not cover a doubt: the same question, ready in Section 1
  const toSyllabus = () => {
    const next = new URLSearchParams(params);
    const c = chat.data?.chat;
    next.set('section', '1');
    next.delete('chat');
    next.delete('material');
    if (c?.subject_id) next.set('subject', c.subject_id);
    if (c?.topic_id) next.set('topic', c.topic_id); else next.delete('topic');
    setParams(next, { state: { ask: lastQuestion?.content ?? '' } });
  };

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        {chats.isLoading ? <Skeleton className="h-40" /> : (
          <ChatList chats={mine} current={chatId} onPick={open} onNew={startNew} />
        )}
        {elsewhere ? (
          <Card><EmptyState icon={<Bot className="h-6 w-6" aria-hidden />} title={t('assistant.other_section', { section: elsewhereName })}
            action={<Link to={`/assistant?${there.toString()}`} className={buttonClass()}>{t('assistant.open_there', { section: elsewhereName })}</Link>} /></Card>
        ) : (
        <Card className="flex min-h-[70vh] flex-col">
          <FocusBar focus={focus} mode={mode} onChange={changeFocus} />
          <div ref={scroller} onScroll={onScroll} className="max-h-[calc(100vh-16rem)] min-h-[40vh] flex-1 space-y-4 overflow-y-auto p-4">
            {chatId && chat.isLoading && <Skeleton className="h-32" />}
            {!messages.length && !live && !(chatId && chat.isLoading) && (
              <div className="space-y-4">
                <EmptyState icon={<Bot className="h-6 w-6" aria-hidden />} title={t(mode === 'notes' ? 'assistant.empty_title' : 'assistant.empty_syllabus')} />
                {noMaterialsHint && (
                  <p className="mx-auto max-w-xl text-center text-sm text-nexora-text-secondary">
                    {t('assistant.starter_no_materials')}{' '}
                    <Link to={FILES_PATH} className="font-medium text-nexora-primary underline">{t('assistant.upload_materials')}</Link>
                  </p>
                )}
                {starters.length > 0 && (
                  <div className="mx-auto max-w-xl">
                    <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('assistant.try_asking')}</h3>
                    <div className="flex flex-col gap-2">
                      {starters.map((q) => (
                        <button key={q} type="button" onClick={() => void send(q)}
                                className="rounded-lg border border-nexora-border bg-white px-3 py-2 text-left text-sm text-nexora-text-main hover:bg-nexora-surface-subtle">
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {messages.map((m) => m.role === 'user' ? (
              <Question key={m.id} text={m.content} onEdit={m.id === lastQuestion?.id && !busy ? () => {
                setEditing(true); setText(m.content); box.current?.focus();
              } : undefined} />
            ) : (
              <Answer key={m.id} m={m} mode={mode} onOpen={openSource} selected={m.id === selected} onSelect={() => setSelected(m.id)}
                      describe={describe} last={m.id === lastAnswer?.id && !live}
                      onAsk={(q) => void send(q)}
                      onRegenerate={lastQuestion && !busy ? () => void send(lastQuestion.content, true) : undefined}
                      onWorld={lastQuestion && !busy && mode === 'notes' && chat.data ? toSyllabus : undefined} />
            ))}
            {live && <LiveAnswer live={live} mode={mode} onOpen={openSource} />}
            <div ref={bottom} />
          </div>
          <form className="border-t border-nexora-border p-3" onSubmit={(e) => { e.preventDefault(); void send(undefined, editing); }}>
            {editing && (
              <p className="mb-2 flex items-center gap-2 text-xs text-nexora-text-secondary">
                <Pencil className="h-3 w-3" aria-hidden />{t('assistant.editing')}
                <button type="button" className="text-nexora-primary hover:underline" onClick={() => { setEditing(false); setText(''); }}>
                  {t('assistant.cancel_edit')}
                </button>
              </p>
            )}
            <div className="flex items-end gap-2">
              <Textarea ref={box} aria-label={t('assistant.placeholder')} placeholder={t('assistant.placeholder')} rows={2} maxLength={2000}
                        value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} className="min-h-[2.75rem] flex-1 resize-none" />
              {busy ? (
                <Button type="button" variant="secondary" icon={<Square className="h-4 w-4" aria-hidden />} onClick={stop}>{t('assistant.stop')}</Button>
              ) : (
                <Button type="submit" disabled={text.trim().length < 2} loading={create.isPending}>{t('assistant.send')}</Button>
              )}
            </div>
          </form>
        </Card>
        )}
      </div>
      <MaterialPanel materialId={opened?.id ?? null} page={opened?.page} onClose={() => setOpened(null)} />
    </>
  );
}

export function AssistantPage() {
  const { t } = useTranslation();
  return (
    <HubFrame hub="tutor" title={t('nav.tutor')} line={t('hubs.tutor')}
              section1={(id) => <Tutor subjectId={id} mode="syllabus" />} section2={(id) => <Tutor subjectId={id} mode="notes" />} />
  );
}
