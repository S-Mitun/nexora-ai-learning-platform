import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { ExamPlan, LearningPath, NextSteps, PathStep, PlanHead, PlanInput, PlanTask, StudyOrder, TopicRoute } from './types';

export const pathwayKeys = {
  all: ['pathways'] as const,
  next: (f: Record<string, string>) => ['pathways', 'next', f] as const,
  order: (subject: string) => ['pathways', 'order', subject] as const,
  route: (topic: string) => ['pathways', 'route', topic] as const,
  mine: (subject?: string) => ['pathways', 'mine', subject ?? ''] as const,
  exams: (subject?: string) => ['pathways', 'exams', subject ?? ''] as const,
  exam: (id: string) => ['pathways', 'exam', id] as const,
};

export function useNextSteps({ subjectId, focus, limit = 8, enabled = true }: { subjectId?: string; focus?: string; limit?: number; enabled?: boolean } = {}) {
  const f: Record<string, string> = { limit: String(limit) };
  if (subjectId) f.subject_id = subjectId;
  if (focus) f.focus = focus;
  return useQuery({
    queryKey: pathwayKeys.next(f),
    queryFn: () => api.get<NextSteps>(`/pathways/next?${new URLSearchParams(f).toString()}`),
    enabled,
  });
}

export const useStudyOrder = (subjectId: string) =>
  useQuery({ queryKey: pathwayKeys.order(subjectId), queryFn: () => api.get<StudyOrder>(`/pathways/order?subject_id=${subjectId}`), enabled: Boolean(subjectId) });

export const useTopicRoute = (topicId: string) =>
  useQuery({ queryKey: pathwayKeys.route(topicId), queryFn: () => api.get<TopicRoute>(`/pathways/route/${topicId}`) });

export const useMyPaths = (subjectId?: string) =>
  useQuery({ queryKey: pathwayKeys.mine(subjectId), queryFn: () => api.get<{ paths: LearningPath[] }>(`/pathways/mine${subjectId ? `?subject_id=${subjectId}` : ''}`) });

export const useExamPlans = (subjectId?: string) =>
  useQuery({ queryKey: pathwayKeys.exams(subjectId), queryFn: () => api.get<{ plans: PlanHead[] }>(`/pathways/exams${subjectId ? `?subject_id=${subjectId}` : ''}`) });

export const useExamPlan = (id: string) =>
  useQuery({ queryKey: pathwayKeys.exam(id), queryFn: () => api.get<ExamPlan>(`/pathways/exams/${id}`) });

/** Opened, done or not now. A done or dismissed suggestion leaves the list at once and does not come back. */
export function useSuggestionFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { key: string; status: 'opened' | 'done' | 'dismissed' }) => api.post<{ saved: boolean }>('/pathways/next/feedback', body),
    onSuccess: (_, body) => { if (body.status !== 'opened') void qc.invalidateQueries({ queryKey: ['pathways', 'next'] }); },
  });
}

export function usePathActions() {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['pathways', 'mine'] });
  const create = useMutation({
    mutationFn: (body: { title: string; subject_id: string | null; steps: { title?: string; topic_id?: string }[] }) => api.post<{ path: LearningPath }>('/pathways/mine', body),
    onSuccess: () => { refresh(); void qc.invalidateQueries({ queryKey: ['workspace'] }); },
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; title?: string; order?: string[] }) => api.patch<{ path: LearningPath }>(`/pathways/mine/${id}`, body), onSettled: refresh,
  });
  const addStep = useMutation({
    mutationFn: ({ id, ...body }: { id: string; title?: string; topic_id?: string }) => api.post<{ path: LearningPath }>(`/pathways/mine/${id}/steps`, body), onSuccess: refresh,
  });
  const tick = useMutation({
    mutationFn: ({ id, step, done }: { id: string; step: string; done: boolean }) => api.patch<{ step: PathStep }>(`/pathways/mine/${id}/steps/${step}`, { done }), onSettled: refresh,
  });
  const removeStep = useMutation({ mutationFn: ({ id, step }: { id: string; step: string }) => api.del<void>(`/pathways/mine/${id}/steps/${step}`), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.del<void>(`/pathways/mine/${id}`), onSuccess: refresh });
  return { create, update, addStep, tick, removeStep, remove };
}

export function useExamActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['pathways'] });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
  const keep = (data: ExamPlan) => { qc.setQueryData(pathwayKeys.exam(data.plan.id), data); refresh(); };
  const create = useMutation({ mutationFn: (body: PlanInput) => api.post<ExamPlan>('/pathways/exams', body), onSuccess: keep });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string } & Partial<Omit<PlanInput, 'subject_id' | 'unit_ids'>>) => api.patch<ExamPlan>(`/pathways/exams/${id}`, body), onSuccess: keep,
  });
  const replan = useMutation({ mutationFn: (id: string) => api.post<ExamPlan>(`/pathways/exams/${id}/replan`), onSuccess: keep });
  const tick = useMutation({
    mutationFn: ({ plan, task, done }: { plan: string; task: string; done: boolean }) =>
      api.patch<{ task: PlanTask; topic_status: string | null }>(`/pathways/exams/${plan}/tasks/${task}`, { done }),
    onSettled: () => { refresh(); void qc.invalidateQueries({ queryKey: ['curriculum'] }); }, // a studied topic is marked in the syllabus
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del<void>(`/pathways/exams/${id}`), onSuccess: refresh });
  return { create, update, replan, tick, remove };
}
