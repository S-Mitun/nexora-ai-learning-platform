"""How well the student knows each topic, as the pathways read it.

THE INTERFACE (for stage 21R): everything in 22R reads mastery only through

    async def read_mastery(db, context_id) -> dict[topic_id, TopicMastery]

Today the score is plain practice accuracy: the mean score of the latest graded answer of every question of the topic,
always together with how many answers it rests on. When the 21R mastery model ships, only the body of `read_mastery`
changes: fill `score` from the model, set basis="model", keep `answers` and `by_level`, and nothing else in 22R has to
be touched. A topic without any graded answer is simply not in the result: no number is ever made up for it.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

LEVELS = ("easy", "moderate", "difficult", "advanced")
MIN_ANSWERS = 3  # fewer answers than this say nothing yet ("too few answers")
WEAK_BELOW = 0.6
STRONG_FROM = 0.8
STRONG_ANSWERS = 5
LEVEL_ANSWERS = 5  # a level counts as reached with this many answers ...
LEVEL_SCORE = 0.7  # ... and this share right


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
    basis: str = "practice"  # "practice" accuracy today, "model" from 21R

    @property
    def word(self) -> str:
        """few | weak | fair | strong: what the app says instead of a bare number."""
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


async def read_mastery(db: Any, context_id: str) -> dict[str, TopicMastery]:
    """Mastery of every topic of a course the student has answered questions on (see the module text)."""
    questions, answers = await asyncio.gather(
        db.select_all("practice_questions", {"select": "id,topic_id,level", "context_id": f"eq.{context_id}",
                                             "topic_id": "not.is.null"}, cap=10_000),
        db.select_all("practice_answers", {"select": "id,question_id,score,graded_at", "graded_by": "neq.pending",
                                           "order": "graded_at.desc,id"}, cap=10_000))
    return from_answers(questions, answers)
