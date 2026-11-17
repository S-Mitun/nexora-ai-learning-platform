import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../components/ui/Markdown';

describe('Markdown renderer', () => {
  it('renders inline math readably: symbols, superscripts, subscripts and fractions', () => {
    const text = String.raw`BFS costs $O(b^{d+1})$ and UCS $O(b^{1 + \lfloor C^* / \varepsilon \rfloor})$; $\frac{n}{2} \leq x_i$.`;
    const { container } = render(<Markdown text={text} />);
    expect(container.textContent).toContain('O(bd+1)');
    expect(container.textContent).toContain('⌊');
    expect(container.textContent).toContain('ε');
    expect(container.textContent).toContain('(n)/(2) ≤ xi');
    expect(container.querySelectorAll('sup').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('sub')?.textContent).toBe('i');
    expect(container.textContent).not.toContain('\\');
  });

  it('never injects HTML from the text', () => {
    const { container } = render(<Markdown text={'<img src=x onerror="alert(1)"> **bold**'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('strong')?.textContent).toBe('bold');
  });
});
