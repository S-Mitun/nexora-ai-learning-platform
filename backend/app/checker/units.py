"""A small unit algebra on the seven SI base units (25R). No outside package.

A unit is a number (how many SI units it is), seven powers (kg m s A K mol cd) and, for °C only, a shift. The same
powers are then worked through a formula: both sides of + and = must match, and sin, ln and powers take plain numbers.
What can be read two ways (J/kg K) is refused with a code, never guessed.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from fractions import Fraction
from typing import Any

from app.checker import maths
from app.labs import expr as lab

BASE = ("kg", "m", "s", "A", "K", "mol", "cd")
Dims = tuple[Fraction, ...]
NONE: Dims = (Fraction(0),) * 7


class UnitError(ValueError):
    """codes: unknown, syntax, ambiguous, mismatch, not_plain, power, no_unit, e_name, not_supported"""

    def __init__(self, code: str, detail: str = "", left: Dims | None = None, right: Dims | None = None) -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail
        self.left, self.right = left, right


@dataclass(frozen=True)
class Unit:
    factor: Fraction
    dims: Dims
    shift: Fraction = Fraction(0)  # °C only: kelvin = value + 273.15


def dims(**powers: int) -> Dims:
    return tuple(Fraction(powers.get(b, 0)) for b in BASE)


def _u(factor: str | int | Fraction, **powers: int) -> Unit:
    return Unit(Fraction(factor), dims(**powers))


_PI = Fraction("3.14159265358979323846264338327950288419716939937510")
N, J, W, V = {"kg": 1, "m": 1, "s": -2}, {"kg": 1, "m": 2, "s": -2}, {"kg": 1, "m": 2, "s": -3}, {
    "kg": 1, "m": 2, "s": -3, "A": -1}
# symbol → (unit, may it carry a prefix?)
SYMBOLS: dict[str, tuple[Unit, bool]] = {
    "m": (_u(1, m=1), True), "g": (_u("0.001", kg=1), True), "s": (_u(1, s=1), True), "A": (_u(1, A=1), True),
    "K": (_u(1, K=1), True), "mol": (_u(1, mol=1), True), "cd": (_u(1, cd=1), True),
    "Hz": (_u(1, s=-1), True), "N": (_u(1, **N), True), "Pa": (_u(1, kg=1, m=-1, s=-2), True), "J": (_u(1, **J), True),
    "W": (_u(1, **W), True), "C": (_u(1, A=1, s=1), True), "V": (_u(1, **V), True),
    "F": (_u(1, kg=-1, m=-2, s=4, A=2), True), "Ω": (_u(1, kg=1, m=2, s=-3, A=-2), True),
    "S": (_u(1, kg=-1, m=-2, s=3, A=2), True), "Wb": (_u(1, kg=1, m=2, s=-2, A=-1), True),
    "T": (_u(1, kg=1, s=-2, A=-1), True), "H": (_u(1, kg=1, m=2, s=-2, A=-2), True),
    "lm": (_u(1, cd=1), False), "lx": (_u(1, cd=1, m=-2), False), "Bq": (_u(1, s=-1), True),
    "Gy": (_u(1, m=2, s=-2), True), "Sv": (_u(1, m=2, s=-2), True),
    "L": (_u("0.001", m=3), True), "l": (_u("0.001", m=3), True), "eV": (_u("1.602176634e-19", **J), True),
    "cal": (_u("4.184", **J), True), "bar": (_u(100000, kg=1, m=-1, s=-2), True),
    "atm": (_u(101325, kg=1, m=-1, s=-2), False), "mmHg": (_u("133.322387415", kg=1, m=-1, s=-2), False),
    "torr": (_u(Fraction(101325, 760), kg=1, m=-1, s=-2), False),
    "min": (_u(60, s=1), False), "h": (_u(3600, s=1), False), "hr": (_u(3600, s=1), False),
    "day": (_u(86400, s=1), False), "year": (_u(31557600, s=1), False), "t": (_u(1000, kg=1), False),
    "u": (_u("1.66053906660e-27", kg=1), False), "Å": (_u("1e-10", m=1), False), "ha": (_u(10000, m=2), False),
    "rad": (_u(1), True), "sr": (_u(1), False), "°": (Unit(_PI / 180, NONE), False),
    "deg": (Unit(_PI / 180, NONE), False), "rev": (Unit(2 * _PI, NONE), False),
    "rpm": (Unit(2 * _PI / 60, dims(s=-1)), False), "kmph": (_u(Fraction(1000, 3600), m=1, s=-1), False),
    "kWh": (_u(3600000, **J), False), "VA": (_u(1, **W), True), "%": (Unit(Fraction(1, 100), NONE), False),
    "°C": (Unit(Fraction(1), dims(K=1), Fraction("273.15")), False),
    "degC": (Unit(Fraction(1), dims(K=1), Fraction("273.15")), False),
}
PREFIX = {"T": 12, "G": 9, "M": 6, "k": 3, "h": 2, "da": 1, "d": -1, "c": -2, "m": -3, "µ": -6, "u": -6, "n": -9,
          "p": -12, "f": -15}
WORDS = {"ohm": "Ω", "ohms": "Ω", "metre": "m", "meter": "m", "metres": "m", "meters": "m", "second": "s",
         "seconds": "s", "sec": "s", "kilogram": "kg", "gram": "g", "grams": "g", "newton": "N", "newtons": "N",
         "joule": "J", "joules": "J", "watt": "W", "watts": "W", "volt": "V", "volts": "V", "ampere": "A", "amp": "A",
         "amps": "A", "kelvin": "K", "pascal": "Pa", "hertz": "Hz", "coulomb": "C", "farad": "F", "henry": "H",
         "tesla": "T", "weber": "Wb", "mole": "mol", "moles": "mol", "litre": "L", "liter": "L", "litres": "L",
         "minute": "min", "minutes": "min", "hour": "h", "hours": "h", "days": "day", "degree": "°", "degrees": "°",
         "radian": "rad", "radians": "rad", "celsius": "°C", "cc": "cm3", "amu": "u"}
NAMED = (("N", N), ("J", J), ("W", W), ("V", V), ("Pa", {"kg": 1, "m": -1, "s": -2}), ("Hz", {"s": -1}),
         ("C", {"A": 1, "s": 1}), ("Ω", {"kg": 1, "m": 2, "s": -3, "A": -2}),
         ("F", {"kg": -1, "m": -2, "s": 4, "A": 2}),
         ("T", {"kg": 1, "s": -2, "A": -1}), ("H", {"kg": 1, "m": 2, "s": -2, "A": -2}),
         ("Wb", {"kg": 1, "m": 2, "s": -2, "A": -1}))

_TOKEN = re.compile(r"\s*(?:(?P<pow>\^|\*\*)|(?P<op>[*/()])|(?P<num>-?\d+(?:\.\d+)?)|(?P<sym>°C|°|%|[A-Za-zµΩÅ]+))")


def symbol(text: str) -> Unit:
    """One unit name with its prefix: km, µF, kWh."""
    text = WORDS.get(text, WORDS.get(text.lower(), text)) if text not in SYMBOLS else text
    if text in SYMBOLS:
        return SYMBOLS[text][0]
    if text == "cm3":
        return Unit(Fraction(1, 10 ** 6), dims(m=3))
    for size in (2, 1):
        head, tail = text[:size], text[size:]
        if head in PREFIX and tail in SYMBOLS and SYMBOLS[tail][1]:
            base = SYMBOLS[tail][0]
            return Unit(base.factor * Fraction(10) ** PREFIX[head], base.dims)
    raise UnitError("unknown", text)


def _tokens(text: str) -> list[tuple[str, str]]:
    text = text.replace("μ", "µ").replace("Ω", "Ω").replace("℃", "°C").replace("·", "*").replace("⋅", "*") \
        .replace("×", "*").replace("−", "-").replace("º", "°").replace("Å", "Å").replace("° C", "°C")
    text = re.sub(r"\bper\b", "/", text)
    text = re.sub(r"(?<=[A-Za-zµΩ])\.(?=[A-Za-zµΩ(])", "*", text)  # kg.m
    text = re.sub("[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+", lambda m: "^" + "".join(maths.SUPER[c] for c in m.group()), text)
    out, at, end = [], 0, len(text.rstrip())
    while at < end:
        m = _TOKEN.match(text, at)
        if not m:
            raise UnitError("syntax", text[at:].strip()[:8])
        out.append((m.lastgroup or "", m.group(m.lastgroup or 0)))
        at = m.end()
    return out


def _power(u: Unit, p: Fraction) -> Unit:
    if u.shift:
        raise UnitError("syntax", "°C")
    if p.denominator != 1 and u.factor != 1:
        raise UnitError("power", str(p))
    return Unit(u.factor ** int(p) if p.denominator == 1 else Fraction(1), tuple(d * p for d in u.dims))


def _times(a: Unit, b: Unit, sign: int = 1) -> Unit:
    if a.shift or b.shift:  # °C is a place on a scale; per degree is the same size as per kelvin
        a, b = Unit(a.factor, a.dims), Unit(b.factor, b.dims)
    b = _power(b, Fraction(sign))
    return Unit(a.factor * b.factor, tuple(x + y for x, y in zip(a.dims, b.dims, strict=True)))


def parse(text: str) -> Unit:
    """"kg m/s^2", "N/m²", "J/(kg K)", "m s-1", "µF", "" (no unit) → Unit."""
    tokens = _tokens(text)
    if len(tokens) > 60:
        raise UnitError("syntax", "too long")
    if not tokens:
        return Unit(Fraction(1), NONE)
    at = 0

    def factor() -> Unit:
        nonlocal at
        if at >= len(tokens):
            raise UnitError("syntax", text.strip())
        kind, word = tokens[at]
        at += 1
        if word == "(":
            out = product()
            if at >= len(tokens) or tokens[at][1] != ")":
                raise UnitError("syntax", "a bracket is not closed")
            at += 1
        elif kind == "num" and word == "1":
            out = Unit(Fraction(1), NONE)
        elif kind == "sym":
            out = symbol(word)
        else:
            raise UnitError("syntax", word)
        power = None
        if at < len(tokens) and tokens[at][0] == "pow":
            at += 1
            close = next((k for k in (at + 2, at + 4) if k < len(tokens) and tokens[k][1] == ")"), 0)
            if at < len(tokens) and tokens[at][1] == "(" and close:  # ^(-2) or ^(1/2)
                power, at = (tokens[at + 1][0], "".join(w for _, w in tokens[at + 1:close])), close + 1
            elif at < len(tokens):
                power, at = tokens[at], at + 1
            else:
                raise UnitError("syntax", "^")
        elif at < len(tokens) and tokens[at][0] == "num" and kind == "sym":  # m2, s-1
            power, at = tokens[at], at + 1
        if power is not None:
            if not re.fullmatch(r"-?\d+(\.\d+)?|-?\d+/[1-9]\d*", power[1]) or abs(Fraction(power[1])) > 12:
                raise UnitError("syntax", power[1])
            out = _power(out, Fraction(power[1]))
        return out

    def product() -> Unit:
        nonlocal at
        out = factor()
        divided = False
        while at < len(tokens) and tokens[at][1] != ")":
            op = tokens[at][1] if tokens[at][0] == "op" and tokens[at][1] in "*/" else ""
            if op:
                at += 1
            if divided and op != "/":  # J/kg K: is K below the line?
                raise UnitError("ambiguous", text.strip())
            divided = divided or op == "/"
            out = _times(out, factor(), -1 if op == "/" else 1)
        return out

    out = product()
    if at != len(tokens):
        raise UnitError("syntax", tokens[at][1])
    return out


def show(d: Dims) -> str:
    """The powers in words a student knows: "kg m s^-2 (N)"; "" for a plain number."""
    if d == NONE:
        return ""
    raw = " ".join(b if p == 1 else f"{b}^{maths.number(p)}" for b, p in zip(BASE, d, strict=True) if p)
    name = next((n for n, powers in NAMED if dims(**powers) == d), "")
    return f"{raw} ({name})" if name and name != raw else raw


# ----------------------------------------------------------------- units through a formula
_ANGLE_IN = {"sin", "cos", "tan", "sinh", "cosh", "tanh", "exp", "ln", "log10", "log2", "asin", "acos", "atan", "fact",
             "comb", "rad", "deg"}
_SAME = {"abs", "floor", "ceil", "round", "min", "max", "mod"}


def through(tree: Any, known: Mapping[str, Dims]) -> Dims:
    """The unit of a formula from the units of its names. UnitError says where it breaks."""
    kind = tree[0]
    if kind == "num":
        return NONE
    if kind == "name":
        if tree[1] in known:
            return known[tree[1]]
        if tree[1] in lab.CONSTANTS:
            return NONE
        raise UnitError("no_unit", tree[1])
    if kind == "neg":
        return through(tree[1], known)
    if kind == "bin":
        op, a, b = tree[1:]
        left, right = through(a, known), through(b, known)
        if op in "+-":
            if left != right and not (_is_zero(a) or _is_zero(b)):
                raise UnitError("mismatch", f"{maths.show(a)} {op} {maths.show(b)}", left, right)
            return right if _is_zero(a) else left
        if op == "*":
            return tuple(x + y for x, y in zip(left, right, strict=True))
        if op == "/":
            return tuple(x - y for x, y in zip(left, right, strict=True))
        if op == "^":
            return _raised(a, b, left, right)
        raise UnitError("not_supported", op)
    if kind == "call":
        fn, args = tree[1], [through(a, known) for a in tree[2]]
        if fn == "sqrt":
            return tuple(x / 2 for x in args[0])
        if fn == "pow":
            return _raised(tree[2][0], tree[2][1], *args)
        if fn in _ANGLE_IN:
            for a, d in zip(tree[2], args, strict=True):
                if d != NONE:
                    raise UnitError("not_plain", f"{fn}({maths.show(a)})", d, NONE)
            return NONE
        if fn in _SAME or fn == "atan2":
            if any(d != args[0] for d in args):
                raise UnitError("mismatch", maths.show(tree), args[0], next(d for d in args if d != args[0]))
            return NONE if fn == "atan2" else args[0]
        if fn == "sign":
            return NONE
        raise UnitError("not_supported", fn)
    inside, over = through(tree[1], known), through(tree[2], known)  # d f/d x, ∫ f dx
    return tuple(x - y if kind == "diff" else x + y for x, y in zip(inside, over, strict=True))


def _is_zero(tree: Any) -> bool:
    return tree[0] == "num" and tree[1] == 0


def _raised(a: Any, b: Any, left: Dims, right: Dims) -> Dims:
    if right != NONE:
        raise UnitError("not_plain", maths.show(b), right, NONE)
    if left == NONE:
        return NONE
    power = _constant(b)
    if power is None:
        raise UnitError("power", f"{maths.show(a)}^({maths.show(b)})")
    return tuple(x * power for x in left)


def _constant(tree: Any) -> Fraction | None:
    """The exact value of a plain fraction such as 3/2 or -1."""
    if tree[0] == "num":
        return tree[1]
    if tree[0] == "neg":
        inner = _constant(tree[1])
        return None if inner is None else -inner
    if tree[0] == "bin" and tree[1] == "/":
        a, b = _constant(tree[2]), _constant(tree[3])
        return a / b if a is not None and b else None
    return None
