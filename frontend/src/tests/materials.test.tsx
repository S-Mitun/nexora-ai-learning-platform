import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
const channel = vi.hoisted(() => ({ on: vi.fn(), subscribe: vi.fn() }));
const upload = vi.hoisted(() => vi.fn());
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => channel, removeChannel: vi.fn() },
}));
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), uploadWithProgress: upload }));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import { ApiException } from '../lib/api';
import i18n from '../i18n';
import { settling } from '../features/materials/hooks';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const me = {
  identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: { id: UID, email: 'a@example.com', full_name: 'Mitun S', avatar_url: null, ui_language: 'en', ai_language: 'en',
    onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'IT · Sem 4', level_name: 'UG', programme_name: 'B.Tech', department_name: 'IT', term: 4 },
};
const version = { id: 'v1', version_no: 1, original_filename: 'cn.pdf', mime: 'application/pdf', size_bytes: 2_400_000, page_count: 120, created_at: '2026-11-16T10:00:00Z' };
const material = (id: string, title: string, extra = {}) => ({
  id, title, description: null, kind: 'pdf', status: 'uploaded', relevance_status: 'pending', language: null,
  subject_id: 's1', subject_name: 'Computer Networks', current_version: version, deleted_at: null,
  created_at: '2026-11-16T10:00:00Z', updated_at: '2026-11-16T10:00:00Z',
  mappings: { verified: 0, suggested: 0, needs_review: 0, rejected: 0 }, mapped: false, ...extra,
});
const subjects = { context_id: 'ctx', regulation: 'R2021', subjects: [{ id: 's1', context_id: 'ctx', name: 'Computer Networks', code: 'CS3591',
  description: null, credits: null, color: null, position: 0, archived_at: null, created_at: '',
  syllabus: { subject_id: 's1', name: 'CN', version_id: 'sv1', version_no: 1, units: 1, topics: 2, completed: 0 } }] };
const subjectDetail = {
  subject: subjects.subjects[0], versions: [],
  syllabus: { version: { id: 'sv1', version_no: 1, is_active: true }, outcomes: [], topic_count: 2, completed_count: 0,
    units: [{ id: 'u3', number: 3, title: 'NETWORK LAYER', hours: 9, position: 1, completed: 0, topics: [
      { id: 't-routing', title: 'Routing algorithms', position: 1, status: 'not_started', subtopics: [] },
      { id: 't-ip', title: 'IPv4 addressing', position: 2, status: 'not_started', subtopics: [] }] }] },
};

let calls: { url: string; method: string; body?: unknown }[] = [];
let detail = { material: material('m1', 'Kurose Networking'), versions: [version], mappings: [] as unknown[], history: [] };
const overview = { total: 2, unmapped: 1, no_subject: 0, needs_review: 1, subjects: [{ subject_id: 's1', name: 'Computer Networks', materials: 2, unmapped: 1 }] };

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
    else if (p.endsWith('/subjects/s1')) out = subjectDetail;
    else if (p.endsWith('/materials/review')) out = [{ id: 'map-9', material_id: 'm2', material_title: 'Lecture 7 slides', topic_title: 'IPv4 addressing',
      subject_name: 'Computer Networks', status: 'needs_review', note: 'Version 2 uploaded — check the page range.' }];
    else if (p.endsWith('/materials/overview')) out = overview;
    else if (p.endsWith('/materials') && method === 'GET') {
      out = url.includes('view=trash') ? { items: [material('m3', 'Old notes', { deleted_at: '2026-11-16T11:00:00Z' })], overview }
        : { items: [material('m1', 'Kurose Networking', { mapped: true, mappings: { verified: 2, suggested: 0, needs_review: 0, rejected: 0 } }),
          material('m2', 'Lecture 7 slides', { kind: 'pptx', mappings: { verified: 0, suggested: 0, needs_review: 1, rejected: 0 } })], overview };
    } else if (p.endsWith('/file')) out = { url: 'https://storage.test/signed?token=x', mime: 'application/pdf' };
    else if (p.endsWith('/materials/m1') || p.endsWith('/materials/m3')) out = detail;
    else if (p.endsWith('/mappings') && method === 'POST') out = { ...detail, warning: null };
    else if (method !== 'GET') out = detail;
    return new Response(method === 'DELETE' && p.endsWith('/permanent') ? null : JSON.stringify(out), { status: method === 'DELETE' && p.endsWith('/permanent') ? 204 : 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><AppRoutes /><Where /></MemoryRouter>
    </AppProviders>,
  );
}

/** Shows the current address, so tests can check where a link or redirect lands. */
function Where() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="where">{`${pathname}${search}${hash}`}</output>;
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  detail = { material: material('m1', 'Kurose Networking'), versions: [version], mappings: [], history: [] };
});

describe('U2 merge: files live in the Files tab of Subjects', () => {
  it('an old /materials link with a file and page opens that file in the Files tab, keeping the page', async () => {
    mount('/materials?open=m1&page=3');
    expect(await screen.findByText('Not linked to any topic yet.')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/subjects?open=m1&page=3&tab=files');
    // The open file dialog hides the page behind it from screen readers, so look behind it.
    expect(screen.getByRole('tab', { name: 'Files', hidden: true })).toHaveAttribute('aria-selected', 'true');
  });

  it('opening and closing a file keeps the Files tab', async () => {
    mount('/subjects?tab=files');
    await userEvent.click(await screen.findByRole('button', { name: 'View: Kurose Networking' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/subjects?tab=files&open=m1'));
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/subjects\?tab=files$/));
    expect(screen.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true');
  });

  it('the Subjects hub has three tabs and the old Materials and Curriculum hubs are gone from the menu', async () => {
    mount('/subjects');
    expect(await screen.findByRole('tab', { name: 'My subjects' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('tab', { name: 'Syllabus' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/subjects?tab=syllabus');
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).queryByRole('link', { name: /Materials|Curriculum|My Learning/ })).toBeNull();
  });
});

describe('Materials hub', () => {
  it('lists materials with plain-language status and topic-link badges', async () => {
    mount('/materials');
    expect(await screen.findByText('Kurose Networking')).toBeInTheDocument();
    expect(screen.getByText('Linked to 2 topic(s)')).toBeInTheDocument();
    expect(screen.getByText('1 to review')).toBeInTheDocument();
    expect(screen.getAllByText('Uploaded').length).toBeGreaterThan(0);
    expect(screen.getByText('2 materials · 1 not linked yet')).toBeInTheDocument();
    expect(screen.queryByText('How this works')).toBeNull();  // no guide panels — the page speaks for itself
  });

  it('uploads into the chosen subject and explains duplicates', async () => {
    upload.mockResolvedValueOnce({ material: material('m9', 'New') })
      .mockRejectedValueOnce(new ApiException({ code: 'DUPLICATE_FILE', message: 'This exact file is already in your library as “Kurose Networking”.' }, 409));
    mount('/materials');
    await screen.findByText('Kurose Networking');
    await userEvent.selectOptions(screen.getByLabelText('Subject for these files'), 's1');
    const input = screen.getByLabelText('Choose files') as HTMLInputElement;
    await userEvent.upload(input, [new File(['%PDF-1.4'], 'cn.pdf', { type: 'application/pdf' }), new File(['%PDF-1.4'], 'copy.pdf', { type: 'application/pdf' })]);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    const form = upload.mock.calls[0][1] as FormData;
    expect(form.get('subject_id')).toBe('s1');
    expect(await screen.findByText(/already in your library as “Kurose Networking”/)).toBeInTheDocument();
  });

  it('links a material to a syllabus topic with a page range', async () => {
    mount('/materials?open=m1');
    expect(await screen.findByText('Not linked to any topic yet.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Topic')).not.toBeDisabled());
    await userEvent.selectOptions(screen.getByLabelText('Topic'), 't-routing');
    await userEvent.type(screen.getByLabelText('From'), '45');
    await userEvent.type(screen.getByLabelText('To'), '62');
    await userEvent.click(screen.getByRole('button', { name: 'Link topic' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/materials/m1/mappings'))).toBe(true));
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/materials/m1/mappings'))!;
    expect(post.body).toEqual({ topic_id: 't-routing', location_kind: 'page', location_from: 45, location_to: 62 });
    // The signed preview link was requested (opening records "where you are").
    expect(calls.some((c) => c.url.includes('/materials/m1/file'))).toBe(true);
  });

  it('review queue confirms a link in one click', async () => {
    mount('/materials');
    await userEvent.click(await screen.findByRole('tab', { name: /Needs your review/ }));
    const item = (await screen.findByText('Lecture 7 slides')).closest('li')!;
    expect(within(item).getByText(/check the page range/)).toBeInTheDocument();
    await userEvent.click(within(item).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'verified' }));
    expect(calls.find((c) => c.method === 'PATCH')?.url).toContain('/materials/mappings/map-9');
  });

  it('permanent delete only from Trash and only after confirmation', async () => {
    detail = { material: material('m3', 'Old notes', { deleted_at: '2026-11-16T11:00:00Z' }), versions: [version], mappings: [], history: [] };
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    mount('/materials?open=m3');
    expect(await screen.findByText('In Trash. Restore it to use it.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(calls.some((c) => c.url.includes('/permanent'))).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('/materials/m3/permanent?confirm=DELETE'))).toBe(true));
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe('Materials list — fresh uploads update by themselves', () => {
  it('asks again while a recent upload is read and linked, then stops', () => {
    const now = Date.parse('2026-11-16T10:01:00Z');  // one minute after the fixture's upload
    const m = (extra = {}) => material('m1', 'Notes', extra) as unknown as Parameters<typeof settling>[0];
    expect(settling(m(), now)).toBe(true);                                   // uploaded, being read
    expect(settling(m({ status: 'processing' }), now)).toBe(true);
    expect(settling(m({ status: 'ready' }), now)).toBe(true);                // ready, links not suggested yet
    expect(settling(m({ status: 'ready', mappings: { verified: 0, suggested: 1, needs_review: 0, rejected: 0 } }), now)).toBe(false);
    expect(settling(m({ status: 'ready', link_mode: 'manual' }), now)).toBe(false);
    expect(settling(m({ status: 'failed' }), now)).toBe(false);
    expect(settling(m({ deleted_at: '2026-11-16T10:00:30Z' }), now)).toBe(false);
    expect(settling(m(), now + 20 * 60_000)).toBe(false);                    // old uploads never keep it asking
  });
});
