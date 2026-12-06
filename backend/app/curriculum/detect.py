"""Is an uploaded document a syllabus (course outline) rather than something that teaches the subject?

A syllabus names topics without teaching them. Uploaded as a material, it makes practice questions about the
document itself ("which protocol is listed beside RIP?", "how many lab periods?") and gives articles nothing to
explain from — found 2026-12-06 with Anna University R2025 25CYC02. Practice and topic articles therefore skip such
documents; the assistant still reads them ("what is in my syllabus?" is a fair question).
"""

from __future__ import annotations

import re

MARKERS = [
    re.compile(r"\bcourse\s+objectives?\b", re.IGNORECASE),
    re.compile(r"\bcourse\s+outcomes?\b|\bCO\s?[1-6]\b", re.IGNORECASE),
    re.compile(r"\bL\s+T\s+P\s+C\b|\bL-T-P-C\b|\bcredits?\s*[:\-]?\s*\d", re.IGNORECASE),
    re.compile(r"\btotal\s*(?:\(\s*\w+\s*\)\s*)?(?:periods|hours)\b|\bperiods\b", re.IGNORECASE),
    re.compile(r"\b(?:unit|module)\s+(?:[IVX]{1,4}|[1-9])\b", re.IGNORECASE),
    re.compile(r"\btext\s?books?\b|\breference\s+books?\b", re.IGNORECASE),
    re.compile(r"\blist\s+of\s+(?:experiments|practicals)\b|\bsyllabus\b|\bcourse\s+code\b", re.IGNORECASE),
]
MIN_MARKERS = 4  # a textbook chapter may say "Unit 3" or cite a reference book; a syllabus has most of these


MAX_PAGES = 6  # a syllabus is a few pages; lecture slides that open with the course outcomes are much longer


def looks_like_syllabus(text: str) -> bool:
    """True when the text reads as a course outline."""
    head = text[:12000]
    return sum(1 for m in MARKERS if m.search(head)) >= MIN_MARKERS


def is_syllabus_document(pages: list[str]) -> bool:
    """A short document whose pages read as a course outline (never a long textbook or slide deck)."""
    return 0 < len(pages) <= MAX_PAGES and looks_like_syllabus("\n".join(pages))
