import { useEffect, useMemo } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useSubject } from '../subjects/hooks';
import type { Level } from './engine/spec';
import { labsForTopics, type LabEntry } from './registry';
import type { Experiment, ExperimentIn, LabResults, TopicLab, TopicLabRow } from './types';

export const labKeys = {
  all: ['labs'] as const,
  experiments: (lab: string) => ['labs', 'experiments', lab] as const,
  results: ['labs', 'results'] as const,
};

export interface TopicRef { id: string; title: string; unit: string }
export interface UnitLabs { id: string; number: number; title: string; topics: { id: string; title: string; labs: LabEntry[] }[] }

/** The topics of one subject from its syllabus, and the ready labs that belong to them. `units` keeps every topic in
 *  syllabus order with its own labs (none when no lab matches). */
export function useSubjectLabs(subjectId: string) {
  const detail = useSubject(subjectId);
  const syllabus = detail.data?.syllabus ?? null;
  return useMemo(() => {
    const topics: TopicRef[] = (syllabus?.units ?? []).flatMap((u) => u.topics.map((tp) => ({ id: tp.id, title: tp.title, unit: u.title })));
    // a subtopic counts for its topic: "Sorting: bubble, merge" may only name them below the title
    const texts = (syllabus?.units ?? []).flatMap((u) => u.topics.map((tp) => ({ title: tp.title, all: [tp.title, ...tp.subtopics.map((s) => s.title)] })));
    const found = labsForTopics(texts.flatMap((x) => x.all));
    const matches = found.map(({ lab, titles }) => ({ lab, topics: texts.filter((x) => x.all.some((s) => titles.includes(s))).map((x) => x.title) }));
    const units: UnitLabs[] = (syllabus?.units ?? []).map((u) => ({
      id: u.id, number: u.number, title: u.title,
      topics: u.topics.map((tp) => ({ id: tp.id, title: tp.title, labs: labsForTopics([tp.title, ...tp.subtopics.map((s) => s.title)]).map((x) => x.lab) })),
    }));
    return { loading: detail.isLoading, error: detail.error, hasSyllabus: Boolean(syllabus), topics, matches, units };
  }, [detail.isLoading, detail.error, syllabus]);
}

/** A note that a lab was opened or run. A failure is ignored: the lab itself needs no server. */
export function noteLabEvent(labKey: string, event: 'opened' | 'predicted' | 'observed', level: Level, subjectId?: string | null): void {
  void api.post('/labs/events', { lab_key: labKey, event, level, subject_id: subjectId ?? null }).catch(() => undefined);
}

export function useLabOpened(labKey: string, level: Level, subjectId?: string) {
  useEffect(() => {
    noteLabEvent(labKey, 'opened', level, subjectId);
    // one note per opening, not one per level change
  }, [labKey]); // eslint-disable-line react-hooks/exhaustive-deps
}

export const useExperiments = (lab = '', subjectId = '') =>
  useInfiniteQuery({
    queryKey: [...labKeys.experiments(lab), subjectId],
    queryFn: ({ pageParam }) => {
      // with a subject (the Labs hub), also the experiments in no subject: saved from All labs or a direct link
      const params = new URLSearchParams({ limit: '20', ...(lab ? { lab_key: lab } : {}),
        ...(subjectId ? { subject_id: subjectId, unfiled: 'true' } : {}), ...(pageParam ? { before: pageParam } : {}) });
      return api.get<{ experiments: Experiment[]; next_before: string | null }>(`/labs/experiments?${params}`);
    },
    initialPageParam: '',
    getNextPageParam: (page) => page.next_before ?? undefined,
  });

export const useLabResults = (subjectId = '') =>
  useQuery({ queryKey: [...labKeys.results, subjectId],
    queryFn: () => api.get<LabResults>(`/labs/results${subjectId ? `?subject_id=${subjectId}&unfiled=true` : ''}`) });

export function useLabActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: labKeys.all });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
  return {
    save: useMutation({ mutationFn: (body: ExperimentIn) => api.post<{ experiment: Experiment }>('/labs/experiments', body), onSuccess: refresh }),
    update: useMutation({ mutationFn: ({ id, ...body }: { id: string; explanation?: string; title?: string }) => api.patch<{ experiment: Experiment }>(`/labs/experiments/${id}`, body), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api.del<void>(`/labs/experiments/${id}`), onSuccess: refresh }),
  };
}

// ---------------------------------------------------------------- labs the AI designs
export const useTopicLabs = (filter: { subject_id?: string; topic_id?: string }) => {
  const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
  return useQuery({ queryKey: ['labs', 'designs', query], queryFn: () => api.get<{ designs: TopicLabRow[] }>(`/labs/designs${query ? `?${query}` : ''}`) });
};

export const useTopicLab = (id: string) =>
  useQuery({ queryKey: ['labs', 'design', id], queryFn: () => api.get<{ design: TopicLab }>(`/labs/designs/${id}`), enabled: Boolean(id) });

export function useDesignActions() {
  const qc = useQueryClient();
  const refresh = () => { void qc.invalidateQueries({ queryKey: labKeys.all }); void qc.invalidateQueries({ queryKey: ['workspace'] }); };
  return {
    make: useMutation({ mutationFn: (body: { topic_id: string; level: Level; language: string }) => api.post<{ design: TopicLab }>('/labs/designs', body), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api.del<void>(`/labs/designs/${id}`), onSuccess: refresh }),
  };
}
