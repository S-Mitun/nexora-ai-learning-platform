/** Syllabus tree (read + progress) and syllabus editor (review/edit before saving a new version). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ChevronDown, ChevronRight, CircleDashed, CircleDot, Plus, Trash2 } from 'lucide-react';
import type { ResourceKind, SyllabusExtras, SyllabusResource, SyllabusUnitNode, TopicStatus } from '../../types';
import { Button, IconButton, Input, ProgressBar, Textarea } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import type { SyllabusPayload } from './hooks';
import { safeUrl } from '../../lib/safeUrl';

const NEXT: Record<TopicStatus, TopicStatus> = { not_started: 'in_progress', in_progress: 'completed', completed: 'not_started' };

function StatusIcon({ status }: { status: TopicStatus }) {
  if (status === 'completed') return <CheckCircle2 className="w-4 h-4 text-nexora-success" aria-hidden />;
  if (status === 'in_progress') return <CircleDot className="w-4 h-4 text-nexora-primary" aria-hidden />;
  return <CircleDashed className="w-4 h-4 text-nexora-text-secondary" aria-hidden />;
}

export function SyllabusTree({ units, onStatus, readOnly, topicHref }: {
  units: SyllabusUnitNode[]; onStatus?: (topicId: string, status: TopicStatus) => void; readOnly?: boolean;
  /** When given, each topic links to its knowledge page. */
  topicHref?: (topicId: string) => string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Set<string>>(() => new Set(units.slice(0, 1).map((u) => u.id)));
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  return (
    <ol className="space-y-3">
      {units.map((u) => {
        const expanded = open.has(u.id);
        return (
          <li key={u.id} className="rounded-xl border border-nexora-border bg-white">
            <button type="button" onClick={() => toggle(u.id)} aria-expanded={expanded}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left">
              {expanded ? <ChevronDown className="w-4 h-4 shrink-0" aria-hidden /> : <ChevronRight className="w-4 h-4 shrink-0" aria-hidden />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-nexora-text-main">
                  {t('syllabus.unit')} {u.number}: {u.title}
                </span>
                <span className="block text-xs text-nexora-text-secondary">
                  {t('syllabus.topics_count', { count: u.topics.length })}
                  {u.hours ? ` · ${t('syllabus.hours', { count: u.hours })}` : ''}
                  {` · ${u.completed}/${u.topics.length} ${t('syllabus.completed')}`}
                </span>
              </span>
              <span className="w-24 hidden sm:block"><ProgressBar value={u.completed} max={Math.max(1, u.topics.length)} label={`${u.title} progress`} /></span>
            </button>
            {expanded && u.tools && u.tools.length > 0 && (
              <p className="border-t border-nexora-border px-4 pt-2 text-xs text-nexora-text-secondary">
                <span className="font-medium text-nexora-text-main">{t('details.tools')}:</span> {u.tools.join(' · ')}
              </p>
            )}
            {expanded && (
              <ul className="border-t border-nexora-border px-4 py-2">
                {u.topics.map((tp) => (
                  <li key={tp.id} className="flex items-start gap-3 py-1.5">
                    {readOnly || !onStatus ? <span className="mt-0.5"><StatusIcon status={tp.status} /></span> : (
                      <button type="button" onClick={() => onStatus(tp.id, NEXT[tp.status])}
                              className="mt-0.5 rounded hover:bg-nexora-surface-secondary"
                              aria-label={t('syllabus.status_label', { topic: tp.title, status: t(`syllabus.status_${tp.status}`) })}
                              title={t('syllabus.status_hint')}>
                        <StatusIcon status={tp.status} />
                      </button>
                    )}
                    <div className="min-w-0">
                      {topicHref ? (
                        <Link to={topicHref(tp.id)} className={cn('text-sm hover:text-nexora-primary hover:underline', tp.status === 'completed' ? 'text-nexora-text-secondary' : 'text-nexora-text-main')}>{tp.title}</Link>
                      ) : <p className={cn('text-sm', tp.status === 'completed' ? 'text-nexora-text-secondary' : 'text-nexora-text-main')}>{tp.title}</p>}
                      {tp.subtopics.length > 0 && (
                        <p className="text-xs text-nexora-text-secondary">{tp.subtopics.map((s) => s.title).join(' · ')}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

type EditableUnits = SyllabusPayload['units'];

/** Editable syllabus: what the parser found is only a proposal until the student confirms it. */
export function SyllabusEditor({ units, onChange, outcomes, onOutcomesChange, extras, onExtrasChange }: {
  units: EditableUnits; onChange: (units: EditableUnits) => void;
  outcomes: SyllabusPayload['outcomes']; onOutcomesChange: (o: SyllabusPayload['outcomes']) => void;
  extras?: SyllabusExtras; onExtrasChange?: (e: SyllabusExtras) => void;
}) {
  const { t } = useTranslation();
  const setUnit = (i: number, patch: Partial<EditableUnits[number]>) =>
    onChange(units.map((u, idx) => (idx === i ? { ...u, ...patch } : u)));
  const setTopic = (ui: number, ti: number, title: string) =>
    setUnit(ui, { topics: units[ui].topics.map((tp, idx) => (idx === ti ? { ...tp, title } : tp)) });
  const setSubtopics = (ui: number, ti: number, text: string) =>
    setUnit(ui, { topics: units[ui].topics.map((tp, idx) => (idx === ti
      ? { ...tp, subtopics: text.split(',').map((s) => s.trim()).filter(Boolean) } : tp)) });

  return (
    <div className="space-y-4">
      {units.map((u, ui) => (
        <fieldset key={ui} className="rounded-xl border border-nexora-border p-3">
          <legend className="px-1 text-xs font-medium text-nexora-text-secondary">{t('syllabus.unit')} {ui + 1}</legend>
          <div className="flex flex-wrap gap-2">
            <Input aria-label={t('syllabus.unit_title')} className="flex-1 min-w-[12rem]" value={u.title}
                   onChange={(e) => setUnit(ui, { title: e.target.value })} />
            <Input aria-label={t('syllabus.unit_hours')} className="w-24" type="number" min={0} max={200}
                   value={u.hours ?? ''} placeholder={t('syllabus.hours_short')}
                   onChange={(e) => setUnit(ui, { hours: e.target.value ? Number(e.target.value) : null })} />
            <IconButton label={t('syllabus.remove_unit')} onClick={() => onChange(units.filter((_, i) => i !== ui))}>
              <Trash2 className="w-4 h-4" aria-hidden />
            </IconButton>
          </div>
          <ul className="mt-3 space-y-2">
            {u.topics.map((tp, ti) => (
              <li key={ti} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <Input aria-label={t('syllabus.topic_title')} value={tp.title} onChange={(e) => setTopic(ui, ti, e.target.value)} />
                <Input aria-label={t('syllabus.subtopics')} value={tp.subtopics.join(', ')} placeholder={t('syllabus.subtopics_placeholder')}
                       onChange={(e) => setSubtopics(ui, ti, e.target.value)} />
                <IconButton label={t('syllabus.remove_topic')}
                            onClick={() => setUnit(ui, { topics: u.topics.filter((_, i) => i !== ti) })}>
                  <Trash2 className="w-4 h-4" aria-hidden />
                </IconButton>
              </li>
            ))}
          </ul>
          <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="w-3.5 h-3.5" aria-hidden />}
                  onClick={() => setUnit(ui, { topics: [...u.topics, { title: '', subtopics: [] }] })}>
            {t('syllabus.add_topic')}
          </Button>
          <Input aria-label={t('details.unit_tools')} className="mt-2" value={(u.tools ?? []).join(', ')}
                 placeholder={t('details.unit_tools_placeholder')}
                 onChange={(e) => setUnit(ui, { tools: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
        </fieldset>
      ))}
      <Button size="sm" variant="secondary" icon={<Plus className="w-3.5 h-3.5" aria-hidden />}
              onClick={() => onChange([...units, { number: units.length + 1, title: '', hours: null, topics: [{ title: '', subtopics: [] }] }])}>
        {t('syllabus.add_unit')}
      </Button>

      <div className="pt-2">
        <p className="text-sm font-medium text-nexora-text-main mb-2">{t('syllabus.outcomes')}</p>
        <ul className="space-y-2">
          {outcomes.map((o, i) => (
            <li key={i} className="grid gap-2 grid-cols-[5rem_1fr_5rem_auto]">
              <Input aria-label={t('syllabus.outcome_code')} value={o.code}
                     onChange={(e) => onOutcomesChange(outcomes.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} />
              <Input aria-label={t('syllabus.outcome_text')} value={o.description}
                     onChange={(e) => onOutcomesChange(outcomes.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
              <Input aria-label={t('details.level')} value={o.level ?? ''} placeholder={t('details.level_placeholder')}
                     title={o.level ? levelWord(o.level, t) : t('details.level_hint')} maxLength={10}
                     onChange={(e) => onOutcomesChange(outcomes.map((x, j) => (j === i ? { ...x, level: e.target.value || null } : x)))} />
              <IconButton label={t('syllabus.remove_outcome')} onClick={() => onOutcomesChange(outcomes.filter((_, j) => j !== i))}>
                <Trash2 className="w-4 h-4" aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
        <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="w-3.5 h-3.5" aria-hidden />}
                onClick={() => onOutcomesChange([...outcomes, { code: `CO${outcomes.length + 1}`, description: '' }])}>
          {t('syllabus.add_outcome')}
        </Button>
      </div>
      {extras && onExtrasChange && <ExtrasEditor extras={extras} onChange={onExtrasChange} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- the rest of a syllabus
type T = (key: string, opts?: Record<string, unknown>) => string;

const LEVELS: Record<string, string> = {
  R: 'remember', RE: 'remember', K1: 'remember', L1: 'remember', BTL1: 'remember',
  U: 'understand', UN: 'understand', K2: 'understand', L2: 'understand', BTL2: 'understand',
  AP: 'apply', A: 'apply', K3: 'apply', L3: 'apply', BTL3: 'apply',
  AN: 'analyse', K4: 'analyse', L4: 'analyse', BTL4: 'analyse',
  E: 'evaluate', EV: 'evaluate', K5: 'evaluate', L5: 'evaluate', BTL5: 'evaluate',
  C: 'create', CR: 'create', K6: 'create', L6: 'create', BTL6: 'create',
};

/** Bloom level in plain words ("Apply"), never only the code ("AP"). */
export function levelWord(level: string, t: T): string {
  const key = LEVELS[level.toUpperCase().replace(/[\s-]/g, '')];
  return key ? t(`details.level_${key}`) : level;
}

export function emptyExtras(): SyllabusExtras {
  return { lecture: null, tutorial: null, practical: null, credits: null, theory_hours: null, practical_hours: null,
    objectives: [], practicals: [], resources: [] };
}

export function extrasFrom(source: Partial<SyllabusExtras> | null | undefined): SyllabusExtras {
  const base = emptyExtras();
  if (!source) return base;
  return {
    lecture: source.lecture ?? null, tutorial: source.tutorial ?? null, practical: source.practical ?? null,
    credits: source.credits ?? null, theory_hours: source.theory_hours ?? null, practical_hours: source.practical_hours ?? null,
    objectives: source.objectives ?? [], practicals: source.practicals ?? [], resources: source.resources ?? [],
  };
}

const URL_IN_TEXT = /(https?:\/\/\S+|www\.\S+)/i;

function toLines(items: string[]): string { return items.join('\n'); }
function fromLines(text: string): string[] { return text.split('\n').map((s) => s.trim()).filter(Boolean); }

function resourcesFromLines(kind: ResourceKind, text: string): SyllabusResource[] {
  return fromLines(text).map((line) => {
    const m = kind === 'web' ? URL_IN_TEXT.exec(line) : null;
    const url = m ? (m[1].startsWith('http') ? m[1] : `https://${m[1]}`).replace(/[.,;)]+$/, '') : null;
    return { kind, text: line, url };
  });
}

const RESOURCE_KINDS: ResourceKind[] = ['textbook', 'reference', 'web', 'tool'];

function ExtrasEditor({ extras, onChange }: { extras: SyllabusExtras; onChange: (e: SyllabusExtras) => void }) {
  const { t } = useTranslation();
  const num = (v: string) => (v === '' ? null : Number(v));
  const set = (patch: Partial<SyllabusExtras>) => onChange({ ...extras, ...patch });
  const ofKind = (k: ResourceKind) => extras.resources.filter((r) => r.kind === k).map((r) => r.text);
  const setKind = (k: ResourceKind, text: string) =>
    set({ resources: RESOURCE_KINDS.flatMap((kind) => (kind === k ? resourcesFromLines(k, text) : extras.resources.filter((r) => r.kind === kind))) });
  const numbers: [keyof SyllabusExtras, string][] = [['lecture', 'L'], ['tutorial', 'T'], ['practical', 'P'], ['credits', 'C'],
    ['theory_hours', t('details.theory_hours')], ['practical_hours', t('details.lab_hours')]];
  const lists: [string, string, (v: string) => void][] = [
    [t('details.objectives'), toLines(extras.objectives), (v) => set({ objectives: fromLines(v) })],
    [t('details.practicals'), toLines(extras.practicals), (v) => set({ practicals: fromLines(v) })],
    ...RESOURCE_KINDS.map((k): [string, string, (v: string) => void] => [t(`details.kind_${k}`), toLines(ofKind(k)), (v) => setKind(k, v)]),
  ];
  return (
    <div className="space-y-3 pt-2">
      <p className="text-sm font-medium text-nexora-text-main">{t('details.course_details')}</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {numbers.map(([key, label]) => (
          <label key={key} className="text-xs text-nexora-text-secondary">{label}
            <Input type="number" min={0} step={key === 'credits' ? 0.5 : 1} className="mt-1" value={(extras[key] as number | null) ?? ''}
                   onChange={(e) => set({ [key]: num(e.target.value) } as Partial<SyllabusExtras>)} />
          </label>
        ))}
      </div>
      <p className="text-xs text-nexora-text-secondary">{t('details.one_per_line')}</p>
      {lists.map(([label, value, onValue]) => (
        <label key={label} className="block text-sm font-medium text-nexora-text-main">{label}
          <Textarea className="mt-1 min-h-[5rem] text-sm font-normal" value={value} onChange={(e) => onValue(e.target.value)} />
        </label>
      ))}
    </div>
  );
}

/** Read view of everything in a syllabus besides the unit tree. */
export function SyllabusDetails({ extras }: { extras: SyllabusExtras }) {
  const { t } = useTranslation();
  const hasCredits = [extras.lecture, extras.tutorial, extras.practical, extras.credits].some((v) => v !== null);
  const groups = RESOURCE_KINDS.map((k) => [k, extras.resources.filter((r) => r.kind === k)] as const).filter(([, items]) => items.length);
  if (!hasCredits && !extras.theory_hours && !extras.practical_hours && !extras.objectives.length && !extras.practicals.length && !groups.length) {
    return null;
  }
  return (
    <div className="space-y-4 text-sm">
      {(hasCredits || extras.theory_hours || extras.practical_hours) && (
        <p className="text-nexora-text-secondary">
          {hasCredits && <span title={t('details.ltpc_hint')}>L-T-P-C {[extras.lecture, extras.tutorial, extras.practical, extras.credits].map((v) => v ?? '-').join('-')}</span>}
          {extras.theory_hours ? ` · ${t('details.theory_line', { count: extras.theory_hours })}` : ''}
          {extras.practical_hours ? ` · ${t('details.lab_line', { count: extras.practical_hours })}` : ''}
        </p>
      )}
      {extras.objectives.length > 0 && (
        <section>
          <h4 className="font-medium text-nexora-text-main">{t('details.objectives')}</h4>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-nexora-text-secondary">{extras.objectives.map((o) => <li key={o}>{o}</li>)}</ol>
        </section>
      )}
      {extras.practicals.length > 0 && (
        <section>
          <h4 className="font-medium text-nexora-text-main">{t('details.practicals')}</h4>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-nexora-text-secondary">{extras.practicals.map((p) => <li key={p}>{p}</li>)}</ol>
        </section>
      )}
      {groups.map(([kind, items]) => (
        <section key={kind}>
          <h4 className="font-medium text-nexora-text-main">{t(`details.kind_${kind}`)}</h4>
          <ul className="mt-1 space-y-0.5 text-nexora-text-secondary">
            {items.map((r) => (
              <li key={r.text}>{r.url
                ? <a href={safeUrl(r.url)} target="_blank" rel="noopener noreferrer nofollow" className="text-nexora-primary hover:underline break-all">{r.text}</a>
                : r.text}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Drop empty rows and renumber units before sending to the server. */
export function cleanPayloadUnits(units: EditableUnits): EditableUnits {
  return units
    .map((u, i) => ({
      ...u, number: i + 1, title: u.title.trim(), tools: (u.tools ?? []).map((x) => x.trim()).filter(Boolean),
      topics: u.topics.map((tp) => ({ title: tp.title.trim(), subtopics: tp.subtopics })).filter((tp) => tp.title),
    }))
    .filter((u) => u.title);
}
