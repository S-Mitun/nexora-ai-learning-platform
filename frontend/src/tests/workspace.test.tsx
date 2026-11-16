import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
const channel = vi.hoisted(() => ({ on: vi.fn(), subscribe: vi.fn() }));

vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true,
  authRedirect: (p: string) => p,
  supabase: { auth, channel: () => channel, removeChannel: vi.fn() },
}));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const today = new Date().toISOString();

const me = {
  identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: { id: UID, email: 'a@example.com', full_name: 'Mitun S', avatar_url: null, ui_language: 'en', ai_language: 'en',
    onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'B.E. / B.Tech · IT · Semester 3', level_name: 'Undergraduate',
    programme_name: 'B.E. / B.Tech', department_name: 'IT', term: 3 },
};

function event(id: number, type = 'context.created') {
  return { id, event_type: type, subject_id: null, subject_name: null, entity_type: 'academic_context', entity_id: 'ctx',
    payload: { title: 'B.E. / B.Tech · IT · Semester 3', subjects: 5 }, occurred_at: today };
}

const home = {
  context: { id: 'ctx', title: me.active_context.title, programme_name: 'B.E. / B.Tech', level_name: 'Undergraduate' },
  summary: {
    events_total: 1, events_7d: 1, active_days_30: 1, last_activity_at: today,
    daily: [{ day: today.slice(0, 10), events: 1 }], by_type: [],
    subjects: [{ id: 's1', name: 'Data Structures', events: 0, last_activity_at: null },
      { id: 's2', name: 'Operating Systems', events: 0, last_activity_at: null }],
  },
  recent_activity: [event(1)],
  other_contexts: [],
};

let activityCalls: string[] = [];

function mount(path: string) {
  activityCalls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    let body: unknown = [];
    if (url.endsWith('/users/me')) body = me;
    else if (url.endsWith('/workspace/home')) body = home;
    else if (url.includes('/workspace/activity')) {
      activityCalls.push(url);
      body = url.includes('before=') ? { items: [event(3, 'context.activated')], next_before: null }
        : { items: [event(5), event(4, 'context.archived')], next_before: 4 };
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
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('Home', () => {
  it('shows only genuine numbers and an honest getting-started checklist', async () => {
    mount('/');
    expect(await screen.findByRole('heading', { name: 'Welcome back, Mitun' })).toBeInTheDocument();
    const stats = screen.getByRole('region', { name: 'Your activity' });
    expect(within(stats).getByText('Active days').nextSibling).toHaveTextContent('1');
    expect(within(stats).getByText('Subjects').nextSibling).toHaveTextContent('2');
    expect(screen.getByText('Upload your first study material')).toBeInTheDocument();
    expect(screen.getByText('Available in 08R')).toBeInTheDocument();
    expect(screen.getByText(/Created the academic context "B.E. \/ B.Tech · IT · Semester 3" with 5 subjects/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 recorded activities in the last 12 weeks' })).toBeInTheDocument();
    expect(screen.getByText(/Personal recommendations appear once you start/)).toBeInTheDocument();
  });

  it('subscribes to live learning events for the signed-in user only', async () => {
    mount('/');
    await screen.findByRole('heading', { name: 'Welcome back, Mitun' });
    expect(channel.on).toHaveBeenCalledWith('postgres_changes',
      expect.objectContaining({ table: 'learning_events', filter: `user_id=eq.${UID}` }), expect.any(Function));
  });
});

describe('My Learning', () => {
  it('pages through the timeline and filters by activity type', async () => {
    mount('/learning');
    expect(await screen.findByText('Archived "B.E. / B.Tech · IT · Semester 3"')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Switched to "B.E. / B.Tech · IT · Semester 3"')).toBeInTheDocument();
    expect(activityCalls.some((u) => u.includes('before=4'))).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Activity type'), 'context');
    expect(activityCalls.some((u) => u.includes('group=context'))).toBe(true);
    expect(screen.getByRole('cell', { name: 'Data Structures' })).toBeInTheDocument();
  });
});
