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
  profile: { id: UID, email: 'a@example.com', full_name: 'Mitun S', avatar_url: null, ui_language: 'en', ai_language: 'en',
    onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'CSE · Sem 5', level_name: 'UG', programme_name: 'B.E.', department_name: 'CSE', term: 5 },
};
const subjects = { context_id: 'ctx', regulation: 'R2021', subjects: [{ id: 's1', context_id: 'ctx', name: 'Artificial Intelligence',
  code: 'CS3491', description: null, credits: null, color: null, position: 0, archived_at: null, created_at: '', syllabus: { version_id: 'v1' } }] };
const topic = (id: string, title: string) => ({ id, title, position: 0, status: 'not_started', subtopics: [] });
const detail = { subject: subjects.subjects[0], versions: [], syllabus: { version: { id: 'v1', version_no: 1, is_active: true }, outcomes: [],
  topic_count: 3, completed_count: 0, units: [
    { id: 'u1', number: 1, title: 'Intelligent agents', hours: null, position: 0, completed: 0, topics: [topic('t1', 'Agents'), topic('t2', 'Uninformed search')] },
    { id: 'u2', number: 2, title: 'Logic', hours: null, position: 1, completed: 0, topics: [topic('t3', 'Propositional logic')] }] } };
const article = { status: 'ready', language: 'en-IN', stale: false, generated_at: '2026-11-17T08:00:00Z', models: {},
  sources: [{ id: 'W1', kind: 'wikipedia', title: 'Breadth-first search', excerpt: 'In computer science…', url: 'https://en.wikipedia.org/wiki/Breadth-first_search', license: 'CC BY-SA 4.0' }],
  content: { summary: 'Uninformed search explores without heuristics [W1].', sections: [], parts: [], key_terms: [], worked_example: null,
    misconceptions: [], applications: [], check_questions: [], from_your_materials: [], missing_subtopics: [] } };
const base = { context_id: 'ctx', subject_id: 's1', topic_id: null, format: null, language: 'en', pinned: false,
  created_at: '2026-11-28T08:00:00Z', updated_at: '2026-11-28T08:00:00Z' };
const aiNote = { ...base, id: 'n1', title: 'Agents — Revision notes', kind: 'ai', format: 'revision',
  body: '- An agent perceives and acts [S1].',
  sources: [{ ref: 'S1', material_id: 'm1', title: 'Introduction to AI', kind: 'pptx', page_from: 4, page_to: 4,
    snippet: 'An agent…', cited: true }] };
let calls: { url: string; method: string; body: unknown }[] = [];

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    const p = url.split('?')[0];
    let out: unknown = [];
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/subjects')) out = subjects;
    else if (p.endsWith('/subjects/s1')) out = detail;
    else if (p.endsWith('/article') && method === 'GET') out = article;
    else if (p.endsWith('/notes') && method === 'GET' && url.includes('q=')) out = { notes: [{ ...aiNote, snippet: 'An agent perceives…', body: undefined, sources: undefined, match: 'meaning' }] };
    else if (p.endsWith('/notes') && method === 'GET') out = { notes: [{ ...aiNote, snippet: 'An agent perceives…', body: undefined, sources: undefined },
      { ...base, id: 'n4', subject_id: null, title: 'Loose thoughts', kind: 'quick', snippet: 'Ask about agents.' }] };
    else if (p.endsWith('/notes') && method === 'POST') out = { note: { ...base, id: 'n2', kind: body.kind, title: body.title, body: '', sources: [] } };
    else if (p.endsWith('/notes/n1') && method === 'GET') out = { note: aiNote };
    else if (p.endsWith('/notes/n2') && method === 'GET') out = { note: { ...base, id: 'n2', kind: 'quick', title: 'Quick note', body: '', sources: [] } };
    else if (p.endsWith('/notes/n1') && method === 'PATCH') out = { note: { ...aiNote, ...body } };
    else if (p.endsWith('/notes/n1/versions')) out = { versions: [{ id: 'v1', note_id: 'n1', title: 'Agents', body: 'old text', created_at: '2026-11-27T08:00:00Z' }] };
    else if (p.endsWith('/restore')) out = { note: { ...aiNote, body: 'old text' } };
    else if (p.endsWith('/notes/generate')) out = { note: { ...aiNote, id: 'n1' }, grounding: 'materials' };
    else if (p.includes('/materials')) out = { items: [], overview: { total: 0, unmapped: 0, subjects: [] } };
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
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('Notes studio', () => {
  it('lists notes, opens one with clickable citations and its sources', async () => {
    mount('/notes?section=2&note=n1');
    expect(await screen.findByRole('button', { name: /Agents — Revision notes/ })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Introduction to AI · slide 4' })).toHaveTextContent('1');
    expect(screen.getByText('Sources')).toBeInTheDocument();
    expect(screen.getAllByText('AI note').length).toBeGreaterThan(0);
  });

  it('searches by words and meaning, and marks notes found by meaning', async () => {
    mount('/notes?section=2');
    expect(await screen.findByRole('button', { name: /Agents — Revision notes/ })).toBeInTheDocument();
    expect(screen.queryByText('Similar meaning')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search notes'), 'intelligent machine');
    expect(await screen.findByText('Similar meaning')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/notes?') && c.url.includes('q=intelligent+machine'))).toBe(true);
  });

  it('makes a quick note in one click and opens it', async () => {
    mount('/notes?section=2');
    await userEvent.click(await screen.findByRole('button', { name: 'Quick note' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/notes'))?.body).toMatchObject({ kind: 'quick' }));
    expect(await screen.findByLabelText('Title')).toHaveValue('Quick note');
  });

  it('saves edits (Ctrl+S too) and brings back an earlier version', async () => {
    mount('/notes?section=2&note=n1');
    await userEvent.click(await screen.findByRole('tab', { name: 'Write' }));
    const box = screen.getByLabelText('Write');
    await userEvent.type(box, ' More.');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ body: '- An agent perceives and acts [S1]. More.' }));
    await userEvent.click(screen.getByRole('button', { name: 'Versions' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/notes/n1/versions/v1/restore'))).toBe(true));
  });

  it('a saved note opens a new one without asking; unsaved changes are asked about before any note is made', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    mount('/notes?section=2&note=n1');
    await userEvent.click(await screen.findByRole('tab', { name: 'Write' }));
    await userEvent.type(screen.getByLabelText('Write'), ' More.');
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'New note' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/notes'))).toHaveLength(1));
    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/notes/n2'))).toBe(true));
    await userEvent.type(await screen.findByLabelText('Write'), 'draft');
    await userEvent.click(screen.getByRole('button', { name: 'New note' }));
    expect(confirm).toHaveBeenCalledTimes(1);  // asked, and "Cancel" made no note
    expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/notes'))).toHaveLength(1);
    confirm.mockRestore();
  });

  it('inserts a starter diagram after the text, on its own lines', async () => {
    mount('/notes?section=2&note=n1');
    await userEvent.click(await screen.findByRole('tab', { name: 'Write' }));
    const box = screen.getByLabelText('Write') as HTMLTextAreaElement;
    box.setSelectionRange(box.value.length, box.value.length);
    await userEvent.click(screen.getByRole('button', { name: 'Insert diagram' }));
    expect(box.value).toBe('- An agent perceives and acts [S1].\n\n```mermaid\nflowchart TD\n  A["Start"] --> B{"Question?"}\n'
      + '  B -- "Yes" --> C["Do this"]\n  B -- "No" --> D["Do that"]\n```\n');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('shows both sections and starts on section 1: every syllabus topic with its article', async () => {
    mount('/notes?topic=t2');
    expect(await screen.findByText(/Uninformed search explores without heuristics/)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
    const topics = screen.getByRole('navigation', { name: 'Topics' });
    expect(within(topics).getAllByRole('button').map((b) => b.textContent)).toEqual(['Agents', 'Uninformed search', 'Propositional logic']);
    expect(within(topics).getByRole('button', { name: 'Uninformed search' })).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByRole('button', { name: /Revision notes/ })).toBeNull(); // your own notes are in section 2
    await userEvent.click(within(topics).getByRole('button', { name: 'Agents' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/syllabus/topics/t1/article?'))).toBe(true));
  });

  it('section 2 shows your own notes by topic, even before any file is added', async () => {
    mount('/notes?section=2');
    expect(await screen.findByRole('button', { name: /Revision notes/ })).toBeInTheDocument();
    // a note in no subject (a quick note, a saved answer) is listed too, and says so
    expect(calls.find((c) => c.url.includes('/notes?'))!.url).toMatch(/subject_id=s1.*unfiled=true|unfiled=true.*subject_id=s1/);
    expect(within(screen.getByRole('button', { name: /Loose thoughts/ })).getByText('No subject')).toBeInTheDocument();
    expect(screen.queryByText('Add teacher notes or your own files to ask doubts here')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Show notes of a topic'), 't2');
    await waitFor(() => expect(calls.some((c) => c.url.includes('/notes?') && c.url.includes('topic_id=t2') && c.url.includes('subject_id=s1'))).toBe(true));
  });

  it('makes AI notes in the chosen format and language from a subject', async () => {
    mount('/notes?section=2&subject=s1');
    await userEvent.click(await screen.findByRole('button', { name: 'AI notes' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText('Format'), 'glossary');
    await userEvent.selectOptions(within(dialog).getByLabelText('Language'), 'ta');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Make notes' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/notes/generate'))?.body).toEqual(
      { subject_id: 's1', topic_id: null, format: 'glossary', language: 'ta' }));
  });
});
