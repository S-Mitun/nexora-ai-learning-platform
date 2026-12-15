/**
 * The subject one hub is showing. Every hub keeps its own: choosing a subject in Labs never changes Practice,
 * and another open tab never changes this page.
 *
 * Order of choice: `?subject=` in the address, then the subject this hub remembered in this browser (if it still
 * exists), then the first subject with a syllabus, then the first subject, else '' (still loading or no subjects).
 */
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSubjects } from './hooks';

export type HubKey = 'home' | 'syllabus' | 'files' | 'gaps' | 'labs' | 'practice' | 'tutor' | 'revision' |
  'articles' | 'pathways' | 'progress' | 'coach';

const key = (contextId: string, hub: HubKey) => `nexora.hub.${contextId}.${hub}`;

function read(contextId: string | undefined, hub: HubKey): string | null {
  if (!contextId) return null;
  try {
    return window.localStorage.getItem(key(contextId, hub));
  } catch {
    return null;
  }
}

function write(contextId: string | undefined, hub: HubKey, subjectId: string): void {
  if (!contextId) return;
  try {
    window.localStorage.setItem(key(contextId, hub), subjectId);
  } catch {
    /* private mode: the choice is kept in the address only */
  }
}

/** [subject id ('' while loading), choose a subject for this hub] */
export function useHubSubject(hub: HubKey): [subjectId: string, choose: (id: string) => void] {
  const subjects = useSubjects();
  const [params, setParams] = useSearchParams();
  const contextId = subjects.data?.context_id;
  const list = subjects.data?.subjects ?? [];
  const asked = params.get('subject');
  // once the list is here, an address id that is not one of the subjects is ignored
  const fromAddress = asked && (!subjects.data || list.some((s) => s.id === asked)) ? asked : null;
  const remembered = read(contextId, hub);
  const subjectId = fromAddress
    || list.find((s) => s.id === remembered)?.id
    || list.find((s) => s.syllabus?.version_id)?.id
    || list[0]?.id
    || '';
  const choose = useCallback((id: string) => {
    if (!id) return;
    write(contextId, hub, id);
    setParams((p) => { const next = new URLSearchParams(p); next.set('subject', id); return next; }, { replace: true });
  }, [contextId, hub, setParams]);
  return [subjectId, choose];
}
