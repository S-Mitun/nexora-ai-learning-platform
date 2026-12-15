/** 23R: each hub's first screen asks the server only for its own things, and not too often. A hub that quietly loads
 * another hub's data makes every page slower on a slow connection and breaks when that other hub has a problem. */
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn(), getUserIdentities: vi.fn() }));
const channel = vi.hoisted(() => ({ on: vi.fn(), subscribe: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => channel, removeChannel: vi.fn() },
}));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const subject = { id: 's1', context_id: 'ctx', name: 'Data Structures', code: 'CS3301', description: null, credits: null, color: null,
  position: 0, archived_at: null, created_at: '2026-12-01T00:00:00Z', syllabus: { version_id: 'v1', version_no: 1, units: 0, topics: 0 } };
const context = { id: 'ctx', title: 'CSE · Sem 5', level_name: 'UG', programme_name: 'B.E.', department_name: 'CSE', term: 5, term_kind: 'semester',
  institution: null, curriculum_name: null, is_active: true, archived_at: null, created_at: '2026-12-01T00:00:00Z', level_code: 'ug', stream: null, regulation: 'R2021' };
const settings = { reminders_enabled: true, reminder_time: '18:00:00', timezone: 'Asia/Kolkata', new_per_day: 20, retention: 0.9 };

/** What the server says to a student who has just started: real shapes, nothing in them. */
const ANSWERS: [RegExp, unknown][] = [
  [/^\/users\/me$/, { identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
    profile: { id: UID, email: 'a@example.com', full_name: 'Asha', avatar_url: null, ui_language: 'en', ai_language: 'en', ai_level: 'detailed', ai_mode: 'grounded',
      onboarding_completed: true, created_at: '', updated_at: '' }, active_context: context }],
  [/^\/users\/me\/preferences$/, { visual: true, auditory: true, kinesthetic: true }],
  [/^\/users\/me\/security$/, { available: true, has_password: true, sessions: [], providers: ['google'] }],
  [/^\/users\/me\/data-settings$/, { trash_notice_seen: true, trash_purge: false, trash_days: 30, trash_starts_at: null, chat_keep_months: null, chat_starts_at: null }],
  [/^\/ai\/usage$/, { activities: [], budget: { tokens: 0, limit: 1, share: 0, calls: 0 }, resets_at: '2026-12-14T18:30:00Z' }],
  [/^\/academics\/contexts$/, [context]],
  [/^\/notifications$/, { items: [], unread: 0 }],
  [/^\/jobs$/, { jobs: [], counts: { queued: 0, running: 0, done: 0, failed: 0 } }],
  [/^\/subjects$/, { context_id: 'ctx', regulation: 'R2021', subjects: [subject] }],
  [/^\/subjects\/s1$/, { subject, versions: [], syllabus: null }],
  [/^\/workspace\/home$/, { context, summary: { events_total: 0, events_7d: 0, active_days_30: 0, last_activity_at: null, daily: [], by_type: [], subjects: [] },
    recent_activity: [], curriculum: [], other_contexts: [] }],
  [/^\/workspace\/activity$/, { items: [], next_before: null }],
  [/^\/workspace\/calendar$/, { daily: [], groups: [], years: [], from: '2025-12-14', to: '2026-12-14', total: 0 }],
  [/^\/materials$/, { items: [], overview: { total: 0, unmapped: 0, no_subject: 0, needs_review: 0, subjects: [] } }],
  [/^\/materials\/review$/, []],
  [/^\/materials\/overview$/, { total: 0, unmapped: 0, no_subject: 0, needs_review: 0, subjects: [] }],
  [/^\/assistant\/chats$/, { chats: [] }],
  [/^\/notes\/overview$/, { total: 0, ai: 0, mine: 0, last_at: null, subjects: [] }],
  [/^\/notes$/, { notes: [] }],
  [/^\/practice\/overview$/, { unfinished: [], recent: [], subjects: [], bank: { total: 0, unanswered: 0 }, mistakes: 0 }],
  [/^\/revision\/overview$/, { counts: { total: 0, due: 0, new_waiting: 0, new_today: 0, learning: 0, review: 0, suspended: 0, difficult: 0, mature: 0, reviewed_today: 0 },
    next_due: null, streak: 0, settings, collections: [] }],
  [/^\/pathways\/next$/, { suggestions: [], basis: { topics: 0, done: 0, answers: 0, due: 0, files: 0, min_answers: 5, level_answers: 0 } }],
  [/^\/labs\/relevant$/, { topics: [] }],
  [/^\/gaps$/, { subject: { id: 's1', name: 'Data Structures', has_syllabus: false }, units: [], topics: 0, counts: {}, alone: {}, helped: {}, next: null, rules: { min_answers: 3, fix_days: 2 } }],
  [/^\/revision\/settings$/, settings],
  [/^\/revision\/personal$/, { status: 'not_enough', counted: 0, needed: 640, can_fit: false, in_use: false, result: null }],
];
let asked: string[] = [];

function open(path: string) {
  asked = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    const route = url.replace('/api/v1', '').split('?')[0];
    asked.push(route);
    const found = ANSWERS.find(([pattern]) => pattern.test(route));
    return new Response(JSON.stringify(found ? found[1] : {}), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter>
    </AppProviders>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  auth.getUserIdentities.mockResolvedValue({ data: { identities: [] }, error: null });
  await i18n.changeLanguage('en');
});

/** What every page needs: who you are, your courses (the switcher), the bell, and the two ticks of the menu
 * (a subject with a syllabus, at least one file). */
const SHELL = ['/users/me', '/academics/contexts', '/notifications', '/subjects', '/materials'];

describe('each hub loads only its own endpoints', () => {
  // the subject list fills the pickers of Notes, Practice and Revision,
  // and the chosen subject brings its units and topics (/subjects/s1)
  it.each([
    // Home is the overview of the day: today's practice, revision and the topic to fix next are its own content
    ['/', ['/workspace/home', '/practice/overview', '/revision/overview', '/subjects', '/gaps', '/pathways/next']],
    ['/pathways', ['/pathways/next', '/subjects']],
    ['/labs', ['/subjects', '/subjects/s1', '/labs/designs']], // every topic of the syllabus, its lab, the labs made for it
    ['/subjects', ['/subjects']],
    ['/subjects?tab=files', ['/materials', '/materials/overview', '/materials/review', '/jobs', '/subjects']],
    ['/assistant', ['/assistant/chats', '/materials', '/materials/overview', '/subjects', '/subjects/s1']], // the subject's topics, which files to ask about
    ['/notes', ['/subjects', '/subjects/s1']], // every syllabus topic, to read its article (your own notes are in section 2)
    ['/practice', ['/practice/overview', '/subjects', '/subjects/s1']],
    ['/revision', ['/revision/overview', '/subjects', '/subjects/s1']],
    ['/progress', ['/analytics/overview', '/workspace/home', '/subjects']], // what you know (21R); home names the course
    ['/progress?tab=activity', ['/workspace/home', '/workspace/activity', '/workspace/calendar']],
    ['/gaps', ['/gaps', '/subjects']],
    ['/settings/account', ['/ai/usage']],
    ['/settings/academics', ['/users/me/preferences']],
    ['/settings/notifications', ['/revision/settings', '/revision/personal']],
    ['/settings/security', ['/users/me/security']],
    ['/settings/data', ['/users/me/data-settings']],
  ])('%s', async (path, own) => {
    open(path);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(asked).toEqual(expect.arrayContaining([...SHELL, ...own.slice(0, 1)])));
    await new Promise((r) => setTimeout(r, 300)); // anything that loads after the first answers
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(asked.filter((a) => !SHELL.includes(a) && !own.includes(a))).toEqual([]); // nothing of another hub
    expect(asked.filter((a, i) => asked.indexOf(a) !== i)).toEqual([]); // nothing asked twice
    expect(asked.length).toBeLessThanOrEqual(11); // the budget for a first screen, the shell's five included
  });
});
