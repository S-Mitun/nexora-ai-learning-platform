/** Home › Recommended next step: the best suggestion of the 22R engine with its reason. While there are no signals (or the
 *  engine cannot be reached) the old rule of Home is shown instead, so the card is never empty. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { Skeleton } from '../../components/ui/primitives';
import { useSubjects } from '../subjects/hooks';
import { useNextSteps, useSuggestionFeedback } from './hooks';
import { suggestionLink, suggestionTitle, suggestionWhy } from './NextSteps';

export function HomeNextStep({ focus, fallback }: { focus: string; fallback: { title: string; why: string; to: string } }) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const next = useNextSteps({ focus: focus || undefined, limit: 1, enabled: !subjects.isLoading }); // asked once, with the subject
  const feedback = useSuggestionFeedback();
  const best = next.data?.suggestions?.[0];
  if (next.isPending) return <Skeleton className="h-16" />;
  const shown = best ? { title: suggestionTitle(best, t), why: suggestionWhy(best, t), to: suggestionLink(best) } : fallback;
  return (
    <div data-testid="home-next" data-from={best ? 'engine' : 'rule'}>
      <p className="text-sm font-medium text-nexora-text-main">{shown.title}</p>
      <p className="mt-1 text-xs text-nexora-text-secondary">{shown.why}</p>
      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <Link to={shown.to} className="inline-flex items-center gap-1 text-nexora-primary hover:underline"
              onClick={() => { if (best) feedback.mutate({ key: best.key, status: 'opened' }); }}>
          <ArrowRight className="w-4 h-4" aria-hidden /> {t('home.go')}
        </Link>
        {best && <Link to="/pathways" className="text-nexora-primary hover:underline">{t('pathways.see_all')}</Link>}
      </div>
    </div>
  );
}
