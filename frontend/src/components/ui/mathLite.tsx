/**
 * Readable rendering of simple LaTeX without a math library: Greek letters, common symbols, script/blackboard
 * letters (\mathcal{S} → 𝒮, \mathbb{R} → ℝ), accents (\hat{s} → ŝ), superscripts/subscripts and \frac.
 * Unknown commands are shown without their backslash, never as raw code.
 */
import type { ReactNode } from 'react';

const SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ',
  eta: 'η', theta: 'θ', Theta: 'Θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', Lambda: 'Λ', mu: 'μ', nu: 'ν',
  xi: 'ξ', Xi: 'Ξ', pi: 'π', Pi: 'Π', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', Sigma: 'Σ', tau: 'τ', upsilon: 'υ',
  phi: 'φ', Phi: 'Φ', varphi: 'φ', chi: 'χ', psi: 'ψ', Psi: 'Ψ', omega: 'ω', Omega: 'Ω', ell: 'ℓ',
  lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', infty: '∞', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠',
  approx: '≈', sim: '∼', simeq: '≃', equiv: '≡', propto: '∝', ll: '≪', gg: '≫', times: '×', cdot: '·', div: '÷',
  to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', leftrightarrow: '↔', Leftrightarrow: '⇔',
  mapsto: '↦', implies: '⇒', iff: '⇔', uparrow: '↑', downarrow: '↓',
  in: '∈', notin: '∉', ni: '∋', subseteq: '⊆', subset: '⊂', supseteq: '⊇', supset: '⊃', cup: '∪', cap: '∩',
  setminus: '∖', emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', nexists: '∄', sum: 'Σ', prod: 'Π', int: '∫',
  oint: '∮', sqrt: '√', pm: '±', mp: '∓', ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', mid: '|', vert: '|',
  Vert: '‖', lVert: '‖', rVert: '‖', lvert: '|', rvert: '|', '|': '‖',
  log: 'log', ln: 'ln', exp: 'exp', max: 'max', min: 'min', arg: 'arg', argmax: 'argmax', argmin: 'argmin',
  sin: 'sin', cos: 'cos', tan: 'tan', lim: 'lim', sup: 'sup', inf: 'inf', det: 'det', Pr: 'Pr',
  langle: '⟨', rangle: '⟩', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨', oplus: '⊕', otimes: '⊗',
  partial: '∂', nabla: '∇', circ: '∘', deg: '°', top: '⊤', bot: '⊥', perp: '⊥', parallel: '∥', angle: '∠',
  star: '⋆', ast: '∗', bullet: '•', prime: '′', therefore: '∴', because: '∵', models: '⊨', vdash: '⊢',
  aleph: 'ℵ', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ', triangle: '△', square: '□', checkmark: '✓',
};

/** \mathcal / \mathscr letters (script) and \mathbb letters (double-struck) as Unicode. */
const SCRIPT: Record<string, string> = {
  A: '𝒜', B: 'ℬ', C: '𝒞', D: '𝒟', E: 'ℰ', F: 'ℱ', G: '𝒢', H: 'ℋ', I: 'ℐ', J: '𝒥', K: '𝒦', L: 'ℒ', M: 'ℳ',
  N: '𝒩', O: '𝒪', P: '𝒫', Q: '𝒬', R: 'ℛ', S: '𝒮', T: '𝒯', U: '𝒰', V: '𝒱', W: '𝒲', X: '𝒳', Y: '𝒴', Z: '𝒵',
};
const DOUBLE: Record<string, string> = {
  N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ', P: 'ℙ', E: '𝔼', F: '𝔽', H: 'ℍ', B: '𝔹', '1': '𝟙',
};
/** Accents become combining marks on the letter they cover (ŝ, x̄, ṽ…). */
const ACCENT: Record<string, string> = {
  hat: '̂', widehat: '̂', bar: '̄', overline: '̄', tilde: '̃', widetilde: '̃',
  vec: '⃗', dot: '̇', ddot: '̈', acute: '́', grave: '̀', check: '̌', breve: '̆',
};
/** Commands that only change the font or spacing: keep their argument as plain text. */
const KEEP = new Set(['text', 'textrm', 'textit', 'textbf', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt',
  'boldsymbol', 'bm', 'operatorname', 'emph', 'underline', 'mbox', 'hbox']);
const SKIP = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'displaystyle',
  'textstyle', 'limits', 'nolimits', 'qquad', 'quad', ',', ';', ':', '!', ' ']);

/** Read one argument: {…} group or a single character/command. Returns [text, nextIndex]. */
function arg(src: string, i: number): [string, number] {
  while (src[i] === ' ') i += 1;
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

/** Plain text of a small expression (used inside accents and letter styles). */
export function mathText(src: string): string {
  const parts = renderMath(src, 'x');
  return parts.map((p) => (typeof p === 'string' ? p : '')).join('');
}

function letters(src: string, table: Record<string, string>): string {
  return [...mathText(src)].map((ch) => table[ch] ?? ch).join('');
}

function accent(src: string, mark: string): string {
  const text = mathText(src);
  return (text.length === 1 ? text + mark : `${text}${mark}`).normalize('NFC');  // ŝ as one letter where one exists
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
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
        const [a, j] = arg(src, i);
        const [b, k] = arg(src, j);
        flush();
        const simple = (s: string) => /^[\w.′']+$/.test(mathText(s));
        out.push(<span key={`${key}f${n++}`}>{simple(a) ? renderMath(a, `${key}a${n}`) : <>({renderMath(a, `${key}a${n}`)})</>}/
          {simple(b) ? renderMath(b, `${key}b${n}`) : <>({renderMath(b, `${key}b${n}`)})</>}</span>);
        i = k;
      } else if (name === 'sqrt') {
        const [a, j] = arg(src, i);
        buf += `√(${mathText(a)})`;
        i = j;
      } else if (name === 'mathcal' || name === 'mathscr') {
        const [a, j] = arg(src, i);
        buf += letters(a, SCRIPT);
        i = j;
      } else if (name === 'mathbb') {
        const [a, j] = arg(src, i);
        buf += letters(a, DOUBLE);
        i = j;
      } else if (ACCENT[name]) {
        const [a, j] = arg(src, i);
        buf += accent(a, ACCENT[name]);
        i = j;
      } else if (KEEP.has(name)) {
        const [a, j] = arg(src, i);
        buf += mathText(a);
        i = j;
      } else if (SKIP.has(name)) {
        buf += name === 'quad' || name === 'qquad' || name === ' ' ? ' ' : '';
      } else if (name === '{' || name === '}' || name === '_' || name === '%' || name === '&' || name === '#' || name === '$') {
        buf += name;
      } else if (name === '\\') {
        buf += ' ';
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
    } else if (ch === '&') {
      buf += ' ';
      i += 1;
    } else {
      buf += ch;
      i += 1;
    }
  }
  flush();
  return out;
}
