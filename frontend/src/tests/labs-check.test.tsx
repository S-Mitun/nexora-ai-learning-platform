/** 17R part 3: predict, observe, explain; questions whose help fades; the notebook and the results. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }));

import { createQueryClient } from '../App';
import { ToastProvider } from '../components/ui/toast';
import { TooltipProvider } from '../components/ui/overlays';
import i18n from '../i18n';
import { num } from '../features/labs/engine/expr';
import { gaps, isRight, lessHelp, readNumber, veiled } from '../features/labs/engine/marking';
import { drawChange, drawQuestion } from '../features/labs/engine/model';
import { MODEL_LABS, modelLab } from '../features/labs/engine/modelLabs';
import { rng } from '../features/labs/engine/rng';
import { LEVELS } from '../features/labs/engine/spec';
import { TASKS } from '../features/labs/engine/tasks';
import { LabPage } from '../features/labs/LabPage';
import { LabsPage } from '../features/labs/LabsPage';
import type { Experiment } from '../features/labs/types';

const SEED = 5000; // Math.random is held at 0.5
let rows: Experiment[] = [];
let sent: { url: string; method: string; body: Record<string, unknown> | null }[] = [];
let failing = false;

function mount(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}><ToastProvider><TooltipProvider>
      <MemoryRouter initialEntries={[path]}><Routes><Route path="/labs" element={<LabsPage />} /><Route path="/labs/:labId" element={<LabPage />} /></Routes></MemoryRouter>
    </TooltipProvider></ToastProvider></QueryClientProvider>,
  );
}

const saved = (over: Partial<Experiment> = {}): Experiment => ({
  id: 'e1', lab_key: 'projectile', kind: 'experiment', level: 'moderate', title: 'Speed from 10 m/s to 20 m/s: Range', settings: { given: [{ what: 'angle', value: '45', unit: '°' }] },
  prediction: { choice: 'up' }, result: { what: 'range', unit: 'm', before: 10.2, after: 40.8, change: 'up' }, correct: true, explanation: null, checked_by: 'browser', subject_id: null,
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...over,
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  rows = [];
  sent = [];
  failing = false;
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const path = url.split('?')[0];
    if (method !== 'GET' && !path.endsWith('/events')) sent.push({ url: path, method, body });
    const reply = (x: unknown, status = 200) => new Response(x === null ? null : JSON.stringify(x), { status });
    if (path.endsWith('/events')) return reply(null, 204);
    if (failing && method !== 'GET') return reply({ error: { code: 'DOWN', message: 'The server is resting.' } }, 503);
    if (path.endsWith('/labs/experiments') && method === 'POST') { const e = { ...saved(), ...body, id: `e${rows.length + 1}` }; rows.unshift(e); return reply({ experiment: e }, 201); }
    if (path.endsWith('/labs/experiments')) { const key = new URL(url, 'http://x').searchParams.get('lab_key'); return reply({ experiments: rows.filter((r) => !key || r.lab_key === key), next_before: null }); }
    if (path.includes('/labs/experiments/') && method === 'PATCH') { const e = rows.find((r) => path.endsWith(r.id))!; Object.assign(e, body); return reply({ experiment: e }); }
    if (path.includes('/labs/experiments/') && method === 'DELETE') { rows = rows.filter((r) => !path.endsWith(r.id)); return reply(null, 204); }
    if (path.endsWith('/labs/results')) {
      const share = (k: string) => { const m = rows.filter((r) => r.kind === k); return { total: m.length, right: m.filter((r) => r.correct).length }; };
      return reply({ saved: rows.length, predictions: share('experiment'), questions: share('question'), own_questions: { total: 0, right: 0 }, labs: rows.length ? [{ lab_key: 'projectile', saved: rows.length, last: rows[0].created_at, predictions: share('experiment'), questions: share('question') }] : [] });
    }
    // the Labs hub opens on a subject that has a syllabus (without one it asks for the syllabus first)
    if (path.endsWith('/subjects')) return reply({ context_id: 'c', regulation: null, subjects: [{ id: 's1', name: 'Physics', syllabus: { version_id: 'v' } }] });
    return reply({ context_id: 'c', regulation: null, subjects: [] });
  }));
});
afterEach(() => { vi.restoreAllMocks(); });

describe('marking', () => {
  it('reads numbers strictly and states its tolerance', () => {
    expect(['3.5', ' -2 ', '1e3', '.5', '−4', '1,000', '2x', '', 'abc', '1e999'].map(readNumber)).toEqual([3.5, -2, 1000, 0.5, -4, null, null, null, null, null]);
    expect([isRight(40.8, 40.816, false, 0.01), isRight(39, 40.816, false, 0.01), isRight(5, 5, true, 0.01), isRight(5.01, 5, true, 0.01), isRight(0.004, 0, false, 0.01)]).toEqual([true, false, true, false, true]);
    expect([lessHelp('full'), lessHelp('partial'), lessHelp('own')]).toEqual(['partial', 'own', 'own']);
  });

  it('gaps grow from the end, and no later line gives a gap away', () => {
    const tasks = [
      ...MODEL_LABS.flatMap((l) => LEVELS.flatMap((level) => [1, 2, 3].map((s) => drawQuestion(l, level, rng(s))))),
      ...Object.values(TASKS).flatMap((make) => LEVELS.flatMap((level) => [1, 2, 3].map((s) => make(level, rng(s))))),
    ];
    for (const q of tasks) {
      const n = q.steps.length;
      const hidden = gaps(q.steps, 'partial');
      expect(gaps(q.steps, 'full').size).toBe(0);
      expect(gaps(q.steps, 'own').size).toBe(n);
      expect(hidden.has(n - 1)).toBe(true); // the answer itself is always asked
      if (n > 1) expect(hidden.has(0)).toBe(false);
      const lines = veiled(q, hidden);
      const first = Math.min(...hidden);
      lines.forEach((l, i) => { if (i > first) expect(l.filled).toBeUndefined(); });
    }
  });
});

describe('predict, observe, explain', () => {
  it('asks first, shows what really happens, and saves it with the explanation', async () => {
    const user = userEvent.setup();
    const task = drawChange(modelLab('pendulum')!, 'easy', rng(SEED));
    mount('/labs/pendulum?level=easy&part=check&subject=s1');
    const run = await screen.findByRole('button', { name: 'Run the experiment' });
    expect(run).toBeDisabled(); // no answer before a prediction
    expect(screen.queryByText('What happened', { exact: false })).toBeNull();
    const wrong = task.change === 'up' ? 'It goes down' : 'It goes up';
    await user.click(screen.getByRole('radio', { name: wrong }));
    await user.click(run);
    expect(screen.getByText(/Not what you expected/)).toBeInTheDocument();
    expect(screen.getAllByText(num(task.after), { exact: false }).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText('Why do you think this happened?'), 'A longer string swings slowly.');
    await user.click(screen.getByRole('button', { name: 'Save to my experiments' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({
      lab_key: 'pendulum', level: 'easy', kind: 'experiment', correct: false, subject_id: 's1', explanation: 'A longer string swings slowly.',
      prediction: { choice: task.change === 'up' ? 'down' : 'up' }, result: { before: task.before, after: task.after, change: task.change },
    });
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeDisabled();
  });

  it('at higher levels a number is needed too, and a right direction with a wrong number is only half', async () => {
    const user = userEvent.setup();
    const task = drawChange(modelLab('projectile')!, 'difficult', rng(SEED));
    mount('/labs/projectile?level=difficult&part=check');
    await user.click(await screen.findByRole('radio', { name: { up: 'It goes up', down: 'It goes down', same: 'It stays the same' }[task.change] }));
    await user.click(screen.getByRole('button', { name: 'Run the experiment' }));
    expect(screen.getByText('Type a number.')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: /Your number after the change/ }), String(task.after * 3));
    await user.click(screen.getByRole('button', { name: 'Run the experiment' }));
    expect(screen.getByText('Right direction, but the number was off.')).toBeInTheDocument();
  });

  it("guesses a number for the student's own list", async () => {
    const user = userEvent.setup();
    mount('/labs/sorting?level=easy&part=try');
    fireEvent.change(await screen.findByLabelText('Your numbers'), { target: { value: '4, 3, 2, 1' } });
    await user.click(screen.getByRole('tab', { name: 'Check it' }));
    expect(await screen.findByText('4, 3, 2, 1')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your number'), '6');
    await user.click(screen.getByRole('button', { name: 'Run the experiment' }));
    expect(screen.getByText('Your prediction was right.')).toBeInTheDocument(); // 3 + 2 + 1
  });

  it('keeps the work on screen when saving fails', async () => {
    const user = userEvent.setup();
    failing = true;
    mount('/labs/searching?level=easy&part=check');
    await user.type(await screen.findByLabelText('Your number'), '1');
    await user.click(screen.getByRole('button', { name: 'Run the experiment' }));
    await user.click(screen.getByRole('button', { name: 'Save to my experiments' }));
    expect(await screen.findByText('The server is resting.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save to my experiments' })).toBeEnabled();
  });
});

describe('lab questions', () => {
  it('fade from the full working to gaps to your own answer, and save what was answered', async () => {
    const user = userEvent.setup();
    const task = drawQuestion(modelLab('circuit')!, 'moderate', rng(SEED + 5000));
    mount('/labs/circuit?level=moderate&part=check');
    await user.click(await screen.findByRole('tab', { name: 'Lab questions' }));
    expect(screen.getByText('Read the full working first.')).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(`= ?$|${num(task.answer).replace('.', '\\.')}`)).length).toBeGreaterThan(0);
    expect(sent).toHaveLength(0); // reading is not a result

    await user.click(screen.getByRole('button', { name: 'Next, with less help' }));
    const hidden = [...gaps(task.steps, 'partial')];
    const boxes = screen.getAllByLabelText(/^Missing number/);
    expect(boxes).toHaveLength(hidden.length);
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getAllByText('Type a number.').length).toBe(hidden.length); // empty gaps are not marked wrong
    for (const [i, box] of boxes.entries()) await user.type(box, String(task.steps[hidden[i]].value));
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByText(/Correct\./)).toBeInTheDocument();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ kind: 'question', help: 'partial', correct: true, lab_key: 'circuit', result: { answer: task.answer, gaps: hidden.length, gaps_right: hidden.length } });

    await user.click(screen.getByRole('button', { name: 'Next, with less help' }));
    expect(screen.getByText(/Work it out yourself/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Missing number/)).toBeNull();
    await user.type(screen.getByLabelText('Your answer'), '123456');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByText(/Not yet\./)).toBeInTheDocument();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body).toMatchObject({ help: 'own', correct: false });
  });

  it('every lab can ask, at every level', async () => {
    for (const id of [...MODEL_LABS.map((l) => l.id), ...Object.keys(TASKS)]) {
      mount(`/labs/${id}?level=advanced&part=check`);
      const tab = await screen.findByRole('tab', { name: 'Lab questions' });
      fireEvent.click(tab);
      expect(await screen.findByText('Read the full working first.')).toBeInTheDocument();
      expect((document.body.textContent ?? '').match(/\blabs\.[a-z_.]+/g)).toBeNull();
      expect(document.body.textContent).not.toMatch(/NaN|undefined|\[object/);
      cleanup();
    }
  }, 60_000);
});

describe('the notebook', () => {
  it('is empty until something is saved, and says how to begin', async () => {
    mount('/labs?view=mine');
    expect(await screen.findByText('No experiments yet.')).toBeInTheDocument();
    // experiments saved from All labs or a direct link have no subject: they are listed with the hub's subject
    expect(vi.mocked(fetch).mock.calls.map(([u]) => String(u)).find((u) => u.includes('/labs/experiments?'))).toMatch(/subject_id=s1.*unfiled=true/);
    cleanup();
    mount('/labs?view=results');
    expect(await screen.findByText('No results yet.')).toBeInTheDocument();
  });

  it('shows what was predicted and what happened, and lets the student edit and delete', async () => {
    const user = userEvent.setup();
    rows = [saved(), saved({ id: 'e2', lab_key: 'sorting', kind: 'question', help: 'own', correct: false, title: 'Comparisons', prediction: { number: 4 }, result: { what: 'comparisons', answer: 6 }, checked_by: 'server' })];
    mount('/labs?view=mine');
    const first = (await screen.findByText('Speed from 10 m/s to 20 m/s: Range')).closest('li')!;
    expect(within(first).getByText('Predicted right')).toBeInTheDocument();
    expect(within(first).getByText('10.2', { exact: false })).toBeInTheDocument();
    const second = screen.getByRole('heading', { name: 'Comparisons' }).closest('li')!;
    expect(within(second).getByText('Wrong')).toBeInTheDocument();
    expect(within(second).getByText('Checked by the server')).toBeInTheDocument();
    await user.click(within(first).getByRole('button', { name: 'Edit explanation' }));
    await user.type(within(first).getByRole('textbox', { name: 'Your explanation' }), 'Speed squared.');
    await user.click(within(first).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Speed squared.')).toBeInTheDocument();
    await user.click(within(second).getByRole('button', { name: 'Delete' }));
    expect(sent.filter((s) => s.method === 'DELETE')).toHaveLength(0); // asks first
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Comparisons' })).toBeNull());
    expect(rows).toHaveLength(1);
  });

  it('counts results from saved work and says how many', async () => {
    rows = [saved(), saved({ id: 'e2', correct: false }), saved({ id: 'e3', kind: 'question', correct: true })];
    mount('/labs?view=results');
    expect(await screen.findByText('Counted from 3 saved results.')).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.map(([u]) => String(u)).find((u) => u.includes('/labs/results'))).toMatch(/subject_id=s1.*unfiled=true/);
    expect(screen.getAllByText('1 of 2').length).toBeGreaterThan(0);
    expect(screen.getByText('None yet')).toBeInTheDocument(); // no question without help yet
  });
});
