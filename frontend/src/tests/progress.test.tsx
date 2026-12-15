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
import type { MemoryForecast, MistakePatterns, Point, ProgressOverview, Series } from '../features/progress/types';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const me = {
  identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: { id: UID, email: 'a@example.com', full_name: 'Test Student', avatar_url: null, ui_language: 'en', ai_language: 'en',
    onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'CSE · Sem 5', level_name: 'UG', programme_name: 'B.E.', department_name: 'CSE', term: 5 },
};
const subject = { id: 's1', context_id: 'ctx', name: 'Data Structures', code: 'CS3301', description: null, credits: null, color: null,
  position: 0, archived_at: null, created_at: '', syllabus: { version_id: 'v1' } };
const home = {
  context: { id: 'ctx', title: 'CSE · Sem 5' }, summary: { events_total: 0, events_7d: 0, active_days_30: 0, last_activity_at: null, daily: [], by_type: [], subjects: [] },
  recent_activity: [], curriculum: [], other_contexts: [],
};

const weeks = [['2026-11-17', '2026-11-23'], ['2026-11-24', '2026-11-30'], ['2026-12-01', '2026-12-07'], ['2026-12-08', '2026-12-14']];
const points = (shares: (number | null)[], count = 6): Point[] => weeks.map(([from, to], i) => ({ from, to, count: shares[i] === null ? 2 : count, share: shares[i] }));
const empty: Series = { now: { count: 0, right: 0, share: null }, before: { count: 0, right: 0, share: null }, points_now: points([null, null, null, null]),
  points_before: points([null, null, null, null]), change: 'unknown' };
const none = { none: 0, few: 0, not_yet: 0, getting_there: 0, confident: 0, mastered: 0 };
const topic = { subtopics: 0, files: 1, files_waiting: 0, questions: 8, cards: 4, recall: null, reviewed_cards: 0 };
const overview: ProgressOverview = {
  period: { days: 28, from: '2026-11-17', to: '2026-12-14', before_from: '2026-10-20', before_to: '2026-11-16' },
  minimum: { answers: 3, share: 5, compare: 10 }, mastery_source: 'published default parameters, not trained', mastery_trained: false,
  subjects: [{ subject_id: 's1', name: 'Data Structures', has_syllabus: true, topics: 3, completed: 1, in_progress: 1, with_files: 2, practised: 2,
    answers: 9, mastery: { ...none, none: 1, few: 1, not_yet: 1 },
    units: [{ id: 'u1', number: 1, title: 'Linear structures', topics: [
      { ...topic, id: 't1', title: 'Stacks', status: 'completed', mastery: { word: 'not_yet', answers: 7, right: 2, score: 0.31, needed: 0, by_level: {}, next_level: 'easy', cards: 0, recall: null, last_at: null } },
      { ...topic, id: 't2', title: 'Queues', status: 'in_progress', mastery: { word: 'few', answers: 2, right: 2, score: null, needed: 1, by_level: {}, next_level: 'easy', cards: 0, recall: null, last_at: null } },
      { ...topic, id: 't3', title: 'Lists', status: 'not_started', mastery: null }] }] }],
  gaps: [{ kind: 'wrong_mark', topic_id: 't1', title: 'Stacks', subject_id: 's1', subject: 'Data Structures', answers: 7, right: 2, recall: null, cards: 0, level: 'easy' },
    { kind: 'fading', topic_id: 't9', title: 'Trees', subject_id: 's1', subject: 'Data Structures', answers: 0, right: 0, recall: 0.55, cards: 6, level: 'easy' }],
  practice: { now: { count: 24, right: 17, share: 0.71 }, before: { count: 20, right: 8, share: 0.4 }, points_now: points([0.5, null, 0.7, 0.9]),
    points_before: points([0.4, 0.4, null, 0.4]), change: 'better',
    by_level: [{ level: 'easy', count: 20, share: 0.8 }, { level: 'moderate', count: 4, share: null }, { level: 'difficult', count: 0, share: null }, { level: 'advanced', count: 0, share: null }] },
  revision: { ...empty, reviews: { now: 0, before: 0 }, cards: 4 }, labs: null,
};
const patterns: MistakePatterns = {
  answers: 9, wrong: 5, minimum: 5,
  by_topic: [{ key: 't1', title: 'Stacks', asked: 7, wrong: 5, stands_out: true }], by_type: [{ key: 'single', asked: 9, wrong: 5, stands_out: false }],
  by_level: [{ key: 'easy', asked: 9, wrong: 5, stands_out: false }], wrong_options: [{ text: 'FIFO', times: 3, questions: 2, topic_id: 't1', topic: 'Stacks' }],
  ideas: [{ key: 'm1:4', topic_id: 't1', topic: 'Stacks', subject_id: 's1', question_id: 'q2', level: 'easy', times: 3, asked: 4, repaired: false, last_at: '2026-12-10T10:00:00Z',
    passage: { quote: 'A stack is last in, first out.', title: 'DS book', material_id: 'm1', page_from: 4, page_to: 4, url: null, license: null, grounding: 'material' },
    wrong: [{ question_id: 'q2', type: 'single', level: 'easy', stem: 'Which order does a stack follow?', said: 'FIFO', right: 'LIFO', explanation: '', at: '2026-12-10T10:00:00Z', times: 2 },
      { question_id: 'q1', type: 'true_false', level: 'easy', stem: 'A stack is a FIFO list.', said: 'true', right: 'false', explanation: '', at: '2026-12-09T10:00:00Z', times: 1 }] }],
};
const forecast: MemoryForecast = {
  exam: '2027-01-10', today: '2026-12-14', exams: [{ title: 'Semester exam', subject_id: 's1', date: '2027-01-10' }], target: 0.9, reviewed_cards: 50, all_cards: 52,
  forecast: { cards: 50, new_cards: 2, reviews: 64, without: { middle: 30.2, low: 26, high: 35 }, with: { middle: 46.1, low: 43, high: 49 },
    topics: [{ topic_id: 't1', title: 'Stacks', cards: 10, without: 0.52, with: 0.93 }],
    weakest: [{ id: 'c1', front: 'What is a stack?', title: 'Stacks', without: 0.31, low: 0.7, high: 0.95, expected: 0.9, reviews: 2 }] },
  back_test: { status: 'not_enough', counted: 12, needed: 50 },
};
let calls: { url: string; method: string; body: unknown }[] = [];
let answers: Record<string, unknown> = {};

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const p = url.split('?')[0];
    const known = Object.entries(answers).find(([end]) => p.endsWith(end));
    let out: unknown = known ? known[1] : [];
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/subjects')) out = { context_id: 'ctx', regulation: 'R2021', subjects: [subject] };
    else if (p.endsWith('/subjects/s1')) out = { subject, versions: [], syllabus: null };
    else if (p.endsWith('/workspace/home')) out = home;
    return new Response(JSON.stringify(out), { status: method === 'POST' ? 201 : 200 });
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
  answers = { '/analytics/overview': overview, '/analytics/mistakes': patterns, '/analytics/memory-forecast': forecast };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('Progress: what I know', () => {
  it('names what every number is based on', async () => {
    mount('/progress');
    const coverage = await screen.findByRole('region', { name: 'Syllabus coverage' });
    expect(within(coverage).getAllByText('of 3 topics')).toHaveLength(4);
    expect(within(coverage).getByText('Based on 9 answers.')).toBeInTheDocument();
    // the hub shows its own subject: its mastery, like its coverage, says what it rests on
    expect(screen.getByRole('heading', { name: 'How well you know it' }).parentElement).toHaveTextContent('based on 9 answers');
    expect(screen.getByText(/Marked completed, but only 2 of 7 answers were right/)).toBeInTheDocument();
    expect(screen.getByText(/Being forgotten: 55% chance to remember, from 6 cards/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Practise' })[0]).toHaveAttribute('href', '/practice?subject=s1&topic=t1');
    expect(screen.getByRole('link', { name: 'Revise' })).toHaveAttribute('href', '/revision');
    expect(screen.getByText(/has not been trained on students yet/)).toBeInTheDocument();
  });

  it('compares the periods in words and draws a line with the same numbers in a table', async () => {
    const user = userEvent.setup();
    mount('/progress');
    expect(await screen.findByText('Better than before: 40% of 20')).toBeInTheDocument();
    const chart = screen.getByRole('img', { name: 'Practice' });
    const line = chart.querySelectorAll('path')[1].getAttribute('d') ?? '';
    expect(line.match(/M/g)).toHaveLength(2); // the week without enough answers is a gap, not a guess
    expect(screen.getAllByText('too few (2)').length).toBeGreaterThan(0);
    chart.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText(/17 Nov - 23 Nov|Nov 17 - Nov 23/, { selector: 'p' })).toHaveTextContent('50% of 6');
    expect(screen.getByText('No reviews in these two periods.')).toBeInTheDocument();
    expect(screen.queryByText('Labs', { selector: 'h2' })).toBeNull(); // no labs yet: nothing is claimed
    await user.selectOptions(screen.getByLabelText('Period'), 'Last 12 weeks');
    await waitFor(() => expect(calls.some((c) => c.url.includes('days=84'))).toBe(true));
  });

  it('says so instead of drawing a line when there is too little', async () => {
    answers['/analytics/overview'] = { ...overview, practice: { ...overview.practice, points_now: points([null, 0.5, null, null]), change: 'unknown' } };
    mount('/progress');
    expect(await screen.findByText('Not enough data yet for a trend. A point needs 5 answers.')).toBeInTheDocument();
    expect(screen.getByText('Not enough to compare yet: 10 in each period are needed.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Practice' })).toBeNull();
  });

  it('has an honest empty state without a syllabus', async () => {
    answers['/analytics/overview'] = { ...overview, gaps: [], subjects: [{ ...overview.subjects[0], has_syllabus: false, topics: 0, answers: 0, mastery: none, units: [] }] };
    mount('/progress');
    expect(await screen.findByText('No topics yet')).toBeInTheDocument();
    expect(screen.getByText(/Nothing stands out/)).toBeInTheDocument();
  });

  it('fills the Progress tab of a subject with its units and topics', async () => {
    mount('/subjects/s1?tab=progress');
    const row = (await screen.findByRole('link', { name: 'Queues' })).closest('tr')!;
    expect(within(row).getByText('Not enough answers yet')).toBeInTheDocument();
    expect(within(row).getByText('based on 2 answers')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: 'Lists' }).closest('tr')!).getByText('Not practised')).toBeInTheDocument();
    expect(calls.find((c) => c.url.includes('/analytics/overview'))?.url).toContain('subject_id=s1&detail=true');
    expect(screen.queryByLabelText('Subject')).toBeNull();
  });
});

const doubt = (id: string, title: string, mode: string) => ({ id, context_id: 'ctx', title, mode, level: 'detailed', language: 'en',
  subject_id: 's1', topic_id: null, material_ids: [], created_at: '2026-12-14T08:00:00Z', updated_at: '2026-12-14T09:00:00Z' });
const reply = (grounding: string, sources: unknown[] = []) => [
  { id: 'q', role: 'user', content: 'x', grounding: null, evidence: null, scope: null, question: null, sources: [], created_at: '' },
  { id: 'a', role: 'assistant', content: 'y', grounding, evidence: null, scope: 'subject', question: 'x', sources, created_at: '' }];

describe('Progress: two sections', () => {
  it('shows both sections and starts on section 1', async () => {
    mount('/progress');
    expect(await screen.findByRole('region', { name: 'Syllabus coverage' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
  });

  it('section 2 lists the doubts you asked and which were answered from your notes', async () => {
    const page = { ref: 'S1', material_id: 'm1', title: 'DS notes', kind: 'pdf', page_from: 4, page_to: 4, snippet: '', cited: true };
    answers['/materials'] = { items: [{ id: 'm1', title: 'DS notes' }], overview: {} };
    answers['/assistant/chats'] = { chats: [doubt('c1', 'Why does a stack overflow?', 'notes'), doubt('c2', 'What is a deque?', 'grounded'),
      doubt('c3', 'Explain trees', 'syllabus')] };
    answers['/assistant/chats/c1'] = { chat: doubt('c1', 'Why does a stack overflow?', 'notes'), messages: reply('materials', [page]) };
    answers['/assistant/chats/c2'] = { chat: doubt('c2', 'What is a deque?', 'notes'), messages: reply('none') };
    mount('/progress?section=2');
    expect(await screen.findByText('1 of 2 answered from your notes')).toBeInTheDocument();
    const first = screen.getByRole('listitem', { name: 'Why does a stack overflow?' });
    expect(within(first).getByText('Answered from your notes')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: 'DS notes · page 4' })).toHaveAttribute('href', '/subjects?tab=files&open=m1&page=4');
    expect(within(first).getByRole('link', { name: 'Open in AI Tutor' })).toHaveAttribute('href', '/assistant?section=2&chat=c1');
    expect(within(screen.getByRole('listitem', { name: 'What is a deque?' })).getByText('Not in your notes')).toBeInTheDocument();
    expect(screen.queryByText('Explain trees')).toBeNull(); // a question to the syllabus sources is not a doubt from your notes
  });
});

describe('Progress: mistakes', () => {
  it('shows the own wrong answers next to the passage, and starts new questions on it', async () => {
    const user = userEvent.setup();
    answers['/analytics/mistakes/practice'] = { set: { id: 'p9', title: 'Stacks', scope: 'topic', level: 'easy', status: 'ready', count: 3, answered: 0 }, questions: [], answers: {} };
    mount('/progress?tab=mistakes');
    expect(await screen.findByText('5 wrong of 9 answers.')).toBeInTheDocument();
    const mine = screen.getByRole('region', { name: 'What you answered' });
    expect(within(mine).getByText('FIFO')).toBeInTheDocument();
    expect(within(mine).getByText('LIFO')).toBeInTheDocument();
    expect(within(mine).getByText('True')).toBeInTheDocument();
    const page = screen.getByRole('region', { name: 'What the page says' });
    expect(within(page).getByText('A stack is last in, first out.')).toBeInTheDocument();
    expect(within(page).getByRole('link', { name: 'DS book · page 4' })).toHaveAttribute('href', '/subjects?tab=files&open=m1&page=4');
    expect(screen.getByText('picked 3 times, in 2 questions')).toBeInTheDocument();
    expect(screen.getAllByText('Stands out')).toHaveLength(1);
    await user.selectOptions(within(page).getByLabelText('Number of new questions'), '3 new questions');
    await user.click(within(page).getByRole('button', { name: 'Practise this idea' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ question_id: 'q2', count: 3, language: 'en' }));
  });

  it('says there is nothing to show without answers', async () => {
    answers['/analytics/mistakes'] = { ...patterns, answers: 0, wrong: 0, by_topic: [], by_type: [], by_level: [], wrong_options: [], ideas: [] };
    mount('/progress?tab=mistakes');
    expect(await screen.findByText('No practice answers yet')).toBeInTheDocument();
  });
});

describe('Revision: exam day', () => {
  it('shows ranges with and without the planned reviews, and no back-test before there are enough reviews', async () => {
    const user = userEvent.setup();
    mount('/revision?tab=exam');
    expect(await screen.findByRole('img', { name: 'Without more revision: 26 to 35 of 50 cards' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'With your 64 planned reviews: 43 to 49 of 50 cards' })).toBeInTheDocument();
    expect(screen.getByText('Your planned reviews save about 16 cards.')).toBeInTheDocument();
    expect(screen.getByText(/2 new cards are left out/)).toBeInTheDocument();
    expect(screen.getByText(/Not enough reviews yet: 12 of 50/)).toBeInTheDocument();
    expect(screen.queryByText('Forecast between')).toBeNull();
    // the forecast is for the Revision hub's subject (one picker, in the header)
    await user.selectOptions(screen.getByLabelText('Subject'), 'Data Structures');
    await waitFor(() => expect(calls.some((c) => c.url.includes('/analytics/memory-forecast') && c.url.includes('subject_id=s1'))).toBe(true));
  });

  it('asks for a date, and shows the back-test once it is ready', async () => {
    answers['/analytics/memory-forecast'] = { ...forecast, exam: null, exams: [], forecast: null, back_test: { status: 'ready', counted: 120, needed: 50,
      predicted: 0.88, happened: 0.79, verdict: 'too_hopeful', bands: [{ from: 0, to: 0.7, reviews: 4, predicted: null, happened: null }, { from: 0.9, to: 1, reviews: 70, predicted: 0.94, happened: 0.83 }] } };
    mount('/revision?tab=exam');
    expect(await screen.findByText('Choose the exam date.')).toBeInTheDocument();
    expect(screen.getByText(/too hopeful/)).toBeInTheDocument();
    expect(screen.getByText('Forecast 88%, really remembered 79%, over 120 reviews.')).toBeInTheDocument();
    expect(screen.getByText('Too few reviews')).toBeInTheDocument();
  });
});
