/** 19R: the drawing itself (React Flow 13). jsdom has no layout, so sizes are stubbed the way the React Flow docs say. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import '../i18n';
import MapCanvas from '../features/maps/MapCanvas';
import type { MapGraph } from '../features/maps/types';

const graph: MapGraph = {
  nodes: [
    { id: 'a', label: 'Stacks', type: 'topic', origin: 'syllabus', ref_id: 't1', x: 0, y: 0 },
    { id: 'b', label: 'Recursion', type: 'topic', origin: 'syllabus', ref_id: 't2', x: 300, y: 0 },
    { id: 'c', label: 'call frame', type: 'concept', origin: 'ai', x: 300, y: 90 },
  ],
  edges: [
    { id: 'e1', source: 'a', target: 'b', kind: 'prerequisite', origin: 'ai' },
    { id: 'e2', source: 'c', target: 'a', kind: 'part_of', origin: 'ai' },
  ],
};

beforeAll(() => {
  class Sizes {
    constructor(private call: ResizeObserverCallback) {}
    observe(target: Element) { setTimeout(() => this.call([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver), 0); }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Sizes);
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  Object.defineProperties(HTMLElement.prototype, {
    offsetHeight: { configurable: true, get() { return 40; } }, offsetWidth: { configurable: true, get() { return 190; } },
  });
  (SVGElement.prototype as unknown as { getBBox: () => object }).getBBox = () => ({ x: 0, y: 0, width: 0, height: 0 });
});

const draw = (over: Partial<Parameters<typeof MapCanvas>[0]> = {}) => {
  const on = { onSelect: vi.fn(), onMove: vi.fn(), onConnect: vi.fn(), onToggle: vi.fn() };
  const view = render(<MapCanvas graph={graph} hidden={new Set()} closed={new Map()} selected={null} label="Unit 1" {...on} {...over} />);
  return { ...on, ...view };
};

describe('the map drawing', () => {
  it('draws every idea and link, names them for screen readers, and has labelled zoom buttons', async () => {
    const { container } = draw();
    expect(await screen.findByLabelText('Stacks. Topic')).toBeInTheDocument();
    expect(screen.getByLabelText('call frame. Idea')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelectorAll('.react-flow__edge')).toHaveLength(2));
    expect(screen.getByText('learn first')).toBeInTheDocument();
    for (const name of ['Zoom in', 'Zoom out', 'Show the whole map']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });

  it('reports a click and a double click, and leaves folded ideas out', async () => {
    const { onSelect, onToggle } = draw({ hidden: new Set(['c']), closed: new Map([['a', 1]]) });
    const node = await screen.findByLabelText('Stacks. Topic');
    expect(screen.queryByLabelText('call frame. Idea')).toBeNull();
    fireEvent.click(node);
    expect(onSelect).toHaveBeenCalledWith('a');
    fireEvent.doubleClick(node);
    expect(onToggle).toHaveBeenCalledWith('a');
  });

  it('an idea moved with the arrow keys keeps its new place', async () => {
    const { onMove } = draw({ selected: 'a' });
    const node = await screen.findByLabelText('Stacks. Topic');
    node.focus();
    fireEvent.keyDown(node, { key: 'ArrowRight' });
    fireEvent.keyUp(node, { key: 'ArrowRight' });
    await waitFor(() => expect(onMove).toHaveBeenCalled());
    expect(onMove.mock.calls[0][0]).toBe('a');
    expect(onMove.mock.calls[0][1]).toBeGreaterThan(0);
  });
});
