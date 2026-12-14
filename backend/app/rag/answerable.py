"""Can these passages answer the question? Nexora's own small model (U3, trained by ml/retrieval_tune/answerability.py).

A logistic regression per question language over numbers the search already has: how close the best passage is in
meaning, how far it stands out from the rest, and how many of the question's words it holds. The weights are a few
numbers in `answerable.json` (committed); no extra package or download is needed at run time.

It works only for the embedding space it was trained on. For any other space `probability` gives None and the older
calibrated gate in `retrieve.evidence` decides.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from app.rag.terms import matches

FEATURES = ("best", "lead", "stand_out", "spread", "coverage", "coverage_first", "coverage_letters", "agree",
            "question_words")
NEIGHBOURS = 20  # passages (by meaning) the best one is compared with

_FILE = Path(__file__).with_name("answerable.json")
MODEL: dict[str, Any] = json.loads(_FILE.read_text(encoding="utf-8")) if _FILE.is_file() else {}


def features(meaning: list[float], texts: list[str], terms: list[str], agree: bool) -> list[float]:
    """`meaning`: scores of the meaning search, best first. `texts`: the passages that will be shown, best first.
    `agree`: both searches put the same passage first."""
    best = meaning[0] if meaning else 0.0
    rest = meaning[1:NEIGHBOURS] or [best]
    mean = sum(rest) / len(rest)
    spread = math.sqrt(sum((s - mean) ** 2 for s in rest) / len(rest))
    found = [[t for t in terms if matches(t, text)] for text in texts]
    letters = sum(len(t) for t in terms) or 1
    n = len(terms) or 1
    return [best, best - rest[0], best - mean, spread,
            max((len(f) / n for f in found), default=0.0), len(found[0]) / n if found else 0.0,
            max((sum(len(t) for t in f) / letters for f in found), default=0.0), float(agree), min(len(terms), 16) / 16]


def probability(language: str, space_key: str | None, values: list[float]) -> float | None:
    """Chance (0 to 1) that the passages hold the answer; None when there is no model for this space or language."""
    if not MODEL or MODEL.get("space") != space_key or language not in MODEL["languages"]:
        return None
    m = MODEL["languages"][language]
    z = m["bias"] + sum(w * (v - mu) / sd for w, v, mu, sd in
                        zip(m["weights"], values, m["mean"], m["scale"], strict=True))
    return 1 / (1 + math.exp(-max(-40.0, min(40.0, z))))


def strength(language: str, p: float) -> str:
    """none | some | strong, with the thresholds chosen on the dev split."""
    m = MODEL["languages"][language]
    return "strong" if p >= m["strong"] else "some" if p >= m["some"] else "none"
