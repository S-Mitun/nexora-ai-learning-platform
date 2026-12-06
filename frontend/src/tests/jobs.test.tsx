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
  profile: { id: UID, email: 'a@example.com', full_name: 'Student', avatar_url: null, ui_language: 'en', ai_language: 'en',
    onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'IT · Sem 4', level_name: 'UG', programme_name: 'B.Tech', department_name: 'IT', term: 4 },
};
const version = { id: 'v1', version_no: 1, original_filename: 'cricket.pdf', mime: 'application/pdf', size_bytes: 1000, page_count: 3, created_at: '2026-11-18T10:00:00Z' };
const cricket = {
  id: 'm9', title: 'Cricket rules', description: null, kind: 'pdf', status: 'ready', relevance_status: 'quarantined',
  relevance_reason: 'It explains a sport, not your engineering subjects.', language: 'en-IN', subject_id: null, subject_name: null,
  current_version: version, deleted_at: null, created_at: '2026-11-18T10:00:00Z', updated_at: '2026-11-18T10:00:00Z',
  mappings: { verified: 0, suggested: 0, needs_review: 0, rejected: 0 }, mapped: false,
};
const overview = { total: 1, unmapped: 1, no_subject: 1, needs_review: 0, subjects: [] };
const jobs = {
  counts: { queued: 1, running: 1, done: 0, failed: 0 },
  jobs: [
    { id: 'j1', kind: 'read_document', target: { material_id: 'm9' }, status: 'running', attempts: 1, max_attempts: 4, error: null,
      result: null, created_at: '2026-11-18T10:00:00Z', started_at: null, finished_at: null, run_after: null,
      stages: [{ name: 'layout', status: 'done' }, { name: 'safety check', status: 'running' }, { name: 'save', status: 'waiting' }] },
    { id: 'j2', kind: 'build_article', target: { topic_id: 't1', level: 'advanced' }, status: 'queued', attempts: 1, max_attempts: 4,
      error: 'Groq rate limit', result: null, created_at: '2026-11-18T10:00:00Z', started_at: null, finished_at: null, run_after: null,
      stages: [{ name: 'gather sources', status: 'waiting' }] },
  ],
};
const inbox = {
  unread: 1,
  items: [{ id: 'n1', kind: 'off_topic', title: 'Not related to your subjects', body: 'Cricket rules · fits “Hobbies”',
    link: '/materials?open=m9', data: { material_id: 'm9', move_to: { context_id: 'ctx2', title: 'Hobbies' }, file: 'Cricket rules' }, read_at: null,
    created_at: '2026-11-18T10:05:00Z' }],
};
const contexts = [{ id: 'ctx', title: 'IT · Sem 4', is_active: true, archived_at: null },
  { id: 'ctx2', title: 'Hobbies', is_active: false, archived_at: null }];

let calls: { url: string; method: string; body?: unknown }[] = [];

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    const p = url.split('?')[0];
    let out: unknown = [];
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/subjects')) out = { context_id: 'ctx', regulation: null, subjects: [] };
    else if (p.endsWith('/jobs')) out = jobs;
    else if (p.endsWith('/notifications')) out = inbox;
    else if (p.endsWith('/academics/contexts')) out = contexts;
    else if (p.endsWith('/materials/overview')) out = overview;
    else if (p.endsWith('/materials') && method === 'GET') out = { items: [cricket], overview };
    else if (p.endsWith('/materials/m9')) out = { material: cricket, versions: [version], mappings: [], history: [] };
    else if (p.endsWith('/relevance')) out = { status: body?.decision === 'keep' ? 'kept' : 'moved' };
    else if (p.endsWith('/file')) out = { url: 'https://storage.test/signed?token=x', mime: 'application/pdf' };
    else if (method !== 'GET') out = { status: 'read' };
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
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('10R background work', () => {
  it('shows each job with its steps in plain words', async () => {
    mount('/materials');
    const tab = await screen.findByRole('tab', { name: 'Processing (2)' });
    await userEvent.click(tab);
    expect(await screen.findByText('Reading the file')).toBeInTheDocument();
    expect(screen.getByText(/Cricket rules/, { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Writing a topic article')).toBeInTheDocument();
    expect(screen.getByText(/Advanced/)).toBeInTheDocument();
    expect(screen.getByText('safety check')).toBeInTheDocument();
    expect(screen.getByText('Retrying (attempt 2 of 4).')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel: Writing a topic article' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/jobs/j2/cancel') && c.method === 'POST')).toBe(true));
  });

  it('notifications inbox shows unread items and opens the material', async () => {
    mount('/materials');
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' });
    await userEvent.click(bell);
    expect(within(await screen.findByRole('menu')).getByText('Cricket rules')).toBeInTheDocument();  // short: what happened, then which file
    await userEvent.click(await screen.findByText('Not related to your subjects'));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/notifications/n1/read'))).toBe(true));
    expect(await screen.findByText('Not related to your subjects?')).toBeInTheDocument();
  });

  it('an off-topic material can be kept or moved to the workspace Nexora suggests', async () => {
    mount('/materials?open=m9');
    expect(await screen.findByText('Not related to your subjects?')).toBeInTheDocument();
    expect(screen.getByText(/It explains a sport, not your engineering subjects/)).toBeInTheDocument();
    const move = await screen.findByRole('button', { name: 'Move to Hobbies' });
    await userEvent.click(move);
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/materials/m9/relevance'))?.body)
      .toEqual({ decision: 'move', context_id: 'ctx2' }));
  });

  it('keeps an off-topic material when the student says it belongs', async () => {
    mount('/materials?open=m9');
    await userEvent.click(await screen.findByRole('button', { name: 'Keep it here' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/materials/m9/relevance'))?.body).toEqual({ decision: 'keep' }));
  });
});
