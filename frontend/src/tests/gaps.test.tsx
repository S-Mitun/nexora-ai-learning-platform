import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth } }));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import { nextLabel, nextLink } from '../features/gaps/next';
import type { GapMap, GapTopic } from '../features/gaps/types';
import i18n from '../i18n';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const topic = (id: string, title: string, more: Partial<GapTopic>): GapTopic => ({
  id, title, status: 'not_started', reason: 'no_notes', next: 'add_notes', facts: {}, alone: {}, helped: {}, check_from: null, word: null, ...more });

const MAP: GapMap = {
  subject: { id: 's1', name: 'Networking and Communication', has_syllabus: true }, topics: 4,
  counts: { wrong: 1, checking: 1, fading: 1, no_notes: 1 }, alone: { answers: 5, right: 2 }, helped: { answers: 3, right: 3 }, next: 't1',
  rules: { min_answers: 3, fix_days: 2 },
  units: [{ id: 'u1', number: 3, title: 'NETWORK LAYER', topics: [
    topic('t1', 'Routing concepts', { reason: 'wrong', next: 'run_mistake', facts: { answers: 4, right: 1, sure_wrong: 1 } }),
    topic('t2', 'Switching techniques', { reason: 'checking', next: 'check_again', facts: { answers: 1, right: 1 }, check_from: '2099-12-17T06:00:00Z' }),
    topic('t3', 'IPv4 and IPv6 addressing', { reason: 'fading', next: 'cards', facts: { cards: 3 } })] },
  { id: 'u2', number: 4, title: 'TRANSPORT LAYER', topics: [topic('t4', 'QoS concepts', {})] }],
};

const file = (id: string, title: string, page: number | null) => ({ mapping_id: `map-${id}`, material_id: id, title, kind: 'pdf',
  status: 'verified', location_kind: 'page', location_from: page, location_to: page });
const COVERAGE = { version_id: 'v', summary: { topics: 4, covered: 2, missing: 2, pending_review: 0 }, topics: [
  { topic_id: 't1', title: 'Routing concepts', unit_number: 3, unit_title: 'NETWORK LAYER', verified: 1, pending: 0, materials: [file('m1', 'Routing notes', 4)] },
  { topic_id: 't2', title: 'Switching techniques', unit_number: 3, unit_title: 'NETWORK LAYER', verified: 1, pending: 0, materials: [file('m2', 'Teacher slides', null)] },
  { topic_id: 't3', title: 'IPv4 and IPv6 addressing', unit_number: 3, unit_title: 'NETWORK LAYER', verified: 0, pending: 0, materials: [] },
  { topic_id: 't4', title: 'QoS concepts', unit_number: 4, unit_title: 'TRANSPORT LAYER', verified: 0, pending: 0, materials: [] }] };

function mount(path: string, map: unknown = MAP, status = 200) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    const route = url.replace('/api/v1', '');
    if (route.startsWith('/gaps')) return new Response(JSON.stringify(map), { status });
    const body = route === '/users/me' ? { identity: { id: UID, email: 'a@example.com', providers: ['google'] },
      profile: { id: UID, full_name: 'Asha', ui_language: i18n.language, ai_language: 'en', onboarding_completed: true }, active_context: { id: 'ctx', title: 'IT · Sem 4' } }
      : route.startsWith('/subjects/s1/coverage') ? COVERAGE
      : route.startsWith('/subjects') ? { context_id: 'ctx', regulation: null, subjects: [{ id: 's1', name: 'Networking and Communication', syllabus: { version_id: 'v' } }] }
      : route.startsWith('/materials') ? { items: [{ id: 'm1', title: 'Routing notes' }], overview: {} } : [];
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}><MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter></AppProviders>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('Gap Map', () => {
  it('opens with the one topic to fix first, its reason in words and the numbers behind it', async () => {
    mount('/gaps');
    const next = await screen.findByTestId('gap-next');
    expect(within(next).getByText('Routing concepts')).toBeInTheDocument();
    expect(within(next).getByText('Getting it wrong')).toBeInTheDocument();
    expect(within(next).getByText(/You were sure, but it was wrong · 1 of 4 right/)).toBeInTheDocument();
    expect(screen.getByText('3 cards are due')).toBeInTheDocument();
    expect(screen.getByText(/Right now. Check again from 17 Dec|Right now. Check again from Dec 17/)).toBeInTheDocument();
    expect(screen.getByText('No file covers this topic')).toBeInTheDocument();
  });

  it('keeps marks alone and marks with help apart, and says what alone means', async () => {
    mount('/gaps');
    expect(await screen.findByText('2 of 5 right')).toBeInTheDocument();
    expect(screen.getByText('3 of 3 right')).toBeInTheDocument();
    expect(screen.getByText('Alone means no help was used inside Nexora.')).toBeInTheDocument();
  });

  it('filters by reason, and an empty unit goes away', async () => {
    mount('/gaps');
    await userEvent.click(await screen.findByRole('button', { name: /No notes 1/ }));
    expect(screen.getByRole('region', { name: 'TRANSPORT LAYER' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'NETWORK LAYER' })).toBeNull();
    expect(screen.getByRole('button', { name: /No notes 1/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a subject without a syllabus gets an honest empty page, a failure can be tried again', async () => {
    const view = mount('/gaps', { ...MAP, topics: 0, units: [], next: null });
    expect(await screen.findByText('The map is drawn from your syllabus.')).toBeInTheDocument();
    view.unmount();
    mount('/gaps', { error: { code: 'DATABASE_ERROR', message: 'The database request failed.' } }, 502);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('every step leads somewhere that fits the topic', () => {
    const wrong = MAP.units[0].topics[0];
    expect(nextLink(wrong, 's1')).toBe('/progress?tab=mistakes&subject=s1'); // no lab for routing yet: it does not pretend
    expect(nextLabel(wrong)).toBe('see_mistakes');
    expect(nextLink(MAP.units[0].topics[2], 's1')).toBe('/revision');
    const subnetting = topic('t9', 'Subnetting', { reason: 'wrong', next: 'run_mistake' });
    expect(nextLink(subnetting, 's1')).toBe('/labs/subnet?subject=s1&topic=t9');
    expect(nextLabel(subnetting)).toBe('run_mistake');
    expect(nextLink({ ...subnetting, next: 'check_again' }, 's1')).toBe('/labs/subnet?subject=s1&topic=t9&step=prove');
    expect(nextLink(MAP.units[1].topics[0], 's1')).toBe('/subjects/s1?tab=files');
    expect(nextLink(topic('x', 'QoS concepts', { next: 'try_first' }), 's1')).toBe('/practice?subject=s1&topic=x');
    // no file yet: the lab needs none, so the student can start there; any other topic asks for a file
    expect(nextLink(topic('t9', 'Subnetting', {}), 's1')).toBe('/labs/subnet?subject=s1&topic=t9');
    expect(nextLabel(topic('t9', 'Subnetting', {}))).toBe('try_first');
    expect(nextLink(topic('x', 'QoS concepts', {}), 's1')).toBe('/subjects/s1?tab=files');
    expect(nextLabel(topic('x', 'QoS concepts', {}))).toBe('add_notes');
  });

  it('shows both sections and starts on section 1', async () => {
    mount('/gaps');
    expect(await screen.findByTestId('gap-next')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
  });

  it('section 2 shows the files on each topic and asks a doubt in the tutor, from your notes', async () => {
    mount('/gaps?section=2');
    const unit = await screen.findByRole('region', { name: 'NETWORK LAYER' });
    expect(within(unit).getByRole('link', { name: 'Routing notes · page 4' })).toHaveAttribute('href', '/subjects?tab=files&open=m1&page=4');
    expect(within(unit).getByRole('link', { name: 'Teacher slides' })).toHaveAttribute('href', '/subjects?tab=files&open=m2');
    expect(within(unit).getByText('No file covers this topic yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask a doubt in AI Tutor: Routing concepts' }))
      .toHaveAttribute('href', '/assistant?subject=s1&topic=t1&section=2');
    expect(screen.getByRole('link', { name: 'Ask a doubt in AI Tutor: QoS concepts' }))
      .toHaveAttribute('href', '/assistant?subject=s1&topic=t4&section=2');
    expect(screen.queryByTestId('gap-next')).toBeNull(); // the map and its reasons stay in section 1
  });

  it('speaks Tamil and Telugu', async () => {
    await i18n.changeLanguage('ta');
    const view = mount('/gaps');
    expect(await screen.findByRole('heading', { name: 'இடைவெளி வரைபடம்' })).toBeInTheDocument();
    view.unmount();
    await i18n.changeLanguage('te');
    mount('/gaps');
    expect((await screen.findAllByText('తప్పు అవుతోంది')).length).toBeGreaterThan(0);
  });
});
