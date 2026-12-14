"""25R derivation checker, numerical checker, unit algebra and formula sheet."""

from __future__ import annotations

import random
import time
import uuid

import mpmath as mp
import pytest
import sympy as sp
from fastapi.testclient import TestClient

from app.checker import formulas, maths, numeric, runner, steps, units
from app.labs.expr import ExprError
from app.main import app
from tests.authkit import FakePostgrest, SigningKey, install, mint

api = TestClient(app)


# ----------------------------------------------------------------- reading
@pytest.mark.parametrize(("typed", "read"), [
    ("2x^2 + 3x(x+1)", "2 * x^2 + 3 * x * (x + 1)"), ("sin²(x)", "sin(x)^2"), ("√(x²+1)", "sqrt(x^2 + 1)"),
    ("|x-3|", "abs(x - 3)"), ("v₀ + a t", "v_0 + a * t"), ("θ₁ + Δx", "theta_1 + Delta_x"), ("½mv", "1 / 2 * m * v"),
    ("d/dx(x^3)", "diff(x^3, x)"), ("dy/dx", "dy/dx"), ("sec(x)", "1 / cos(x)"), ("e^(x^2)", "e^(x^2)"),
    ("x-(y-z)", "x - (y - z)"), ("0.1x", "0.1 * x"), ("x*-2", "x * (-2)"),
])
def test_what_students_type_is_read_and_shown_back(typed, read) -> None:
    assert maths.show(maths.read(typed, {"mv": "split"})) == read
    assert maths.show(maths.read(read, {})) == read  # what is shown can be typed again


@pytest.mark.parametrize(("typed", "code"), [
    ("1/2x", "ambiguous_division"), ("ma", "ambiguous_name"), ("f(x)", "ambiguous_call"), ("y(x)", "ambiguous_call"),
    ("log(x)", "log_base"), ("sin⁻¹(x)", "function_power"), ("sin x", "syntax"), ("2 3", "syntax"), ("x +", "syntax"),
    ("", "syntax"), ("1e99", "too_big"), ("__import__('os').system('x')", "bad_char"), ("x.real", "bad_char"),
    ("lambda: 1", "bad_char"), ("eval(x)", "ambiguous_call"), ("x" * 401, "too_long"), ("(" * 60 + "x" + ")" * 60, "too_long"),
])
def test_two_meanings_or_strange_text_is_refused_never_guessed(typed, code) -> None:
    with pytest.raises(ExprError) as err:
        maths.read(typed)
    assert err.value.code == code


def test_short_words_are_one_name_or_a_product_as_the_student_says() -> None:
    assert maths.show(maths.read("ma", {"ma": "split"})) == "m * a" and maths.show(maths.read("KE", {"KE": "one"})) == "KE"
    assert maths.names(maths.read("mass * height")) == {"mass", "height"}


@pytest.mark.parametrize("text", ["x^3*sin(x)", "ln(x^2+1)/x", "e^(x^2)", "x^x", "sqrt(x)*atan(x)", "tan(x)+sec(x)", "2^x",
                                  "asin(x/3)", "acos(x/3)", "cosh(x)*tanh(x)", "log10(x)/log2(x+1)", "1/(x+2)^3", "abs(x)"])
def test_our_derivatives_agree_with_sympy(text) -> None:
    tree = maths.read(text)
    x = sp.Symbol("x", positive=True)
    theirs = sp.diff(steps.to_sympy(tree, {"x": x}), x)
    for at in ("0.7", "1.9", "2.6"):
        ours = maths.value(maths.derive(tree, "x"), {"x": mp.mpf(at)})
        assert abs(ours - mp.mpf(str(sp.N(theirs.subs(x, sp.Rational(at)), 35)))) < mp.mpf(10) ** -25


def test_no_value_is_said_where_there_is_none() -> None:
    for text, at in (("ln(x)", 0), ("sqrt(x)", -1), ("1/x", 0), ("x^(1/2)", -4), ("asin(x)", 2), ("tan(x)", mp.pi / 2),
                     ("exp(x)", 5000), ("fact(x)", -1)):
        with pytest.raises(maths.Undefined):
            maths.value(maths.read(text), {"x": mp.mpf(at)})
    assert [k for k, _ in maths.needs(maths.read("a/(2b^2) + ln(x-1) + sqrt(y)"))] == ["nonzero", "positive", "not_negative"]


# ----------------------------------------------------------------- steps
def judge(lines, givens=(), assume=None, words=None):
    """The results of every line after the first, as the runner does it but in this process."""
    read = steps.read_lines(list(lines), words)
    given = [g for g in steps.read_lines(list(givens), words) if g.sides]
    since, out = 0, []
    for i in range(1, len(read)):
        got = steps.check(read, i, since, given, assume or {})
        if got["result"] == "fails" or got.get("note") == "rounded":
            since = i
        out.append(got)
    return out


@pytest.mark.parametrize("lines", [
    ["(x+1)^2", "= x^2 + 2x + 1"], ["2x + 3 = 7", "2x = 4", "x = 2"], ["x^2 = 9", "x = 3 or x = -3"], ["x^2 = 9", "x = ±3"],
    ["x^2 - 5x + 6 = 0", "(x-2)(x-3) = 0", "x = 2 or x = 3"], ["F = m a", "a = F/m", "m = F/a"],
    ["sin(x)^2 + cos(x)^2", "= 1"], ["sin(2x)", "= 2sin(x)cos(x)"], ["cosh(x)^2 - sinh(x)^2", "= 1"],
    ["1/(x(x+1))", "= 1/x - 1/(x+1)"], ["ln(y) = 2x", "y = e^(2x)"], ["e^x = 5", "x = ln(5)"], ["sqrt(x) = 3", "x = 9"],
    ["1/x + 1/y = 1/z", "z = x y/(x+y)"], ["a x^2 + b x + c = 0", "x = (-b ± sqrt(b^2 - 4a c))/(2a)"],
    ["T = 2 pi sqrt(L/g)", "T^2 = 4 pi^2 L/g", "g = 4 pi^2 L/T^2"], ["log10(1000)", "= 3"],
    ["tan(x+y)", "= (tan(x)+tan(y))/(1-tan(x)tan(y))"], ["2^x = 8", "x = 3"], ["ln(x) + ln(y) = 3", "ln(x y) = 3", "x y = e^3"],
    ["sin(x)/cos(x) = 1", "tan(x) = 1"], ["(x+3)/(x-2) = 4", "x + 3 = 4(x-2)", "3x = 11", "x = 11/3"],
])
def test_right_steps_follow(lines) -> None:
    assert [r["result"] for r in judge(lines)] == ["follows"] * (len(lines) - 1)


def _true_at(line: str, values: dict[str, str]) -> bool:
    """Is a typed equation true for the values of an example? Worked out here, apart from the checker."""
    left, right = (maths.value(maths.read(h), {k: mp.mpf(v) for k, v in values.items()}) for h in line.split("="))
    return abs(left - right) < mp.mpf("1e-6") * (1 + abs(left))


@pytest.mark.parametrize(("lines", "values"), [
    (["x^2 = 9", "x = 3"], {"x": "-3"}), (["a x = a b", "x = b"], {"a": "0"}), (["m a = m g", "a = g"], {"m": "0"}),
    (["3x - 5 = 10", "3x = 5"], {"x": "5"}), (["A = pi r^2", "r = sqrt(A/pi)"], {"r": "-2"}),
    (["x^2 - 5x + 6 = 0", "x = 2"], {"x": "3"}), (["cos(x) = 0.5", "x = pi/3"], {}), (["x + y = 5", "x = 3"], {}),
])
def test_wrong_steps_come_with_an_example_the_student_can_check(lines, values) -> None:
    got = judge(lines)[-1]
    assert got["result"] == "fails"
    example = got["example"]["values"]
    assert values.items() <= example.items()
    assert _true_at(lines[0], example) and not _true_at(lines[1], example)
    assert got["example"]["before"][0]["line"] == lines[0] and got["example"]["now"]


def test_wrong_expressions_show_both_values() -> None:
    got = judge(["(x+2)^2", "= x^2 + 4"])[0]
    assert got["result"] == "fails" and got["example"] == {"values": {"x": "2"}, "now": [{"left": "16", "right": "8"}], "before": []}
    assert judge(["sqrt(x^2)", "= x"])[0]["example"]["values"] == {"x": "-2"}
    assert judge(["(1+1/n)^n", "= e"])[0]["result"] == "fails"


def test_what_the_student_says_about_a_name_is_used() -> None:
    assert judge(["sqrt(x^2)", "= x"], assume={"x": "positive"})[0]["result"] == "follows"
    assert judge(["a x = a b", "x = b"], assume={"a": "not_zero"})[0]["result"] == "follows"
    assert judge(["A = pi r^2", "r = sqrt(A/pi)"], assume={"r": "positive"})[0]["result"] == "follows"
    assert judge(["sin(n pi)", "= 0"], assume={"n": "whole"})[0]["result"] == "follows"
    assert judge(["sin(n pi)", "= 0"])[0]["result"] == "fails"


def test_conditions_are_told() -> None:
    assert judge(["(x^2-1)/(x-1)", "= x + 1"])[0]["conditions"] == [{"kind": "nonzero", "text": "x - 1"}]
    assert judge(["int(1/x, x)", "= ln(x) + C"])[0]["conditions"] == [{"kind": "positive", "text": "x"}]
    assert judge(["ln(x^2)", "= 2ln(x)"])[0]["conditions"] == [{"kind": "positive", "text": "x"}]


def test_differentiation() -> None:
    got = judge(["y = x^3 + 2x", "dy/dx = 3x^2 + 2", "dy/dx = 3x^2 + 1"])
    assert [g["result"] for g in got] == ["follows", "fails"] and got[0]["note"] == "differentiated"
    assert [g["result"] for g in judge(["x^2 + y^2 = 25", "2x + 2y dy/dx = 0", "dy/dx = -x/y"])] == ["follows"] * 2
    assert judge(["x^2 + y^2 = r^2", "dy/dx = -x/y"])[0]["result"] == "follows"
    assert judge(["d/dx(x^2 sin(x))", "= 2x sin(x) + x^2 cos(x)"])[0]["result"] == "follows"
    assert judge(["d/dx(x^2 sin(x))", "= 2x cos(x)"])[0]["result"] == "fails"
    # u changes with x because a line says so: it is not treated as a constant
    chain = judge(["y = sqrt(u)", "dy/dx = x/sqrt(x^2+1)", "dy/dx = 5x"], givens=["u = x^2 + 1"])
    assert [g["result"] for g in chain] == ["follows", "fails"]
    assert [g["result"] for g in judge(["d/dx(u^2)", "= 4x(x^2+1)", "= 0"], givens=["u = x^2+1"])] == ["follows", "fails"]


def test_a_letter_whose_rate_is_not_told_is_not_taken_as_a_constant() -> None:
    for lines in (["y = u^2", "dy/dx = 2u"], ["d/dx(u^2)", "= 2u"]):
        got = judge(lines)[0]
        assert (got["result"], got["code"], got["detail"]) == ("unsure", "rate_unknown", "u")
    assert judge(["d/dx(u^2)", "= 2u du/dx"])[0]["result"] == "follows"
    assert judge(["y = a x^2 + b", "dy/dx = 2a x"])[0]["result"] == "follows"


def test_an_answer_to_a_differential_equation_is_put_back() -> None:
    assert judge(["dy/dx = y", "y = C e^x"])[0] == {"result": "unsure", "reason": "solves"}  # fits; "only answer" not shown
    wrong = judge(["dy/dx = -y", "y = C e^x"])[0]
    assert wrong["result"] == "fails" and wrong["note"] == "put_back" and wrong["example"]["before"][0]["line"] == "y = C e^x"
    assert judge(["y = x^2", "dy/dx = 2x", "y + 1 = x^2 + 1"])[1].get("note") is None


def test_a_line_that_is_never_true_proves_nothing() -> None:
    for lines in (["sqrt(x) = -3", "x = 9"], ["e^x = -1", "x = 1"], ["x^2 + 1 = 0", "x = 5"]):
        assert judge(lines)[0] == {"result": "unsure", "reason": "no_points"}
    assert judge(["x = x + 1", "x = 5"])[0]["reason"] == "clash"


def test_the_famous_false_proof_is_caught_at_the_division_by_zero() -> None:
    got = judge(["a = b", "a^2 = a b", "a^2 - b^2 = a b - b^2", "(a-b)(a+b) = b(a-b)", "a + b = b"])
    assert [g["result"] for g in got] == ["follows"] * 3 + ["fails"]


def test_integration() -> None:
    got = judge(["int(2x, x)", "= x^2 + C"])[0]
    assert got["result"] == "follows" and got["note"] == "by_derivative"
    assert judge(["int(2x, x)", "= x^2"])[0]["note"] == "add_constant"
    assert judge(["int(x e^x, x)", "= x e^x - e^x + C"])[0]["result"] == "follows"
    assert judge(["int(x e^x, x)", "= x e^x + C"])[0]["result"] == "fails"
    assert [g["result"] for g in judge(["int(x^2, x, 0, 3)", "= 3^3/3 - 0", "= 9", "= 8"])] == ["follows", "follows", "fails"]
    assert judge(["dy/dx = 2x", "y = x^2 + C"])[0]["note"] == "integrated"
    swap = judge(["int(2x e^(x^2), x)", "= int(e^u, u)", "= e^u + C", "= e^(x^2) + C"], givens=["u = x^2"])
    assert [g["result"] for g in swap] == ["follows"] * 3


def test_substitution_uses_what_is_given_and_earlier_lines() -> None:
    assert judge(["s = (u+v)t/2", "s = u t + (1/2) a t^2"], givens=["v = u + a t"])[0]["result"] == "follows"
    assert judge(["s = (u+v)t/2", "s = u t + a t^2"], givens=["v = u + a t"])[0]["result"] == "fails"
    got = judge(["v = u + a t", "s = (u+v)t/2", "s = u t + a t^2/2"])
    assert got[0] == {"result": "start", "reason": "new_name", "detail": "s"} and got[1]["result"] == "follows"


def test_rounding_is_named_and_wrong_rounding_is_caught() -> None:
    got = judge(["x = 10/3", "x = 3.33", "2x = 6.66"])
    assert [g["result"] for g in got] == ["follows", "follows"] and got[0]["note"] == "rounded"
    assert judge(["10/3", "= 3.34"])[0]["result"] == "fails"
    assert judge(["pi", "≈ 3"])[0]["note"] == "rounded" and judge(["pi", "= 3"])[0]["result"] == "fails"


@pytest.mark.parametrize(("lines", "reason"), [
    (["(a^m)^n", "= a^(m n)"], "no_proof"), (["x^2 = -1", "x = 1"], "no_points"), (["x = 2", "x > 1"], "unreadable"),
    (["x = 2", "x = 1/2x"], "unreadable"), (["9^9^9", "= 1"], "unsupported"), (["fact(100000)", "= 1"], "unsupported"),
    (["int(2x, x)", "= int(2t, t)"], "unsupported"), (["y = x", "x^2"], "not_equation_now"), (["x = 1", "= x"], None),
])
def test_could_not_verify_says_why(lines, reason) -> None:
    got = judge(lines)[0]
    assert got["result"] == ("unsure" if reason else "follows") and got.get("reason") == reason


def test_a_difference_made_by_rounding_noise_is_not_an_example() -> None:
    # cosh(60)^2 and sinh(60)^2 share their first 50 digits: with 40 digits their difference is not 1
    assert judge(["cosh(20x)^2 - sinh(20x)^2", "= 1"])[0]["result"] != "fails"


def test_chains_and_after_a_slip_the_work_goes_on_from_that_line() -> None:
    assert [g["result"] for g in judge(["(x+1)^2 = x^2 + 2x + 1 = x^2 + 2x + 2", "= x^2 + 2(x+1)"])] == ["start", "follows"]
    assert [g["result"] for g in judge(["2x = 10", "x = 4", "x + 1 = 5"])] == ["fails", "follows"]
    assert [g["result"] for g in judge(["a = b = c", "c = a"])] == ["start", "follows"]


# ----------------------------------------------------------------- the helper process
def test_the_helper_checks_a_derivation_and_survives_a_broken_job() -> None:
    own = runner.Runner()
    try:
        job = {"lines": ["(x+1)^2", "= x^2 + 2x + 1", "= x^2"], "givens": [], "assume": {}, "words": {}}
        assert [r["result"] for r in own.derivation(3, job)] == ["start", "follows", "fails"]
        first = own.process.pid
        assert own.ask({"lines": 5}, 5)["reason"] == "error"
        assert own.derivation(2, job)[1]["result"] == "follows" and own.process.pid == first
    finally:
        own.idle.cancel()
        own.stop()


def test_a_stuck_step_is_ended_and_the_time_for_the_whole_work_is_limited() -> None:
    own = runner.Runner("tests.stuck_worker")
    try:
        began = time.monotonic()
        got = own.derivation(4, {"lines": []}, step=0.3, total=0.5)
        assert got == [{"result": "start"}] + [{"result": "unsure", "reason": "time"}] * 3
        assert time.monotonic() - began < 30
    finally:
        own.idle.cancel()
        own.stop()
    assert own.process is None


def test_check_lines_puts_it_together(monkeypatch) -> None:
    def here(count, job, **_):
        out, since = [{"result": "start"}], 0
        for i in range(1, count):
            got = steps.run({**job, "index": i, "since": since})
            since = i if got["result"] == "fails" else since
            out.append(got)
        return out

    monkeypatch.setattr(runner.runner, "derivation", here)
    got = runner.check_lines(["a/b = c", "", "a = b c", "a = ma", "= b c = c b"], ["v = 2", "x > 1"], {}, {})
    assert [(r["no"], r["result"]) for r in got["lines"]] == [(1, "start"), (3, "follows"), (4, "unsure"), (5, "unsure")]
    assert got["lines"][0]["read"] == "a / b = c" and got["lines"][2]["code"] == "ambiguous_name"
    assert got["lines"][1]["conditions"] == [{"kind": "nonzero", "text": "b"}]
    assert got["givens"][1]["code"] == "not_equation" and got["all_follow"] is False and "v" in got["names"]
    good = runner.check_lines(["x + 1 = 3", "x = 2"], [], {}, {})
    assert good["all_follow"] is True and good["names"] == ["x"]


# ----------------------------------------------------------------- units
@pytest.mark.parametrize(("text", "factor", "shown"), [
    ("kg m/s^2", 1, "kg m s^-2 (N)"), ("N/m²", 1, "kg m^-1 s^-2 (Pa)"), ("J/(kg K)", 1, "m^2 s^-2 K^-1"), ("m s-1", 1, "m s^-1"),
    ("µF", 1e-6, "kg^-1 m^-2 s^4 A^2 (F)"), ("kΩ", 1000, "kg m^2 s^-3 A^-2 (Ω)"), ("km/h", 1 / 3.6, "m s^-1"), ("cm3", 1e-6, "m^3"),
    ("m/s/s", 1, "m s^-2"), ("kN.m", 1000, "kg m^2 s^-2 (J)"), ("mm", 1e-3, "m"), ("min", 60, "s"), ("mmHg", 133.322387415, "kg m^-1 s^-2 (Pa)"),
    ("kWh", 3.6e6, "kg m^2 s^-2 (J)"), ("", 1, ""), ("%", 0.01, ""), ("m^(1/2)", 1, "m^0.5"), ("cd", 1, "cd"), ("Pa", 1, "kg m^-1 s^-2 (Pa)"),
    ("g/cm^3", 1000, "kg m^-3"), ("eV", 1.602176634e-19, "kg m^2 s^-2 (J)"), ("metres per second", 1, "m s^-1"),
])
def test_units_are_read(text, factor, shown) -> None:
    unit = units.parse(text)
    assert float(unit.factor) == pytest.approx(factor) and units.show(unit.dims) == shown


@pytest.mark.parametrize(("text", "code"), [("J/kg K", "ambiguous"), ("foo", "unknown"), ("m^", "syntax"), ("(m", "syntax"),
                                            ("kg^99", "syntax"), ("m$", "syntax")])
def test_units_that_cannot_be_read_are_refused(text, code) -> None:
    with pytest.raises(units.UnitError) as err:
        units.parse(text)
    assert err.value.code == code


def _symbols(**known):
    return [{"symbol": k, "unit": v} for k, v in known.items()]


def test_both_sides_of_a_formula_are_compared() -> None:
    assert formulas.check_units("F = m*a", _symbols(F="N", m="kg", a="m/s^2"))["status"] == "match"
    wrong = formulas.check_units("F = m*v", _symbols(F="N", m="kg", v="m/s"))
    assert (wrong["status"], wrong["left"], wrong["right"]) == ("mismatch", "kg m s^-2 (N)", "kg m s^-1")
    inside = formulas.check_units("v = u + a*t^2", _symbols(v="m/s", u="m/s", a="m/s^2", t="s"))
    assert inside["status"] == "mismatch" and inside["detail"] == "u + a * t^2"
    assert formulas.check_units("x = ln(a)", _symbols(x="1", a="m"))["code"] == "not_plain"
    assert formulas.check_units("v = u + a*t", _symbols(v="m/s", u="m/s")) == {"status": "not_given", "missing": ["a", "t"]}
    assert formulas.check_units("T = 2*pi*sqrt(L/g)", _symbols(T="s", L="m", g="m/s^2"))["status"] == "match"
    assert formulas.check_units("x = 1/2y", [])["status"] == "not_readable"
    assert formulas.check_units("F = m*a", _symbols(F="foo"))["status"] == "bad_unit"


# ----------------------------------------------------------------- a worked number
def number(formula, answer, unit, **given):
    values = [{"symbol": k, "value": v.split(" ", 1)[0], "unit": (v.split(" ", 1) + [""])[1], "exact": False} for k, v in given.items()]
    return numeric.check(formula, values, answer, unit)


def test_significant_figures_are_counted_honestly() -> None:
    count = {t: numeric.number(t).figures for t in ("9.81", "200", "200.", "0.0050", "1.6e-19", "1.6 × 10^-19", "3.0×10⁸", "2,500")}
    assert count == {"9.81": (3, 3), "200": (1, 3), "200.": (3, 3), "0.0050": (2, 2), "1.6e-19": (2, 2), "1.6 × 10^-19": (2, 2),
                     "3.0×10⁸": (2, 2), "2,500": (2, 4)}
    with pytest.raises(numeric.Problem):
        numeric.number("five")


def test_a_right_answer_passes_in_any_fitting_unit() -> None:
    for answer, unit in (("25", "m/s"), ("90", "km/h")):
        got = number("v = u + at", answer, unit, u="5.0 m/s", a="2.0 m/s^2", t="10 s")
        assert (got["value"]["status"], got["unit"]["status"], got["figures"]["status"]) == ("right", "ok", "ok")
    gas = number("V = n R T/P", "24.6", "L", P="1.00 atm", n="1.00 mol", R="8.314 J/(mol K)", T="27.0 °C")
    assert gas["value"]["status"] == "right" and gas["work"]["celsius"] == ["T"] and gas["figures"]["status"] == "ok"


def test_usual_slips_are_named_only_when_they_give_that_number() -> None:
    assert number("v = s/t", "72", "m/s", s="36 km", t="0.50 h")["value"]["slip"] == "units_not_changed"
    assert number("h = L sin(theta)", "-1.976", "m", L="2.0 m", theta="30 deg")["value"]["slip"] == "degrees"
    assert number("F = m*a", "-12", "N", m="3.0 kg", a="4.0 m/s^2")["value"]["slip"] == "sign"
    assert number("F = m*a", "120", "N", m="3.0 kg", a="4.0 m/s^2")["value"]["slip"] == "power_of_ten"
    odd = number("F = m*a", "13.7", "N", m="3.0 kg", a="4.0 m/s^2")["value"]
    assert odd["status"] == "wrong" and odd["slip"] is None and odd["right"] == "12"
    assert number("F = m*a", "12.1", "N", m="3.0 kg", a="4.0 m/s^2")["value"]["status"] == "close"


def test_units_and_figures_are_judged_apart_from_the_value() -> None:
    got = number("F = m*a", "12", "J", m="3.0 kg", a="4.0 m/s^2")
    assert got["value"]["status"] == "right" and got["unit"] == {"status": "wrong", "wanted": "kg m s^-2 (N)", "yours": "kg m^2 s^-2 (J)"}
    assert number("F = m*a", "12", "", m="3.0 kg", a="4.0 m/s^2")["unit"]["status"] == "missing"
    assert number("F = m*a", "12", "", m="3.0", a="4.0")["unit"] == {"status": "not_given", "missing": ["m", "a"]}
    assert number("F = m*a", "12.000", "N", m="3.0 kg", a="4.0 m/s^2")["figures"]["status"] == "too_many"
    broken = number("x = a + b", "7", "m", a="3 m", b="4 s")["unit"]
    assert broken["status"] == "formula_wrong" and broken["where"] == "a + b"


@pytest.mark.parametrize(("formula", "given", "code"), [
    ("P V = n R T", {"P": "1", "n": "1", "R": "8", "T": "300"}, "not_alone"), ("v = u + a*t", {"u": "1"}, "value_missing"),
    ("x = a/b", {"a": "1", "b": "0"}, "no_value"), ("x = a", {"a": "one"}, "not_a_number"), ("x + 1", {}, "one_equals"),
    ("x = e*a", {"e": "1", "a": "1"}, "reserved_name"), ("x = a", {"a": "1 foo"}, "unit_unknown"), ("A = 1/2 b", {"b": "1"}, "ambiguous_division"),
])
def test_sums_that_cannot_be_checked_say_why(formula, given, code) -> None:
    with pytest.raises(numeric.Problem) as err:
        number(formula, "1", "", **given)
    assert err.value.code == code


# ----------------------------------------------------------------- formulas on pages
PAGE = """Newton's second law says F = ma where F is the force in newtons.
v = u + at and s = ut + ½at². The area = length × width. Here x = 5 and a = b.
for (int i = 0; i < n; i = i + 1) { x = y; }
(2.1) T = 2π√(L/g) is the period. a + b = c/d and P V = n R T
V = I R, P = V I cos(φ)
x = the number of items; count = count + 1
"""


def test_formulas_are_found_as_written_and_only_formulas() -> None:
    found = {f["text"]: f for f in formulas.find(PAGE)}
    assert list(found) == ["F = ma", "v = u + at", "s = ut + ½at²", "area = length × width", "T = 2π√(L/g)", "V = I R", "P = V I cos(φ)"]
    assert found["F = ma"]["ask"] == "ma" and found["F = ma"]["read"] is None  # not guessed
    assert found["T = 2π√(L/g)"]["names"] == ["L", "T", "g"] and r"\sqrt" in found["T = 2π√(L/g)"]["latex"]


# ----------------------------------------------------------------- the API
@pytest.fixture
def site(monkeypatch):
    key, fake = SigningKey(), FakePostgrest()
    user, ctx, s1, m1, m2, v1 = (str(uuid.uuid4()) for _ in range(6))
    fake.tables["academic_contexts"] = {ctx: {"id": ctx, "is_active": True, "title": "Class 11"}}
    fake.tables["subjects"] = {s1: {"id": s1, "context_id": ctx, "name": "Physics"}}
    fake.tables["materials"] = {
        m1: {"id": m1, "context_id": ctx, "subject_id": s1, "title": "Motion", "deleted_at": None, "current_version_id": v1},
        m2: {"id": m2, "context_id": ctx, "subject_id": s1, "title": "Old", "deleted_at": "2026-01-01", "current_version_id": str(uuid.uuid4())}}
    fake.tables["material_pages"] = {"p1": {"id": "p1", "material_id": m1, "material_version_id": v1, "page_no": 3, "text": PAGE},
                                     "p2": {"id": "p2", "material_id": m1, "material_version_id": v1, "page_no": 7, "text": "Again V = I R."}}
    reset = install(app, [key], fake)
    yield {"fake": fake, "h": {"Authorization": f"Bearer {mint(key, sub=user)}"}, "s1": s1, "m1": m1}
    reset()


def test_checking_steps_is_saved_and_can_be_opened_again(site, monkeypatch) -> None:
    seen = {}

    def fake_check(lines, givens, assume, words):
        seen.update(lines=lines, givens=givens, assume=assume, words=words)
        return {"lines": [{"no": 1, "result": "start"}], "givens": [], "names": ["x"], "all_follow": False}

    monkeypatch.setattr(runner, "check_lines", fake_check)
    r = api.post("/api/v1/checker/steps", headers=site["h"], json={"lines": ["x^2 = 9", "x = 3"], "givens": ["", "a = 1"],
                                                                   "assume": {"x": "positive"}, "subject_id": site["s1"]})
    assert r.status_code == 200, r.text
    assert seen == {"lines": ["x^2 = 9", "x = 3"], "givens": ["a = 1"], "assume": {"x": "positive"}, "words": {}}
    listed = api.get("/api/v1/checker/history", headers=site["h"]).json()["checks"]
    assert listed[0]["title"] == "x^2 = 9" and listed[0]["id"] == r.json()["id"]
    opened = api.get(f"/api/v1/checker/history/{listed[0]['id']}", headers=site["h"]).json()["check"]
    assert opened["input"]["lines"] == ["x^2 = 9", "x = 3"] and opened["result"]["names"] == ["x"]
    assert api.delete(f"/api/v1/checker/history/{listed[0]['id']}", headers=site["h"]).status_code == 204
    assert api.get("/api/v1/checker/history", headers=site["h"]).json()["checks"] == []


def test_limits_and_clear_errors(site, monkeypatch) -> None:
    h = site["h"]
    assert api.post("/api/v1/checker/steps", headers=h, json={"lines": ["x"]}).json()["error"]["code"] == "TOO_FEW_LINES"
    assert api.post("/api/v1/checker/steps", headers=h, json={"lines": ["x"] * 31}).status_code == 422
    assert api.post("/api/v1/checker/steps", headers=h, json={"lines": ["x", "y"], "assume": {"x": "huge"}}).status_code == 422

    def busy(*_):
        raise runner.Busy("x")

    monkeypatch.setattr(runner, "check_lines", busy)
    r = api.post("/api/v1/checker/steps", headers=h, json={"lines": ["x = 1", "x = 1"]})
    assert r.status_code == 503 and r.json()["error"]["code"] == "CHECKER_BUSY"
    monkeypatch.setattr("app.api.v1.checker.CHECKS_PER_DAY", 0)
    assert api.post("/api/v1/checker/number", headers=h, json={"formula": "x = a", "values": [], "answer": "1"}).status_code == 429


def test_checking_a_number_through_the_api(site) -> None:
    body = {"formula": "F = ma", "answer": "12", "unit": "N",
            "values": [{"symbol": "m", "value": "3.0", "unit": "kg"}, {"symbol": "a", "value": "4.0", "unit": "m/s^2"}]}
    r = api.post("/api/v1/checker/number", headers=site["h"], json=body)
    assert r.status_code == 200 and r.json()["value"]["status"] == "right" and r.json()["id"]
    bad = api.post("/api/v1/checker/number", headers=site["h"], json={**body, "formula": "F"*3})
    assert bad.status_code == 422 and bad.json()["error"]["details"]["code"] == "one_equals"


def test_the_formula_sheet_takes_formulas_from_pages_and_from_the_student(site) -> None:
    h = site["h"]
    found = api.get(f"/api/v1/formulas/found?subject_id={site['s1']}", headers=h).json()
    by_text = {f["text"]: f for f in found["found"]}
    assert [p["page_no"] for p in by_text["V = I R"]["pages"]] == [3, 7] and by_text["V = I R"]["pages"][0]["file"] == "Motion"
    assert found["pages_read"] == 2 and found["next_offset"] is None
    body = {"formula": "F = ma", "name": "Second law", "subject_id": site["s1"], "words": {"ma": "split"},
            "symbols": [{"symbol": "F", "meaning": "force", "unit": "N"}, {"symbol": "m", "unit": "kg"}, {"symbol": "a", "unit": "m/s^2"}],
            "material_id": site["m1"], "page_no": 3, "page_text": "F = ma"}
    made = api.post("/api/v1/formulas", headers=h, json=body)
    assert made.status_code == 201, made.text
    row = made.json()["formula"]
    assert row["latex"] == "F = m a" and row["units"]["status"] == "match" and (row["origin"], row["page_no"]) == ("page", 3)
    again = api.get(f"/api/v1/formulas/found?subject_id={site['s1']}", headers=h).json()["found"]
    assert "F = ma" not in [f["text"] for f in again]  # already on the sheet
    lie = api.post("/api/v1/formulas", headers=h, json={**body, "page_no": 7})
    assert lie.status_code == 422 and lie.json()["error"]["code"] == "NOT_ON_PAGE"
    own = api.post("/api/v1/formulas", headers=h, json={"formula": "p = m*v"}).json()["formula"]
    assert own["origin"] == "mine" and own["units"] == {"status": "not_given", "missing": ["m", "p", "v"]}
    changed = api.patch(f"/api/v1/formulas/{own['id']}", headers=h, json={"formula": "p = m*v^2", "symbols": [
        {"symbol": "p", "unit": "kg m/s"}, {"symbol": "m", "unit": "kg"}, {"symbol": "v", "unit": "m/s"}]}).json()["formula"]
    assert changed["units"]["status"] == "mismatch" and changed["latex"] == "p = m v^{2}"
    assert len(api.get("/api/v1/formulas", headers=h).json()["formulas"]) == 2
    assert api.delete(f"/api/v1/formulas/{own['id']}", headers=h).status_code == 204
    look = api.post("/api/v1/formulas/preview", headers=h, json={"formula": "E = mc2"}).json()
    assert look["ask"] == "mc2" and look["units"]["status"] == "not_readable"


# ----------------------------------------------------------------- many rewrites, true and false
def test_random_rewrites_are_never_judged_the_wrong_way() -> None:
    """Random expressions, rewritten by SymPy (still equal) or changed (not equal), typed as two lines."""
    rng = random.Random(25)
    x, y = sp.symbols("x y", real=True)

    def make(depth: int) -> sp.Expr:
        if depth == 0:
            return rng.choice([x, y, x, sp.Integer(rng.randint(1, 5)), sp.Rational(rng.randint(1, 5), rng.randint(2, 4))])
        a, b = make(depth - 1), make(depth - 1)
        return rng.choice([a + b, a * b, a - b, a / (b**2 + 7), a**2, sp.sin(make(0)), sp.sqrt(make(0) ** 2 + 1)])

    def typed(e: sp.Expr) -> str:
        return str(e).replace("**", "^")

    seen = {"follows": 0, "fails": 0}
    for _ in range(40):
        e = make(3)
        same = rng.choice([sp.expand, sp.factor, sp.together])(e)
        off = same + rng.choice([1, x, sp.Rational(1, 100)])
        right, wrong = judge([typed(e), "= " + typed(same)])[0], judge([typed(e), "= " + typed(off)])[0]
        assert right["result"] != "fails", (typed(e), typed(same))
        assert wrong["result"] != "follows", (typed(e), typed(off))
        seen["follows"] += right["result"] == "follows"
        seen["fails"] += wrong["result"] == "fails"
    assert seen["follows"] >= 36 and seen["fails"] >= 36  # and it is not always "could not verify"
