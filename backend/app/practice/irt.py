"""Item response theory (15R): how hard a question is, how able the student is, which level to practise next.

2PL model: P(correct) = 1 / (1 + exp(-a (θ - b))), θ = the student's ability in a subject, b = the question's
difficulty, a = how well it separates stronger from weaker students.

The numbers in `irt_params.json` come from Nexora's IRT training (ml/irt/train.py: maximum likelihood by gradient
descent on real student attempts, ASSISTments 2009-10): the spread of real question difficulties (so a level's prior
difficulty is the middle of its quarter of that spread) and the typical discrimination. Until the file exists the
textbook defaults below are used.

At run time a new question's difficulty starts at its level's prior. The student's ability is the most likely θ
given their graded answers in the subject (MAP, standard-normal prior, Newton steps), and the suggested level is the
one whose questions they should get right about 70 % of the time — hard enough to learn from, not discouraging.
"""

from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path
from typing import Any

LEVELS = ("easy", "moderate", "difficult", "advanced")
TARGET = 0.7  # aim: about 7 in 10 right
MIN_ANSWERS = 5  # fewer graded answers → no personal suggestion yet (Moderate)
PARAMS_FILE = Path(__file__).with_name("irt_params.json")
DEFAULTS = {"level_difficulty": {"easy": -1.5, "moderate": -0.5, "difficult": 0.5, "advanced": 1.5},
            "discrimination": 1.0, "source": "textbook defaults (no training report yet)"}


@lru_cache(maxsize=1)
def params() -> dict[str, Any]:
    try:
        data = json.loads(PARAMS_FILE.read_text(encoding="utf-8"))
        if set(data.get("level_difficulty", {})) == set(LEVELS):
            return data
    except (OSError, ValueError):
        pass
    return DEFAULTS


def prior(level: str) -> tuple[float, float]:
    """(difficulty b, discrimination a) a new question of this level starts with."""
    p = params()
    return float(p["level_difficulty"].get(level, 0.0)), float(p["discrimination"])


def p_correct(theta: float, b: float, a: float = 1.0) -> float:
    z = max(-30.0, min(30.0, a * (theta - b)))
    return 1.0 / (1.0 + math.exp(-z))


def ability(answers: list[tuple[float, float, float]], *, steps: int = 25) -> float:
    """MAP ability from [(score 0..1, b, a)]: partial scores count as fractional successes; prior θ ~ N(0, 1)."""
    theta = 0.0
    for _ in range(steps):
        grad, hess = -theta, -1.0
        for score, b, a in answers:
            p = p_correct(theta, b, a)
            grad += a * (score - p)
            hess -= a * a * p * (1 - p)
        step = grad / hess
        theta = max(-4.0, min(4.0, theta - step))
        if abs(step) < 1e-6:
            break
    return theta


def suggest(theta: float) -> str:
    """The level whose questions this student answers right ≈ TARGET of the time."""
    p = params()
    a = float(p["discrimination"])
    want_b = theta - math.log(TARGET / (1 - TARGET)) / a
    return min(LEVELS, key=lambda lv: abs(float(p["level_difficulty"][lv]) - want_b))


def summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Ability and suggested level from graded answer rows [{score, difficulty, discrimination}]."""
    graded = [(float(r["score"]), float(r.get("difficulty") or 0.0), float(r.get("discrimination") or 1.0))
              for r in rows if r.get("score") is not None]
    if len(graded) < MIN_ANSWERS:
        return {"answers": len(graded), "ability": None, "suggested_level": "moderate", "personal": False}
    theta = ability(graded)
    return {"answers": len(graded), "ability": round(theta, 2), "suggested_level": suggest(theta), "personal": True}
