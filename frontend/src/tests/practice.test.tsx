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
const src = { ref: 'S1', kind: 'pdf', material_id: 'm1', title: 'DS notes', page_from: 12, page_to: 12 };
const qBase = { level: 'easy', bloom: 'remember', grounding: 'material', sources: [src], subject_id: 's1', unit_id: 'u1',
  topic_id: 't1', language: 'en', created_at: '2026-12-06T08:00:00Z' };
const q1 = { ...qBase, id: 'q1', type: 'single', stem: 'Which structure is last in, first out?',
  data: { options: [{ id: 'A', text: 'Queue' }, { id: 'B', text: 'Stack' }, { id: 'C', text: 'Tree' }] } };
const q2 = { ...qBase, id: 'q2', type: 'true_false', stem: 'A queue removes the oldest item first.', data: {} };
const set = { id: 'set1', title: 'Stacks · Easy', scope: 'topic', level: 'easy', status: 'ready', subject_id: 's1', unit_id: 'u1',
  topic_id: 't1', time_limit_s: null, started_at: null, submitted_at: null, score: null, max_score: null,
  created_at: '2026-12-06T08:00:00Z', count: 2, answered: 0, deadline: null };
const made = { new: 2, reused: 0, asked: 2, rejected: {}, grounding: 'material', level_match: 'exact' };
const fromNotes = { ...set, id: 'set9', title: 'Queues from my notes', section: 2, status: 'submitted', score: 3, max_score: 5,
  submitted_at: '2026-12-06T09:00:00Z', count: 5, answered: 5 };
const results = {
  set: { ...set, status: 'submitted', score: 1, max_score: 2, submitted_at: '2026-12-06T08:05:00Z', answered: 2 },
  questions: [
    { ...q1, answer: { correct: ['B'] }, explanation: 'A stack pushes and pops at the same end.' },
    { ...q2, answer: { value: true }, explanation: 'First in, first out.' },
  ],
  answers: {
    q1: { response: 'B', score: 1, correct: true, graded_by: 'auto' },
    q2: { response: false, score: 0, correct: false, graded_by: 'auto' },
  },
  topics: [{ topic_id: 't1', title: 'Stacks', asked: 2, accuracy: 0.5, status: 'completed', suggestion: 'in_progress' }],
  pending: 0,
};
const home = {
  context: { id: 'ctx', title: 'CSE · Sem 5', programme_name: 'B.E.', level_name: 'UG', term: 5, term_kind: 'semester',
    institution: null, curriculum_name: null, department_name: 'CSE' },
  summary: { events_total: 0, events_7d: 0, active_days_30: 0, last_activity_at: null, daily: [], by_type: [], subjects: [] },
  recent_activity: [], curriculum: [], other_contexts: [],
};
let calls: { url: string; method: string; body: unknown }[] = [];
let current: unknown = { set, questions: [q1, q2], answers: {}, made };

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
    else if (p.includes('/materials/m1')) { out = { error: { code: 'NOT_FOUND', message: 'File not found.' } }; status = 404; }
    else if (p.endsWith('/workspace/home')) out = home;
    else if (p.endsWith('/subjects/s1')) out = { subject: subjects.subjects[0], versions: [], syllabus: null };
    else if (p.endsWith('/practice/overview') && url.includes('section=2')) {
      out = { unfinished: [], recent: [fromNotes], bank: { total: 5, unanswered: 0 }, mistakes: 2, subjects: [] };
    } else if (p.endsWith('/practice/overview')) {
      out = { unfinished: [set], recent: [], bank: { total: 2, unanswered: 2 }, mistakes: 1,
        subjects: [{ subject_id: 's1', name: 'Data Structures', answered: 0, correct: 0, accuracy: null, ability: null,
          suggested_level: 'moderate', personal: false }] };
    } else if (p.endsWith('/practice/sets') && method === 'POST') {
      if (body.subject_id === 'none') { status = 422; out = { error: { code: 'NOT_ENOUGH_MATERIAL', message: 'Add material first.' } }; }
      else out = current;
    } else if (p.endsWith('/practice/sets/set1') && method === 'GET') out = current;
    else if (p.includes('/practice/sets/set1/answers/')) out = { saved: true };
    else if (p.endsWith('/practice/sets/set1/submit')) { current = results; out = results; status = 200; }
    else if (p.endsWith('/practice/mistakes')) {
      out = { answered: 2, wrong: [{ ...results.questions[1], your_answer: false, times_wrong: 1 }], often_missed: [],
        by_topic: [{ key: 't1', title: 'Stacks', asked: 2, wrong: 1, accuracy: 0.5 }],
        by_type: [{ key: 'true_false', asked: 1, wrong: 1, accuracy: 0 }], by_level: [{ key: 'easy', asked: 2, wrong: 1, accuracy: 0.5 }] };
    } else if (p.endsWith('/practice/sets/mistakes')) out = { ...(current as object), set: { ...set, id: 'set2', scope: 'mistakes' } };
    else if (p.endsWith('/practice/questions')) out = { questions: [{ ...q1, state: 'unanswered', tries: 0 }] };
    else if (p.endsWith('/progress')) out = { topic_id: 't1', status: body.status };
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
  current = { set, questions: [q1, q2], answers: {}, made };
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('Practice hub', () => {
  it('makes a test with the chosen level, number and types, then opens it', async () => {
    const user = userEvent.setup();
    mount('/practice');
    expect(await screen.findByText('Unfinished tests')).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText('Subject'), 's1');
    await user.click(screen.getByRole('radio', { name: /^Easy/ }));
    await user.click(screen.getByRole('button', { name: 'True or false' }));
    await user.selectOptions(screen.getByLabelText('Questions'), '5');
    await user.click(screen.getByRole('button', { name: 'Make the test' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/practice/sets'))).toBe(true));
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/practice/sets'))!;
    expect(post.body).toMatchObject({ section: 1, subject_id: 's1', level: 'easy', count: 5, types: ['true_false'], time_limit_min: null });
    expect(await screen.findByText('Which structure is last in, first out?')).toBeInTheDocument();
    expect(screen.getByText('2 new questions, 0 from your bank.')).toBeInTheDocument();
  }, 15_000);  // many clicks: slower than 5 s when the whole suite runs at once

  it('starts with the practice hub subject, not the subject of your latest activity', async () => {
    const second = { ...subjects.subjects[0], id: 's2', name: 'Operating Systems', code: 'CS3401' };
    subjects.subjects.push(second);
    home.recent_activity = [{ id: 1, event_type: 'note.generated', subject_id: 's2', subject_name: 'Operating Systems',
      entity_type: 'note', entity_id: 'n1', payload: { title: 'Summary' }, occurred_at: new Date().toISOString() }] as never[];
    try {
      mount('/practice');
      await waitFor(async () => expect(await screen.findByLabelText('Subject')).toHaveValue('s1'));
    } finally {
      home.recent_activity = [];
      subjects.subjects.pop();
    }
  });

  it('saves answers as you go, then shows the marked results with the right answer and source', async () => {
    const user = userEvent.setup();
    mount('/practice/set1');
    await user.click(await screen.findByRole('radio', { name: /Stack/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/answers/q1'))).toBe(true), { timeout: 2000 });
    expect(calls.find((c) => c.method === 'PUT' && c.url.endsWith('/answers/q1'))!.body).toMatchObject({ response: 'B' });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('radio', { name: 'False' }));
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('1 / 2')).toBeInTheDocument();
    const submit = calls.find((c) => c.url.endsWith('/submit'))!;
    expect(submit.body).toEqual({ answers: { q1: 'B', q2: false } });
    expect(screen.getByText('A stack pushes and pops at the same end.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'DS notes · page 12' }).length).toBe(2);
    // a suggestion, never an automatic change: the topic only changes when the student says yes
    expect(screen.getByText(/50% right. Mark this topic in progress/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/progress'))).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Yes, update' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/syllabus/topics/t1/progress'))?.body).toEqual({ status: 'in_progress' }));
  });

  it('asks how sure you are, and an answer after "Show the page" counts as help', async () => {
    const user = userEvent.setup();
    mount('/practice/set1');
    await user.click(await screen.findByRole('radio', { name: 'Sure' }));
    expect(screen.getByRole('radio', { name: 'Sure' })).toBeChecked();
    expect(screen.getByText('Counts as help')).toBeInTheDocument(); // said before it is used
    await user.click(screen.getByRole('button', { name: 'Show the page' }));
    expect(screen.getByText('Answered with help')).toBeInTheDocument();
    const puts = calls.filter((c) => c.method === 'PUT' && c.url.endsWith('/answers/q1')).map((c) => c.body);
    expect(puts).toEqual([{ response: null, sure: 3 }, { response: null, page_shown: true }]);
  });

  it('a sure but wrong answer is named, can be reported, and only a topic with a lab offers to run the mistake', async () => {
    const user = userEvent.setup();
    const wrong = { ...results, answers: { ...results.answers, q2: { ...results.answers.q2, sure: 3 } } };
    current = wrong;
    try {
      mount('/practice/set1');
      expect(await screen.findByText('You were sure, but it was wrong')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Run my mistake' })).toBeNull(); // Stacks has no mistake lab: no empty promise
      await user.click(screen.getAllByRole('button', { name: 'Report this question' })[1]);
      await user.click(await screen.findByRole('menuitem', { name: 'The answer is wrong' }));
      await waitFor(() => expect(calls.find((c) => c.url.endsWith('/practice/questions/q2/report'))?.body).toEqual({ reason: 'wrong_key', set_id: 'set1' }));
      expect(await screen.findAllByText('Reported. It no longer counts.')).not.toHaveLength(0);
    } finally {
      current = { set, questions: [q1, q2], answers: {}, made };
    }
  });

  it('shows mistakes by topic, type and level, and builds a retry test', async () => {
    const user = userEvent.setup();
    mount('/practice?tab=mistakes');
    expect(await screen.findByText('Topics to work on')).toBeInTheDocument();
    expect(screen.getByText('By question type')).toBeInTheDocument();
    expect(screen.getAllByText('True or false').length).toBeGreaterThan(0);
    expect(screen.getAllByText('50% right').length).toBe(2); // the topic and the level rows
    expect(screen.getByText('A queue removes the oldest item first.')).toBeInTheDocument();
    // the mistakes of Section 1 only, on the hub's subject
    expect(calls.find((c) => c.url.includes('/practice/mistakes?'))!.url).toMatch(/subject_id=s1.*section=1|section=1.*subject_id=s1/);
    await user.click(screen.getByRole('button', { name: 'Practise my mistakes' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/practice/sets/mistakes'))).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/practice/sets/mistakes'))!.body).toEqual({ section: 1, subject_id: 's1' });
  });

  it('lets the student pick questions from the bank to practise', async () => {
    const user = userEvent.setup();
    mount('/practice?tab=bank&section=2'); // q1 was written from the student's notes: it is a Section 2 question
    await user.click(await screen.findByRole('checkbox', { name: 'Select' }));
    expect(screen.getByRole('button', { name: 'Practise selected (1)' })).toBeEnabled();
    expect(calls.find((c) => c.url.includes('/practice/questions'))!.url).toContain('grounding=material');
  });

  it('shows both sections and starts on section 1', async () => {
    mount('/practice');
    expect(await screen.findByText('Unfinished tests')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
    expect(calls.some((c) => c.url.endsWith('/practice/overview?section=1'))).toBe(true);
    expect(screen.queryByText('Queues from my notes')).toBeNull(); // a test from your notes is never in section 1
  });

  it('section 2 lists the tests made from your notes and makes a new one from them', async () => {
    const user = userEvent.setup();
    mount('/practice?section=2');
    expect(await screen.findByRole('link', { name: 'Queues from my notes' })).toHaveAttribute('href', '/practice/set9');
    expect(screen.getByRole('heading', { name: 'Tests from your notes' })).toBeInTheDocument();
    expect(screen.queryByText('Stacks · Easy')).toBeNull(); // the syllabus test stays in section 1
    expect(screen.queryByRole('tab', { name: 'Mistakes' })).toBeNull(); // mistakes count Section 1 work only
    await user.click(screen.getByRole('button', { name: 'Make the test' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/practice/sets'))).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/practice/sets'))!.body).toMatchObject({ section: 2, subject_id: 's1' });
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/practice/sets'))!.body).not.toHaveProperty('material_id');
  });

  it('section 2 makes a quiz from one chosen file of the subject', async () => {
    const user = userEvent.setup();
    mount('/practice?section=2');
    const file = await screen.findByLabelText('File');
    expect(file).toHaveValue(''); // all my files, unless one is chosen
    await waitFor(() => expect(within(file).getByRole('option', { name: 'DS notes' })).toBeInTheDocument());
    expect(calls.some((c) => c.url.includes('/materials?') && c.url.includes('subject_id=s1'))).toBe(true);
    await user.selectOptions(file, 'm1');
    await user.click(screen.getByRole('button', { name: 'Make the test' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/practice/sets'))).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/practice/sets'))!.body).toMatchObject({ section: 2, material_id: 'm1' });
  });

  it('section 1 has no file picker: syllabus tests never read your files', async () => {
    mount('/practice');
    expect(await screen.findByText('Unfinished tests')).toBeInTheDocument();
    expect(screen.queryByLabelText('File')).toBeNull();
  });

  it('lists unfinished practice under Today on Home', async () => {
    mount('/');
    expect(await screen.findByText('Unfinished practice')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Stacks · Easy/ })).toHaveAttribute('href', '/practice/set1');
  });
});
