import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
  onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }) } } }));
vi.mock('../components/ui/MermaidDiagram', () => ({ MermaidDiagram: ({ code }: { code: string }) => <pre data-testid="mermaid">{code}</pre> }));

import { AppProviders, createQueryClient, ROUTER_FUTURE } from '../App';
import { ExploreTab } from '../features/visuals/ExploreTab';
import { SubjectVisuals } from '../features/visuals/SubjectVisuals';
import type { Comparison, TopicDiagram } from '../features/visuals/types';
import i18n from '../i18n';

const subject = { subject: { id: 's1', name: 'Operating systems' }, versions: [], syllabus: { units: [{ id: 'u1', number: 1, title: 'Memory', topics: [
  { id: 't1', title: 'Paging', position: 0, status: 'new', subtopics: [] }, { id: 't2', title: 'Hashed page tables and hashing', position: 1, status: 'new', subtopics: [] }] }] } };
const comparison: Comparison = {
  id: 'c1', subject_id: 's1', topic_id: null, kind: 'versus', a: 'RAM', b: 'ROM', level: 'moderate', language: 'en', level_match: 'exact', created_at: '2026-12-14T10:00:00Z',
  rows: [{ aspect: 'Power off', a: { text: 'Loses its contents', quote: 'its contents are lost', ref: 'S1', origin: 'material' }, b: { text: 'Keeps its contents', quote: 'it keeps its contents', ref: 'S2', origin: 'open' } },
    { aspect: 'Use', a: { text: 'Running programs', quote: 'RAM holds the programs', ref: 'S1', origin: 'material' }, b: null }],
  sources: [{ ref: 'S1', material_id: 'm1', title: 'Memory notes', page_from: 4, page_to: 4 },
    { ref: 'S2', kind: 'open', material_id: null, title: 'Read-only memory', url: 'https://en.wikipedia.org/wiki/Read-only_memory', license: 'CC BY-SA 4.0', page_from: null, page_to: null }],
};
const diagram: TopicDiagram = {
  id: 'd1', subject_id: 's1', topic_id: 't1', kind: 'flow', title: 'Paging', level: 'difficult', article_level: 'easy', language: 'en', created_at: '2026-12-14T10:00:00Z',
  code: 'flowchart TD\n  p1["Virtual address"]', parts: [{ id: 'p1', label: 'Virtual address', quote: 'gives a virtual address' }, { id: 'p2', label: 'Page table', quote: 'the page table is searched' }],
  links: [{ source: 'p1', target: 'p2', label: 'next', quote: '' }],
};
let store: { comparisons: Comparison[]; diagrams: TopicDiagram[]; visuals: unknown[] };
let refuse: { code: string; message: string } | null = null;
let calls: { path: string; method: string; body: Record<string, unknown> }[] = [];

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
function mount(path: string, page: React.ReactNode = <ExploreTab />) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const p = url.split('?')[0].replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (method !== 'GET') calls.push({ path: p, method, body });
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (p === '/subjects') return json({ context_id: 'c', subjects: [{ id: 's1', name: 'Operating systems' }] });
    if (p === '/subjects/s1') return json(subject);
    if (method === 'POST' && refuse) return json({ error: refuse }, 409);
    if (p === '/visuals/comparisons' && method === 'POST') { store.comparisons = [comparison]; return json({ comparison, rejected: {} }, 201); }
    if (p === '/visuals/diagrams' && method === 'POST') { store.diagrams = [diagram]; return json({ diagram }, 201); }
    if (p === '/visuals/saved' && method === 'POST') { store.visuals = [{ id: 'v1', created_at: '', subject_id: null, topic_id: null, ...body }]; return json({ visual: store.visuals[0] }, 201); }
    if (method === 'DELETE') { store = { comparisons: [], diagrams: [], visuals: [] }; return new Response(null, { status: 204 }); }
    if (p === '/visuals/comparisons') return json({ comparisons: store.comparisons });
    if (p === '/visuals/diagrams') return json({ diagrams: store.diagrams });
    if (p === '/visuals/saved') return json({ visuals: store.visuals });
    return json({});
  }));
  return render(<AppProviders client={createQueryClient()}><MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><Routes><Route path="*" element={<>{page}<Where /></>} /></Routes></MemoryRouter></AppProviders>);
}
const where = () => screen.getByTestId('where').textContent ?? '';

beforeEach(async () => {
  await i18n.changeLanguage('en');
  store = { comparisons: [], diagrams: [], visuals: [] };
  refuse = null;
  calls = [];
  vi.stubGlobal('confirm', () => true);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('comparing two things', () => {
  it('asks for two different names, then shows every cell with its source or "Not covered"', async () => {
    const user = userEvent.setup();
    mount('/labs?tab=explore&show=compare&subject=s1');
    expect(await screen.findByText('No comparisons yet.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('First'), 'RAM');
    await user.click(screen.getByRole('button', { name: 'Compare', current: false }));
    expect(screen.getByRole('alert')).toHaveTextContent('Name both things.');
    await user.type(screen.getByLabelText('Second'), ' ram');
    await user.click(screen.getByRole('button', { name: 'Compare', current: false }));
    expect(screen.getByRole('alert')).toHaveTextContent('Name two different things.');
    expect(calls).toEqual([]);
    await user.clear(screen.getByLabelText('Second'));
    await user.type(screen.getByLabelText('Second'), 'ROM');
    await user.click(screen.getByRole('button', { name: 'Compare', current: false }));
    const table = await screen.findByRole('table', { name: 'RAM and ROM compared' });
    expect(calls[0].body).toEqual({ a: 'RAM', b: 'ROM', kind: 'versus', level: 'moderate', language: 'en', subject_id: 's1' });
    expect(within(table).getByText('Not covered')).toBeInTheDocument();
    expect(within(table).getByText(/its contents are lost/)).toBeInTheDocument();
    expect(within(table).getAllByRole('link', { name: 'Memory notes, p. 4', hidden: true })[0]).toHaveAttribute('href', '/subjects?tab=files&open=m1&page=4');
    expect(screen.getAllByRole('link', { name: 'Read-only memory', hidden: true })[0]).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Read-only_memory');
    expect(screen.getByText('1 cell is not covered by the sources.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByText('No comparisons yet.')).toBeInTheDocument());
  });
  it('shows what the server says when nothing was found, and never links to anything but the web', async () => {
    refuse = { code: 'NOTHING_FOUND', message: 'Nothing was found about ROM, in your pages or in open sources.' };
    store.comparisons = [{ ...comparison, sources: [{ ...comparison.sources[1], url: 'javascript:alert(1)' }] }];
    const user = userEvent.setup();
    mount('/labs?show=compare');
    await user.type(screen.getByLabelText('First'), 'RAM');
    await user.type(screen.getByLabelText('Second'), 'ROM');
    await user.click(screen.getByRole('button', { name: 'Compare', current: false }));
    expect(await screen.findByText(/Nothing was found about ROM/)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /RAM · ROM/ }));
    expect(screen.queryByRole('link', { name: /Read-only memory/, hidden: true })).not.toBeInTheDocument();
  });
});

describe('topic diagrams', () => {
  it('draws a topic of the subject and shows the words that prove it', async () => {
    const user = userEvent.setup();
    mount('/labs?show=diagrams&subject=s1&level=difficult');
    await user.selectOptions(await screen.findByLabelText('Topic'), await screen.findByRole('option', { name: 'Paging' }));
    expect(where()).toContain('topic=t1');
    await user.click(screen.getByRole('button', { name: 'Draw it' }));
    expect(await screen.findByTestId('mermaid')).toHaveTextContent('flowchart TD');
    expect(calls[0].body).toEqual({ topic_id: 't1', level: 'difficult', kind: 'flow', language: 'en' });
    expect(screen.getByText('Drawn from the Easy page: there is no page at your level yet.')).toBeInTheDocument();
    expect(screen.getByText(/gives a virtual address/)).toBeInTheDocument();
    expect(screen.getByText('→ Page table (next)')).toBeInTheDocument();
  });
  it('sends the student to the topic page when it is not written yet', async () => {
    refuse = { code: 'NO_ARTICLE', message: 'This topic has no page yet. Open the topic first, then draw it.' };
    const user = userEvent.setup();
    mount('/labs?show=diagrams&subject=s1&topic=t1');
    await screen.findByRole('option', { name: 'Paging' });
    await user.click(screen.getByRole('button', { name: 'Draw it' }));
    expect(await screen.findByRole('link', { name: 'Open the topic page' })).toHaveAttribute('href', '/subjects/s1/topics/t1');
  });
});

describe('saved visuals and the subject workspace', () => {
  it('saves a visual with its formula and opens it again', async () => {
    const user = userEvent.setup();
    mount('/labs?tab=explore&visual=derivative&level=easy&ex=own&f=3*x');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Saved' })).toHaveLength(2)); // the section, and the button that has done its work
    expect(calls[0].body).toEqual({ visual_id: 'derivative', level: 'easy', example: 'own', formula: '3*x', subject_id: null });
    await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Saved' }));
    await user.click(await screen.findByRole('button', { name: /Derivative: a moving tangent/ }));
    expect(Object.fromEntries(new URLSearchParams(where().split('?')[1]))).toEqual({ tab: 'explore', visual: 'derivative', level: 'easy', ex: 'own', f: '3*x' });
    await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Saved' }));
    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Nothing saved yet.')).toBeInTheDocument();
  });
  it('shows a subject its visuals and diagrams, and opens a visual in Labs', async () => {
    store.diagrams = [diagram];
    const user = userEvent.setup();
    mount('/subjects/s1?tab=visuals', <SubjectVisuals subjectId="s1" subjectName="Operating systems" />);
    expect(screen.getByRole('heading', { name: 'Visuals for Operating systems' })).toBeInTheDocument();
    expect(await screen.findByTestId('mermaid')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Hash table and collisions/ }));
    expect(where()).toBe('/labs?tab=explore&visual=hash&subject=s1');
  });
});
