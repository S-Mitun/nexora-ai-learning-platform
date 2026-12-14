"""Bayesian knowledge tracing (21R): how likely is it that the student knows a topic, given their answers in order?

The model keeps one number, P(known). After every answer two things happen:
1. Bayes' rule: a right answer raises it (unless it may have been a guess), a wrong one lowers it (unless it may have
   been a slip).
2. A small chance that the student learned the topic by working on the question is added.

Four parameters: P(L0) known at the start, P(T) learned at one question, P(S) slip, P(G) guess.

NOT a trained model. Until ml/mastery/train.py has been run on real student data the app uses published starting
values: P(L0) 0.5, the other three 0.1 (Hawkins, Heffernan and Baker, "Learning Bayesian Knowledge Tracing Parameters
with a Knowledge Heuristic and Empirical Probabilities", ITS 2014). 0.95 as the point of mastery is the usual choice
for BKT tutors. When the training script finds better values it writes them to `bkt_params.json` next to this file.

Two changes per question, so that different questions count differently (the idea of item effects in BKT):
* guess is never below the chance of a blind hit: 1 in 4 for four options, 1 in 2 for true or false;
* the question's IRT difficulty (practice/irt.py) shifts slip and guess on the logit scale: a right answer to an
  Advanced question says more than one to an Easy question, and a wrong one says less.
Both stay below one half, otherwise a wrong answer could count as a sign of knowing.
"""

from __future__ import annotations

import json
import math
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.practice import irt

PUBLISHED = {"known": 0.5, "learn": 0.1, "slip": 0.1, "guess": 0.1}
PUBLISHED_SOURCE = "published default parameters (Hawkins, Heffernan and Baker 2014), not trained"
PARAMS_FILE = Path(__file__).with_name("bkt_params.json")
MAX_GUESS, MAX_SLIP = 0.5, 0.3


@dataclass(frozen=True)
class Params:
    known: float
    learn: float
    slip: float
    guess: float
    source: str = PUBLISHED_SOURCE
    trained: bool = False


@dataclass(frozen=True)
class Answer:
    """One graded answer: score 0 to 1 (partly right answers count in part), IRT difficulty, chance of a blind hit."""

    score: float
    difficulty: float = 0.0
    chance: float = 0.0


@lru_cache(maxsize=1)
def params() -> Params:
    """The trained values when the training script exported them, else the published ones."""
    try:
        data = json.loads(PARAMS_FILE.read_text(encoding="utf-8"))
        values = {k: float(data[k]) for k in PUBLISHED}
        if all(0 < v < 1 for v in values.values()) and values["slip"] + values["guess"] < 1:
            return Params(**values, source=str(data["source"]), trained=True)
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return Params(**PUBLISHED)


def _logit(p: float) -> float:
    return math.log(p / (1 - p))


def _sigmoid(z: float) -> float:
    return 1 / (1 + math.exp(-z))


@lru_cache(maxsize=1)
def middle_difficulty() -> float:
    """The middle of the four level difficulties: there slip and guess are exactly the parameters."""
    levels = irt.params()["level_difficulty"].values()
    return sum(float(b) for b in levels) / len(levels)


def emission(difficulty: float, chance: float, p: Params) -> tuple[float, float]:
    """(slip, guess) for one question."""
    shift = max(-2.0, min(2.0, difficulty - middle_difficulty()))
    guess = min(MAX_GUESS, max(p.guess, chance))
    return (min(MAX_SLIP, _sigmoid(_logit(p.slip) + shift)),
            min(MAX_GUESS, _sigmoid(_logit(guess) - shift)))


def update(known: float, answer: Answer, p: Params) -> float:
    slip, guess = emission(answer.difficulty, answer.chance, p)
    right = known * (1 - slip) / (known * (1 - slip) + (1 - known) * guess)
    wrong = known * slip / (known * slip + (1 - known) * (1 - guess))
    score = max(0.0, min(1.0, answer.score))
    after = score * right + (1 - score) * wrong
    return after + (1 - after) * p.learn


def trace(answers: Iterable[Answer], p: Params | None = None) -> list[float]:
    """P(known) after each answer, oldest first."""
    p = p or params()
    known, out = p.known, []
    for a in answers:
        known = update(known, a, p)
        out.append(known)
    return out


def chance_right(known: float, difficulty: float, chance: float, p: Params | None = None) -> float:
    """Chance that the next answer, to a question of this difficulty, is right."""
    slip, guess = emission(difficulty, chance, p or params())
    return known * (1 - slip) + (1 - known) * guess


def known_from_chance(right: float, difficulty: float, chance: float, p: Params | None = None) -> float:
    """The other way round: a model that predicts the next answer is put on the same P(known) scale."""
    slip, guess = emission(difficulty, chance, p or params())
    return max(0.0, min(1.0, (right - guess) / (1 - slip - guess)))


def blind_chance(kind: str, data: dict[str, Any] | None) -> float:
    """Chance of a right answer without knowing anything, from the kind of question."""
    if kind == "true_false":
        return 0.5
    if kind == "single":
        options = len((data or {}).get("options") or [])
        return 1 / options if options >= 2 else 0.25
    return 0.0
