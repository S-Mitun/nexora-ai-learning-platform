"""Practice questions (15R): the 9 types, how a generated question is cleaned and checked, and what the student sees.

A model writes questions as JSON; nothing it writes is trusted:
- every question is rebuilt here into a fixed shape (ids, shuffled options, answer key kept apart);
- distractor checks: distinct options, no "all/none of the above", exactly one key for single choice, no give-away
  answer that is far longer than the others;
- grounding: the evidence the model quotes must really be in the cited source, and the answer must be supported by
  that source (the key words of the right option / blank / model answer appear in it);
- a question the checks reject is dropped, never "fixed".
"""

from __future__ import annotations

import hashlib
import random
import re
from typing import Any

TYPES = ("single", "multi", "true_false", "fill_blank", "matching", "ordering", "numerical", "short", "long")
LEVELS = ("easy", "moderate", "difficult", "advanced")
BLOOMS = ("remember", "understand", "apply", "analyse", "evaluate", "create")
AUTO_GRADED = {"single", "multi", "true_false", "fill_blank", "matching", "ordering", "numerical"}
WRITTEN = {"short", "long"}
BLANK = "____"
OPTION_IDS = "ABCDEF"

# Which types suit each level (core rule: Easy = recall and recognition … Advanced = proofs, design, open-ended).
LEVEL_TYPES = {
    "easy": ("single", "true_false", "fill_blank", "matching"),
    "moderate": ("single", "multi", "fill_blank", "numerical", "short"),
    "difficult": ("multi", "numerical", "ordering", "short", "long"),
    "advanced": ("long", "short", "numerical", "multi"),
}
LEVEL_BLOOM = {"easy": "remember", "moderate": "understand", "difficult": "apply", "advanced": "analyse"}

_STOP = set("""a an the of to in on for and or is are was were be been being by with as at from that this these those
it its into than then which who whom whose what when where why how not no do does did can could may might must shall
should will would has have had also only such each other any all some more most less very about over under between
both either neither one two three""".split())
_GIVEAWAY = re.compile(r"\b(all|none|both|neither)\s+of\s+(the\s+)?(above|these|them)\b"
                       r"|\b(a|b|c|d)\s+and\s+(a|b|c|d)\b", re.IGNORECASE)


# The student never sees the passages: a question that talks about "the sources" cannot be answered from learning.
_MENTIONS_SOURCES = re.compile(r"\b(the|these|those|provided|given|above)\s+(sources?|passages?|excerpts?|texts?)\b"
                               r"|\b(source|passage|excerpt)\s+[0-9s]", re.IGNORECASE)
# A calculation needs numbers or a formula in its evidence; otherwise the model invented the quantities.
_QUANTITATIVE = re.compile(r"\d|=|[×÷∝^/]|\b(ratio|product|per|formula|equation|proportional|equals|sum|times)\b",
                           re.IGNORECASE)


# Word-matching thresholds for single and multiple choice (shares of an option's words), tuned in
# ml/practice_quality/tune.py.
SOURCE_SUPPORT = 0.5  # the right option needs at least this share of its words in the cited source
KEY_IN_EVIDENCE = 1.0  # below this the right option counts as missing from the quoted evidence ...
OTHER_IN_EVIDENCE = 0.67  # ... and from this share on another option counts as found there: the key is probably wrong


class Rejected(ValueError):
    """The generated question failed a check (the reason is logged and counted, the question dropped)."""


def norm(text: Any) -> str:
    """Lower-case words only — for comparing answers and finding quotes in sources."""
    return " ".join(re.findall(r"[0-9]+(?:\.[0-9]+)?|[a-z஀-௿ఀ-౿][0-9a-z஀-௿ఀ-౿]*",
                               str(text or "").lower()))


def words(text: Any) -> list[str]:
    return [w for w in norm(text).split() if w not in _STOP]


def fingerprint(stem: str, key: Any) -> str:
    return hashlib.sha256(f"{norm(stem)}|{norm(key)}".encode()).hexdigest()[:16]


def coverage(needle: Any, haystack: str) -> float:
    """Share of the content words of `needle` that appear in `haystack` (1.0 = all of them)."""
    want = set(words(needle))
    if not want:
        return 0.0
    have = set(words(haystack))
    return len(want & have) / len(want)


def quoted_in(quote: str, source: str) -> bool:
    """The model's evidence is really in the source: verbatim (spacing / case / punctuation ignored), or — when the
    model joined two bits with an ellipsis — each bit of ≥ 4 words is."""
    page = norm(source)
    parts = [norm(p) for p in re.split(r"\.\.\.|…", quote or "")]
    parts = [p for p in parts if len(p.split()) >= 4]
    return bool(parts) and all(p in page for p in parts)


def _text(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _level(value: Any, default: str) -> str:
    return value if value in LEVELS else default


def _bloom(value: Any, level: str) -> str:
    value = {"analyze": "analyse"}.get(str(value or "").lower(), str(value or "").lower())
    return value if value in BLOOMS else LEVEL_BLOOM[level]


def _options(raw: dict[str, Any], kind: str) -> tuple[list[str], list[int]]:
    options = [_text(o, 300) for o in raw.get("options") or []]
    if not 3 <= len(options) <= 6 or any(not o for o in options):
        raise Rejected("needs 3-6 non-empty options")
    if len({norm(o) for o in options}) != len(options):
        raise Rejected("repeated option")
    if any(_GIVEAWAY.search(o) for o in options):
        raise Rejected("all/none of the above")
    try:
        correct = sorted({int(i) for i in raw.get("correct") or []})
    except (TypeError, ValueError) as exc:
        raise Rejected("answer key is not option numbers") from exc
    if not correct or any(i < 0 or i >= len(options) for i in correct):
        raise Rejected("answer key out of range")
    if kind == "single" and len(correct) != 1:
        raise Rejected("single choice needs exactly one key")
    if kind == "multi" and not 2 <= len(correct) < len(options):
        raise Rejected("multiple choice needs 2..n-1 keys")
    if kind == "single":
        right = len(options[correct[0]])
        others = [len(o) for i, o in enumerate(options) if i not in correct]
        if right > 2.5 * (sum(others) / len(others)) and right > 40:
            raise Rejected("the right option is a give-away (much longer than the others)")
    return options, correct


def clean(raw: dict[str, Any], *, level: str, sources: dict[str, str], seed: str = "") -> dict[str, Any]:
    """A generated question → {type, level, bloom, stem, data (shown), answer (kept back), explanation, source_ref}.

    `sources` maps the refs the model saw ("S1") to their text. Raises Rejected with the reason."""
    if not isinstance(raw, dict):
        raise Rejected("not an object")
    kind = str(raw.get("type") or "").lower().replace("-", "_")
    kind = {"mcq": "single", "true/false": "true_false", "truefalse": "true_false", "fill": "fill_blank",
            "match": "matching", "order": "ordering", "numeric": "numerical"}.get(kind, kind)
    if kind not in TYPES:
        raise Rejected(f"unknown type {kind!r}")
    stem = _text(raw.get("stem") or raw.get("question"), 2000)
    if len(stem) < 8:
        raise Rejected("question too short")
    if _MENTIONS_SOURCES.search(stem):
        raise Rejected("the question talks about the sources")
    level = _level(raw.get("level"), level)
    ref = str(raw.get("source") or "").strip().strip("[]").upper()
    evidence = _text(raw.get("evidence"), 600)
    source_text = sources.get(ref, "")
    if not source_text:
        raise Rejected("cites no source it was given")
    if not quoted_in(evidence, source_text):
        raise Rejected("evidence is not in the cited source")
    rng = random.Random(fingerprint(stem, seed))  # the same question is always shuffled the same way
    data: dict[str, Any] = {}
    answer: dict[str, Any] = {"evidence": evidence}
    key_text: Any = ""

    if kind in ("single", "multi"):
        options, correct = _options(raw, kind)
        order = list(range(len(options)))
        rng.shuffle(order)
        data["options"] = [{"id": OPTION_IDS[pos], "text": options[i]} for pos, i in enumerate(order)]
        answer["correct"] = sorted(OPTION_IDS[pos] for pos, i in enumerate(order) if i in correct)
        key_text = " ".join(options[i] for i in correct)
        if coverage(key_text, source_text) < SOURCE_SUPPORT:
            raise Rejected("the right option is not supported by the source")
        if kind == "single" and coverage(key_text, evidence) < KEY_IN_EVIDENCE and any(
                coverage(o, evidence) >= OTHER_IN_EVIDENCE for i, o in enumerate(options) if i not in correct):
            raise Rejected("the quoted evidence points to a different option")  # the key is probably wrong
    elif kind == "true_false":
        value = raw.get("answer")
        if isinstance(value, str) and value.lower() in ("true", "false"):
            value = value.lower() == "true"
        if not isinstance(value, bool):
            raise Rejected("true/false needs a true or false answer")
        answer["value"] = value
        key_text = str(value)
    elif kind == "fill_blank":
        if BLANK not in stem:
            stem = re.sub(r"_{2,}|\[blank\]|\(blank\)", BLANK, stem, flags=re.IGNORECASE)
        if stem.count(BLANK) != 1:
            raise Rejected("fill in the blank needs exactly one ____")
        accepted = [_text(a, 120) for a in (raw.get("answers") or [raw.get("answer")]) if _text(a, 120)][:6]
        if not accepted:
            raise Rejected("no accepted answer")
        if not any(norm(a) and norm(a) in norm(source_text) for a in accepted):
            raise Rejected("the blank's answer is not in the source")
        answer["accepted"] = accepted
        key_text = accepted[0]
    elif kind == "matching":
        pairs = [(_text(p[0], 200), _text(p[1], 200)) for p in raw.get("pairs") or []
                 if isinstance(p, (list, tuple)) and len(p) == 2]
        pairs = [(a, b) for a, b in pairs if a and b]
        if not 3 <= len(pairs) <= 6 or len({norm(a) for a, _ in pairs}) != len(pairs) \
                or len({norm(b) for _, b in pairs}) != len(pairs):
            raise Rejected("matching needs 3-6 distinct pairs")
        right = list(range(len(pairs)))
        rng.shuffle(right)
        data["left"] = [{"id": str(i + 1), "text": a} for i, (a, _) in enumerate(pairs)]
        data["right"] = [{"id": "abcdef"[pos], "text": pairs[i][1]} for pos, i in enumerate(right)]
        answer["pairs"] = {str(i + 1): "abcdef"[right.index(i)] for i in range(len(pairs))}
        key_text = " ".join(f"{a} {b}" for a, b in pairs)
    elif kind == "ordering":
        items = [_text(i, 200) for i in raw.get("sequence") or raw.get("items") or []]
        if not 3 <= len(items) <= 7 or any(not i for i in items) or len({norm(i) for i in items}) != len(items):
            raise Rejected("ordering needs 3-7 distinct steps")
        shown = list(range(len(items)))
        while len(items) > 1 and shown == sorted(shown):  # never shown already in the right order
            rng.shuffle(shown)
        data["items"] = [{"id": "pqrstuv"[pos], "text": items[i]} for pos, i in enumerate(shown)]
        answer["order"] = ["pqrstuv"[shown.index(i)] for i in range(len(items))]
        key_text = " ".join(items)
    elif kind == "numerical":
        try:
            value = float(raw.get("value"))
            tolerance = abs(float(raw.get("tolerance") if raw.get("tolerance") is not None else 0))
        except (TypeError, ValueError) as exc:
            raise Rejected("numerical needs a number") from exc
        if value != value or abs(value) > 1e15:  # NaN / absurd
            raise Rejected("numerical answer is not a usable number")
        if not _QUANTITATIVE.search(evidence):
            raise Rejected("a calculation whose numbers or formula are not in the source")
        tolerance = max(tolerance, abs(value) * 0.01, 1e-9)  # at least 1 % (rounding in the student's working)
        answer.update({"value": value, "tolerance": tolerance})
        unit = _text(raw.get("unit"), 30)
        if unit:
            data["unit"] = unit
        key_text = f"{value:g}"
    else:  # short / long: graded against a rubric
        model = _text(raw.get("model_answer"), 3000)
        rubric = []
        for item in raw.get("rubric") or []:
            if isinstance(item, dict) and _text(item.get("point"), 300):
                try:
                    marks = max(1, min(5, int(item.get("marks") or 1)))
                except (TypeError, ValueError):
                    marks = 1
                rubric.append({"point": _text(item.get("point"), 300), "marks": marks})
        if len(model) < 10 or not 1 <= len(rubric) <= 8:
            raise Rejected("written answers need a model answer and 1-8 rubric points")
        if coverage(model, " ".join(sources.values())) < 0.4:
            raise Rejected("the model answer is not supported by the sources")
        answer.update({"model": model, "rubric": rubric})
        data["words"] = 60 if kind == "short" else 250  # a guide for the student
        key_text = model

    return {
        "type": kind, "level": level, "bloom": _bloom(raw.get("bloom"), level), "stem": stem, "data": data,
        "answer": answer, "explanation": _text(raw.get("explanation"), 1500), "source_ref": ref,
        "fingerprint": fingerprint(stem, key_text),
    }


def public(question: dict[str, Any], *, reveal: bool = False) -> dict[str, Any]:
    """What the browser gets: never the answer key before the set is submitted."""
    out = {k: question.get(k) for k in ("id", "type", "level", "bloom", "stem", "data", "grounding", "sources",
                                        "subject_id", "unit_id", "topic_id", "language", "created_at")}
    if reveal:
        key = dict(question.get("answer") or {})
        out["answer"] = key
        out["explanation"] = question.get("explanation") or ""
    return out


def similar(a: str, b: str) -> float:
    """Word overlap of two question texts (Jaccard), the fallback when embeddings are unavailable."""
    x, y = set(words(a)), set(words(b))
    return len(x & y) / len(x | y) if x and y else 0.0
