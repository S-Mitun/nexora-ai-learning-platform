"""The small safe maths language of Nexora Labs (17R), in Python.

The same language is written in TypeScript in `frontend/src/features/labs/engine/expr.ts`, and both run the same
cases from `frontend/src/features/labs/engine/exprCases.json`. Change one only together with the other.

There is no eval: the text is cut into tokens, read by a recursive descent parser into a small tree, and the tree is
computed with floats. Anything the language does not know is an error, never a guess.

  numbers      12  1.5  .5  1e-3
  names        the parameters given by the caller, and the constants pi and e
  operators    + - * / ^  (power binds tightest and to the right, so -2^2 is -4 and 2^3^2 is 512)
  comparing    < <= > >= == !=   give 1 or 0
  functions    see ONE, MANY and LAZY below
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable, Mapping
from typing import Any

MAX_LENGTH = 400
MAX_NODES = 300
MAX_DEPTH = 40

CONSTANTS = {"pi": math.pi, "e": math.e}

# codes: too_long, bad_char, syntax, unknown_name, unknown_function, wrong_args, domain, div_zero, too_big


class ExprError(ValueError):
    """`code` is the same word in Python and TypeScript."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail


Node = tuple[Any, ...]  # ("num", v) ("name", n) ("neg", a) ("bin", op, a, b) ("call", fn, [args])

_TOKEN = re.compile(r"[ \t\r\n]*(?:(?P<num>(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)"
                    r"|(?P<name>[A-Za-z_][A-Za-z0-9_]*)"
                    r"|(?P<op><=|>=|==|!=|[-+*/^()<>,]))")
_COMPARE = ("<", "<=", ">", ">=", "==", "!=")


def _finite(x: float) -> float:
    if math.isnan(x):
        raise ExprError("domain")
    if math.isinf(x):
        raise ExprError("too_big")
    return x


def _whole(x: float, lo: int, hi: int) -> int:
    if x != math.floor(x) or not lo <= x <= hi:
        raise ExprError("domain", "needs a whole number in range")
    return int(x)


def _need(ok: bool, code: str = "domain") -> None:
    if not ok:
        raise ExprError(code)


def _power(a: float, b: float) -> float:
    if a == 0 and b < 0:
        raise ExprError("div_zero")
    if a < 0 and b != math.floor(b):
        raise ExprError("domain")
    try:
        return math.pow(a, b)
    except OverflowError as exc:
        raise ExprError("too_big") from exc


def _divide(a: float, b: float) -> float:
    _need(b != 0, "div_zero")
    return a / b


def _positive(fn: Callable[[float], float]) -> Callable[[float], float]:
    def inner(x: float) -> float:
        _need(x > 0)
        return fn(x)
    return inner


def _sqrt(x: float) -> float:
    _need(x >= 0)
    return math.sqrt(x)


def _arc(fn: Callable[[float], float]) -> Callable[[float], float]:
    def inner(x: float) -> float:
        _need(-1 <= x <= 1)
        return fn(x)
    return inner


def _big(fn: Callable[[float], float]) -> Callable[[float], float]:
    def inner(x: float) -> float:
        try:
            return fn(x)
        except OverflowError as exc:
            raise ExprError("too_big") from exc
    return inner


def _fact(x: float) -> float:
    out = 1.0
    for i in range(2, _whole(x, 0, 170) + 1):
        out *= i
    return out


def _comb(n: float, k: float) -> float:
    top = _whole(n, 0, 1000)
    pick = _whole(k, 0, top)
    pick = min(pick, top - pick)
    out = 1.0
    for i in range(1, pick + 1):
        out = out * (top - pick + i) / i
    return float(math.floor(out + 0.5))


def _mod(a: float, b: float) -> float:
    _need(b != 0, "div_zero")
    return a - b * math.floor(a / b)


ONE: dict[str, Callable[[float], float]] = {
    "sin": math.sin, "cos": math.cos, "tan": math.tan, "asin": _arc(math.asin), "acos": _arc(math.acos),
    "atan": math.atan, "sinh": _big(math.sinh), "cosh": _big(math.cosh), "tanh": math.tanh, "exp": _big(math.exp),
    "ln": _positive(math.log), "log10": _positive(math.log10), "log2": _positive(math.log2),
    "sqrt": _sqrt, "abs": abs, "floor": lambda x: float(math.floor(x)), "ceil": lambda x: float(math.ceil(x)),
    "round": lambda x: float(math.floor(x + 0.5)), "sign": lambda x: float((x > 0) - (x < 0)),
    "rad": lambda x: x * math.pi / 180, "deg": lambda x: x * 180 / math.pi, "fact": _fact,
    "not": lambda x: 0.0 if x else 1.0,
}
TWO: dict[str, Callable[[float, float], float]] = {"atan2": math.atan2, "mod": _mod, "pow": _power, "comb": _comb}
MANY: dict[str, Callable[[list[float]], float]] = {
    "min": min, "max": max,
    "and": lambda xs: 1.0 if all(xs) else 0.0, "or": lambda xs: 1.0 if any(xs) else 0.0,
}
LAZY = {"if"}  # if(condition, then, else): only the chosen side is computed
FUNCTIONS = {*ONE, *TWO, *MANY, *LAZY}
RESERVED = {*FUNCTIONS, *CONSTANTS}


def _tokens(text: str) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    at = 0
    end = len(text.rstrip())
    while at < end:
        m = _TOKEN.match(text, at)
        if not m:
            raise ExprError("bad_char", text[at:].strip()[:1])
        kind = m.lastgroup or ""
        out.append((kind, m.group(kind)))
        at = m.end()
    return out


class _Parser:
    def __init__(self, tokens: list[tuple[str, str]]) -> None:
        self.tokens = tokens
        self.at = 0
        self.nodes = 0

    def peek(self) -> str:
        return self.tokens[self.at][1] if self.at < len(self.tokens) else ""

    def take(self) -> tuple[str, str]:
        if self.at >= len(self.tokens):
            raise ExprError("syntax", "the formula stops too early")
        token = self.tokens[self.at]
        self.at += 1
        return token

    def expect(self, text: str) -> None:
        if self.peek() != text:
            raise ExprError("syntax", f"expected {text}")
        self.at += 1

    def make(self, *node: Any) -> Node:
        self.nodes += 1
        if self.nodes > MAX_NODES:
            raise ExprError("too_long")
        return node

    def compare(self, depth: int) -> Node:
        if depth > MAX_DEPTH:
            raise ExprError("too_long", "too many brackets")
        left = self.total(depth)
        if self.peek() in _COMPARE:
            op = self.take()[1]
            left = self.make("bin", op, left, self.total(depth))
            if self.peek() in _COMPARE:
                raise ExprError("syntax", "compare two things at a time")
        return left

    def total(self, depth: int) -> Node:
        left = self.product(depth)
        while self.peek() in ("+", "-"):
            op = self.take()[1]
            left = self.make("bin", op, left, self.product(depth))
        return left

    def product(self, depth: int) -> Node:
        left = self.unary(depth)
        while self.peek() in ("*", "/"):
            op = self.take()[1]
            left = self.make("bin", op, left, self.unary(depth))
        return left

    def unary(self, depth: int) -> Node:
        if depth > MAX_DEPTH:
            raise ExprError("too_long", "too many signs")
        if self.peek() == "-":
            self.at += 1
            return self.make("neg", self.unary(depth + 1))
        if self.peek() == "+":
            self.at += 1
            return self.unary(depth + 1)
        return self.power(depth)

    def power(self, depth: int) -> Node:
        base = self.atom(depth)
        if self.peek() == "^":
            self.at += 1
            return self.make("bin", "^", base, self.unary(depth + 1))
        return base

    def atom(self, depth: int) -> Node:
        kind, text = self.take()
        if kind == "num":
            return self.make("num", float(text))
        if kind == "name":
            if self.peek() != "(":
                if text in FUNCTIONS:
                    raise ExprError("syntax", f"{text} needs brackets")
                return self.make("name", text)
            return self.call(text, depth)
        if text == "(":
            inner = self.compare(depth + 1)
            self.expect(")")
            return inner
        raise ExprError("syntax", f"{text} is in the wrong place")

    def call(self, name: str, depth: int) -> Node:
        if name not in FUNCTIONS:
            raise ExprError("unknown_function", name)
        self.expect("(")
        args = [self.compare(depth + 1)]
        while self.peek() == ",":
            self.at += 1
            args.append(self.compare(depth + 1))
        self.expect(")")
        n = len(args)
        ok = (n == 1 if name in ONE else n == 2 if name in TWO else n == 3 if name in LAZY else 1 <= n <= 8)
        if not ok:
            raise ExprError("wrong_args", name)
        return self.make("call", name, args)


def parse(text: str) -> Node:
    """Text → tree, or ExprError."""
    if len(text) > MAX_LENGTH:
        raise ExprError("too_long")
    tokens = _tokens(text)
    if not tokens:
        raise ExprError("syntax", "the formula is empty")
    parser = _Parser(tokens)
    tree = parser.compare(0)
    if parser.at != len(tokens):
        raise ExprError("syntax", f"{parser.peek()} is in the wrong place")
    return tree


def names(tree: Node) -> set[str]:
    """The parameters a formula uses (constants left out)."""
    kind = tree[0]
    if kind == "name":
        return set() if tree[1] in CONSTANTS else {tree[1]}
    if kind == "neg":
        return names(tree[1])
    if kind == "bin":
        return names(tree[2]) | names(tree[3])
    if kind == "call":
        return set().union(*(names(a) for a in tree[2]))
    return set()


def evaluate(tree: Node, values: Mapping[str, float]) -> float:
    """The value of a tree, or ExprError (never inf or nan)."""
    kind = tree[0]
    if kind == "num":
        return _finite(tree[1])
    if kind == "name":
        if tree[1] in CONSTANTS:
            return CONSTANTS[tree[1]]
        if tree[1] not in values:
            raise ExprError("unknown_name", tree[1])
        return _finite(float(values[tree[1]]))
    if kind == "neg":
        return -evaluate(tree[1], values)
    if kind == "call":
        return _call(tree[1], tree[2], values)
    op, a, b = tree[1], evaluate(tree[2], values), evaluate(tree[3], values)
    if op == "+":
        return _finite(a + b)
    if op == "-":
        return _finite(a - b)
    if op == "*":
        return _finite(a * b)
    if op == "/":
        return _finite(_divide(a, b))
    if op == "^":
        return _finite(_power(a, b))
    return float({"<": a < b, "<=": a <= b, ">": a > b, ">=": a >= b, "==": a == b, "!=": a != b}[op])


def _call(name: str, args: list[Node], values: Mapping[str, float]) -> float:
    if name == "if":
        return evaluate(args[1] if evaluate(args[0], values) else args[2], values)
    numbers = [evaluate(a, values) for a in args]
    if name in ONE:
        return _finite(ONE[name](numbers[0]))
    if name in TWO:
        return _finite(TWO[name](numbers[0], numbers[1]))
    return _finite(float(MANY[name](numbers)))


def calculate(text: str, values: Mapping[str, float] | None = None) -> float:
    return evaluate(parse(text), values or {})
