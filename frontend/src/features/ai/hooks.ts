/** Language & speech services shared by every hub (Sarvam translate / Bulbul read-aloud), plus capability status. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, apiBlob } from '../../lib/api';

export type AiLanguage = 'en-IN' | 'ta-IN' | 'te-IN' | 'hi-IN';

export interface AiCapability {
  key: string; provider: 'groq' | 'sarvam' | 'gemini' | 'tesseract'; model: string | null; configured: boolean; used_for: string; note: string | null;
}

export const useAiCapabilities = () =>
  useQuery({ queryKey: ['ai', 'capabilities'], queryFn: () => api.get<{ capabilities: AiCapability[] }>('/ai/capabilities') });

export const useTranslate = () =>
  useMutation({
    mutationFn: (body: { text: string; target: AiLanguage }) =>
      api.post<{ text: string; source: string; target: string; provider: string }>('/ai/translate', body),
  });

/** Returns an object URL for the spoken audio (caller revokes it). */
export const useSpeak = () =>
  useMutation({
    mutationFn: async (body: { text: string; language: AiLanguage }) => URL.createObjectURL(await apiBlob('/ai/speak', body)),
  });
