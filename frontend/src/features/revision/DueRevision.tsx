/** Home › Today: cards due for revision (nothing is shown when none are due). */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Layers } from 'lucide-react';
import { useRevisionOverview } from './hooks';

export function DueRevision() {
  const { t } = useTranslation();
  const overview = useRevisionOverview();
  const c = overview.data?.counts;
  const ready = c ? c.due + c.new_today : 0;
  if (!c || ready === 0) return null;
  return (
    <div className="space-y-1" data-testid="home-due-revision">
      <p className="text-xs font-medium text-nexora-text-secondary">{t('revision.home_due')}</p>
      <Link to="/revision" className="flex items-center gap-2 text-sm text-nexora-primary hover:underline">
        <Layers className="h-4 w-4" aria-hidden />
        <span>{t('revision.home_due_text', { count: ready })}</span>
      </Link>
    </div>
  );
}
