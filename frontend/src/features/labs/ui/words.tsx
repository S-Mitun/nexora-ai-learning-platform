/** The words of a lab: names of quantities (labs.w.*), units, given values and lines of working. */
import { useTranslation } from 'react-i18next';
import { renderMath } from '../../../components/ui/mathLite';
import { cn } from '../../../lib/cn';
import type { Given, WorkStep } from '../engine/model';
import { MathLine, Value } from './parts';

/** Units for places that cannot raise a power (axis names, aria labels). */
export const plainUnit = (unit?: string) => (unit ?? '').replace(/\^\{2\}/g, '²').replace(/\^\{3\}/g, '³').replace(/\^\{-1\}/g, '⁻¹');

export function useWords() {
  const { t } = useTranslation();
  const w = (what: string, n?: string | number) => (what.startsWith('~') ? what.slice(1) : t(`labs.w.${what}`, { n }));
  return {
    t, w,
    axis: (q: { what: string; unit?: string }) => (q.unit ? `${w(q.what)} (${plainUnit(q.unit)})` : w(q.what)),
    said: (g: Given) => (g.value.startsWith('=') ? w(g.value.slice(1)) : g.value),
  };
}

export function GivenList({ given }: { given: Given[] }) {
  const { w, said } = useWords();
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      {given.map((g, i) => (
        <div key={i} className="flex flex-wrap gap-x-1.5">
          <dt className="text-nexora-text-secondary">{w(g.what, g.n)}:</dt>
          <dd className="break-words font-medium text-nexora-text-main">{renderMath(said(g), `g${i}`)}{g.unit && <> {renderMath(g.unit, `gu${i}`)}</>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Lines of working. `upTo` shows them one by one; the newest is marked. */
export function Working({ steps, upTo }: { steps: WorkStep[]; upTo?: number }) {
  const { w } = useWords();
  const shown = upTo === undefined ? steps : steps.slice(0, upTo + 1);
  return (
    <ol className="space-y-2">
      {shown.map((s, i) => (
        <li key={i} aria-current={upTo === i ? 'step' : undefined}
            className={cn('rounded-lg border px-3 py-2', upTo === i ? 'border-nexora-primary bg-nexora-surface-highlight/50' : 'border-nexora-border bg-white')}>
          <p className="text-xs text-nexora-text-secondary">{w(s.what, s.n)}</p>
          {s.formula && <p className="overflow-x-auto"><MathLine>{s.formula}</MathLine></p>}
          <p className="overflow-x-auto text-sm">
            {s.filled && s.filled !== s.formula && <><span aria-hidden>= </span><MathLine>{s.filled}</MathLine></>}{' '}
            <span className="font-semibold">= <Value value={s.value} unit={s.unit} /></span>
          </p>
        </li>
      ))}
    </ol>
  );
}

export function Results({ items }: { items: { what: string; n?: string | number; value: number; unit?: string }[] }) {
  const { w } = useWords();
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map((r, i) => (
        <div key={i} className="rounded-xl border border-nexora-border bg-nexora-surface-subtle px-3 py-2">
          <dt className="text-xs text-nexora-text-secondary">{w(r.what, r.n)}</dt>
          <dd className="text-base font-semibold text-nexora-text-main"><Value value={r.value} unit={r.unit} /></dd>
        </div>
      ))}
    </dl>
  );
}
