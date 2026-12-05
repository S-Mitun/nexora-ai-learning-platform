import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { forgetCache, keepCache, restoreCache } from '../lib/persist';

const KEY = 'nexora.cache.v1';

describe('saved screens (instant reload)', () => {
  beforeEach(() => {
    const store = new Map<string, string>(); // Node's own localStorage hides the browser one in tests
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
    });
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the main screens of the signed-in student and shows them again after a reload', () => {
    const before = new QueryClient();
    const stop = keepCache(before, 'student-1');
    before.setQueryData(['academics', 'contexts'], [{ id: 'c1', name: 'Class 12' }]);
    before.setQueryData(['materials', 'document', 'd1', 'content'], 'a very long text');
    before.setQueryData(['unknown-screen'], 1);
    vi.advanceTimersByTime(1_100);
    stop();

    const after = new QueryClient();
    expect(restoreCache(after)).toBe('student-1');
    expect(after.getQueryData(['academics', 'contexts'])).toEqual([{ id: 'c1', name: 'Class 12' }]);
    expect(after.getQueryData(['materials', 'document', 'd1', 'content'])).toBeUndefined(); // file texts are not kept
    expect(after.getQueryData(['unknown-screen'])).toBeUndefined();
  });

  it('forgets saved screens after a day or when asked', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ user: 'u', at: Date.now() - 25 * 3600_000, state: {} }));
    expect(restoreCache(new QueryClient())).toBeNull();

    window.localStorage.setItem(KEY, JSON.stringify({ user: 'u', at: Date.now(), state: { queries: [], mutations: [] } }));
    forgetCache();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('ignores a damaged copy', () => {
    window.localStorage.setItem(KEY, '{not json');
    expect(restoreCache(new QueryClient())).toBeNull();
  });
});
