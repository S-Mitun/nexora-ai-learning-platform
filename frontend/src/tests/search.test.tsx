import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../lib/api', async (original) => ({ ...(await original<typeof import('../lib/api')>()), api }));

import '../i18n';
import { ApiException } from '../lib/api';
import { Highlighted, InsideSearch } from '../features/materials/InsideSearch';

const hit = {
  material_id: 'm1', title: 'Introduction to AI', kind: 'pptx', page_from: 11, page_to: 12,
  text: 'Acting Humanly — also called Turing Test Approach', topic_ids: [], confirmed_topic_ids: [], match: 'both', score: 0.91,
};

function mount(q: string, onOpen = vi.fn(), subjectId?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><InsideSearch q={q} subjectId={subjectId} onOpen={onOpen} /></QueryClientProvider>);
  return onOpen;
}

describe('search inside materials (12R)', () => {
  beforeEach(() => api.get.mockReset());

  it('shows passages with their slides, highlights the words, and opens the file at that slide', async () => {
    api.get.mockResolvedValue({ results: [hit], scope: 'library', widened: false, evidence: 'strong', notes: [], terms: ['turing', 'test'] });
    const onOpen = mount('what is the turing test');
    const button = await screen.findByRole('button', { name: /Introduction to AI/ });
    expect(button).toHaveTextContent('slide 11–12');
    expect(screen.getAllByText(/turing/i, { selector: 'mark' })).toHaveLength(1);
    expect(api.get.mock.calls[0][0]).toBe('/search?q=what+is+the+turing+test&k=8');
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith('m1', 11, 'original');
    expect(screen.queryByText(/closest passages/)).not.toBeInTheDocument();
  });

  it('says plainly when nothing clearly answers, and searches one subject when one is chosen', async () => {
    api.get.mockResolvedValue({ results: [{ ...hit, kind: 'pdf', page_from: 3, page_to: 3 }], scope: 'subject', widened: false,
                                evidence: 'none', notes: [], terms: ['krebs'] });
    mount('krebs cycle', undefined, 's1');
    expect(await screen.findByText(/closest passages/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Introduction/ })).toHaveTextContent('p. 3');
    expect(api.get.mock.calls[0][0]).toContain('subject_id=s1&scope=subject');
  });

  it('stays quiet for very short input and explains a busy search', async () => {
    mount('ai');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
    api.get.mockRejectedValueOnce(new ApiException({ code: 'SEARCH_BUSY', message: 'Search is busy' }, 503));
    mount('search strategies');
    expect(await screen.findByText(/inside files is busy/)).toBeInTheDocument();
  });

  it('never treats words as patterns when highlighting', () => {
    render(<p data-testid="p"><Highlighted text="a (b) c* d" terms={['(b)', 'c*']} /></p>);
    expect(screen.getByTestId('p').querySelectorAll('mark')).toHaveLength(2);
  });
});
