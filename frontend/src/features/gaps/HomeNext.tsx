/** Home: the one topic to fix next with its reason, from the Gap Map. Without one (no syllabus, nothing waiting, or the
 *  map cannot be reached) the old suggestion is shown, so the card is never empty. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '../../components/ui/primitives';
import { NextTopic } from './GapMapPage';
import { useGapMap } from './hooks';

export function HomeNext({ subjectId, children }: { subjectId: string; children: ReactNode }) {
  const { t } = useTranslation();
  const map = useGapMap(subjectId);
  if (subjectId && map.isPending) return <Skeleton className="h-16" />;
  if (!map.data?.next) return <>{children}</>;
  return (
    <div className="space-y-3" data-testid="home-gap">
      <NextTopic map={map.data} compact />
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span className="text-nexora-text-secondary">{map.data.subject.name}</span>
        <Link to="/gaps" className="text-nexora-primary hover:underline">{t('gaps.whole_map')}</Link>
      </p>
    </div>
  );
}
