import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const opened = vi.hoisted(() => ({ calls: [] as unknown[][], rendition: null as unknown }));
vi.mock('../features/materials/hooks', () => ({
  openMaterialFile: async (...args: unknown[]) => {
    opened.calls.push(args);
    return { url: 'https://storage.test/file', mime: '', rendition: opened.rendition };
  },
}));
const posted = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api: {
    post: async (url: string) => { posted.urls.push(url); return { status: 'queued' }; },
    get: async () => ({ count: 39, urls: Array.from({ length: 39 }, (_, i) => `https://storage.test/slides/${i + 1}.webp`) }),
  },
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
    opened.rendition = null;
    posted.urls = [];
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

  it('shows the exact view made by PowerPoint when it is ready - no in-browser approximation', async () => {
    opened.rendition = { status: 'ready', url: 'https://storage.test/rendition.pdf', available: true };
    render(<Harness kind="pptx" />);
    const frame = await screen.findByTestId('exact-view');
    expect(frame.getAttribute('src')).toBe('https://storage.test/rendition.pdf#page=9&view=Fit&toolbar=0&navpanes=0');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('exact-view').getAttribute('src')).toContain('#page=10');
    expect(slides.shown).toEqual([]);  // the approximate renderer never ran
    expect(fetch).not.toHaveBeenCalled();  // and the .pptx itself was not downloaded
    expect(opened.calls[0][3]).toEqual({ record: true });
  });

  it('asks for the exact view when it is missing and says the quick preview is temporary', async () => {
    opened.rendition = { status: 'missing', url: null, available: true };
    render(<Harness kind="pptx" />);
    expect(await screen.findByText(/the exact view \(made by PowerPoint\/Word\) is being prepared/)).toBeInTheDocument();
    await waitFor(() => expect(posted.urls).toEqual(['/materials/m1/render']));
    expect(await screen.findByText('Slide 9 of 39')).toBeInTheDocument();
  });

  it('old .ppt files are shown from their converted PDF', async () => {
    opened.rendition = { status: 'ready', url: 'https://storage.test/r.pdf', available: true };
    render(<Harness kind="ppt" id="old" />);
    expect((await screen.findByTestId('exact-view')).getAttribute('src')).toContain('r.pdf#page=9');
  });

  it('shows one clean slide picture at a time from the exact view, with buttons and arrow keys', async () => {
    opened.rendition = { status: 'ready', url: 'https://storage.test/rendition.pdf', available: true, slides: 39 };
    render(<Harness kind="pptx" />);
    const slide = await screen.findByTestId('exact-slide');
    expect(slide).toHaveAttribute('src', 'https://storage.test/slides/9.webp');
    expect(screen.getByText('Slide 9 of 39')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('exact-slide')).toHaveAttribute('src', 'https://storage.test/slides/10.webp');
    screen.getByTestId('exact-slide').closest('[tabindex]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(await screen.findByText('Slide 9 of 39')).toBeInTheDocument();
    expect(slides.shown).toEqual([]);
    expect(posted.urls).toEqual([]);  // pictures exist: nothing to make
  });

  it('an exact view made before slide pictures existed is made again once', async () => {
    opened.rendition = { status: 'ready', url: 'https://storage.test/rendition.pdf', available: true, slides: 0 };
    render(<Harness kind="pptx" />);
    expect(await screen.findByTestId('exact-view')).toBeInTheDocument();  // the PDF meanwhile
    await waitFor(() => expect(posted.urls).toEqual(['/materials/m1/render']));
  });
});
