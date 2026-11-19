import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../lib/api', () => ({ api }));

import '../i18n';
import { TooltipProvider } from '../components/ui/overlays';
import { DocumentView } from '../features/documents/DocumentView';
import type { DocumentReading } from '../types';

const ready: DocumentReading = {
  status: 'ready', material_status: 'ready', kind: 'pdf', version_id: 'v1', error: null, analysed_at: '',
  search: { passages: 12, searchable: 12 },
  summary: {
    page_count: 2, element_count: 9, element_kinds: { heading: 2, paragraph: 3, list_item: 2, table: 1, notes: 1 },
    outline: [{ title: 'Unit 2: Search', level: 1, page: 1 }, { title: 'Depth-first search', level: 2, page: 2 }],
    outline_source: 'headings', keyphrases: ['breadth first search', 'fifo queue', 'http www'], language: 'en-IN', languages: { 'en-IN': 2 },
    mixed_script_pages: 0, level: { label: 'moderate', confidence: 0.62, probabilities: { easy: 0.1, moderate: 0.62, difficult: 0.2, advanced: 0.08 } },
    level_model: 'trained', ocr: { pages: 1, engines: { tesseract: 1 }, confidence: 0.72, quality: 'partly' },
    furniture_removed: 4, screening: { by: 'prompt-guard', flagged_pages: [2] },
  },
  pages: [
    { page_no: 1, method: 'text', engine: null, language: 'en-IN', mixed_script: false, ocr_confidence: null, ocr_quality: null,
      keyphrases: ['breadth first search'], level: 'easy', level_confidence: 0.7, flagged: false },
    { page_no: 2, method: 'ocr', engine: 'tesseract', language: 'en-IN', mixed_script: false, ocr_confidence: 0.72, ocr_quality: 'partly',
      keyphrases: ['stack'], level: 'moderate', level_confidence: 0.5, flagged: true },
  ],
};
const elements = (page: number) => page === 1 ? [
  { page_no: 1, seq: 1, kind: 'heading', text: 'Unit 2: Search', heading_level: 1, bbox: null, section_path: [] },
  { page_no: 1, seq: 2, kind: 'paragraph', text: 'BFS explores level by level.', heading_level: null, bbox: null, section_path: [] },
  { page_no: 1, seq: 3, kind: 'list_item', text: 'uses a FIFO queue', heading_level: null, bbox: null, section_path: [] },
  { page_no: 1, seq: 4, kind: 'list_item', text: 'complete for finite b', heading_level: null, bbox: null, section_path: [] },
  { page_no: 1, seq: 5, kind: 'table', text: 'Search | Frontier\nBFS | Queue', heading_level: null, bbox: null, section_path: [] },
] : [
  { page_no: 2, seq: 1, kind: 'heading', text: 'Depth-first search', heading_level: 2, bbox: null, section_path: [] },
  { page_no: 2, seq: 2, kind: 'notes', text: 'Notes: mention backtracking', heading_level: null, bbox: null, section_path: [] },
];

function Harness({ onOriginal }: { onOriginal: (p: number) => void }) {
  const [page, setPage] = useState(1);
  return <DocumentView materialId="m1" page={page} onPage={setPage} onShowOriginal={onOriginal} />;
}

function mount(onOriginal = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><TooltipProvider><Harness onOriginal={onOriginal} /></TooltipProvider></QueryClientProvider>);
  return onOriginal;
}

describe('What Nexora read (09R)', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.post.mockReset();
  });

  it('shows the overview in words, the outline, and each page as headings, lists, tables and notes', async () => {
    api.get.mockImplementation(async (url: string) => {
      const m = /pages\/(\d+)$/.exec(url);
      if (m) return { page: { ...ready.pages[Number(m[1]) - 1], text: '' }, elements: elements(Number(m[1])) };
      return ready;
    });
    const onOriginal = mount();
    expect(await screen.findByText('2 pages read')).toBeInTheDocument();
    expect(screen.getByText('Searchable: 12 passages')).toBeInTheDocument();  // 11R: ready to be found by meaning
    expect(screen.getByText(/Language: English/)).toBeInTheDocument();
    expect(screen.getByText(/Reads as: Moderate/)).toBeInTheDocument();
    expect(screen.getByText(/1 scanned page/)).toHaveTextContent('read partly — check the text');
    expect(document.body.textContent).not.toMatch(/OCR|prompt-guard|Sarvam|Tesseract|level model/);
    expect(screen.getByText(/1 page contains instructions to an AI/)).toBeInTheDocument();
    expect(screen.getByText('fifo queue')).toBeInTheDocument();
    expect(screen.queryByText('http www')).toBeNull();  // pieces of a web address are not key phrases

    expect(await screen.findByRole('heading', { name: 'Unit 2: Search' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      expect.arrayContaining(['uses a FIFO queue', 'complete for finite b']));
    expect(screen.getByRole('cell', { name: 'Queue' })).toBeInTheDocument();
    expect(screen.getByText('Text layer')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Depth-first search/ }));  // outline jumps to page 2
    expect(await screen.findByText('mention backtracking')).toBeInTheDocument();
    expect(screen.getByText('Speaker notes')).toBeInTheDocument();
    expect(screen.getByText(/Scanned page/)).toBeInTheDocument();  // what happened, not which engine
    expect(screen.getByText(/Contains instructions to an AI/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show this page in the original' }));
    expect(onOriginal).toHaveBeenCalledWith(2);
  });

  it('says "a mix of levels" when no level clearly leads', async () => {
    const mixed = { ...ready, summary: { ...ready.summary!, level: { label: 'easy' as const, confidence: 0.32,
      probabilities: { easy: 0.32, moderate: 0.18, difficult: 0.2, advanced: 0.3 } } } };
    api.get.mockImplementation(async (url: string) => (/pages\/\d+$/.test(url) ? { page: { ...ready.pages[0], text: '' }, elements: [] } : mixed));
    mount();
    expect(await screen.findByText(/Reads as: a mix of levels/)).toBeInTheDocument();
  });

  it('offers to read older uploads and polls while reading', async () => {
    let state: Partial<DocumentReading> = { status: 'not_read', kind: 'pdf', summary: null, pages: [] };
    api.get.mockImplementation(async () => state);
    api.post.mockImplementation(async () => { state = { status: 'reading', kind: 'pdf', summary: null, pages: [] }; return { status: 'reading' }; });
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Read it now' }));
    expect(api.post).toHaveBeenCalledWith('/materials/m1/document/read', {});
    await waitFor(() => expect(screen.getAllByText(/Reading the file/).length).toBeGreaterThan(0));
  });
});
