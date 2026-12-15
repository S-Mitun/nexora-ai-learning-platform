/** 22R: the Pathways hub screens and the recommended next step on Home. */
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
  profile: { id: UID, email: 'a@example.com', full_name: 'Test Student', avatar_url: null, ui_language: 'en', ai_language: 'en', onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'CSE · Sem 5', level_name: 'UG', programme_name: 'B.E.', department_name: 'CSE', term: 5 },
};
const subject = { id: 's1', context_id: 'ctx', name: 'Data Structures', code: 'CS3301', description: null, credits: null, color: null, position: 0, archived_at: null, created_at: '', syllabus: { version_id: 'v1' } };
const subjects = { context_id: 'ctx', regulation: null, subjects: [subject] };
const detail = { subject, versions: [], syllabus: { version: { id: 'v1', version_no: 1, regulation: null, course_code: null, course_title: null, is_active: true }, outcomes: [], topic_count: 2, completed_count: 1,
  units: [{ id: 'u1', number: 1, title: 'Linear structures', hours: null, position: 0, completed: 1, topics: [
    { id: 't1', title: 'Stacks', position: 0, status: 'completed', subtopics: [] }, { id: 't2', title: 'Recursion', position: 1, status: 'not_started', subtopics: [] }] },
  { id: 'u2', number: 2, title: 'Trees', hours: null, position: 1, completed: 0, topics: [] }] } };
const home = {
  context: { id: 'ctx', title: 'CSE · Sem 5', programme_name: 'B.E.', level_name: 'UG', term: 5, term_kind: 'semester', institution: null, curriculum_name: null, department_name: 'CSE' },
  summary: { events_total: 0, events_7d: 0, active_days_30: 0, last_activity_at: null, daily: [], by_type: [], subjects: [] }, recent_activity: [], other_contexts: [],
  curriculum: [{ subject_id: 's1', name: 'Data Structures', has_syllabus: true, regulation: null, units: 2, topics: 2, completed: 1, in_progress: 0 }],
};
const weak = { key: 'practise_weak:t1:5', kind: 'practise_weak', title: 'Stacks', subject_id: 's1', subject: 'Data Structures', topic_id: 't1', score: 27.5, level: 'easy',
  why: [{ key: 'why_weak', params: { pct: 40, count: 5 } }, { key: 'why_unlocks', params: { count: 1 } }, { key: 'why_exam', params: { count: 12 } }],
  parts: [{ name: 'weak', points: 15.8 }, { name: 'unlocks', points: 4 }, { name: 'exam', points: 7.7 }] };
const study = { key: 'next_topic:t2:next', kind: 'next_topic', title: 'Recursion', subject_id: 's1', subject: 'Data Structures', topic_id: 't2', score: 11, why: [{ key: 'why_next', params: { done: 1, total: 2 } }], parts: [{ name: 'order', points: 5 }, { name: 'next', points: 6 }] };
const basis = { topics: 2, done: 1, answers: 5, due: 0, files: 0, min_answers: 3, level_answers: 5 };
const order = { subject: { id: 's1', name: 'Data Structures', has_syllabus: true }, topics: 2, done: 1, units: [{ id: 'u1', number: 1, title: 'Linear structures', topics: [
  { id: 't1', title: 'Stacks', status: 'completed', subtopics: 0, mastery: { word: 'weak', score: 0.4, answers: 5, basis: 'practice' }, needs: [] },
  { id: 't2', title: 'Recursion', status: 'not_started', subtopics: 0, mastery: null, needs: [{ id: 't9', title: 'Functions', done: false }] }] }] };
const route = { topic: { id: 't1', title: 'Stacks', subject_id: 's1' }, rule: { answers: 5, score: 0.7 }, levels: [
  { level: 'easy', state: 'reached', answers: 6, score: 0.83, article: true, questions: 6, cards: 2 }, { level: 'moderate', state: 'now', answers: 0, score: null, article: false, questions: 0, cards: 0 },
  { level: 'difficult', state: 'later', answers: 0, score: null, article: false, questions: 0, cards: 0 }, { level: 'advanced', state: 'later', answers: 0, score: null, article: false, questions: 0, cards: 0 }] };
const path = { id: 'p1', subject_id: 's1', title: 'Before the lab', created_at: '', steps: [
  { id: 'a', path_id: 'p1', topic_id: 't1', title: 'Stacks', position: 0, done_at: null }, { id: 'b', path_id: 'p1', topic_id: null, title: 'Ask the lecturer', position: 1, done_at: '2026-12-14T08:00:00Z' }] };
const task = (id: string, day: string, over = {}) => ({ id, topic_id: 't2', title: 'Recursion', day, position: 0, kind: 'study', minutes: 60, part: 1, parts: 1, reason: { key: 'order' }, done_at: null, ...over });
const exam = {
  plan: { id: 'x1', subject_id: 's1', title: 'End exam', exam_date: '2026-12-20', daily_minutes: 60, topic_minutes: 90, days_off: [6], off_dates: [], unit_ids: [], planned_on: '2026-12-12', days_left: 6,
    summary: { enough: false, days: 5, minutes_available: 300, minutes_needed: 420, topics_planned: 3, already_done: 1, final_review: true, revisions: 4, revisions_skipped: 2, refresh_skipped: 0, extra_daily: 24,
      rescued: [{ topic_id: 't9', title: 'Functions', for: 'Recursion', weak: false }], left_out: [{ topic_id: 't7', title: 'Heaps', minutes: 90 }] } },
  today: '2026-12-14', missed: 1, missed_days: 1,
  tasks: [task('k0', '2026-12-13'), task('k1', '2026-12-14', { kind: 'rescue', title: 'Functions', topic_id: 't9', reason: { key: 'rescue', topic: 'Recursion' } }),
    task('k2', '2026-12-14', { kind: 'revise', title: 'Stacks', topic_id: 't1', minutes: 15, reason: { key: 'spaced', n: 2, days: 3 } }), task('k3', '2026-12-19', { kind: 'final', title: null, topic_id: null, reason: { key: 'final' } })],
};
let calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
let suggestions: unknown[] = [];

function mount(at: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    calls.push({ url, method, body });
    const p = url.split('?')[0];
    let out: unknown = [];
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/subjects')) out = subjects;
    else if (p.endsWith('/subjects/s1')) out = detail;
    else if (p.endsWith('/workspace/home')) out = home;
    else if (p.endsWith('/materials/overview')) out = { total: 0, unmapped: 0, no_subject: 0, needs_review: 0, subjects: [] };
    else if (p.endsWith('/notes/overview')) out = { total: 0, ai: 0, mine: 0, last_at: null, subjects: [] };
    else if (p.endsWith('/pathways/next')) out = { suggestions, basis };
    else if (p.endsWith('/next/feedback')) { out = { saved: true }; if (body.status !== 'opened') suggestions = suggestions.filter((s) => (s as { key: string }).key !== body.key); }
    else if (p.endsWith('/pathways/order')) out = order;
    else if (p.endsWith('/pathways/route/t1')) out = route;
    else if (p.endsWith('/pathways/mine')) out = { paths: [path] };
    else if (p.includes('/pathways/mine/')) out = { path, step: path.steps[0] };
    else if (p.endsWith('/pathways/exams')) out = method === 'POST' ? exam : { plans: [{ id: 'x1', subject_id: 's1', title: 'End exam', exam_date: '2026-12-20', days_left: 6, tasks: 4, done: 0, today: 2, missed: 1 }] };
    else if (p.endsWith('/replan')) out = { ...exam, missed: 0, missed_days: 0, tasks: exam.tasks.slice(1) };
    else if (p.includes('/tasks/')) out = { task: exam.tasks[1], topic_status: 'completed' };
    else if (p.endsWith('/pathways/exams/x1')) out = exam;
    else if (p.endsWith('/subjects/s1/coverage')) out = coverage;
    else if (p.endsWith('/materials')) out = { items: [{ id: 'm1', title: 'DS notes' }], overview: {} };
    return new Response(JSON.stringify(out), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[at]} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter>
    </AppProviders>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  suggestions = [weak, study];
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('what next', () => {
  it('says why with the real numbers, shows the points, and a dismissed suggestion leaves', async () => {
    const user = userEvent.setup();
    mount('/pathways');
    const card = (await screen.findByText('Practise Stacks')).closest('[data-testid="suggestion"]') as HTMLElement;
    expect(within(card).getByText('You got 40% right in 5 answers. 1 later topic needs it. The exam is in 12 days.')).toBeInTheDocument();
    expect(within(card).getByText('Why this?')).toBeInTheDocument();
    expect(within(card).getByText('Low practice results')).toBeInTheDocument();
    expect(within(card).getByText('27.5')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Start' })).toHaveAttribute('href', '/practice?subject=s1&topic=t1');
    expect(screen.getByText('Based on 1 of 2 topics done, 5 answers and 0 cards due.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Not this' }));
    await waitFor(() => expect(screen.queryByText('Practise Stacks')).toBeNull());
    expect(calls.find((c) => c.url.endsWith('/next/feedback'))!.body).toEqual({ key: 'practise_weak:t1:5', status: 'dismissed' });
    await user.click(screen.getByRole('button', { name: 'Mark as done' })); // a study step also marks the topic
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/syllabus/topics/t2/progress') && c.body.status === 'completed')).toBe(true));
  });

  it('every reason speaks Tamil and Telugu with the same numbers', () => {
    for (const lng of ['ta', 'te']) {
      const text = i18n.t('pathways.why_weak', { pct: 40, count: 5, lng });
      expect(text).toContain('40%');
      expect(text).toContain('5');
      expect(text).not.toContain('{{');
      expect(text).not.toBe(i18n.t('pathways.why_weak', { pct: 40, count: 5, lng: 'en' }));
    }
  });
});

describe('Home', () => {
  it('recommends the best suggestion of the engine', async () => {
    mount('/');
    const next = await screen.findByTestId('home-next');
    expect(next).toHaveAttribute('data-from', 'engine');
    expect(next).toHaveTextContent('Practise Stacks');
    expect(within(next).getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/pathways');
  });

  it("changing the subject in Pathways does not change Home's next steps", async () => {
    const store = new Map<string, string>([['nexora.hub.ctx.pathways', 's2']]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
    });
    subjects.subjects.push({ ...subject, id: 's2', name: 'Operating Systems', code: 'CS3401' });
    try {
      mount('/');
      await screen.findByTestId('home-next');
      const asked = calls.filter((c) => c.url.includes('/pathways/next'));
      expect(asked.length).toBeGreaterThan(0);
      for (const c of asked) expect(c.url).toContain('focus=s1');
    } finally {
      subjects.subjects.pop();
    }
  });

  it('every Pathways tab shows the same subject', async () => {
    const store = new Map<string, string>([['nexora.hub.ctx.pathways', 's2']]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
    });
    subjects.subjects.push({ ...subject, id: 's2', name: 'Operating Systems', code: 'CS3401' });
    try {
      for (const tab of ['order', 'links']) {
        const view = mount(`/pathways?tab=${tab}`);
        await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('s2'));
        view.unmount();
      }
    } finally {
      subjects.subjects.pop();
    }
  });

  it('My learning shows the next exam and the own pathways', async () => {
    mount('/?tab=learning');
    const card = await screen.findByTestId('learning-pathways');
    expect(await within(card).findByRole('link', { name: 'End exam: 6 days left' })).toHaveAttribute('href', '/pathways?tab=exam&plan=x1');
    expect(await within(card).findByText('1 pathway of your own')).toBeInTheDocument();
  });

  it('falls back to the old rule while there are no signals', async () => {
    suggestions = [];
    mount('/');
    const next = await screen.findByTestId('home-next');
    expect(next).toHaveAttribute('data-from', 'rule');
    expect(next).toHaveTextContent('Data Structures');
  });
});

describe('study order', () => {
  it('shows done and open topics, what is needed first, and the way over the four levels', async () => {
    const user = userEvent.setup();
    mount('/pathways?tab=order');
    expect(await screen.findByText('Weak: 40% right in 5 answers')).toBeInTheDocument();
    expect(screen.getByText('First: Functions')).toBeInTheDocument();
    expect(screen.getByText('Not practised yet')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Levels' })[0]);
    const levels = await screen.findByTestId('topic-route');
    expect(within(levels).getAllByRole('listitem').filter((l) => l.getAttribute('aria-current') === 'step')[0]).toHaveTextContent('Moderate you are here');
    expect(within(levels).getByText('A level is reached with 5 answers and 70% right.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Only open topics' }));
    expect(screen.queryByText('Weak: 40% right in 5 answers')).toBeNull();
  });
});

describe('my pathways', () => {
  it('reorders with buttons and ticks steps', async () => {
    const user = userEvent.setup();
    mount('/pathways?tab=mine');
    const card = await screen.findByTestId('my-path');
    expect(within(card).getByText('1 of 2 steps done')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Move Stacks up' })).toBeDisabled();
    await user.click(within(card).getByRole('button', { name: 'Move Stacks down' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ order: ['b', 'a'] }));
    await waitFor(() => expect(within(card).getByRole('checkbox', { name: 'Stacks' })).toBeEnabled());
    await user.click(within(card).getByRole('checkbox', { name: 'Stacks' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/mine/p1/steps/a') && c.body.done === true)).toBe(true));
  });
});

describe('exam plan', () => {
  it('says honestly what does not fit, what was pulled in, and plans again after missed days', async () => {
    const user = userEvent.setup();
    mount('/pathways?tab=exam&plan=x1');
    const plan = await screen.findByTestId('exam-plan');
    expect(within(plan).getByText('The time is not enough for everything.')).toBeInTheDocument();
    expect(within(plan).getByText('You have 5 h on 5 days. Everything takes about 7 h, with one revision each.')).toBeInTheDocument();
    expect(within(plan).getByText('Heaps (1 h 30 min)')).toBeInTheDocument();
    expect(within(plan).getByText('About 24 min more each day would fit the rest.')).toBeInTheDocument();
    expect(within(plan).getByText('Functions, needed for Recursion')).toBeInTheDocument();
    expect(within(plan).getByText('3 days after you last saw it')).toBeInTheDocument();
    expect(within(plan).getByText('Go over everything')).toBeInTheDocument();
    expect(within(plan).queryByRole('checkbox', { name: 'Study: Recursion' })).toBeNull(); // yesterday is folded away
    await user.click(within(plan).getByRole('checkbox', { name: 'Learn first: Functions' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/tasks/k1') && c.body.done === true)).toBe(true));
    expect(within(plan).getByText('1 missed task')).toBeInTheDocument();
    await user.click(within(plan).getByRole('button', { name: 'Plan again from today' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/exams/x1/replan'))).toBe(true));
  });

  it('asks for the date, the time and the days off, Monday first', async () => {
    const user = userEvent.setup();
    const view = mount('/pathways?tab=exam');
    expect(await screen.findByRole('button', { name: /^End exam/ })).toHaveTextContent('6 days left');
    const make = screen.getByRole('button', { name: 'Make the plan' });
    expect(make).toBeDisabled();
    await screen.findByText('1. Linear structures');
    await user.type(view.container.querySelector('input[type="date"][required]')!, '2099-01-10');
    await user.click(screen.getByRole('button', { name: 'Sun' }));
    await user.click(screen.getByRole('checkbox', { name: '1. Linear structures' }));
    await user.click(make);
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/pathways/exams'))?.body).toEqual({
      title: '', exam_date: '2099-01-10', daily_minutes: 60, topic_minutes: 60, days_off: [6], off_dates: [], subject_id: 's1', unit_ids: ['u1'] }));
  });
});

const coverage = { version_id: 'v1', summary: { topics: 2, covered: 1, missing: 1, pending_review: 0 }, topics: [
  { topic_id: 't1', title: 'Stacks', unit_number: 1, unit_title: 'Linear structures', verified: 1, pending: 0,
    materials: [{ mapping_id: 'mp1', material_id: 'm1', title: 'DS notes', kind: 'pdf', status: 'verified', location_kind: 'page', location_from: 4, location_to: 5 }] },
  { topic_id: 't2', title: 'Recursion', unit_number: 1, unit_title: 'Linear structures', verified: 0, pending: 0, materials: [] }] };

describe('two sections', () => {
  it('shows both sections and starts on section 1', async () => {
    mount('/pathways');
    expect(await screen.findByText('Practise Stacks')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
  });

  it('section 2 gives, for each step of the order, the pages of your notes to read', async () => {
    mount('/pathways?section=2');
    const unit = await screen.findByRole('region', { name: '1. Linear structures' });
    expect(within(unit).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Stacks', 'Recursion']);
    const stacks = await within(unit).findByRole('listitem', { name: 'Stacks' });
    expect(within(stacks).getByRole('link', { name: 'DS notes · page 4' })).toHaveAttribute('href', '/subjects?tab=files&open=m1&page=4');
    expect(within(within(unit).getByRole('listitem', { name: 'Recursion' })).getByText('No page of your notes covers this step yet')).toBeInTheDocument();
    expect(screen.queryByText('Practise Stacks')).toBeNull(); // the next steps from your syllabus stay in section 1
  });
});

describe('subject workspace', () => {
  it('has a Pathways tab limited to the subject', async () => {
    mount('/subjects/s1?tab=pathways');
    expect(await screen.findByText('Practise Stacks')).toBeInTheDocument();
    expect(calls.find((c) => c.url.includes('/pathways/next'))!.url).toContain('subject_id=s1');
    expect(screen.getByRole('tab', { name: 'Exam plan' })).toBeInTheDocument();
  });
});
