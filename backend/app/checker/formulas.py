"""Formulas for the formula sheet (25R): find them on the student's pages, read them, compare the units of both sides.

Finding is plain text work, no AI: a piece such as "v = u + at" is shown exactly as it is on the page, with the page.
Text taken out of a PDF can lose a power (mc2 for mc²), so a found formula is an offer: the student looks at it, puts
it right and adds it. Nothing goes into the sheet by itself.
"""

from __future__ import annotations

import re
from typing import Any

from app.checker import maths, units
from app.labs import expr as lab
from app.labs.expr import ExprError

MAX_FOUND = 30  # from one page
_EQUALS = re.compile(r"(?<![=<>!:+\-*/])=(?![=>])")
_LEFT = re.compile(r"((?:[A-Za-z]|[Α-Ωα-ωµΔ])[A-Za-z0-9_₀-₉]{0,14})\s*$")
_CODE = re.compile(r"[{}\"`]|;\s*$|==|\+=|-=|:=|=>|//|\b(return|int|float|def|var|let|const|print|printf|void|char)\b|"
                   r"\b(for|while)\s*\(")
_SENTENCE = set("the and or is are was for of to in on by with from this that these if then where when so as an be it "
                "not any all no we you".split())
_PIECE = re.compile(r"\s*([A-Za-zΑ-Ωα-ωµΔπ][A-Za-z0-9_₀-₉]*|\d+(?:\.\d+)?|[½¼¾]|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+|[-+*/^×·⋅÷−√(),|])")
_SIGNS = set("-+*/^×·⋅÷−√(,|")


def _right_side(text: str) -> str:
    """The part after "=" that is still a formula: it ends at a full stop, a word of the sentence or a strange sign."""
    at, end, before = 0, 0, "="
    depth = 0
    while m := _PIECE.match(text, at):
        piece = m.group(1)
        if re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", piece):
            known = piece in lab.FUNCTIONS or piece in maths.MORE or piece in maths.GREEK_NAMES | {"pi", "log"}
            single = bool(maths._PLAIN_NAME.match(piece))
            glued = at == m.start(1) and before[-1:].isnumeric()  # ½mv, 2ab
            if piece in _SENTENCE or not known and not single and not glued and before not in _SIGNS | {"="}:
                break  # "... = ma where F is": a word that is not joined by a sign belongs to the sentence
        if piece == ")" and depth == 0:
            break
        if piece == "," and depth == 0:
            break
        depth += (piece == "(") - (piece == ")")
        at = m.end()
        before = piece
        if depth == 0 and piece not in _SIGNS:
            end = at
    return text[:end].strip()


def _cut_off(before: str) -> bool:
    """Is the name only the end of a longer left side (a + b = c, sin θ = …, P V = n R T)? Then it is left out."""
    before = before.rstrip()
    word = re.search(r"[A-Za-zΑ-Ωα-ω]+$", before)
    if word:
        w = word.group()
        if w in _SENTENCE:
            return False
        return w in lab.FUNCTIONS or w in maths.MORE or len(w) == 1 and w not in ("a", "A", "I")
    return bool(re.search(r"[-+*/^×·⋅÷−√)\]\d⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉½¼¾_|]$", before)) and not re.match(
        r"\s*\(?\d+(\.\d+)*[).]?$", before)  # "(1.2) F = ma" is a numbered formula


def read(text: str, words: dict[str, str] | None = None) -> dict[str, Any]:
    """{read, latex, names, error, ask} for "left = right". `ask`: short words the student must explain."""
    halves = text.split("=")
    if len(halves) != 2:
        return {"read": None, "latex": None, "names": [], "error": {"code": "one_equals", "detail": ""}, "ask": None}
    try:
        left, right = (maths.read(h, words) for h in halves)
    except ExprError as exc:
        return {"read": None, "latex": None, "names": [], "error": {"code": exc.code, "detail": exc.detail},
                "ask": exc.detail if exc.code == "ambiguous_name" else None}
    names = sorted(n for n in maths.names(left) | maths.names(right) if not maths._DERIV_NAME.match(n))
    return {"read": f"{maths.show(left)} = {maths.show(right)}", "latex": f"{maths.latex(left)} = {maths.latex(right)}",
            "names": names, "error": None, "ask": None}


def find(page: str) -> list[dict[str, Any]]:
    """Formulas on one page, as written there: [{text, read, latex, names, error, ask}]."""
    out: list[dict[str, Any]] = []
    for line in page.splitlines():
        if "=" not in line or _CODE.search(line):
            continue
        for m in _EQUALS.finditer(line):
            left = _LEFT.search(line[:m.start()])
            right = _right_side(line[m.end():])
            if not left or not right or len(right) > 160 or _cut_off(line[:left.start(1)]):
                continue
            name = left.group(1)
            letters = re.findall(r"[A-Za-zΑ-Ωα-ωµΔπ][A-Za-z0-9_₀-₉]*", right)
            if not letters or name in letters:  # x = 5 is a value, i = i + 1 is a program
                continue
            bare = len(letters) == 1 and letters[0] == right
            if bare and (len(right) == 1 or len(re.sub(r"\W|\d", "", right)) > 3):  # a = b, x = something
                continue
            text = f"{name} = {right}"
            if any(f["text"] == text for f in out):
                continue
            out.append({"text": text, **read(text)})
            if len(out) >= MAX_FOUND:
                return out
    return out


def check_units(text: str, symbols: list[dict[str, Any]], words: dict[str, str] | None = None) -> dict[str, Any]:
    """Do both sides have the same unit? {status: match | mismatch | not_given | not_readable, ...}."""
    halves = text.split("=")
    try:
        if len(halves) != 2:
            raise ExprError("one_equals")
        left, right = (maths.read(h, words) for h in halves)
    except ExprError as exc:
        return {"status": "not_readable", "code": exc.code, "detail": exc.detail}
    known: dict[str, units.Dims] = {}
    for s in symbols:
        told = str(s.get("unit") or "").strip()
        if not told:
            continue
        try:
            known[str(s["symbol"])] = units.NONE if told in ("1", "-", "none") else units.parse(told).dims
        except units.UnitError as exc:
            return {"status": "bad_unit", "code": exc.code, "detail": exc.detail, "symbol": s["symbol"]}
    missing = sorted((maths.names(left) | maths.names(right)) - set(known))
    if missing:
        return {"status": "not_given", "missing": missing}
    try:
        a, b = units.through(left, known), units.through(right, known)
    except units.UnitError as exc:
        sides = {"left": units.show(exc.left) or "1", "right": units.show(exc.right) or "1"} \
            if exc.left is not None and exc.right is not None else {}
        return {"status": "mismatch" if sides else "not_readable", "code": exc.code, "detail": exc.detail, **sides}
    same = a == b or units._is_zero(left) or units._is_zero(right)
    return {"status": "match" if same else "mismatch", "left": units.show(a) or "1", "right": units.show(b) or "1",
            **({} if same else {"code": "sides", "detail": ""})}
