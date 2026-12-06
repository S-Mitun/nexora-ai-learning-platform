/** Home › Today: practice tests started but not handed in yet (nothing is shown when there are none). */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePracticeOverview } from './hooks';

export function UnfinishedPractice() {
  const { t } = useTranslation();
  const overview = usePracticeOverview();
  const sets = overview.data?.unfinished ?? [];
  if (sets.length === 0) return null;
  return (
    <div className="space-y-1" data-testid="home-unfinished-practice">
      <p className="text-xs font-medium text-nexora-text-secondary">{t('practice.home_unfinished')}</p>
      <ul className="space-y-1">
        {sets.slice(0, 3).map((s) => (
          <li key={s.id}>
            <Link to={`/practice/${s.id}`} className="flex items-center gap-2 text-sm text-nexora-primary hover:underline">
              <span className="min-w-0 flex-1 truncate">{s.title}</span>
              <span className="text-xs text-nexora-text-secondary">{t('practice.answered_of', { done: s.answered, total: s.count })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
