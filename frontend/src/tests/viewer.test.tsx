import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const opened = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('../features/materials/hooks', () => ({
  openMaterialFile: async (...args: unknown[]) => { opened.calls.push(args); return { url: 'https://storage.test/file', mime: '' }; },
}));
const slides = vi.hoisted(() => ({ init: vi.fn(), shown: [] as number[], size: { width: 0, height: 0 } }));
vi.mock('pptx-preview', () => ({
  init: (el: HTMLElement, opts: { width: number; height: number }) => {
    slides.size = opts;
    return {
      slideCount: 39,
      load: async () => undefined,
      renderSingleSlide: (i: number) => {
        slides.shown.push(i);
        el.innerHTML = `<div>slide ${i + 1}</div><a href="javascript:alert(1)">bad</a><a href="https://example.org">ok</a>`;
      },
      destroy: () => undefined,
    };
  },
}));
const word = vi.hoisted(() => ({ renderAsync: vi.fn() }));
vi.mock('docx-preview', () => ({ renderAsync: word.renderAsync }));
vi.mock('jszip', () => ({
  default: { loadAsync: async () => ({ file: () => ({ async: async () => '<p:sldSz cy="6858000" cx="9144000"/>' }) }) },
}));

import '../i18n';
import { OriginalView } from '../features/materials/OriginalView';
import type { Material } from '../types';

const material = (kind: string, id = 'm1'): Material => ({
  id, title: 'Introduction to AI', description: null, kind, status: 'ready', relevance_status: 'pending', language: 'en-IN',
  subject_id: 's', subject_name: 'AI', current_version: { id: `v-${id}`, version_no: 1, size_bytes: 10, page_count: 39 },
  deleted_at: null, created_at: '', updated_at: '', mappings: { verified: 0, suggested: 0, needs_review: 0, rejected: 0 }, mapped: false,
} as unknown as Material);

function Harness({ kind, id }: { kind: string; id?: string }) {
  const [page, setPage] = useState(9);
  return <OriginalView material={material(kind, id)} page={page} onPage={setPage} />;
}

describe('Original view (exact file format)', () => {
  beforeEach(() => {
    opened.calls = [];
    slides.shown = [];
    word.renderAsync.mockReset();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(8))));
  });

  it('shows PowerPoint slides at the asked slide, in the deck’s own shape, with safe links', async () => {
    render(<Harness kind="pptx" />);
    expect(await screen.findByText('Slide 9 of 39')).toBeInTheDocument();
    expect(slides.shown.at(-1)).toBe(8);  // slide 9 = index 8
    expect(slides.size.height / slides.size.width).toBeCloseTo(0.75, 2);  // 4:3 deck, read from presentation.xml
    const box = screen.getByTestId('slides-view');
    expect(box.querySelector('a[href^="javascript"]')).toBeNull();
    expect(box.querySelector('a[href="https://example.org"]')).toHaveAttribute('rel', 'noopener noreferrer');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Slide 10 of 39')).toBeInTheDocument();
    expect(slides.shown.at(-1)).toBe(9);
  });

  it('renders Word files with docx-preview and reuses a file already opened', async () => {
    word.renderAsync.mockImplementation(async (_d: unknown, el: HTMLElement) => { el.innerHTML = '<section>Unit 2</section>'; });
    const { unmount } = render(<Harness kind="docx" id="w1" />);
    await waitFor(() => expect(screen.getByTestId('word-view')).toHaveTextContent('Unit 2'));
    expect(fetch).toHaveBeenCalledTimes(1);
    unmount();
    render(<Harness kind="docx" id="w1" />);
    await waitFor(() => expect(word.renderAsync).toHaveBeenCalledTimes(2));
    expect(fetch).toHaveBeenCalledTimes(1);  // second open came from memory
  });
});
