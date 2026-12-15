import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { MistakeReport, PracticeLevel, PracticeOverview, PracticeQuestion, PracticeSetFull, PracticeSetSummary, QuestionType, ReportReason } from '../../types';

export const practiceKeys = {
  all: ['practice'] as const,
  overview: (section?: 1 | 2) => ['practice', 'overview', section ?? 'all'] as const,
  set: (id: string) => ['practice', 'set', id] as const,
  sets: (subject?: string) => ['practice', 'sets', subject ?? ''] as const,
  bank: (f: Record<string, string>) => ['practice', 'bank', f] as const,
  mistakes: (subject?: string, section?: 1 | 2) => ['practice', 'mistakes', subject ?? '', section ?? 'all'] as const,
};

/** Unfinished and recent tests: of one section (1 from your syllabus, 2 from your notes), or of both. */
export const usePracticeOverview = (section?: 1 | 2) =>
  useQuery({ queryKey: practiceKeys.overview(section),
    queryFn: () => api.get<PracticeOverview>(`/practice/overview${section ? `?section=${section}` : ''}`) });

export const usePracticeSet = (id: string | null) =>
  useQuery({ queryKey: practiceKeys.set(id ?? ''), queryFn: () => api.get<PracticeSetFull>(`/practice/sets/${id}`), enabled: Boolean(id) });

export const usePracticeSets = (subjectId?: string) =>
  useQuery({
    queryKey: practiceKeys.sets(subjectId),
    queryFn: () => api.get<{ sets: PracticeSetSummary[] }>(`/practice/sets${subjectId ? `?subject_id=${subjectId}` : ''}`),
  });

export function useQuestionBank(filters: { subject_id?: string; level?: string; type?: string; grounding?: string; state?: string }) {
  const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v && v !== 'all') as [string, string][]);
  return useQuery({
    queryKey: practiceKeys.bank(Object.fromEntries(params)),
    queryFn: () => api.get<{ questions: PracticeQuestion[] }>(`/practice/questions${params.toString() ? `?${params}` : ''}`),
  });
}

/** Wrong answers and patterns, of one subject and one section when given. */
export function useMistakes(subjectId?: string, section?: 1 | 2) {
  const params = new URLSearchParams();
  if (subjectId) params.set('subject_id', subjectId);
  if (section) params.set('section', String(section));
  const query = params.toString();
  return useQuery({
    queryKey: practiceKeys.mistakes(subjectId, section),
    queryFn: () => api.get<MistakeReport>(`/practice/mistakes${query ? `?${query}` : ''}`),
  });
}

export interface NewTest {
  /** material_id: section 2 only, a quiz from this one file */
  section: 1 | 2; material_id?: string; subject_id?: string | null; unit_id?: string | null; topic_id?: string | null; level: PracticeLevel | 'auto';
  count: number; types: QuestionType[]; time_limit_min: number | null; language: string;
}

export function usePracticeActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: practiceKeys.all });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
  const keep = (data: PracticeSetFull) => { qc.setQueryData(practiceKeys.set(data.set.id), data); refresh(); };
  const create = useMutation({
    mutationFn: (body: NewTest) => api.post<PracticeSetFull>('/practice/sets', body), onSuccess: keep,
  });
  const retryMistakes = useMutation({
    mutationFn: (body: { section?: 1 | 2; subject_id?: string | null; count?: number }) => api.post<PracticeSetFull>('/practice/sets/mistakes', body),
    onSuccess: keep,
  });
  const fromBank = useMutation({
    mutationFn: (body: { question_ids: string[]; title?: string; time_limit_min?: number | null }) =>
      api.post<PracticeSetFull>('/practice/sets/bank', body),
    onSuccess: keep,
  });
  const start = useMutation({
    mutationFn: (id: string) => api.post<{ set: PracticeSetSummary }>(`/practice/sets/${id}/start`),
    onSuccess: (data) => {
      qc.setQueryData<PracticeSetFull>(practiceKeys.set(data.set.id), (old) => (old ? { ...old, set: { ...old.set, ...data.set } } : old));
    },
  });
  const save = useMutation({
    mutationFn: ({ setId, questionId, ...body }: { setId: string; questionId: string; response: unknown; seconds?: number; sure?: number; page_shown?: boolean }) =>
      api.put<{ saved: boolean }>(`/practice/sets/${setId}/answers/${questionId}`, body),
  });
  const submit = useMutation({
    mutationFn: ({ id, answers }: { id: string; answers?: Record<string, unknown> }) =>
      api.post<PracticeSetFull>(`/practice/sets/${id}/submit`, { answers: answers ?? {} }),
    onSuccess: keep,
  });
  const regrade = useMutation({
    mutationFn: (id: string) => api.post<PracticeSetFull>(`/practice/sets/${id}/regrade`), onSuccess: keep,
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del<void>(`/practice/sets/${id}`), onSuccess: refresh });
  const removeQuestion = useMutation({ mutationFn: (id: string) => api.del<void>(`/practice/questions/${id}`), onSuccess: refresh });
  const report = useMutation({
    mutationFn: ({ questionId, setId, reason }: { questionId: string; setId: string; reason: ReportReason }) =>
      api.post<{ reported: boolean }>(`/practice/questions/${questionId}/report`, { reason, set_id: setId }),
    onSuccess: refresh,
  });
  return { report, create, retryMistakes, fromBank, start, save, submit, regrade, remove, removeQuestion };
}
