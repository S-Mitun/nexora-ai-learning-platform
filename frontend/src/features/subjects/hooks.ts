import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiFetch } from '../../lib/api';
import type {
  CurriculumOverview, ParseResponse, Subject, SubjectCoverage, SubjectDetail, SyllabusExtras, TopicKnowledge, TopicStatus,
} from '../../types';

export const curriculumKeys = {
  subjects: ['curriculum', 'subjects'] as const,
  subject: (id: string) => ['curriculum', 'subject', id] as const,
  overview: ['curriculum', 'overview'] as const,
};

export interface SubjectsResponse {
  context_id: string;
  regulation: string | null;
  subjects: (Subject & { syllabus: SubjectCoverage | null })[];
}

export const useSubjects = (includeArchived = false) =>
  useQuery({
    queryKey: [...curriculumKeys.subjects, includeArchived],
    queryFn: () => api.get<SubjectsResponse>(`/subjects${includeArchived ? '?include_archived=true' : ''}`),
  });

export const useSubject = (id: string, versionId?: string) =>
  useQuery({
    queryKey: [...curriculumKeys.subject(id), versionId ?? 'active'],
    queryFn: () => api.get<SubjectDetail>(`/subjects/${id}${versionId ? `?version_id=${versionId}` : ''}`),
    enabled: Boolean(id),
  });

export const useCurriculumOverview = () =>
  useQuery({ queryKey: curriculumKeys.overview, queryFn: () => api.get<CurriculumOverview>('/curriculum/overview') });

/** Curriculum changes affect subjects, Home's next step, My Learning and Progress. */
function useInvalidateCurriculum() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['curriculum'] });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
}

export function useCreateSubject() {
  const invalidate = useInvalidateCurriculum();
  return useMutation({
    mutationFn: (body: { name: string; code?: string; description?: string; credits?: number }) =>
      api.post<Subject>('/subjects', body),
    onSuccess: invalidate,
  });
}

export function useUpdateSubject(id: string) {
  const invalidate = useInvalidateCurriculum();
  return useMutation({
    mutationFn: (body: Partial<Pick<Subject, 'name' | 'code' | 'description' | 'credits'>>) =>
      api.patch<Subject>(`/subjects/${id}`, body),
    onSuccess: invalidate,
  });
}

export function useArchiveSubject() {
  const invalidate = useInvalidateCurriculum();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api.post<Subject>(`/subjects/${id}/${archived ? 'archive' : 'restore'}`),
    onSuccess: invalidate,
  });
}

export function useParseSyllabus() {
  return useMutation({
    mutationFn: ({ file, text }: { file?: File; text?: string }) => {
      const form = new FormData();
      if (file) form.append('file', file);
      if (text) form.append('text', text);
      return apiFetch<ParseResponse>('/curriculum/parse', { method: 'POST', body: form });
    },
  });
}

export interface SyllabusPayload {
  regulation: string | null;
  course_code: string | null;
  course_title: string | null;
  source: 'manual' | 'import' | 'import_ai' | 'official';
  source_filename?: string | null;
  source_text?: string | null;
  activate?: boolean;
  units: { number: number | null; title: string; hours: number | null; topics: { title: string; subtopics: string[] }[];
    tools?: string[] }[];
  outcomes: { code: string; description: string; level?: string | null }[];
}

/** Payload = core structure + the rest of the syllabus (credits, hours, objectives, labs, books, links). */
export type FullSyllabusPayload = SyllabusPayload & Partial<SyllabusExtras>;

export function useSaveSyllabus() {
  const invalidate = useInvalidateCurriculum();
  return useMutation({
    mutationFn: ({ subjectId, payload }: { subjectId: string; payload: FullSyllabusPayload }) =>
      api.post<SubjectDetail>(`/subjects/${subjectId}/syllabus`, payload),
    onSuccess: invalidate,
  });
}

export function useActivateVersion() {
  const invalidate = useInvalidateCurriculum();
  return useMutation({
    mutationFn: (versionId: string) => api.post<SubjectDetail>(`/syllabus/versions/${versionId}/activate`),
    onSuccess: invalidate,
  });
}

export function useTopicProgress(subjectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ topicId, status }: { topicId: string; status: TopicStatus }) =>
      api.put(`/syllabus/topics/${topicId}/progress`, { status }),
    // Optimistic: the topic flips immediately; the server confirms (or we roll back).
    onMutate: async ({ topicId, status }) => {
      const key = [...curriculumKeys.subject(subjectId), 'active'];
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<SubjectDetail>(key);
      if (previous?.syllabus) {
        const units = previous.syllabus.units.map((u) => {
          const topics = u.topics.map((t) => (t.id === topicId ? { ...t, status } : t));
          return { ...u, topics, completed: topics.filter((t) => t.status === 'completed').length };
        });
        qc.setQueryData<SubjectDetail>(key, {
          ...previous,
          syllabus: { ...previous.syllabus, units, completed_count: units.reduce((n, u) => n + u.completed, 0) },
        });
      }
      return { previous, key };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(ctx.key, ctx.previous);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['curriculum'] });
      void qc.invalidateQueries({ queryKey: ['workspace'] });
      void qc.invalidateQueries({ queryKey: ['pathways'] }); // the next steps and the study order follow the status
    },
  });
}

export const useTopicKnowledge = (topicId: string) =>
  useQuery({
    queryKey: ['topic-knowledge', topicId],
    queryFn: () => api.get<TopicKnowledge>(`/syllabus/topics/${topicId}/knowledge`),
    enabled: Boolean(topicId),
  });
