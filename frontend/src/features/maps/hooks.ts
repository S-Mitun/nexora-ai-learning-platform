import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { ConceptInfo, ConceptMap, Expansion, MapGraph, MapHead, MapLevel, MapVersion, TopicLinks } from './types';

export const mapKeys = {
  all: ['maps'] as const,
  list: (subject?: string) => ['maps', 'list', subject ?? ''] as const,
  one: (id: string) => ['maps', 'one', id] as const,
  versions: (id: string) => ['maps', 'versions', id] as const,
  links: (subject: string) => ['maps', 'links', subject] as const,
  concept: (topic: string, label: string, language: string) => ['maps', 'concept', topic, label, language] as const,
};

export const useMaps = (subjectId?: string) =>
  useQuery({
    queryKey: mapKeys.list(subjectId),
    queryFn: () => api.get<{ maps: MapHead[] }>(`/maps${subjectId ? `?subject_id=${subjectId}` : ''}`),
  });

export const useConceptMap = (id: string | null) =>
  useQuery({
    queryKey: mapKeys.one(id ?? ''),
    queryFn: () => api.get<{ map: ConceptMap }>(`/maps/${id}`),
    enabled: Boolean(id),
    staleTime: 0, gcTime: 0, // opening a map always reads its newest version; the editor then owns its copy
  });

export const useMapVersions = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: mapKeys.versions(id),
    queryFn: () => api.get<{ rev: number; versions: MapVersion[] }>(`/maps/${id}/versions`),
    enabled,
  });

export const useTopicLinks = (subjectId: string) =>
  useQuery({
    queryKey: mapKeys.links(subjectId),
    queryFn: () => api.get<TopicLinks>(`/maps/prerequisites?subject_id=${subjectId}`),
    enabled: Boolean(subjectId),
  });

export const useConcept = (topicId: string | null, label: string, language: string) =>
  useQuery({
    queryKey: mapKeys.concept(topicId ?? '', label, language),
    queryFn: () => {
      const q = new URLSearchParams({ label: label.slice(0, 200), language });
      if (topicId) q.set('topic_id', topicId);
      return api.get<ConceptInfo>(`/maps/concept?${q.toString()}`);
    },
    enabled: label.trim().length > 1,
  });

export interface BuildPlace { subject_id?: string | null; unit_id?: string | null; topic_id?: string | null }

export function useMapActions() {
  const qc = useQueryClient();
  const lists = () => {
    void qc.invalidateQueries({ queryKey: ['maps', 'list'] });
    void qc.invalidateQueries({ queryKey: ['maps', 'versions'] });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
  const keep = ({ map }: { map: ConceptMap }) => {
    qc.setQueryData(mapKeys.one(map.id), { map });
    lists();
  };
  const build = useMutation({
    mutationFn: (body: BuildPlace & { level: MapLevel }) => api.post<{ map: ConceptMap }>('/maps/build', body),
    onSuccess: (data) => { keep(data); void qc.invalidateQueries({ queryKey: ['maps', 'links'] }); },
  });
  const create = useMutation({
    mutationFn: (body: BuildPlace & { title: string; graph: MapGraph; copied_from?: string | null }) =>
      api.post<{ map: ConceptMap }>('/maps', body),
    onSuccess: keep,
  });
  const save = useMutation({
    mutationFn: ({ id, ...body }: { id: string; base_rev: number; title: string; graph: MapGraph }) =>
      api.put<{ map: ConceptMap }>(`/maps/${id}`, body),
    onSuccess: keep,
  });
  const restore = useMutation({
    mutationFn: ({ id, rev }: { id: string; rev: number }) => api.post<{ map: ConceptMap }>(`/maps/${id}/versions/${rev}/restore`),
    onSuccess: keep,
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del<void>(`/maps/${id}`), onSuccess: lists });
  const expand = useMutation({
    mutationFn: (body: { label: string; subject_id?: string | null; topic_id?: string | null; level: MapLevel }) =>
      api.post<Expansion>('/maps/expand', body),
  });
  return { build, create, save, restore, remove, expand };
}

export function useLinkActions(subjectId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: mapKeys.links(subjectId) });
    void qc.invalidateQueries({ queryKey: ['pathways'] }); // the study order and the next steps follow these links
  };
  const label = useMutation({
    mutationFn: (body: { topic_id: string; needs_topic_id: string; decision: 'confirm' | 'remove' | 'reverse' }) =>
      api.post<{ labels: number; needed: number }>('/maps/prerequisites/label', body),
    onSuccess: refresh,
  });
  const find = useMutation({
    mutationFn: () => api.post<{ found: number; passages: number }>('/maps/prerequisites/find', { subject_id: subjectId }),
    onSuccess: refresh,
  });
  return { label, find };
}
