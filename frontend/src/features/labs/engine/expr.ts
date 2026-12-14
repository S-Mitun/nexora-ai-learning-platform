/**
 * The small safe maths language of Nexora Labs (17R), in TypeScript.
 *
 * The same language is written in Python in `backend/app/labs/expr.py`, and both run the same cases from
 * `exprCases.json` next to this file. Change one only together with the other.
 *
 * Nothing is ever run as code: the text is cut into tokens, read by a recursive descent parser into a small tree, and
 * the tree is computed with numbers. Anything the language does not know is an error, never a guess. The operators and
 * functions are listed at the top of the Python file.
 */

const MAX_LENGTH = 400;
const MAX_NODES = 300;
const MAX_DEPTH = 40;

export const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

export type ExprCode = 'too_long' | 'bad_char' | 'syntax' | 'unknown_name' | 'unknown_function' | 'wrong_args' | 'domain' | 'div_zero' | 'too_big';

export class ExprError extends Error {
  constructor(public code: ExprCode, public detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'ExprError';
  }
}

type Op = '+' | '-' | '*' | '/' | '^' | '<' | '<=' | '>' | '>=' | '==' | '!=';
export type Expr =
  | { t: 'num'; v: number }
  | { t: 'name'; n: string }
  | { t: 'neg'; a: Expr }
  | { t: 'bin'; op: Op; a: Expr; b: Expr }
  | { t: 'call'; fn: string; args: Expr[] };
export type Values = Record<string, number>;

const COMPARE = new Set(['<', '<=', '>', '>=', '==', '!=']);

function finite(x: number): number {
  if (Number.isNaN(x)) throw new ExprError('domain');
  if (!Number.isFinite(x)) throw new ExprError('too_big');
  return x;
}
function need(ok: boolean, code: ExprCode = 'domain'): void {
  if (!ok) throw new ExprError(code);
}
function whole(x: number, lo: number, hi: number): number {
  need(x === Math.floor(x) && x >= lo && x <= hi);
  return x;
}
function power(a: number, b: number): number {
  need(!(a === 0 && b < 0), 'div_zero');
  need(!(a < 0 && b !== Math.floor(b)));
  return a ** b;
}
function fact(x: number): number {
  const n = whole(x, 0, 170);
  let out = 1;
  for (let i = 2; i <= n; i += 1) out *= i;
  return out;
}
function comb(n: number, k: number): number {
  const top = whole(n, 0, 1000);
  const pick = Math.min(whole(k, 0, top), top - k);
  let out = 1;
  for (let i = 1; i <= pick; i += 1) out = (out * (top - pick + i)) / i;
  return Math.floor(out + 0.5);
}
const positive = (fn: (x: number) => number) => (x: number) => { need(x > 0); return fn(x); };
const arc = (fn: (x: number) => number) => (x: number) => { need(x >= -1 && x <= 1); return fn(x); };

const ONE: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: arc(Math.asin), acos: arc(Math.acos), atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: positive(Math.log), log10: positive(Math.log10),
  log2: positive(Math.log2), sqrt: (x) => { need(x >= 0); return Math.sqrt(x); }, abs: Math.abs, floor: Math.floor,
  ceil: Math.ceil, round: (x) => Math.floor(x + 0.5), sign: (x) => (x > 0 ? 1 : x < 0 ? -1 : 0),
  rad: (x) => (x * Math.PI) / 180, deg: (x) => (x * 180) / Math.PI, fact, not: (x) => (x ? 0 : 1),
};
const TWO: Record<string, (a: number, b: number) => number> = {
  atan2: Math.atan2, pow: power, comb,
  mod: (a, b) => { need(b !== 0, 'div_zero'); return a - b * Math.floor(a / b); },
};
const MANY: Record<string, (xs: number[]) => number> = {
  min: (xs) => Math.min(...xs), max: (xs) => Math.max(...xs),
  and: (xs) => (xs.every(Boolean) ? 1 : 0), or: (xs) => (xs.some(Boolean) ? 1 : 0),
};
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isFunction = (n: string) => n === 'if' || has(ONE, n) || has(TWO, n) || has(MANY, n);
export const isReserved = (n: string) => isFunction(n) || has(CONSTANTS, n);

interface Token { kind: 'num' | 'name' | 'op'; text: string }

function tokens(text: string): Token[] {
  const re = /[ \t\r\n]*(?:((?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|==|!=|[-+*/^()<>,]))/y;
  const out: Token[] = [];
  const end = text.trimEnd().length;
  let at = 0;
  while (at < end) {
    re.lastIndex = at;
    const m = re.exec(text);
    if (!m) throw new ExprError('bad_char', text.slice(at).trim().slice(0, 1));
    out.push(m[1] !== undefined ? { kind: 'num', text: m[1] } : m[2] !== undefined ? { kind: 'name', text: m[2] } : { kind: 'op', text: m[3] });
    at = re.lastIndex;
  }
  return out;
}

class Parser {
  at = 0;
  private nodes = 0;
  constructor(private list: Token[]) {}

  peek(): string { return this.list[this.at]?.text ?? ''; }
  private take(): Token {
    const token = this.list[this.at];
    if (!token) throw new ExprError('syntax', 'the formula stops too early');
    this.at += 1;
    return token;
  }
  private expect(text: string): void {
    if (this.peek() !== text) throw new ExprError('syntax', `expected ${text}`);
    this.at += 1;
  }
  private make(node: Expr): Expr {
    this.nodes += 1;
    if (this.nodes > MAX_NODES) throw new ExprError('too_long');
    return node;
  }
  compare(depth: number): Expr {
    if (depth > MAX_DEPTH) throw new ExprError('too_long', 'too many brackets');
    let left = this.total(depth);
    if (COMPARE.has(this.peek())) {
      const op = this.take().text as Op;
      left = this.make({ t: 'bin', op, a: left, b: this.total(depth) });
      if (COMPARE.has(this.peek())) throw new ExprError('syntax', 'compare two things at a time');
    }
    return left;
  }
  private total(depth: number): Expr {
    let left = this.product(depth);
    while (this.peek() === '+' || this.peek() === '-') {
      const op = this.take().text as Op;
      left = this.make({ t: 'bin', op, a: left, b: this.product(depth) });
    }
    return left;
  }
  private product(depth: number): Expr {
    let left = this.unary(depth);
    while (this.peek() === '*' || this.peek() === '/') {
      const op = this.take().text as Op;
      left = this.make({ t: 'bin', op, a: left, b: this.unary(depth) });
    }
    return left;
  }
  private unary(depth: number): Expr {
    if (depth > MAX_DEPTH) throw new ExprError('too_long', 'too many signs');
    if (this.peek() === '-') {
      this.at += 1;
      return this.make({ t: 'neg', a: this.unary(depth + 1) });
    }
    if (this.peek() === '+') {
      this.at += 1;
      return this.unary(depth + 1);
    }
    return this.power(depth);
  }
  private power(depth: number): Expr {
    const base = this.atom(depth);
    if (this.peek() !== '^') return base;
    this.at += 1;
    return this.make({ t: 'bin', op: '^', a: base, b: this.unary(depth + 1) });
  }
  private atom(depth: number): Expr {
    const { kind, text } = this.take();
    if (kind === 'num') return this.make({ t: 'num', v: Number(text) });
    if (kind === 'name') {
      if (this.peek() === '(') return this.call(text, depth);
      if (isFunction(text)) throw new ExprError('syntax', `${text} needs brackets`);
      return this.make({ t: 'name', n: text });
    }
    if (text === '(') {
      const inner = this.compare(depth + 1);
      this.expect(')');
      return inner;
    }
    throw new ExprError('syntax', `${text} is in the wrong place`);
  }
  private call(fn: string, depth: number): Expr {
    if (!isFunction(fn)) throw new ExprError('unknown_function', fn);
    this.expect('(');
    const args = [this.compare(depth + 1)];
    while (this.peek() === ',') {
      this.at += 1;
      args.push(this.compare(depth + 1));
    }
    this.expect(')');
    const n = args.length;
    const ok = has(ONE, fn) ? n === 1 : has(TWO, fn) ? n === 2 : fn === 'if' ? n === 3 : n >= 1 && n <= 8;
    if (!ok) throw new ExprError('wrong_args', fn);
    return this.make({ t: 'call', fn, args });
  }
}

/** Text to tree, or ExprError. */
export function parse(text: string): Expr {
  if (text.length > MAX_LENGTH) throw new ExprError('too_long');
  const list = tokens(text);
  if (!list.length) throw new ExprError('syntax', 'the formula is empty');
  const parser = new Parser(list);
  const tree = parser.compare(0);
  if (parser.at !== list.length) throw new ExprError('syntax', `${parser.peek()} is in the wrong place`);
  return tree;
}

/** The parameters a formula uses (constants left out). */
export function names(x: Expr, out = new Set<string>()): Set<string> {
  if (x.t === 'name') { if (!has(CONSTANTS, x.n)) out.add(x.n); }
  else if (x.t === 'neg') names(x.a, out);
  else if (x.t === 'bin') { names(x.a, out); names(x.b, out); }
  else if (x.t === 'call') x.args.forEach((a) => names(a, out));
  return out;
}

/** The value of a tree, or ExprError (never Infinity or NaN). */
export function evaluate(x: Expr, values: Values): number {
  switch (x.t) {
    case 'num': return finite(x.v);
    case 'name':
      if (has(CONSTANTS, x.n)) return CONSTANTS[x.n];
      if (!has(values, x.n)) throw new ExprError('unknown_name', x.n);
      return finite(values[x.n]);
    case 'neg': return -evaluate(x.a, values);
    case 'call': {
      if (x.fn === 'if') return evaluate(evaluate(x.args[0], values) ? x.args[1] : x.args[2], values);
      const v = x.args.map((a) => evaluate(a, values));
      return finite(has(ONE, x.fn) ? ONE[x.fn](v[0]) : has(TWO, x.fn) ? TWO[x.fn](v[0], v[1]) : MANY[x.fn](v));
    }
    default: {
      const a = evaluate(x.a, values);
      const b = evaluate(x.b, values);
      switch (x.op) {
        case '+': return finite(a + b);
        case '-': return finite(a - b);
        case '*': return finite(a * b);
        case '/': need(b !== 0, 'div_zero'); return finite(a / b);
        case '^': return finite(power(a, b));
        case '<': return a < b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        case '==': return a === b ? 1 : 0;
        default: return a !== b ? 1 : 0;
      }
    }
  }
}

export const calculate = (text: string, values: Values = {}): number => evaluate(parse(text), values);

/** The value, or null where the formula has none there (a gap in a graph, not a made-up point). */
export function tryEvaluate(x: Expr, values: Values): number | null {
  try { return evaluate(x, values); } catch (err) { if (err instanceof ExprError) return null; throw err; }
}

const PREC: Record<string, number> = { '+': 2, '-': 2, '*': 3, '/': 3, '^': 5 };

/** A number as a person writes it: 12, 0.5, 9.81, 6.02 × 10^23 (for renderMath). */
export function num(x: number, digits = 4): string {
  if (!Number.isFinite(x)) return '?';
  if (x === 0) return '0';
  const size = Math.abs(x);
  if (size >= 1e6 || size < 1e-3) {
    const [m, p] = x.toExponential(digits - 1).split('e');
    return `${Number(m)} × 10^{${Number(p)}}`;
  }
  return String(Number(x.toPrecision(Math.max(digits, size >= 1 ? Math.floor(Math.log10(size)) + 1 : 0))));
}

/** The formula written for reading (small maths text for renderMath). With `values`, the numbers are put in. */
export function show(x: Expr, values?: Values, parent = 0): string {
  switch (x.t) {
    case 'num': return num(x.v, 6);
    case 'name': {
      if (x.n === 'pi') return 'π';
      if (values && has(values, x.n)) {
        const text = num(values[x.n]);
        return text.startsWith('-') || (text.includes('×') && parent >= 3) ? `(${text})` : text;
      }
      const m = /^([A-Za-z]+)_?([0-9A-Za-z]*)$/.exec(x.n);
      return m && m[2] ? `${m[1]}_{${m[2]}}` : x.n;
    }
    case 'neg': {
      const inner = `-${show(x.a, values, 4)}`;
      return parent >= 2 ? `(${inner})` : inner;
    }
    case 'call':
      if (x.fn === 'rad') return `${show(x.args[0], values, 6)}°`;
      return x.fn === 'sqrt' ? `√(${show(x.args[0], values)})` : `${x.fn}(${x.args.map((a) => show(a, values)).join(', ')})`;
    default: {
      const p = PREC[x.op] ?? 1;
      if (x.op === '^') return `${show(x.a, values, 6)}^{${show(x.b, values)}}`;
      const sign = { '*': '×', '<=': '≤', '>=': '≥', '==': '=', '!=': '≠' }[x.op as string] ?? x.op;
      const text = `${show(x.a, values, p)} ${sign} ${show(x.b, values, p + 1)}`;
      return p < parent ? `(${text})` : text;
    }
  }
}
