/** 17R: the Labs hub on screen: every lab opens at every level, and the student's own numbers change the result. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth } }));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';
import { LABS, labsForTopics } from '../features/labs/registry';
import { LEVELS } from '../features/labs/engine/spec';

const USER = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const topic = (id: string, title: string, subtopics: string[] = []) => ({ id, title, position: 0, status: 'not_started', subtopics: subtopics.map((s, i) => ({ id: `${id}-${i}`, title: s, position: i })) });
const SUBJECTS = { context_id: 'ctx', regulation: null, subjects: [{ id: 's1', name: 'Physics', syllabus: { version_id: 'v' }, archived_at: null }, { id: 's2', name: 'History', syllabus: { version_id: 'v' }, archived_at: null }] };
const unit = (n: number, title: string, topics: unknown[]) => ({ id: `u${n}`, number: n, title, hours: null, position: n - 1, completed: 0, topics });
const detail = (id: string, name: string, units: ReturnType<typeof unit>[]) => ({
  subject: { id, name, code: null, credits: null, description: null, archived_at: null }, versions: [],
  syllabus: { version: { id: 'v', version_no: 1, is_active: true }, units, outcomes: [], topic_count: units.flatMap((u) => u.topics).length, completed_count: 0 },
});
export const sent: { url: string; method: string; body: unknown }[] = [];

function answer(url: string, lang: string): unknown {
  if (url.endsWith('/users/me')) {
    return {
      identity: { id: USER, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
      profile: { id: USER, email: 'a@example.com', full_name: 'Asha', avatar_url: null, ui_language: lang, ai_language: 'en', onboarding_completed: true, created_at: '', updated_at: '' },
      active_context: { id: 'ctx', title: 'Class 11', level_name: 'School', programme_name: null, department_name: null, term: null },
    };
  }
  if (url.endsWith('/academics/contexts')) return [{ id: 'ctx', title: 'Class 11', is_active: true, archived_at: null }];
  if (url.endsWith('/subjects')) return SUBJECTS;
  if (url.endsWith('/subjects/s1')) return detail('s1', 'Physics', [unit(1, 'Mechanics', [topic('t1', 'Motion in a plane'), topic('t2', 'Waves')]), unit(2, 'Current', [topic('t3', 'Electricity', ["Ohm's law"])])]);
  if (url.endsWith('/subjects/s2')) return detail('s2', 'History', [unit(1, 'Modern history', [topic('t9', 'The French Revolution')])]);
  if (url.endsWith('/materials')) return { items: [{ id: 'm1', title: 'My physics notes' }], overview: {} };
  return [];
}

function mount(path: string, lang: 'en' | 'ta' | 'te' = 'en') {
  sent.length = 0;
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') sent.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
    if (init?.method === 'POST' && url.endsWith('/labs/events')) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(answer(url.split('?')[0], lang)), { status: 200 });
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
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: USER, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

const rawKeys = () => (document.body.textContent ?? '').match(/\blabs\.[a-z_.]+[a-z0-9_]/g) ?? [];

describe('every lab', () => {
  it.each(LABS.map((l) => l.id))('%s opens at all levels with all its words', async (id) => {
    for (const [i, level] of LEVELS.entries()) {
      const lang = (['en', 'ta', 'te', 'en'] as const)[i];
      for (const part of ['see', 'step', 'try']) {
        mount(`/labs/${id}?level=${level}&part=${part}`, lang);
        // Run My Mistake has its own flow of five steps in place of the tabs (labs-subnet.test.tsx walks through it)
        if (id === 'subnet') await waitFor(() => expect(document.querySelectorAll('nav ol button')).toHaveLength(5));
        else expect((await screen.findAllByRole('tab')).length).toBeGreaterThanOrEqual(3);
        await waitFor(() => expect(document.documentElement.lang).toBe(lang));
        expect(rawKeys()).toEqual([]);
        expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity|\[object/);
        cleanup();
      }
    }
  }, 60_000);
});

describe('trying things', () => {
  it('a slider changes the results, and a value outside the range is refused', async () => {
    mount('/labs/projectile?part=try');
    const speed = await screen.findByRole('textbox', { name: 'Speed' });
    const range = () => screen.getAllByText('Range').find((e) => e.tagName === 'DT')!.nextSibling!.textContent;
    expect(range()).toBe('40.82 m');
    fireEvent.change(speed, { target: { value: '40' } });
    expect(range()).toBe('163.3 m'); // twice the speed, four times the range
    fireEvent.change(speed, { target: { value: '9999' } });
    expect(screen.getByText('Type a number from 1 to 60.')).toBeInTheDocument();
    expect(range()).toBe('163.3 m');
  });

  it('says plainly when there is no answer', async () => {
    mount('/labs/lens?part=try&level=easy');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Object distance' }), { target: { value: '15' } });
    expect(await screen.findByText(/The object is at the focus/)).toBeInTheDocument();
  });

  it('keeps the last good formula when the typed one is not clear', async () => {
    mount('/labs/functions?part=try');
    const box = await screen.findByLabelText('Formula f(x)');
    const y = () => screen.getAllByText('New y').find((e) => e.tagName === 'DT')!.nextSibling!.textContent;
    expect(y()).toBe('4');
    fireEvent.change(box, { target: { value: 'x^3' } });
    expect(y()).toBe('8');
    fireEvent.change(box, { target: { value: 'alert(1)' } });
    expect(screen.getByText(/This formula is not clear/)).toBeInTheDocument();
    expect(y()).toBe('8');
  });

  it("balances the student's own equation and checks their numbers", async () => {
    mount('/labs/balance?part=try');
    const eq = await screen.findByLabelText('Equation');
    fireEvent.change(eq, { target: { value: 'Fe + O2 -> Fe2O3' } });
    expect(await screen.findByText('Not balanced yet.')).toBeInTheDocument();
    for (const [name, v] of [['Number in front of Fe', '4'], ['Number in front of O2', '3'], ['Number in front of Fe2O3', '2']]) fireEvent.change(screen.getByLabelText(name), { target: { value: v } });
    expect(screen.getByText('Balanced, with the smallest whole numbers.')).toBeInTheDocument();
    fireEvent.change(eq, { target: { value: 'H2 -> O2' } });
    expect(await screen.findByText(/cannot be balanced/)).toBeInTheDocument();
  });

  it('draws a molecule, counts its atoms, and explains a SMILES that is not clear', async () => {
    // jsdom has no canvas; the drawer only asks it how wide a letter is
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: (x: string) => ({ width: x.length * 6, actualBoundingBoxAscent: 6, actualBoundingBoxDescent: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 6 }) } as never);
    mount('/labs/molecule?part=try');
    const box = await screen.findByLabelText('SMILES');
    await waitFor(() => expect(screen.getByRole('img', { name: 'Ethanol' }).querySelectorAll('line, path, polygon').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Molar mass').find((e) => e.tagName === 'DT')!.nextSibling!.textContent).toBe('46.07 g/mol');
    fireEvent.change(box, { target: { value: 'C1CC' } });
    expect(await screen.findByText(/This SMILES is not clear/)).toBeInTheDocument();
  });

  it('steps through a sort of typed numbers', async () => {
    const user = userEvent.setup();
    mount('/labs/sorting?part=step');
    fireEvent.change(await screen.findByLabelText('Your numbers'), { target: { value: '3, 1, 2' } });
    expect(await screen.findByText('3 numbers to sort.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByText('Compare 1 and 3.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Last step' }));
    expect(screen.getByText('Sorted with 3 comparisons.')).toBeInTheDocument();
  });
});

describe('the hub', () => {
  it('shows both sections and starts on section 1: every topic of the syllabus in order, with its lab or a way to learn it', async () => {
    mount('/labs?subject=s1');
    expect(await screen.findByRole('tab', { name: 'From your syllabus' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Doubts from your notes' })).toHaveAttribute('aria-selected', 'false');
    const first = await screen.findByRole('region', { name: 'Unit 1: Mechanics' });
    expect(within(first).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Motion in a plane', 'Waves']);
    expect(within(screen.getByRole('region', { name: 'Unit 2: Current' })).getByRole('heading', { level: 3 })).toHaveTextContent('Electricity');
    const motion = screen.getByRole('listitem', { name: 'Motion in a plane' });
    expect(within(motion).getByRole('link', { name: /Projectile motion/ })).toHaveAttribute('href', '/labs/projectile?subject=s1');
    const waves = screen.getByRole('listitem', { name: 'Waves' });
    expect(within(waves).getByText('No simulation for this topic yet')).toBeInTheDocument();
    expect(within(waves).getByRole('link', { name: 'Read the article: Waves' })).toHaveAttribute('href', '/subjects/s1/topics/t2');
    expect(within(waves).getByRole('link', { name: 'Open in Practice: Waves' })).toHaveAttribute('href', '/practice?subject=s1&topic=t2');
    expect(within(screen.getByRole('listitem', { name: 'Electricity' })).getByRole('link', { name: /Resistors in a circuit/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Sorting/ })).toBeNull(); // a lab of no topic here is not listed
  });

  it('section 2 asks the tutor about a lab, from your notes', async () => {
    mount('/labs?subject=s1&section=2');
    expect(await screen.findByRole('link', { name: 'Ask AI Tutor: Projectile motion, Motion in a plane' }))
      .toHaveAttribute('href', '/assistant?subject=s1&topic=t1&section=2');
    expect(screen.getByRole('link', { name: 'Ask AI Tutor: Resistors in a circuit, Electricity' }))
      .toHaveAttribute('href', '/assistant?subject=s1&topic=t3&section=2');
    expect(screen.queryByText('No simulation for this topic yet')).toBeNull();
    expect(screen.queryByRole('link', { name: /Waves/ })).toBeNull(); // no lab, nothing to ask about here
  });

  it('shows every lab by discipline and finds one by a word', async () => {
    mount('/labs?view=all');
    expect(await screen.findByRole('heading', { name: 'Physics' })).toBeInTheDocument();
    expect(screen.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/labs/'))).toHaveLength(LABS.length);
    await userEvent.type(screen.getByLabelText('Search labs'), 'sorting');
    expect(screen.getByRole('link', { name: /Sorting/ })).toHaveAttribute('href', '/labs/sorting');
    expect(screen.queryByRole('heading', { name: 'Physics' })).toBeNull();
    // the only tabs are the two sections: no empty Explore tab
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['From your syllabus', 'Doubts from your notes']);
  });

  it('for a subject, shows only the labs of its topics, and says so when there are none', async () => {
    mount('/labs?subject=s1');
    const card = await screen.findByRole('link', { name: /Projectile motion/ });
    expect(card).toHaveAttribute('href', '/labs/projectile?subject=s1');
    expect(screen.getByRole('link', { name: /Resistors in a circuit/ })).toBeInTheDocument(); // named by a subtopic
    expect(screen.queryByRole('link', { name: /Sorting/ })).toBeNull();
    cleanup();
    mount('/labs?subject=s2');
    const topic = await screen.findByRole('listitem', { name: 'The French Revolution' });
    expect(within(topic).getByText('No simulation for this topic yet')).toBeInTheDocument();
    expect(screen.queryAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/labs/'))).toEqual([]);
  });

  it('the Labs tab of a subject shows the same labs', async () => {
    mount('/subjects/s1?tab=labs');
    expect(await screen.findByRole('heading', { name: 'Labs for Physics' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Projectile motion/ })).toHaveAttribute('href', '/labs/projectile?subject=s1');
    expect(screen.getByRole('tab', { name: 'Labs' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('link', { name: /Sorting/ })).toBeNull();
  });

  it('an unknown lab is an honest dead end', async () => {
    mount('/labs/warp_drive');
    expect(await screen.findByText('This lab does not exist.')).toBeInTheDocument();
  });

  it('opening a lab is noted once', async () => {
    mount('/labs/pendulum?subject=s1&level=easy');
    await screen.findByRole('heading', { name: 'Simple pendulum' });
    await waitFor(() => expect(sent.filter((s) => s.url.endsWith('/labs/events'))).toEqual([
      { url: '/api/v1/labs/events', method: 'POST', body: { lab_key: 'pendulum', event: 'opened', level: 'easy', subject_id: 's1' } }]));
  });
});

describe('labs for syllabus topics', () => {
  const ids = (...titles: string[]) => labsForTopics(titles).map((x) => x.lab.id).sort();
  it('matches real topic titles and stays quiet otherwise', () => {
    expect(ids('Motion in a Plane: projectile motion')).toEqual(['projectile']);
    expect(ids('Refraction by spherical surfaces, lenses, thin lens formula')).toEqual(['lens']);
    expect(ids('Binary search trees')).toEqual(['bst']);
    expect(ids('Linear search, Binary search')).toEqual(['searching']);
    expect(ids('Searching, sorting and priority queues')).toEqual(['heap', 'searching', 'sorting']);
    expect(ids('Simple linear regression and least squares')).toEqual(['regression']);
    expect(ids('Convolutional neural networks')).toEqual(['convolution']);
    expect(ids('Boolean algebra and logic gates')).toEqual(['logic']);
    expect(ids('நிகழ்தகவு')).toEqual(['probability']);
    expect(ids('ప్రక్షేపక చలనం')).toEqual(['projectile']);
    expect(ids('Logistic regression', 'Stack and heap memory', 'Load balancing', 'Functions of management', 'Hash functions', 'The French Revolution', 'Buffer management', 'Social relations')).toEqual([]);
  });
});
