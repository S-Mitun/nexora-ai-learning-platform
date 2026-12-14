import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { practiceKeys } from '../practice/hooks';
import type { MemoryForecast, MistakePatterns, ProgressOverview, RepairSet } from './types';

export const PERIODS = [7, 28, 84, 168] as const;
const query = (values: Record<string, string | undefined>) => {
  const q = new URLSearchParams(Object.entries(values).filter(([, v]) => v) as [string, string][]).toString();
  return q ? `?${q}` : '';
};

export const useProgress = (days: number, subjectId?: string) =>
  useQuery({
    queryKey: ['analytics', 'overview', days, subjectId ?? ''],
    queryFn: () => api.get<ProgressOverview>(`/analytics/overview${query({ days: String(days), subject_id: subjectId, detail: subjectId ? 'true' : undefined })}`),
    placeholderData: (prev, old) => (old?.queryKey[3] === (subjectId ?? '') ? prev : undefined), // a new period keeps the page in place
  });

export const usePatterns = (subjectId?: string) =>
  useQuery({
    queryKey: ['analytics', 'mistakes', subjectId ?? ''],
    queryFn: () => api.get<MistakePatterns>(`/analytics/mistakes${query({ subject_id: subjectId })}`),
  });

export function useRepair() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { question_id: string; count: number; language: string }) => api.post<RepairSet>('/analytics/mistakes/practice', body),
    onSuccess: (data) => {
      qc.setQueryData(practiceKeys.set(data.set.id), data);
      void qc.invalidateQueries({ queryKey: practiceKeys.all });
    },
  });
}

export const useMemoryForecast = (exam: string | null, subjectId?: string) =>
  useQuery({
    queryKey: ['analytics', 'memory', exam ?? '', subjectId ?? ''],
    queryFn: () => api.get<MemoryForecast>(`/analytics/memory-forecast${query({ exam: exam ?? undefined, subject_id: subjectId })}`),
    placeholderData: (prev) => prev,
  });
