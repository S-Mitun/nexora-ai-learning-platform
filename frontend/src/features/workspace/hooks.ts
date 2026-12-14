import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import type { ActivityCalendar, ActivityPage, WorkspaceHome } from '../../types';
import { useAuth } from '../auth/AuthProvider';

export interface ActivityFilters { subject?: string; group?: string; day?: string }

export const workspaceKeys = {
  all: ['workspace'] as const,
  home: ['workspace', 'home'] as const,
  currentSubject: ['workspace', 'current-subject'] as const,
  activity: (f: ActivityFilters) => ['workspace', 'activity', f] as const,
  calendar: (year: number | null) => ['workspace', 'calendar', year] as const,
};

export const useHome = () =>
  useQuery({ queryKey: workspaceKeys.home, queryFn: () => api.get<WorkspaceHome>('/workspace/home') });

/** The subject the student is working in: the one of their latest recorded activity (Home's "Resume …"). Forms that
 * need a subject start with it, so the student does not pick it again in every hub (2026-12-06 in-app test). */
export function useCurrentSubjectId(): string {
  const current = useQuery({
    queryKey: workspaceKeys.currentSubject,
    queryFn: () => api.get<{ subject_id: string | null }>('/workspace/current-subject'),
  });
  return current.data?.subject_id ?? '';
}

export function useActivity(filters: ActivityFilters) {
  return useInfiniteQuery({
    queryKey: workspaceKeys.activity(filters),
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: '20' });
      if (pageParam) q.set('before', String(pageParam));
      if (filters.subject) q.set('subject_id', filters.subject);
      if (filters.group) q.set('group', filters.group);
      if (filters.day) q.set('day', filters.day);
      return api.get<ActivityPage>(`/workspace/activity?${q.toString()}`);
    },
    getNextPageParam: (last) => last.next_before,
  });
}

/** Activity per day and per group for one year, or the last 53 weeks when `year` is null. */
export const useCalendar = (year: number | null) =>
  useQuery({
    queryKey: workspaceKeys.calendar(year),
    queryFn: () => api.get<ActivityCalendar>(`/workspace/calendar${year ? `?year=${year}` : ''}`),
    placeholderData: (prev) => prev,
  });

/**
 * Live refresh: Supabase Realtime streams the user's new learning events (RLS filtered),
 * so Home, My Learning and Progress update without reloading. Returns true while connected.
 */
export function useLiveWorkspace(): boolean {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`learning-events-${user.id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'learning_events', filter: `user_id=eq.${user.id}` },
        () => void qc.invalidateQueries({ queryKey: workspaceKeys.all }))
      .subscribe((status) => setLive(status === 'SUBSCRIBED'));
    return () => {
      setLive(false);
      void supabase.removeChannel(channel);
    };
  }, [qc, user]);
  return live;
}
