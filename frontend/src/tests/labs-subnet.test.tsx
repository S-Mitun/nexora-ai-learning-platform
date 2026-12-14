/** Run My Mistake on screen: try, run, name it, fix, prove. Also without a server, and by keyboard alone. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }));

import { createQueryClient } from '../App';
import { ToastProvider } from '../components/ui/toast';
import { TooltipProvider } from '../components/ui/overlays';
import i18n from '../i18n';
import { rng } from '../features/labs/engine/rng';
import { LEVELS } from '../features/labs/engine/spec';
import { drawTask, keyOf, FIELDS, type SubnetAnswer } from '../features/labs/engine/subnetTasks';
import { LabPage } from '../features/labs/LabPage';
import { MyExperiments } from '../features/labs/Notebook';

const SEED = 5000; // Math.random is held at 0.5
type Body = Record<string, unknown> & { settings: { task: { kind: string }; step: string }; prediction: { answer: SubnetAnswer }; result: Record<string, unknown> };
let sent: Body[] = [];
let server: 'up' | 'down' | 'error' = 'up';
let rows: unknown[] = [];
let reduced = true;

function mount(path = '/labs/subnet') {
  return render(
    <QueryClientProvider client={createQueryClient()}><ToastProvider><TooltipProvider>
      <MemoryRouter initialEntries={[path]}><Routes><Route path="/mine" element={<MyExperiments />} /><Route path="/labs/:labId" element={<LabPage />} /></Routes></MemoryRouter>
    </TooltipProvider></ToastProvider></QueryClientProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  sent = []; rows = []; server = 'up'; reduced = true;
  vi.restoreAllMocks();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduced-motion'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    if (server === 'down') throw new TypeError('Failed to fetch');
    const reply = (x: unknown, status = 200) => new Response(x === null ? null : JSON.stringify(x), { status });
    if (url.endsWith('/labs/events')) return reply(null, 204);
    if (init?.method === 'POST') {
      if (server === 'error') return reply({ error: { code: 'DOWN', message: 'x' } }, 503);
      sent.push(JSON.parse(String(init.body)));
      return reply({ experiment: { id: 'e1' } }, 201);
    }
    return reply({ experiments: rows, next_before: null });
  }));
});

const step = (name: string) => screen.getByRole('region', { name });
const shownLines = (where: HTMLElement) => within(within(where).getByRole('list', { name: 'What happens, line by line' })).getAllByRole('listitem').map((l) => l.textContent);
async function tryWith(size: string) {
  await userEvent.click(await screen.findByRole('button', { name: size }));
  await userEvent.click(screen.getByRole('button', { name: 'Run my answer' }));
}
async function toProve(path?: string) {
  mount(path);
  await userEvent.click(await screen.findByRole('button', { name: 'Step 5: Prove' }));
  return step('Prove');
}
function typeIn(where: HTMLElement, values: string[]) {
  within(where).getAllByRole('textbox').forEach((box, i) => fireEvent.change(box, { target: { value: values[i] } }));
  fireEvent.click(within(where).getByRole('button', { name: 'Check my answer' }));
}

describe('try, run, name it, fix', () => {
  it("runs the student's own /26 until computer 63 fails, names the mistake, and the slider fixes it", async () => {
    mount();
    expect(await screen.findByText('A department has 63 computers. Which network size fits?')).toBeInTheDocument();
    for (const n of ['Step 2: Run', 'Step 3: Name it', 'Step 4: Fix']) expect(screen.getByRole('button', { name: n })).toBeDisabled();
    await tryWith('/26');
    expect(shownLines(step('Run'))).toEqual([
      '192.168.10.0/26 has 64 addresses: 192.168.10.0 to 192.168.10.63.', 'Computers 1 to 59 connect: 192.168.10.1 to 192.168.10.59.',
      'Computer 60 gets 192.168.10.60 and connects.', 'Computer 61 gets 192.168.10.61 and connects.', 'Computer 62 gets 192.168.10.62 and connects.',
      'Computer 63 would get 192.168.10.63. That is the broadcast address, so it cannot connect.']);
    const grid = within(step('Run')).getByRole('img', { name: '192.168.10.0/26: 62 of 62 usable addresses are in use. Computer 63 cannot connect.' });
    expect(['network', 'computer', 'free', 'failed'].map((k) => grid.querySelectorAll(`[data-cell=${k}]`).length)).toEqual([1, 62, 0, 1]);
    const named = within(step('Name it'));
    expect(named.getByText('The two reserved addresses were forgotten')).toBeInTheDocument();
    expect(named.getByText(/Only 62 are for computers/)).toBeInTheDocument();
    await userEvent.click(named.getByRole('button', { name: 'Fix it' }));
    const fix = within(step('Fix'));
    const slider = fix.getByRole('slider', { name: 'Network size' });
    expect(slider).toHaveValue('26');
    expect(fix.getByText('Not enough room. Computer 63 cannot connect.')).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: '25' } });
    expect(slider).toHaveAttribute('aria-valuetext', '/25, 126 usable addresses');
    expect(fix.getByText('Everyone connects. This is the smallest network that fits.')).toBeInTheDocument();
    expect(fix.getByText('255.255.255.128')).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: '24' } });
    expect(fix.getByText('Everyone connects, but a smaller network also fits.')).toBeInTheDocument();
    for (const p of [8, 16, 30]) { fireEvent.change(slider, { target: { value: String(p) } }); expect(fix.getByRole('img')).toBeInTheDocument(); }
    expect(fix.getByText('Not enough room. Computer 3 cannot connect.')).toBeInTheDocument();
  });

  it.each([['/25', 'There is no mistake to name. Your answer works.', 'All 63 computers connect. Free addresses left: 63.'],
    ['/27', 'The network is too small', 'Computers 32 to 63 get nothing: this network has no more addresses.'],
    ['/24', 'It works, but it is larger than needed', 'All 63 computers connect. Free addresses left: 191.']])('%s is told as it is', async (size, name, last) => {
    mount();
    await tryWith(size);
    expect(within(step('Name it')).getByText(name)).toBeInTheDocument();
    expect(shownLines(step('Run')).at(-1)).toBe(last);
  });

  it('refuses what is not a size, and says that /31 and /32 are special', async () => {
    mount();
    const box = await screen.findByRole('textbox', { name: 'Or type a size' });
    for (const [text, message] of [['', 'Type a size from /8 to /30.'], ['/7', 'Type a size from /8 to /30.'], ['32', '/31 and /32 are special and not covered in this lab.']]) {
      fireEvent.change(box, { target: { value: text } });
      fireEvent.click(screen.getByRole('button', { name: 'Run my answer' }));
      expect(screen.getByRole('alert')).toHaveTextContent(message);
    }
    expect(screen.queryByRole('region', { name: 'Run' })).toBeNull();
    expect(sent).toEqual([]);
  });

  it('plays one by one when motion is allowed, hides what has not happened yet, and can be skipped', async () => {
    reduced = false;
    mount();
    await tryWith('/26');
    expect(shownLines(step('Run')).length).toBeLessThan(6);
    expect(screen.queryByRole('region', { name: 'Name it' })).toBeNull(); // no name before the answer has failed
    await userEvent.click(screen.getByRole('button', { name: 'Skip to the end' }));
    expect(shownLines(step('Run'))).toHaveLength(6);
    expect(step('Name it')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(shownLines(step('Run')).length).toBeLessThan(6);
  });

  it('works by keyboard alone, and the focus goes to the step that opens', async () => {
    const user = userEvent.setup();
    mount();
    (await screen.findByRole('button', { name: '/26' })).focus();
    await user.keyboard(' ');
    await user.tab(); await user.tab(); await user.tab(); // past /27 and /28 to the box
    expect(screen.getByRole('textbox', { name: 'Or type a size' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Run' })).toHaveFocus();
    const fix = screen.getByRole('button', { name: 'Fix it' });
    fix.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Fix' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('slider')).toHaveFocus();
    screen.getByRole('button', { name: 'Step 5: Prove' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Prove' })).toHaveFocus();
  });
});

describe('prove', () => {
  it('opened to check again, it goes straight to Prove with a new question of the level', async () => {
    mount('/labs/subnet?subject=s1&topic=t1&step=prove&level=easy');
    expect(await screen.findByRole('heading', { name: /Prove/ })).toBeInTheDocument();
    expect(screen.queryByText(/50, 25 and 10|50, 25, 10/)).toBeNull(); // not the question of the first time
  });

  it('the first question is the split for 50, 25 and 10; a right answer without help counts as own', async () => {
    const prove = await toProve('/labs/subnet?topic=t1&subject=s1&level=easy');
    expect(within(prove).getByText(/Split 192.168.10.0\/24 into one network for each group/)).toBeInTheDocument();
    expect(within(prove).getAllByRole('textbox').map((b) => b.getAttribute('id') && (document.querySelector(`label[for="${b.id}"]`)?.textContent))).toEqual(['50 computers', '25 computers', '10 computers']);
    typeIn(prove, ['192.168.10.0/26', '192.168.10.64/27', ' 192.168.10.96/28 ']);
    expect(within(prove).getByText(/Right\. Help used: no help/)).toBeInTheDocument();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      lab_key: 'subnet', kind: 'question', level: 'difficult', help: 'own', title: 'Subnetting: split 192.168.10.0/24 for 50, 25, 10 computers', subject_id: 's1', topic_id: 't1',
      settings: { task: { kind: 'split', network: '192.168.10.0', prefix: 24, hosts: [50, 25, 10] }, step: 'prove' },
      prediction: { answer: { networks: ['192.168.10.0/26', '192.168.10.64/27', '192.168.10.96/28'] } }, result: { mistake: null, mistakes: [], note: null }, correct: true });
    expect(await within(prove).findByText('Saved. Checked by the server.')).toBeInTheDocument();
  });

  it('another plan without mistakes is right, and the usual one is shown next to it', async () => {
    const prove = await toProve();
    typeIn(prove, ['192.168.10.64/26', '192.168.10.0/27', '192.168.10.32/28']);
    expect(within(prove).getByText(/Your plan is right too.*192.168.10.0\/26, 192.168.10.64\/27, 192.168.10.96\/28/)).toBeInTheDocument();
  });

  it('a wrong answer runs and is named the same way; trying again counts as some help, a worked solution as full help', async () => {
    const prove = await toProve();
    const p = within(prove);
    typeIn(prove, ['192.168.10.0/26', '192.168.10.32/27', '192.168.10.96/28']);
    expect(shownLines(prove).slice(-2)).toEqual(['192.168.10.0/26 and 192.168.10.32/27 share the addresses 192.168.10.32 to 192.168.10.63.', 'Computer 33 in 192.168.10.0/26 and computer 1 in 192.168.10.32/27 would both get 192.168.10.33.']);
    expect(p.getByText('Two networks overlap')).toBeInTheDocument();
    expect(p.getByRole('img').querySelectorAll('[data-shared]')).toHaveLength(2);
    await userEvent.click(p.getByRole('button', { name: 'Try again' }));
    typeIn(prove, ['192.168.10.0/26', '192.168.10.50/27', '192.168.10.96/28']);
    expect(p.getByText('This is not a network address')).toBeInTheDocument();
    expect(p.getByRole('img').querySelectorAll('[data-shared]')).toHaveLength(0);
    await userEvent.click(p.getByRole('button', { name: 'Show the worked solution' }));
    expect(p.getByText(/50 computers and 2 reserved addresses make 52/)).toBeInTheDocument();
    await userEvent.click(p.getByRole('button', { name: 'Try again' }));
    typeIn(prove, ['192.168.11.0/26', '192.168.10.64/27', '192.168.10.96/28']);
    expect(p.getByText('We cannot name this mistake')).toBeInTheDocument();
    expect(p.getByText('192.168.11.0/26 is outside the block 192.168.10.0/24.', { selector: 'li span' })).toBeInTheDocument();
    await waitFor(() => expect(sent.map((s) => [s.help, s.correct, s.result])).toEqual([
      ['own', false, { mistake: 'overlap', mistakes: ['overlap'], note: null }], ['partial', false, { mistake: null, mistakes: [], note: 'not_aligned' }], ['full', false, { mistake: null, mistakes: [], note: null }]]));
  });

  it('says which box cannot be read and checks nothing until it can', async () => {
    const prove = await toProve();
    typeIn(prove, ['192.168.10.0/26', '192.168.10.64', '192.168.10.96/31']);
    expect(within(prove).getAllByRole('alert').map((a) => a.textContent)).toEqual(['Type an address and a size, like 10.0.0.0/24.', '/31 and /32 are special and not covered in this lab.']);
    expect(within(prove).getAllByRole('textbox')[1]).toHaveAttribute('aria-invalid', 'true');
    expect(sent).toEqual([]);
  });

  it.each([...LEVELS])('new %s questions are marked with the key of the engine, and help starts again at none', async (level) => {
    const task = drawTask(level, rng(SEED));
    const key = keyOf(task);
    const prove = await toProve(`/labs/subnet?level=${level}`);
    await userEvent.click(within(prove).getByRole('button', { name: 'Show the worked solution' }));
    await userEvent.click(within(prove).getByRole('button', { name: 'New question' }));
    expect(within(prove).queryByText('Worked solution')).toBeNull();
    if (task.kind === 'find_overlap') {
      for (const i of key.pair!) await userEvent.click(within(prove).getAllByRole('checkbox')[i]);
      await userEvent.click(within(prove).getByRole('button', { name: 'Check my answer' }));
    } else typeIn(prove, task.kind === 'size' ? [`/${key.prefix}`] : task.kind === 'range' ? FIELDS.map((f) => key[f]!) : key.networks!);
    expect(within(prove).getByText(/Right\. Help used: no help/)).toBeInTheDocument();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ level, help: 'own', correct: true, settings: { task }, prediction: { answer: key } });
  });

  it('choosing another level gives a question of that level', async () => {
    const prove = await toProve('/labs/subnet?level=difficult');
    await userEvent.click(within(prove).getByRole('radio', { name: 'Easy' }));
    expect(within(prove).getByText(/What is the smallest network size that fits/)).toBeInTheDocument();
  });
});

describe('without a server', () => {
  it.each(['down', 'error'] as const)('the whole lab still works when saving fails (%s), with a short note', async (how) => {
    server = how;
    mount();
    await tryWith('/26');
    expect(within(step('Name it')).getByText('The two reserved addresses were forgotten')).toBeInTheDocument();
    expect(await within(step('Run')).findByText('Not saved. The lab works without saving.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Step 5: Prove' }));
    typeIn(step('Prove'), ['192.168.10.0/26', '192.168.10.64/27', '192.168.10.96/28']);
    expect(within(step('Prove')).getByText(/Right\./)).toBeInTheDocument();
    expect(await within(step('Prove')).findByText('Not saved. The lab works without saving.')).toBeInTheDocument();
  });

  it('the first try is saved as own, the next one on the same question as some help', async () => {
    mount('/labs/subnet?subject=s1&topic=t1');
    await tryWith('/26');
    await tryWith('/25');
    await waitFor(() => expect(sent.map((s) => [s.settings.step, s.level, s.help, s.correct, s.topic_id, s.subject_id])).toEqual([['try', 'easy', 'own', false, 't1', 's1'], ['try', 'easy', 'partial', true, 't1', 's1']]));
  });
});

describe('words', () => {
  it.each(['en', 'ta', 'te'] as const)('%s: every step has its words, with exam words in English', async (lang) => {
    await i18n.changeLanguage(lang);
    for (const answer of [['192.168.10.0/27', '192.168.10.32/27', '192.168.10.40/28'], ['192.168.10.0/25', '192.168.10.128/26', '192.168.10.192/27'], ['192.168.10.1/26', '192.168.12.0/27', '192.168.10.96/28']]) {
      mount();
      await waitFor(() => expect(document.getElementById('subnet-try')).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: '/26' }));
      fireEvent.submit(document.querySelector('form')!);
      fireEvent.click(within(document.getElementById('subnet-name')!.closest('section')!).getByRole('button'));
      fireEvent.click(within(document.getElementById('subnet-fix')!.closest('section')!).getByRole('button'));
      const prove = document.getElementById('subnet-prove')!.closest('section')!;
      within(prove).getAllByRole('textbox').forEach((b, i) => fireEvent.change(b, { target: { value: answer[i] } }));
      fireEvent.submit(prove.querySelector('form')!);
      fireEvent.click(within(prove).getAllByRole('button').find((b) => b.textContent === i18n.t('labs.subnet.show_work'))!);
      const text = document.body.textContent ?? '';
      expect(text.match(/\blabs\.[a-z_.]+/g)).toBeNull();
      expect(text).not.toMatch(/\{\{|undefined|NaN|[\u2013\u2014]/);
      expect(text).toMatch(/broadcast address/);
      expect(text).toMatch(/network address/);
      cleanup();
    }
  });
});

describe('my experiments', () => {
  it('shows the answer, the right answer and the name the server gave', async () => {
    rows = [{ id: 'e1', lab_key: 'subnet', kind: 'question', level: 'easy', help: 'own', title: 'Subnetting: 63 computers', settings: { task: {}, given: [{ what: 'computers', value: '63' }], step: 'try' },
      prediction: { answer: { prefix: 26 }, text: '/26' }, result: { mistake: 'reserved', mistakes: ['reserved'], note: null, key: { prefix: 25 }, text: '/25' }, correct: false, explanation: null, checked_by: 'server',
      subject_id: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }];
    mount('/mine');
    const entry = (await screen.findByRole('heading', { name: 'Subnetting: 63 computers' })).closest('li')!;
    for (const x of ['/26', '/25', '63', 'The two reserved addresses were forgotten', 'Checked by the server']) expect(within(entry).getByText(x)).toBeInTheDocument();
  });
});
