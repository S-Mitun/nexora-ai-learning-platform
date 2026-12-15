import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  profile: { id: UID, email: 'a@example.com', full_name: 'Student', avatar_url: null, ui_language: 'en', ai_language: 'en',
    ai_level: 'detailed', ai_mode: 'learning', onboarding_completed: false, created_at: '', updated_at: '' },
  active_context: null,
};
const catalog = {
  levels: [{ code: 'ug', name: 'Undergraduate', kind: 'higher', sort: 3 }],
  curricula: [
    { id: 'jntuh', code: 'JNTUH', level_code: 'ug', name: 'JNTU Hyderabad', kind: 'university', region: 'Telangana' },
    { id: 'jntuk', code: 'JNTUK', level_code: 'ug', name: 'JNTU Kakinada', kind: 'university', region: 'Andhra Pradesh' },
  ],
  programmes: [{ id: 'be', code: 'BE_BTECH', level_code: 'ug', name: 'B.E. / B.Tech', term_kind: 'semester', term_min: 1, term_max: 8, streams: [] }],
  departments: [
    { id: 'cse', programme_id: 'be', curriculum_id: null, code: 'CSE', name: 'Computer Science and Engineering' },
    { id: 'gate-cs', programme_id: 'be', curriculum_id: 'gate', code: 'GATE_CS', name: 'CS — GATE paper' },
  ],
};
const official = {
  subjects: [
    { id: 'ds', name: 'Data Structures', code: null, kind: 'core', preselect: true, source_id: 'jntuh_r25_cse' },
    { id: 'eng', name: 'English for Skill Enhancement', code: null, kind: 'language', preselect: false, source_id: 'jntuh_r25_cse' },
    { id: 'cc', name: 'Cloud Computing', code: null, kind: 'elective', preselect: false, source_id: 'jntuh_r25_cse' },
  ],
  sources: [{ id: 'jntuh_r25_cse', title: 'JNTUH B.Tech CSE R25 course structure', url: 'https://jntuh.ac.in/r25.pdf',
    academic_year: '2025-26', regulation: 'R25', verified_on: '2026-12-06', note: null }],
};
// school: CBSE classes 1 to 5, with NCERT's syllabus for some subjects of class 3
const school = {
  levels: [{ code: 'school', name: 'School', kind: 'school', sort: 1 }],
  curricula: [{ id: 'cbse', code: 'CBSE', level_code: 'school', name: 'CBSE (NCERT)', kind: 'board', region: 'India' }],
  programmes: [{ id: 'primary', code: 'SCHOOL_PRIMARY', level_code: 'school', name: 'Classes 1-5', term_kind: 'class', term_min: 1, term_max: 5, streams: [] }],
  departments: [],
};
const ncert = {
  subjects: [
    { id: 'eng', name: 'English', code: null, kind: 'core', preselect: true, source_id: 'ncert_2026', official: false },
    { id: 'maths', name: 'Mathematics', code: null, kind: 'core', preselect: true, source_id: 'ncert_2026', official: true },
  ],
  sources: [{ id: 'ncert_2026', title: 'NCERT textbooks, English medium, classes 1 to 6 (reprint 2026-27)',
    url: 'https://ncert.nic.in/textbook.php', academic_year: '2026-27', regulation: null, verified_on: '2026-12-15', note: null }],
};
let calls: { url: string; method: string; body: unknown }[] = [];
let catalogReply: unknown = catalog;
let subjectsReply: unknown = official;
let lookupReply: unknown = {};

function mount() {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    const p = url.split('?')[0];
    let out: unknown = {};
    if (p.endsWith('/users/me') && method === 'GET') out = me;
    else if (p.endsWith('/academics/catalog')) out = catalogReply;
    else if (p.endsWith('/academics/catalog/subjects')) out = subjectsReply;
    else if (p.endsWith('/academics/catalog/lookup')) out = lookupReply;
    else if (p.endsWith('/users/me/preferences')) out = body ?? {};
    else if (p.endsWith('/academics/contexts') && method === 'POST') out = { id: 'ctx', ...body };
    return new Response(JSON.stringify(out), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={['/onboarding']} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter>
    </AppProviders>,
  );
}

async function toSubjects(university = 'JNTU Hyderabad') {
  mount();
  await userEvent.click(await screen.findByRole('button', { name: /Undergraduate/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await userEvent.click(screen.getByRole('button', { name: new RegExp(university) }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await userEvent.click(screen.getByRole('button', { name: /B.E. \/ B.Tech/ }));
  const [department, semester] = screen.getAllByRole('combobox');
  expect(within(department).queryByText('CS — GATE paper')).toBeNull();  // another exam's paper is never offered
  await userEvent.selectOptions(department, 'cse');
  await userEvent.selectOptions(semester, '3');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  catalogReply = catalog;
  subjectsReply = official;
  lookupReply = {};
});
afterEach(() => cleanup());

describe('Onboarding — official 2026-27 subject lists', () => {
  it('shows which account is signed in and lets the student leave it', async () => {
    mount();
    expect(await screen.findByText('a@example.com')).toBeInTheDocument();
    auth.signOut.mockResolvedValue({ error: null });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' }); // this device only
  });

  it('shows the official list grouped, ticks only core subjects and names its source', async () => {
    await toSubjects();
    const core = await screen.findByRole('checkbox', { name: 'Data Structures' });
    expect(core).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'English for Skill Enhancement' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Cloud Computing' })).not.toBeChecked();
    expect(screen.getByText('Core subjects')).toBeInTheDocument();
    expect(screen.getByText('Electives and optional subjects')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /JNTUH B.Tech CSE R25 course structure/ })).toHaveAttribute('href', 'https://jntuh.ac.in/r25.pdf');
    expect(screen.getByText('R25')).toBeInTheDocument();
    const asked = calls.filter((c) => c.url.includes('/academics/catalog/subjects')).at(-1)!.url;  // the final choice
    expect(asked).toContain('curriculum_id=jntuh');
    expect(asked).toContain('department_id=cse');
    expect(asked).toContain('term=3');
  });

  it('finds the official list online when Nexora has none, and adds only the ticked names', async () => {
    subjectsReply = { subjects: [], sources: [] };
    lookupReply = { status: 'found', target: 'x', subjects: [{ name: 'Data Structures', code: 'CS301' }, { name: 'Digital Logic Design', code: '' }],
      sources: [{ title: 'JNTUK R23 B.Tech CSE syllabus', url: 'https://jntuk.edu.in/r23.pdf', official: true }] };
    await toSubjects('JNTU Kakinada');
    expect(await screen.findByText(/No checked 2026-27 list for this yet/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Regulation \/ syllabus year/), 'R23');
    await userEvent.click(screen.getByRole('button', { name: 'Find the official list online' }));
    expect(await screen.findByText('official site')).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/academics/catalog/lookup'))?.body).toEqual({
      curriculum: 'JNTU Kakinada', programme: 'B.E. / B.Tech', department: 'Computer Science and Engineering',
      term: 'Semester 3', regulation: 'R23' });
    await userEvent.click(screen.getByRole('checkbox', { name: /Digital Logic Design/ }));  // untick one
    await userEvent.click(screen.getByRole('button', { name: /Add 1 ticked subject/ }));
    expect(screen.getByRole('button', { name: 'Remove Data Structures' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Digital Logic Design' })).toBeNull();
    // the review shows the semester and the regulation, and the regulation is saved with the workspace
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const review = screen.getByText('Regulation').closest('dl')!;
    expect(within(review).getByText('Semester').nextSibling).toHaveTextContent('3');
    expect(within(review).getByText('R23')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/academics/contexts'))).toBeTruthy());
    expect((calls.find((c) => c.url.endsWith('/academics/contexts'))!.body as Record<string, unknown>).regulation).toBe('R23');
  });

  it('says plainly when the online search is busy', async () => {
    subjectsReply = { subjects: [], sources: [] };
    lookupReply = { status: 'unavailable', subjects: [], sources: [], target: 'x' };
    await toSubjects('JNTU Kakinada');
    await userEvent.click(await screen.findByRole('button', { name: 'Find the official list online' }));
    expect(await screen.findByText(/Online search is busy right now/)).toBeInTheDocument();
  });

  it('creates the workspace with the board and the ticked official subjects', async () => {
    await toSubjects();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Cloud Computing' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/academics/contexts'))).toBeTruthy());
    const body = calls.find((c) => c.url.endsWith('/academics/contexts'))!.body as Record<string, unknown>;
    expect(body.curriculum_id).toBe('jntuh');
    expect(body.catalog_subject_ids).toEqual(['ds', 'cc']);
  });
});

describe('Onboarding: school classes 1 to 5', () => {
  it('offers classes 1 to 5 and says which subjects come with their official syllabus', async () => {
    catalogReply = school;
    subjectsReply = ncert;
    mount();
    await userEvent.click(await screen.findByRole('button', { name: /School/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: /CBSE \(NCERT\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: /Classes 1-5/ }));
    const klass = screen.getByRole('combobox');
    expect(within(klass).getAllByRole('option').map((o) => o.textContent)).toEqual(
      ['Choose…', 'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5']);
    await userEvent.selectOptions(klass, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const maths = await screen.findByRole('checkbox', { name: /Mathematics/ });
    expect(maths).toBeChecked();
    expect(maths.closest('label')).toHaveTextContent('Official syllabus included');
    expect(screen.getByRole('checkbox', { name: /English/ }).closest('label'))
      .toHaveTextContent('No official syllabus yet. You can upload it later.');
    expect(calls.filter((c) => c.url.includes('/academics/catalog/subjects')).at(-1)!.url).toContain('term=3');
  });

  it('says it in the language the student picked', async () => {
    await i18n.changeLanguage('ta');
    catalogReply = school;
    subjectsReply = ncert;
    mount();
    await userEvent.click(await screen.findByRole('button', { name: /School/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: /CBSE \(NCERT\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: /Classes 1-5/ }));
    await userEvent.selectOptions(screen.getByRole('combobox'), '3');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const included = i18n.t('onboarding.official_included');
    const missing = i18n.t('onboarding.official_missing');
    expect([included, missing]).not.toContain('Official syllabus included');  // the Tamil bundle, not the English text
    expect(included).not.toBe('onboarding.official_included');
    expect((await screen.findByRole('checkbox', { name: /Mathematics/ })).closest('label')).toHaveTextContent(included);
    expect(screen.getByRole('checkbox', { name: /English/ }).closest('label')).toHaveTextContent(missing);
  });

  it('says nothing about official syllabi where no subject has one', async () => {
    await toSubjects();
    const core = await screen.findByRole('checkbox', { name: 'Data Structures' });
    expect(core.closest('label')).not.toHaveTextContent(/official syllabus/i);
  });
});
