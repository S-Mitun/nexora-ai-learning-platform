import { render, screen } from '@testing-library/react';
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
  context: { id: 'ctx', title: me.active_context.title, programme_name: 'B.E. / B.Tech', level_name: 'Undergraduate',
    term: 3, term_kind: 'semester', institution: 'SKCET', curriculum_name: 'Anna University', department_name: 'IT' },
  summary: {
    events_total: 1, events_7d: 1, active_days_30: 1, last_activity_at: today,
    daily: [{ day: new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10), events: 1 }], by_type: [],
    subjects: [{ id: 's1', name: 'Data Structures', events: 0, last_activity_at: null },
      { id: 's2', name: 'Operating Systems', events: 0, last_activity_at: null }],
  },
  recent_activity: [event(1), { ...event(2, 'practice.completed'), entity_type: 'practice_set',
    payload: { title: 'Subnetting', score: 4, max_score: 5, scope: 'topic' } }],
  curriculum: [
    { subject_id: 's1', name: 'Data Structures', has_syllabus: true, regulation: 'R2021', units: 5, topics: 40, completed: 3, in_progress: 0 },
    { subject_id: 's2', name: 'Operating Systems', has_syllabus: false, regulation: null, units: 0, topics: 0, completed: 0, in_progress: 0 },
  ],
  other_contexts: [],
};

let activityCalls: string[] = [];

function mount(path: string) {
  activityCalls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    let body: unknown = [];
    if (url.endsWith('/users/me')) body = me;
    else if (url.endsWith('/materials/overview')) body = { total: 3, unmapped: 1, no_subject: 0, needs_review: 0,
      subjects: [{ subject_id: 's1', name: 'Data Structures', materials: 3, unmapped: 1 }] };
    else if (url.endsWith('/notes/overview')) body = { total: 5, ai: 2, mine: 3, last_at: null,
      subjects: [{ subject_id: 's2', notes: 4, last_at: null }, { subject_id: null, notes: 1, last_at: null }] };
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

describe('Home — daily dashboard', () => {
  it('shows welcome, today, quick actions, one next step and a small snapshot — genuine data only', async () => {
    mount('/');
    expect(await screen.findByRole('heading', { name: 'Welcome back, Mitun' })).toBeInTheDocument();
    expect(screen.getByText('AI answers in English')).toBeInTheDocument();
    expect(screen.getByText('1 activities recorded today')).toBeInTheDocument();
    expect(screen.getByText('Upload material')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask AI' })).toHaveAttribute('href', '/assistant');
    expect(screen.getByRole('link', { name: 'Create notes' })).toHaveAttribute('href', '/notes');
    expect(screen.queryByText('Start a lab')).toBeNull();  // only actions that work today are offered
    expect(document.body.textContent).not.toMatch(/\b\d{2}R\b/);
    expect(screen.getByText('Import the syllabus for Operating Systems')).toBeInTheDocument();
    expect(screen.getByTestId('snap-active-days')).toHaveTextContent('1');
    expect(screen.getByText(/Created the academic context "B.E. \/ B.Tech · IT · Semester 3" with 5 subjects/)).toBeInTheDocument();
    expect(screen.getByText('Finished a test: “Subnetting” — 4 / 5')).toBeInTheDocument();  // not "Activity: practice.completed"
  });

  it('does not duplicate My Learning or Progress (no subject catalogue, no activity calendar)', async () => {
    mount('/');
    await screen.findByRole('heading', { name: 'Welcome back, Mitun' });
    expect(screen.queryByText('Data Structures')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /recorded activities in the last/ })).not.toBeInTheDocument();
  });

  it('subscribes to live learning events for the signed-in user only', async () => {
    mount('/');
    await screen.findByRole('heading', { name: 'Welcome back, Mitun' });
    expect(channel.on).toHaveBeenCalledWith('postgres_changes',
      expect.objectContaining({ table: 'learning_events', filter: `user_id=eq.${UID}` }), expect.any(Function));
  });
});

describe('My Learning — academic command centre', () => {
  it('shows academic profile, subject workspaces and history, without the activity timeline', async () => {
    mount('/learning');
    expect(await screen.findByText('Academic profile')).toBeInTheDocument();
    expect(screen.getByText('Data Structures')).toBeInTheDocument();
    expect(screen.getByText('2 subjects in this context')).toBeInTheDocument();
    expect(screen.getByText('Academic history')).toBeInTheDocument();
    expect(await screen.findByText('3 materials · 1 not linked to topics yet')).toBeInTheDocument();
    expect(await screen.findByText('5 notes · 2 made by AI or saved from answers · 3 written by you')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Operating Systems' })).toHaveAttribute('href', '/subjects/s2?tab=notes');
    expect(screen.getByText(/Not in a subject/)).toHaveTextContent('Not in a subject: 1');
    expect(screen.queryByText('Load more')).not.toBeInTheDocument();
    expect(activityCalls).toHaveLength(0);
  });
});

describe('Progress — learning activity', () => {
  it('pages through the timeline and filters by activity type', async () => {
    mount('/progress');
    expect(await screen.findByText('Archived "B.E. / B.Tech · IT · Semester 3"')).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: '1 recorded activities in the last 53 weeks' })).toBeInTheDocument();
    expect(screen.getByText('1 learning activity in the last year')).toBeInTheDocument();
    expect(screen.getAllByRole('gridcell', { name: /^1 activity on / })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Switched to "B.E. / B.Tech · IT · Semester 3"')).toBeInTheDocument();
    expect(activityCalls.some((u) => u.includes('before=4'))).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Activity type'), 'context');
    expect(activityCalls.some((u) => u.includes('group=context'))).toBe(true);
  });
});
