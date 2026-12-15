import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
const channel = vi.hoisted(() => ({ on: vi.fn(), subscribe: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => channel, removeChannel: vi.fn() },
}));

import { createQueryClient } from '../App';
import { ToastProvider } from '../components/ui/toast';
import { SubjectWorkspacePage } from '../features/subjects/SubjectWorkspacePage';
import { useHubSubject, type HubKey } from '../features/subjects/hubSubject';
import { Route, Routes } from 'react-router-dom';

const subject = (id: string, syllabus: unknown) => ({
  id, context_id: 'ctx', name: `Subject ${id}`, code: null, description: null, credits: null, color: null, position: 0,
  archived_at: null, created_at: '', syllabus,
});
const withSyllabus = { version_id: 'v1' };

function fakeApi(subjects: unknown[]) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    const route = url.replace('/api/v1', '');
    const id = /^\/subjects\/([^/?]+)/.exec(route)?.[1];
    const body = id
      ? { subject: subject(id, null), syllabus: null, versions: [] }
      : route.startsWith('/subjects') ? { context_id: 'ctx', regulation: null, subjects } : [];
    return new Response(JSON.stringify(body), { status: 200 });
  }));
}

function wrapper(path: string) {
  const client = createQueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{children}</MemoryRouter></QueryClientProvider>
  );
}

function mountHub(hub: HubKey, path = `/${hub}`) {
  return renderHook(() => useHubSubject(hub), { wrapper: wrapper(path) });
}

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
  });
  fakeApi([subject('s1', withSyllabus), subject('s2', withSyllabus)]);
});

describe('Hub subject', () => {
  it('a subject chosen in Labs does not change Practice', async () => {
    const labs = mountHub('labs');
    await waitFor(() => expect(labs.result.current[0]).toBe('s1'));
    act(() => labs.result.current[1]('s2'));
    await waitFor(() => expect(labs.result.current[0]).toBe('s2'));
    const practice = mountHub('practice');
    await waitFor(() => expect(practice.result.current[0]).toBe('s1'));
  });

  it('other tabs never change this page', async () => {
    const labs = mountHub('labs');
    await waitFor(() => expect(labs.result.current[0]).toBe('s1'));
    window.localStorage.setItem('nexora.hub.ctx.labs', 's2');
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'nexora.hub.ctx.labs' })); });
    expect(labs.result.current[0]).toBe('s1');
  });

  it('the address wins', async () => {
    window.localStorage.setItem('nexora.hub.ctx.labs', 's1');
    const labs = mountHub('labs', '/labs?subject=s2');
    await waitFor(() => expect(labs.result.current[0]).toBe('s2'));
  });

  it('opening a subject workspace changes no hub', async () => {
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}><ToastProvider>
        <MemoryRouter initialEntries={['/subjects/s2']}>
          <Routes><Route path="/subjects/:subjectId" element={<SubjectWorkspacePage />} /></Routes>
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    await screen.findByText('Subject s2');
    const gaps = mountHub('gaps');
    await waitFor(() => expect(gaps.result.current[0]).toBe('s1'));
    const keys = [...store.keys()];
    expect(keys.filter((k) => k.endsWith('.gaps'))).toEqual([]);
  });

  it('first visit takes the first subject with a syllabus', async () => {
    fakeApi([subject('s0', null), subject('s1', withSyllabus)]);
    const home = mountHub('home');
    await waitFor(() => expect(home.result.current[0]).toBe('s1'));
  });

  it('an unknown subject in the address falls back to the first subject with a syllabus', async () => {
    fakeApi([subject('s0', null), subject('s1', withSyllabus)]);
    const labs = mountHub('labs', '/labs?subject=gone');
    expect(labs.result.current[0]).toBe('gone');
    await waitFor(() => expect(labs.result.current[0]).toBe('s1'));
  });
});
