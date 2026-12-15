import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
const channel = vi.hoisted(() => ({ on: vi.fn(), subscribe: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => channel, removeChannel: vi.fn() },
}));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const me = {
  identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: { id: UID, email: 'a@example.com', full_name: 'Test Student', avatar_url: null, ui_language: 'en', ai_language: 'en',
    onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'CSE · Sem 5', level_name: 'UG', programme_name: 'B.E.', department_name: 'CSE', term: 5 },
};
const subjects = { context_id: 'ctx', regulation: 'R2021', subjects: [{ id: 's1', context_id: 'ctx', name: 'Data Structures',
  code: 'CS3301', description: null, credits: null, color: null, position: 0, archived_at: null, created_at: '', syllabus: { version_id: 'v1' } }] };
const home = {
  context: { id: 'ctx', title: 'CSE · Sem 5', programme_name: 'B.E.', level_name: 'UG', term: 5, term_kind: 'semester',
    institution: null, curriculum_name: null, department_name: 'CSE' },
  summary: { events_total: 0, events_7d: 0, active_days_30: 0, last_activity_at: null, daily: [], by_type: [], subjects: [] },
  recent_activity: [], curriculum: [], other_contexts: [],
};
const settings = { reminders_enabled: true, reminder_time: '18:00:00', timezone: 'Asia/Kolkata', new_per_day: 20, retention: 0.9 };
const base = { subject_id: 's1', topic_id: 't1', note_id: null, origin: 'ai', grounding: 'material', level: 'easy', kind: 'definition',
  sources: [{ ref: 'S1', material_id: 'm1', title: 'DS notes', page_from: 12, page_to: 12 }], language: 'en',
  due: '2026-12-06T08:00:00Z', last_review: null, reps: 0, lapses: 0, suspended: false, created_at: '2026-12-06T08:00:00Z',
  stage: 'new', stability_days: null, difficulty: null, recall: null, difficult: false,
  preview: { again: 60, hard: 330, good: 600, easy: 9 * 86400 } };
const c1 = { ...base, id: 'c1', section: 2, front: 'What is a stack?', back: 'A last in, first out (LIFO) list.' };
const c2 = { ...base, id: 'c2', section: 1, front: 'What is a queue?', back: 'A first in, first out (FIFO) list.', grounding: 'general',
  sources: [{ ref: 'S1', kind: 'open', title: 'Queue (abstract data type)', url: 'https://en.wikipedia.org/wiki/Queue' }] };
const overview = {
  counts: { total: 2, due: 0, new_waiting: 2, new_today: 2, learning: 0, review: 0, suspended: 0, difficult: 0, mature: 0, reviewed_today: 0 },
  next_due: null, streak: 3, settings,
  collections: [{ subject_id: 's1', name: 'Data Structures', total: 2, due: 0, new: 2, difficult: 0,
    topics: [{ topic_id: 't1', title: 'Stacks', total: 2, due: 0 }] }],
};
const note = { id: 'n1', context_id: 'ctx', subject_id: 's1', topic_id: null, title: 'Stacks', kind: 'mine', format: null, language: 'en',
  pinned: false, created_at: '2026-12-06T08:00:00Z', updated_at: '2026-12-06T08:00:00Z',
  body: 'A stack is a last in, first out list. Push adds to the top and pop removes the top element.', sources: [] };
let calls: { url: string; method: string; body: unknown }[] = [];

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    const p = url.split('?')[0];
    let out: unknown = [];
    let status = method === 'POST' ? 201 : 200;
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/subjects')) out = subjects;
    else if (p.endsWith('/workspace/home')) out = home;
    else if (p.endsWith('/subjects/s1')) out = { subject: subjects.subjects[0], versions: [], syllabus: null };
    else if (p.endsWith('/revision/overview')) out = overview;
    else if (p.endsWith('/revision/queue')) out = { cards: [c1, c2], new_left: 18, now: '2026-12-06T09:00:00Z' };
    else if (p.endsWith('/revision/difficult')) out = { cards: [], forgotten: 0, lapses: 0 };
    else if (p.endsWith('/revision/stats')) out = { forecast: [] };
    else if (p.endsWith('/revision/cards/c1/review')) {
      // "Again" keeps the card in learning: it is due in a minute, so it comes back in this session
      const again = body.rating === 'again';
      out = { card: { ...c1, stage: again ? 'learning' : 'review', reps: 1 }, interval_s: again ? 60 : 3 * 86400, lapse: false };
      status = 200;
    } else if (p.endsWith('/revision/cards/c2/review')) { out = { card: { ...c2, stage: 'review', reps: 1 }, interval_s: 9 * 86400, lapse: false }; status = 200; }
    else if (p.endsWith('/revision/sessions/done')) { out = { reviewed: 3, cards: 2, forgotten: 0, again: 1, minutes: 2 }; status = 200; }
    else if (p.endsWith('/revision/cards/generate')) out = { cards: [c1, c2], made: { new: 2, already_had: 0, rejected: {}, grounding: 'material', level_match: 'exact' } };
    else if (p.endsWith('/revision/cards/from-note/n1')) out = { cards: [{ ...c1, grounding: 'note', note_id: 'n1' }], made: { new: 1, already_had: 0, rejected: {} } };
    else if (p.endsWith('/revision/cards')) {
      const section = Number(new URL(url, 'http://x').searchParams.get('section')) || null;
      const cards = [c1, c2].filter((c) => !section || c.section === section);
      out = { cards, total: cards.length };
    }
    else if (p.endsWith('/revision/settings') && method === 'PUT') out = { ...settings, ...body, reminder_time: `${body.reminder_time}:00` };
    else if (p.endsWith('/revision/settings')) out = settings;
    else if (p.endsWith('/notes') && method === 'GET') out = { notes: [{ ...note, snippet: note.body, body: undefined, sources: undefined }] };
    else if (p.endsWith('/notes/n1')) out = { note };
    else if (p.includes('/materials')) out = { items: [{ id: 'm1', title: 'DS notes' }], overview: { total: 1, unmapped: 0, subjects: [] } };
    return new Response(JSON.stringify(out), { status });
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

describe('Revision hub', () => {
  it('shows today and the collections', async () => {
    mount('/revision');
    expect(await screen.findByText('0 cards due')).toBeInTheDocument();
    expect(screen.getByText('2 new today')).toBeInTheDocument();
    expect(screen.getByText('3-day streak')).toBeInTheDocument();
    expect(screen.getByText('Stacks')).toBeInTheDocument();
  });

  it('says "1 review", not "1 reviews" (found live), in every language', () => {
    expect(i18n.t('revision.done_text', { count: 1, minutes: 1, lng: 'en' })).toBe('1 review in 1 min.');
    expect(i18n.t('revision.done_text', { count: 2, minutes: 1, lng: 'en' })).toBe('2 reviews in 1 min.');
    expect(i18n.t('events.revision_session_completed', { count: 1, lng: 'en' })).toBe('Revised 1 card');
    expect(i18n.t('revision.cards_n', { count: 1, lng: 'ta' })).toBe('1 அட்டை');
    expect(i18n.t('revision.cards_n', { count: 1, lng: 'te' })).toBe('1 కార్డు');
  });

  it('shows "reviewed today" without a dangling dot when cards are ready', async () => {
    const before = overview.counts.reviewed_today;
    overview.counts.reviewed_today = 4;
    try {
      mount('/revision');
      expect(await screen.findByText('4 reviewed today')).toBeInTheDocument(); // found live: "4 reviewed today · "
    } finally {
      overview.counts.reviewed_today = before;
    }
  });

  it('runs a session: each button says when the card comes back, forgotten cards return, the session is recorded', async () => {
    const user = userEvent.setup();
    mount('/revision');
    await user.click(await screen.findByRole('button', { name: 'Start revision' }));
    const session = await screen.findByTestId('review-session');
    expect(within(session).getByText('What is a stack?')).toBeInTheDocument();
    expect(within(session).getByText('From your material')).toBeInTheDocument();
    expect(within(session).getByText(/DS notes · p\. 12/)).toBeInTheDocument();
    expect(screen.queryByTestId('card-back')).toBeNull(); // the answer stays hidden until asked for
    await user.click(screen.getByRole('button', { name: 'Show answer' }));
    expect(screen.getByTestId('card-back')).toHaveTextContent('A last in, first out (LIFO) list.');
    expect(screen.getByRole('button', { name: 'Good → next review in 10 minutes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Again → next review in 1 minute' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Easy → next review in 9 days' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Again/ }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/revision/cards/c1/review'))?.body).toMatchObject({ rating: 'again' }));
    expect(await screen.findByText(/This card comes back in 1 minute in this session/)).toBeInTheDocument();
    expect(screen.getByText('Card 2 of 3')).toBeInTheDocument();
    expect(screen.getByText('General (open source)')).toBeInTheDocument();
    await user.keyboard(' '); // Space shows the answer
    expect(await screen.findByTestId('card-back')).toHaveTextContent('FIFO');
    await user.keyboard('4'); // 4 = Easy
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/revision/cards/c2/review'))?.body).toMatchObject({ rating: 'easy' }));
    expect(await screen.findByText('Card 3 of 3')).toBeInTheDocument(); // the forgotten card, again
    await user.click(screen.getByRole('button', { name: 'Show answer' }));
    await user.click(screen.getByRole('button', { name: /^Good/ }));
    expect(await screen.findByText('Revision done')).toBeInTheDocument();
    expect(screen.getByText('3 reviews in 2 min.')).toBeInTheDocument();
    // "Again" on a new card is counted too (found live: the summary was silent about it)
    expect(screen.getByText('1 forgotten. It comes back soon.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/revision/sessions/done') && c.method === 'POST')).toBe(true);
    expect(calls.find((c) => c.url.includes('/revision/queue'))!.url).toMatch(/subject_id=s1.*unfiled=true/); // the hub's subject, and cards in none
  });

  it('difficult cards and the schedule are those of the hub subject', async () => {
    const first = mount('/revision?tab=difficult');
    expect(await screen.findByText('No difficult cards.')).toBeInTheDocument();
    expect(calls.find((c) => c.url.includes('/revision/difficult'))!.url).toMatch(/subject_id=s1.*unfiled=true/);
    first.unmount();
    mount('/revision?tab=schedule');
    await waitFor(() => expect(calls.find((c) => c.url.includes('/revision/stats'))?.url).toMatch(/subject_id=s1.*unfiled=true/));
  });

  it('a collection in no subject starts its own session, not the hub subject\'s', async () => {
    const user = userEvent.setup();
    overview.collections.push({ subject_id: null, name: null, total: 1, due: 1, new: 0, difficult: 0,
      topics: [{ topic_id: 't7', title: 'Loose ends', total: 1, due: 1 }] } as never);
    try {
      mount('/revision');
      expect(await screen.findByText('Not in a subject')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: '1 due' }));
      await screen.findByTestId('review-session');
      const queue = calls.find((c) => c.url.includes('/revision/queue'))!.url;
      expect(queue).toContain('topic_id=t7');
      expect(queue).not.toContain('subject_id='); // not the hub's subject
    } finally {
      overview.collections.pop();
    }
  });

  it('the card lists take cards in no subject too', async () => {
    mount('/revision?tab=cards');
    await screen.findByText('What is a queue?');
    expect(calls.find((c) => c.url.includes('/revision/cards?'))!.url).toMatch(/subject_id=s1.*unfiled=true/);
  });

  it('makes AI cards at the chosen level', async () => {
    const user = userEvent.setup();
    mount('/revision');
    await screen.findByRole('option', { name: 'Data Structures' });
    await user.selectOptions(screen.getByLabelText('Subject'), 's1');
    await user.click(screen.getByRole('radio', { name: /^Advanced/ }));
    await user.selectOptions(screen.getByLabelText('Number of cards'), '5');
    await user.click(screen.getByRole('button', { name: 'Make cards' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/revision/cards/generate'))?.body)
      .toMatchObject({ section: 1, subject_id: 's1', level: 'advanced', count: 5, language: 'en' }));
    expect(await screen.findByText('2 new cards added.')).toBeInTheDocument();
  });

  it('lists cards with where they came from', async () => {
    const user = userEvent.setup();
    mount('/revision?tab=cards');
    expect(await screen.findByText('What is a queue?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Queue (abstract data type)' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Queue');
    expect(screen.queryByText('What is a stack?')).toBeNull(); // made from your notes: Section 2
    await user.click(screen.getByRole('tab', { name: 'Doubts from your notes' }));
    await user.click(await screen.findByRole('button', { name: 'What is a stack?' }));
    expect(screen.getByText('A last in, first out (LIFO) list.')).toBeInTheDocument();
  });

  it('shows both sections and starts on section 1', async () => {
    mount('/revision');
    expect(await screen.findByText('0 cards due')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
  });

  it('section 2 makes cards from your notes on request and lists only those', async () => {
    const user = userEvent.setup();
    mount('/revision?section=2');
    expect(await screen.findByText('What is a stack?')).toBeInTheDocument();
    expect(screen.queryByText('What is a queue?')).toBeNull();
    expect(calls.some((c) => c.url.includes('/revision/cards?') && c.url.includes('section=2'))).toBe(true);
    expect(calls.some((c) => c.url.includes('/revision/cards/generate'))).toBe(false); // nothing is made until asked
    await user.click(screen.getByRole('button', { name: 'Make cards' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/revision/cards/generate'))?.body)
      .toMatchObject({ section: 2, subject_id: 's1' }));
  });

  it('turns a note into revision cards', async () => {
    const user = userEvent.setup();
    mount('/notes?section=2&note=n1');
    await user.click(await screen.findByRole('button', { name: 'Turn into revision cards' }));
    await user.click(screen.getByRole('radio', { name: /^Easy/ }));
    await user.click(screen.getByRole('button', { name: 'Make cards' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/revision/cards/from-note/n1'))?.body).toMatchObject({ level: 'easy', count: 10 }));
    expect(await screen.findByText('1 new card added.')).toBeInTheDocument();
  });

  it('shows due cards on Home', async () => {
    mount('/');
    expect(await screen.findByTestId('home-due-revision')).toHaveTextContent('2 cards to revise');
  });
});

describe('Settings › Notifications', () => {
  it('turns reminders off and changes the time', async () => {
    const user = userEvent.setup();
    mount('/settings/notifications');
    const toggle = await screen.findByRole('switch', { name: 'Remind me when cards are due' });
    expect(toggle).toBeChecked();
    const time = screen.getByLabelText('Time');
    await user.clear(time);
    await user.type(time, '07:30');
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT' && c.url.endsWith('/revision/settings'))?.body)
      .toMatchObject({ reminders_enabled: false, reminder_time: '07:30', timezone: 'Asia/Kolkata' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });
});
