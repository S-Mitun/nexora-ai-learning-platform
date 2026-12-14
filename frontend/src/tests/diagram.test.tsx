import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Markdown } from '../components/ui/Markdown';
import { MAX_DIAGRAM_CHARS } from '../components/ui/MermaidDiagram';
import i18n from '../i18n';

// jsdom cannot lay out SVG, so Mermaid is replaced by a stand-in that returns a deliberately hostile picture:
// the cleaning step must remove everything that could run.
const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async (_id: string, code: string) => {
    if (code.includes('broken')) throw new Error('Parse error on line 2');
    return {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>.n{fill:#eee}</style>'
        + '<script>window.__pwned=1</script><g class="n" onclick="window.__pwned=2"><text>Start</text></g>'
        + '<a href="javascript:window.__pwned=3"><text>Link</text></a>'
        + '<foreignObject><div onmouseover="window.__pwned=4">html</div></foreignObject>'
        // 23R: nothing may be loaded from, or reported to, another site
        + '<style>@import url(https://evil.example/a.css);.m{background:url("https://evil.example/track.png")}</style>'
        + '<image href="https://evil.example/track.png"/><a href="https://evil.example"><text>Go</text></a>'
        + '<path class="edge" d="M0 0" marker-end="url(#arrow)" style="fill:url(https://evil.example/f)"/></svg>',
    };
  }),
}));
vi.mock('mermaid', () => ({ default: mermaid }));

const fence = (code: string) => `Before\n\n\`\`\`mermaid\n${code}\n\`\`\`\n\nAfter`;

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

describe('Diagrams in notes (Mermaid)', () => {
  it('draws a diagram in strict mode and removes anything that could run', async () => {
    render(<Markdown text={fence('flowchart TD\n  A --> B')} diagrams />);
    const figure = await screen.findByRole('img', { name: 'Diagram' });
    expect(figure).toHaveTextContent('Start');
    expect(figure.querySelector('script, foreignObject')).toBeNull();
    expect([...figure.querySelectorAll('*')].some((el) => [...el.attributes].some((a) => a.name.startsWith('on')))).toBe(false);
    expect(figure.innerHTML).not.toContain('javascript:');
    expect(figure.innerHTML).not.toContain('evil.example');
    expect(figure.querySelector('.edge')).toHaveAttribute('marker-end', 'url(#arrow)'); // arrows still have their heads
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict', htmlLabels: false }));
    expect(screen.getByText('Before')).toBeInTheDocument();
    expect(screen.getByText('After')).toBeInTheDocument();
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('shows the diagram text with a plain message when it cannot be drawn', async () => {
    render(<Markdown text={fence('flowchart TD\n  broken -->')} diagrams />);
    expect(await screen.findByText('This diagram could not be drawn. Its text is below.')).toBeInTheDocument();
    expect(screen.getByText(/broken -->/)).toBeInTheDocument();
  });

  it('does not try to draw an over-long diagram', async () => {
    render(<Markdown text={fence(`flowchart TD\n${'  A --> B\n'.repeat(MAX_DIAGRAM_CHARS / 8)}`)} diagrams />);
    expect(await screen.findByText(/could not be drawn/)).toBeInTheDocument();
    expect(mermaid.render).not.toHaveBeenCalled();
  });

  it('elsewhere (answers, articles) a mermaid block stays plain code', async () => {
    render(<Markdown text={fence('flowchart TD\n  A --> B')} />);
    expect(screen.getByText(/flowchart TD/).closest('pre')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(mermaid.render).not.toHaveBeenCalled();
    expect(screen.queryByRole('img', { name: 'Diagram' })).toBeNull();
  });
});
