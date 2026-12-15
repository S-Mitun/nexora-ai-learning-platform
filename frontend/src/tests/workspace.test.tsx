import { render, screen, waitFor, within } from '@testing-library/react';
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
import { NAV_ITEMS } from '../app/shell/nav';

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

const chat = (id: string, title: string, mode: string, at: string) => ({ id, context_id: 'ctx', title, mode, level: 'detailed', language: 'en',
  subject_id: 's1', topic_id: null, material_ids: [], created_at: at, updated_at: at });
// newest first, as the server sends them: the newest is a question to the syllabus sources, not a doubt from your notes
let doubts = [chat('c8', 'Explain loops', 'syllabus', '2026-12-15T09:00:00Z'), chat('c9', 'Why is my loop slow?', 'notes', '2026-12-15T08:00:00Z')];

let activityCalls: string[] = [];
let calendarCalls: string[] = [];
const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

function mount(path: string) {
  activityCalls = [];
  calendarCalls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    let body: unknown = [];
    if (url.endsWith('/users/me')) body = me;
    else if (url.endsWith('/subjects')) body = { context_id: 'ctx', regulation: null, subjects: [
      { id: 's1', name: 'Data Structures', syllabus: { version_id: 'v1' } }, { id: 's2', name: 'Operating Systems', syllabus: null }] };
    else if (url.includes('/materials?')) body = { items: [{ id: 'm1', title: 'DS notes' }], overview: {} };
    else if (url.endsWith('/assistant/chats')) body = { chats: doubts };
    else if (url.endsWith('/assistant/chats/c9')) body = { chat: doubts[1], messages: [
      { id: 'a', role: 'assistant', content: 'y', grounding: 'materials', evidence: null, scope: 'subject', question: 'x', created_at: '',
        sources: [{ ref: 'S1', material_id: 'm1', title: 'DS notes', kind: 'pdf', page_from: 7, page_to: 7, snippet: '', cited: true }] }] };
    else if (url.endsWith('/materials/overview')) body = { total: 3, unmapped: 1, no_subject: 0, needs_review: 0,
      subjects: [{ subject_id: 's1', name: 'Data Structures', materials: 3, unmapped: 1 }] };
    else if (url.endsWith('/notes/overview')) body = { total: 5, ai: 2, mine: 3, last_at: null,
      subjects: [{ subject_id: 's2', notes: 4, last_at: null }, { subject_id: null, notes: 1, last_at: null }] };
    else if (url.endsWith('/workspace/home')) body = home;
    else if (url.includes('/workspace/calendar')) {
      calendarCalls.push(url);
      body = url.includes('year=2025')
        ? { from: '2025-01-01', to: '2025-12-31', year: 2025, daily: [{ day: '2025-03-04', events: 2 }],
          groups: [{ group: 'note', events: 2 }], years: [todayIst.slice(0, 4), 2025].map(Number) }
        : { from: '2025-01-01', to: todayIst, year: null, daily: [{ day: todayIst, events: 1 }],
          groups: [{ group: 'material', events: 3 }, { group: 'chat', events: 1 }], years: [Number(todayIst.slice(0, 4)), 2025] };
    } else if (url.includes('/workspace/activity')) {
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
    expect(await screen.findByText('AI answers in English')).toBeInTheDocument(); // the greeting comes first, the day once it loads
    expect(screen.getByText('1 activities recorded today')).toBeInTheDocument();
    expect(screen.getByText('Upload material')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask AI' })).toHaveAttribute('href', '/assistant');
    expect(screen.getByRole('link', { name: 'Create notes' })).toHaveAttribute('href', '/notes');
    expect(screen.getByRole('link', { name: 'Start a lab' })).toHaveAttribute('href', '/labs');
    // only actions that work today are offered: no quick action is a dead tile or leads to a hub that is not built
    expect(document.querySelector('[aria-disabled="true"]')).toBeNull();
    const unfinished = NAV_ITEMS.filter((n) => !n.ready).map((n) => n.path);
    const actions = screen.getByRole('heading', { name: 'Quick actions' }).closest('.rounded-2xl') as HTMLElement;
    within(actions).getAllByRole('link').forEach((a) => expect(unfinished).not.toContain(a.getAttribute('href')));
    expect(document.body.textContent).not.toMatch(/\b\d{2}R\b/);
    expect(await screen.findByText('Continue Data Structures')).toBeInTheDocument(); // the hub's subject comes first
    expect(screen.getByTestId('snap-active-days')).toHaveTextContent('1');
    expect(screen.getByText(/Created the academic context "B.E. \/ B.Tech · IT · Semester 3" with 5 subjects/)).toBeInTheDocument();
    expect(screen.getByText('Finished “Subnetting”: 4 / 5')).toBeInTheDocument();  // not "Activity: practice.completed"
  });

  it('Today does not show the My learning tab or Progress (no subject catalogue, no activity calendar)', async () => {
    mount('/');
    await screen.findByRole('heading', { name: 'Welcome back, Mitun' });
    expect(screen.queryByText('Data Structures', { ignore: 'option, script, style' })).not.toBeInTheDocument(); // the picker names it, nothing else
    expect(screen.queryByRole('img', { name: /recorded activities in the last/ })).not.toBeInTheDocument();
  });

  it('subscribes to live learning events for the signed-in user only', async () => {
    mount('/');
    await screen.findByRole('heading', { name: 'Welcome back, Mitun' });
    expect(channel.on).toHaveBeenCalledWith('postgres_changes',
      expect.objectContaining({ table: 'learning_events', filter: `user_id=eq.${UID}` }), expect.any(Function));
  });
});

describe('Progress: activity of the hub subject', () => {
  it('lists the activity of the subject in the header, with no subject picker of its own', async () => {
    mount('/progress?tab=activity');
    await waitFor(() => expect(activityCalls.length).toBeGreaterThan(0));
    expect(activityCalls.every((u) => u.includes('subject_id=s1'))).toBe(true);
    expect(screen.getAllByLabelText('Subject')).toHaveLength(1); // the header's picker only
  });
});

describe('Home: two sections', () => {
  it('shows both sections and starts on section 1', async () => {
    mount('/');
    expect(await screen.findByRole('heading', { name: 'Welcome back, Mitun' })).toBeInTheDocument();
    expect(await screen.findByText('Continue Data Structures')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
  });

  it('section 2 shows the last doubt you asked, and opens it in the tutor', async () => {
    mount('/?section=2');
    expect(await screen.findByText('Why is my loop slow?')).toBeInTheDocument();
    expect(await screen.findByText('Answered from your notes')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in AI Tutor' })).toHaveAttribute('href', '/assistant?section=2&chat=c9');
    expect(screen.queryByText('Explain loops')).toBeNull();
  });

  it('section 2 without a doubt yet offers to ask one', async () => {
    const before = doubts;
    doubts = [doubts[0]];
    try {
      mount('/?section=2');
      expect(await screen.findByText('No doubts asked yet.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Ask a doubt in AI Tutor' })).toHaveAttribute('href', '/assistant?section=2&subject=s1');
    } finally {
      doubts = before;
    }
  });
});

describe('Home: My learning tab (the old My Learning hub)', () => {
  it('the old /learning address opens the My learning tab with links into the Subjects tabs', async () => {
    mount('/learning');
    expect(await screen.findByText('Academic profile')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'My learning' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: 'Syllabus' })).toHaveAttribute('href', '/subjects?tab=syllabus');
    expect(await screen.findByRole('link', { name: 'Files' })).toHaveAttribute('href', '/subjects?tab=files');
  });

  it('shows academic profile, subject workspaces and history, without the activity timeline', async () => {
    mount('/?tab=learning');
    expect(await screen.findByText('Academic profile')).toBeInTheDocument();
    expect(screen.getByText('Data Structures', { ignore: 'option, script, style' })).toBeInTheDocument(); // not the subject picker
    expect(screen.getByText('2 subjects in this context')).toBeInTheDocument();
    expect(screen.getByText('Academic history')).toBeInTheDocument();
    expect(await screen.findByText('3 materials · 1 not linked')).toBeInTheDocument();
    expect(await screen.findByText('5 notes · 2 AI or saved · 3 yours')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Operating Systems' })).toHaveAttribute('href', '/subjects/s2?tab=notes');
    expect(screen.getByText(/Not in a subject/)).toHaveTextContent('Not in a subject: 1');
    expect(screen.queryByText('Load more')).not.toBeInTheDocument();
    expect(activityCalls).toHaveLength(0);
  });
});

describe('Progress: learning activity', () => {
  it('pages through the timeline and filters by activity type', async () => {
    mount('/progress?tab=activity');
    expect(await screen.findByText('Archived "B.E. / B.Tech · IT · Semester 3"')).toBeInTheDocument();
    expect(await screen.findByText('1 learning activity in the last year')).toBeInTheDocument();
    expect(screen.getAllByRole('gridcell', { name: /^1 activity on / })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Switched to "B.E. / B.Tech · IT · Semester 3"')).toBeInTheDocument();
    expect(activityCalls.some((u) => u.includes('before=4'))).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Activity type'), 'context');
    expect(activityCalls.some((u) => u.includes('group=context'))).toBe(true);
  });

  it('works like a GitHub calendar: pick a day, pick a year, see what the time went on', async () => {
    mount('/progress?tab=activity');
    expect(await screen.findByText('Activity overview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Materials\s*3 · 75%/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('gridcell', { name: /^1 activity on / }));
    expect(activityCalls.some((u) => u.includes(`day=${todayIst}`))).toBe(true);
    expect(screen.getByRole('heading', { name: /^Activity on / })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByRole('heading', { name: 'Learning activity' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '2025' }));
    expect(await screen.findByText('2 activities in 2025')).toBeInTheDocument();
    expect(calendarCalls.some((u) => u.includes('year=2025'))).toBe(true);
    expect(screen.getAllByRole('gridcell')).toHaveLength(365);
    expect(screen.queryByText(/Current streak/)).not.toBeInTheDocument();  // a past year has no current streak
  });
});
