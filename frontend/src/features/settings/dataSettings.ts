/** What Nexora deletes by itself (23R). Everything is off until the student switches it on. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface DataSettings {
  trash_notice_seen: boolean; trash_purge: boolean; trash_days: number; trash_starts_at: string | null;
  chat_keep_months: 6 | 12 | 24 | null; chat_starts_at: string | null;
}
export interface DataSettingsChange { trash_purge?: boolean; trash_notice_seen?: boolean; chat_keep_months?: 6 | 12 | 24 | null }
const KEY = ['data-settings'] as const;

export const useDataSettings = () =>
  useQuery({ queryKey: KEY, queryFn: () => api.get<DataSettings>('/users/me/data-settings'), staleTime: 60_000 });

export function useChangeDataSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DataSettingsChange) => api.put<DataSettings>('/users/me/data-settings', body),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
