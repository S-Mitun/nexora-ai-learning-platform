/** 10R background work, notifications inbox, prepare-all and the off-topic decision. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
export interface JobStage { name: string; status: 'waiting' | 'running' | 'done'; note?: string }
export interface Job {
  id: string; kind: string; target: Record<string, string>; status: JobStatus; stages: JobStage[];
  attempts: number; max_attempts: number; error: string | null; result: Record<string, unknown> | null;
  created_at: string; started_at: string | null; finished_at: string | null; run_after: string | null;
}
export interface JobsResponse { jobs: Job[]; counts: Record<'queued' | 'running' | 'done' | 'failed', number> }
export interface Notification {
  id: string; kind: 'off_topic' | 'links_ready' | 'job_failed' | 'articles_ready' | 'revision_due' | 'data_deleted'; title: string; body: string;
  link: string | null; data: Record<string, unknown>; read_at: string | null; created_at: string;
}

export const jobKeys = {
  jobs: (materialId?: string) => ['jobs', materialId ?? 'all'] as const,
  inbox: ['notifications'] as const,
};

const busy = (d?: JobsResponse) => Boolean(d?.counts && (d.counts.queued || d.counts.running));

/** Polls while anything is waiting or running; quiet otherwise. */
export function useJobs(materialId?: string) {
  return useQuery({
    queryKey: jobKeys.jobs(materialId),
    queryFn: () => api.get<JobsResponse>(`/jobs${materialId ? `?material_id=${materialId}` : ''}`),
    refetchInterval: (q) => (busy(q.state.data) ? 3000 : false),
  });
}

export function useCancelJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<{ status: string }>(`/jobs/${id}/cancel`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['jobs'] }),
  });
}

export function useNotifications() {
  return useQuery({
    queryKey: jobKeys.inbox,
    queryFn: () => api.get<{ items: Notification[]; unread: number }>('/notifications'),
    refetchInterval: 30_000,
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string | 'all') =>
      api.post<{ status: string }>(id === 'all' ? '/notifications/read-all' : `/notifications/${id}/read`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: jobKeys.inbox }),
  });
}

export function usePrepareAll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { subject_id?: string } = {}) =>
      api.post<{ topics: number; already_ready: number; queued: number }>('/syllabus/prepare-all', body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['jobs'] }),
  });
}

export function useRelevanceDecision(materialId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { decision: 'keep' | 'move'; context_id?: string }) =>
      api.post<{ status: string }>(`/materials/${materialId}/relevance`, body),
    onSuccess: () => {
      for (const key of [['materials'], ['jobs'], jobKeys.inbox, ['workspace'], ['curriculum']]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}
