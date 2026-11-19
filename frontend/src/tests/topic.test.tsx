import { render, screen, waitFor } from '@testing-library/react';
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
import { topicMarkdown } from '../features/subjects/TopicPage';
import type { TopicKnowledge } from '../types';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const me = {
  identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: { id: UID, email: 'a@example.com', full_name: 'Mitun S', avatar_url: null, ui_language: 'en', ai_language: 'en',
    onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'IT · Sem 3', level_name: 'UG', programme_name: 'B.Tech', department_name: 'IT', term: 3 },
};
const subject = (id: string, name: string, syllabus: unknown = null) => ({
  id, context_id: 'ctx', name, code: null, description: null, credits: null, color: null, position: 0, archived_at: null,
  created_at: '', syllabus,
});
const knowledge: TopicKnowledge = {
  topic: { id: 't2', title: 'Uninformed search', status: 'in_progress', is_subtopic: false },
  parent: null,
  subtopics: [{ id: 's1', title: 'BFS' }, { id: 's2', title: 'DFS' }],
  unit: { id: 'u2', number: 2, title: 'PROBLEM SOLVING & SEARCH TECHNIQUES', hours: 6, tools: ['Python'], topic_count: 3 },
  subject: { id: 'ai', name: 'Artificial Intelligence and Applications', code: '25ADC01' },
  syllabus: { version_id: 'v1', version_no: 1, is_active: true, regulation: null, course_code: '25ADC01' },
  sequence: { previous: null, next: { id: 't3', title: 'Game playing' }, position: 1,
    siblings: [{ id: 't2', title: 'Uninformed search' }, { id: 't3', title: 'Game playing' }] },
  key_terms: ['BFS', 'DFS', 'search', 'uninformed'],
  materials: [{ mapping_id: 'm2', material_id: 'mat2', title: 'Search slides', kind: 'pptx', status: 'verified', method: 'manual',
    confidence: 0.93, location_kind: 'slide', location_from: 4, location_to: 9, strength: 'teaches',
    reason: 'Slides 4–9 explain BFS and DFS step by step with a worked queue/stack trace.',
    evidence: [{ page: 5, score: 0.97, quote: 'BFS expands the shallowest node first using a FIFO queue.' }] },
    { mapping_id: 'm3', material_id: 'mat3', title: 'AI notes', kind: 'pdf', status: 'suggested', method: 'automatic',
    confidence: 0.81, location_kind: 'page', location_from: 12, location_to: 14, strength: 'covers_part',
    reason: 'Pages 12–14 cover uniform-cost search, one part of this topic.', evidence: [] }],
  outcomes: [{ code: 'CO2', description: 'Formulate problems as search problems', level: 'AP', because: ['search'] }],
  outcomes_basis: 'topic',
  practicals: [{ text: 'Implementation of BFS and DFS algorithms', because: ['BFS', 'DFS'] }],
  practicals_basis: 'topic',
  tools: ['PyTorch', 'Python'],
  books: [{ kind: 'textbook', text: 'Russell & Norvig, AIMA' }],
  web: [{ text: 'MIT OCW', url: 'https://ocw.mit.edu' }],
  gaps: [],
  ai_explanation: null,
};

let calls: { url: string; method: string; body?: unknown }[] = [];
let articleState: unknown = { status: 'none', language: 'en-IN' };
let building = new Set<string>();
const subjects = {
  context_id: 'ctx', regulation: null,
  subjects: [subject('ds', 'Data Structures'), subject('ai', 'Artificial Intelligence and Applications',
    { subject_id: 'ai', version_id: 'v1', version_no: 1, units: 5, topics: 33, completed: 0 }), subject('os', 'Operating Systems')],
};

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const p = url.split('?')[0];
    let out: unknown = [];
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/knowledge')) out = knowledge;
    // like the server: each difficulty level is its own article
    else if (p.endsWith('/article') && method === 'GET') {
      const lvl = new URL(url, 'http://x').searchParams.get('level') ?? 'moderate';
      out = building.has(lvl) ? { status: 'generating', language: 'en-IN', level: lvl } : articleState;
    } else if (p.endsWith('/article') && method === 'POST') {
      const lvl = (JSON.parse(String(init?.body ?? '{}')) as { level?: string }).level ?? 'moderate';
      building.add(lvl);
      out = { status: 'generating', language: 'en-IN', level: lvl };
    }
    else if (p.endsWith('/ask')) out = { answer: 'BFS uses a **queue**, so it reaches nodes level by level.', grounded: true, blocked: false,
      sources: [{ id: 'M1', kind: 'material', title: 'Search slides', page: 4, material_id: 'mat2', confirmed: true }] };
    else if (p.endsWith('/subjects')) out = subjects;
    else if (p.endsWith('/coverage')) out = { version_id: null, topics: [], summary: { topics: 0, covered: 0, missing: 0, pending_review: 0 } };
    else if (p.endsWith('/materials')) out = { items: [], overview: { total: 0, unmapped: 0, no_subject: 0, needs_review: 0, subjects: [] } };
    else if (p.endsWith('/progress')) out = { topic_id: 't2', status: 'completed' };
    else if (p.endsWith('/ai/translate')) out = { text: 'அறியப்படாத தேடல்.', source: 'en-IN', target: 'ta-IN', provider: 'sarvam' };
    else if (p.endsWith('/ai/speak')) return new Response(new Blob(['RIFFwav'], { type: 'audio/wav' }), { status: 200 });
    else if (p.endsWith('/ai/capabilities')) out = { capabilities: [
      { key: 'translation', provider: 'sarvam', model: 'sarvam-translate:v1', configured: true, used_for: 'Tamil/Telugu pages', note: null },
      { key: 'text_to_speech_en', provider: 'groq', model: 'canopylabs/orpheus-v1-english', configured: true, used_for: 'English voice',
        note: 'accept the model terms in the Groq console to enable' },
      { key: 'ocr_offline', provider: 'tesseract', model: 'eng+tam+tel', configured: true, used_for: 'offline OCR', note: null },
    ] };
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
  articleState = { status: 'none', language: 'en-IN' };
  building = new Set<string>();
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0,
  });
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('Topic knowledge page', () => {
  it('shows every link with its reason, materials at their slides, and the learning sequence', async () => {
    mount('/subjects/ai/topics/t2');
    expect(await screen.findByRole('heading', { level: 1, name: 'Uninformed search' })).toBeInTheDocument();
    expect(screen.getByText('Topic 1 of 3 in this unit')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Search slides' })).toHaveAttribute('href', '/materials?open=mat2&page=4');
    expect(screen.getByText('Teaches it')).toBeInTheDocument();
    expect(screen.getByText(/explain BFS and DFS step by step/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'slide 5' })).toHaveAttribute('href', '/materials?open=mat2&page=5');
    expect(screen.getByRole('link', { name: 'read the text' })).toHaveAttribute('href', '/materials?open=mat2&page=5&view=read');
    expect(screen.getByText('Covers part of it')).toBeInTheDocument();
    expect(screen.getByText('Suggested — confirm?')).toBeInTheDocument();
    expect(screen.getByText('1 suggestion(s) waiting for your OK')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByText('slide 4–9')).toBeInTheDocument();
    expect(screen.getByText('Implementation of BFS and DFS algorithms')).toBeInTheDocument();
    expect(screen.getByText('Linked because both mention: BFS, DFS')).toBeInTheDocument();
    expect(screen.getByText('Apply')).toBeInTheDocument(); // Bloom level in words, not "AP"
    for (const link of screen.getAllByRole('link', { name: /Game playing/ })) expect(link).toHaveAttribute('href', '/subjects/ai/topics/t3');
    // the article for the level being viewed starts by itself — no click needed
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/article'))).toBe(true));
    expect(screen.queryByText('No confirmed material for this topic yet.')).not.toBeInTheDocument();
  });

  it('updates my progress for the topic', async () => {
    mount('/subjects/ai/topics/t2');
    await userEvent.selectOptions(await screen.findByLabelText('My progress'), 'completed');
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ status: 'completed' }));
    expect(calls.find((c) => c.method === 'PUT')?.url).toContain('/syllabus/topics/t2/progress');
  });

  it('exports a readable Markdown copy', () => {
    const md = topicMarkdown(knowledge, i18n.t.bind(i18n) as never);
    expect(md).toContain('# Uninformed search');
    expect(md).toContain('- Search slides — slide 4–9 (Confirmed)');
    expect(md).toContain('- **CO2** (Apply): Formulate problems as search problems');
    expect(md).toContain('- [MIT OCW](https://ocw.mit.edu)');
    expect(md).toContain('1. **Uninformed search**');
  });
});

describe('Focus subject', () => {
  it('defaults to a subject with a syllabus (not simply the first) and is remembered across hubs', async () => {
    mount('/materials');
    await screen.findByLabelText('Subject for these files');
    // The upload panel is re-created once the focus subject is known, so look it up again each time.
    await waitFor(() => expect(screen.getByLabelText('Subject for these files')).toHaveValue('ai'));
    await userEvent.click(screen.getByRole('tab', { name: 'By unit & topic' }));
    const picker = await screen.findByLabelText('Subject');
    expect(picker).toHaveValue('ai');
    await userEvent.selectOptions(picker, 'os');
    expect(window.localStorage.getItem('nexora.focusSubject.ctx')).toBe('os');
  });
});

describe('Language tools and AI services', () => {
  it('shows the topic in Tamil and reads it aloud', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:audio-1'), revokeObjectURL: vi.fn() }));
    mount('/subjects/ai/topics/t2');
    await userEvent.selectOptions((await screen.findAllByLabelText('Language'))[0], 'ta-IN');
    await userEvent.click(screen.getByRole('button', { name: 'Show in தமிழ்' }));
    expect(await screen.findByText('அறியப்படாத தேடல்.')).toBeInTheDocument();
    const sent = calls.find((c) => c.url.endsWith('/ai/translate'))!.body as { text: string; target: string };
    expect(sent.target).toBe('ta-IN');
    expect(sent.text).toContain('Uninformed search.');
    await userEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    await waitFor(() => expect(document.querySelector('audio')?.getAttribute('src')).toBe('blob:audio-1'));
    // The Tamil text (already translated) is what gets spoken — no second translation call.
    expect(calls.filter((c) => c.url.endsWith('/ai/translate'))).toHaveLength(1);
    expect(calls.find((c) => c.url.endsWith('/ai/speak'))!.body).toEqual({ text: 'அறியப்படாத தேடல்.', language: 'ta-IN' });
  });

  it('lists AI capabilities with plain status and what still needs setting up', async () => {
    mount('/settings/ai');
    expect(await screen.findByText('Translation')).toBeInTheDocument();
    expect(screen.getAllByText('Ready')).toHaveLength(2);
    expect(screen.getByText('accept the model terms in the Groq console to enable')).toBeInTheDocument();
    expect(screen.getByText('Tesseract (offline)')).toBeInTheDocument();
  });
});

describe('Topic article (core knowledge)', () => {
  const ready = {
    status: 'ready', language: 'en-IN', stale: false, generated_at: '2026-11-17T08:00:00Z',
    models: { writer: 'gemini', model: 'gemini-3.8-flash', level_check: { label: 'moderate', wanted: 'moderate', rewritten: false } },
    sources: [
      { id: 'M1', kind: 'material', title: 'Search slides', excerpt: 'BFS uses a queue', material_id: 'mat2', page: 4, method: 'slide', confirmed: true, linked: true },
      { id: 'W1', kind: 'wikipedia', title: 'Breadth-first search', excerpt: 'In computer science…', url: 'https://en.wikipedia.org/wiki/Breadth-first_search', license: 'CC BY-SA 4.0' },
    ],
    content: {
      summary: 'Uninformed search explores without heuristics.',
      sections: [{ key: 'overview', title: 'Overview', markdown: 'It explores **systematically**.\n\n- complete\n- simple', sources: ['M1', 'W1'] },
        { key: 'history', title: 'History', markdown: 'Early AI research.', sources: [] }],
      parts: [{ title: 'BFS', markdown: 'Uses a FIFO queue.', sources: ['W1'] }, { title: 'DFS', markdown: 'Uses a stack.', sources: [] }],
      key_terms: [{ term: 'Frontier', definition: 'Nodes waiting to be expanded', sources: [] }],
      worked_example: null, misconceptions: [{ mistake: 'BFS is always cheapest', correction: 'Only with equal step costs' }],
      applications: ['Route finding'], check_questions: [{ question: 'Which structure does BFS use?', answer: 'A queue' }],
      from_your_materials: [{ source: 'M1', takeaway: 'Slide 4 compares BFS and DFS.' }], missing_subtopics: ['Uniform Cost Search'],
    },
  };

  it('builds the level being viewed by itself and shows progress while it is written', async () => {
    mount('/subjects/ai/topics/t2');
    expect(await screen.findByText(/Reading your materials and open sources/)).toBeInTheDocument();
    expect(screen.getByText(/about 20–30 seconds/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/article'))?.body).toEqual({ language: 'en-IN', level: 'moderate', refresh: false });
  });

  it('shows sections, parts, citations to material slides and Wikipedia, and labels uncited parts', async () => {
    articleState = ready;
    mount('/subjects/ai/topics/t2');
    expect(await screen.findByText('Uninformed search explores without heuristics.')).toBeInTheDocument();
    expect(screen.getByText('systematically').tagName).toBe('STRONG');
    expect(screen.getByText(/Nexora’s level model reads it as Moderate/)).toBeInTheDocument();
    const slide = screen.getAllByRole('link', { name: /M1 · Search slides · slide 4/ })[0];
    expect(slide).toHaveAttribute('href', '/materials?open=mat2&page=4');  // opens at the cited slide
    expect(screen.getAllByRole('link', { name: /W1 · Breadth-first search/ })[0]).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Breadth-first_search');
    expect(screen.getAllByText('General knowledge').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'The topic in parts' })).toBeInTheDocument();
    expect(screen.getByText(/Not covered in the parts yet: Uniform Cost Search/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    expect(screen.getByText('A queue')).toBeInTheDocument();
    expect(screen.getByText(/Based on 1 page\(s\) of your materials and 1 open-source passage/)).toBeInTheDocument();
  });

  it('answers a question about the topic from the materials, with the pages used', async () => {
    mount('/subjects/ai/topics/t2');
    await userEvent.type(await screen.findByLabelText('Ask about this topic'), 'Why does BFS find shortest paths?');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('From your materials / the article')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Search slides · 4' })).toHaveAttribute('href', '/materials?open=mat2&page=4');  // opens at the cited slide
    expect(calls.find((c) => c.url.endsWith('/ask'))?.body).toEqual({ question: 'Why does BFS find shortest paths?', language: 'en-IN', level: 'moderate' });
  });

  it('has four difficulty levels; Advanced builds its own article and the tutor answers at that level', async () => {
    mount('/subjects/ai/topics/t2');
    const levels = await screen.findAllByRole('radio');
    expect(levels.map((r) => r.querySelector('span')?.textContent)).toEqual(['Easy', 'Moderate', 'Difficult', 'Advanced']);
    expect(screen.getByRole('radio', { name: /Moderate/ })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'GET' && c.url.includes('/article?language=en-IN&level=advanced'))).toBe(true));
    // switching level builds that level's own article by itself
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/article')).map((c) => c.body))
      .toContainEqual({ language: 'en-IN', level: 'advanced', refresh: false }));
    await userEvent.type(screen.getByLabelText('Ask about this topic'), 'Prove BFS finds shortest paths');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/ask'))?.body).toMatchObject({ level: 'advanced' }));
  });
});
