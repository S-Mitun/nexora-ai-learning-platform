/** U5: today's AI use, own revision timing, articles at night and reused answers. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth, channel: vi.fn(), removeChannel: vi.fn() },
}));

import type { ReactNode } from 'react';
import { AppProviders, createQueryClient } from '../App';
import i18n from '../i18n';
import { AiUsageCard } from '../features/settings/AiUsageCard';
import { OwnTiming, type OwnTimingState } from '../features/revision/OwnTiming';
import { NightArticles } from '../features/jobs/NightArticles';

type Call = { path: string; method: string; body: unknown };
let calls: Call[] = [];

/** Answers each request from `routes` ("GET /ai/usage"); anything else is an error, so a surprise request is seen. */
function mount(ui: ReactNode, routes: Record<string, unknown>) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const call = { path: url.replace('/api/v1', ''), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const found = routes[`${call.method} ${call.path}`];
    if (found === undefined) return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not here' } }), { status: 404 });
    return new Response(JSON.stringify(typeof found === 'function' ? (found as (c: Call) => unknown)(call) : found), { status: 200 });
  }));
  return render(<AppProviders client={createQueryClient()}>{ui}</AppProviders>);
}

beforeEach(async () => {
  auth.getSession.mockResolvedValue({ data: { session: null } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  await i18n.changeLanguage('en');
});

const usage = {
  activities: [{ key: 'assistant', used: 12, limit: 150 }, { key: 'notes', used: 0, limit: 30 },
    { key: 'practice', used: 2, limit: 30 }, { key: 'cards', used: 40, limit: 300 }],
  budget: { tokens: 250000, limit: 1000000, share: 0.25, calls: 60 }, resets_at: '2026-12-14T18:30:00+00:00',
};

describe('AI use today', () => {
  it('shows each limit and the shared budget', async () => {
    mount(<AiUsageCard />, { 'GET /ai/usage': usage });
    expect(await screen.findByText('12 of 150')).toBeInTheDocument();
    expect(screen.getByText('25% used')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Shared AI budget' })).toHaveAttribute('aria-valuenow', '25');
  });

  it('says when the budget cannot be read instead of showing 0', async () => {
    mount(<AiUsageCard />, { 'GET /ai/usage': { ...usage, budget: { ...usage.budget, tokens: null, share: null } } });
    expect(await screen.findByText('Not known right now.')).toBeInTheDocument();
    expect(screen.queryByText(/% used/)).toBeNull();
  });

  it('says plainly when it is used up', async () => {
    mount(<AiUsageCard />, { 'GET /ai/usage': { ...usage, budget: { ...usage.budget, share: 1 } } });
    expect(await screen.findByText('Used up for today. Everything already made stays open.')).toBeInTheDocument();
  });
});

const timing: OwnTimingState = { status: 'not_enough', counted: 41, needed: 640, can_fit: false, in_use: false, result: null };
const result = { kept: true, enabled: true, reviews: 700, held_out: 140, loss_default: 0.412, loss_personal: 0.381, fitted_at: '' };

describe('own revision timing', () => {
  it('says how many reviews there are, and offers nothing yet', async () => {
    mount(<OwnTiming />, { 'GET /revision/personal': timing });
    expect(await screen.findByText('Not enough reviews yet: 41 of 640.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('starts the fit when there are enough', async () => {
    const ready = { ...timing, status: 'ready', counted: 700, can_fit: true };
    mount(<OwnTiming />, { 'GET /revision/personal': ready, 'POST /revision/personal/fit': { ...ready, status: 'working', can_fit: false } });
    await userEvent.click(await screen.findByRole('button', { name: 'Work out my timing' }));
    expect(await screen.findByText('Working it out. You can leave this page.')).toBeInTheDocument();
  });

  it('shows what the result is based on and can be switched off', async () => {
    const kept = { ...timing, status: 'kept', counted: 705, in_use: true, result };
    mount(<OwnTiming />, { 'GET /revision/personal': kept, 'PATCH /revision/personal': { ...kept, in_use: false } });
    expect(await screen.findByText(/Based on 700 reviews. Checked on the newest 140: error 0.381 \(yours\), 0.412 \(standard\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Use my own timing' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Use my own timing' })).not.toBeChecked());
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ enabled: false });
  });

  it('is honest when the standard timing is better', async () => {
    mount(<OwnTiming />, { 'GET /revision/personal': { ...timing, status: 'defaults_better', result: { ...result, kept: false, loss_personal: 0.44 } } });
    expect(await screen.findByText('The standard timing fits you better, so it stays.')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('articles at night', () => {
  it('is off until the student switches it on', async () => {
    const off = { enabled: false, level: 'moderate', language: 'en-IN', per_night: 4 };
    mount(<NightArticles />, { 'GET /syllabus/night-articles': off, 'PUT /syllabus/night-articles': (c: Call) => c.body });
    const toggle = await screen.findByRole('switch', { name: 'Prepare at night' });
    expect(toggle).not.toBeChecked();
    expect(screen.queryByLabelText('Level')).toBeNull();
    await userEvent.click(toggle);
    await userEvent.selectOptions(await screen.findByLabelText('Level'), 'easy');
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ ...off, enabled: true }, { ...off, enabled: true, level: 'easy' }]);
  });
});
