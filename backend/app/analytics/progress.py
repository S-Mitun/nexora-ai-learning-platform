"""Progress numbers (21R): pure functions from the student's rows to counts, shares, gaps and trends.

Rules kept everywhere:
* a share always travels with the number of answers (reviews, topics) it is based on;
* a share of fewer than MIN_SHARE answers is None ("not enough data yet"), never a guess or a zero;
* two periods are only called better or lower when the difference is larger than chance would make it.
"""

from __future__ import annotations

import math
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.mastery.topic import LEVELS, TopicMastery, is_blank
from app.revision import srs

PERIODS = {7: 1, 28: 7, 84: 7, 168: 14}  # days looked at: days per point of the trend line
MIN_SHARE = 5  # answers or reviews a share needs
MIN_COMPARE = 10  # ... in each of two periods that are compared
Z = 1.64  # 90 % sure that a difference is not chance
FADING = 0.7  # average recall below this: the topic is being forgotten
FADING_CARDS = 3


@dataclass(frozen=True)
class Period:
    """The last `days` days up to today (student's time zone), and the same number of days before that."""

    today: date
    days: int
    tz: ZoneInfo

    @property
    def start(self) -> date:
        return self.today - timedelta(days=self.days - 1)

    @property
    def before(self) -> date:
        return self.start - timedelta(days=self.days)

    @property
    def since(self) -> str:
        """The first moment of both periods, as a UTC timestamp for the database."""
        return datetime.combine(self.before, time(0), self.tz).astimezone(srs.UTC).isoformat()

    def day(self, stamp: Any) -> date:
        return srs.parse(stamp).astimezone(self.tz).date()  # type: ignore[union-attr]

    def which(self, stamp: Any) -> str | None:
        d = self.day(stamp)
        return "now" if self.start <= d <= self.today else "before" if self.before <= d < self.start else None

    def buckets(self, which: str) -> list[tuple[date, date]]:
        first, size = self.start if which == "now" else self.before, PERIODS[self.days]
        return [(first + timedelta(days=i), first + timedelta(days=i + size - 1)) for i in range(0, self.days, size)]


def share(good: float, n: int, needed: int = MIN_SHARE) -> float | None:
    return round(good / n, 3) if n >= needed else None


def compare(now: tuple[float, int], before: tuple[float, int]) -> str:
    """better | lower | same | unknown, from (how many right, how many in all) of two periods."""
    (a, n), (b, m) = now, before
    if n < MIN_COMPARE or m < MIN_COMPARE:
        return "unknown"
    pooled = (a + b) / (n + m)
    spread = math.sqrt(pooled * (1 - pooled) * (1 / n + 1 / m))
    gap = a / n - b / m
    return "same" if abs(gap) <= Z * spread or gap == 0 else "better" if gap > 0 else "lower"


def series(rows: Iterable[tuple[Any, float]], period: Period) -> dict[str, Any]:
    """Rows of (time, score 0 to 1) to: totals of both periods, how they compare, and the points of two lines."""
    totals = {"now": [0.0, 0], "before": [0.0, 0]}
    points: dict[str, dict[int, list[float]]] = {"now": defaultdict(list), "before": defaultdict(list)}
    for stamp, score in rows:
        which = period.which(stamp)
        if which is None:
            continue
        totals[which][0] += score
        totals[which][1] += 1
        first = period.start if which == "now" else period.before
        points[which][(period.day(stamp) - first).days // PERIODS[period.days]].append(score)
    out: dict[str, Any] = {}
    for which in ("now", "before"):
        good, n = totals[which]
        out[which] = {"count": n, "right": round(good, 1), "share": share(good, int(n))}
        out[f"points_{which}"] = [
            {"from": a.isoformat(), "to": b.isoformat(), "count": len(v := points[which].get(i, [])),
             "share": share(sum(v), len(v))} for i, (a, b) in enumerate(period.buckets(which))]
    out["change"] = compare((totals["now"][0], int(totals["now"][1])), (totals["before"][0], int(totals["before"][1])))
    return out


def practice(questions: list[dict[str, Any]], answers: list[dict[str, Any]], period: Period) -> dict[str, Any]:
    by_id = {q["id"]: q for q in questions}
    given = [a for a in answers if a.get("score") is not None and a.get("graded_at") and not is_blank(a["response"])]
    out = series(((a["graded_at"], float(a["score"])) for a in given), period)
    levels: dict[str, list[float]] = defaultdict(list)
    for a in given:
        if period.which(a["graded_at"]) == "now":
            levels[by_id[a["question_id"]].get("level") or "moderate"].append(float(a["score"]))
    out["by_level"] = [{"level": lv, "count": len(levels[lv]), "share": share(sum(levels[lv]), len(levels[lv]))}
                       for lv in LEVELS]
    return out


def revision(cards: list[dict[str, Any]], reviews: list[dict[str, Any]], period: Period) -> dict[str, Any]:
    """Remembered: of the reviews of cards that had already been learned, the share not answered with Again."""
    mine = {c["id"] for c in cards}
    done = [r for r in reviews if r["card_id"] in mine]
    out = series(((r["reviewed_at"], 1.0 if int(r["rating"]) > 1 else 0.0) for r in done
                  if int(r["state_before"]) == 2), period)
    counts = Counter(period.which(r["reviewed_at"]) for r in done)
    out["reviews"] = {"now": counts["now"], "before": counts["before"]}
    out["cards"] = len(cards)
    return out


def labs(rows: list[dict[str, Any]] | None, period: Period) -> dict[str, Any] | None:
    """None: the labs are not there yet."""
    if rows is None:
        return None
    checked = [r for r in rows if r.get("correct") is not None]
    out = series(((r["created_at"], 1.0 if r["correct"] else 0.0) for r in checked), period)
    counts = Counter((period.which(r["created_at"]), r["kind"]) for r in rows)
    out["done"] = {w: sum(n for (which, _), n in counts.items() if which == w) for w in ("now", "before")}
    out["by_kind"] = {k: counts[("now", k)] for k in ("experiment", "question", "code")}
    return out


def topic_rows(subject: dict[str, Any], mastery: dict[str, TopicMastery], links: list[dict[str, Any]],
               recalls: dict[str, list[float]], questions: list[dict[str, Any]], cards: list[dict[str, Any]],
               ) -> list[dict[str, Any]]:
    """Units with their topics. Subtopics are counted into their topic."""
    parent = {t["id"]: t.get("parent_id") or t["id"] for t in subject["topics"]}
    files: dict[str, set[str]] = defaultdict(set)
    waiting: dict[str, set[str]] = defaultdict(set)
    for x in links:
        if x["topic_id"] in parent:
            (files if x["status"] == "verified" else waiting)[parent[x["topic_id"]]].add(x["material_id"])
    asked = Counter(parent[q["topic_id"]] for q in questions if q.get("topic_id") in parent)
    made = Counter(parent[c["topic_id"]] for c in cards if c.get("topic_id") in parent)
    remembered: dict[str, list[float]] = defaultdict(list)
    for topic_id, values in recalls.items():
        if topic_id in parent:
            remembered[parent[topic_id]] += values
    subs = Counter(t["parent_id"] for t in subject["topics"] if t.get("parent_id"))

    def one(t: dict[str, Any]) -> dict[str, Any]:
        m, r = mastery.get(t["id"]), remembered.get(t["id"]) or []
        return {"id": t["id"], "title": t["title"], "status": t["status"], "subtopics": subs[t["id"]],
                "mastery": m.public() if m else None, "files": len(files[t["id"]]),
                "files_waiting": len(waiting[t["id"]] - files[t["id"]]), "questions": asked[t["id"]],
                "cards": made[t["id"]], "recall": round(sum(r) / len(r), 3) if len(r) >= FADING_CARDS else None,
                "reviewed_cards": len(r)}

    tops = [t for t in subject["topics"] if not t.get("parent_id")]
    return [{"id": u["id"], "number": u.get("number"), "title": u["title"],
             "topics": [one(t) for t in tops if t["unit_id"] == u["id"]]} for u in subject["units"]]


def totals(units: list[dict[str, Any]]) -> dict[str, Any]:
    topics = [t for u in units for t in u["topics"]]
    words = Counter((t["mastery"] or {"word": "none"})["word"] for t in topics)
    return {"topics": len(topics), "completed": sum(t["status"] == "completed" for t in topics),
            "in_progress": sum(t["status"] == "in_progress" for t in topics),
            "with_files": sum(t["files"] > 0 for t in topics),
            "practised": sum(t["mastery"] is not None for t in topics),
            "mastery": {w: words[w] for w in ("none", "few", "not_yet", "getting_there", "confident", "mastered")},
            "answers": sum((t["mastery"] or {"answers": 0})["answers"] for t in topics)}


def gaps(units: list[dict[str, Any]], subject: dict[str, Any], limit: int = 12) -> list[dict[str, Any]]:
    """Topics that need attention, the most certain first, each with the reason and its numbers.

    wrong_mark  marked done, but the answers say not yet
    weak        the answers say not yet
    fading      enough cards, and most are being forgotten
    untested    marked done without enough answers to know
    """
    order = {"wrong_mark": 0, "weak": 1, "fading": 2, "untested": 3}
    out = []
    for u in units:
        for t in u["topics"]:
            m = t["mastery"]
            word = m["word"] if m else "few"
            if word == "not_yet":
                kind = "wrong_mark" if t["status"] == "completed" else "weak"
            elif t["recall"] is not None and t["recall"] < FADING:
                kind = "fading"
            elif word == "few" and t["status"] == "completed":
                kind = "untested"
            else:
                continue
            out.append({"kind": kind, "topic_id": t["id"], "title": t["title"], "subject_id": subject["id"],
                        "subject": subject["name"], "answers": m["answers"] if m else 0,
                        "right": m["right"] if m else 0, "recall": t["recall"], "cards": t["reviewed_cards"],
                        "level": (m or {}).get("next_level") or "easy"})
    out.sort(key=lambda g: (order[g["kind"]], -g["answers"], g["recall"] if g["recall"] is not None else 1))
    return out[:limit]
