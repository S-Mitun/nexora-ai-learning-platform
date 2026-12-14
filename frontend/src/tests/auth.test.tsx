import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  session: null as null | { access_token: string; user: { id: string; email: string; app_metadata: object } },
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithOAuth: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  updateUser: vi.fn(),
  reauthenticate: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true,
  authRedirect: (path: string) => `http://localhost:5173${path}`,
  supabase: { auth: auth },
}));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';

function renderAt(path: string) {
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

const USER_ID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';

beforeEach(() => {
  vi.clearAllMocks();
  auth.session = null;
  auth.getSession.mockImplementation(async () => ({ data: { session: auth.session } }));
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  auth.signInWithOAuth.mockResolvedValue({ error: null });
  auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  auth.exchangeCodeForSession.mockResolvedValue({ error: null });
  vi.stubGlobal('fetch', vi.fn());
});

describe('authentication flow', () => {
  it('sends signed-in users without an academic context to onboarding', async () => {
    auth.session = { access_token: 'jwt', user: { id: USER_ID, email: 'a@example.com', app_metadata: {} } };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/users/me')) {
        return new Response(JSON.stringify({ identity: { id: USER_ID, email: null, provider: 'google', providers: [], aal: null },
          profile: { id: USER_ID, email: null, full_name: null, avatar_url: null, ui_language: 'en', ai_language: 'en',
            onboarding_completed: false, created_at: '', updated_at: '' }, active_context: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ levels: [{ code: 'ug', name: 'Undergraduate', kind: 'higher', sort: 1 }],
        curricula: [], programmes: [], departments: [] }), { status: 200 });
    }));
    renderAt('/account');
    expect(await screen.findByText('Set up your learning workspace')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Undergraduate' })).toBeInTheDocument();
  });

  it('redirects signed-out users to the login page', async () => {
    renderAt('/account');
    expect(await screen.findByText('Welcome back')).toBeInTheDocument();
  });

  it('starts Google OAuth with the PKCE callback URL', async () => {
    renderAt('/login');
    await userEvent.click(await screen.findByRole('button', { name: /continue with google/i }));
    expect(auth.signInWithOAuth).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'google',
      options: expect.objectContaining({ redirectTo: 'http://localhost:5173/auth/callback' }),
    }));
  });

  it('sign-up asks the user to confirm their e-mail and enforces password length', async () => {
    renderAt('/login');
    await userEvent.click(await screen.findByRole('button', { name: /create an account/i }));
    await userEvent.type(screen.getByLabelText('E-mail'), 'asha@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Password'), '-long-enough');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/confirm your e-mail/i)).toBeInTheDocument();
  });

  it('password eye toggle reveals and hides the password without submitting', async () => {
    renderAt('/login');
    const input = (await screen.findByLabelText('Password')) as HTMLInputElement;
    await userEvent.type(input, 'secret-pass');
    expect(input.type).toBe('password');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(input.type).toBe('password');
    expect(input.value).toBe('secret-pass');
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('exchanges the auth code exactly once on the callback page', async () => {
    window.history.pushState({}, '', '/auth/callback?code=abc123');
    renderAt('/auth/callback');
    await waitFor(() => expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc123'));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });

  it('shows the server-verified identity on the account page', async () => {
    auth.session = {
      access_token: 'jwt-token',
      user: { id: USER_ID, email: 'asha@example.com', app_metadata: { providers: ['google'] } },
    };
    const meBody = JSON.stringify({
      identity: { id: USER_ID, email: 'asha@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
      profile: {
        id: USER_ID, email: 'asha@example.com', full_name: 'Asha', avatar_url: null, ui_language: 'en',
        ai_language: 'ta', onboarding_completed: false, active_context_id: null,
        created_at: '2026-11-16T00:00:00Z', updated_at: '2026-11-16T00:00:00Z',
      },
      active_context: { id: 'ctx-1', title: 'B.E. CSE · Semester 5', level_name: 'Undergraduate',
        programme_name: 'B.E. / B.Tech', department_name: 'CSE', term: 5 },
    });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
      new Response(url.endsWith('/users/me') ? meBody : '[]', { status: 200 })));
    renderAt('/account');
    expect(await screen.findByText(USER_ID)).toBeInTheDocument();
    // the password lives in Settings › Security since 23R (tested in security.test.tsx)
    expect(screen.getByRole('link', { name: 'Security' })).toHaveAttribute('href', '/settings/security');
    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(([u]) => String(u).endsWith('/users/me'))!;
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer jwt-token');
  });
});
