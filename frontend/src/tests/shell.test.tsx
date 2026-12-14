import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true,
  authRedirect: (path: string) => path,
  supabase: { auth: auth },
}));

import { FlaskConical } from 'lucide-react';
import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import { ModulePage } from '../app/shell/ModulePage';
import { NAV_ITEMS } from '../app/shell/nav';
import i18n from '../i18n';

const USER_ID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';

function me(uiLanguage: 'en' | 'ta' | 'te' = 'en') {
  return {
    identity: { id: USER_ID, email: 'asha@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
    profile: {
      id: USER_ID, email: 'asha@example.com', full_name: 'Asha Kumar', avatar_url: null, ui_language: uiLanguage,
      ai_language: 'en', onboarding_completed: true, created_at: '', updated_at: '',
    },
    active_context: { id: 'ctx-1', title: 'B.E. CSE · Semester 5', level_name: 'Undergraduate',
      programme_name: 'B.E. / B.Tech', department_name: 'CSE', term: 5 },
  };
}

const contexts = [
  { id: 'ctx-1', title: 'B.E. CSE · Semester 5', is_active: true, archived_at: null },
  { id: 'ctx-2', title: 'GATE preparation', is_active: false, archived_at: null },
];

function mountAt(path: string, uiLanguage: 'en' | 'ta' | 'te' = 'en') {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    const body = url.endsWith('/users/me') ? me(uiLanguage) : url.endsWith('/academics/contexts') ? contexts : [];
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}>
        <AppRoutes />
      </MemoryRouter>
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

describe('application shell', () => {
  it('shows the loop first and every other hub under More', async () => {
    mountAt('/labs');
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    const names = () => within(nav).getAllByRole('link').map((l) => l.textContent?.trim());
    expect(names()).toEqual(['Home', 'Gap Map', 'Virtual Labs', 'Practice', 'AI Study Assistant']);
    const more = within(nav).getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(more);
    expect(names()).toEqual(['Home', 'Gap Map', 'Virtual Labs', 'Practice', 'AI Study Assistant',
      'Subjects', 'Revision', 'Notes', 'Learning Pathways', 'Progress', 'Settings']);
    expect(await screen.findByRole('button', { name: /Academic context: B.E. CSE · Semester 5/ })).toBeInTheDocument();
  });

  it('keeps More open while one of its pages is open', async () => {
    mountAt('/settings/academics');
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(nav).getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  });

  it('old Visual Learning and Mind Maps addresses open Labs and Pathways', async () => {
    mountAt('/visual');
    expect(await screen.findByRole('heading', { name: 'Virtual Labs' })).toBeInTheDocument();
    expect(screen.getByText(/simulations and visual explainers/)).toBeInTheDocument();
  });

  it('the old Mind Maps address opens the maps tab of Pathways, in Tamil too', async () => {
    mountAt('/maps', 'ta');  // the profile's interface language is applied
    expect(await screen.findByRole('heading', { name: 'கற்றல் பாதைகள்' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'மன வரைபடங்கள்' })).toHaveAttribute('aria-selected', 'true');
  });

  it('has built every hub: none is left as "Coming soon"', () => {
    expect(NAV_ITEMS.filter((item) => !item.ready).map((item) => item.key)).toEqual([]);
  });

  it('would say "Coming soon" for a hub that is not built: no build-stage codes, no sample data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(me()), { status: 200 })));
    render(
      <AppProviders client={createQueryClient()}>
        <MemoryRouter future={ROUTER_FUTURE}>
          <ModulePage item={{ key: 'labs', path: '/new', icon: FlaskConical, stage: '99R', ready: false, description: 'A new hub.' }} />
        </MemoryRouter>
      </AppProviders>,
    );
    expect(await screen.findByRole('heading', { name: 'Virtual Labs' })).toBeInTheDocument();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\b\d{2}R\b/);
  });

  it('opens the command palette with Ctrl+K and lists pages and other contexts', async () => {
    mountAt('/labs');
    await screen.findByRole('heading', { name: 'Virtual Labs' });
    await act(async () => {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    });
    const input = await screen.findByPlaceholderText('Type a page or action…');
    await userEvent.type(input, 'GATE');
    expect(await screen.findByText('GATE preparation')).toBeInTheDocument();
  });

  it('applies the saved interface language from the profile', async () => {
    mountAt('/labs', 'ta');
    expect(await screen.findByRole('heading', { name: 'மெய்நிகர் ஆய்வகங்கள்' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('ta');
  });

  it('settings shows account and academic context tabs', async () => {
    mountAt('/settings/academics');
    expect(await screen.findByRole('link', { name: 'Account' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Switch to this/ })).toBeInTheDocument();
  });
});
