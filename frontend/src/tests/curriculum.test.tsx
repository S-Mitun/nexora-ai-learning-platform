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
  active_context: { id: 'ctx', title: 'B.Tech IT · Semester 4', level_name: 'Undergraduate', programme_name: 'B.E. / B.Tech',
    department_name: 'IT', term: 4 },
};
const subject = (id: string, name: string, extra = {}) => ({
  id, context_id: 'ctx', name, code: null, description: null, credits: null, color: null, position: 0, archived_at: null,
  created_at: '', ...extra,
});
const coverage = (id: string, name: string, extra = {}) => ({
  subject_id: id, name, code: null, version_id: null, version_no: null, regulation: null, course_code: null, units: 0, topics: 0,
  completed: 0, in_progress: 0, outcomes: 0, ...extra,
});

type Handler = (url: string, init?: RequestInit) => unknown;
let routes: Record<string, Handler>;
let calls: { url: string; method: string; body?: unknown }[];

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    calls.push({ url, method, body });
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ');
      return m === method && url.split('?')[0].endsWith(p);
    });
    const payload = key ? routes[key](url, init) : (url.endsWith('/users/me') ? me : []);
    return new Response(JSON.stringify(payload), { status: method === 'POST' ? 201 : 200 });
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
  routes = {};
});

describe('Subjects hub', () => {
  it('lists subjects with real syllabus coverage and flags missing syllabi', async () => {
    routes['GET /subjects'] = () => ({ context_id: 'ctx', regulation: 'R2021', subjects: [
      { ...subject('s1', 'Database Management Systems', { code: 'CS3492' }),
        syllabus: coverage('s1', 'DBMS', { version_id: 'v1', version_no: 2, units: 5, topics: 40, completed: 10, regulation: 'R2021' }) },
      { ...subject('s2', 'Java'), syllabus: coverage('s2', 'Java') },
    ] });
    mount('/subjects');
    expect(await screen.findByRole('link', { name: 'Database Management Systems' })).toBeInTheDocument();
    expect(screen.getByText('Syllabus v2')).toBeInTheDocument();
    expect(screen.getByText('5 units · 40 topics · R2021')).toBeInTheDocument();
    expect(screen.getByText('10 of 40 topics completed')).toBeInTheDocument();
    expect(screen.getByText('No syllabus yet')).toBeInTheDocument();
  });
});

describe('Subject workspace', () => {
  it('shows the syllabus tree and cycles topic status optimistically', async () => {
    let t1Status = 'not_started';
    routes['GET /subjects/s1'] = () => ({
      subject: subject('s1', 'Algorithms', { code: 'CS3401' }),
      versions: [{ id: 'v1', subject_id: 's1', version_no: 1, regulation: 'R2021', course_code: 'CS3401', course_title: 'ALGORITHMS',
        source: 'import', source_filename: null, is_active: true, created_at: '2026-11-16T10:00:00Z' }],
      syllabus: {
        version: { id: 'v1', subject_id: 's1', version_no: 1, regulation: 'R2021', course_code: 'CS3401', course_title: null,
          source: 'import', source_filename: null, is_active: true, created_at: '2026-11-16T10:00:00Z' },
        units: [{ id: 'u1', number: 1, title: 'INTRODUCTION', hours: 9, position: 1, completed: 0, topics: [
          { id: 't1', title: 'Asymptotic notations', position: 1, status: t1Status, subtopics: [] },
          { id: 't2', title: 'Searching', position: 2, status: 'not_started', subtopics: [{ id: 'st', title: 'binary search', position: 1 }] },
        ] }],
        outcomes: [{ id: 'o1', code: 'CO1', description: 'Analyse algorithms', position: 1 }],
        topic_count: 2, completed_count: 0,
      },
    });
    routes['PUT /progress'] = (_url, init) => {
      t1Status = JSON.parse(String(init?.body)).status;
      return { status: t1Status };
    };
    mount('/subjects/s1');
    expect(await screen.findByRole('heading', { name: 'Algorithms' })).toBeInTheDocument();
    expect(screen.getByText('binary search')).toBeInTheDocument();
    expect(screen.getByText('Analyse algorithms')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Asymptotic notations: not started/ }));
    expect(await screen.findByRole('button', { name: /Asymptotic notations: in progress/ })).toBeInTheDocument();
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.url).toContain('/syllabus/topics/t1/progress');
    expect(put?.body).toEqual({ status: 'in_progress' });
    // Only tabs that work. Labs (17R) and Pathways (19R, 22R) are built, so they have their tabs now.
    expect(screen.getByRole('tab', { name: 'Virtual Labs' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Learning Pathways' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Practice' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'AI Study Assistant' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Files' })).toBeInTheDocument();
  });

  it('finds topics by name, unit and status in the Topics tab, and changes a status there', async () => {
    const version = { id: 'v1', subject_id: 's1', version_no: 1, regulation: 'R2021', course_code: 'CS3401', course_title: null,
      source: 'import', source_filename: null, is_active: true, created_at: '2026-11-16T10:00:00Z' };
    const statuses: Record<string, string> = { t1: 'completed', t2: 'not_started', t3: 'not_started' };
    routes['GET /subjects/s1'] = () => ({
      subject: subject('s1', 'Algorithms', { code: 'CS3401' }), versions: [version],
      syllabus: { version, outcomes: [], topic_count: 3, completed_count: 1, units: [
        { id: 'u1', number: 1, title: 'INTRODUCTION', hours: 9, position: 1, completed: 1, topics: [
          { id: 't1', title: 'Asymptotic notations', position: 1, status: statuses.t1, subtopics: [] },
          { id: 't2', title: 'Searching', position: 2, status: statuses.t2, subtopics: [{ id: 'st', title: 'binary search', position: 1 }] }] },
        { id: 'u2', number: 2, title: 'GRAPHS', hours: 9, position: 2, completed: 0, topics: [
          { id: 't3', title: 'Shortest paths', position: 1, status: statuses.t3, subtopics: [] }] }] },
    });
    routes['PUT /progress'] = (url, init) => {
      statuses[/topics\/(\w+)\/progress/.exec(url)![1]] = JSON.parse(String(init?.body)).status;
      return {};
    };
    mount('/subjects/s1?tab=topics');
    expect(await screen.findByRole('tab', { name: 'Topics' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('3 of 3 topics')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Searching' })).toHaveAttribute('href', '/subjects/s1/topics/t2');
    await userEvent.type(screen.getByLabelText('Find a topic'), 'BINARY');  // a subtopic counts, in any case
    expect(screen.getByText('1 of 3 topics')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Shortest paths' })).toBeNull();
    await userEvent.clear(screen.getByLabelText('Find a topic'));
    await userEvent.selectOptions(screen.getByLabelText('Unit'), 'u2');
    expect(screen.getByRole('link', { name: 'Shortest paths' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Status of Shortest paths'), 'in_progress');
    await waitFor(() => expect(screen.getByLabelText('Status of Shortest paths')).toHaveValue('in_progress'));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ status: 'in_progress' });
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'completed');
    expect(screen.getByText('No topic matches.')).toBeInTheDocument();  // none completed in unit 2
  });
});

describe('Syllabus import review', () => {
  beforeEach(() => {
    routes['GET /curriculum/overview'] = () => ({
      context: { id: 'ctx', title: 'B.Tech IT', curriculum_name: 'Anna University', programme_name: 'B.E. / B.Tech',
        department_name: 'IT', term: 4, term_kind: 'semester' },
      regulation: 'R2021', subjects: [coverage('s1', 'Database Management Systems'), coverage('s2', 'Operating Systems')],
      totals: { subjects: 2, with_syllabus: 0, units: 0, topics: 0, completed: 0, outcomes: 0 },
    });
    routes['GET /subjects'] = () => ({ context_id: 'ctx', regulation: 'R2021', subjects: [
      { ...subject('s1', 'Database Management Systems'), syllabus: null }, { ...subject('s2', 'Operating Systems'), syllabus: null }] });
    routes['POST /curriculum/parse'] = () => ({
      method: 'rules', regulation: 'R2021', context_regulation: 'R2021', source_filename: null, source_text: 'raw', warnings: [],
      courses: [
        { course_code: 'CS3492', course_title: 'DATABASE MANAGEMENT SYSTEMS', regulation: 'R2021', warnings: [], topic_count: 2,
          units: [{ number: 1, title: 'RELATIONAL DATABASES', hours: 10, topics: [{ title: 'Data Models', subtopics: [] }, { title: 'Keys', subtopics: [] }] }],
          outcomes: [{ code: 'CO1', description: 'Model data' }] },
        { course_code: 'CS3451', course_title: 'OPERATING SYSTEM CONCEPTS', regulation: 'R2017', warnings: [], topic_count: 1,
          units: [{ number: 1, title: 'INTRODUCTION', hours: 9, topics: [{ title: 'Processes', subtopics: [] }] }], outcomes: [] },
      ],
      suggestions: [
        { course_index: 0, subject_id: 's1', score: 1, status: 'matched', reasons: ['name similarity 1.00'], warnings: [] },
        { course_index: 1, subject_id: 's2', score: 0.6, status: 'needs_confirmation', reasons: ['name similarity 0.60'],
          warnings: ['Syllabus regulation R2017 differs from your workspace regulation R2021.'] },
      ],
    });
    routes['POST /syllabus'] = () => ({ subject: subject('s1', 'x'), versions: [], syllabus: null });
  });

  it('requires explicit confirmation for uncertain or wrong-regulation matches, then saves each course to its subject', async () => {
    mount('/curriculum');
    await userEvent.type(await screen.findByLabelText('Or paste the syllabus text'), 'UNIT I X');
    await userEvent.click(screen.getByRole('button', { name: 'Analyse text' }));
    expect(await screen.findByText('2 course(s) found')).toBeInTheDocument();
    expect(screen.getByText(/R2017 differs/)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save 2 syllabus version(s)' });
    expect(save).toBeDisabled();
    expect(screen.getByText(/Check this match/)).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('I confirm this syllabus belongs to the selected subject'));
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/syllabus') && c.method === 'POST')).toHaveLength(2));
    const posts = calls.filter((c) => c.url.endsWith('/syllabus'));
    expect(posts[0].url).toContain('/subjects/s1/syllabus');
    expect(posts[1].url).toContain('/subjects/s2/syllabus');
    const first = posts[0].body as { source: string; units: { topics: { title: string }[] }[]; regulation: string };
    expect(first.source).toBe('import');
    expect(first.regulation).toBe('R2021');
    expect(first.units[0].topics.map((t) => t.title)).toEqual(['Data Models', 'Keys']);
  });

  it('prevents assigning two courses to the same subject', async () => {
    mount('/curriculum');
    await userEvent.type(await screen.findByLabelText('Or paste the syllabus text'), 'UNIT I X');
    await userEvent.click(screen.getByRole('button', { name: 'Analyse text' }));
    await screen.findByText('2 course(s) found');
    const selects = screen.getAllByLabelText(/Belongs to subject/);
    await userEvent.selectOptions(selects[1], 's1');
    expect(await screen.findAllByText('Two courses are assigned to the same subject.')).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Save 2 syllabus version(s)' })).toBeDisabled();
    const section = screen.getAllByRole('checkbox')[0].closest('section')!;
    expect(within(section).getByText(/CS3492/)).toBeInTheDocument();
  });
  it('shows how each page was read and keeps labs, levels, books and credits when saving', async () => {
    routes['POST /curriculum/parse'] = () => ({
      method: 'rules', regulation: null, context_regulation: 'R2021', source_filename: 'AIA SYLLABUS.pdf', source_text: 'raw',
      warnings: ['Page(s) 1–3 had no text layer and were read with OCR — check names, numbers and spellings carefully before saving.'],
      pages: [{ page: 1, method: 'ocr', reason: 'shapes', confidence: null, engine: 'sarvam', language: 'en-IN' }, { page: 4, method: 'text', reason: null, confidence: null }],
      courses: [{
        course_code: '25ADC01', course_title: 'ARTIFICIAL INTELLIGENCE AND APPLICATIONS', regulation: null, warnings: [], topic_count: 1,
        lecture: 2, tutorial: 0, practical: 2, credits: 3, theory_hours: 30, practical_hours: 60,
        objectives: ['To introduce AI.'], practicals: ['BFS and DFS', 'Minimax'],
        resources: [{ kind: 'textbook', text: 'AIMA', url: null }, { kind: 'web', text: 'https://ocw.mit.edu', url: 'https://ocw.mit.edu' }],
        units: [{ number: 1, title: 'ARTIFICIAL INTELLIGENCE', hours: 6, tools: ['Python', 'Colab'], topics: [{ title: 'Agents', subtopics: [] }] }],
        outcomes: [{ code: 'CO1', description: 'Understand AI', level: 'U' }, { code: 'CO2', description: 'Apply search', level: 'AP' }],
      }],
      suggestions: [{ course_index: 0, subject_id: 's2', score: 1, status: 'matched', reasons: [], warnings: [] }],
    });
    mount('/curriculum');
    await userEvent.type(await screen.findByLabelText('Or paste the syllabus text'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Analyse text' }));
    expect(await screen.findByText('Page 1: scanned, please check')).toBeInTheDocument();  // no engine names
    expect(screen.getByText('Page 4: read')).toBeInTheDocument();
    expect(screen.getByText(/2 lab experiments · 2 books & links · 3 credits/)).toBeInTheDocument();
    expect(screen.getByText('CO1: Understand · CO2: Apply')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Review and correct the structure/ }));
    expect(screen.getByLabelText('Tools used in this unit')).toHaveValue('Python, Colab');
    expect(screen.getByLabelText('Lab experiments')).toHaveValue('BFS and DFS\nMinimax');
    await userEvent.click(screen.getByRole('button', { name: 'Save 1 syllabus version(s)' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/subjects/s2/syllabus'))).toBe(true));
    const body = calls.find((c) => c.url.endsWith('/subjects/s2/syllabus'))!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      credits: 3, practical_hours: 60, objectives: ['To introduce AI.'], practicals: ['BFS and DFS', 'Minimax'],
      outcomes: [{ code: 'CO1', level: 'U' }, { code: 'CO2', level: 'AP' }],
    });
    expect((body.units as { tools: string[] }[])[0].tools).toEqual(['Python', 'Colab']);
    expect((body.resources as unknown[]).length).toBe(2);
  });
});
