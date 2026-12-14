/**
 * Instant screens after a reload (14R review): the last data each screen showed is kept in this browser and shown at
 * once on the next visit, while fresh data is fetched in the background (React Query refetches stale data on its own).
 *
 * * Only successful results of the main screens are kept (not file contents, page images or article texts).
 * * The copy belongs to one signed-in student: it is dropped on sign-out or when another student signs in, and it
 *   expires after a day.
 * * At most ~1.5 MB is stored; when the browser refuses (quota), nothing is kept — the app works as before.
 */
import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from '@tanstack/react-query';

const KEY = 'nexora.cache.v1';
/** Answers being written in the answer coach (26R), kept until they are handed in; dropped with the cache. */
export const DRAFTS_KEY = 'nexora.coach.drafts.v1';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_BYTES = 1_500_000;
const SAVE_EVERY_MS = 1_000;
// Top-level query keys worth keeping: the data every screen starts from.
const KEEP = new Set(['academics', 'workspace', 'curriculum', 'materials', 'notes', 'assistant', 'jobs', 'notifications',
  'me', 'context', 'ai', 'subjects', 'preferences']);

interface Saved { user: string; at: number; state: DehydratedState }

function read(): Saved | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    return saved && typeof saved.user === 'string' && Date.now() - saved.at < MAX_AGE_MS ? saved : null;
  } catch {
    return null;
  }
}

/** Show the last saved screens at once (call before the first render). Returns whose data it was. */
export function restoreCache(client: QueryClient): string | null {
  const saved = read();
  if (!saved) return null;
  try {
    hydrate(client, saved.state);
    return saved.user;
  } catch {
    forgetCache();
    return null;
  }
}

export function forgetCache(): void {
  try { window.localStorage.removeItem(KEY); window.localStorage.removeItem(DRAFTS_KEY); } catch { /* storage unavailable */ }
}

const keep = (q: Query) => q.state.status === 'success' && typeof q.queryKey[0] === 'string' && KEEP.has(q.queryKey[0])
  && !q.queryKey.some((part) => part === 'content' || part === 'pages' || part === 'article');

/** Keep saving what the screens show for this student (throttled). Returns a function that stops it. */
export function keepCache(client: QueryClient, user: string): () => void {
  let timer: number | null = null;
  const save = () => {
    timer = null;
    try {
      const raw = JSON.stringify({ user, at: Date.now(), state: dehydrate(client, { shouldDehydrateQuery: keep }) });
      if (raw.length <= MAX_BYTES) window.localStorage.setItem(KEY, raw);
    } catch { /* quota or private mode: simply not kept */ }
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && timer === null) timer = window.setTimeout(save, SAVE_EVERY_MS);
  });
  return () => {
    unsubscribe();
    if (timer !== null) window.clearTimeout(timer);
  };
}
