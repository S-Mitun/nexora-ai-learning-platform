/** Data of the answer-writing coach (26R): length guides, questions by marks, attempts, and the unsent draft. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { DRAFTS_KEY } from '../../../lib/persist';
import type { ChatSource, PracticeLevel } from '../../../types';

export type CoachBoard = 'anna_university' | 'cbse' | 'other';
export interface CoachGuide {
  board: CoachBoard; marks: number; words_from: number; words_to: number;
  /** the most words an answer may have before it can be handed in */
  cap: number; plan: string[]; needed: number; yours?: boolean;
}
export interface CoachGuides {
  suggested: CoachBoard; course_board: string | null; official: boolean;
  boards: { board: CoachBoard; guides: CoachGuide[] }[];
}
export interface CoachKeyPoint { point: string; marks: number; evidence: string; source: string; grounding: 'material' | 'general' }
export interface CoachTask {
  id: string; subject_id: string | null; topic_id: string | null; board: CoachBoard; marks: number; level: PracticeLevel;
  language: string; title: string; question: string; question_by: 'student' | 'ai';
  grounding: 'material' | 'mixed' | 'general'; level_match: string | null; created_at: string;
  points: number; guide: CoachGuide;
  /** only after the first attempt */
  key_points: CoachKeyPoint[] | null; model_answer: string | null; model_words: number | null; sources: ChatSource[];
}
export interface CoachMark { point: string; marks: number; awarded: number; quote: string; missing: string; source: string }
export interface CoachAdvice { code: string; good: boolean; n: number | null }
export interface CoachAttempt {
  id: string; answer: string; words: number; status: 'waiting' | 'marked'; waiting_reason: 'busy' | 'limit' | 'not_set_up' | null;
  score: number | null; max_score: number; points: CoachMark[]; advice: CoachAdvice[]; feedback: string; created_at: string;
}
export interface CoachTaskFull { task: CoachTask; attempts: CoachAttempt[] }
export interface CoachTaskRow {
  id: string; title: string; question: string; marks: number; level: PracticeLevel; board: CoachBoard; created_at: string;
  attempts: number; latest: number | null; best: number | null; waiting: boolean; section?: 1 | 2;
}
export interface NewCoachTask {
  /** 1: the question and its key points come from the syllabus sources · 2: from the student's own files */
  section: 1 | 2; board: CoachBoard; marks: number; level: PracticeLevel; subject_id: string | null; unit_id: string | null;
  topic_id: string | null; question: string | null; language: string;
}

export const coachKeys = {
  all: ['coach'] as const,
  guides: ['coach', 'guides'] as const,
  guide: (board: string, marks: number) => ['coach', 'guides', board, marks] as const,
  tasks: (subject: string, section: 1 | 2) => ['coach', 'tasks', subject, section] as const,
  task: (id: string) => ['coach', 'task', id] as const,
};

export const useCoachGuides = () =>
  useQuery({ queryKey: coachKeys.guides, queryFn: () => api.get<CoachGuides>('/coach/guides') });

export const useCoachGuide = (board: CoachBoard, marks: number, enabled: boolean) =>
  useQuery({
    queryKey: coachKeys.guide(board, marks),
    queryFn: () => api.get<{ guide: CoachGuide }>(`/coach/guides/${board}/${marks}`), enabled,
  });

export const useCoachTasks = (subjectId: string, section: 1 | 2) =>
  useQuery({
    queryKey: coachKeys.tasks(subjectId, section),
    queryFn: () => api.get<{ tasks: CoachTaskRow[] }>(`/coach/tasks?subject_id=${subjectId}&section=${section}`),
  });

export const useCoachTask = (id: string) =>
  useQuery({ queryKey: coachKeys.task(id), queryFn: () => api.get<CoachTaskFull>(`/coach/tasks/${id}`) });

export function useCoachActions() {
  const qc = useQueryClient();
  const keep = (data: CoachTaskFull) => {
    qc.setQueryData(coachKeys.task(data.task.id), data);
    void qc.invalidateQueries({ queryKey: ['coach', 'tasks'] });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
  const guidesChanged = () => void qc.invalidateQueries({ queryKey: coachKeys.guides });
  const create = useMutation({
    mutationFn: (body: NewCoachTask) => api.post<CoachTaskFull>('/coach/tasks', body), onSuccess: keep,
  });
  const handIn = useMutation({
    mutationFn: ({ id, answer }: { id: string; answer: string }) =>
      api.post<CoachTaskFull>(`/coach/tasks/${id}/attempts`, { answer }),
    onSuccess: (data) => { keepDraft(data.task.id, ''); keep(data); }, // saved on the server now
  });
  const markAgain = useMutation({
    mutationFn: (attemptId: string) => api.post<CoachTaskFull>(`/coach/attempts/${attemptId}/mark`), onSuccess: keep,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del<void>(`/coach/tasks/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['coach', 'tasks'] }),
  });
  const saveGuide = useMutation({
    mutationFn: (body: Pick<CoachGuide, 'board' | 'marks' | 'words_from' | 'words_to'>) =>
      api.put<{ guide: CoachGuide }>('/coach/guides', body),
    onSuccess: guidesChanged,
  });
  const resetGuide = useMutation({
    mutationFn: ({ board, marks }: Pick<CoachGuide, 'board' | 'marks'>) =>
      api.del<{ guide: CoachGuide }>(`/coach/guides/${board}/${marks}`),
    onSuccess: guidesChanged,
  });
  return { create, handIn, markAgain, remove, saveGuide, resetGuide };
}

/** Words as the server counts them: any run of text with a letter or a digit in it, in any script. */
export const countWords = (text: string): number => (text.match(/\S*[\p{L}\p{N}_]\S*/gu) ?? []).length;

// ------------------------------------------------------------------ the answer being written
// Kept in this browser until it is handed in, so a reload or a lost connection does not lose it. Signing out drops it.
type Drafts = Record<string, { text: string; at: number }>;
const MAX_DRAFTS = 10;

function readDrafts(): Drafts {
  try { return JSON.parse(window.localStorage.getItem(DRAFTS_KEY) ?? '{}') as Drafts; } catch { return {}; }
}

export const readDraft = (taskId: string): string => readDrafts()[taskId]?.text ?? '';

/** An empty text forgets the draft. */
export function keepDraft(taskId: string, text: string): void {
  const drafts = readDrafts();
  delete drafts[taskId];
  const next = Object.entries(text ? { ...drafts, [taskId]: { text, at: Date.now() } } : drafts)
    .sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_DRAFTS);
  try { window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(Object.fromEntries(next))); } catch { /* storage full or off */ }
}
