import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));

vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true,
  authRedirect: (path: string) => path,
  supabase: { auth: auth },
}));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';

const USER_ID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';

const me = {
  identity: { id: USER_ID, email: 'asha@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: {
    id: USER_ID, email: 'asha@example.com', full_name: 'Asha Kumar', avatar_url: null, ui_language: 'en',
    ai_language: 'en', onboarding_completed: true, created_at: '', updated_at: '',
  },
  active_context: { id: 'ctx-1', title: 'B.E. CSE · Semester 5', level_name: 'Undergraduate',
    programme_name: 'B.E. / B.Tech', department_name: 'CSE', term: 5 },
};

function subject(withSyllabus: boolean) {
  return {
    context_id: 'ctx-1', regulation: null,
    subjects: [{ id: 's1', name: 'Operating Systems', code: 'CS3451', archived_at: null,
      syllabus: withSyllabus ? { version_id: 'v1', version_no: 1, is_active: true } : null }],
  };
}

function mountAt(path: string, opts: { syllabus: boolean; files: number }) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    let body: unknown = [];
    if (url.endsWith('/users/me')) body = me;
    else if (url.includes('/subjects')) body = subject(opts.syllabus);
    else if (url.includes('/materials')) {
      body = { items: Array.from({ length: opts.files }, (_, i) => ({ id: `m${i}`, title: `File ${i}`, created_at: '2020-01-01T00:00:00Z' })), overview: {} };
    }
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter>
    </AppProviders>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
  auth.getSession.mockResolvedValue({
    data: { session: { access_token: 'jwt', user: { id: USER_ID, email: 'asha@example.com', app_metadata: {} } } },
  });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('menu in the order a student works', () => {
  it('menu lists the steps in order', async () => {
    mountAt('/labs', { syllabus: false, files: 0 });
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    const names = within(nav).getAllByRole('link').map((l) => l.textContent?.trim());
    expect(names).toEqual(['My syllabus', 'My notes', 'Gap Map', 'Labs', 'Practice', 'AI Tutor', 'Revision',
      'Articles', 'Pathways', 'Progress', 'Settings']);
    expect(within(nav).getByRole('link', { name: 'My syllabus' })).toHaveAttribute('href', '/subjects');
    expect(within(nav).getByRole('link', { name: 'My notes' })).toHaveAttribute('href', '/files');
    expect(within(nav).getByRole('link', { name: 'AI Tutor' })).toHaveAttribute('href', '/assistant');
    expect(within(nav).getByRole('link', { name: 'Articles' })).toHaveAttribute('href', '/notes');
    expect(within(nav).getByText('Learn from the syllabus')).toBeInTheDocument();
  });

  it('there is no More button', async () => {
    mountAt('/labs', { syllabus: false, files: 0 });
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).queryByRole('button')).toBeNull();
  });

  it('a tick shows a finished step', async () => {
    mountAt('/labs', { syllabus: true, files: 0 });
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    const syllabus = within(nav).getByRole('link', { name: 'My syllabus' });
    expect(await within(syllabus).findByLabelText('Done')).toBeInTheDocument();
    expect(within(within(nav).getByRole('link', { name: 'My notes' })).queryByLabelText('Done')).toBeNull();
  });

  it('the brand leads to Home', async () => {
    mountAt('/labs', { syllabus: false, files: 0 });
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(screen.getAllByRole('link', { name: 'Home' })[0]).toHaveAttribute('href', '/');
    expect(within(nav).queryByRole('link', { name: 'Home' })).toBeNull();
    expect(within(nav).getAllByRole('link')[0]).toHaveTextContent('My syllabus');
  });

  it('the old Materials address opens the Files page', async () => {
    mountAt('/materials', { syllabus: true, files: 0 });
    expect(await screen.findByRole('heading', { name: 'My notes' })).toBeInTheDocument();
  });
});
