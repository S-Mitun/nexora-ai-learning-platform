"""Marks and length guides (26R).

Nexora holds no official document of any board that fixes these mark values or word counts. The mark values come from
the project plan and the lengths are Nexora's own starting guide, so the app calls both a guide, never a rule of the
board, and the student can change the lengths.
"""

from __future__ import annotations

import math
import re
from typing import Any

MIN_MARKS, MAX_MARKS = 1, 30
BOARDS = ("anna_university", "cbse", "other")
PATTERNS: dict[str, tuple[int, ...]] = {
    "anna_university": (2, 13, 15),
    "cbse": (1, 2, 3, 5),
    "other": (),  # the student types their own marks
}
# marks → words from, words to. Between two rows the length is worked out in proportion.
LENGTHS = ((1, 10, 25), (2, 30, 50), (3, 50, 80), (5, 100, 150), (10, 300, 450), (13, 450, 650), (15, 500, 750),
           (30, 900, 1400))
CAP = 1.5  # an answer longer than this many times the guide is not marked: long answers hide the points

# marks → what a good answer of that size looks like. The browser holds the words for each code in three languages.
PLANS = {
    "line": ("state_fact", "no_opening"),
    "short": ("define_first", "one_reason", "one_example"),
    "medium": ("open_line", "points_apart", "one_example", "close_line"),
    "long": ("open_line", "headings", "diagram_or_steps", "points_apart", "one_example", "close_line"),
}


def band(marks: int) -> str:
    return "line" if marks <= 1 else "short" if marks <= 3 else "medium" if marks <= 9 else "long"


def _round(value: float) -> int:
    return int(round(value / 10) * 10) if value >= 60 else int(round(value / 5) * 5) if value >= 10 else round(value)


def default_length(marks: int) -> tuple[int, int]:
    marks = max(MIN_MARKS, min(MAX_MARKS, marks))
    for (m0, a0, b0), (m1, a1, b1) in zip(LENGTHS, LENGTHS[1:], strict=False):
        if m0 <= marks <= m1:
            share = (marks - m0) / (m1 - m0)
            return _round(a0 + share * (a1 - a0)), _round(b0 + share * (b1 - b0))
    return LENGTHS[-1][1], LENGTHS[-1][2]


def cap(words_to: int) -> int:
    return math.ceil(words_to * CAP)


def points_for(marks: int) -> tuple[int, int]:
    """How many key points a question of this size should have: (at least, at most)."""
    if marks <= 3:
        return marks, marks
    if marks <= 9:
        return 3, min(marks, 5)
    return 4, 8


def needed_words(marks: int) -> int:
    """The shortest text that counts as an attempt (only then are the key points and the model answer shown)."""
    return 1 if marks <= 1 else 8 if marks <= 3 else 20 if marks <= 9 else 40


def guide(board: str, marks: int, mine: dict[tuple[str, int], dict[str, Any]] | None = None) -> dict[str, Any]:
    own = (mine or {}).get((board, marks))
    low, high = (own["words_from"], own["words_to"]) if own else default_length(marks)
    return {"board": board, "marks": marks, "words_from": low, "words_to": high, "cap": cap(high),
            "yours": own is not None, "plan": list(PLANS[band(marks)]), "needed": needed_words(marks)}


def suggest_board(context: dict[str, Any] | None) -> str:
    """The board pattern of the student's course, from its curriculum code or name."""
    curriculum = (context or {}).get("curricula") or {}
    code = str(curriculum.get("code") or "").upper()
    names = " ".join(str(x or "") for x in (curriculum.get("name"), (context or {}).get("custom_curriculum")))
    if code.startswith("ANNA") or "anna univ" in names.lower():
        return "anna_university"
    if code.startswith("CBSE") or re.search(r"\bcbse\b", names, re.IGNORECASE):
        return "cbse"
    return "other"


_WORD = re.compile(r"\S*\w\S*")  # any run of text with a letter or digit in it, in any script


def count_words(text: str) -> int:
    return len(_WORD.findall(text or ""))


# ----------------------------------------------------------------- advice from what can be counted in the answer
_HEADING = re.compile(r"^\s*(?:#{1,6}\s+\S.*|\*\*[^*]+\*\*:?|\d{1,2}[.)]\s*\S.{0,60}:?|[^\n.!?]{3,60}:)\s*$")
_EXAMPLE = re.compile(r"\b(for example|for instance|e\.g\.?|eg\.|example|such as)\b"
                      r"|எடுத்துக்காட்டு|உதாரண|ఉదాహరణ|ఉదా\.", re.IGNORECASE)
_DRAWING = re.compile(r"\b(diagram|figure|fig\.?|sketch|table|step \d|steps?)\b|படம்|வரைபட|அட்டவணை|படி|చిత్ర|పట్టిక|దశ",
                      re.IGNORECASE)
_LIST = re.compile(r"^\s*(?:[-*•]|\d{1,2}[.)]|[a-z][.)])\s+", re.IGNORECASE)


def advice(answer: str, marks: int, words_from: int, words_to: int) -> list[dict[str, Any]]:
    """What can be counted in the text, nothing guessed: [{code, n, ...}]. `good` marks what already fits."""
    lines = [ln for ln in answer.replace("\r", "").split("\n") if ln.strip()]
    words = count_words(answer)
    size = band(marks)
    blocks = len([b for b in re.split(r"\n\s*\n", answer.strip()) if b.strip()])
    parts = max(blocks, sum(1 for ln in lines if _LIST.match(ln)), len(lines))
    headings = sum(1 for ln in lines if _HEADING.match(ln) and not _LIST.match(ln)
                   or re.match(r"^\s*\d{1,2}[.)]\s*\S.{0,60}:\s*$", ln))
    out: list[dict[str, Any]] = []

    def add(code: str, good: bool, n: int | None = None) -> None:
        out.append({"code": code, "good": good, "n": n})

    if words < words_from:
        add("too_short", False, words_from - words)
    elif words > words_to:
        add("too_long", False, words - words_to)
    else:
        add("length_ok", True, words)
    if size in ("medium", "long"):
        add("parts_ok" if parts >= 3 else "one_block", parts >= 3, parts)
        example = bool(_EXAMPLE.search(answer))
        add("example_ok" if example else "no_example", example)
    if size == "long":
        add("headings_ok" if headings >= 2 else "no_headings", headings >= 2, headings)
        drawing = bool(_DRAWING.search(answer))
        add("drawing_ok" if drawing else "no_drawing", drawing)
    return out
