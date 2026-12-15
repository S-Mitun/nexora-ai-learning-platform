import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { PracticeLevel, RevisionCard, RevisionMade, RevisionOverview, RevisionRating, RevisionReview, RevisionSettings, RevisionStats } from '../../types';

export const revisionKeys = {
  all: ['revision'] as const,
  overview: ['revision', 'overview'] as const,
  queue: (f: Record<string, string>) => ['revision', 'queue', f] as const,
  cards: (f: Record<string, string>) => ['revision', 'cards', f] as const,
  difficult: (subject?: string) => ['revision', 'difficult', subject ?? ''] as const,
  history: ['revision', 'history'] as const,
  stats: (days: number, subject?: string) => ['revision', 'stats', days, subject ?? ''] as const,
  settings: ['revision', 'settings'] as const,
};

function query(filters: Record<string, string | undefined>): [Record<string, string>, string] {
  const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v && v !== 'all')) as Record<string, string>;
  const qs = new URLSearchParams(clean).toString();
  return [clean, qs ? `?${qs}` : ''];
}

export const useRevisionOverview = (enabled = true) =>
  useQuery({ queryKey: revisionKeys.overview, queryFn: () => api.get<RevisionOverview>('/revision/overview'), enabled });

/** `unfiled: 'true'`: with a subject, also the cards in no subject (the Revision hub's own subject). */
export function useRevisionQueue(filters: { subject_id?: string; topic_id?: string; mode?: 'today' | 'difficult'; unfiled?: string }, enabled = true) {
  const [key, qs] = query(filters);
  return useQuery({
    queryKey: revisionKeys.queue(key),
    queryFn: () => api.get<{ cards: RevisionCard[]; new_left: number; now: string }>(`/revision/queue${qs}`),
    enabled, staleTime: 0, gcTime: 0, // a session always starts from the current schedule
  });
}

export function useRevisionCards(filters: { subject_id?: string; topic_id?: string; note_id?: string; origin?: string; state?: string; q?: string; section?: string; unfiled?: string }) {
  const [key, qs] = query(filters);
  return useQuery({
    queryKey: revisionKeys.cards(key),
    queryFn: () => api.get<{ cards: RevisionCard[]; total: number }>(`/revision/cards${qs}`),
  });
}

export const useDifficultCards = (subjectId?: string, unfiled = false) =>
  useQuery({
    queryKey: [...revisionKeys.difficult(subjectId), unfiled],
    queryFn: () => api.get<{ cards: RevisionCard[]; forgotten: number; lapses: number }>(
      `/revision/difficult${subjectId ? `?subject_id=${subjectId}${unfiled ? '&unfiled=true' : ''}` : ''}`),
  });

export const useRevisionHistory = () =>
  useQuery({
    queryKey: revisionKeys.history,
    queryFn: () => api.get<{ reviews: RevisionReview[]; next_before: string | null }>('/revision/history?limit=100'),
  });

export const useRevisionStats = (days = 30, subjectId?: string, unfiled = false) =>
  useQuery({
    queryKey: [...revisionKeys.stats(days, subjectId), unfiled],
    queryFn: () => api.get<RevisionStats>(
      `/revision/stats?days=${days}${subjectId ? `&subject_id=${subjectId}${unfiled ? '&unfiled=true' : ''}` : ''}`),
  });

export const useRevisionSettings = () =>
  useQuery({ queryKey: revisionKeys.settings, queryFn: () => api.get<RevisionSettings>('/revision/settings') });

export interface MakeCards {
  section: 1 | 2; subject_id?: string | null; unit_id?: string | null; topic_id?: string | null; level: PracticeLevel; count: number; language: string;
}

export function useRevisionActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: revisionKeys.all });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
  const generate = useMutation({ mutationFn: (body: MakeCards) => api.post<RevisionMade>('/revision/cards/generate', body), onSuccess: refresh });
  const fromNote = useMutation({
    mutationFn: ({ noteId, ...body }: { noteId: string; level: PracticeLevel; count: number }) =>
      api.post<RevisionMade>(`/revision/cards/from-note/${noteId}`, body),
    onSuccess: refresh,
  });
  const create = useMutation({
    mutationFn: (body: { front: string; back: string; subject_id?: string | null; topic_id?: string | null; language: string }) =>
      api.post<{ card: RevisionCard }>('/revision/cards', body),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; front?: string; back?: string; suspended?: boolean }) =>
      api.patch<{ card: RevisionCard }>(`/revision/cards/${id}`, body),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del<void>(`/revision/cards/${id}`), onSuccess: refresh });
  // a review does not refresh the session's own queue (the session keeps its order); the rest refreshes at the end
  const review = useMutation({
    mutationFn: ({ id, rating, duration_ms }: { id: string; rating: RevisionRating; duration_ms?: number }) =>
      api.post<{ card: RevisionCard; interval_s: number; lapse: boolean }>(`/revision/cards/${id}/review`, { rating, duration_ms }),
  });
  const finish = useMutation({
    mutationFn: (body: { started_at: string; subject_id?: string | null }) =>
      api.post<{ reviewed: number; forgotten: number; minutes: number; again?: number; cards?: number }>('/revision/sessions/done', body),
    onSuccess: refresh,
  });
  const saveSettings = useMutation({
    mutationFn: (body: Partial<RevisionSettings>) => api.put<RevisionSettings>('/revision/settings', body),
    onSuccess: (data) => { qc.setQueryData(revisionKeys.settings, data); void qc.invalidateQueries({ queryKey: revisionKeys.overview }); },
  });
  return { generate, fromNote, create, update, remove, review, finish, saveSettings };
}

/** "in 10 minutes", "in 3 days" — the gap a button would give (seconds), in the student's language. */
export function gapText(seconds: number, locale: string): string {
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (seconds < 3600) return fmt.format(Math.max(1, Math.round(seconds / 60)), 'minute');
  if (seconds < 86400) return fmt.format(Math.round(seconds / 3600), 'hour');
  const days = Math.round(seconds / 86400);
  if (days < 45) return fmt.format(days, 'day');
  if (days < 540) return fmt.format(Math.round(days / 30), 'month');
  return fmt.format(Math.round(days / 365), 'year');
}
