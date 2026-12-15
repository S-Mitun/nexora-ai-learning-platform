"""Mastery per topic (21R): one function for every hub, in words, always with the evidence it rests on.

    async def topic_mastery(db, context_id, subject_id=None) -> dict[topic_id, TopicMastery]

A topic without any counted answer is NOT in the result: no number is made up for it. `TopicMastery`:

    topic_id   str
    score      float 0 to 1   P(known) by Bayesian knowledge tracing (bkt.py), with the FSRS recall mixed in when the
                              topic has enough reviewed cards. Never show it without `answers`.
    answers    int            how many answers it rests on
    right      float          sum of the scores of those answers ("6 of 8 right")
    by_level   dict[level, LevelResult(answers, score, reached)]   plain share right on each of the four levels
    cards      int            reviewed cards of the topic that took part (0: none)
    recall     float | None   their average chance of being remembered today
    last_at    str | None     when the newest counted answer was graded
    basis      "model"        (the pathways hub uses "practice" for plain accuracy)
    source     str            which parameters or model made the score, in plain words
    word       "few" | "not_yet" | "getting_there" | "confident" | "mastered"   (property)
    next_level first level not reached yet, or None (property)

What counts as evidence:
* graded answers with something written or picked. A question left empty says nothing about the topic.
* the same question again only when a day or more has passed. Right after reading the solution it tests memory of the
  solution, not the topic.
* answers to a subtopic also count for its topic.
* only answers given alone. With the page or a worked solution open they count for the Alone Score, not for mastery.
* lab questions too, when the server checked the answer (evidence.py).

The words: below MIN_ANSWERS answers "few" (not enough answers yet). Confident needs CONFIDENT_ANSWERS answers,
Mastered also right answers to Difficult or Advanced questions: easy questions alone never prove mastery. After two
wrong answers in a row a topic is "getting there" at most, however good the earlier answers were.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from app.mastery import bkt, evidence, model
from app.practice import sections
from app.practice.grade import PASS
from app.revision import srs

LEVELS = ("easy", "moderate", "difficult", "advanced")
WORDS = ("few", "not_yet", "getting_there", "confident", "mastered")
MIN_ANSWERS = 3
CONFIDENT_ANSWERS = 5
HARD_RIGHT = 2  # right answers on Difficult or Advanced questions that "Mastered" needs
GETTING_THERE, CONFIDENT, MASTERED = 0.5, 0.8, 0.95
LEVEL_ANSWERS, LEVEL_SCORE = 5, 0.7  # a level counts as reached (the pathways hub uses the same numbers)
MIN_CARDS = 3
CARD_WEIGHT = 1 / 3  # cards show what is remembered, answers what can be used: cards count for a third at most
REPEAT_GAP = timedelta(days=1)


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
    score: float
    answers: int
    right: float = 0.0
    by_level: dict[str, LevelResult] = field(default_factory=dict)
    hard_right: int = 0  # right answers to Difficult or Advanced questions
    wrong_in_a_row: int = 0  # the newest answers
    cards: int = 0
    recall: float | None = None
    last_at: str | None = None
    basis: str = "model"
    source: str = bkt.PUBLISHED_SOURCE

    @property
    def word(self) -> str:
        if self.answers < MIN_ANSWERS:
            return "few"
        if self.score < GETTING_THERE:
            return "not_yet"
        if self.score < CONFIDENT or self.answers < CONFIDENT_ANSWERS or self.wrong_in_a_row >= 2:
            return "getting_there"
        return "mastered" if self.score >= MASTERED and self.hard_right >= HARD_RIGHT else "confident"

    @property
    def next_level(self) -> str | None:
        return next((lv for lv in LEVELS if not (r := self.by_level.get(lv)) or not r.reached), None)

    def public(self) -> dict[str, Any]:
        return {"word": self.word, "answers": self.answers, "right": round(self.right, 1),
                "score": self.score if self.answers >= MIN_ANSWERS else None,  # too few answers: no number at all
                "by_level": {lv: {"answers": r.answers, "score": r.score, "reached": r.reached}
                             for lv, r in self.by_level.items()},
                "next_level": self.next_level, "cards": self.cards, "recall": self.recall, "last_at": self.last_at,
                "needed": max(0, MIN_ANSWERS - self.answers)}


def is_blank(response: Any) -> bool:
    if isinstance(response, str):
        return not response.strip()
    return response is None or (isinstance(response, (list, dict)) and not response)


def counted(answers: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """The answers that are evidence, oldest first (see the module text)."""
    last: dict[str, datetime] = {}
    out = []
    timed = [(srs.parse(a["graded_at"]), a) for a in answers if a.get("score") is not None and a.get("graded_at")]
    # in the order they were answered: a whole test is marked at one moment, so the marking time says nothing about it
    for at, a in sorted(timed, key=lambda t: (srs.parse(t[1].get("answered_at")) or t[0], t[0], str(t[1].get("id")))):
        if is_blank(a.get("response")):
            continue
        before = last.get(a["question_id"])
        if before is not None and at - before < REPEAT_GAP:
            continue
        last[a["question_id"]] = at
        out.append(a)
    return out


def combine(known: float, answers: int, recall: float | None, cards: int) -> float:
    """Practice and memory together: a weighted average, cards by their number but never more than a third."""
    if recall is None or cards < MIN_CARDS:
        return known
    weight = min(CARD_WEIGHT, cards / (cards + answers))
    return (1 - weight) * known + weight * recall


def build(questions: Iterable[dict[str, Any]], answers: Iterable[dict[str, Any]],
          recalls: dict[str, list[float]] | None = None, parents: dict[str, str] | None = None,
          ) -> dict[str, TopicMastery]:
    """Pure: rows in, mastery out. `recalls`: topic id to the recall of its reviewed cards; `parents`: subtopic to
    topic."""
    parents, recalls = parents or {}, recalls or {}
    by_id = {q["id"]: q for q in questions if q.get("topic_id")}
    rows: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = defaultdict(list)
    for a in counted(answers):
        q = by_id.get(a["question_id"])
        if q is not None:
            for topic_id in _with_parent(q["topic_id"], parents):
                rows[topic_id].append((q, a))
    cards: dict[str, list[float]] = defaultdict(list)
    for topic_id, values in recalls.items():
        for t in _with_parent(topic_id, parents):
            cards[t] += values
    out = {}
    for topic_id, pairs in rows.items():
        steps = [bkt.Answer(float(a["score"]), float(q.get("difficulty") or 0.0),
                            bkt.blind_chance(q.get("type") or "", {"options": _options(q)})) for q, a in pairs]
        known, source = model.known(steps)
        remembered = cards.get(topic_id) or []
        recall = round(sum(remembered) / len(remembered), 3) if remembered else None
        levels = {lv: [s.score for (q, _), s in zip(pairs, steps, strict=True) if (q.get("level") or "moderate") == lv]
                  for lv in LEVELS}
        out[topic_id] = TopicMastery(
            topic_id=topic_id, score=round(combine(known, len(steps), recall, len(remembered)), 3),
            answers=len(steps), right=sum(s.score for s in steps),
            by_level={lv: LevelResult(len(v), round(sum(v) / len(v), 3)) for lv, v in levels.items() if v},
            hard_right=sum(1 for lv in ("difficult", "advanced") for s in levels[lv] if s >= PASS),
            wrong_in_a_row=next((i for i, s in enumerate(reversed(steps)) if s.score >= PASS), len(steps)),
            cards=len(remembered), recall=recall, last_at=str(pairs[-1][1]["graded_at"]), source=source)
    return out


def _options(question: dict[str, Any]) -> list[Any]:
    return question.get("options") or (question.get("data") or {}).get("options") or []


def _with_parent(topic_id: str, parents: dict[str, str]) -> tuple[str, ...]:
    parent = parents.get(topic_id)
    return (topic_id, parent) if parent and parent != topic_id else (topic_id,)


def recalls_of(cards: Iterable[dict[str, Any]], now: datetime, sched: Any = None) -> dict[str, list[float]]:
    """FSRS recall today of every reviewed, not paused card, per topic."""
    sched = sched or srs.scheduler()
    out: dict[str, list[float]] = defaultdict(list)
    for c in cards:
        if c.get("topic_id") and not c.get("suspended"):
            r = srs.retrievability(c, now, sched)
            if r is not None:
                out[c["topic_id"]].append(r)
    return out


async def topic_mastery(db: Any, context_id: str, subject_id: str | None = None, *, now: datetime | None = None,
                        ) -> dict[str, TopicMastery]:
    """Mastery of every topic of the course (or of one subject) the student has answered questions on."""
    where = {"context_id": f"eq.{context_id}", "topic_id": "not.is.null"}
    if subject_id:
        where["subject_id"] = f"eq.{subject_id}"
    (questions, answers), cards = await asyncio.gather(
        evidence.read(db, context_id, subject_id),
        sections.filtered(lambda p: db.select_all("revision_cards", p, cap=20_000),  # Section 1 cards only
                          {"select": "id,topic_id,state,step,stability,difficulty,due,last_review,suspended", **where,
                           "last_review": "not.is.null"}, 1, "revision_cards"))
    parents = await _parents(db, {r["topic_id"] for r in (*questions, *cards) if r.get("topic_id")})
    recalls = recalls_of(cards, now or datetime.now(UTC))
    return await asyncio.to_thread(build, questions, evidence.alone(answers), recalls, parents)


async def _parents(db: Any, topic_ids: set[str]) -> dict[str, str]:
    """Subtopic to topic. Asked in pieces: a course can have more ids than fit into one address."""
    ids = sorted(topic_ids)
    parts = await asyncio.gather(*(db.select("syllabus_topics", {
        "select": "id,parent_id", "id": f"in.({','.join(ids[i:i + 100])})", "parent_id": "not.is.null"})
        for i in range(0, len(ids), 100)))
    return {t["id"]: t["parent_id"] for rows in parts for t in rows if t.get("parent_id")}
