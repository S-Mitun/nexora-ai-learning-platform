import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../components/ui/Markdown';

describe('Markdown renderer', () => {
  it('renders inline math readably: symbols, superscripts, subscripts and fractions', () => {
    const text = String.raw`BFS costs $O(b^{d+1})$ and UCS $O(b^{1 + \lfloor C^* / \varepsilon \rfloor})$; $\frac{n}{2} \leq x_i$.`;
    const { container } = render(<Markdown text={text} />);
    expect(container.textContent).toContain('O(bd+1)');
    expect(container.textContent).toContain('⌊');
    expect(container.textContent).toContain('ε');
    expect(container.textContent).toContain('n/2 ≤ xi');  // simple fractions stay simple
    expect(container.querySelectorAll('sup').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('sub')?.textContent).toBe('i');
    expect(container.textContent).not.toContain('\\');
  });

  it('reads bracket-style maths, script letters, accents and Greek capitals - no raw TeX ever shows', () => {
    const text = String.raw`A model is \((\mathcal{S},\mathcal{A},\mathcal{M},\Pi)\) with \(\hat{s}_{t+1} = g_\theta(s_t, a_t)\) and \[\mathbb{E}[x] \le \frac{a+b}{2}\]`;
    const { container } = render(<Markdown text={text} />);
    expect(container.textContent).toContain('(𝒮,𝒜,ℳ,Π)');
    expect(container.textContent).toContain('ŝ');
    expect(container.textContent).toContain('𝔼[x] ≤ (a+b)/2');
    expect(container.textContent).not.toMatch(/\|mathcal|hat|frac/);
  });

  it('shows citations as small superscripts, not bracketed codes', () => {
    const { container } = render(<Markdown text={'Agents keep a state [M1, M2] and models [W3].'} />);
    expect(container.textContent).toBe('Agents keep a state M1,M2 and models W3.');
    expect([...container.querySelectorAll('sup')].map((s) => s.textContent)).toEqual(['M1,M2', 'W3']);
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

describe('Markdown tables (14R comparison notes)', () => {
  it('renders a header row, rows and inline formatting inside cells', () => {
    render(<Markdown text={'Compare:\n\n| Search | Frontier |\n|---|:---:|\n| **BFS** | queue [S1] |\n| DFS | stack |\n\nAfter.'} />);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Search', 'Frontier']);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('BFS').tagName).toBe('STRONG');
    expect(screen.getByText('After.')).toBeInTheDocument();
  });

  it('keeps a code block inside a list item whole and in its place (worked subnetting steps)', () => {
    const text = [
      '3. **Find the network address**  ',
      '   - Write the IP address in binary:',
      '',
      '     ```',
      '     192. 168. 10. 75',
      '     11000000. 10101000. 00001010. 01001011',
      '     ```',
      '',
      '   - Apply the mask:',
      '',
      '     ```',
      '     11000000. 10101000. 00001010. 01000000',
      '     ```',
      '',
      '   - Convert back to decimal → **192.168.10.64**.',
      '4. **Determine the broadcast address**',
    ].join('\n');
    const { container } = render(<Markdown text={text} />);
    const blocks = [...container.querySelectorAll('pre')].map((p) => p.textContent);
    expect(blocks).toEqual(['192. 168. 10. 75\n11000000. 10101000. 00001010. 01001011', '11000000. 10101000. 00001010. 01000000']);
    expect(container.textContent).not.toContain('```');
    const list = container.querySelector('ol')!;
    expect(list.getAttribute('start')).toBe('3'); // never "192" from a line of the code
    expect(list.children).toHaveLength(2);
    // in order: the step, its code, the next step, its code, the conclusion
    const firstItem = list.children[0].textContent ?? '';
    expect(firstItem.indexOf('Write the IP')).toBeLessThan(firstItem.indexOf('192. 168'));
    expect(firstItem.indexOf('01001011')).toBeLessThan(firstItem.indexOf('Apply the mask'));
    expect(firstItem.indexOf('01000000')).toBeLessThan(firstItem.indexOf('Convert back'));
  });
});
