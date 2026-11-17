/**
 * Readable rendering of simple inline LaTeX ($…$) without a math library: Greek letters, common symbols,
 * superscripts/subscripts and \frac. Unknown commands are shown without their backslash, never as raw code.
 */
import type { ReactNode } from 'react';

const SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', epsilon: 'ε', varepsilon: 'ε', theta: 'θ', lambda: 'λ',
  mu: 'μ', pi: 'π', sigma: 'σ', Sigma: 'Σ', tau: 'τ', phi: 'φ', varphi: 'φ', omega: 'ω', Omega: 'Ω', eta: 'η', rho: 'ρ',
  lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', infty: '∞', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠',
  approx: '≈', times: '×', cdot: '·', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', in: '∈', notin: '∉',
  subseteq: '⊆', subset: '⊂', cup: '∪', cap: '∩', emptyset: '∅', forall: '∀', exists: '∃', sum: 'Σ', prod: 'Π',
  sqrt: '√', pm: '±', ldots: '…', dots: '…', cdots: '⋯', mid: '|', vert: '|', log: 'log', ln: 'ln', max: 'max', min: 'min',
  langle: '⟨', rangle: '⟩', neg: '¬', land: '∧', lor: '∨', oplus: '⊕', partial: '∂', nabla: '∇', circ: '∘', deg: '°',
};

/** Read one argument: {…} group or a single character/command. Returns [text, nextIndex]. */
function arg(src: string, i: number): [string, number] {
  if (src[i] === '{') {
    let depth = 0;
    for (let j = i; j < src.length; j += 1) {
      if (src[j] === '{') depth += 1;
      else if (src[j] === '}') { depth -= 1; if (depth === 0) return [src.slice(i + 1, j), j + 1]; }
    }
    return [src.slice(i + 1), src.length];
  }
  if (src[i] === '\\') {
    const m = /^\\[A-Za-z]+/.exec(src.slice(i));
    if (m) return [m[0], i + m[0].length];
  }
  return [src[i] ?? '', i + 1];
}

export function renderMath(src: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let buf = '';
  let n = 0;
  const flush = () => { if (buf) { out.push(buf); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(src.slice(i));
      const name = m ? m[1] : '';
      i += m ? m[0].length : 1;
      if (name === 'frac') {
        const [a, j] = arg(src, i);
        const [b, k] = arg(src, j);
        flush();
        out.push(<span key={`${key}f${n++}`}>({renderMath(a, `${key}a${n}`)})/({renderMath(b, `${key}b${n}`)})</span>);
        i = k;
      } else if (name === 'left' || name === 'right' || name === ',' || name === ';' || name === '!' || name === 'quad') {
        buf += name === 'quad' ? ' ' : '';
      } else if (name === 'text' || name === 'mathrm' || name === 'mathbf' || name === 'mathit' || name === 'operatorname') {
        const [a, j] = arg(src, i);
        buf += a;
        i = j;
      } else if (name.length === 1 && !/[A-Za-z]/.test(name)) {
        buf += name; // \{ \} \_ \%
      } else {
        buf += SYMBOLS[name] ?? name;
      }
    } else if (ch === '^' || ch === '_') {
      const [a, j] = arg(src, i + 1);
      flush();
      const inner = renderMath(a, `${key}s${n}`);
      out.push(ch === '^' ? <sup key={`${key}p${n++}`}>{inner}</sup> : <sub key={`${key}d${n++}`}>{inner}</sub>);
      i = j;
    } else if (ch === '{' || ch === '}') {
      i += 1;
    } else {
      buf += ch;
      i += 1;
    }
  }
  flush();
  return out;
}
