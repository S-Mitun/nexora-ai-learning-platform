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

  it('keeps IDA* and snake_case plain while real emphasis still works', () => {
    const { container } = render(<Markdown text={'Use IDA* (Iterative Deepening A*) or SMA* (Simplified MA*); keep max_depth_limit; *really* and _this_ and *x*.'} />);
    expect(container.textContent).toContain('IDA* (Iterative Deepening A*) or SMA* (Simplified MA*)');
    expect(container.textContent).toContain('max_depth_limit');
    expect([...container.querySelectorAll('em')].map((e) => e.textContent)).toEqual(['really', 'this', 'x']);
  });

  it('keeps numbered lists together across blank lines, with their numbers and indented sub-points', () => {
    const text = ['3. **First:** one', '', '4. Second', '   - detail a', '   - detail b', '', '5. Third', '   continues here', '',
      'After the list.'].join('\n');
    const { container } = render(<Markdown text={text} />);
    const lists = container.querySelectorAll('ol');
    expect(lists).toHaveLength(1);
    expect(lists[0].getAttribute('start')).toBe('3');
    const items = lists[0].querySelectorAll(':scope > li');
    expect(items).toHaveLength(3);
    expect([...items[1].querySelectorAll('ul li')].map((l) => l.textContent)).toEqual(['detail a', 'detail b']);
    expect(items[2].textContent).toBe('Third continues here');
    expect(container.querySelector('p:last-child')?.textContent).toBe('After the list.');
  });
});
