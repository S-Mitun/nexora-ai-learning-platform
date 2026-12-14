"""How well the student knows each topic, as the pathways read it.

Everything in 22R reads mastery only through `read_mastery(db, context_id)`, which gives a TopicMastery per topic.

The numbers and the word come from the one mastery function of the app (21R, app/mastery/topic.py), so Progress, the
Gap Map and the pathways never say different things about a topic. A topic without any counted answer is simply not in
the result: no number is ever made up for it. `from_answers` is the plain accuracy used before 21R and in tests.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from app.mastery import topic as model

LEVELS = ("easy", "moderate", "difficult", "advanced")
MIN_ANSWERS = 3  # fewer answers than this say nothing yet ("too few answers")
WEAK_BELOW = 0.6
STRONG_FROM = 0.8
STRONG_ANSWERS = 5
LEVEL_ANSWERS = 5  # a level counts as reached with this many answers ...
LEVEL_SCORE = 0.7  # ... and this share right
WORD = {"few": "few", "not_yet": "weak", "getting_there": "fair", "confident": "strong", "mastered": "strong"}


@dataclass(frozen=True)
class LevelResult:
    answers: int
    score: float

    @property
    def reached(self) -> bool:
        return self.answers >= LEVEL_ANSWERS and self.score >= LEVEL_SCORE


@dataclass(frozen=True)
class TopicMastery:
    topic_id: str
    score: float  # 0 to 1
    answers: int  # how many questions the score rests on
    by_level: dict[str, LevelResult] = field(default_factory=dict)
    basis: str = "practice"  # "model": the 21R mastery; "practice": plain accuracy
    said: str | None = None  # the word of the 21R mastery; None: worked out from the score below
    right: float | None = None  # how many of the answers were right (the model's score is an estimate, not this)

    @property
    def share(self) -> float:
        """The share of answers that were right: the only number shown next to "in N answers"."""
        return self.score if self.right is None or not self.answers else round(self.right / self.answers, 3)

    @property
    def word(self) -> str:
        """few | weak | fair | strong: what the app says instead of a bare number."""
        if self.said:
            return self.said
        if self.answers < MIN_ANSWERS:
            return "few"
        if self.score < WEAK_BELOW:
            return "weak"
        return "strong" if self.score >= STRONG_FROM and self.answers >= STRONG_ANSWERS else "fair"

    @property
    def next_level(self) -> str | None:
        """The first of the four levels that is not reached yet; None when all four are."""
        return next((lv for lv in LEVELS if not (r := self.by_level.get(lv)) or not r.reached), None)


def from_answers(questions: list[dict[str, Any]], answers: list[dict[str, Any]]) -> dict[str, TopicMastery]:
    """Practice accuracy per topic. `answers` newest first; only each question's latest graded answer counts."""
    by_id = {q["id"]: q for q in questions if q.get("topic_id")}
    seen: set[str] = set()
    scores: dict[str, list[tuple[str, float]]] = defaultdict(list)
    for a in answers:
        q = by_id.get(a["question_id"])
        if q is None or a["question_id"] in seen or a.get("score") is None:
            continue
        seen.add(a["question_id"])
        scores[q["topic_id"]].append((q.get("level") or "moderate", float(a["score"])))
    out = {}
    for topic_id, rows in scores.items():
        levels = {lv: [s for level, s in rows if level == lv] for lv in LEVELS}
        out[topic_id] = TopicMastery(
            topic_id=topic_id, score=round(sum(s for _, s in rows) / len(rows), 3), answers=len(rows),
            by_level={lv: LevelResult(len(v), round(sum(v) / len(v), 3)) for lv, v in levels.items() if v})
    return out


def from_model(found: dict[str, model.TopicMastery]) -> dict[str, TopicMastery]:
    def levels(m: model.TopicMastery) -> dict[str, LevelResult]:
        return {lv: LevelResult(r.answers, r.score) for lv, r in m.by_level.items()}

    return {i: TopicMastery(topic_id=i, score=m.score, answers=m.answers, basis="model", said=WORD[m.word],
                            right=m.right, by_level=levels(m)) for i, m in found.items()}


async def read_mastery(db: Any, context_id: str) -> dict[str, TopicMastery]:
    """Mastery of every topic of a course the student has answered questions on (see the module text)."""
    return from_model(await model.topic_mastery(db, context_id))
