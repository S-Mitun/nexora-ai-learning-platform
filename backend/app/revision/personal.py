"""A student's own FSRS settings (U5): fitted from their reviews, kept only when they really predict better.

FSRS has 21 numbers that describe how memory fades. The defaults come from millions of reviews of other people; with
enough of their own reviews a student gets numbers fitted to them (py-fsrs `Optimizer`, the official method).

How it is judged, so that "better" means something:
1. Only *spaced* reviews count: the card's earlier review was at least a day before. Same-day repeats say nothing
   about forgetting.
2. The reviews are split by time. The newest fifth is held out and never used for fitting.
3. Both settings replay the same history and give, before each held-out review, the chance that the card is
   remembered. The log-loss compares those chances with what happened (lower is better).
4. The personal settings are kept only when their held-out log-loss is lower. Otherwise the defaults stay, and the
   page says so.

The optimizer needs 512 spaced reviews to learn from, so 640 are needed in all. Until then: "not enough reviews yet".
"""

from __future__ import annotations

import logging
import math
from typing import Any

from fsrs import Card, Rating, ReviewLog, Scheduler
from fsrs.scheduler import DEFAULT_PARAMETERS

from app.revision import srs

logger = logging.getLogger("nexora.revision.personal")

TRAIN_MIN = 512  # the optimizer's batch: with fewer it returns the defaults
HELD_OUT = 0.2
NEEDED = 640  # 512 to learn from + 128 (a fifth) to judge with
EPS = 1e-4
Review = tuple[int, Any, int]  # card number, time, rating


def _ordered(rows: list[dict[str, Any]]) -> list[Review]:
    """Reviews in time order, cards numbered by first appearance (the optimizer wants whole numbers)."""
    timed = sorted(((srs.parse(r["reviewed_at"]), str(r["card_id"]), int(r["rating"])) for r in rows),
                   key=lambda r: (r[0], r[1]))
    numbers: dict[str, int] = {}
    return [(numbers.setdefault(card, len(numbers) + 1), at, rating) for at, card, rating in timed]


def spaced_times(reviews: list[Review]) -> list[Any]:
    """Times of the reviews that count (the card's earlier review was a day or more before), in order."""
    last: dict[int, Any] = {}
    out = []
    for card, at, _ in reviews:
        if card in last and (at - last[card]).days > 0:
            out.append(at)
        last[card] = at
    return out


def log_loss(parameters: Any, reviews: list[Review], start: Any) -> tuple[float, int]:
    """Replay the whole history with these settings; judge only spaced reviews from `start` on. → (loss, how many)."""
    sched = Scheduler(parameters=tuple(parameters), enable_fuzzing=False)
    cards: dict[int, Card] = {}
    total, n = 0.0, 0
    for number, at, rating in reviews:
        card = cards.get(number) or Card(card_id=number, due=at)
        if card.last_review is not None and (at - card.last_review).days > 0 and at >= start:
            chance = min(1 - EPS, max(EPS, float(sched.get_card_retrievability(card, at))))
            total -= math.log(chance if rating > 1 else 1 - chance)
            n += 1
        cards[number], _ = sched.review_card(card, Rating(rating), review_datetime=at)
    return (total / n if n else 0.0), n


def optimise(train: list[Review]) -> list[float]:
    from fsrs import Optimizer  # loads torch: only when a fit is really made

    logs = [ReviewLog(card_id=card, rating=Rating(rating), review_datetime=at, review_duration=None)
            for card, at, rating in train]
    return [float(p) for p in Optimizer(logs).compute_optimal_parameters() or DEFAULT_PARAMETERS]


def fit(rows: list[dict[str, Any]], optimiser: Any = optimise) -> dict[str, Any]:
    """→ {status: not_enough | fitted, counted, needed, ...}; `kept` says whether the personal settings won."""
    reviews = _ordered(rows)
    times = spaced_times(reviews)
    counted = len(times)
    if counted < NEEDED:
        return {"status": "not_enough", "counted": counted, "needed": NEEDED}
    start = times[max(TRAIN_MIN, int(counted * (1 - HELD_OUT)))]
    train = [r for r in reviews if r[1] < start]
    parameters = optimiser(train)
    default, held_out = log_loss(DEFAULT_PARAMETERS, reviews, start)
    personal, _ = log_loss(parameters, reviews, start)
    default, personal = round(default, 5), round(personal, 5)  # a difference in the 6th decimal is no improvement
    logger.info("revision fit: %d spaced reviews, %d held out, log-loss %.5f default, %.5f personal", counted,
                held_out, default, personal)
    return {"status": "fitted", "counted": counted, "needed": NEEDED, "held_out": held_out,
            "loss_default": default, "loss_personal": personal, "kept": personal < default,
            "parameters": parameters if personal < default else None}


async def load_reviews(db: Any) -> list[dict[str, Any]]:
    return await db.select_all("revision_reviews", {"select": "id,card_id,rating,reviewed_at",
                                                    "order": "reviewed_at.asc,id.asc"})


async def save(db: Any, result: dict[str, Any]) -> None:
    """The student's on/off choice is not touched."""
    await db.insert("revision_personal", {
        "parameters": result["parameters"], "kept": result["kept"], "reviews": result["counted"],
        "held_out": result["held_out"], "loss_default": result["loss_default"],
        "loss_personal": result["loss_personal"], "fitted_at": srs.datetime.now(srs.UTC).isoformat()},
        upsert=True, on_conflict="user_id")


async def row(db: Any) -> dict[str, Any] | None:
    """The last fit, or None. A problem here means the defaults are used, never a broken Revision page."""
    try:
        return await db.select_one("revision_personal", {
            "select": "parameters,kept,enabled,reviews,held_out,loss_default,loss_personal,fitted_at"})
    except Exception as exc:  # noqa: BLE001
        logger.info("personal revision settings not read: %s", exc)
        return None


def in_use(saved: dict[str, Any] | None) -> list[float] | None:
    """The personal numbers when they won and the student has them switched on; None means the defaults."""
    if not saved or not saved.get("kept") or saved.get("enabled") is False or not saved.get("parameters"):
        return None
    return [float(p) for p in saved["parameters"]]
