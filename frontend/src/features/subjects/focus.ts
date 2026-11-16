/**
 * The subject the student is working on right now, shared by every hub (Curriculum coverage and compare,
 * Materials "By unit & topic", upload defaults, Home's next step).
 *
 * It follows the student: opening a subject workspace or choosing a subject in any selector makes it the focus.
 * Until then it falls back to a subject that already has a syllabus — never silently to "the first subject".
 * Stored per academic context in this browser only (a convenience, not a record).
 */
import { useCallback, useSyncExternalStore } from 'react';
import { useSubjects } from './hooks';

const listeners = new Set<() => void>();
const key = (contextId: string) => `nexora.focusSubject.${contextId}`;

function read(contextId: string | undefined): string | null {
  if (!contextId) return null;
  try {
    return window.localStorage.getItem(key(contextId));
  } catch {
    return null;
  }
}

export function setFocusSubject(contextId: string | undefined, subjectId: string): void {
  if (!contextId || !subjectId) return;
  try {
    window.localStorage.setItem(key(contextId), subjectId);
  } catch {
    /* private mode: the focus simply isn't remembered */
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key?.startsWith('nexora.focusSubject.')) listener(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

/** [focused subject id ('' while loading), change focus] */
export function useFocusSubject(): [string, (subjectId: string) => void] {
  const subjects = useSubjects();
  const contextId = subjects.data?.context_id;
  const stored = useSyncExternalStore(subscribe, () => read(contextId), () => null);
  const list = subjects.data?.subjects ?? [];
  const focus = list.find((s) => s.id === stored)?.id
    ?? list.find((s) => s.syllabus?.version_id)?.id
    ?? list[0]?.id
    ?? '';
  const change = useCallback((id: string) => setFocusSubject(contextId, id), [contextId]);
  return [focus, change];
}
