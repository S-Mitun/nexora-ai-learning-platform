/** Syllabus tree (read + progress) and syllabus editor (review/edit before saving a new version). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ChevronDown, ChevronRight, CircleDashed, CircleDot, Plus, Trash2 } from 'lucide-react';
import type { SyllabusUnitNode, TopicStatus } from '../../types';
import { Button, IconButton, Input, ProgressBar } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import type { SyllabusPayload } from './hooks';

const NEXT: Record<TopicStatus, TopicStatus> = { not_started: 'in_progress', in_progress: 'completed', completed: 'not_started' };

function StatusIcon({ status }: { status: TopicStatus }) {
  if (status === 'completed') return <CheckCircle2 className="w-4 h-4 text-nexora-success" aria-hidden />;
  if (status === 'in_progress') return <CircleDot className="w-4 h-4 text-nexora-primary" aria-hidden />;
  return <CircleDashed className="w-4 h-4 text-nexora-text-secondary" aria-hidden />;
}

export function SyllabusTree({ units, onStatus, readOnly }: {
  units: SyllabusUnitNode[]; onStatus?: (topicId: string, status: TopicStatus) => void; readOnly?: boolean;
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
                      <p className={cn('text-sm', tp.status === 'completed' ? 'text-nexora-text-secondary' : 'text-nexora-text-main')}>{tp.title}</p>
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
export function SyllabusEditor({ units, onChange, outcomes, onOutcomesChange }: {
  units: EditableUnits; onChange: (units: EditableUnits) => void;
  outcomes: SyllabusPayload['outcomes']; onOutcomesChange: (o: SyllabusPayload['outcomes']) => void;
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
            <li key={i} className="grid gap-2 grid-cols-[5rem_1fr_auto]">
              <Input aria-label={t('syllabus.outcome_code')} value={o.code}
                     onChange={(e) => onOutcomesChange(outcomes.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} />
              <Input aria-label={t('syllabus.outcome_text')} value={o.description}
                     onChange={(e) => onOutcomesChange(outcomes.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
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
    </div>
  );
}

/** Drop empty rows and renumber units before sending to the server. */
export function cleanPayloadUnits(units: EditableUnits): EditableUnits {
  return units
    .map((u, i) => ({
      ...u, number: i + 1, title: u.title.trim(),
      topics: u.topics.map((tp) => ({ title: tp.title.trim(), subtopics: tp.subtopics })).filter((tp) => tp.title),
    }))
    .filter((u) => u.title);
}
