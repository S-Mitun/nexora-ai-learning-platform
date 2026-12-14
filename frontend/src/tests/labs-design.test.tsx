/** 17R part 4: labs designed by the AI. The page checks the plan again, computes every number itself, shows the pages
 *  used, and says plainly when nothing fits. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }));

import { createQueryClient } from '../App';
import { ToastProvider } from '../components/ui/toast';
import { TooltipProvider } from '../components/ui/overlays';
import i18n from '../i18n';
import cases from '../features/labs/engine/specCases.json';
import { labFromSpec } from '../features/labs/engine/fromSpec';
import { drawChange, drawQuestion } from '../features/labs/engine/model';
import { rng } from '../features/labs/engine/rng';
import { computeSpec, readSpec } from '../features/labs/engine/spec';
import { SubjectLabs } from '../features/labs/SubjectLabs';
import { mixed, TopicLabPage } from '../features/labs/TopicLabPage';
import type { TopicLab } from '../features/labs/types';

const base: TopicLab = {
  id: 'd1', subject_id: 's1', topic_id: 't1', level: 'moderate', language: 'en', outcome: 'model', title: 'Range of a projectile', reason: null, grounding: 'material', updated_at: '',
  spec: cases.valid[0] as never, level_match: 'nearest', sources: [{ ref: 'S1', kind: 'book', title: 'Physics book', material_id: 'm1', page_from: 42, page_to: 43 }],
};
let design: TopicLab = base;
let reply: { status: number; body: unknown } = { status: 201, body: { design: base } };
let sent: { url: string; method: string; body: Record<string, unknown> }[] = [];

function mount(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}><ToastProvider><TooltipProvider>
      <MemoryRouter initialEntries={[path]}><Routes><Route path="/s" element={<SubjectLabs subjectId="s1" subjectName="Physics" />} /><Route path="/labs/topic/:designId" element={<TopicLabPage />} /></Routes></MemoryRouter>
    </TooltipProvider></ToastProvider></QueryClientProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  design = base;
  sent = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = url.split('?')[0];
    if (method !== 'GET' && !path.endsWith('/events')) sent.push({ url: path, method, body: init?.body ? JSON.parse(String(init.body)) : {} });
    const answer = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
    if (path.endsWith('/events')) return answer(null, 204);
    if (path.endsWith('/labs/designs') && method === 'POST') return answer(reply.body, reply.status);
    if (path.endsWith('/labs/designs')) return answer({ designs: [{ ...base, id: 'd2', outcome: 'none', title: 'Waves', reason: 'The pages only tell its history.' }] });
    if (path.endsWith('/labs/designs/d1')) return answer({ design });
    if (path.endsWith('/labs/experiments')) return answer({ experiment: { id: 'e1' } }, 201);
    if (path.endsWith('/subjects/s1')) {
      return answer({ subject: { id: 's1', name: 'Physics' }, versions: [], syllabus: { version: {}, outcomes: [], topic_count: 1, completed_count: 0, units: [
        { id: 'u1', number: 1, title: 'Motion', topics: [{ id: 't1', title: 'Vectors', position: 0, status: 'not_started', subtopics: [] }] }] } });
    }
    return answer({});
  }));
});

describe('designing', () => {
  const ask = async (user: ReturnType<typeof userEvent.setup>) => {
    mount('/s');
    await user.selectOptions(await screen.findByLabelText('Topic'), 'Vectors');
    await user.click(screen.getByRole('radio', { name: 'Easy' }));
    await user.click(screen.getByRole('button', { name: 'Design the lab' }));
  };

  it('asks for the topic and level, then opens the lab', async () => {
    reply = { status: 201, body: { design: base } };
    await ask(userEvent.setup());
    expect(await screen.findByRole('heading', { name: 'Range of a projectile' })).toBeInTheDocument();
    expect(sent[0]).toEqual({ url: '/api/v1/labs/designs', method: 'POST', body: { topic_id: 't1', level: 'easy', language: 'en' } });
  });

  it('shows "nothing fits" as the answer, with the reason, and lists earlier answers', async () => {
    reply = { status: 201, body: { design: { ...base, outcome: 'none', spec: null, reason: 'It is a list of names.' } } };
    await ask(userEvent.setup());
    expect(await screen.findByText('It is a list of names.')).toBeInTheDocument();
    expect(screen.getByText(/The pages only tell its history/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Waves' })).toBeNull(); // nothing to open
  });

  it('shows why a plan was refused', async () => {
    reply = { status: 422, body: { error: { code: 'LAB_NOT_CHECKED', message: 'The plan did not pass our checks, so no lab is shown.' } } };
    await ask(userEvent.setup());
    expect(await screen.findByText(/did not pass our checks/)).toBeInTheDocument();
  });
});

describe('a designed lab', () => {
  it('computes its own numbers, checks the example of the page and links the pages', async () => {
    mount('/labs/topic/d1?part=try');
    expect(await screen.findByText('From your material')).toBeInTheDocument();
    const range = () => screen.getAllByText('Range').find((e) => e.tagName === 'DT')!.nextSibling!.textContent;
    expect(range()).toBe('40.82 m');
    fireEvent.change(screen.getByRole('textbox', { name: 'Speed' }), { target: { value: '10' } });
    expect(range()).toBe('10.2 m');
    expect(screen.getByText(/Worked example on the page: 40.8. The lab gets 40.82./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Physics book · p. 42-43' })).toHaveAttribute('href', '/subjects?tab=files&open=m1&page=42');
    expect(screen.getByText(/nearest level was used/)).toBeInTheDocument();
  });

  it('shows each step with its page and the number worked out there', async () => {
    const user = userEvent.setup();
    mount('/labs/topic/d1?part=step');
    expect(await screen.findByRole('heading', { name: 'Split the speed' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByRole('heading', { name: 'Find the time' })).toBeInTheDocument();
    expect(screen.getByText('2.886 s')).toBeInTheDocument(); // 2 × 20 × sin 45° / 9.8
  });

  it('sends a prediction with the settings, so that the server can compute it too', async () => {
    const user = userEvent.setup();
    mount('/labs/topic/d1?part=check');
    await user.click(await screen.findByRole('radio', { name: 'It goes up' }));
    await user.click(screen.getByRole('button', { name: 'Run the experiment' }));
    await user.click(screen.getByRole('button', { name: 'Save to my experiments' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    const body = sent[0].body as { topic_lab_id: string; prediction: { param: string; start: number; end: number; output: string; values: Record<string, number> }; result: { before: number; after: number } };
    expect(body.topic_lab_id).toBe('d1');
    const lab = readSpec(cases.valid[0]);
    const q = body.prediction;
    expect(computeSpec(lab, { ...q.values, [q.param]: q.start })[q.output]).toBe(body.result.before);
    expect(computeSpec(lab, { ...q.values, [q.param]: q.end })[q.output]).toBe(body.result.after);
  });

  it('is never drawn when its plan does not pass the checks here', async () => {
    design = { ...base, spec: { ...cases.valid[0], outputs: [{ key: 'T', label: 'T', unit: '', expr: 'fetch(1)' }] } as never };
    mount('/labs/topic/d1');
    expect(await screen.findByText(/did not pass the checks, so it is not shown/)).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('a process says that no simulation fits and lets the student order the steps', async () => {
    const user = userEvent.setup();
    design = { ...base, outcome: 'process', title: 'How a bill becomes a law', spec: cases.valid[1] as never };
    mount('/labs/topic/d1');
    expect(await screen.findByText(/No simulation fits this topic\. These are the steps/)).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Speed' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Check the order' }));
    expect(screen.getByText('0 of 2 in the right place.')).toBeInTheDocument(); // it never starts solved
    await user.click(screen.getByRole('button', { name: 'Move down: Assent' }));
    await user.click(screen.getByRole('button', { name: 'Check the order' }));
    expect(screen.getByText('All in the right order.')).toBeInTheDocument();
    await waitFor(() => expect(sent.map((s) => (s.body as { correct: boolean }).correct)).toEqual([false, true]));
  });

  it('asks fair questions from any plan, and gives up quietly when there are none', () => {
    const lab = labFromSpec(readSpec(cases.valid[0]));
    for (let s = 1; s <= 30; s += 1) {
      expect(drawQuestion(lab, 'easy', rng(s)).steps.at(-1)!.what.startsWith('~')).toBe(true);
      expect(drawChange(lab, 'easy', rng(s)).keys).toBeDefined();
    }
    for (let n = 2; n < 9; n += 1) for (let s = 1; s < 20; s += 1) {
      const order = mixed(n, rng(s));
      expect([...order].sort((a, b) => a - b)).toEqual([...Array(n).keys()]);
      expect(order.some((x, i) => x !== i)).toBe(true);
    }
  });
});
