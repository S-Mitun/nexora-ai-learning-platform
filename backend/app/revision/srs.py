"""Spaced repetition with FSRS (py-fsrs, MIT): when each card should come back.

FSRS keeps two numbers per card: *stability* (how many days until the chance of remembering drops to the target, 90 %
by default) and *difficulty* (1-10). Every review — Again, Hard, Good or Easy — updates them and sets the next due
date. New cards go through two short learning steps (1 min, 10 min) before they leave for days or weeks; a forgotten
card ("Again" on a card in review) is a *lapse* and comes back after 10 minutes.

Fuzzing (a small random shift of long intervals) is off, so the gap shown on each button before the student presses
it is exactly the gap that is saved.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from fsrs import Card, Rating, Scheduler, State

logger = logging.getLogger("nexora.revision.srs")
RATINGS = {"again": Rating.Again, "hard": Rating.Hard, "good": Rating.Good, "easy": Rating.Easy}
DEFAULT_RETENTION = 0.9
MATURE_DAYS = 21  # a card whose stability reaches three weeks is "well learned"
DIFFICULT = 7.0   # FSRS difficulty from which a card counts as a difficult concept
DIFFICULT_LAPSES = 2


def scheduler(retention: float = DEFAULT_RETENTION, parameters: Any = None) -> Scheduler:
    """`parameters`: the student's own 21 FSRS numbers (revision/personal.py); without them the defaults are used,
    also when they are not valid (FSRS checks their range)."""
    target = min(0.97, max(0.75, float(retention)))
    if parameters is not None:
        try:
            return Scheduler(parameters=tuple(parameters), desired_retention=target, enable_fuzzing=False)
        except (ValueError, TypeError):
            logger.warning("personal revision settings are not valid; using the defaults")
    return Scheduler(desired_retention=target, enable_fuzzing=False)


def parse(ts: Any) -> datetime | None:
    if not ts:
        return None
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=UTC)
    return datetime.fromisoformat(str(ts).replace("Z", "+00:00"))


def to_card(row: dict[str, Any]) -> Card:
    """A revision_cards row → an FSRS card."""
    state = State(int(row.get("state") or 1))
    step = row.get("step")
    return Card(card_id=1, state=state, step=(0 if step is None and state != State.Review else step),
                stability=row.get("stability"), difficulty=row.get("difficulty"),
                due=parse(row.get("due")) or datetime.now(UTC), last_review=parse(row.get("last_review")))


def retrievability(row: dict[str, Any], now: datetime, sched: Scheduler | None = None) -> float | None:
    """Chance (0-1) that the student remembers the card right now; None for a card never reviewed."""
    if not row.get("last_review") or not row.get("stability"):
        return None
    return round(float((sched or scheduler()).get_card_retrievability(to_card(row), now)), 4)


def preview(row: dict[str, Any], now: datetime, sched: Scheduler | None = None) -> dict[str, int]:
    """Seconds until the card would come back for each button — shown on the buttons before pressing."""
    sched = sched or scheduler()
    card = to_card(row)
    out = {}
    for name, rating in RATINGS.items():
        after, _ = sched.review_card(card, rating, review_datetime=now)
        out[name] = max(0, int((after.due - now).total_seconds()))
    return out


def review(row: dict[str, Any], rating: str, now: datetime, sched: Scheduler | None = None,
           duration_ms: int | None = None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Apply one review → (card values to save, review row to insert)."""
    sched = sched or scheduler()
    card = to_card(row)
    before = card.state
    recall = retrievability(row, now, sched)
    after, _ = sched.review_card(card, RATINGS[rating], review_datetime=now)
    lapse = before == State.Review and rating == "again"
    interval = max(0, int((after.due - now).total_seconds()))
    values = {
        "state": int(after.state), "step": after.step, "stability": round(float(after.stability), 4),
        "difficulty": round(min(10.0, max(1.0, float(after.difficulty))), 4), "due": after.due.isoformat(),
        "last_review": now.isoformat(), "reps": int(row.get("reps") or 0) + 1,
        "lapses": int(row.get("lapses") or 0) + (1 if lapse else 0),
    }
    log = {
        "card_id": row["id"], "rating": int(RATINGS[rating]), "state_before": int(before),
        "state_after": int(after.state), "retrievability": recall, "stability": values["stability"],
        "difficulty": values["difficulty"], "interval_s": interval, "duration_ms": duration_ms,
        "reviewed_at": now.isoformat(),
    }
    return values, log


def is_difficult(row: dict[str, Any]) -> bool:
    return int(row.get("lapses") or 0) >= DIFFICULT_LAPSES or float(row.get("difficulty") or 0) >= DIFFICULT


def stage(row: dict[str, Any]) -> str:
    """new / learning / review / relearning — in the student's words on the page."""
    if not int(row.get("reps") or 0):
        return "new"
    return {1: "learning", 2: "review", 3: "relearning"}.get(int(row.get("state") or 1), "learning")
