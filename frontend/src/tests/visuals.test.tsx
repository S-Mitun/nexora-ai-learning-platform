import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabaseConfigured: true, authRedirect: (p: string) => p, supabase: { auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
  onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }) } } }));

import { AppProviders, createQueryClient, ROUTER_FUTURE } from '../App';
import { LEVELS } from '../features/labs/engine/spec';
import type { CnnModel } from '../features/visuals/engine/cnn';
import { cnnFrames } from '../features/visuals/engine/cnn';
import { forLevel, type Frame } from '../features/visuals/engine/frames';
import { ExploreTab } from '../features/visuals/ExploreTab';
import { suitedVisuals } from '../features/visuals/Gallery';
import { Player } from '../features/visuals/Player';
import { checkFormula, findVisual, VISUALS, visualsFor } from '../features/visuals/registry';
import i18n from '../i18n';

/** 3 x 3 pictures, one filter, two classes: worked out by hand in visuals-engine.test.ts. */
const tiny: CnnModel = {
  format: 1, height: 3, width: 3, mean: 0, std: 1, classes: ['0', '1'],
  layers: [{ type: 'conv', in: 1, out: 1, size: 2, w: [1, 1, 1, 1], b: [-1] }, { type: 'relu' }, { type: 'pool', size: 2 }, { type: 'flatten' }, { type: 'dense', in: 1, out: 2, w: [-1, 1], b: [1, 0] }],
};
const pixels = [255, 255, 0, 255, 255, 0, 0, 0, 0];
const card = { test_accuracy: 0.9852, test_digits: 10000, learned_from: 54000, epochs: 7, data: 'MNIST', license: 'MIT', source: 'https://huggingface.co/datasets/ylecun/mnist', version: '1' };
const subject = { subject: { id: 's1', name: 'Algorithms' }, versions: [], syllabus: { units: [{ id: 'u1', number: 1, title: 'Graphs', topics: [
  { id: 't1', title: 'Graph traversals', position: 0, status: 'new', subtopics: [{ id: 'x', title: 'Shortest paths', position: 0 }] }, { id: 't2', title: 'History of Rome', position: 1, status: 'new', subtopics: [] }] }] } };

let answers: Record<string, unknown> = {};
function Where() { return <output data-testid="where">{useLocation().search}</output>; }
function mount(path: string) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    const p = url.split('?')[0].replace('/api/v1', '');
    return new Response(JSON.stringify(answers[p] ?? {}), { status: 200 });
  }));
  return render(<AppProviders client={createQueryClient()}><MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}><ExploreTab /><Where /></MemoryRouter></AppProviders>);
}
const where = () => new URLSearchParams(screen.getByTestId('where').textContent ?? '');
const caption = () => screen.getByTestId('caption').textContent;

beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); // jsdom cannot paint; the numbers are tested
  await i18n.changeLanguage('en');
  answers = { '/subjects': { context_id: 'c', subjects: [{ id: 's1', name: 'Algorithms' }] }, '/subjects/s1': subject };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the registry', () => {
  it('has no visual that is a lab, and every visual has an id of its own', () => {
    const ids = VISUALS.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const lab of ['sorting', 'searching', 'bst', 'tree', 'heap', 'kmeans', 'regression', 'convolution', 'logic', 'functions', 'probability']) expect(ids).not.toContain(lab);
  });
  it('finds the visuals of a topic by its words, and nothing for other topics', () => {
    const ids = (title: string) => visualsFor(title).map((v) => v.id);
    expect(ids('Shortest path algorithms')).toContain('dijkstra');
    expect(ids('A* search')).toContain('astar');
    expect(ids('Hashing and collision resolution')).toEqual(['hash']);
    expect(ids('Applications of derivatives')).toContain('derivative');
    expect(ids('Principal component analysis')).toEqual(['pca']);
    expect(ids('Convolutional neural networks')).toEqual(expect.arrayContaining(['cnn', 'network']));
    for (const other of ['Photosynthesis', 'The French Revolution', 'Supply and demand', 'Sorting techniques', 'Coastal landforms']) expect(ids(other)).toEqual([]);
    expect(suitedVisuals(subject.syllabus.units as never).find((s) => s.visual.id === 'bfs')?.topics.map((x) => x.id)).toEqual(['t1']);
  });

  const frames = (): [string, Frame[]][] => [
    ...VISUALS.filter((v) => v.frames).flatMap((v) => v.examples.map((e) => [`${v.id} ${e}`, v.frames!(e)] as [string, Frame[]])),
    ['cnn right', cnnFrames(tiny, { pixels, label: 1, index: 0 })], ['cnn wrong', cnnFrames(tiny, { pixels, label: 0, index: 0 })],
  ];
  it('every picture of every visual has its words in three languages, with every value filled in', () => {
    const missing = new Set<string>();
    for (const [name, list] of frames()) {
      expect(list.length, name).toBeGreaterThan(1);
      LEVELS.forEach((l) => expect(forLevel(list, l, true).length, `${name} ${l}`).toBeGreaterThan(1));
      for (const f of list) {
        for (const lng of ['en', 'ta', 'te']) {
          const key = `visuals.s.${f.say.key}`;
          const text = i18n.t(key, { ...f.say.values, lng });
          if (!i18n.exists(key, { lng, fallbackLng: [] }) || text.includes('{{') || /undefined|NaN/.test(text)) missing.add(`${lng} ${f.say.key}: ${text}`);
          (f.facts ?? []).forEach(([k]) => { if (!i18n.exists(`visuals.f.${k}`, { lng })) missing.add(`${lng} f.${k}`); });
        }
        expect(`${f.work ?? ''} ${(f.facts ?? []).map((x) => x[1]).join(' ')}`).not.toMatch(/undefined|NaN/);
      }
    }
    expect([...missing]).toEqual([]);
  });
  it('every visual has a title, a sentence, a formal note and named examples', () => {
    for (const v of VISUALS) {
      for (const k of ['title', 'shows', 'formal']) expect(i18n.exists(`visuals.v.${v.id}.${k}`), `${v.id} ${k}`).toBe(true);
      v.examples.forEach((e) => expect(v.names?.[e] !== undefined || i18n.exists(`visuals.ex.${e}`), `${v.id} ${e}`).toBe(true));
    }
  });
  it('every picture can be drawn', () => {
    for (const v of VISUALS.filter((x) => x.View)) {
      const View = v.View as React.ComponentType<{ state: unknown; label: string }>;
      for (const e of v.examples) {
        const list = v.frames!(e);
        for (const f of [list[0], list[Math.floor(list.length / 2)], list[list.length - 1]]) {
          const { container, unmount } = render(<View state={f.state} label="a name" />);
          expect(container.innerHTML, `${v.id} ${e}`).not.toMatch(/NaN|undefined|Infinity/);
          unmount();
        }
      }
    }
  });
  it('reads a formula of the student and says why it cannot be drawn', () => {
    const d = findVisual('derivative')!;
    expect(checkFormula(d, 'x^2 - 4*x')).toBeNull();
    expect(checkFormula(d, ' ')).toBe('formula_empty');
    expect(checkFormula(d, 'alert(1)')).toBe('formula_bad');
    expect(checkFormula(d, 'a*x')).toBe('formula_bad');
    expect(checkFormula(findVisual('integral')!, '1/x')).toBe('formula_gap');
  });
});

describe('the step player', () => {
  const View = ({ state, label }: { state: string; label: string }) => <p aria-label={label}>{state}</p>;
  const list: Frame<string>[] = [
    { say: { key: 'bfs_start', values: { n: 'A' } }, state: 'one', facts: [['queue', 'A']] },
    { say: { key: 'der_move' }, state: 'between', tween: true },
    { say: { key: 'bfs_take', values: { n: 'A' } }, state: 'two', work: '1 + 1 = 2' },
    { say: { key: 'bfs_seen', values: { n: 'B' } }, state: 'three', lv: [2, 3] },
  ];
  it('steps with buttons and keys, and says what each picture shows', async () => {
    const user = userEvent.setup();
    render(<Player frames={list} level="difficult" View={View} title="Test" />);
    expect(caption()).toBe('Start at A. Put it in the queue.');
    expect(screen.getAllByText('Queue:').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Next step' }));
    expect(caption()).toBe('Take A from the front of the queue.'); // the in-between picture is skipped when stepping
    expect(screen.getByText(/1 \+ 1 = 2/)).toBeInTheDocument();
    const player = screen.getByRole('region', { name: 'Step player: Test' });
    fireEvent.keyDown(player, { key: 'End' });
    expect(caption()).toBe('B is already known. Skip it.');
    expect(screen.getByRole('button', { name: 'Next step' })).toBeDisabled();
    fireEvent.keyDown(player, { key: 'ArrowLeft' });
    expect(caption()).toContain('Take A');
    fireEvent.keyDown(player, { key: 'Home' });
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();
    expect(within(screen.getByText('All steps in words').closest('details')!).getAllByRole('listitem', { hidden: true })).toHaveLength(3);
  });
  it('shows fewer steps and no arithmetic at Easy', () => {
    render(<Player frames={list} level="easy" View={View} title="Test" start={1} />);
    expect(screen.getByText('Step 2 of 2')).toBeInTheDocument();
    expect(screen.queryByText(/1 \+ 1 = 2/)).not.toBeInTheDocument();
  });
  it('plays, goes faster, pauses, and stops at the end', () => {
    vi.useFakeTimers();
    render(<Player frames={list} level="difficult" View={View} title="Test" />);
    fireEvent.click(screen.getByRole('radio', { name: '2×' }));
    fireEvent.keyDown(screen.getByRole('region', { name: 'Step player: Test' }), { key: ' ' });
    act(() => { vi.advanceTimersByTime(700); });
    expect(screen.getByText('between')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(screen.getByText('between')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    for (let i = 0; i < 6; i += 1) act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getByText('three')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });
  it('leaves out the in-between pictures when less motion is asked for', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener: () => {}, removeEventListener: () => {} }));
    vi.useFakeTimers();
    render(<Player frames={list} level="difficult" View={View} title="Test" />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => { vi.advanceTimersByTime(2_700); });
    expect(screen.getByText('two')).toBeInTheDocument();
  });
});

describe('the Explore tab', () => {
  it('lists the visuals, searches, opens one and keeps the other values of the address', async () => {
    const user = userEvent.setup();
    mount('/labs?tab=explore');
    await user.type(screen.getByLabelText('Search visuals'), 'shortest path');
    expect(screen.queryByRole('button', { name: /Hash table/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Dijkstra/ }));
    expect(where().get('visual')).toBe('dijkstra');
    expect(where().get('tab')).toBe('explore');
    expect(caption()).toContain('Find the cheapest way from A to G');
    await user.click(screen.getByRole('radio', { name: 'Grid of streets' }));
    await user.click(screen.getByRole('radio', { name: 'Advanced' }));
    expect([where().get('ex'), where().get('level')]).toEqual(['grid', 'advanced']);
    expect(caption()).toContain('from A to I');
    expect(screen.getByRole('heading', { name: 'Formal view' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'All visuals' }));
    expect(where().toString()).toBe('tab=explore&level=advanced');
  });
  it('shows only what suits the topics of a subject', async () => {
    mount('/labs?tab=explore&subject=s1');
    expect(await screen.findByRole('button', { name: /Breadth first search/ })).toHaveTextContent('For: Graph traversals');
    expect(screen.getByRole('button', { name: /Dijkstra/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Matrix/ })).not.toBeInTheDocument();
  });
  it('draws the formula the student types, and refuses one it cannot read', async () => {
    const user = userEvent.setup();
    mount('/labs?visual=derivative');
    await user.click(screen.getByRole('radio', { name: 'My formula' }));
    await user.type(screen.getByLabelText('Formula in x'), 'x +* 2');
    await user.click(screen.getByRole('button', { name: 'Draw it' }));
    expect(screen.getByText(/This formula cannot be read/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Formula in x'));
    await user.type(screen.getByLabelText('Formula in x'), '3*x + 1');
    await user.click(screen.getByRole('button', { name: 'Draw it' }));
    expect(where().get('f')).toBe('3*x + 1');
    expect(caption()).toContain('This line rises 3 for each step');
  });
  it('names the source and licence of real measurements', () => {
    mount('/labs?visual=pca&ex=wine');
    expect(screen.getByRole('link', { name: 'Wine' })).toHaveAttribute('href', 'https://doi.org/10.24432/C5PC7J');
    expect(screen.getByText(/CC BY 4.0/)).toBeInTheDocument();
  });
  it('says honestly that the digit network is not installed', async () => {
    answers['/visuals/cnn'] = { installed: false, reason: 'missing' };
    mount('/labs?visual=cnn');
    expect(await screen.findByText('The digit network is not installed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
  });
  it('reads a digit with the installed weights, here in the browser', async () => {
    const user = userEvent.setup();
    answers['/visuals/cnn'] = { installed: true, model: tiny, card, digits: [{ pixels, label: 1, index: 3 }, { pixels, label: 0, index: 9 }] };
    mount('/labs?visual=cnn');
    await user.click(await screen.findByRole('button', { name: 'Last step' }));
    expect(caption()).toBe('The network reads 1, 99.3%. That is right.');
    expect(screen.getByText(/reads 98.5% of 10,000 unseen digits/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Handwritten digit 0/ }));
    await user.click(screen.getByRole('button', { name: 'Last step' }));
    expect(caption()).toContain('That is wrong: it is 0.');
  });
  it('refuses a model that does not fit', async () => {
    answers['/visuals/cnn'] = { installed: true, model: { ...tiny, width: 4 }, card, digits: [{ pixels, label: 1, index: 3 }] };
    mount('/labs?visual=cnn');
    expect(await screen.findByText('The installed network cannot be read')).toBeInTheDocument();
  });
});
