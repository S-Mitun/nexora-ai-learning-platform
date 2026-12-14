"""Features for predicting the next answer on a topic (21R), shared by training (ml/mastery/train.py) and serving
(model.py), so they can never drift apart.

They only use what both worlds have: the order of the answers, whether each was right, how hard the question was (IRT
scale) and the chance of a blind hit. No topic or student ids: ASSISTments' skills are not Nexora's topics, so a model
that learned skill names would be useless here. There are no time gaps either, because the public data has no dates.

`history`: the student's earlier answers on the topic, oldest first. `overall`: (number, share right) of all their
earlier answers on any topic. `target`: difficulty and blind chance of the question that comes next.
"""

from __future__ import annotations

import math
from collections.abc import Sequence

from app.mastery import bkt
from app.practice import irt

FEATURES = ("answers", "share_right", "recent_right", "last_right", "last_3", "right_streak", "wrong_streak",
            "mean_difficulty", "hardest_right", "ability", "bkt_known", "bkt_next", "target_difficulty",
            "target_chance", "overall_answers", "overall_share")
STEP = ("score", "difficulty", "chance", "share_so_far", "log_answers")  # one LSTM step per earlier answer
RECENT = 0.7  # each older answer counts 0.7 times as much as the one after it


def _streak(scores: Sequence[float], right: bool) -> int:
    n = 0
    for s in reversed(scores):
        if (s >= 0.5) != right:
            break
        n += 1
    return n


def row(history: Sequence[bkt.Answer], target: bkt.Answer, overall: tuple[int, float],
        params: bkt.Params | None = None) -> list[float]:
    """One training or serving row, in the order of FEATURES. Works without any history (a first answer)."""
    scores = [a.score for a in history]
    n = len(scores)
    weights = [RECENT ** (n - 1 - i) for i in range(n)]
    params = params or bkt.params()
    known = bkt.trace(history, params)[-1] if history else params.known
    right_at = [a.difficulty for a in history if a.score >= 0.5]
    ability = irt.ability([(a.score, a.difficulty, 1.0) for a in history], steps=8) if history else 0.0
    return [
        math.log1p(n),
        sum(scores) / n if n else 0.5,
        sum(s * w for s, w in zip(scores, weights, strict=True)) / sum(weights) if n else 0.5,
        scores[-1] if n else 0.5,
        sum(scores[-3:]) / len(scores[-3:]) if n else 0.5,
        float(_streak(scores, True)), float(_streak(scores, False)),
        sum(a.difficulty for a in history) / n if n else bkt.middle_difficulty(),
        max(right_at) if right_at else -4.0,
        ability, known, bkt.chance_right(known, target.difficulty, target.chance, params),
        target.difficulty, target.chance, math.log1p(overall[0]), overall[1] if overall[0] else 0.5,
    ]


def steps(history: Sequence[bkt.Answer]) -> list[list[float]]:
    """The LSTM's view: one row per earlier answer, oldest first, in the order of STEP."""
    out, total = [], 0.0
    for i, a in enumerate(history, start=1):
        total += a.score
        out.append([a.score, a.difficulty, a.chance, total / i, math.log1p(i)])
    return out
