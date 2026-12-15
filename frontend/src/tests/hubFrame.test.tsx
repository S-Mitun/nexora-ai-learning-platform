import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
const channel = vi.hoisted(() => ({ on: vi.fn(), subscribe: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => channel, removeChannel: vi.fn() },
}));

import { ROUTER_FUTURE, createQueryClient } from '../App';
import { HubFrame } from '../app/shell/HubFrame';
import '../i18n';

const subject = (id: string, syllabus: unknown) => ({
  id, context_id: 'ctx', name: `Subject ${id}`, code: null, description: null, credits: null, color: null, position: 0,
  archived_at: null, created_at: '', syllabus,
});

function fakeApi(subjects: unknown[], files: unknown[]) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    const route = url.replace('/api/v1', '');
    const body = route.startsWith('/subjects') ? { context_id: 'ctx', regulation: null, subjects }
      : route.startsWith('/materials') ? { items: files, overview: {} } : [];
    return new Response(JSON.stringify(body), { status: 200 });
  }));
}

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
  });
});

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; }

function mount(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}>
        <HubFrame hub="labs" title="Labs" line="Practise by doing"
          section1={(id) => <p>Section one of {id}</p>} section2={(id) => <p>Section two of {id}</p>} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Hub frame', () => {
  it('section 1 without a syllabus asks for it', async () => {
    fakeApi([subject('s1', null)], []);
    mount('/labs');
    expect(await screen.findByText('Upload the syllabus of Subject s1 first')).toBeInTheDocument();
    expect(screen.queryByText(/Section one of/)).toBeNull();
    const button = screen.getByRole('link', { name: 'Upload syllabus' });
    expect(button).toHaveAttribute('href', '/subjects?subject=s1&tab=syllabus');
  });

  it('section tab lives in the address', async () => {
    fakeApi([subject('s1', { version_id: 'v1' })], [{ id: 'f1' }]);
    const first = mount('/labs');
    expect(await screen.findByText('Section one of s1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Doubts from your notes' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('section=2'));
    expect(await screen.findByText('Section two of s1')).toBeInTheDocument();
    first.unmount();
    mount('/labs?section=2');
    expect(await screen.findByText('Section two of s1')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'true');
  });

  it('section 2 without files says how to add them', async () => {
    fakeApi([subject('s1', { version_id: 'v1' })], []);
    mount('/labs?section=2');
    expect(await screen.findByText('Add teacher notes or your own files to ask doubts here')).toBeInTheDocument();
    expect(screen.queryByText(/Section two of/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Add files' })).toHaveAttribute('href', '/files');
  });

  it('section 2 of a hub that needs no files opens without them', async () => {
    fakeApi([subject('s1', { version_id: 'v1' })], []);
    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter initialEntries={['/notes?section=2']} future={ROUTER_FUTURE}>
          <HubFrame hub="articles" title="Articles" line="Read and write" needsFiles={false}
            section1={(id) => <p>Section one of {id}</p>} section2={(id) => <p>Section two of {id}</p>} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Section two of s1')).toBeInTheDocument();
    expect(screen.queryByText('Add teacher notes or your own files to ask doubts here')).toBeNull();
  });

  it('the subject picker changes only this hub', async () => {
    fakeApi([subject('s1', { version_id: 'v1' }), subject('s2', { version_id: 'v1' })], [{ id: 'f1' }]);
    mount('/labs');
    await screen.findByText('Section one of s1');
    await userEvent.selectOptions(screen.getByRole('combobox'), 's2');
    expect(await screen.findByText('Section one of s2')).toBeInTheDocument();
    expect(screen.getByTestId('where').textContent).toContain('subject=s2');
    expect(store.get('nexora.hub.ctx.labs')).toBe('s2');
    expect([...store.keys()].filter((k) => !k.endsWith('.labs'))).toEqual([]);
  });

  it('a failed subject list shows the error with a retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ detail: 'boom' }), { status: 500 })));
    mount('/labs');
    expect(await screen.findByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
    expect(screen.queryByText('Add a subject to begin')).toBeNull();
  });

  it('section 2 waits for the files list before asking to add files', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
      const route = url.replace('/api/v1', '');
      if (route.startsWith('/materials')) {
        await gate;
        return new Response(JSON.stringify({ items: [{ id: 'f1' }], overview: {} }), { status: 200 });
      }
      return new Response(JSON.stringify({ context_id: 'ctx', regulation: null, subjects: [subject('s1', { version_id: 'v1' })] }), { status: 200 });
    }));
    mount('/labs?section=2');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Add teacher notes or your own files to ask doubts here')).toBeNull();
    release();
    expect(await screen.findByText('Section two of s1')).toBeInTheDocument();
  });
});
