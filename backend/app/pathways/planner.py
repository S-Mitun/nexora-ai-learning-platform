"""Exam countdown planner with prerequisite rescue (22R, feature 8): pure, deterministic Python. The same input always
gives the same plan; nothing is guessed by an AI.

In: the topics of a syllabus in order (with status, what must be learned first and what practice says), the exam date,
minutes a day, days off, and what was already ticked. Out: tasks for each day, plus an honest summary.

Rules
1. Order: syllabus order, but a topic never comes before the topics it needs. A needed topic outside the chosen units,
   or one that is marked done while practice shows it is weak, is pulled in first. That is the rescue.
2. Time: every topic takes `topic_minutes` (a started one half of it). The student sets this number; it is not
   measured, and the app says so.
3. Revision: after a topic is finished it comes back 1, 3, 7 and 14 days later for a short revision, while there are
   days left. A late revision moves the ones after it, so the gaps stay. Revision takes at most half of a day as long as
   there is something new to study. Topics finished before this plan are revised once, weak ones first, in free time.
4. Up to an hour of the last day is kept for going over everything, when there are at least three days.
5. Not enough time: topics are left out from the end of the syllabus, never one that another planned topic needs. Each
   one is named in the summary with the minutes it would take.
6. After missed days the plan is worked out again from today: ticked work stays and counts, the rest moves.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

REVISE_GAPS = (1, 3, 7, 14)  # days after a topic was finished
REVISE_MINUTES = 15
RESCUE_MINUTES = 20  # a short repair of something done but weak
MIN_CHUNK = 15  # a topic is not started for less than this
FINAL_DAYS = 3  # with fewer study days than this no day is kept for the last look


@dataclass(frozen=True)
class PlanTopic:
    id: str
    title: str
    status: str = "not_started"
    needs: tuple[str, ...] = ()
    weak: bool = False  # practice says so, with enough answers
    wanted: bool = True  # inside the units chosen for this exam


@dataclass(frozen=True)
class Done:
    """What was already ticked in this plan for one topic."""
    minutes: int = 0  # studied so far (a topic split over days)
    finished_on: date | None = None
    revisions: int = 0
    last_on: date | None = None  # the last tick of this topic


@dataclass
class Request:
    topics: list[PlanTopic]  # in syllabus order
    today: date
    exam: date
    daily_minutes: int
    topic_minutes: int = 60
    days_off: frozenset[int] = frozenset()  # 0 = Monday
    off_dates: frozenset[date] = frozenset()
    done: dict[str, Done] = field(default_factory=dict)
    used_today: int = 0  # minutes already ticked today


def study_days(r: Request) -> list[date]:
    """Days that can be used: from today to the day before the exam, without the days off."""
    out, day = [], r.today
    while day < r.exam:
        if day.weekday() not in r.days_off and day not in r.off_dates:
            out.append(day)
        day += timedelta(days=1)
    return out


def _finished(t: PlanTopic, r: Request) -> bool:
    d = r.done.get(t.id)
    return t.status == "completed" or (d is not None and d.finished_on is not None)


def study_order(r: Request) -> tuple[list[PlanTopic], dict[str, str]]:
    """(what is to be studied, in an order that respects the prerequisites; topic → the topic it was pulled in for)."""
    by_id = {t.id: t for t in r.topics}
    out: list[PlanTopic] = []
    rescued: dict[str, str] = {}
    state: dict[str, int] = {}  # 1 being placed, 2 placed

    def place(t: PlanTopic, asked_by: PlanTopic | None) -> None:
        if state.get(t.id):  # placed, or a circle (the caller removes circles; this is only a guard)
            return
        state[t.id] = 1
        for need in t.needs:
            n = by_id.get(need)
            if n is not None and (not _finished(n, r) or (n.weak and n.id not in r.done)):
                place(n, t)
        state[t.id] = 2
        if asked_by is not None and (not t.wanted or _finished(t, r)):
            rescued[t.id] = asked_by.id
        out.append(t)

    for t in r.topics:
        if t.wanted and not _finished(t, r):
            place(t, None)
    return out, rescued


def _minutes(t: PlanTopic, r: Request) -> int:
    if _finished(t, r):
        return RESCUE_MINUTES
    studied = r.done[t.id].minutes if t.id in r.done else 0
    half = t.status == "in_progress" and not studied  # started before this plan
    return max(MIN_CHUNK, (max(MIN_CHUNK, r.topic_minutes // 2) if half else r.topic_minutes) - studied)


def _drop_one(chosen: list[PlanTopic], r: Request) -> PlanTopic | None:
    """The topic to leave out next: the last one nothing else in the plan needs; a started one only at the end."""
    needed = {n for t in chosen for n in t.needs}
    free = [t for t in chosen if t.id not in needed] or chosen
    later = [t for t in free if t.status != "in_progress" and t.id not in r.done] or free
    return later[-1] if later else None


def _fill(chosen: list[PlanTopic], rescued: dict[str, str], r: Request, days: list[date],
          final: int) -> tuple[list[dict[str, Any]], list[str], dict[str, int]]:
    """Put the chosen topics and their revisions into the days → (tasks, topics that did not fit, counts)."""
    titles = {t.id: t.title for t in r.topics}
    rank = {t.id: i for i, t in enumerate(r.topics)}
    queue = [[t, _minutes(t, r)] for t in chosen]
    busy = {t.id for t in chosen}
    refresh = sorted((t for t in r.topics if t.wanted and t.status == "completed" and t.id not in r.done
                      and t.id not in busy), key=lambda t: (not t.weak, rank[t.id]))
    revisions: list[tuple[date, int, str, date]] = []  # due, how many-th, topic, last seen
    tasks: list[dict[str, Any]] = []
    asked = placed = 0

    def next_revision(topic_id: str, n: int, seen: date) -> None:
        """Queue the n-th revision of a topic last seen on `seen`, keeping the gap to the one before."""
        if n > len(REVISE_GAPS):
            return
        due = seen + timedelta(days=REVISE_GAPS[n - 1] - (REVISE_GAPS[n - 2] if n > 1 else 0))
        if due < r.exam:
            revisions.append((max(due, r.today), n, topic_id, seen))

    def count_gaps(start: date, already: int) -> int:
        shift = REVISE_GAPS[already - 1] if already else 0
        return sum(1 for gap in REVISE_GAPS[already:] if start + timedelta(days=gap - shift) < r.exam)

    for topic_id, d in r.done.items():
        if d.finished_on is not None and topic_id in titles:
            seen = d.last_on or d.finished_on
            next_revision(topic_id, d.revisions + 1, seen)
            asked += count_gaps(seen, d.revisions)

    for index, day in enumerate(days):
        left = r.daily_minutes - (min(r.daily_minutes, r.used_today) if day == r.today else 0)
        here: list[dict[str, Any]] = []

        def put(kind: str, topic_id: str | None, minutes: int, reason: dict[str, Any], on: date = day,
                into: list[dict[str, Any]] = here) -> None:
            into.append({"day": on.isoformat(), "position": len(into), "kind": kind, "topic_id": topic_id,
                         "title": titles.get(topic_id or ""), "minutes": minutes, "part": 1, "parts": 1,
                         "reason": reason})

        if final and day == days[-1] and left >= MIN_CHUNK:
            put("final", None, min(left, final), {"key": "final"})
            left -= min(left, final)
        limit = left // 2 if queue else left
        for item in sorted(revisions, key=lambda x: (x[0], x[1], rank[x[2]])):
            due, n, topic_id, seen = item
            if due > day or min(limit, left) < REVISE_MINUTES:
                continue
            revisions.remove(item)
            put("revise", topic_id, REVISE_MINUTES, {"key": "spaced", "n": n, "days": (day - seen).days})
            next_revision(topic_id, n + 1, day)
            placed += 1
            limit -= REVISE_MINUTES
            left -= REVISE_MINUTES
        while queue:
            t, need = queue[0]
            if left < min(MIN_CHUNK, need):
                break
            chunk = min(left, need)
            if 0 < need - chunk < MIN_CHUNK and need >= 2 * MIN_CHUNK:
                chunk = need - MIN_CHUNK  # no crumbs: what is left must be worth sitting down for
            rest = need - chunk if need - chunk > 5 else 0
            if t.id in rescued:
                put("rescue", t.id, chunk, {"key": "rescue_weak" if _finished(t, r) else "rescue",
                                            "topic": titles[rescued[t.id]]})
            else:
                put("study", t.id, chunk, {"key": "continue" if t.status == "in_progress" else "order"})
            left -= chunk
            queue[0][1] = rest
            if rest == 0:
                queue.pop(0)
                next_revision(t.id, 1, day)
                asked += count_gaps(day, 0)
        if refresh and not queue:
            for _ in range(-(-len(refresh) // (len(days) - index))):
                if left < REVISE_MINUTES:
                    break
                t = refresh.pop(0)
                put("revise", t.id, REVISE_MINUTES, {"key": "refresh_weak" if t.weak else "refresh"})
                left -= REVISE_MINUTES
        tasks += here
    not_fit = list(dict.fromkeys(t.id for t, _ in queue))
    parts: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for task in tasks:
        if task["kind"] in ("study", "rescue"):
            parts[task["topic_id"]].append(task)
    for same in parts.values():
        for i, task in enumerate(same, start=1):
            task["part"], task["parts"] = i, len(same)
    return tasks, not_fit, {"revisions": placed, "revisions_skipped": max(0, asked - placed),
                            "refresh_skipped": len(refresh)}


def make_plan(r: Request) -> dict[str, Any]:
    """{tasks, summary}. The summary says whether the time is enough, and names everything that was left out."""
    days = study_days(r)
    chosen, rescued = study_order(r)
    asked = {t.id: _minutes(t, r) for t in chosen}
    needed = sum(asked.values()) + REVISE_MINUTES * len(chosen)  # each topic with at least its first revision
    final = min(r.daily_minutes, 60) if len(days) >= FINAL_DAYS else 0
    capacity = len(days) * r.daily_minutes - min(r.daily_minutes, r.used_today) * (bool(days) and days[0] == r.today)
    left_out: list[PlanTopic] = []
    if not days:
        left_out, chosen = chosen, []
    while True:
        tasks, not_fit, counts = _fill(chosen, rescued, r, days, final)
        if not not_fit:
            break
        drop = _drop_one(chosen, r)
        if drop is None:
            break
        chosen = [t for t in chosen if t.id != drop.id]
        left_out.append(drop)
        # a topic pulled in only for one that is now left out is not needed any more
        while gone := [t for t in chosen if t.id in rescued and t.id not in {n for x in chosen for n in x.needs}]:
            chosen = [t for t in chosen if t not in gone]
    place = {t.id: i for i, t in enumerate(r.topics)}
    titles = {t.id: t.title for t in r.topics}
    left_out.sort(key=lambda t: place[t.id])
    missing = sum(asked[t.id] for t in left_out)
    summary = {
        "enough": not left_out, "days": len(days), "minutes_available": capacity, "minutes_needed": needed,
        "topics_planned": sum(1 for t in chosen if t.id not in rescued), "final_review": final > 0,
        "already_done": sum(1 for t in r.topics if t.wanted and _finished(t, r)), **counts,
        "rescued": [{"topic_id": t.id, "title": t.title, "for": titles[rescued[t.id]], "weak": _finished(t, r)}
                    for t in chosen if t.id in rescued],
        "left_out": [{"topic_id": t.id, "title": t.title, "minutes": asked[t.id]} for t in left_out],
        # minutes a day that would cover what is left out, spread over the same days
        "extra_daily": -(-missing // len(days)) if left_out and days else 0,
    }
    return {"tasks": tasks, "summary": summary}


def already_done(tasks: list[dict[str, Any]], today: date) -> tuple[dict[str, Done], int, int]:
    """What the ticked tasks of a plan amount to → (per topic, minutes ticked today, tasks missed before today).
    `done_on` is the day a task was ticked, in the student's own time zone (None: not ticked)."""
    minutes: dict[str, int] = defaultdict(int)
    studied: dict[str, date] = {}
    last: dict[str, date] = {}
    open_study: set[str] = set()
    revisions: dict[str, int] = defaultdict(int)
    used_today = missed = 0
    for t in tasks:
        topic_id, study = t.get("topic_id"), t["kind"] in ("study", "rescue")
        ticked: date | None = t.get("done_on")
        if ticked is None:
            if date.fromisoformat(str(t["day"])) < today:
                missed += 1
            if study and topic_id:
                open_study.add(topic_id)
            continue
        if ticked == today:
            used_today += int(t["minutes"])
        if not topic_id:
            continue
        last[topic_id] = max(last.get(topic_id, ticked), ticked)
        if study:
            minutes[topic_id] += int(t["minutes"])
            studied[topic_id] = max(studied.get(topic_id, ticked), ticked)
        else:
            revisions[topic_id] += 1
    done = {i: Done(minutes=minutes.get(i, 0), finished_on=None if i in open_study else studied.get(i),
                    revisions=min(len(REVISE_GAPS), revisions.get(i, 0)), last_on=last[i]) for i in last}
    return done, used_today, missed
