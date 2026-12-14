import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { GapMap } from './types';

export const gapKeys = { map: (subjectId: string) => ['gaps', subjectId] as const };

/** Always asked again when the page opens: an answer given a minute ago changes the map. */
export const useGapMap = (subjectId: string) =>
  useQuery({ queryKey: gapKeys.map(subjectId), queryFn: () => api.get<GapMap>(`/gaps?subject_id=${subjectId}`), enabled: Boolean(subjectId),
    staleTime: 0, refetchOnMount: 'always' });
