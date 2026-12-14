"""Reading and computing maths for the checkers (25R), built on the safe language of the labs (17R, `app.labs.expr`).

What this adds on top of that language, without changing it:
- ways students write: 2x, x², sin²(x), |x|, ×, π, θ, v₀, sec(x), d/dx(…), dy/dx, int(f, x), int(f, x, a, b);
- exact numbers (0.1 is one tenth), values worked out with 40 digits, and "not defined here" instead of a wrong value;
- differentiation by rule, a plain text and a LaTeX form of a formula, and the conditions a formula needs.

Nothing is guessed. `1/2x`, `log(x)` and a short word such as `ma` can mean two things, so they are refused with a code
that says what to write instead. Raw text never reaches SymPy: only trees made here are turned into SymPy objects.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from fractions import Fraction
from typing import Any

import mpmath as mp

from app.labs import expr as lab
from app.labs.expr import ExprError

DIGITS = 40
MAX_POWER = 60
MAX_TERMS = 50_000  # terms a power may grow into when it is multiplied out
mp.mp.dps = DIGITS

GREEK = {
    "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon", "ϵ": "epsilon", "ζ": "zeta", "η": "eta",
    "θ": "theta", "κ": "kappa", "λ": "lambda", "μ": "mu", "µ": "mu", "ν": "nu", "ξ": "xi", "ρ": "rho", "σ": "sigma",
    "τ": "tau", "φ": "phi", "ϕ": "phi", "χ": "chi", "ψ": "psi", "ω": "omega", "Γ": "Gamma", "Θ": "Theta",
    "Λ": "Lambda", "Σ": "Sigma", "Φ": "Phi", "Ψ": "Psi", "Ω": "Omega", "Δ": "Delta",
}
GREEK_NAMES = {*GREEK.values()}
SUPER = dict(zip("⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿˣ", "0123456789+-nx", strict=True))
SUB = dict(zip("₀₁₂₃₄₅₆₇₈₉", "0123456789", strict=True))
ALIAS = {"arcsin": "asin", "arccos": "acos", "arctan": "atan", "lg": "log10"}
RECIPROCAL = {"sec": "cos", "csc": "sin", "cosec": "sin"}
MORE = {*ALIAS, *RECIPROCAL, "cot", "diff", "int"}
ZERO_NODE: tuple[Any, ...] = ("num", Fraction(0))
ONE_NODE: tuple[Any, ...] = ("num", Fraction(1))


class Undefined(ArithmeticError):
    """The formula has no real value at this point (a root of a negative number, a logarithm of 0, a division by 0)."""


class Unsupported(ValueError):
    """Maths this checker cannot work with. `code` says which."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail


# ----------------------------------------------------------------- what students type → the language
def _signs(text: str) -> str:
    out = text
    for a, b in (("−", "-"), ("\u2013", "-"), ("×", "*"), ("·", "*"), ("⋅", "*"), ("∙", "*"), ("÷", "/"), ("**", "^"),
                 ("∞", "infinity"), ("[", "("), ("]", ")"), ("{", "("), ("}", ")")):
        out = out.replace(a, b)
    out = re.sub(f"[{''.join(SUPER)}]+", lambda m: "^(" + "".join(SUPER[c] for c in m.group()) + ")", out)
    out = re.sub(f"_?[{''.join(SUB)}]+", lambda m: "_" + "".join(SUB.get(c, "") for c in m.group()), out)
    for half, plain_text in (("½", "(1/2)"), ("¼", "(1/4)"), ("¾", "(3/4)")):
        out = out.replace(half, plain_text)
    out = out.replace("π", " pi ")
    out = re.sub(r"Δ\s*(?=[A-Za-z])", " Delta_", out)
    out = re.sub("[" + "".join(GREEK) + "]", lambda m: f" {GREEK[m.group()]} ", out)
    out = re.sub(r" (\w+) _", r" \1_", out)  # "theta _1" came from θ₁
    out = re.sub(r"√\s*\(", " sqrt(", out)
    out = re.sub(r"√\s*([A-Za-z0-9_.]+)", r" sqrt(\1) ", out)
    out = re.sub(r"\|([^|]+)\|", r" abs(\1) ", out)
    return out


_DERIV_OF = re.compile(r"\bd\s*/\s*d([A-Za-z])\s*\(")
_DERIV = re.compile(r"\bd([A-Za-z])\s*/\s*d([A-Za-z])\b(?!\s*\()")


def _rewrite_derivatives(text: str) -> str:
    """d/dx(f) → diff(f, x), and dy/dx → the name dy_dx."""
    while m := _DERIV_OF.search(text):
        depth, at = 1, m.end()
        while at < len(text) and depth:
            depth += {"(": 1, ")": -1}.get(text[at], 0)
            at += 1
        if depth:
            raise ExprError("syntax", "a bracket is not closed")
        text = f"{text[:m.start()]}diff({text[m.end():at - 1]}, {m.group(1)}){text[at:]}"
    return _DERIV.sub(lambda m: f" d{m.group(1)}_d{m.group(2)} ", text)


_PLAIN_NAME = re.compile(r"[A-Za-z](?:_?[0-9]+|_[A-Za-z0-9_]+)?$")
_DERIV_NAME = re.compile(r"d([A-Za-z])_d([A-Za-z])$")


class _Reader(lab._Parser):
    """The labs parser plus 2x, sin^2(x), sec, diff and int. Same limits on length, size and depth."""

    def __init__(self, tokens: list[tuple[str, str]], words: Mapping[str, str]) -> None:
        super().__init__(tokens)
        self.words = words

    def _starts_factor(self) -> bool:
        if self.at >= len(self.tokens):
            return False
        kind, text = self.tokens[self.at]
        if kind == "num":
            raise ExprError("syntax", f"a sign is missing before {text}")
        return kind == "name" or text == "("

    def product(self, depth: int) -> Any:
        left = self.unary(depth)
        divided = False
        while True:
            if self.peek() in ("*", "/"):
                op = self.take()[1]
                divided = op == "/"
                left = self.make("bin", op, left, self.unary(depth))
            elif self._starts_factor():  # 2x, 3(x + 1), x sin(x)
                if divided:  # 1/2x: is x below the line or not?
                    raise ExprError("ambiguous_division", self.peek())
                left = self.make("bin", "*", left, self.unary(depth))
            else:
                return left

    def atom(self, depth: int) -> Any:
        if self.at < len(self.tokens):
            kind, text = self.tokens[self.at]
            if kind == "num":
                self.at += 1
                if len(re.sub(r"\D", "", text.split("e")[0].split("E")[0])) > 30:
                    raise ExprError("too_long", "too many digits")
                value = Fraction(text)
                if abs(value) > Fraction(10) ** 60:
                    raise ExprError("too_big")
                return self.make("num", value)
            if kind == "name" and text not in lab.FUNCTIONS and text not in MORE and text != "log":
                self.at += 1
                self._not_a_call(text)
                return self._names(text)
            if kind == "name" and (self.at + 1 >= len(self.tokens) or self.tokens[self.at + 1][1] != "("):
                raise ExprError("log_base") if text == "log" else ExprError("syntax", f"{text} needs brackets")
        return super().atom(depth)

    def _not_a_call(self, name: str) -> None:
        """f(x) could be a function or f times x; a(b + c) is a product."""
        after = [t for _, t in self.tokens[self.at:self.at + 3]]
        one_name = len(after) == 3 and after[2] == ")" and self.tokens[self.at + 1][0] == "name"
        if after[:1] == ["("] and (name in ("f", "g", "F", "G") or one_name):
            raise ExprError("ambiguous_call", name)

    def _names(self, text: str) -> Any:
        if text in lab.CONSTANTS or text in GREEK_NAMES or _PLAIN_NAME.match(text) or _DERIV_NAME.match(text):
            return self.make("name", text)
        if text == "infinity":
            raise ExprError("unknown_name", "infinity")
        how = self.words.get(text)
        if how == "one" or (how is None and ("_" in text or len(re.sub(r"\d", "", text)) > 3)):
            return self.make("name", text)  # a written out name such as area, or v_max
        if how == "split" and text.isalpha():
            node = self.make("name", text[0])
            for letter in text[1:]:
                node = self.make("bin", "*", node, self.make("name", letter))
            return node
        raise ExprError("ambiguous_name", text)

    def call(self, name: str, depth: int) -> Any:
        if name == "log":
            raise ExprError("log_base")
        power = None
        if self.peek() == "^":  # sin^2(x) is (sin(x))^2; sin^-1(x) can mean two things
            self.at += 1
            kind, text = self.take()
            if text == "(" and self.peek().isdigit():
                kind, text = self.take()
                self.expect(")")
            if kind != "num" or not text.isdigit():
                raise ExprError("function_power", name)
            power = self.make("num", Fraction(text))
        node = self._call(ALIAS.get(name, name), depth)
        return self.make("bin", "^", node, power) if power else node

    def _call(self, name: str, depth: int) -> Any:
        if name not in MORE:
            if name not in lab.FUNCTIONS:
                raise ExprError("unknown_function", name)
            return super().call(name, depth)
        self.expect("(")
        args = [self.compare(depth + 1)]
        while self.peek() == ",":
            self.at += 1
            args.append(self.compare(depth + 1))
        self.expect(")")
        if name in RECIPROCAL or name == "cot":
            if len(args) != 1:
                raise ExprError("wrong_args", name)
            below = self.make("call", RECIPROCAL.get(name, "sin"), args)
            return self.make("bin", "/", ("call", "cos", args) if name == "cot" else ONE_NODE, below)
        if len(args) not in ((2,) if name == "diff" else (2, 4)) or args[1][0] != "name" \
                or args[1][1] in lab.CONSTANTS:
            raise ExprError("wrong_args", name)
        return self.make(name, *args)  # ("diff", f, x) or ("int", f, x[, from, to])

    def power(self, depth: int) -> Any:
        if self.at + 1 < len(self.tokens) and self.tokens[self.at][0] == "name" and self.tokens[self.at + 1][1] == "^" \
                and (self.tokens[self.at][1] in lab.FUNCTIONS or self.tokens[self.at][1] in MORE):
            return self.call(self.take()[1], depth)  # sin^2(x)
        return super().power(depth)


def read(text: str, words: Mapping[str, str] | None = None) -> Any:
    """Text → tree. `words` says whether a short word is one name ("one") or letters multiplied ("split")."""
    if len(text) > lab.MAX_LENGTH:
        raise ExprError("too_long")
    tokens = lab._tokens(_rewrite_derivatives(_signs(text)))
    if not tokens:
        raise ExprError("syntax", "the formula is empty")
    parser = _Reader(tokens, words or {})
    tree = parser.compare(0)
    if parser.at != len(tokens):
        raise ExprError("syntax", f"{parser.peek()} is in the wrong place")
    return tree


# ----------------------------------------------------------------- looking at trees
def parts(tree: Any) -> list[Any]:
    """The trees directly under this one."""
    kind = tree[0]
    if kind in ("num", "name"):
        return []
    if kind == "neg":
        return [tree[1]]
    if kind == "bin":
        return [tree[2], tree[3]]
    if kind == "call":
        return list(tree[2])
    return list(tree[1:])  # diff, int


def walk(tree: Any) -> list[Any]:
    out = [tree]
    for p in parts(tree):
        out += walk(p)
    return out


def names(tree: Any) -> set[str]:
    """Names whose value the formula needs. The variable of a definite integral is not one of them."""
    if tree[0] == "name":
        return set() if tree[1] in lab.CONSTANTS else {tree[1]}
    if tree[0] == "int" and len(tree) == 5:
        return (names(tree[1]) - {tree[2][1]}) | names(tree[3]) | names(tree[4])
    return set().union(*(names(p) for p in parts(tree))) if parts(tree) else set()


def has(tree: Any, kind: str, size: int | None = None) -> bool:
    return any(t[0] == kind and (size is None or len(t) == size) for t in walk(tree))


def put(tree: Any, values: Mapping[str, Any]) -> Any:
    """The tree with some names replaced by trees (never the variable of an integral or a derivative)."""
    kind = tree[0]
    if kind == "name":
        return values.get(tree[1], tree)
    if kind == "num":
        return tree
    if kind == "neg":
        return ("neg", put(tree[1], values))
    if kind == "bin":
        return ("bin", tree[1], put(tree[2], values), put(tree[3], values))
    if kind == "call":
        return ("call", tree[1], [put(a, values) for a in tree[2]])
    inner = {k: v for k, v in values.items() if k != tree[2][1]}
    return (kind, put(tree[1], inner), tree[2], *(put(t, values) for t in tree[3:]))


# ----------------------------------------------------------------- differentiation by rule
def _is(tree: Any, value: int) -> bool:
    return tree[0] == "num" and tree[1] == value


def add(a: Any, b: Any) -> Any:
    return b if _is(a, 0) else a if _is(b, 0) else ("bin", "+", a, b)


def sub(a: Any, b: Any) -> Any:
    return a if _is(b, 0) else neg(b) if _is(a, 0) else ("bin", "-", a, b)


def neg(a: Any) -> Any:
    return a if _is(a, 0) else ("neg", a)


def mul(a: Any, b: Any) -> Any:
    if _is(a, 0) or _is(b, 0):
        return ZERO_NODE
    return b if _is(a, 1) else a if _is(b, 1) else ("bin", "*", a, b)


def div(a: Any, b: Any) -> Any:
    return ZERO_NODE if _is(a, 0) else a if _is(b, 1) else ("bin", "/", a, b)


def num(value: int | Fraction) -> Any:
    return ("num", Fraction(value))


def _call1(fn: str, u: Any) -> Any:
    return ("call", fn, [u])


def _outer(fn: str, u: Any) -> Any:
    """The derivative of fn at u."""
    square = ("bin", "^", u, num(2))
    ln = {"log10": num(10), "log2": num(2)}
    if fn in ("sin", "sinh"):
        return _call1("cos" if fn == "sin" else "cosh", u)
    if fn == "cos":
        return neg(_call1("sin", u))
    if fn == "cosh":
        return _call1("sinh", u)
    if fn in ("tan", "tanh"):
        return div(ONE_NODE, ("bin", "^", _call1("cos" if fn == "tan" else "cosh", u), num(2)))
    if fn in ("asin", "acos"):
        out = div(ONE_NODE, _call1("sqrt", sub(ONE_NODE, square)))
        return out if fn == "asin" else neg(out)
    if fn == "atan":
        return div(ONE_NODE, add(ONE_NODE, square))
    if fn == "exp":
        return _call1("exp", u)
    if fn == "ln":
        return div(ONE_NODE, u)
    if fn in ln:
        return div(ONE_NODE, mul(u, _call1("ln", ln[fn])))
    if fn == "sqrt":
        return div(ONE_NODE, mul(num(2), _call1("sqrt", u)))
    if fn == "abs":
        return div(u, _call1("abs", u))
    if fn == "rad":
        return div(("name", "pi"), num(180))
    if fn == "deg":
        return div(num(180), ("name", "pi"))
    raise Unsupported("cannot_differentiate", fn)


def derive(tree: Any, x: str, rates: Mapping[str, Any] | None = None) -> Any:
    """d(tree)/dx. `rates` gives the derivative of names that change with x (y → dy_dx); other names are constants."""
    rates = rates or {}
    kind = tree[0]
    if kind == "num":
        return ZERO_NODE
    if kind == "name":
        return ONE_NODE if tree[1] == x else rates.get(tree[1], ZERO_NODE)
    if kind == "neg":
        return neg(derive(tree[1], x, rates))
    if kind == "bin":
        op, a, b = tree[1:]
        if op not in "+-*/^":
            raise Unsupported("cannot_differentiate", op)
        da, db = derive(a, x, rates), derive(b, x, rates)
        if op == "+":
            return add(da, db)
        if op == "-":
            return sub(da, db)
        if op == "*":
            return add(mul(da, b), mul(a, db))
        if op == "/":
            return sub(div(da, b), div(mul(a, db), ("bin", "^", b, num(2)))) if not _is(db, 0) else div(da, b)
        if _is(db, 0):  # u^n
            return mul(mul(b, ("bin", "^", a, sub(b, ONE_NODE) if b[0] != "num" else num(b[1] - 1))), da)
        grow = mul(db, _call1("ln", a)) if a != ("name", "e") else db
        return mul(tree, add(grow, div(mul(b, da), a)))
    if kind == "call":
        fn, args = tree[1], tree[2]
        if fn == "pow":
            return derive(("bin", "^", *args), x, rates)
        if len(args) != 1 or fn not in lab.ONE:
            raise Unsupported("cannot_differentiate", fn)
        inner = derive(args[0], x, rates)
        return ZERO_NODE if _is(inner, 0) else mul(_outer(fn, args[0]), inner)
    if kind == "diff":
        return derive(derive(tree[1], tree[2][1], rates), x, rates)
    f, over = tree[1], tree[2][1]
    if len(tree) == 3:
        if over == x:
            return f
        if over in rates and x not in names(f):  # ∫ f(u) du with u a function of x
            return mul(f, rates[over])
        raise Unsupported("integral_variable", over)
    if x in names(f) - {over} or any(rates.get(n) for n in names(f) - {over}):
        raise Unsupported("cannot_differentiate", "int")
    top, low = derive(tree[4], x, rates), derive(tree[3], x, rates)
    return sub(mul(put(f, {over: tree[4]}), top), mul(put(f, {over: tree[3]}), low))


def plain(tree: Any, rates: Mapping[str, Any] | None = None) -> Any:
    """The tree with every diff(…) worked out by rule."""
    kind = tree[0]
    if kind in ("num", "name"):
        return tree
    if kind == "neg":
        return ("neg", plain(tree[1]))
    if kind == "bin":
        return ("bin", tree[1], plain(tree[2]), plain(tree[3]))
    if kind == "call":
        return ("call", tree[1], [plain(a) for a in tree[2]])
    if kind == "diff":
        return derive(plain(tree[1]), tree[2][1], rates)
    return (kind, plain(tree[1]), tree[2], *(plain(t) for t in tree[3:]))


# ----------------------------------------------------------------- values, 40 digits, real numbers only
TINY = mp.mpf(10) ** -30
peak = [mp.mpf(0)]  # the largest value met on the way: how much of the 40 digits a subtraction may have eaten


def _m(value: Any) -> Any:
    return mp.mpf(value.numerator) / value.denominator if isinstance(value, Fraction) else mp.mpf(value)


def _power(a: Any, b: Any) -> Any:
    if abs(a) < TINY:
        if b < 0:
            raise Undefined("division by 0")
        return mp.mpf(1) if b == 0 else mp.mpf(0)
    if a < 0 and abs(b - mp.nint(b)) > TINY:
        raise Undefined("a root of a negative number")
    if abs(b) * abs(mp.log(abs(a))) > 2000:
        raise Undefined("too big")
    return mp.power(a, int(mp.nint(b)) if abs(b - mp.nint(b)) <= TINY else b)


def _function(fn: str, xs: list[Any]) -> Any:
    x = xs[0]
    if fn in ("ln", "log10", "log2"):
        if x <= 0:
            raise Undefined("a logarithm of 0 or less")
        return mp.log(x) if fn == "ln" else mp.log(x, 10 if fn == "log10" else 2)
    if fn == "sqrt":
        if x < 0:
            if x > -TINY:
                return mp.mpf(0)
            raise Undefined("a root of a negative number")
        return mp.sqrt(x)
    if fn in ("asin", "acos"):
        if abs(x) > 1:
            raise Undefined(f"{fn} outside -1 to 1")
        return getattr(mp, fn)(x)
    if fn == "tan":
        if abs(mp.cos(x)) < TINY:
            raise Undefined("tan has no value here")
        return mp.tan(x)
    if fn in ("exp", "sinh", "cosh") and abs(x) > 2000:
        raise Undefined("too big")
    if fn in ("sin", "cos", "atan", "sinh", "cosh", "tanh", "exp"):
        return getattr(mp, fn)(x)
    if fn == "abs":
        return abs(x)
    if fn in ("floor", "ceil"):
        return mp.mpf(getattr(mp, fn)(x))
    if fn == "round":
        return mp.mpf(mp.floor(x + mp.mpf(1) / 2))
    if fn == "sign":
        return mp.mpf(mp.sign(x))
    if fn in ("rad", "deg"):
        return x * mp.pi / 180 if fn == "rad" else x * 180 / mp.pi
    if fn in ("fact", "comb"):
        if any(v < 0 or abs(v - mp.nint(v)) > TINY or v > 1000 for v in xs) or (fn == "comb" and xs[1] > xs[0]):
            raise Undefined("needs whole numbers")
        return mp.factorial(x) if fn == "fact" else mp.binomial(x, xs[1])
    if fn == "pow":
        return _power(x, xs[1])
    if fn == "atan2":
        return mp.atan2(x, xs[1])
    if fn == "mod":
        if abs(xs[1]) < TINY:
            raise Undefined("division by 0")
        return x - xs[1] * mp.floor(x / xs[1])
    if fn in ("min", "max"):
        return min(xs) if fn == "min" else max(xs)
    raise Unsupported("not_supported", fn)


def value(tree: Any, at: Mapping[str, Any]) -> Any:
    """The real value of a tree at a point, Undefined where it has none."""
    out = _value(tree, at)
    if abs(out) > peak[0]:
        peak[0] = abs(out)
    return out


def _value(tree: Any, at: Mapping[str, Any]) -> Any:
    kind = tree[0]
    if kind == "num":
        return _m(tree[1])
    if kind == "name":
        if tree[1] in at:
            return _m(at[tree[1]])
        if tree[1] in lab.CONSTANTS:
            return +mp.pi if tree[1] == "pi" else +mp.e
        raise ExprError("unknown_name", tree[1])
    if kind == "neg":
        return -value(tree[1], at)
    if kind == "call":
        return _function(tree[1], [value(a, at) for a in tree[2]])
    if kind == "diff":
        return value(derive(tree[1], tree[2][1]), at)
    if kind == "int":
        return _area(tree, at)
    op, a, b = tree[1], value(tree[2], at), value(tree[3], at)
    if op == "/":
        if abs(b) < TINY:
            raise Undefined("division by 0")
        return a / b
    if op == "^":
        return _power(a, b)
    if op in "+-*":
        return a + b if op == "+" else a - b if op == "-" else a * b
    raise Unsupported("not_equation", op)


def _area(tree: Any, at: Mapping[str, Any]) -> Any:
    if len(tree) != 5:
        raise Unsupported("integral", "an integral without limits has no single value")
    low, high = value(tree[3], at), value(tree[4], at)
    x = tree[2][1]
    old = mp.mp.dps
    try:
        mp.mp.dps = 20
        got, error = mp.quad(lambda t: value(tree[1], {**at, x: t}), mp.linspace(low, high, 4), error=True)
    finally:
        mp.mp.dps = old
    if error > mp.mpf(10) ** -12 * (1 + abs(got)):
        raise Undefined("the integral could not be worked out exactly enough")
    return got


def terms(tree: Any) -> int:
    """About how many terms the formula has when every bracket is multiplied out."""
    many = max(1, len(names(tree)))
    return math.comb(many + _degree(tree), many)


def _degree(tree: Any) -> int:
    kind = tree[0]
    if kind in ("num", "name"):
        return int(kind == "name")
    if kind == "bin" and tree[1] == "^":
        power = abs(tree[3][1]) if tree[3][0] == "num" else 1
        return min(10_000, int(_degree(tree[2]) * max(1, math.ceil(power))))
    if kind == "bin" and tree[1] in "*/":
        return _degree(tree[2]) + _degree(tree[3])
    return max((_degree(p) for p in parts(tree)), default=1)


# ----------------------------------------------------------------- showing a formula
_RANK = {"+": 1, "-": 1, "*": 2, "/": 2, "^": 4}


def number(v: Fraction) -> str:
    if v.denominator == 1:
        return str(v.numerator)
    below = v.denominator
    while below % 2 == 0:
        below //= 2
    while below % 5 == 0:
        below //= 5
    if below != 1:
        return f"{v.numerator}/{v.denominator}"
    digits = 0
    while (v * 10 ** digits).denominator != 1:
        digits += 1
    sign = "-" if v < 0 else ""
    whole = str(abs(v.numerator) * 10 ** digits // v.denominator).rjust(digits + 1, "0")
    return f"{sign}{whole[:-digits]}.{whole[-digits:]}"


def show(tree: Any, outer: int = 0) -> str:
    """The formula in plain text, as the checker read it."""
    kind = tree[0]
    if kind == "num":
        text = number(tree[1])
        return f"({text})" if outer >= 2 and not re.fullmatch(r"[\d.]+", text) else text
    if kind == "name":
        m = _DERIV_NAME.match(tree[1])
        return f"d{m.group(1)}/d{m.group(2)}" if m else tree[1]
    if kind == "neg":
        text = "-" + show(tree[1], 3)
        return f"({text})" if outer >= 2 else text
    if kind == "bin":
        op = tree[1]
        rank = _RANK.get(op, 0)
        left = show(tree[2], rank + (1 if op == "^" else 0))
        right = show(tree[3], rank + (0 if op in "+*" else 1))
        text = f"{left}{op}{right}" if op == "^" else f"{left} {op} {right}"
        return f"({text})" if rank < outer else text
    if kind == "call":
        return f"{tree[1]}({', '.join(show(a) for a in tree[2])})"
    return f"{kind}({', '.join(show(t) for t in tree[1:])})"


def latex_name(name: str) -> str:
    m = _DERIV_NAME.match(name)
    if m:
        return rf"\frac{{d{m.group(1)}}}{{d{m.group(2)}}}"
    head, _, tail = name.partition("_")
    if not tail and (d := re.fullmatch(r"([A-Za-z])(\d+)", head)):
        head, tail = d.groups()
    if head == "Delta" and tail:
        return rf"\Delta {latex_name(tail)}"
    shown = rf"\{head}" if head in GREEK_NAMES | {"pi"} else head if len(head) == 1 else rf"\text{{{head}}}"
    return f"{shown}_{{{tail.replace('_', ' ')}}}" if tail else shown


def latex(tree: Any, outer: int = 0) -> str:
    kind = tree[0]
    if kind == "num":
        return number(tree[1])
    if kind == "name":
        return latex_name(tree[1])
    if kind == "neg":
        text = "-" + latex(tree[1], 3)
        return f"({text})" if outer >= 2 else text
    if kind == "bin":
        op, a, b = tree[1:]
        if op == "/":
            return rf"\frac{{{latex(a)}}}{{{latex(b)}}}"
        if op == "^":
            return f"{latex(a, 5)}^{{{latex(b)}}}"
        rank = _RANK.get(op, 0)
        if op == "*":
            left, right = latex(a, rank), latex(b, rank)
            wide = re.match(r"\d", right) or r"\text" in f"{left}{right}"
            text = rf"{left} \times {right}" if wide else f"{left} {right}"
        else:
            shown = {"+": "+", "-": "-", "<=": r"\le", ">=": r"\ge", "!=": r"\ne", "==": "="}.get(op, op)
            text = f"{latex(a, rank)} {shown} {latex(b, rank + (op == '-'))}"
        return f"({text})" if rank < outer else text
    if kind == "call":
        fn, args = tree[1], tree[2]
        if fn == "sqrt":
            return rf"\sqrt{{{latex(args[0])}}}"
        if fn == "abs":
            return f"|{latex(args[0])}|"
        known = fn in ("sin", "cos", "tan", "sinh", "cosh", "tanh", "ln", "exp", "min", "max")
        shown = rf"\{fn}" if known else rf"\text{{{fn}}}"
        return f"{shown}({', '.join(latex(a) for a in args)})"
    if kind == "diff":
        return rf"\frac{{d}}{{d{latex(tree[2])}}}({latex(tree[1])})"
    limits = f"_{{{latex(tree[3])}}}^{{{latex(tree[4])}}}" if len(tree) == 5 else ""
    return rf"\int{limits} {latex(tree[1], 2)} \, d{latex(tree[2])}"


# ----------------------------------------------------------------- what a formula needs to have a value
def needs(tree: Any) -> list[tuple[str, Any]]:
    """[("nonzero" | "positive" | "not_negative", tree)] for every division, logarithm and root that holds a name."""
    out: list[tuple[str, Any]] = []

    def note(kind: str, part: Any) -> None:
        if names(part) and (kind, part) not in out:
            out.append((kind, part))

    def visit(t: Any) -> None:
        if t[0] == "bin" and t[1] == "/":
            for f in _factors(t[3]):
                note("nonzero", f)
        elif t[0] == "bin" and t[1] == "^" and t[3][0] in ("num", "neg"):
            power = t[3][1] if t[3][0] == "num" else -t[3][1][1] if t[3][1][0] == "num" else Fraction(0)
            if power.denominator != 1:
                note("positive" if power < 0 else "not_negative", t[2])
            elif power < 0:
                note("nonzero", t[2])
        elif t[0] == "call" and t[1] in ("ln", "log10", "log2"):
            note("positive", t[2][0])
        elif t[0] == "call" and t[1] == "sqrt":
            note("not_negative", t[2][0])
        if t[0] != "int":  # inside an integral the variable is not the student's
            for p in parts(t):
                visit(p)

    visit(tree)
    return out


def _factors(tree: Any) -> list[Any]:
    """a*b^2 is 0 only when a or b is: the condition is told for each of them."""
    if tree[0] == "bin" and tree[1] == "*":
        return _factors(tree[2]) + _factors(tree[3])
    if tree[0] == "bin" and tree[1] == "^" and tree[3][0] == "num" and tree[3][1] > 0:
        return _factors(tree[2])
    if tree[0] == "call" and tree[1] == "sqrt":
        return _factors(tree[2][0])
    return [tree] if tree[0] != "neg" else _factors(tree[1])
