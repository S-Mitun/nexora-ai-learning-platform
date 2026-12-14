"""Does each line of a derivation follow from the lines before it? (25R)

Every step ends in one of three honest results:
- follows      proved with algebra (SymPy, from trees read by our own parser), and no test point speaks against it;
- fails        a concrete example: values for which the lines before are true and this line is not. Both sides are
               worked out again with 40 digits from the student's own lines, so the example can be checked by hand;
- unsure       neither. `reason` says why (no proof found although n points match, not supported, time ran out, ...).

How a step is judged: the known lines (what is given, and the lines before) are solved for one name after another, the
result is put into the new line, and the new line must become true for every value. Before that, points that make the
known lines true are tried: simple numbers first, with 0 and negative numbers, then others. Points where a line has no
value are skipped and the conditions (x is not 0, x > 0) are told to the student.
"""

from __future__ import annotations

import random
import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from fractions import Fraction
from typing import Any

import mpmath as mp
import sympy as sp

from app.checker import maths
from app.checker.maths import ExprError, Undefined, Unsupported
from app.labs import expr as lab

MAX_LINES = 30
POINTS = 40  # points tried beyond the simple ones
EXACT = mp.mpf(10) ** -18  # two sides further apart than this (relative) are different
ROUGH = mp.mpf(10) ** -9  # the same when an integral had to be worked out numerically
ASSUME = ("any", "positive", "not_zero", "whole")


@dataclass
class Line:
    """One readable line. `sides` holds one (left, right) per alternative: "x = 2 or x = -2" has two."""
    no: int  # the line the student typed it on
    text: str
    sides: list[tuple[Any, Any]] = field(default_factory=list)
    value: Any = None  # an expression without "="
    claim: tuple[Any, Any] | None = None  # "= ..." : this must equal the side or expression before
    rounded_to: int | None = None  # digits after the point when one side is a plain decimal
    approx: bool = False
    error: tuple[str, str] | None = None  # (code, detail) when the line cannot be read


_OR = re.compile(r"\bor\b|,\s*(?=[A-Za-z]\w*\s*=)", re.IGNORECASE)
_DECIMAL = re.compile(r"\s*-?\s*\d+(?:\.(\d+))?\s*$")
_LEADING = re.compile(r"^\s*(?:⇒|=>|->|→|∴|therefore|so|hence|then)\s*[,:]?\s*", re.IGNORECASE)


def _places(text: str) -> int | None:
    m = _DECIMAL.match(text)
    return len(m.group(1) or "") if m else None


def read_lines(texts: list[str], words: Mapping[str, str] | None = None) -> list[Line]:
    """The typed lines as trees. A chain "a = b = c" becomes two lines with the same number."""
    out: list[Line] = []
    for no, raw in enumerate(texts, start=1):
        text = _LEADING.sub("", raw).strip().rstrip(".;,")
        if not text:
            continue
        try:
            out += _read_one(no, text, out[-1] if out else None, words)
        except ExprError as exc:
            out.append(Line(no, text, error=(exc.code, exc.detail)))
        except Unsupported as exc:
            out.append(Line(no, text, error=(exc.code, exc.detail)))
    return out


def _read_one(no: int, text: str, before: Line | None, words: Mapping[str, str] | None) -> list[Line]:
    if re.search(r"==|<|>|≤|≥|≠|!=", text):
        raise Unsupported("not_equation")
    approx = "≈" in text or "~" in text
    marked = text.replace("≈", "=").replace("~", "=")
    if "±" in marked or "+-" in marked:
        marked = marked.replace("+-", "±")
        if marked.count("±") > 1 or marked.count("=") != 1:
            raise Unsupported("plus_minus")
        marked = f"{marked.replace('±', '+')} or {marked.replace('±', '-')}"
    options = [p for p in _OR.split(marked) if p and p.strip()]
    if len(options) > 1:
        sides = []
        for option in options[:6]:
            halves = option.split("=")
            if len(halves) == 1 and sides:  # x = 2 or 3
                halves = [None, option]
            if len(halves) != 2:
                raise ExprError("syntax", "write each choice as x = ...")
            right = maths.read(halves[1], words)
            sides.append((sides[0][0] if halves[0] is None else maths.read(halves[0], words), right))
        return [Line(no, text, sides=sides, approx=approx)]
    pieces = marked.split("=")
    if len(pieces) == 1:
        return [Line(no, text, value=maths.read(marked, words))]
    out: list[Line] = []
    if not pieces[0].strip():  # "= ..." goes on from the line before
        if before is None or before.error or len(before.sides) > 1:
            raise Unsupported("nothing_before")
        start = before.sides[0][1] if before.sides else before.value
        top = before.sides[0][0] if before.sides else None
        pieces = pieces[1:]
    else:
        start, top = maths.read(pieces[1], words), maths.read(pieces[0], words)
        out.append(Line(no, text, sides=[(top, start)], approx=approx, rounded_to=_places(pieces[1])))
        pieces = pieces[2:]
    for piece in pieces:
        tree = maths.read(piece, words)
        out.append(Line(no, text, claim=(start, tree), sides=[(top, tree)] if top is not None else [],
                        value=None if top is not None else tree, approx=approx, rounded_to=_places(piece)))
        start = tree
    return out


# ----------------------------------------------------------------- trees → SymPy
_SYMPY = {
    "sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "asin": sp.asin, "acos": sp.acos, "atan": sp.atan, "sinh": sp.sinh,
    "cosh": sp.cosh, "tanh": sp.tanh, "exp": sp.exp, "ln": sp.log, "sqrt": sp.sqrt, "abs": sp.Abs, "sign": sp.sign,
    "floor": sp.floor, "ceil": sp.ceiling, "fact": sp.factorial, "comb": sp.binomial, "atan2": sp.atan2,
    "min": sp.Min, "max": sp.Max,
}


def to_sympy(tree: Any, symbols: Mapping[str, sp.Symbol]) -> sp.Expr:
    """Built node by node from our tree. Text is never given to SymPy's own parsers."""
    kind = tree[0]
    if kind == "num":
        return sp.Rational(tree[1].numerator, tree[1].denominator)
    if kind == "name":
        if tree[1] in symbols:
            return symbols[tree[1]]
        return {"pi": sp.pi, "e": sp.E}[tree[1]]
    if kind == "neg":
        return -to_sympy(tree[1], symbols)
    if kind == "bin":
        op, a, b = tree[1], to_sympy(tree[2], symbols), to_sympy(tree[3], symbols)
        if op == "/" and b == 0:
            raise Unsupported("division_by_zero")
        if op == "^":
            size = abs(b) * (sp.log(abs(a)) if a.is_number and a != 0 else 10) if b.is_number else 0
            if float(size) > 1000 or maths.terms(tree) > maths.MAX_TERMS:
                raise Unsupported("too_big")
            return a ** b
        if op not in "+-*/":
            raise Unsupported("not_equation", op)
        return a + b if op == "+" else a - b if op == "-" else a * b if op == "*" else a / b
    if kind == "call":
        fn, args = tree[1], [to_sympy(a, symbols) for a in tree[2]]
        if fn in ("log10", "log2"):
            return sp.log(args[0]) / sp.log(10 if fn == "log10" else 2)
        if fn in ("rad", "deg"):
            return args[0] * sp.pi / 180 if fn == "rad" else args[0] * 180 / sp.pi
        if fn == "pow":
            return to_sympy(("bin", "^", *tree[2]), symbols)
        if fn not in _SYMPY:
            raise Unsupported("not_supported", fn)
        if fn in ("fact", "comb") and any(a.is_number and abs(a) > 1000 for a in args):
            raise Unsupported("too_big")
        return _SYMPY[fn](*args)
    if kind == "int" and len(tree) == 5:
        x = sp.Symbol(f"{tree[2][1]}_inside", real=True)
        inner = to_sympy(tree[1], {**symbols, tree[2][1]: x})
        done = sp.integrate(inner, (x, to_sympy(tree[3], symbols), to_sympy(tree[4], symbols)))
        if done.has(sp.Integral):
            raise Unsupported("integral")
        return done
    raise Unsupported("integral" if kind == "int" else "not_supported", kind)


def _surely_not_zero(e: sp.Expr) -> bool:
    """A real value that is clearly not 0 at one allowed point: no need to look for a proof."""
    for k, start in enumerate((2, 3)):
        at = {s: sp.Integer(start + i) if s.is_integer else sp.Rational(7 * (start + i) + 3 * k + 1, 5)
              for i, s in enumerate(sorted(e.free_symbols, key=lambda s: s.name))}
        try:
            v = e.subs(at).evalf(30)
            if v.is_real and v.is_finite and abs(v) > sp.Float("1e-12"):
                return True
        except (TypeError, ValueError, ZeroDivisionError, OverflowError, AttributeError):
            continue
    return False


def _zero(e: sp.Expr) -> bool:
    """Is this expression 0 for every value? True only when algebra shows it."""
    if e == 0:
        return True
    if _surely_not_zero(e):
        return False
    tries = (
        sp.expand, lambda x: sp.numer(sp.cancel(sp.together(x))), sp.simplify,
        lambda x: sp.simplify(sp.expand_log(x)), lambda x: sp.trigsimp(sp.expand_trig(x)),
        lambda x: sp.simplify(sp.expand(x.rewrite(sp.exp))), lambda x: sp.radsimp(sp.sqrtdenest(x)),
    )
    for method in tries:
        try:
            if method(e) == 0:
                return True
        except (NotImplementedError, ValueError, TypeError, AttributeError, ZeroDivisionError, RecursionError):
            continue
    return False


# ----------------------------------------------------------------- the judge
@dataclass
class Case:
    """Known lines, the new line, and what the student said about the names."""
    known: list[list[tuple[Any, Any]]]  # each: alternatives
    target: list[tuple[Any, Any]]
    assume: Mapping[str, str]
    labels: list[str] = field(default_factory=list)  # the student's text of each known line
    also: list[Any] = field(default_factory=list)  # the student's own line when its derivative is compared

    def __post_init__(self) -> None:
        trees = [t for line in [*self.known, self.target] for pair in line for t in pair]
        self.names = sorted(set().union(*(maths.names(t) for t in trees)))
        self.needs = []
        for t in [*trees, *self.also]:
            self.needs += [n for n in maths.needs(t) if n not in self.needs and maths.names(n[1]) <= set(self.names)]
        self.tolerance = ROUGH if any(maths.has(t, "int") for t in trees) else EXACT
        self.symbols = {n: sp.Symbol(n, **self._facts(n)) for n in self.names}

    def _facts(self, name: str) -> dict[str, bool]:
        """What may be used in a proof: the student's own words, and that every line has a value."""
        said = self.assume.get(name, "any")
        facts = {"real": True}
        told = {kind for kind, part in self.needs if part == ("name", name)}
        if said == "positive" or "positive" in told or {"nonzero", "not_negative"} <= told:
            facts["positive"] = True
        elif "not_negative" in told:
            facts["nonnegative"] = True
        elif said == "not_zero" or "nonzero" in told:
            facts["nonzero"] = True
        if said == "whole":
            facts["integer"] = True
        return facts

    def never_zero(self, c: sp.Expr) -> bool:
        """Is this factor not 0 because some line divides by it (or takes its logarithm)?"""
        if c.is_nonzero:
            return True
        told = [to_sympy(part, self.symbols) for kind, part in self.needs if kind in ("nonzero", "positive")]
        told = [t for t in told if t.free_symbols]
        return all(f.is_nonzero or any((f / t).cancel().is_number for t in told) for f, _ in sp.factor_list(c)[1]) \
            if c.is_polynomial(*c.free_symbols) else False

    def one(self, pairs: list[tuple[Any, Any]]) -> sp.Expr:
        """A line as one expression that is 0 exactly when the line is true (alternatives are multiplied)."""
        out = sp.Integer(1)
        for left, right in pairs:
            out *= to_sympy(left, self.symbols) - to_sympy(right, self.symbols)
        return out


@dataclass
class Solved:
    """The known lines solved one name after another."""
    order: list[tuple[sp.Symbol, sp.Expr]]  # (name, its equation = 0), to be worked out from the last to the first
    put: dict[sp.Symbol, sp.Expr]
    rest: list[sp.Expr]  # equations no name could be taken out of
    not_zero: list[sp.Expr]
    clash: bool = False


def solve_known(case: Case) -> Solved:
    out = Solved([], {}, [], [])
    waiting = [sp.numer(sp.together(case.one(k))) for k in case.known]
    while waiting:
        best = None
        for i, e in enumerate(waiting):
            for s in sorted(e.free_symbols, key=lambda s: (not s.name.startswith("d") or "_d" not in s.name, s.name)):
                if not e.is_polynomial(s) or sp.degree(e, s) != 1:
                    continue
                c = sp.expand(e).coeff(s, 1)
                cost = 0 if c.is_number else 1 if case.never_zero(c) else 2
                if best is None or cost < best[0]:
                    best = (cost, i, s, c)
        if best is None:
            break
        cost, i, s, c = best
        e = waiting.pop(i)
        value = sp.together((-(sp.expand(e) - sp.expand(c * s))) / c)
        if cost == 2:
            out.not_zero.append(c)
        out.order.append((s, e))
        out.put = {k: sp.together(v.subs(s, value)) for k, v in out.put.items()} | {s: value}
        waiting = [sp.numer(sp.together(w.subs(s, value))) for w in waiting]
        waiting = [w for w in waiting if sp.expand(w) != 0]
    for w in waiting:
        if not w.free_symbols:
            out.clash = out.clash or not _zero(w)
        else:
            out.rest.append(w)
    return out


# ------------------------------------------------------ points that make the known lines true
_FIRST = (2, 3, 5, 7, 4, 6, 9, 8, 10, 11)


def _allowed(v: Fraction, said: str) -> bool:
    if said == "positive":
        return v > 0
    return v != 0 if said == "not_zero" else v.denominator == 1 if said == "whole" else True


def _choices(free: list[str], assume: Mapping[str, str]) -> Iterator[dict[str, Fraction]]:
    """Values for the free names: easy ones a student can check first, then 0 and negatives, then others."""
    sets: list[dict[str, Fraction]] = [
        {n: Fraction(_FIRST[i % 10]) for i, n in enumerate(free)},
        {n: Fraction(_FIRST[i % 10] * (-1) ** (i + 1)) for i, n in enumerate(free)},
        {n: Fraction(-_FIRST[i % 10]) for i, n in enumerate(free)}, {n: Fraction(1) for n in free},
        {n: Fraction(1, 2) + i for i, n in enumerate(free)},
    ]
    for j, name in enumerate(free[:8]):  # one name 0 or -1, the others easy
        for v in (0, -1):
            sets.append({n: Fraction(v if i == j else _FIRST[i % 10]) for i, n in enumerate(free)})
    rng = random.Random(25)
    for k in range(POINTS):
        top = 3 if k < POINTS // 2 else 12
        sets.append({n: Fraction(rng.randint(1 if k % 3 else -top * 10, top * 10), rng.choice((1, 2, 4, 5, 10)))
                     for n in free})
    seen = set()
    for s in sets:
        key = tuple(s.values())
        if key not in seen and all(_allowed(v, assume.get(n, "any")) for n, v in s.items()):
            seen.add(key)
            yield s


def _roots(e: sp.Expr, s: sp.Symbol) -> list[Any] | None:
    """Real values of `s` that make `e` 0 (a list), or None when every value does."""
    if sp.expand(e) == 0:
        return None
    if s not in e.free_symbols:
        return []
    if e.is_polynomial(s):
        poly = sp.Poly(e, s)
        exact = [r for r in sp.roots(poly) if r.is_real] if poly.degree() <= 2 else []
        if exact:
            return [mp.mpf(str(sp.N(r, maths.DIGITS))) for r in sorted(set(exact), key=lambda r: -abs(float(r)))]
        found = [mp.mpmathify(sp.N(r, maths.DIGITS)) for r in poly.nroots(n=maths.DIGITS, maxsteps=200)]
        return [mp.re(r) for r in found if abs(mp.im(r)) < mp.mpf(10) ** -25]
    f = sp.lambdify(s, e, "mpmath")

    def real(x: Any) -> Any:
        try:
            v = mp.mpmathify(f(x))
        except (ValueError, ZeroDivisionError, OverflowError, TypeError):
            return None
        return mp.re(v) if abs(mp.im(v)) < mp.mpf(10) ** -25 else None

    found = []
    last = None
    for k in range(-60, 61):
        x = mp.mpf(k) / 4 + mp.mpf(1) / 64
        y = real(x)
        if y is not None and last is not None and last[1] * y < 0:
            try:
                found.append(mp.findroot(real, (last[0], x), solver="anderson", tol=mp.mpf(10) ** -60, verify=False,
                                         maxsteps=80))
            except (ValueError, ZeroDivisionError, TypeError):
                pass
        last = (x, y) if y is not None else None
    return sorted(found, key=abs)


def points(case: Case, solved: Solved) -> Iterator[dict[str, Any]]:
    """Points for every name. They are candidates: the caller checks them in the student's own lines."""
    if solved.clash:
        return
    for hard in solved.rest[::-1] or [None]:  # each on its own; the caller tests the point in all known lines
        yield from _points(case, solved, hard)


def _points(case: Case, solved: Solved, hard: sp.Expr | None) -> Iterator[dict[str, Any]]:
    by_name = case.symbols
    fixed = {s.name for s, _ in solved.order}
    steps = list(reversed(solved.order))
    if hard is not None:
        target_names = set().union(*(maths.names(t) for pair in case.target for t in pair))
        s = min(hard.free_symbols, key=lambda s: (s.name not in target_names, s.name))
        steps.insert(0, (s, hard))
        fixed.add(s.name)
    free = [n for n in case.names if n not in fixed]

    def fill(at: dict[str, Any], left: list[tuple[sp.Symbol, sp.Expr]]) -> Iterator[dict[str, Any]]:
        if not left:
            yield at
            return
        (s, e), rest = left[0], left[1:]
        here = {by_name[n]: sp.Rational(v.numerator, v.denominator) if isinstance(v, Fraction)
                else sp.Float(v, maths.DIGITS) for n, v in at.items()}
        found = _roots(e.subs(here), s)
        values = [Fraction(1), Fraction(2), Fraction(-1)] if found is None else [_neat(r) for r in found[:4]]
        for v in values:
            if case.assume.get(s.name, "any") == "positive" and v <= 0 or case.assume.get(s.name) == "not_zero" \
                    and v == 0:
                continue
            yield from fill({**at, s.name: v}, rest)

    # An equation that still holds names solved earlier must be read after those: put their values in first.
    ready = []
    for i, (s, e) in enumerate(steps):
        inside = {k: v for k, v in solved.put.items() if k != s and k in e.free_symbols
                  and k not in {t for t, _ in steps[:i]}}
        ready.append((s, sp.numer(sp.together(e.subs(inside))) if inside else e))
    for at in _choices(free, case.assume):
        yield from fill(dict(at), ready)


def _neat(v: Any) -> Any:
    """A root that is a simple number is written exactly (1.9999… → 2)."""
    near = Fraction(str(mp.nstr(v, 25))).limit_denominator(1000)
    return near if abs(mp.mpf(near.numerator) / near.denominator - v) < mp.mpf(10) ** -24 else v


# ------------------------------------------------------ the verdict
def _far(a: Any, b: Any, tolerance: Any) -> bool:
    return abs(a - b) > tolerance * (1 + abs(a) + abs(b))


def text_of(v: Any) -> str:
    if isinstance(v, Fraction) and (v.denominator in (1, 2, 4, 5, 8, 10, 20, 25, 50, 100) or v.denominator < 13):
        return maths.number(v)
    x = maths._m(v)
    return "0" if abs(x) < mp.mpf(10) ** -25 else mp.nstr(x, 9, min_fixed=-5, max_fixed=10).removesuffix(".0")


def _judge(case: Case, at: Mapping[str, Any]) -> tuple[bool, list[Any], list[list[Any]]] | None:
    """(new line true?, its sides, the sides of the known lines), or None when the point says nothing.

    A "no" is worked out again with 100 digits: a subtraction of two huge numbers can fake a difference."""
    before = [_holds(k, at, case.tolerance) for k in case.known]
    if not all(ok for ok, _ in before):
        return None
    ok, sides = _holds(case.target, at, case.tolerance)
    if not ok:
        maths.peak[0] = mp.mpf(0)
        with mp.workdps(100):
            before = [_holds(k, at, case.tolerance) for k in case.known]
            again, sides = _holds(case.target, at, case.tolerance)
            noise = maths.peak[0] * mp.mpf(10) ** -80
            if again or not all(good for good, _ in before) or all(abs(a - b) <= noise for a, b in sides):
                return None
    return ok, sides, [s for _, s in before]


def _holds(pairs: list[tuple[Any, Any]], at: Mapping[str, Any], tolerance: Any) -> tuple[bool, list[tuple[Any, Any]]]:
    """(true here?, the two sides of each alternative). Undefined when no alternative has a value."""
    sides, gone = [], None
    for left, right in pairs:
        try:
            sides.append((maths.value(left, at), maths.value(right, at)))
        except Undefined as exc:
            gone = exc
    if gone is not None and (not sides or all(_far(a, b, tolerance) for a, b in sides)):
        raise gone
    return any(not _far(a, b, tolerance) for a, b in sides), sides


def _shown(sides: list[tuple[Any, Any]]) -> list[dict[str, str]]:
    return [{"left": text_of(a), "right": text_of(b)} for a, b in sides]


def decide(case: Case, *, half_unit: Fraction | None = None) -> dict[str, Any]:
    """{result, ...} for one question: is `target` true whenever the known lines are?"""
    solved = solve_known(case)
    if solved.clash:
        return {"result": "unsure", "reason": "clash"}
    tested = 0
    rounded = False
    for at in points(case, solved):
        try:
            seen = _judge(case, at)
        except (Undefined, OverflowError, ZeroDivisionError):
            continue
        if seen is None:
            continue
        ok, sides, before = seen
        tested += 1
        if not ok and half_unit is not None and len(sides) == 1 \
                and abs(sides[0][0] - sides[0][1]) <= maths._m(half_unit) * (1 + EXACT):
            rounded = True
            continue
        if not ok:
            return {"result": "fails", "example": {
                "values": {maths.show(("name", n)): text_of(at[n]) for n in case.names if n in at},
                "now": _shown(sides),
                "before": [{"line": label, "sides": _shown(s)} for label, s in
                           zip(case.labels or [""] * len(before), before, strict=True)]}}
    if rounded:
        # equal only after rounding: every point that is solved must give it (a formula with names left is not rounded)
        return {"result": "follows", "note": "rounded", "tested": tested} if not _free_left(case, solved) \
            else {"result": "unsure", "reason": "no_proof", "tested": tested}
    if tested == 0:  # from a line that is never true (sqrt(x) = -3) anything "follows": that helps nobody
        return {"result": "unsure", "reason": "no_points"}
    if _proved(case, solved):
        return {"result": "follows", "tested": tested, "not_zero": [_plain(c) for c in solved.not_zero]}
    return {"result": "unsure", "reason": "no_proof", "tested": tested}


def _free_left(case: Case, solved: Solved) -> bool:
    target = set().union(*(maths.names(t) for pair in case.target for t in pair))
    fixed = {s.name for s, e in solved.order if not (solved.put[s].free_symbols)}
    return bool(target - fixed)


def _plain(e: sp.Expr) -> str:
    return re.sub(r"\*\*", "^", str(e)).replace("*", " * ").replace("log(", "ln(")


def _proved(case: Case, solved: Solved) -> bool:
    goal = case.one(case.target)
    reduced = goal.subs(solved.put, simultaneous=True) if solved.put else goal
    if not reduced.is_finite and reduced.has(sp.zoo, sp.nan):
        return False
    if _zero(reduced):
        return True
    for hard in solved.rest:
        if _from_one(hard, reduced):
            return True
    return len(case.known) > 0 and (_both_sides(case) or _after_ln_or_exp(case, goal))


def _after_ln_or_exp(case: Case, goal: sp.Expr) -> bool:
    """2^x = 8 → x = 3: the logarithm (or the power of e) of both sides is solved for a name."""
    if len(case.known[-1]) != 1:
        return False
    a, b = (to_sympy(t, case.symbols) for t in case.known[-1][0])
    changed = [sp.exp(a) - sp.exp(b)]
    if a.is_positive and b.is_positive:
        changed.append(sp.expand_log(sp.log(a)) - sp.expand_log(sp.log(b)))
    for e in changed:
        e = sp.numer(sp.together(e))
        for s in sorted(e.free_symbols, key=lambda s: s.name):
            if e.is_polynomial(s) and sp.degree(e, s) == 1:
                c = sp.expand(e).coeff(s, 1)
                if (c.is_nonzero or case.never_zero(c)) and _zero(goal.subs(s, -(sp.expand(e) - sp.expand(c * s)) / c)):
                    return True
    return False


def _from_one(hard: sp.Expr, goal: sp.Expr) -> bool:
    """`hard` = 0 makes `goal` 0: goal is a multiple of it, or every real root of it is a root of goal."""
    top = sp.numer(sp.together(goal))
    try:
        both = sorted(hard.free_symbols | top.free_symbols, key=lambda s: s.name)
        if hard.is_polynomial(*both) and top.is_polynomial(*both):
            _, left = sp.reduced(sp.expand(top), [sp.expand(hard)], *both)
            if sp.expand(left) == 0:
                return True
    except sp.PolynomialError:
        pass
    for s in sorted(hard.free_symbols, key=lambda s: s.name):
        if not hard.is_polynomial(s) or sp.degree(hard, s) > 4:
            continue
        free = sp.Symbol("root_")  # no assumption: complex roots must not vanish silently
        found = sp.roots(sp.Poly(hard.subs(s, free), free))
        if sum(found.values()) != sp.degree(hard, s):
            continue
        real = [r for r in found if r.is_real is not False]
        if real and all(_zero(goal.subs(s, r)) for r in real):
            return True
    return False


def _both_sides(case: Case) -> bool:
    """The same was done to both sides of the line before (squares, roots, logarithms, powers of e, 1 over)."""
    if len(case.known[-1]) != 1 or len(case.target) != 1:
        return False
    (a, b), (c, d) = ([to_sympy(t, case.symbols) for t in pair] for pair in (case.known[-1][0], case.target[0]))
    forward = (lambda x: x, lambda x: x ** 2, lambda x: x ** 3, sp.sqrt, sp.exp, sp.log, lambda x: 1 / x, lambda x: -x)
    one_to_one = (lambda x: x ** 3, sp.sqrt, sp.exp, sp.log, lambda x: 1 / x)
    for left, right in ((c, d), (d, c)):
        for f in forward:
            if _zero(left - f(a)) and _zero(right - f(b)):
                return True
        for f in one_to_one:  # undoing: what was done to the new line gives the old one
            if _zero(a - f(left)) and _zero(b - f(right)):
                return True
    return False


# ----------------------------------------------------------------- one step of the student's work
def _all_trees(line: Line) -> list[Any]:
    return [t for p in line.sides for t in p] + [t for t in (line.value, *(line.claim or ())) if t is not None]


def _rates(every: list[Line], known: list[Line]) -> dict[str, dict[str, Any]]:
    """{"x": {"y": rate}}: how each name changes with x. A name written as dy/dx has that as its rate; a name a known
    line defines by x (u = x^2 + 1) has the derivative of that definition. All other names are constants."""
    out: dict[str, dict[str, Any]] = {}
    for line in every:
        for tree in _all_trees(line):
            for t in maths.walk(tree):
                if t[0] == "name" and (m := maths._DERIV_NAME.match(t[1])):
                    out.setdefault(m.group(2), {})[m.group(1)] = t
                elif t[0] in ("diff", "int"):
                    out.setdefault(t[2][1], {})
    for x, changing in out.items():
        for line in known:
            if len(line.sides) != 1:
                continue
            name, body = line.sides[0]
            if name[0] == "name" and name[1] != x and name[1] not in changing and not maths._DERIV_NAME.match(name[1]) \
                    and maths.names(body) & {x, *changing} and not _open_integrals([body]):
                changing[name[1]] = maths.derive(maths.plain(body, changing), x, changing)
    return out


def _rate_names(pairs: list[tuple[Any, Any]]) -> set[str]:
    return {n for pair in pairs for t in pair for n in maths.names(t) if maths._DERIV_NAME.match(n)}


def _open_integrals(trees: list[Any]) -> set[str]:
    """Variables of integrals without limits."""
    return {t[2][1] for tree in trees for t in maths.walk(tree) if t[0] == "int" and len(t) == 3}


def _conditions(case: Case) -> list[dict[str, str]]:
    out = []
    for kind, part in case.needs:
        if part[0] == "name" and (case.assume.get(part[1]) == "positive"
                                  or kind == "nonzero" and case.assume.get(part[1]) == "not_zero"):
            continue
        if part[0] != "name":  # true anyway, or because of a condition on a single name
            e = to_sympy(part, case.symbols)
            if {"nonzero": e.is_nonzero, "positive": e.is_positive, "not_negative": e.is_nonnegative}[kind]:
                continue
        item = {"kind": kind, "text": maths.show(part)}
        if item not in out:
            out.append(item)
    above = {c["text"] for c in out if c["kind"] == "positive"}
    return [c for c in out if c["kind"] == "positive" or c["text"] not in above][:8]


def check(lines: list[Line], i: int, since: int, givens: list[Line], assume: Mapping[str, str]) -> dict[str, Any]:
    """Line i (position in `lines`) against what is given and lines since..i-1."""
    line = lines[i]
    if line.error:
        return {"result": "unsure", "reason": "unreadable", "code": line.error[0], "detail": line.error[1]}
    try:
        got = _check(lines, i, since, givens, assume)
    except Unsupported as exc:
        return {"result": "unsure", "reason": "unsupported", "code": exc.code, "detail": exc.detail}
    if got["result"] != "follows" and line.no == lines[0].no:
        return {"result": "start"}  # the first line may state a = b = c: that is what is given, not a step
    return got


def _check(lines: list[Line], i: int, since: int, givens: list[Line], assume: Mapping[str, str]) -> dict[str, Any]:
    line = lines[i]
    rates = _rates([*givens, *lines], [*givens, *(ln for ln in lines[since:i] if not ln.error)])
    last = lines[i - 1] if i else None
    half = Fraction(1, 2 * 10 ** line.rounded_to) if line.rounded_to is not None and (line.approx or line.rounded_to) \
        else None
    use = [ln for ln in [*givens, *(ln for ln in lines[since:i] if not ln.error)]
           if ln.sides and not _open_integrals([t for p in ln.sides for t in p])]
    known = Known([_worked(ln.sides, rates) for ln in use], [ln.text for ln in use])
    if line.claim is not None:
        return _equal(*line.claim, known, assume, rates, half)
    if not line.sides:  # an expression on its own line
        if last is None or last.error:
            return {"result": "unsure", "reason": "line_before_unread"}
        if last.sides:
            return {"result": "unsure", "reason": "not_equation_now"}
        return _equal(last.value, line.value, known, assume, rates, half)
    target = line.sides
    open_before = last is not None and last.sides and _open_integrals([t for p in last.sides for t in p])
    if open_before or _open_integrals([t for p in target for t in p]):
        return _integral_line(line, last, known, assume, rates, half)
    target = _worked(target, rates)
    if not known.lines:
        alone = decide(Case([], target, assume))
        return _finish(alone, Case([], target, assume)) if alone["result"] == "follows" else {
            "result": "unsure", "reason": "line_before_unread" if last is not None and last.error
            else "not_equation_before"}
    there = set().union(*(maths.names(t) for k in known.lines for p in k for t in p))
    here = set().union(*(maths.names(t) for p in target for t in p))
    if _rate_names(target) - there:
        return _differentiated(target, known, rates, assume, half)
    if _rate_names(known.lines[-1]) and not _rate_names(target):
        found = _integrated(target, line.text, known, rates, assume, there, here)
        if found:
            return found
    case = Case(known.lines, target, assume, known.texts)
    new = {n for n in here - there if not maths._DERIV_NAME.match(n)}
    if new:  # a name no line before uses: true for every value, or a new fact
        alone = decide(case)
        return _finish(alone, case) if alone["result"] == "follows" else {
            "result": "start", "reason": "new_name", "detail": ", ".join(sorted(new))}
    return _finish(decide(case, half_unit=half), case)


@dataclass
class Known:
    lines: list[list[tuple[Any, Any]]]
    texts: list[str]


def _differentiated(target: list[tuple[Any, Any]], known: Known, rates: Mapping[str, Any], assume: Mapping[str, str],
                    half: Fraction | None) -> dict[str, Any]:
    """dy/dx appears for the first time: the known lines and their derivatives are the facts."""
    lines, texts = list(known.lines), list(known.texts)
    for x, changing in rates.items():
        for pairs, text in zip(known.lines, known.texts, strict=True):
            if len(pairs) == 1 and not _rate_names(pairs):
                if maths.names(pairs[0][0]) & set(changing) and text == known.texts[-1]:
                    _known_rate(list(pairs[0]), x, changing)
                slope = tuple(maths.derive(t, x, changing) for t in pairs[0])
                if _rate_names([slope]):  # without a dy/dx in it, it would only limit x
                    lines.append([slope])
                    texts.append(f"d/d{x}: {text}")
    case = Case(lines, target, assume, texts)
    return _finish(decide(case, half_unit=half), case, "differentiated")


def _known_rate(trees: list[Any], x: str, changing: Mapping[str, Any]) -> None:
    """y = u^2 says nothing about x: how u changes with x must be told, it is not taken as a constant."""
    found = set().union(*(maths.names(t) for t in trees))
    others = {n for n in found if not maths._DERIV_NAME.match(n)} - set(changing) - {x}
    if others and x not in found:
        raise Unsupported("rate_unknown", ", ".join(sorted(others)))


def _integrated(target: list[tuple[Any, Any]], text: str, known: Known, rates: Mapping[str, Any], assume: Mapping[str, str],
                there: set[str], here: set[str]) -> dict[str, Any] | None:
    """dy/dx = f became y = F + C: the derivative of the new line must follow."""
    over = {maths._DERIV_NAME.match(n).group(2) for n in _rate_names(known.lines[-1])}
    if len(over) != 1 or len(target) != 1:
        return None
    x = over.pop()
    changing = rates[x]
    if not here & set(changing):
        return None
    if any(not _rate_names(k) and maths.names(t) & set(changing) for k in known.lines for p in k for t in p):
        return None  # y is already known from another line: nothing was integrated
    slope = tuple(maths.derive(t, x, changing) for t in target[0])
    told = set().union(*(maths.names(t) for p in known.lines[-1] for t in p))
    if told & set(changing):  # dy/dx = y: put the answer back into the equation
        case = Case([*known.lines[:-1], target, [slope]], known.lines[-1], assume,
                    [*known.texts[:-1], text, f"d/d{x}: {text}"])
        got = decide(case)
        if got["result"] == "follows":  # it solves the equation; that it is the only answer is not shown
            return {"result": "unsure", "reason": "solves"}
        return _finish(got, case, "put_back") if got["result"] == "fails" else got
    case = Case(known.lines, [slope], assume, known.texts, also=list(target[0]))
    new = here - there - set(changing) - {x}
    return _finish(decide(case), case, "integrated" if new else "add_constant")


def _worked(pairs: list[tuple[Any, Any]], rates: Mapping[str, Mapping[str, Any]]) -> list[tuple[Any, Any]]:
    """The pairs with every diff(...) worked out."""
    def done(tree: Any) -> Any:
        for t in maths.walk(tree):
            if t[0] == "diff":
                _known_rate([t[1]], t[2][1], rates.get(t[2][1], {}))
        over = next((t[2][1] for t in maths.walk(tree) if t[0] == "diff"), None)
        return maths.plain(tree, rates.get(over, {})) if over else tree
    return [(done(a), done(b)) for a, b in pairs]


def _finish(got: dict[str, Any], case: Case, note: str | None = None) -> dict[str, Any]:
    if got["result"] == "follows":
        extra = [{"kind": "nonzero", "text": c} for c in got.pop("not_zero", [])]
        got = {**got, "conditions": [*_conditions(case), *extra]}
    note = got.get("note") or note
    return {**got, "note": note} if note else got


def _equal(a: Any, b: Any, known: Known, assume: Mapping[str, str], rates: Mapping[str, Any],
           half: Fraction | None) -> dict[str, Any]:
    """Two expressions that should be the same. Integrals without limits are compared by their derivatives."""
    over = _open_integrals([a, b])
    if over:
        x, links = next(iter(over)), {}
        if len(over) > 1:
            changing = _linked(over, known.lines)
            if changing is None:
                raise Unsupported("integral_variable", ", ".join(sorted(over)))
            x, links = changing
        links = {**rates.get(x, {}), **links}
        target = [tuple(maths.derive(t, x, links) for t in _worked([(a, b)], rates)[0])]
        if any(_open_integrals(list(p)) for p in target):
            raise Unsupported("integral")
        case = Case(known.lines, target, assume, known.texts, also=[a, b])
        lost = _open_integrals([a]) and not _open_integrals([b]) and not (maths.names(b) - maths.names(a) - {x})
        got = decide(case)
        return _finish(got, case, "add_constant" if lost and got["result"] == "follows" else "by_derivative")
    case = Case(known.lines, _worked([(a, b)], rates), assume, known.texts)
    return _finish(decide(case, half_unit=half), case)


def _linked(over: set[str], known: list[list[tuple[Any, Any]]]) -> tuple[str, dict[str, Any]] | None:
    """∫ … dx written as ∫ … du, when u = g(x) is one of the lines: (x, {u: g'(x)})."""
    for pairs in known:
        for left, right in pairs if len(pairs) == 1 else []:
            if left[0] == "name" and left[1] in over:
                others = over - {left[1]}
                x = next(iter(others)) if len(others) == 1 else None
                if x and x in maths.names(right) and left[1] not in maths.names(right):
                    return x, {left[1]: maths.derive(right, x)}
    return None


def _integral_line(line: Line, last: Line | None, known: Known, assume: Mapping[str, str],
                   rates: Mapping[str, Any], half: Fraction | None) -> dict[str, Any]:
    """y = ∫ f dx and then y = F + C: the same left side, so the right sides are compared."""
    if last is None or len(last.sides) != 1 or len(line.sides) != 1:
        raise Unsupported("integral")
    (a, b), (c, d) = last.sides[0], line.sides[0]
    if a != c:
        raise Unsupported("integral")
    return _equal(b, d, known, assume, rates, half)


def run(job: Mapping[str, Any]) -> dict[str, Any]:
    """One step, from plain data (what the worker process is sent)."""
    words = job.get("words") or {}
    lines = read_lines(list(job["lines"]), words)
    givens = [g for g in read_lines(list(job.get("givens") or []), words) if not g.error and g.sides]
    assume = {str(k): str(v) for k, v in (job.get("assume") or {}).items() if v in ASSUME}
    i, since = int(job["index"]), int(job["since"])
    got = check(lines, i, since, givens, assume)
    if got["result"] == "fails" and since:  # after a slip the lines before the slip still count
        wider = check(lines, i, 0, givens, assume)
        return wider if wider["result"] == "follows" else got
    return got


def step_names(lines: list[Line]) -> list[str]:
    """Every name in the work, for the "what is it" choices (dy/dx left out)."""
    found: set[str] = set()
    for line in lines:
        trees = [t for p in line.sides for t in p] + ([line.value] if line.value is not None else [])
        for t in trees:
            found |= {n for n in maths.names(t) if not maths._DERIV_NAME.match(n) and n not in lab.CONSTANTS}
    return sorted(found)
