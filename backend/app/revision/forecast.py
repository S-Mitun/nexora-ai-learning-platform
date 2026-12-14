"""Exam-day memory forecast (21R, feature 5): what will the student still remember on the day of the exam?

For every reviewed card, FSRS gives the chance of remembering it at a later moment.
* Without more revision: that chance on the exam morning, from the card's memory state today.
* With the planned reviews: the card is reviewed on every day it falls due before the exam day. What the student will
  press is not known, so two paths are worked out: every review remembered (high), and the next one forgotten, the
  rest remembered (low). The chance of remembering the next review says how likely each path is.

The totals are ranges: with a chance p per card the number remembered is spread around the sum of the chances, and the
range holds it 8 times in 10 if those chances are right. Whether they are right is what the back-test shows.

Back-test: the chance saved before each past review was worked out from earlier reviews only, so it was a real
forecast. It is compared with what happened. Only reviews a day or more after the card's last one count, and nothing
is shown below MIN_REVIEWS of them.

Cards that were never reviewed have no memory state: they are counted, but no number is made up for them.
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from fsrs import Rating

from app.revision import srs

MIN_REVIEWS = 50
MIN_BAND = 10  # reviews a band of the back-test needs
BANDS = ((0.0, 0.7), (0.7, 0.8), (0.8, 0.9), (0.9, 1.01))
CLOSE = 0.05  # forecast and reality this near each other count as close
Z80 = 1.28
MAX_REVIEWS = 60  # per card and path: a safety stop, never reached with sane settings


def _walk(row: dict[str, Any], now: datetime, last_day: datetime, exam: datetime, sched: Any, first: Rating,
          ) -> tuple[float, int, float | None]:
    """(recall at the exam, planned reviews, recall at the first of them) along one path."""
    card, n, at_first = srs.to_card(row), 0, None
    while n < MAX_REVIEWS:
        due = max(card.due, now)
        if due >= last_day:
            break
        if n == 0:
            at_first = float(sched.get_card_retrievability(card, due))
        card, _ = sched.review_card(card, first if n == 0 else Rating.Good, review_datetime=due)
        n += 1
    return float(sched.get_card_retrievability(card, exam)), n, at_first


def card(row: dict[str, Any], now: datetime, last_day: datetime, exam: datetime, sched: Any) -> dict[str, Any]:
    """`last_day`: the first moment of the exam day (reviews are planned before it); `exam`: the exam itself."""
    without = float(sched.get_card_retrievability(srs.to_card(row), exam))
    high, reviews, at_first = _walk(row, now, last_day, exam, sched, Rating.Good)
    low = _walk(row, now, last_day, exam, sched, Rating.Again)[0] if reviews else high
    low, high = min(low, high), max(low, high)
    expected = high if at_first is None else at_first * high + (1 - at_first) * low
    return {"without": round(without, 4), "low": round(low, 4), "high": round(high, 4),
            "expected": round(expected, 4), "reviews": reviews}


def spread(chances: list[float]) -> dict[str, Any]:
    """How many of these cards will be remembered: the middle and an 8 in 10 range."""
    middle = sum(chances)
    width = Z80 * math.sqrt(sum(p * (1 - p) for p in chances))
    return {"middle": round(middle, 1), "low": max(0, math.floor(middle - width)),
            "high": min(len(chances), math.ceil(middle + width))}


def forecast(rows: list[dict[str, Any]], now: datetime, last_day: datetime, exam: datetime, sched: Any,
             ) -> dict[str, Any]:
    active = [r for r in rows if not r.get("suspended")]
    known = [r for r in active if r.get("last_review") and r.get("stability")]
    cards = [{"id": r["id"], "front": r.get("front") or "", "topic_id": r.get("topic_id"),
              "subject_id": r.get("subject_id"), **card(r, now, last_day, exam, sched)} for r in known]
    topics: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in cards:
        if c["topic_id"]:
            topics[c["topic_id"]].append(c)
    return {
        "cards": len(cards), "new_cards": len(active) - len(known),
        "without": spread([c["without"] for c in cards]) if cards else None,
        "with": spread([c["expected"] for c in cards]) if cards else None,
        "reviews": sum(c["reviews"] for c in cards),
        "topics": sorted(({"topic_id": t, "cards": len(v), "without": round(sum(c["without"] for c in v) / len(v), 3),
                           "with": round(sum(c["expected"] for c in v) / len(v), 3)} for t, v in topics.items()),
                         key=lambda t: t["without"])[:15],
        "weakest": sorted(cards, key=lambda c: c["without"])[:20],
    }


def back_test(reviews: list[dict[str, Any]]) -> dict[str, Any]:
    """Saved forecasts against what happened. `reviews` in any order."""
    last: dict[str, datetime] = {}
    pairs: list[tuple[float, float]] = []
    timed = sorted(((srs.parse(r["reviewed_at"]), r) for r in reviews), key=lambda t: (t[0], str(t[1].get("id"))))
    for at, r in timed:
        before = last.get(r["card_id"])
        last[r["card_id"]] = at
        if before is not None and at - before >= timedelta(days=1) and r.get("retrievability") is not None:
            pairs.append((float(r["retrievability"]), 1.0 if int(r["rating"]) > 1 else 0.0))
    if len(pairs) < MIN_REVIEWS:
        return {"status": "not_enough", "counted": len(pairs), "needed": MIN_REVIEWS}
    said = sum(p for p, _ in pairs) / len(pairs)
    was = sum(y for _, y in pairs) / len(pairs)
    bands = []
    for a, b in BANDS:
        mine = [(p, y) for p, y in pairs if a <= p < b]
        enough = len(mine) >= MIN_BAND
        bands.append({"from": a, "to": min(1.0, b), "reviews": len(mine),
                      "predicted": round(sum(p for p, _ in mine) / len(mine), 3) if enough else None,
                      "happened": round(sum(y for _, y in mine) / len(mine), 3) if enough else None})
    return {"status": "ready", "counted": len(pairs), "needed": MIN_REVIEWS, "predicted": round(said, 3),
            "happened": round(was, 3), "bands": bands,
            "verdict": "close" if abs(said - was) <= CLOSE else "too_hopeful" if said > was else "too_careful"}
