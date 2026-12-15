/** 19R: the map helpers (layout, editing, export) and the maps and topic link screens. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }));
const channel = vi.hoisted(() => ({ on: vi.fn(), subscribe: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => p,
  supabase: { auth, channel: () => channel, removeChannel: vi.fn() },
}));
// the drawing needs real element sizes, which jsdom does not have; the list view shows the same map
vi.mock('../features/maps/MapCanvas', () => ({ default: () => <div data-testid="map-canvas" /> }));

import { AppProviders, AppRoutes, ROUTER_FUTURE, createQueryClient } from '../App';
import i18n from '../i18n';
import { fileName, toJson, toMarkdown, toSvg, type T } from '../features/maps/exporters';
import { addEdge, addNode, hiddenBy, layout, mergeExpansion, placed, removeNode, renameNode, topicOf, tree, wrapLabel } from '../features/maps/graph';
import type { ConceptMap, MapGraph } from '../features/maps/types';

const proof = { quote: 'Recursion uses a stack to keep the return address', chunk_ids: ['c1'], title: 'DS notes', material_id: 'm1', page_from: 4, page_to: 5 };
const graph: MapGraph = {
  nodes: [
    { id: 'u-u1', label: 'Linear structures', type: 'unit', origin: 'syllabus', ref_id: 'u1' },
    { id: 't-t1', label: 'Stacks', type: 'topic', origin: 'syllabus', ref_id: 't1' },
    { id: 't-t2', label: 'Recursion', type: 'topic', origin: 'syllabus', ref_id: 't2' },
    { id: 'c-1', label: 'call frame', type: 'concept', origin: 'ai', evidence: [proof] },
  ],
  edges: [
    { id: 'e1', source: 't-t1', target: 'u-u1', kind: 'part_of', origin: 'syllabus' },
    { id: 'e2', source: 't-t2', target: 'u-u1', kind: 'part_of', origin: 'syllabus' },
    { id: 'e3', source: 'c-1', target: 't-t1', kind: 'comes_up_in', origin: 'phrase', evidence: [proof] },
    { id: 'e4', source: 't-t1', target: 't-t2', kind: 'prerequisite', origin: 'ai', confidence: 'medium', evidence: [proof] },
  ],
};
const t = i18n.getFixedT('en') as unknown as T;

describe('map helpers', () => {
  it('lays every idea out without overlap, what comes first on the left', () => {
    const out = layout(graph);
    expect(placed(out)).toBe(true);
    const at = Object.fromEntries(out.nodes.map((n) => [n.id, n]));
    expect(at['t-t1'].x!).toBeLessThan(at['t-t2'].x!);
    expect(at['u-u1'].x!).toBeLessThan(at['t-t1'].x!);
    expect(new Set(out.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(4);
  });

  it('folds a branch, finds the topic of an idea, and cuts circles in the list', () => {
    expect([...hiddenBy(graph, new Set(['t-t1']))]).toEqual(['c-1']);
    expect(topicOf(graph, 'c-1', null)).toBe('t1');
    expect(topicOf(graph, 'u-u1', 'x')).toBe('x');
    const circle = addEdge(graph, 'u-u1', 'c-1', 'part_of');
    expect(tree(circle).roots.map((r) => r.id)).toEqual(['u-u1']);
  });

  it('an AI idea the student rewords is theirs, without the proof of the old words', () => {
    const out = renameNode(graph, 'c-1', 'stack frame').nodes.find((n) => n.id === 'c-1')!;
    expect(out).toMatchObject({ label: 'stack frame', origin: 'mine', type: 'own' });
    expect(out.evidence).toBeUndefined();
    expect(renameNode(graph, 't-t1', 'Stacks 2').nodes[1].origin).toBe('syllabus');
  });

  it('adds, links and removes ideas with their links', () => {
    const made = addNode(graph, ' My example ', 't-t1');
    expect(made.graph.edges[made.graph.edges.length - 1]).toMatchObject({ source: made.id, target: 't-t1', kind: 'part_of', origin: 'mine' });
    expect(addEdge(graph, 't-t1', 't-t2', 'prerequisite')).toBe(graph); // already there
    expect(removeNode(graph, 't-t1').edges.map((e) => e.id)).toEqual(['e2']);
  });

  it('joins found ideas to the chosen one and reuses ideas that are already there', () => {
    const { graph: out, added } = mergeExpansion(graph, 't-t1', {
      nodes: [{ id: 'c-9', label: 'Recursion', type: 'concept', origin: 'ai', evidence: [proof] }, { id: 'c-8', label: 'push', type: 'concept', origin: 'ai', evidence: [proof] }],
      edges: [{ source: '@', target: 'c-9', kind: 'prerequisite', origin: 'ai' }, { source: 'c-8', target: '@', kind: 'part_of', origin: 'ai', evidence: [proof] }],
    });
    expect(added).toBe(1);
    expect(out.edges).toHaveLength(5);
    expect(out.edges[4]).toMatchObject({ source: 'c-8', target: 't-t1' });
  });

  it('wraps long labels, also in Tamil', () => {
    expect(wrapLabel('Evaluation of arithmetic expressions using stacks')).toEqual(['Evaluation of arithmetic', 'expressions using stacks']);
    expect(wrapLabel('a '.repeat(200)).length).toBe(4);
    expect(wrapLabel('அடுக்கு').join('')).toBe('அடுக்கு');
  });

  it('exports Markdown with quotes and pages, JSON, and a safe picture', () => {
    const md = toMarkdown('Stacks', graph, t);
    expect(md).toContain('- Linear structures\n  - Stacks\n    - call frame');
    expect(md).toContain('- Learn Stacks before Recursion');
    expect(md).toContain('> "Recursion uses a stack to keep the return address" (DS notes, p. 4-5)');
    expect(JSON.parse(toJson('Stacks', graph)).nodes).toHaveLength(4);
    const nasty = { ...layout(graph), nodes: layout(graph).nodes.map((n, i) => (i ? n : { ...n, label: '<script>alert("x")</script> & co' })) };
    const { svg, width } = toSvg('A & B', nasty, t);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelectorAll('rect')).toHaveLength(5); // the background and four ideas
    expect(width).toBeGreaterThan(320);
    expect(fileName('தரவு / Stacks?', 'png')).toBe('தரவு_Stacks.png');
  });
});

const UID = '6f1c1c55-8f53-4a0e-9a35-3f0f3e7a8a10';
const me = {
  identity: { id: UID, email: 'a@example.com', provider: 'google', providers: ['google'], aal: 'aal1' },
  profile: { id: UID, email: 'a@example.com', full_name: 'Test Student', avatar_url: null, ui_language: 'en', ai_language: 'en', onboarding_completed: true, created_at: '', updated_at: '' },
  active_context: { id: 'ctx', title: 'CSE · Sem 5', level_name: 'UG', programme_name: 'B.E.', department_name: 'CSE', term: 5 },
};
const subjects = { context_id: 'ctx', regulation: null, subjects: [{ id: 's1', context_id: 'ctx', name: 'Data Structures', code: null, description: null, credits: null, color: null, position: 0,
  archived_at: null, created_at: '', syllabus: { version_id: 'v1' } }] };
const aiMap: ConceptMap = { id: 'map1', subject_id: 's1', unit_id: 'u1', topic_id: null, copied_from: null, scope: 'unit', origin: 'ai', grounding: 'material', level: 'difficult',
  title: 'Unit 1: Linear structures', node_count: 4, edge_count: 4, rev: 1, created_at: '2026-12-14T08:00:00Z', updated_at: '2026-12-14T08:00:00Z', graph,
  report: { ai: 'used', kept: 2, rejected: { 'evidence not in the source': 3 } } };
const myMap: ConceptMap = { ...aiMap, id: 'map2', origin: 'mine', title: 'My stacks', rev: 4 };
const links = {
  subject: { id: 's1', name: 'Data Structures', has_syllabus: true }, topics: [{ id: 't1', title: 'Stacks', unit: 1, unit_title: 'U' }, { id: 't2', title: 'Recursion', unit: 1, unit_title: 'U' }, { id: 't3', title: 'Queues', unit: 1, unit_title: 'U' }],
  links: [
    { topic_id: 't2', needs_topic_id: 't1', topic: 'Recursion', needs: 'Stacks', unit: 1, needs_unit: 1, basis: 'quote_and_order', confidence: 'high', shared: null, evidence: [proof], status: 'suggested' },
    { topic_id: 't3', needs_topic_id: 't2', topic: 'Queues', needs: 'Recursion', unit: 1, needs_unit: 1, basis: 'order', confidence: 'low', shared: null, evidence: [], status: 'removed' },
  ],
  labels: { total: 1, here: 1, needed: 400, remove: 1 },
};
const concept = { topic: { id: 't1', title: 'Stacks', subject_id: 's1' }, explanation: { text: 'The record of one call.', from: 'definition', level: 'moderate', language: 'en-IN',
  sources: [{ id: 'M1', title: 'DS notes', material_id: 'm1', page: 4, url: null }] }, has_article: true, notes: [{ id: 'n1', title: 'Calls' }], pages: [], practice_questions: 3, revision_cards: 1 };
let calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
let conflict = false;

function mount(path: string) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    const p = url.split('?')[0];
    let out: unknown = [];
    let status = 200;
    if (p.endsWith('/users/me')) out = me;
    else if (p.endsWith('/subjects')) out = subjects;
    else if (p.endsWith('/maps/prerequisites')) out = links;
    else if (p.endsWith('/maps/prerequisites/label')) out = { labels: 2, needed: 400 };
    else if (p.endsWith('/maps/concept')) out = concept;
    else if (p.endsWith('/maps/build') || p.endsWith('/maps/map1')) out = { map: aiMap };
    else if (p.endsWith('/maps/map2') && method === 'PUT') {
      if (conflict) { status = 409; out = { error: { code: 'MAP_CHANGED', message: 'This map was saved somewhere else since you opened it.' } }; }
      else out = { map: { ...myMap, rev: 5, graph: (init?.body && JSON.parse(String(init.body)).graph) as MapGraph } };
    } else if (p.endsWith('/maps/map2')) out = { map: myMap };
    else if (p.endsWith('/maps')) out = method === 'POST' ? { map: myMap } : { maps: [aiMap, myMap] };
    else if (p.endsWith('/maps/prerequisites/find')) out = { found: 0, passages: 3 };
    else if (p.endsWith('/materials')) out = { items: [{ id: 'm1', title: 'DS notes' }], overview: {} };
    return new Response(JSON.stringify(out), { status });
  }));
  return render(
    <AppProviders client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><AppRoutes /></MemoryRouter>
    </AppProviders>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  conflict = false;
  await i18n.changeLanguage('en');
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: UID, email: 'a@example.com', app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('mind maps', () => {
  it('lists AI maps and my maps apart', async () => {
    mount('/pathways?tab=maps');
    expect(await screen.findByRole('button', { name: /^Unit 1: Linear structures/ })).toHaveTextContent('Difficult · 4 ideas');
    expect(screen.getByRole('button', { name: /^My stacks/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make the map' })).toBeInTheDocument();
  });

  it('opens an AI map, says what it rests on, and shows an idea with its quote, page, notes and practice', async () => {
    const user = userEvent.setup();
    mount('/pathways?tab=maps&map=map1');
    expect(await screen.findByText(/2 links with a checked quote\. 3 links were thrown out/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'List' }));
    const outline = screen.getByTestId('map-outline');
    await user.click(within(outline).getByRole('button', { name: /^call frame/ }));
    const panel = screen.getByTestId('concept-panel');
    expect(within(panel).getByText('Found by AI, quote checked')).toBeInTheDocument();
    expect(within(panel).getAllByRole('link', { name: /DS notes · p\. 4/ })[0]).toHaveAttribute('href', '/subjects?tab=files&open=m1&page=4');
    expect(await within(panel).findByText('The record of one call.')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Calls' })).toHaveAttribute('href', '/notes?section=2&note=n1');
    expect(within(panel).getByRole('link', { name: 'Practise (3 questions)' })).toHaveAttribute('href', '/practice?subject=s1&topic=t1');
  });

  it('changes to an AI map are saved as my copy; the AI map stays', async () => {
    const user = userEvent.setup();
    mount('/pathways?tab=maps&map=map1');
    await user.click(await screen.findByRole('button', { name: 'List' }));
    expect(screen.getByRole('button', { name: 'Save as my copy' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'New idea' }), 'My example{Enter}');
    expect(within(screen.getByTestId('map-outline')).getByRole('button', { name: /^My example/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(within(screen.getByTestId('map-outline')).queryByRole('button', { name: /^My example/ })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'New idea' }), 'My example{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save as my copy' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/maps'))).toBe(true));
    const sent = calls.find((c) => c.method === 'POST' && c.url.endsWith('/maps'))!.body as { copied_from: string; graph: MapGraph };
    expect(sent.copied_from).toBe('map1');
    expect(sent.graph.nodes.map((n) => n.label)).toContain('My example');
  });

  it('never overwrites a newer version: it offers to keep both', async () => {
    const user = userEvent.setup();
    conflict = true;
    mount('/pathways?tab=maps&map=map2');
    await user.click(await screen.findByRole('button', { name: 'List' }));
    await user.type(screen.getByRole('textbox', { name: 'New idea' }), 'Late idea{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This map was saved somewhere else')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')!.body.base_rev).toBe(4);
    await user.click(screen.getByRole('button', { name: 'Save mine as a new map' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.body.title === 'My stacks (copy)')).toBe(true));
  });
});

describe('two sections', () => {
  it('only section 2 looks in your files: what comes first, and more ideas for a map idea', async () => {
    const user = userEvent.setup();
    const first = mount('/pathways?tab=links');
    expect(await screen.findByText('A page in your files says so, and the syllabus agrees.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Look in my files' })).toBeNull();
    first.unmount();
    const second = mount('/pathways?section=2&tab=links');
    await user.click(await screen.findByRole('button', { name: 'Look in my files' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/maps/prerequisites/find'))).toBe(true));
    second.unmount();
    // making a map reads the syllabus sources: Section 1 only; Section 2 opens and explores the maps
    for (const [path, builds] of [['/pathways?tab=maps', true], ['/pathways?section=2&tab=maps', false]] as const) {
      const view = mount(path);
      expect(await screen.findByRole('button', { name: /^Unit 1: Linear structures/ })).toBeInTheDocument();
      expect(screen.queryAllByRole('heading', { name: 'Make a mind map' })).toHaveLength(builds ? 1 : 0);
      view.unmount();
    }
    for (const [path, offered] of [['/pathways?tab=maps&map=map1', false], ['/pathways?section=2&tab=maps&map=map1', true]] as const) {
      const view = mount(path);
      await screen.findByText(/2 links with a checked quote/);
      await user.click(screen.getByRole('button', { name: 'List' }));
      await user.click(within(screen.getByTestId('map-outline')).getByRole('button', { name: /^call frame/ }));
      expect(within(screen.getByTestId('concept-panel')).queryAllByRole('button', { name: 'Find more ideas' })).toHaveLength(offered ? 1 : 0);
      view.unmount();
    }
  });
});

describe('what comes first', () => {
  it('shows each link with its reason, confidence and quote, and keeps the answer as a label', async () => {
    const user = userEvent.setup();
    mount('/pathways?tab=links');
    expect(await screen.findByText('A page in your files says so, and the syllabus agrees.')).toBeInTheDocument();
    expect(screen.getByText('Very likely')).toBeInTheDocument();
    expect(screen.getByText(proof.quote)).toBeInTheDocument();
    expect(screen.getByText('1 of 400 pairs checked')).toBeInTheDocument();
    expect(screen.getByText(/needs 400 checked pairs to train its own model/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Other way round' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/label'))?.body).toEqual({ topic_id: 't2', needs_topic_id: 't1', decision: 'reverse' }));
    await user.click(screen.getByText('Add a link of your own'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'First' }), 't2');
    await user.selectOptions(screen.getByRole('combobox', { name: 'then' }), 't3');
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/label'))[1]?.body).toEqual({ topic_id: 't3', needs_topic_id: 't2', decision: 'confirm' }));
    await user.click(screen.getByRole('button', { name: 'Not needed (1)' }));
    expect(screen.getByText('It comes just before in your syllabus.')).toBeInTheDocument();
    expect(screen.getByText('A guess')).toBeInTheDocument();
  });
});
