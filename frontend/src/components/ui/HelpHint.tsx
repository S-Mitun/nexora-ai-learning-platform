import { HelpCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/**
 * Plain-language "How this works" panel (plain-language rule): every advanced hub explains itself
 * in a few steps the first time, collapsed afterwards.
 */
export function HelpHint({ steps, title }: { steps: string[]; title?: string }) {
  const { t } = useTranslation();
  return (
    <details className="group mb-6 rounded-xl border border-nexora-border bg-nexora-surface-subtle px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-nexora-primary">
        <HelpCircle className="w-4 h-4" aria-hidden /> {title ?? t('help.how_it_works')}
      </summary>
      <ol className="mt-3 list-decimal space-y-1 pl-6 text-sm text-nexora-text-secondary">
        {steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
    </details>
  );
}
