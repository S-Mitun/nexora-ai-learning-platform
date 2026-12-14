import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() }), removeChannel: vi.fn() },
}));

import { AppProviders, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';
import { CheckerTab } from '../features/checker/CheckerTab';
import { FormulaSheet, sheetMarkdown } from '../features/checker/FormulaSheet';
import type { FormulaRow } from '../features/checker/hooks';

type Call = { url: string; method: string; body: Record<string, unknown> };
let calls: Call[] = [];
let reply: (path: string, method: string, body: Record<string, unknown>) => { status?: number; body: unknown } | undefined;

function mount(ui: React.ReactNode) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    calls.push({ url, method, body });
    const path = url.split('?')[0].replace('/api/v1', '');
    const own = reply(path, method, body);
    if (own) return new Response(own.status === 204 ? null : JSON.stringify(own.body), { status: own.status ?? 200 });
    const out = path === '/checker/history' ? { checks: [] } : path === '/formulas' ? { formulas: [] }
      : path === '/subjects' ? { subjects: [{ id: 's1', name: 'Physics' }] } : {};
    return new Response(JSON.stringify(out), { status: 200 });
  }));
  return render(
    <AppProviders client={createQueryClient()}><MemoryRouter future={ROUTER_FUTURE}>{ui}</MemoryRouter></AppProviders>,
  );
}

beforeEach(async () => {
  reply = () => undefined;
  await i18n.changeLanguage('en');
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: 'u', email: 'a@b.c', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

const row = (over: object) => ({ conditions: [], read: null, ...over });

describe('Derivation checker', () => {
  it('shows the three results, with an example to try and the reason when nothing can be said', async () => {
    const user = userEvent.setup();
    reply = (p) => (p === '/checker/steps' ? { body: { id: 'c1', givens: [], all_follow: false, names: ['a', 'x'], lines: [
      row({ no: 1, text: 'a x = a b', read: 'a * x = a * b', result: 'start' }),
      row({ no: 2, text: 'x = b', read: 'x = b', result: 'fails', example: { values: { a: '0', b: '2', x: '3' }, now: [{ left: '3', right: '2' }],
        before: [{ line: 'a x = a b', sides: [{ left: '0', right: '0' }] }] } }),
      row({ no: 3, text: '(x^2-1)/(x-1)', result: 'follows', tested: 40, conditions: [{ kind: 'nonzero', text: 'x - 1' }] }),
      row({ no: 4, text: '= y', result: 'unsure', reason: 'no_proof', tested: 41 }),
    ] } } : undefined);
    mount(<CheckerTab subjectId="s1" />);
    await user.type(screen.getByLabelText('Your steps'), 'a x = a b{enter}x = b{enter}');
    await user.type(screen.getByLabelText('What is given (if any)'), 'b = 2');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Does not follow')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ lines: ['a x = a b', 'x = b'], givens: ['b = 2'], assume: {}, words: {}, subject_id: 's1' });
    expect(screen.getByText('Try a = 0, b = 2, x = 3.')).toBeInTheDocument();
    expect(screen.getByText('This line: the left side is 3, the right side is 2.')).toBeInTheDocument();
    expect(screen.getByText('Only where x - 1 is not 0.')).toBeInTheDocument();
    expect(screen.getByText(/It fits at 41 test points, but no proof was found/)).toBeInTheDocument();
    // the student knows that a is not 0: one press says so and checks again
    await user.click(screen.getByRole('button', { name: 'a can not be 0: check again' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').at(-1)!.body.assume).toEqual({ a: 'not_zero' }));
    await user.selectOptions(screen.getByLabelText('x'), 'positive');
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').at(-1)!.body.assume).toEqual({ a: 'not_zero', x: 'positive' }));
  }, 15_000);

  it('asks what a short word means instead of guessing', async () => {
    const user = userEvent.setup();
    reply = (p, _m, body) => (p === '/checker/steps' ? { body: { givens: [], all_follow: false, names: [], lines: [
      row((body.words as Record<string, string>).ma ? { no: 1, text: 'F = ma', read: 'F = m * a', result: 'start' }
        : { no: 1, text: 'F = ma', result: 'unsure', reason: 'unreadable', code: 'ambiguous_name', detail: 'ma' })] } } : undefined);
    mount(<CheckerTab />);
    await user.type(screen.getByLabelText('Your steps'), 'F = ma');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('What is ma here?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'm × a' }));
    expect(await screen.findByText('Read as: F = m * a')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body.words).toEqual({ ma: 'split' });
  });

  it('opens an earlier check with its lines and result', async () => {
    const user = userEvent.setup();
    const saved = { id: 'c9', kind: 'steps', title: 'x^2 = 9', created_at: new Date().toISOString() };
    reply = (p) => (p === '/checker/history' ? { body: { checks: [saved] } } : p === '/checker/history/c9' ? { body: { check: { ...saved,
      input: { lines: ['x^2 = 9', 'x = ±3'], givens: [], assume: {}, words: {} },
      result: { givens: [], names: ['x'], all_follow: true, lines: [row({ no: 1, text: 'x^2 = 9', result: 'start' }), row({ no: 2, text: 'x = ±3', result: 'follows' })] } } } } : undefined);
    mount(<CheckerTab />);
    await user.click(await screen.findByRole('button', { name: 'x^2 = 9' }));
    expect(await screen.findByText('Every step follows.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your steps')).toHaveValue('x^2 = 9\nx = ±3');
  });
});

describe('Number checker', () => {
  it('lists the letters, then judges value, figures and unit apart', async () => {
    const user = userEvent.setup();
    reply = (p) => {
      if (p === '/formulas/preview') return { body: { read: 'v = s / t', latex: 'v = \\frac{s}{t}', names: ['s', 't', 'v'], error: null, ask: null, units: { status: 'not_given' } } };
      if (p === '/checker/number') return { body: { id: 'n1', asked: 'v', value: { status: 'wrong', right: '20', in: 'm/s', slip: 'units_not_changed' },
        unit: { status: 'ok', wanted: 'm s^-1' }, figures: { status: 'too_many', yours: [3, 3], wanted: [2, 2] },
        work: { formula: 'v = s / t', latex: 'v = \\frac{s}{t}', result: '20', result_unit: 'm s^-1', celsius: [],
          values: [{ symbol: 's', given: '36', si: '36000', si_unit: 'm' }, { symbol: 't', given: '0.5', si: '1800', si_unit: 's' }] } } };
      return undefined;
    };
    mount(<CheckerTab />);
    await user.click(screen.getByRole('button', { name: 'Check a worked number' }));
    await user.type(screen.getByLabelText('Formula'), 'v = s/t');
    await user.tab();
    await waitFor(() => expect(screen.getByLabelText('Letter 2')).toHaveValue('t'));
    await user.type(screen.getByLabelText('Value 1'), '36');
    await user.type(screen.getByLabelText('Unit 1'), 'km');
    await user.type(screen.getByLabelText('Value 2'), '0.50');
    await user.type(screen.getByLabelText('Unit 2'), 'h');
    await user.type(screen.getByLabelText('Your answer'), '72.0');
    await user.type(screen.getByLabelText('Its unit'), 'm/s');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('You get your number when the units are not changed first.')).toBeInTheDocument();
    expect(screen.getByText('It should be 20 m/s.')).toBeInTheDocument();
    expect(screen.getByText('Right unit.')).toBeInTheDocument();
    expect(screen.getByText('You gave 3. The given values allow only 2.')).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/checker/number'))!.body).toEqual({ formula: 'v = s/t', answer: '72.0', unit: 'm/s', subject_id: null,
      values: [{ symbol: 's', value: '36', unit: 'km', exact: false }, { symbol: 't', value: '0.50', unit: 'h', exact: false }] });
  }, 15_000);

  it('says in plain words why a sum cannot be checked', async () => {
    const user = userEvent.setup();
    reply = (p) => (p === '/checker/number' ? { status: 422, body: { error: { code: 'CANNOT_CHECK', message: 'x', details: { code: 'value_missing', detail: 'a, t' } } } } : undefined);
    mount(<CheckerTab />);
    await user.click(screen.getByRole('button', { name: 'Check a worked number' }));
    await user.type(screen.getByLabelText('Formula'), 'v = u + a*t');
    await user.type(screen.getByLabelText('Your answer'), '5');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Give a value for: a, t')).toBeInTheDocument();
  });
});

const formula = (over: Partial<FormulaRow>): FormulaRow => ({ id: 'f1', subject_id: 's1', topic_id: null, name: 'Second law', formula: 'F = m*a', latex: 'F = m a',
  words: {}, symbols: [{ symbol: 'F', meaning: 'force', unit: 'N' }], units: { status: 'match', left: 'kg m s^-2 (N)', right: 'kg m s^-2 (N)' }, origin: 'page',
  material_id: 'm1', page_no: 3, page_text: 'F = ma', file: 'Motion', created_at: '', ...over });

describe('Formula sheet', () => {
  it('shows each formula with its unit check and the page it came from', async () => {
    reply = (p) => (p === '/formulas' ? { body: { formulas: [formula({}),
      formula({ id: 'f2', name: '', formula: 'p = m*v', latex: 'p = m v', symbols: [], units: { status: 'not_given', missing: ['m', 'p', 'v'] }, origin: 'mine', material_id: null, page_no: null, file: null }),
      formula({ id: 'f3', name: 'Wrong', formula: 'F = m*v', units: { status: 'mismatch', code: 'sides', detail: '', left: 'kg m s^-2 (N)', right: 'kg m s^-1' } })] } } : undefined);
    mount(<FormulaSheet />);
    expect(await screen.findByText('Units fit: kg m s^-2 (N)')).toBeInTheDocument();
    expect(screen.getByText('Units not given: m, p, v')).toBeInTheDocument();
    expect(screen.getByText('Units do not fit: kg m s^-2 (N) on the left, kg m s^-1 on the right')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Motion · page 3/ })[0]).toHaveAttribute('href', expect.stringContaining('open=m1'));
    expect(screen.getByText('Added by you')).toBeInTheDocument();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await userEvent.setup().click(screen.getByRole('button', { name: /Print/ }));
    expect(print).toHaveBeenCalled();
  });

  it('adds a formula found on a page: the student says what ma is and gives the units', async () => {
    const user = userEvent.setup();
    reply = (p, m, body) => {
      if (p === '/formulas/found') return { body: { pages_read: 4, next_offset: null, found: [{ text: 'F = ma', read: null, latex: null, names: [], error: { code: 'ambiguous_name', detail: 'ma' }, ask: 'ma',
        pages: [{ material_id: 'm1', page_no: 3, file: 'Motion' }] }] } };
      if (p === '/formulas/preview') return { body: (body.words as Record<string, string>).ma
        ? { read: 'F = m * a', latex: 'F = m a', names: ['F', 'a', 'm'], error: null, ask: null, units: { status: 'not_given', missing: ['F', 'a', 'm'] } }
        : { read: null, latex: null, names: [], error: { code: 'ambiguous_name', detail: 'ma' }, ask: 'ma', units: { status: 'not_readable' } } };
      return p === '/formulas' && m === 'POST' ? { status: 201, body: { formula: formula({}) } } : undefined;
    };
    mount(<FormulaSheet subjectId="s1" />);
    expect(await screen.findByText('No formulas yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Find on my pages' }));
    expect(await screen.findByText('4 pages with a formula sign were read.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add: F = ma' }));
    const box = await screen.findByRole('dialog');
    expect(within(box).getByText('On the page: F = ma (Motion, page 3)')).toBeInTheDocument();
    await user.click(await within(box).findByRole('button', { name: 'm × a' }));
    await user.type(await within(box).findByLabelText('Unit of F'), 'N');
    await user.type(within(box).getByLabelText('Meaning of F'), 'force');
    await user.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/formulas'))).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/formulas'))!.body).toMatchObject({ formula: 'F = ma', subject_id: 's1', words: { ma: 'split' },
      material_id: 'm1', page_no: 3, page_text: 'F = ma', symbols: [{ symbol: 'F', meaning: 'force', unit: 'N' }, { symbol: 'a' }, { symbol: 'm' }] });
  }, 15_000);

  it('exports Markdown with the formula, the letters, the page and the unit check', () => {
    const text = sheetMarkdown('Formula sheet: Physics', [formula({}), formula({ name: '', latex: null, formula: 'sum of x', symbols: [], origin: 'mine' })],
      { page: (r) => `${r.file} · page ${r.page_no}`, mine: 'Added by you', units: (u) => u.status });
    expect(text).toBe('# Formula sheet: Physics\n\n## Second law\n\n$$F = m a$$\n\n- F: force (N)\n\n_Motion · page 3 · match_\n\n`sum of x`\n\n_Added by you · match_\n');
  });
});
