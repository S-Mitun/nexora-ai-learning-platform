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
    confidence: null, location_kind: 'slide', location_from: 4, location_to: 9 }],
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
    else if (p.endsWith('/subjects')) out = subjects;
    else if (p.endsWith('/coverage')) out = { version_id: null, topics: [], summary: { topics: 0, covered: 0, missing: 0, pending_review: 0 } };
    else if (p.endsWith('/materials')) out = { items: [], overview: { total: 0, unmapped: 0, no_subject: 0, needs_review: 0, subjects: [] } };
    else if (p.endsWith('/progress')) out = { topic_id: 't2', status: 'completed' };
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
    expect(screen.getByRole('link', { name: 'Search slides' })).toHaveAttribute('href', '/materials?open=mat2');
    expect(screen.getByText('slide 4–9')).toBeInTheDocument();
    expect(screen.getByText('Implementation of BFS and DFS algorithms')).toBeInTheDocument();
    expect(screen.getByText('Linked because both mention: BFS, DFS')).toBeInTheDocument();
    expect(screen.getByText('Apply')).toBeInTheDocument(); // Bloom level in words, not "AP"
    for (const link of screen.getAllByRole('link', { name: /Game playing/ })) expect(link).toHaveAttribute('href', '/subjects/ai/topics/t3');
    expect(screen.getByText(/Arrives with the AI Study Assistant \(13R\)/)).toBeInTheDocument();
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
