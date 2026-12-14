import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Level } from '../labs/engine/spec';
import type { CnnAnswer, Comparison, Language, SavedVisual, TopicDiagram } from './types';

export const visualKeys = {
  cnn: ['visuals', 'cnn'] as const,
  saved: ['visuals', 'saved'] as const,
  comparisons: (subject?: string) => ['visuals', 'comparisons', subject ?? ''] as const,
  diagrams: (subject?: string, topic?: string) => ['visuals', 'diagrams', subject ?? '', topic ?? ''] as const,
};
const query = (values: Record<string, string | undefined>) => {
  const qs = new URLSearchParams(Object.entries(values).filter((x): x is [string, string] => Boolean(x[1]))).toString();
  return qs ? `?${qs}` : '';
};

/** The trained digit network and a few test digits, or the honest answer that it is not installed. */
export const useCnn = (enabled = true) => useQuery({ queryKey: visualKeys.cnn, queryFn: () => api.get<CnnAnswer>('/visuals/cnn'), enabled, staleTime: 10 * 60_000 });

export const useSavedVisuals = () => useQuery({ queryKey: visualKeys.saved, queryFn: () => api.get<{ visuals: SavedVisual[] }>('/visuals/saved') });
export const useComparisons = (subject?: string) =>
  useQuery({ queryKey: visualKeys.comparisons(subject), queryFn: () => api.get<{ comparisons: Comparison[] }>(`/visuals/comparisons${query({ subject_id: subject })}`) });
export const useDiagrams = (subject?: string, topic?: string) =>
  useQuery({ queryKey: visualKeys.diagrams(subject, topic), queryFn: () => api.get<{ diagrams: TopicDiagram[] }>(`/visuals/diagrams${query({ subject_id: subject, topic_id: topic })}`) });

export interface CompareAsk { a: string; b: string; kind: 'versus' | 'old_new'; level: Level; language: Language; subject_id?: string | null; topic_id?: string | null }
export interface SaveVisual { visual_id: string; level: Level; example: string; formula?: string | null; subject_id?: string | null; topic_id?: string | null }

export function useVisualActions() {
  const qc = useQueryClient();
  const fresh = (what: string) => () => { void qc.invalidateQueries({ queryKey: ['visuals', what] }); };
  return {
    compare: useMutation({ mutationFn: (body: CompareAsk) => api.post<{ comparison: Comparison }>('/visuals/comparisons', body), onSuccess: fresh('comparisons') }),
    removeComparison: useMutation({ mutationFn: (id: string) => api.del<void>(`/visuals/comparisons/${id}`), onSuccess: fresh('comparisons') }),
    draw: useMutation({ mutationFn: (body: { topic_id: string; level: Level; language: Language; kind: 'flow' | 'parts' }) => api.post<{ diagram: TopicDiagram }>('/visuals/diagrams', body), onSuccess: fresh('diagrams') }),
    removeDiagram: useMutation({ mutationFn: (id: string) => api.del<void>(`/visuals/diagrams/${id}`), onSuccess: fresh('diagrams') }),
    save: useMutation({ mutationFn: (body: SaveVisual) => api.post<{ visual: SavedVisual }>('/visuals/saved', body), onSuccess: fresh('saved') }),
    removeSaved: useMutation({ mutationFn: (id: string) => api.del<void>(`/visuals/saved/${id}`), onSuccess: fresh('saved') }),
  };
}
