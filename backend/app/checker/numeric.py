"""Checking a worked number (25R): the value, the significant figures and the unit, each on its own.

The answer is worked out from the student's formula and given values, in SI units with 40 digits. A wrong value is
compared with the usual slips (a power of ten, the sign, units not changed first, degrees taken as radians). A slip is
named only when redoing the sum with that slip gives exactly the student's number.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from fractions import Fraction
from typing import Any

import mpmath as mp

from app.checker import maths, units
from app.labs import expr as lab
from app.labs.expr import ExprError

CLOSE = mp.mpf("0.01")  # within 1 %: rounded on the way
_NUMBER = re.compile(r"([+-]?)(\d*)(?:\.(\d*))?(?:(?:[eE]|[xX*]10\^?)\(?([+-]?\d+)\)?)?$")


class Problem(ValueError):
    """Something in the question cannot be used: {code, detail} goes to the student."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class Number:
    value: Fraction
    figures: tuple[int, int]  # significant figures: at least, at most (200 can be 1, 2 or 3)
    last: Fraction  # the size of the last digit written


def number(text: str) -> Number:
    """"9.81", "-3", "1.6e-19", "1.6 × 10^-19", "2,500" → value and significant figures."""
    raw = re.sub(r"(?<=\d),(?=\d{3}\b)", "", text.strip()).replace("−", "-").replace("×", "x").replace("·", "x")
    raw = re.sub("[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+", lambda m: "^" + "".join(maths.SUPER[c] for c in m.group()), raw)
    m = _NUMBER.match(re.sub(r"\s+", "", raw))
    if not m or not (m.group(2) or m.group(3)) or len(raw) > 60:
        raise Problem("not_a_number", text.strip()[:40])
    sign, whole, part, power = m.group(1), m.group(2) or "", m.group(3), int(m.group(4) or 0)
    if abs(power) > 60:
        raise Problem("not_a_number", text.strip()[:40])
    digits = (whole + (part or "")).lstrip("0")
    value = Fraction(int(whole + (part or "") or 0), 10 ** len(part or "")) * Fraction(10) ** power
    if part is not None or not digits:
        figures = (max(1, len(digits)),) * 2
        unit = Fraction(10) ** (power - len(part or ""))
    else:
        low = len(digits.rstrip("0"))
        figures = (low, len(digits))
        unit = Fraction(10) ** (power + len(digits) - low)
    return Number(-value if sign == "-" else value, figures, unit)


def _solve_for(formula: str, given: set[str]) -> tuple[str, Any, Any]:
    """(the asked name, its tree, the whole other side) of "v = u + a*t" or "u + a*t = v"."""
    halves = formula.split("=")
    if len(halves) != 2 or not all(h.strip() for h in halves):
        raise Problem("one_equals")
    letters = set(re.findall(r"[A-Za-z]+", formula))
    # ma is m times a when m and a are in the list and ma is not
    words = {w: "one" if w in given else "split" for w in letters
             if 2 <= len(w) <= 3 and (w in given or all(c in given for c in w))}
    try:
        left, right = (maths.read(h, words) for h in halves)
    except ExprError as exc:
        raise Problem(exc.code, exc.detail) from exc
    for name, body in ((left, right), (right, left)):
        if name[0] == "name" and name[1] not in given and name[1] not in maths.names(body):
            return name[1], name, body
    raise Problem("not_alone")


def _figures(wanted: tuple[int, int] | None, got: Number) -> dict[str, Any]:
    if wanted is None:
        return {"status": "not_needed", "yours": list(got.figures), "wanted": None}
    low, high = got.figures
    status = "ok" if low <= wanted[1] and high >= wanted[0] else "too_few" if high < wanted[0] else "too_many"
    return {"status": status, "yours": [low, high], "wanted": list(wanted)}


def check(formula: str, values: list[dict[str, Any]], answer: str, answer_unit: str) -> dict[str, Any]:
    """values: [{symbol, value, unit, exact}]. → {value, figures, unit, work}; Problem when it cannot be worked out."""
    rows, seen = [], set()
    for v in values:
        name = str(v["symbol"]).strip()
        if name in lab.CONSTANTS:
            raise Problem("reserved_name", name)
        try:
            tree = maths.read(name, {name: "one"})
        except ExprError as exc:
            raise Problem("bad_name", name) from exc
        if tree[0] != "name" or tree[1] in seen:
            raise Problem("bad_name", name)
        seen.add(tree[1])
        try:
            unit = units.parse(v.get("unit") or "")
        except units.UnitError as exc:
            raise Problem(f"unit_{exc.code}", exc.detail) from exc
        rows.append((tree[1], number(str(v["value"])), unit, bool(v.get("exact")), bool((v.get("unit") or "").strip())))
    asked, _, body = _solve_for(formula, seen)
    lost = sorted(maths.names(body) - seen)
    if lost:
        raise Problem("value_missing", ", ".join(lost))
    used = [r for r in rows if r[0] in maths.names(body)]
    got = number(answer)
    si = {name: n.value * u.factor + u.shift for name, n, u, _, _ in used}

    def work_out(point: dict[str, Any]) -> Any:
        try:
            return maths.value(body, point)
        except maths.Undefined as exc:
            raise Problem("no_value", str(exc)) from exc
        except maths.Unsupported as exc:
            raise Problem("not_supported", exc.detail) from exc

    exact = work_out(si)
    # ---- unit
    without = [name for name, _, _, _, told in used if not told]
    shape: units.Dims | None = None
    unit: dict[str, Any]
    try:
        mine = units.parse(answer_unit)
    except units.UnitError as exc:
        raise Problem(f"unit_{exc.code}", exc.detail) from exc
    told_units = any(told for *_, told in used)
    try:
        shape = units.through(body, {name: u.dims for name, _, u, _, _ in used})
    except units.UnitError as exc:
        if told_units:
            side = {"left": units.show(exc.left), "right": units.show(exc.right)} if exc.left and exc.right else {}
            unit = {"status": "formula_wrong" if not without else "not_given", "code": exc.code, "where": exc.detail,
                    "missing": without, **side}
        else:
            unit = {"status": "not_given", "missing": without}
    else:
        wanted = units.show(shape)
        if not told_units:
            unit = {"status": "not_given", "missing": without}
        elif mine.dims == shape:
            unit = {"status": "ok" if wanted == "" or answer_unit.strip() else "missing", "wanted": wanted}
        elif not answer_unit.strip():
            unit = {"status": "missing", "wanted": wanted}
        elif without:  # a value without a unit may be the reason
            unit = {"status": "not_given", "missing": without}
        else:
            unit = {"status": "wrong", "wanted": wanted, "yours": units.show(mine.dims)}
    # ---- value, compared in the student's own unit when it fits
    fits = shape is not None and told_units and mine.dims == shape and bool(answer_unit.strip())
    scale = maths._m(mine.factor) if fits else mp.mpf(1)
    shift = maths._m(mine.shift) if fits else mp.mpf(0)
    right = (exact - shift) / scale
    value = {"status": _value_status(right, got), "right": text(right), "in": answer_unit.strip() if fits else
             (units.show(shape) if shape and told_units else "")}
    if value["status"] == "wrong":
        raw = {name: n.value for name, n, *_ in used}
        value["slip"] = _slip(right, got, lambda: work_out(raw), [u for _, _, u, _, _ in used])
    counted = [n.figures for _, n, _, is_exact, _ in used if not is_exact]
    fewest = (min(f[0] for f in counted), min(f[1] for f in counted)) if counted else None
    return {
        "asked": asked, "value": value, "unit": unit, "figures": _figures(fewest, got),
        "work": {"formula": f"{maths.show(('name', asked))} = {maths.show(body)}",
                 "latex": f"{maths.latex_name(asked)} = {maths.latex(body)}",
                 "values": [{"symbol": name, "given": f"{text(maths._m(n.value))}", "si": text(maths._m(si[name])),
                             "si_unit": units.show(u.dims)} for name, n, u, _, _ in used],
                 "celsius": [name for name, _, u, _, _ in used if u.shift],
                 "result": text(exact), "result_unit": units.show(shape) if shape and told_units else ""},
    }


def _value_status(right: Any, got: Number) -> str:
    mine = maths._m(got.value)
    if abs(right - mine) <= maths._m(got.last) / 2 * (1 + mp.mpf(10) ** -12) and (got.value != 0 or right == 0):
        return "right"
    return "close" if abs(right - mine) <= CLOSE * abs(right) else "wrong"


def _same(a: Any, got: Number) -> bool:
    return _value_status(a, got) == "right"


def _slip(right: Any, got: Number, raw: Callable[[], Any], used_units: list[units.Unit]) -> str | None:
    """The slip that gives exactly the student's number, or None."""
    if got.value == 0 or right == 0:
        return None
    if any(u.factor != 1 or u.shift for u in used_units):
        try:
            if _same(raw(), got):
                angles = all(u.dims == units.NONE for u in used_units if u.factor != 1 or u.shift)
                return "degrees" if angles else "units_not_changed"
        except Problem:
            pass
    if _same(-right, got):
        return "sign"
    if any(_same(right * mp.mpf(10) ** k, got) for k in (*range(1, 13), *range(-12, 0))):
        return "power_of_ten"
    return None


def text(v: Any) -> str:
    """Six figures, plain when the number is easy to read."""
    if v == 0:
        return "0"
    return mp.nstr(v, 6, min_fixed=-4, max_fixed=8).removesuffix(".0")
