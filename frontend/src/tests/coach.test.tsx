import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() }), removeChannel: vi.fn() },
}));

import { AppProviders, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';
import { PracticePage } from '../features/practice/PracticePage';
import { countWords, keepDraft, readDraft } from '../features/practice/coach/hooks';
import { forgetCache } from '../lib/persist';

const guide = (board: string, marks: number, over: object = {}) => ({ board, marks, words_from: 30, words_to: 50, cap: 75, needed: 8,
  yours: false, plan: ['define_first', 'one_example'], ...over });
const guides = { suggested: 'cbse', course_board: 'CBSE', official: false, boards: [
  { board: 'anna_university', guides: [2, 13, 15].map((m) => guide('anna_university', m)) },
  { board: 'cbse', guides: [1, 2, 3, 5].map((m) => guide('cbse', m)) }, { board: 'other', guides: [] }] };
const task = { id: 'k1', subject_id: 's1', unit_id: null, topic_id: 't1', board: 'cbse', marks: 2, level: 'moderate', language: 'en',
  title: 'Stacks', question: 'What is a stack?', question_by: 'ai', grounding: 'material', level_match: 'exact', created_at: '2026-12-14T08:00:00Z',
  points: 2, guide: guide('cbse', 2), key_points: null, model_answer: null, model_words: null, sources: [] as object[] };
const opened = { ...task, key_points: [{ point: 'It is LIFO.', marks: 1, evidence: 'last in, first out', source: 'S1', grounding: 'material' }],
  model_answer: 'A stack is last in, first out. [S1]', model_words: 7,
  sources: [{ ref: 'S1', kind: 'pdf', material_id: 'm1', title: 'DS notes', page_from: 12, page_to: 12, snippet: '', cited: true }] };
const answer = 'A stack gives back the last item that was put in.';
const marked = { id: 'a1', task_id: 'k1', answer, words: 11, status: 'marked', waiting_reason: null, score: 1, max_score: 2, created_at: '2026-12-14T08:05:00Z',
  points: [{ point: 'It is LIFO.', marks: 1, awarded: 1, quote: 'the last item that was put in', missing: '', source: 'S1' },
    { point: 'Push and pop work at the top.', marks: 1, awarded: 0, quote: '', missing: 'Name push and pop.', source: 'S1' }],
  advice: [{ code: 'too_short', good: false, n: 19 }], feedback: 'A clear first line.' };
const waiting = { ...marked, status: 'waiting', waiting_reason: 'busy', score: null, points: [], feedback: '' };

let calls: { url: string; method: string; body: unknown }[] = [];
let reply: (url: string, method: string) => { status?: number; body: unknown } | undefined;

function Where() { return <output data-testid="where">{useLocation().search}</output>; }

function mount(path = '/practice?tab=coach') {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const p = url.split('?')[0];
    const own = reply(p, method);
    if (own) return new Response(JSON.stringify(own.body), { status: own.status ?? 200 });
    let out: unknown = {};
    if (p.endsWith('/coach/guides')) out = guides;
    else if (/\/coach\/guides\/\w+\/\d+$/.test(p)) out = { guide: guide('other', 8, { words_from: 200, words_to: 300, cap: 450 }) };
    else if (p.endsWith('/coach/tasks')) out = { tasks: [] };
    else if (p.endsWith('/subjects')) out = { context_id: 'ctx', subjects: [{ id: 's1', name: 'Data Structures', syllabus: { version_id: 'v1' } }] };
    else if (p.endsWith('/materials')) out = { items: [{ id: 'm1', title: 'DS notes' }], overview: {} };
    else if (p.endsWith('/subjects/s1')) out = { subject: { id: 's1' }, versions: [], syllabus: { units: [{ id: 'u1', number: 1, title: 'Linear', topics: [{ id: 't1', title: 'Stacks' }] }] } };
    else if (p.endsWith('/workspace/home')) out = { recent_activity: [] };
    return new Response(JSON.stringify(out), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><PracticePage /><Where /></MemoryRouter>
    </AppProviders>,
  );
}

beforeEach(async () => {
  const store = new Map<string, string>(); // Node's own localStorage hides the browser one in tests
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
  });
  reply = () => undefined;
  await i18n.changeLanguage('en');
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: 'u', email: 'a@b.c', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('Answer coach', () => {
  it('asks for a question by board, marks, topic and level, and says the guide is not a rule', async () => {
    const user = userEvent.setup();
    reply = (p, m) => (p.endsWith('/coach/tasks') && m === 'POST' ? { status: 201, body: { task, attempts: [] } }
      : p.endsWith('/coach/tasks/k1') ? { body: { task, attempts: [] } } : undefined);
    mount();
    expect(await screen.findByRole('radio', { name: 'CBSE' })).toBeChecked();
    expect(screen.getByText(/not a rule of your board/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '2 marks' }));
    await user.selectOptions(await screen.findByLabelText('Subject'), 's1');
    await waitFor(() => expect(screen.getByLabelText('Unit')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('Unit'), 'u1');
    await user.selectOptions(screen.getByLabelText('Topic'), 't1');
    await user.click(screen.getByRole('radio', { name: /^Difficult/ }));
    await user.click(screen.getByRole('button', { name: 'Get the question' }));
    expect(await screen.findByText('What is a stack?')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ section: 1, board: 'cbse', marks: 2, level: 'difficult', subject_id: 's1',
      unit_id: null, topic_id: 't1', question: null, language: 'en' });
    expect(screen.getByTestId('where').textContent).toContain('task=k1');
    expect(screen.queryByText('Model answer')).not.toBeInTheDocument(); // only after an attempt
  }, 15_000);

  it('takes other marks for any board and saves a length of your own', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('radio', { name: 'Another board' }));
    await user.type(screen.getByLabelText('Other marks (1 to 30)'), '8');
    expect(await screen.findByText('About 200 to 300 words.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Change length' }));
    await user.clear(screen.getByLabelText('Words from'));
    await user.type(screen.getByLabelText('Words from'), '150');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ board: 'other', marks: 8, words_from: 150, words_to: 300 }));
    await user.type(screen.getByLabelText('Other marks (1 to 30)'), '8');
    expect(screen.getByText('Type a whole number from 1 to 30.')).toBeInTheDocument();
  }, 15_000);

  it('marks the answer with your own words, what is missing and the cited model answer', async () => {
    const user = userEvent.setup();
    let done = false;
    reply = (p, m) => {
      if (p.endsWith('/attempts') && m === 'POST') { done = true; return { status: 201, body: { task: opened, attempts: [marked] } }; }
      return p.endsWith('/coach/tasks/k1') ? { body: done ? { task: opened, attempts: [marked] } : { task, attempts: [] } } : undefined;
    };
    mount('/practice?tab=coach&task=k1');
    const box = await screen.findByLabelText('Your answer');
    expect(screen.getByRole('button', { name: 'Hand in' })).toBeDisabled();
    await user.type(box, answer);
    expect(screen.getByText(/^11 words\. Guide: 30 to 50\./)).toBeInTheDocument();
    expect(readDraft('k1')).toBe(answer);
    await user.click(screen.getByRole('button', { name: 'Hand in' }));
    expect((await screen.findAllByText('1 of 2 marks'))[0]).toBeInTheDocument();
    expect(screen.getByText('In your answer: “the last item that was put in”')).toBeInTheDocument();
    expect(screen.getByText('Add: Name push and pop.')).toBeInTheDocument();
    expect(screen.getByText('19 words short of the guide (30 to 50).')).toBeInTheDocument();
    expect(screen.getByText(/Marks are a guide/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByText(/A stack is last in, first out/)).toBeInTheDocument();
    expect(within(screen.getByText('Where the points come from').parentElement!).getByRole('button', { name: /DS notes · page 12/ })).toBeInTheDocument();
    expect(readDraft('k1')).toBe('');
  }, 15_000);

  it('keeps the answer when the AI is busy and can mark it again', async () => {
    const user = userEvent.setup();
    let now: object = { task: opened, attempts: [waiting] };
    reply = (p, m) => {
      if (p.endsWith('/coach/attempts/a1/mark') && m === 'POST') now = { task: opened, attempts: [marked] };
      return p.includes('/coach/tasks/k1') || p.endsWith('/mark') ? { body: now } : undefined;
    };
    mount('/practice?tab=coach&task=k1');
    expect(await screen.findByText('Your answer is saved. It is not marked yet.')).toBeInTheDocument();
    expect(screen.getByText('The AI is busy. Try again in a minute.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark again' }));
    expect((await screen.findAllByText('1 of 2 marks'))[0]).toBeInTheDocument();
  });

  it('does not lose the text when handing in fails, and stops answers over the cap', async () => {
    const user = userEvent.setup();
    reply = (p, m) => (p.endsWith('/attempts') && m === 'POST' ? { status: 503, body: { error: { code: 'X', message: 'Server away.' } } }
      : p.endsWith('/coach/tasks/k1') ? { body: { task, attempts: [] } } : undefined);
    keepDraft('k1', answer);
    mount('/practice?tab=coach&task=k1');
    const box = await screen.findByLabelText('Your answer');
    expect(box).toHaveValue(answer); // the draft from before a reload
    await user.click(screen.getByRole('button', { name: 'Hand in' }));
    expect(await screen.findByText(/Server away\. Your answer is still here\./)).toBeInTheDocument();
    expect(box).toHaveValue(answer);
    await user.click(box);
    await user.paste(' word'.repeat(70));
    expect(screen.getByText(/Cut 6 words: the most is 75\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hand in' })).toBeDisabled();
  });

  it('shows both sections and starts on section 1', async () => {
    mount();
    expect(await screen.findByRole('radio', { name: 'CBSE' })).toBeChecked();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
    await waitFor(() => expect(calls.some((c) => c.url.includes('/coach/tasks?') && c.url.includes('section=1'))).toBe(true));
  });

  it('section 2 writes the question from your notes and lists only those answers', async () => {
    const user = userEvent.setup();
    reply = (p, m) => (p.endsWith('/coach/tasks') && m === 'POST' ? { status: 201, body: { task, attempts: [] } }
      : p.endsWith('/coach/tasks/k1') ? { body: { task, attempts: [] } } : undefined);
    mount('/practice?tab=coach&section=2');
    await user.click(await screen.findByRole('radio', { name: '2 marks' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/coach/tasks?') && c.url.includes('section=2'))).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Get the question' }));
    expect(await screen.findByText('What is a stack?')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ section: 2, subject_id: 's1' });
  });

  it('counts words like the server and forgets drafts on sign-out', () => {
    expect(countWords('A stack is LIFO, always.')).toBe(5);
    expect(countWords('அடுக்கு என்பது ஒரு தரவு அமைப்பு')).toBe(5);
    expect(countWords(' - = \n')).toBe(0);
    keepDraft('k9', 'half an answer');
    forgetCache();
    expect(readDraft('k9')).toBe('');
  });
});
