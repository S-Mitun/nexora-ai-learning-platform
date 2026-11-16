import { BookText, FlaskConical, ListChecks } from 'lucide-react';
import type { LearningPreferences } from '../../types';

const CATEGORIES: { key: keyof LearningPreferences; title: string; text: string; icon: React.ReactNode }[] = [
  { key: 'reading_notes', title: 'Reading & Notes', text: 'Explanations, summaries and study notes from your materials.',
    icon: <BookText className="w-5 h-5" aria-hidden /> },
  { key: 'practice_assessment', title: 'Practice & Assessment', text: 'Quizzes, problems and spaced revision.',
    icon: <ListChecks className="w-5 h-5" aria-hidden /> },
  { key: 'interactive_visual', title: 'Interactive & Visual', text: 'Virtual labs, simulations, mind maps and visuals.',
    icon: <FlaskConical className="w-5 h-5" aria-hidden /> },
];

/** Three categories, all on by default; the last enabled one cannot be switched off. */
export function PreferenceToggles({
  value, onChange,
}: { value: LearningPreferences; onChange: (next: LearningPreferences) => void }) {
  const enabledCount = Object.values(value).filter(Boolean).length;
  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">Learning preferences</legend>
      {CATEGORIES.map((c) => {
        const on = value[c.key];
        const locked = on && enabledCount === 1;
        return (
          <label key={c.key}
                 className={`flex items-start gap-3 rounded-xl border p-4 cursor-pointer transition-colors
                   ${on ? 'border-nexora-primary bg-nexora-surface-secondary' : 'border-nexora-border bg-white'}
                   ${locked ? 'cursor-not-allowed' : ''}`}>
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[#2F6DB5]" checked={on} disabled={locked}
                   onChange={() => onChange({ ...value, [c.key]: !on })} aria-describedby={`${c.key}-hint`} />
            <span className="text-nexora-primary mt-0.5">{c.icon}</span>
            <span>
              <span className="block text-sm font-medium text-nexora-text-main">{c.title}</span>
              <span id={`${c.key}-hint`} className="block text-xs text-nexora-text-secondary">
                {locked ? 'At least one learning style must stay enabled.' : c.text}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
