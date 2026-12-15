import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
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
import { keys } from '../features/academics/hooks';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const me = {
  identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: { id: UID, email: 'a@example.com', full_name: 'Mitun S', avatar_url: null, ui_language: 'en', ai_language: 'en',
    ai_level: 'exam', ai_mode: 'notes', onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'CSE · Sem 5', level_name: 'UG', programme_name: 'B.E.', department_name: 'CSE', term: 5 },
};
const subjects = { context_id: 'ctx', regulation: 'R2021', subjects: [{ id: 's1', context_id: 'ctx', name: 'Artificial Intelligence',
  code: 'CS3491', description: null, credits: null, color: null, position: 0, archived_at: null, created_at: '', syllabus: { version_id: 'v1' } }] };
const chat = { id: 'c1', context_id: 'ctx', title: 'What is the Turing test?', mode: 'notes', level: 'exam', language: 'en',
  subject_id: null, topic_id: null, material_ids: [], created_at: '2026-11-27T10:00:00Z', updated_at: '2026-11-27T10:00:00Z' };
const source = { ref: 'S1', material_id: 'm1', title: 'Introduction to AI', kind: 'pptx', page_from: 11, page_to: 12,
  snippet: 'Acting Humanly — also called the Turing Test approach.', cited: true };
let messages: unknown[] = [];
let chats: unknown[] = [];
let calls: { url: string; method: string; body: unknown }[] = [];
let stream = '';
let stocked = 1;  // materials the AI subject has (the materials overview)
let hang = false;  // the answer stream stays open (to read the step shown while it works)

const sse = (...events: [string, unknown][]) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    const p = url.split('?')[0];
    if (p.endsWith('/ask')) {
      const body = hang ? new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(stream)); } }) : stream;
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    let out: unknown = [];
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/subjects')) out = subjects;
    else if (p.endsWith('/assistant/chats') && method === 'GET') out = { chats };
    else if (p.endsWith('/assistant/chats') && method === 'POST') { const made = { ...chat, ...body }; chats = [made]; out = { chat: made }; }
    else if (p.endsWith('/assistant/chats/c1') && method === 'GET') out = { chat: (chats as typeof chat[]).find((c) => c.id === 'c1') ?? chat, messages };
    else if (p.endsWith('/assistant/chats/c1') && method === 'PATCH') out = { chat: { ...chat, ...body } };
    else if (p.endsWith('/assistant/chats/c1') && method === 'DELETE') { chats = []; return new Response(null, { status: 204 }); }
    else if (p.endsWith('/notes/from-answer')) out = { note: { id: 'n9' } };
    else if (p.endsWith('/materials/overview')) out = { total: stocked, unmapped: 0, no_subject: 0, needs_review: 0,
      subjects: [{ subject_id: subjects.subjects[0].id, name: subjects.subjects[0].name, materials: stocked, unmapped: 0 }] };
    else if (p.includes('/materials')) out = { items: [{ id: 'm1', title: 'Introduction to AI' }], overview: { total: 1, unmapped: 0, subjects: [] } };
    return new Response(JSON.stringify(out), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter>
    </AppProviders>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  stocked = 1;
  hang = false;
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  messages = [];
  chats = [];
  stream = '';
});

describe('AI Study Assistant', () => {
  it('starts a chat with your AI preferences, streams the answer and shows where it came from', async () => {
    stream = sse(['status', { step: 'searching' }], ['sources', { sources: [{ ...source, cited: false }], evidence: 'strong' }],
      ['delta', { text: 'The Turing test checks' }], ['delta', { text: ' behaviour [S1].' }], ['done', { message: { id: 'a1' } }]);
    mount('/assistant?section=2');
    expect(await screen.findByText('Ask about your materials')).toBeInTheDocument();
    messages = [
      { id: 'q1', role: 'user', content: 'What is the Turing test?', grounding: null, evidence: null, scope: null, question: null, sources: [], created_at: '' },
      { id: 'a1', role: 'assistant', content: 'The Turing test checks whether a machine can pass as human [S1].', grounding: 'materials',
        evidence: 'strong', scope: 'library', question: 'What is the Turing test?', sources: [source], created_at: '' },
    ];
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'What is the Turing test?{Enter}');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/assistant/chats/c1/ask'))).toBe(true));
    const created = calls.find((c) => c.method === 'POST' && c.url.endsWith('/assistant/chats'));
    expect(created?.body).toMatchObject({ level: 'exam', mode: 'notes', language: 'en', subject_id: 's1' });
    expect(calls.find((c) => c.url.endsWith('/ask'))?.body).toEqual({ question: 'What is the Turing test?', replace: false });
    expect(await screen.findByText('From your materials')).toBeInTheDocument();
    // the citation chip names the file and slides; the [S1] in the text is a clickable marker too
    expect(screen.getAllByRole('button', { name: /Introduction to AI · slides 11-12/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Open at this page: Introduction to AI · slides 11-12' })).toHaveTextContent('1');
    // source cards sit above the answer on every screen size
    const strip = screen.getByRole('heading', { name: 'Sources' }).parentElement as HTMLElement;
    expect(within(strip).getByText('Acting Humanly — also called the Turing Test approach.')).toBeInTheDocument();
  });

  it('labels answers that were not found or came from general knowledge', async () => {
    chats = [chat];
    messages = [
      { id: 'a1', role: 'assistant', content: 'I couldn’t find this in your materials.', grounding: 'none', evidence: 'none', scope: 'library',
        question: 'x', sources: [], created_at: '' },
      { id: 'a2', role: 'assistant', content: '### Beyond your materials\nPhotosynthesis makes sugar.', grounding: 'general', evidence: 'none',
        scope: 'library', question: 'y', sources: [], created_at: '' },
    ];
    mount('/assistant?section=2&chat=c1');
    expect(await screen.findByText('Not found in your materials')).toBeInTheDocument();
    expect(screen.getByText('World knowledge (not from your materials)')).toBeInTheDocument();
  });

  it('opens focused on a topic when coming from a topic page', async () => {
    stream = sse(['done', { message: { id: 'a1' } }]);
    mount('/assistant?subject=s1&topic=t1');
    expect(await screen.findByText('Ask about your syllabus')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'Explain agents{Enter}');
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/assistant/chats'))?.body)
      .toMatchObject({ subject_id: 's1', topic_id: 't1', mode: 'syllabus' }));
  });

  it('shows both sections and starts on section 1, answering from the syllabus sources', async () => {
    stream = sse(['done', { message: { id: 'a1' } }]);
    mount('/assistant');
    expect(await screen.findByText('Ask about your syllabus')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Syllabus first, then world knowledge')).toBeInTheDocument(); // the next answer's mode
    expect(screen.queryByRole('combobox', { name: /^Answers/ })).toBeNull(); // the section is the mode
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'What is an agent?{Enter}');
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/assistant/chats'))?.body)
      .toMatchObject({ mode: 'syllabus', subject_id: 's1' }));
  });

  it('says what each section searches while it answers', async () => {
    hang = true;
    stream = sse(['status', { step: 'searching' }]);
    const first = mount('/assistant');
    await screen.findByText('Ask about your syllabus');
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'What is an agent?{Enter}');
    expect(await screen.findByText('Searching the syllabus sources…')).toBeInTheDocument();
    expect(screen.queryByText('Searching your materials…')).toBeNull(); // Section 1 never searches your files
    first.unmount();
    mount('/assistant?section=2');
    await screen.findByText('Ask about your materials');
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'Why does my agent fail?{Enter}');
    expect(await screen.findByText('Searching your materials…')).toBeInTheDocument();
  });

  it('section 2 answers a doubt from your notes, opened on a topic from another hub', async () => {
    stream = sse(['done', { message: { id: 'a1' } }]);
    mount('/assistant?subject=s1&topic=t1&section=2');
    expect(await screen.findByText('Ask about your materials')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Your notes only')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'Why does the agent fail here?{Enter}');
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/assistant/chats'))?.body)
      .toMatchObject({ subject_id: 's1', topic_id: 't1', mode: 'notes' }));
  });

  it('a chat opened in the other section says where it lives and opens there on a click', async () => {
    chats = [chat];
    mount('/assistant?chat=c1');
    expect(await screen.findByText('This chat is in Doubts from your notes.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open it in Doubts from your notes' })).toHaveAttribute('href', '/assistant?chat=c1&section=2');
    expect(screen.queryByText('What is the Turing test?', { selector: 'p' })).toBeNull();
  });

  it('renames and deletes chats', async () => {
    chats = [chat];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mount('/assistant?section=2&chat=c1');
    await userEvent.click(await screen.findByRole('button', { name: 'Rename: What is the Turing test?' }));
    const input = screen.getByLabelText('Rename');
    await userEvent.clear(input);
    await userEvent.type(input, 'Turing test revision{Enter}');
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ title: 'Turing test revision' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete: What is the Turing test?' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/assistant/chats/c1'))).toBe(true));
  });

  it('explains the daily limit in plain words', async () => {
    mount('/assistant?section=2');
    await screen.findByText('Ask about your materials');
    vi.mocked(fetch).mockImplementation(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/ask')) {
        return new Response(JSON.stringify({ error: { code: 'DAILY_LIMIT', message: 'You have asked 150 questions today.' } }), { status: 429 });
      }
      if (u.endsWith('/assistant/chats') && init?.method === 'POST') return new Response(JSON.stringify({ chat }), { status: 201 });
      return new Response(JSON.stringify(u.includes('/assistant/chats/c1') ? { chat, messages: [] } : { chats: [chat] }), { status: 200 });
    });
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'one more question{Enter}');
    expect(await screen.findByText('You have asked 150 questions today.')).toBeInTheDocument();
  });
});

describe('AI Study Assistant — review fixes', () => {
  it('keeps the focus you chose for a new chat when your profile is fetched again', async () => {
    const client = createQueryClient();
    mount('/assistant');
    cleanup();
    render(
      <AppProviders client={client}>
        <MemoryRouter initialEntries={['/assistant']} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter>
      </AppProviders>,
    );
    await screen.findByText('Ask about your syllabus');
    await userEvent.click(screen.getByRole('button', { name: 'Change focus' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^Explanation/ }), 'simple');
    const before = calls.filter((c) => c.url.endsWith('/users/me')).length;
    await act(async () => { await client.invalidateQueries({ queryKey: keys.me }); });
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/users/me')).length).toBeGreaterThan(before));
    expect(screen.getByRole('combobox', { name: /^Explanation/ })).toHaveValue('simple');
  });

  it('keeps your question when the chat could not start', async () => {
    mount('/assistant');
    await screen.findByText('Ask about your syllabus');
    vi.mocked(fetch).mockImplementation(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/assistant/chats') && init?.method === 'POST') {
        return new Response(JSON.stringify({ error: { code: 'NO_ACTIVE_CONTEXT', message: 'Choose your class or course first.' } }), { status: 409 });
      }
      return new Response(JSON.stringify(u.endsWith('/users/me') ? me : { chats: [] }), { status: 200 });
    });
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'What is an agent?{Enter}');
    expect(await screen.findByText('The chat could not start')).toBeInTheDocument();
    expect(screen.getByLabelText('Ask a question…')).toHaveValue('What is an agent?');
  });

  it('shows a busy answer once (the saved message), not twice', async () => {
    chats = [chat];
    stream = sse(['status', { step: 'writing' }],
      ['error', { code: 'ASSISTANT_BUSY', message: 'The assistant is busy right now.', message_row: { id: 'e1' } }]);
    mount('/assistant?section=2&chat=c1');
    await screen.findByText('Ask about your materials');
    messages = [
      { id: 'q1', role: 'user', content: 'What is an agent?', grounding: null, evidence: null, scope: null, question: null, sources: [], created_at: '' },
      { id: 'e1', role: 'assistant', content: 'The assistant is busy right now.', grounding: 'error', evidence: null, scope: null,
        question: null, sources: [], created_at: '' },
    ];
    await userEvent.type(screen.getByLabelText('Ask a question…'), 'What is an agent?{Enter}');
    await waitFor(() => expect(screen.getAllByText('The assistant is busy right now.')).toHaveLength(1));
    expect(screen.getByText('Not answered')).toBeInTheDocument();
  });
});

describe('AI Study Assistant — open references (13R-K)', () => {
  it('shows an open reference as Wikipedia, opens it in a new tab, and labels it a syllabus source', async () => {
    chats = [{ ...chat, mode: 'syllabus' }];
    const wiki = { ref: 'S1', kind: 'open', material_id: null, title: 'Photosynthesis', url: 'https://en.wikipedia.org/wiki/Photosynthesis',
      license: 'CC BY-SA 4.0', source: 'wikipedia', page_from: null, page_to: null, snippet: 'Light into chemical energy.', cited: true };
    messages = [{ id: 'a1', role: 'assistant', content: 'Plants turn light into chemical energy [S1].', grounding: 'general',
      evidence: 'none', scope: 'library', question: 'x', sources: [wiki], created_at: '' }];
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    mount('/assistant?chat=c1');
    expect(await screen.findByText('From the syllabus sources')).toBeInTheDocument();
    const chip = screen.getAllByRole('button', { name: /Photosynthesis · Wikipedia/ })[0];
    await userEvent.click(chip);
    expect(open).toHaveBeenCalledWith('https://en.wikipedia.org/wiki/Photosynthesis', '_blank', 'noopener,noreferrer');
  });
});

describe('AI Study Assistant — every answer says what it was asked with', () => {
  it('names what was searched, whether it widened, the mode, language and level', async () => {
    chats = [{ ...chat, subject_id: 's1' }];
    const asked = (scope: string, extra = {}) => ({ mode: 'grounded', level: 'exam', language: 'ta', subject_id: 's1',
      topic_id: null, material_ids: [], scope, tried: [scope], widened: false, ...extra });
    messages = [
      { id: 'a1', role: 'assistant', content: 'One [S1].', grounding: 'materials', evidence: 'strong', scope: 'library',
        question: 'x', sources: [source], created_at: '', asked_with: asked('library') },
      { id: 'a2', role: 'assistant', content: 'Two [S1].', grounding: 'materials', evidence: 'strong', scope: 'subject',
        question: 'y', sources: [source], created_at: '', asked_with: asked('subject', { widened: true, tried: ['topic', 'subject'] }) },
    ];
    mount('/assistant?section=2&chat=c1');
    // 'grounded' is the old name of the notes mode: older answers keep it and are read the same way
    expect(await screen.findByText('Searched all your materials · Your notes only · தமிழ் · Exam-oriented')).toBeInTheDocument();
    expect(screen.getByText(/^Searched Artificial Intelligence \(searched more widely\)/)).toBeInTheDocument();
    expect(screen.getByText('Next answer:')).toBeInTheDocument();
  });
});

describe('AI Study Assistant — save to notes (14R)', () => {
  it('saves an answer with its sources and offers to open the note', async () => {
    chats = [chat];
    messages = [{ id: 'a1', role: 'assistant', content: 'The Turing test [S1].', grounding: 'materials', evidence: 'strong',
      scope: 'library', question: 'x', sources: [source], created_at: '' }];
    mount('/assistant?section=2&chat=c1');
    await userEvent.click(await screen.findByRole('button', { name: /Save to notes/ }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/notes/from-answer'))?.body).toEqual({ message_id: 'a1' }));
    expect(await screen.findByRole('link', { name: 'Open note' })).toHaveAttribute('href', '/notes?section=2&note=n9');
  });
});

describe('AI Study Assistant — 14R review (search-chat experience)', () => {
  const answered = (extra: Record<string, unknown> = {}) => [
    { id: 'q1', role: 'user', content: 'What is the Turing test?', grounding: null, evidence: null, scope: null, question: null, sources: [], created_at: '' },
    { id: 'a1', role: 'assistant', content: 'The Turing test checks behaviour [S1].', grounding: 'materials', evidence: 'strong',
      scope: 'library', question: 'What is the Turing test?', sources: [source], created_at: '', ...extra },
  ];

  it('offers the next questions and asks one with a click', async () => {
    chats = [chat];
    messages = answered({ related: ['What is the Chinese room argument?', 'Who proposed the Turing test?'] });
    stream = sse(['done', { message: { id: 'a2' } }]);
    mount('/assistant?section=2&chat=c1');
    await userEvent.click(await screen.findByRole('button', { name: 'Who proposed the Turing test?' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/ask'))?.body)
      .toEqual({ question: 'Who proposed the Turing test?', replace: false }));
  });

  it('regenerates the last answer and edits the last question (both replace the last turn)', async () => {
    chats = [chat];
    messages = answered();
    stream = sse(['done', { message: { id: 'a2' } }]);
    mount('/assistant?section=2&chat=c1');
    await userEvent.click(await screen.findByRole('button', { name: /Regenerate/ }));
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/ask')).at(-1)?.body)
      .toEqual({ question: 'What is the Turing test?', replace: true }));
    await userEvent.click(await screen.findByRole('button', { name: 'Edit question' }));
    expect(screen.getByLabelText('Ask a question…')).toHaveValue('What is the Turing test?');
    expect(screen.getByText('Editing your last question.')).toBeInTheDocument();
    const box = screen.getByLabelText('Ask a question…');
    await userEvent.clear(box);
    await userEvent.type(box, 'What is the Turing test in simple words?{Enter}');
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/ask')).at(-1)?.body)
      .toEqual({ question: 'What is the Turing test in simple words?', replace: true }));
  });

  it('says when an answer is a saved one, and asks again on request', async () => {
    chats = [chat];
    messages = answered({ asked_with: { mode: 'grounded', level: 'exam', language: 'en', subject_id: null, topic_id: null,
      material_ids: [], scope: 'library', tried: [], widened: false, reused_at: '2026-12-10T10:00:00Z' } });
    mount('/assistant?section=2&chat=c1');
    expect(await screen.findByText(/Saved answer from .*: same question, same pages\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Regenerate' })).toBeNull(); // one button for it, not two
    await userEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/ask'))?.body).toEqual({ question: 'What is the Turing test?', replace: true }));
  });

  it('shows web pages as web sources with their site and a stopped answer as stopped', async () => {
    chats = [chat];
    const page = { ref: 'S2', kind: 'web', material_id: null, title: 'Turing test', url: 'https://plato.stanford.edu/entries/turing-test/',
      source: 'plato.stanford.edu', page_from: null, page_to: null, snippet: 'The test was introduced by Turing in 1950.', cited: true };
    messages = answered({ grounding: 'mixed', sources: [source, page], stopped: true });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    mount('/assistant?section=2&chat=c1');
    expect(await screen.findByText('Stopped (partial)')).toBeInTheDocument();
    expect(screen.getByText('Your materials + other sources')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: /Turing test · plato.stanford.edu/ })[0]);
    expect(open).toHaveBeenCalledWith('https://plato.stanford.edu/entries/turing-test/', '_blank', 'noopener,noreferrer');
  });

  it('asks a doubt your notes do not cover in Section 1 in one click', async () => {
    chats = [chat];
    messages = answered({ grounding: 'none', sources: [], content: 'I couldn’t find this in your materials.' });
    stream = sse(['done', { message: { id: 'a2' } }]);
    mount('/assistant?section=2&chat=c1');
    await userEvent.click(await screen.findByRole('button', { name: 'Answer from world knowledge' }));
    // Section 1, a new chat on the same subject and topic, and the question is sent at once
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/ask')).at(-1)?.body)
      .toEqual({ question: 'What is the Turing test?', replace: false }));
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/assistant/chats'))?.body)
      .toMatchObject({ mode: 'syllabus', subject_id: 's1', topic_id: null });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false); // the notes chat stays as it was
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.filter((c) => c.url.endsWith('/ask'))).toHaveLength(1); // sent once
  });

  it('labels a Section 1 answer by what it cites, and says when there is no source', async () => {
    const page = { ref: 'S1', kind: 'web', material_id: null, title: 'Turing test', url: 'https://plato.stanford.edu/x',
      source: 'plato.stanford.edu', page_from: null, page_to: null, snippet: 'The test.', cited: true };
    const wiki = { ...page, kind: 'open', url: 'https://en.wikipedia.org/wiki/Turing_test', source: 'wikipedia', license: 'CC BY-SA 4.0' };
    const reply = (id: string, sources: unknown[]) => ({ id, role: 'assistant', content: `Answer ${id}.`, grounding: 'general',
      evidence: 'none', scope: 'open', question: 'x', sources, created_at: '' });
    chats = [{ ...chat, mode: 'syllabus' }];
    messages = [reply('a1', []), reply('a2', [page]), reply('a3', [wiki])];
    mount('/assistant?chat=c1');
    expect(await screen.findByText('From the syllabus sources')).toBeInTheDocument(); // a3 cites Wikipedia
    expect(screen.getAllByText('From world knowledge')).toHaveLength(2); // a1 cites nothing, a2 only a web page
    expect(screen.getAllByText('No source: check this in your textbook.')).toHaveLength(1); // a1 only
    expect(screen.queryByText('Not in the syllabus sources')).toBeNull();
  });

  it('suggests starter questions for your subject in a new chat', async () => {
    stream = sse(['done', { message: { id: 'a1' } }]);
    mount('/assistant');
    await userEvent.click(await screen.findByRole('button', { name: 'Explain the main ideas of Artificial Intelligence simply' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/ask'))?.body)
      .toEqual({ question: 'Explain the main ideas of Artificial Intelligence simply', replace: false }));
  });

  it('in "From my materials only" offers no starter for a subject with nothing uploaded, and says why', async () => {
    stocked = 0;
    mount('/assistant?section=2');
    expect(await screen.findByText(/No files yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upload materials' })).toHaveAttribute('href', '/subjects?tab=files');
    expect(screen.queryByRole('button', { name: /Explain the main ideas/ })).toBeNull();
  });
});
