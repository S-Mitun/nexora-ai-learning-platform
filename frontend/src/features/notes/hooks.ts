import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Note, NoteFormat, NoteListItem, NotesOverview, NoteVersion } from '../../types';

export const noteKeys = {
  all: ['notes'] as const,
  list: (f: Record<string, string | undefined>) => ['notes', 'list', f] as const,
  note: (id: string) => ['notes', 'note', id] as const,
  versions: (id: string) => ['notes', 'versions', id] as const,
};

/** `unfiled`: with a subject, also the notes in no subject (a quick note, a saved answer from a chat with none). */
export function useNotes(filters: { kind?: string; subject_id?: string; unfiled?: boolean; topic_id?: string; q?: string }) {
  const params = new URLSearchParams();
  if (filters.kind && filters.kind !== 'all') params.set('kind', filters.kind);
  if (filters.subject_id) params.set('subject_id', filters.subject_id);
  if (filters.subject_id && filters.unfiled) params.set('unfiled', 'true');
  if (filters.topic_id) params.set('topic_id', filters.topic_id);
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  const query = params.toString();
  return useQuery({
    // keyed by the request actually sent: "all" / "" / missing filters share one cache entry
    queryKey: noteKeys.list(Object.fromEntries(params)),
    queryFn: () => api.get<{ notes: NoteListItem[] }>(`/notes${query ? `?${query}` : ''}`),
  });
}

/** My Learning → Saved knowledge: how many notes per subject. */
export const useNotesOverview = () =>
  useQuery({ queryKey: [...noteKeys.all, 'overview'], queryFn: () => api.get<NotesOverview>('/notes/overview') });

export const useNote = (id: string | null) =>
  useQuery({ queryKey: noteKeys.note(id ?? ''), queryFn: () => api.get<{ note: Note }>(`/notes/${id}`), enabled: Boolean(id) });

export const useNoteVersions = (id: string | null, enabled: boolean) =>
  useQuery({
    queryKey: noteKeys.versions(id ?? ''),
    queryFn: () => api.get<{ versions: NoteVersion[] }>(`/notes/${id}/versions`),
    enabled: Boolean(id) && enabled,
  });

export function useNoteActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: noteKeys.all });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
  };
  const create = useMutation({
    mutationFn: (body: { title?: string; body?: string; kind?: 'mine' | 'quick'; subject_id?: string | null; topic_id?: string | null }) =>
      api.post<{ note: Note }>('/notes', body),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, ...values }: { id: string; title?: string; body?: string; pinned?: boolean;
      subject_id?: string | null; topic_id?: string | null }) => api.patch<{ note: Note }>(`/notes/${id}`, values),
    onSuccess: (data) => { qc.setQueryData(noteKeys.note(data.note.id), data); refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del<void>(`/notes/${id}`), onSuccess: refresh });
  const restore = useMutation({
    mutationFn: ({ id, versionId }: { id: string; versionId: string }) =>
      api.post<{ note: Note }>(`/notes/${id}/versions/${versionId}/restore`),
    onSuccess: (data) => { qc.setQueryData(noteKeys.note(data.note.id), data); refresh(); },
  });
  const generate = useMutation({
    mutationFn: (body: { subject_id?: string | null; topic_id?: string | null; format: NoteFormat; language: string }) =>
      api.post<{ note: Note; grounding: string }>('/notes/generate', body),
    onSuccess: refresh,
  });
  const fromAnswer = useMutation({
    mutationFn: (messageId: string) => api.post<{ note: Note; existing?: boolean }>('/notes/from-answer', { message_id: messageId }),
    onSuccess: refresh,
  });
  return { create, update, remove, restore, generate, fromAnswer };
}
