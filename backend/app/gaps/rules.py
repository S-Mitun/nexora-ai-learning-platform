"""Why is this topic weak? One reason per topic, from counted facts only. No AI is asked and no number is made up.

A topic gets the first reason that fits:

    wrong          the student's own answers show a mistake: they were sure and wrong, a lab named the mistake, or there
                   are enough answers and the mastery (21R) is low
    needs_help     right with help, wrong alone
    checking       right after a mistake, but too early to call it fixed: to be confirmed from `check_from` on
    fading         revision cards of the topic are due
    not_practised  files exist, no answer yet
    no_notes       no file covers the topic, no answer yet
    few            one or two answers: too few to judge
    going          enough answers, no low mastery, not confident yet
    fixed          after a mistake, a different question was solved alone at least FIX_DAYS later
    solid          confident or mastered by the one mastery word of the app

**Alone** means: no help was used inside Nexora (no page shown, no worked solution). Help from outside cannot be seen.

**Fixed means fixed later.** A right answer minutes after reading the solution proves little. And one lucky pick among
four options proves little: each right answer counts for 1 minus the chance of a blind hit, and PROOF is needed, which
is one worked answer or two right picks. The question has to be a different one than the one answered wrongly, and from
another test: the answers of one test are given before any of them is corrected.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

MIN_ANSWERS = 3  # the same minimum as the mastery words (app/mastery/topic.py)
FIX_DAYS = 2
PROOF = 0.9
SURE = 3  # "How sure are you?": 1 guessed, 2 fairly sure, 3 sure
HELP_MIN, HELP_GOOD, ALONE_LOW = 2, 0.7, 0.5

REASONS = ("wrong", "needs_help", "checking", "fading", "not_practised", "few", "no_notes", "going", "fixed", "solid")
NEXT = {"wrong": "run_mistake", "needs_help": "alone", "checking": "check_again", "fading": "cards",
        "not_practised": "try_first", "few": "one_more", "no_notes": "add_notes", "going": "practise", "fixed": "none",
        "solid": "none"}


@dataclass(frozen=True)
class Try:
    """One counted answer: a practice question, or a lab question the server checked."""

    at: datetime
    right: bool
    alone: bool
    question: str
    sure: int | None = None
    chance: float = 0.0  # chance of a blind hit
    mistake: str | None = None  # the named mistake of a lab
    test: str | None = None  # the practice test it belongs to


@dataclass(frozen=True)
class Topic:
    files: int
    cards_due: int
    tries: list[Try]
    word: str = "few"  # few | not_yet | getting_there | confident | mastered (21R), from the answers given alone


@dataclass(frozen=True)
class Gap:
    reason: str
    facts: dict[str, Any] = field(default_factory=dict)
    alone: dict[str, int] = field(default_factory=dict)
    helped: dict[str, int] = field(default_factory=dict)
    check_from: datetime | None = None

    @property
    def next(self) -> str:
        return NEXT[self.reason]


def _count(tries: list[Try]) -> dict[str, int]:
    return {"answers": len(tries), "right": sum(t.right for t in tries)}


def _share(c: dict[str, int]) -> float:
    return c["right"] / c["answers"] if c["answers"] else 0.0


def proven(tries: list[Try]) -> bool:
    return sum(1 - t.chance for t in tries) >= PROOF


def judge(topic: Topic, now: datetime) -> Gap:
    tries = sorted(topic.tries, key=lambda t: t.at)
    by_self = [t for t in tries if t.alone]
    alone, helped = _count(by_self), _count([t for t in tries if not t.alone])
    last_wrong = next((t for t in reversed(by_self) if not t.right), None)

    def gap(reason: str, check_from: datetime | None = None, **facts: Any) -> Gap:
        return Gap(reason, {k: v for k, v in facts.items() if v is not None}, alone, helped, check_from)

    if last_wrong is not None:
        after = [t for t in by_self if t.right and t.at > last_wrong.at and t.question != last_wrong.question
                 and (t.test is None or t.test != last_wrong.test)]
        from_then = last_wrong.at + timedelta(days=FIX_DAYS)
        if proven([t for t in after if t.at >= from_then]):
            return gap("fading", cards=topic.cards_due) if topic.cards_due else gap("fixed", **alone)
        if proven(after):
            return gap("checking", from_then, **alone)
        since_right = [t for t in by_self if not t.right and not any(
            a.right and a.at > t.at and (a.test is None or a.test != t.test) for a in by_self)]
        sure_wrong = sum(1 for t in since_right if t.sure == SURE)
        if sure_wrong or last_wrong.mistake:
            return gap("wrong", **alone, sure_wrong=sure_wrong or None, mistake=last_wrong.mistake)
        if (helped["answers"] >= HELP_MIN and _share(helped) >= HELP_GOOD
                and alone["answers"] >= HELP_MIN and _share(alone) < ALONE_LOW):
            return gap("needs_help", **alone)
        if alone["answers"] >= MIN_ANSWERS and (topic.word == "not_yet" or len(since_right) >= 2):
            return gap("wrong", **alone)
    if topic.cards_due:
        return gap("fading", cards=topic.cards_due)
    if not tries:
        return gap("not_practised", files=topic.files) if topic.files else gap("no_notes")
    if alone["answers"] < MIN_ANSWERS:
        return gap("few", **alone, needed=MIN_ANSWERS - alone["answers"])
    return gap("solid" if topic.word in ("confident", "mastered") else "going", **alone)


def order(gap: Gap) -> tuple[int, int]:
    """Most urgent first. Within "wrong": sure but wrong, then a named mistake, then the rest."""
    urgent = 0 if gap.facts.get("sure_wrong") else 1 if gap.facts.get("mistake") else 2
    return REASONS.index(gap.reason), urgent
