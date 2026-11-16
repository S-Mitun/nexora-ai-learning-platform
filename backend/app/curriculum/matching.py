"""Course ↔ subject matching for syllabus import.

Each parsed course is suggested for at most one of the student's subjects. Suggestions are evidence
based (course code, name similarity) and never applied automatically when uncertain:

* exact course-code match                      → strong suggestion
* name similarity ≥ AUTO_THRESHOLD             → suggestion
* SUGGEST_THRESHOLD ≤ similarity < AUTO        → "needs confirmation"
* below SUGGEST_THRESHOLD                      → unmatched (user picks or creates a subject)
* regulation differs from the context's        → wrong-curriculum warning, always needs confirmation
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from typing import Any

STOPWORDS = {
    "and",
    "of",
    "the",
    "to",
    "for",
    "in",
    "a",
    "an",
    "with",
    "introduction",
    "fundamentals",
    "principles",
    "basics",
    "lab",
    "laboratory",
    "theory",
    "practice",
    "i",
    "ii",
    "iii",
}
SYNONYMS = {
    "dbms": "database management systems",
    "os": "operating systems",
    "ds": "data structures",
    "ai": "artificial intelligence",
    "ml": "machine learning",
    "cn": "computer networks",
    "daa": "design analysis algorithms",
    "oop": "object oriented programming",
    "oops": "object oriented programming",
}
AUTO_THRESHOLD = 0.75
SUGGEST_THRESHOLD = 0.45


def normalise_name(name: str) -> list[str]:
    text = re.sub(r"[^a-z0-9 ]+", " ", name.lower())
    words = text.split()
    expanded: list[str] = []
    for w in words:
        expanded.extend(SYNONYMS.get(w, w).split())
    return [w for w in expanded if w not in STOPWORDS]


def name_similarity(a: str, b: str) -> float:
    ta, tb = normalise_name(a), normalise_name(b)
    if not ta or not tb:
        return 0.0
    sa, sb = set(ta), set(tb)
    jaccard = len(sa & sb) / len(sa | sb)
    containment = len(sa & sb) / min(len(sa), len(sb))
    ratio = SequenceMatcher(None, " ".join(ta), " ".join(tb)).ratio()
    return round(max(jaccard, 0.5 * containment + 0.5 * ratio, ratio * 0.9), 3)


def _code(value: str | None) -> str:
    return re.sub(r"\s+", "", value or "").upper()


@dataclass
class Suggestion:
    course_index: int
    subject_id: str | None
    score: float
    status: str  # matched | needs_confirmation | unmatched
    reasons: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def suggest(
    courses: list[dict[str, Any]], subjects: list[dict[str, Any]], context_regulation: str | None
) -> list[Suggestion]:
    out: list[Suggestion] = []
    taken: set[str] = set()
    for index, course in enumerate(courses):
        best: tuple[float, dict[str, Any] | None, list[str]] = (0.0, None, [])
        for subject in subjects:
            if subject["id"] in taken:
                continue
            reasons: list[str] = []
            score = 0.0
            if course.get("course_code") and _code(course["course_code"]) == _code(subject.get("code")):
                score, reasons = 1.0, ["same course code"]
            else:
                sim = name_similarity(course.get("course_title") or "", subject["name"])
                if sim > 0:
                    score, reasons = sim, [f"name similarity {sim:.2f}"]
            if score > best[0]:
                best = (score, subject, reasons)
        score, subject, reasons = best
        warnings: list[str] = []
        reg = course.get("regulation")
        wrong_version = bool(context_regulation and reg and reg.upper() != context_regulation.upper())
        if wrong_version:
            warnings.append(f"Syllabus regulation {reg} differs from your workspace regulation {context_regulation}.")
        if subject is None or score < SUGGEST_THRESHOLD:
            out.append(Suggestion(index, None, round(score, 3), "unmatched", reasons, warnings))
            continue
        status = "matched" if score >= AUTO_THRESHOLD and not wrong_version else "needs_confirmation"
        taken.add(subject["id"])
        out.append(Suggestion(index, subject["id"], round(score, 3), status, reasons, warnings))
    return out
