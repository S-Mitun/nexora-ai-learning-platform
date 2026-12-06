import { useEffect } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import type { ActivityPage, WorkspaceHome } from '../../types';
import { useAuth } from '../auth/AuthProvider';

export const workspaceKeys = {
  all: ['workspace'] as const,
  home: ['workspace', 'home'] as const,
  activity: (f: { subject?: string; group?: string }) => ['workspace', 'activity', f] as const,
};

export const useHome = () =>
  useQuery({ queryKey: workspaceKeys.home, queryFn: () => api.get<WorkspaceHome>('/workspace/home') });

/** The subject the student is working in: the one of their latest recorded activity (Home's "Resume …"). Forms that
 * need a subject start with it, so the student does not pick it again in every hub (2026-12-06 in-app test). */
export function useCurrentSubjectId(): string {
  const home = useHome();
  return home.data?.recent_activity?.find((e) => e.subject_id)?.subject_id ?? '';
}

export function useActivity(filters: { subject?: string; group?: string }) {
  return useInfiniteQuery({
    queryKey: workspaceKeys.activity(filters),
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: '20' });
      if (pageParam) q.set('before', String(pageParam));
      if (filters.subject) q.set('subject_id', filters.subject);
      if (filters.group) q.set('group', filters.group);
      return api.get<ActivityPage>(`/workspace/activity?${q.toString()}`);
    },
    getNextPageParam: (last) => last.next_before,
  });
}

/**
 * Live refresh: Supabase Realtime streams the user's new learning events (RLS-filtered),
 * so Home and My Learning update without reloading.
 */
export function useLiveWorkspace(): void {
  const qc = useQueryClient();
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`learning-events-${user.id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'learning_events', filter: `user_id=eq.${user.id}` },
        () => void qc.invalidateQueries({ queryKey: workspaceKeys.all }))
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [qc, user]);
}
