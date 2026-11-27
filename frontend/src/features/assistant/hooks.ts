import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiStream, ApiException } from '../../lib/api';
import type { Chat, ChatMessageRow, ChatSource } from '../../types';

export const chatKeys = {
  list: ['assistant', 'chats'] as const,
  chat: (id: string) => ['assistant', 'chat', id] as const,
};

export const useChats = () =>
  useQuery({ queryKey: chatKeys.list, queryFn: () => api.get<{ chats: Chat[] }>('/assistant/chats') });

export const useChat = (id: string | null) =>
  useQuery({
    queryKey: chatKeys.chat(id ?? ''),
    queryFn: () => api.get<{ chat: Chat; messages: ChatMessageRow[] }>(`/assistant/chats/${id}`),
    enabled: Boolean(id),
  });

export type ChatFocus = Partial<Pick<Chat, 'subject_id' | 'topic_id' | 'material_ids' | 'mode' | 'level' | 'language' | 'title'>>;

export function useChatActions() {
  const qc = useQueryClient();
  const refresh = (id?: string) => {
    void qc.invalidateQueries({ queryKey: chatKeys.list });
    if (id) void qc.invalidateQueries({ queryKey: chatKeys.chat(id) });
  };
  const create = useMutation({
    mutationFn: (focus: ChatFocus) => api.post<{ chat: Chat }>('/assistant/chats', focus),
    onSuccess: () => refresh(),
  });
  const update = useMutation({
    mutationFn: ({ id, ...values }: ChatFocus & { id: string }) => api.patch<{ chat: Chat }>(`/assistant/chats/${id}`, values),
    onSuccess: (data) => {
      qc.setQueryData<{ chat: Chat; messages: ChatMessageRow[] }>(chatKeys.chat(data.chat.id),
        (old) => (old ? { ...old, chat: data.chat } : old));
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del<void>(`/assistant/chats/${id}`),
    onSuccess: () => refresh(),
  });
  return { create, update, remove };
}

export interface Live {
  question: string;
  step: string | null;
  text: string;
  sources: ChatSource[];
  error: string | null;
  saved?: boolean;  // the server saved the failed turn as a message: the chat shows it, not this live copy
}

/** Ask a question and follow the answer as it is written; the saved messages replace it when it is done. */
export function useAsk(chatId: string | null) {
  const qc = useQueryClient();
  const [live, setLive] = useState<Live | null>(null);
  const abort = useRef<AbortController | null>(null);

  const ask = useCallback(async (question: string, id = chatId) => {
    if (!id) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setLive({ question, step: 'checking', text: '', sources: [], error: null });
    try {
      await apiStream(`/assistant/chats/${id}/ask`, { question }, (e) => {
        const data = e.data as Record<string, unknown>;
        if (e.event === 'status') setLive((l) => l && { ...l, step: String(data.step) });
        else if (e.event === 'sources') setLive((l) => l && { ...l, sources: data.sources as ChatSource[] });
        else if (e.event === 'delta') setLive((l) => l && { ...l, text: l.text + String(data.text) });
        else if (e.event === 'error') {
          setLive((l) => l && { ...l, error: String(data.message), step: null, saved: Boolean(data.message_row) });
        }
      }, controller.signal);
    } catch (err) {
      const message = err instanceof ApiException ? err.message : 'The assistant could not answer.';
      setLive((l) => l && { ...l, error: message, step: null });
      await qc.invalidateQueries({ queryKey: chatKeys.chat(id) });
      return;
    }
    await qc.invalidateQueries({ queryKey: chatKeys.chat(id) });
    void qc.invalidateQueries({ queryKey: chatKeys.list });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
    setLive((l) => (l && l.error && !l.saved ? l : null));
  }, [chatId, qc]);

  // switching to another chat stops following this answer (it is saved and shows when you come back)
  const previous = useRef(chatId);
  useEffect(() => {
    if (previous.current && previous.current !== chatId) {
      abort.current?.abort();
      setLive(null);
    }
    previous.current = chatId;
  }, [chatId]);

  const stop = useCallback(() => {
    abort.current?.abort();
    setLive(null);
    if (chatId) void qc.invalidateQueries({ queryKey: chatKeys.chat(chatId) });
  }, [chatId, qc]);

  return { ask, stop, live, clearError: () => setLive(null) };
}
