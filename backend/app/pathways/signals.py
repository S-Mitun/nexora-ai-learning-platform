"""Reads the real signals of a course from the database and hands them to the engine (22R)."""

from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.maps import graph as g
from app.maps import repo as maps_repo
from app.pathways import repo
from app.pathways.engine import NEW_FILE_DAYS, Cards, NewFile, PlanToday, Signals, Topic
from app.pathways.mastery import read_mastery
from app.practice import sections
from app.revision import repo as revision_repo
from app.revision import srs

logger = logging.getLogger("nexora.pathways.signals")


async def zone(db: Any) -> ZoneInfo:
    """The student's time zone (kept with the revision settings since 16R; India when none is set)."""
    try:
        return ZoneInfo((await revision_repo.settings(db)).get("timezone") or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("Asia/Kolkata")


def local_day(value: Any, tz: ZoneInfo) -> date | None:
    when = srs.parse(value)
    return when.astimezone(tz).date() if when else None


def needed_by(tree: list[dict[str, Any]], stored: list[dict[str, Any]]) -> dict[str, list[str]]:
    """topic → the topics to learn first, over every subject of the course. Only links the student confirmed or that
    rest on more than plain syllabus order (medium or high confidence), without circles."""
    out: dict[str, list[str]] = defaultdict(list)
    for subject in tree:
        ordered = g.sequence(subject["units"], subject["topics"])
        here = {t["id"] for t in ordered}
        mine = [s for s in stored if s["topic_id"] in here and s["needs_topic_id"] in here]
        for e in g.usable(g.merge_prerequisites(mine, g.order_prerequisites(ordered))):
            out[e["topic_id"]].append(e["needs_topic_id"])
    return out


def course_topics(tree: list[dict[str, Any]], needs: dict[str, list[str]]) -> dict[str, Topic]:
    out: dict[str, Topic] = {}
    for subject in tree:
        ordered = g.sequence(subject["units"], subject["topics"])
        for i, t in enumerate(ordered):
            out[t["id"]] = Topic(id=t["id"], title=t["title"], subject_id=subject["id"], subject=subject["name"],
                                 place=i, total=len(ordered), status=t["status"], needs=tuple(needs.get(t["id"], [])))
    return out


async def _files(db: Any, context_id: str, now: datetime) -> list[NewFile]:
    since = (now - timedelta(days=NEW_FILE_DAYS)).isoformat()
    rows = await db.select("materials", {
        "select": "id,title,subject_id,created_at", "context_id": f"eq.{context_id}", "deleted_at": "is.null",
        "relevance_status": "neq.quarantined", "created_at": f"gte.{since}", "order": "created_at.desc", "limit": "60"})
    if not rows:
        return []
    ids = f"in.({','.join(sorted(r['id'] for r in rows))})"
    links, opened = await asyncio.gather(
        db.select("material_topic_mappings", {"select": "material_id,topic_id,location_from,status", "material_id": ids,
                                              "status": "neq.rejected", "order": "confidence.desc.nullslast"}),
        db.select("learning_events", {"select": "id,entity_id", "context_id": f"eq.{context_id}",
                                      "event_type": "eq.material.opened", "entity_id": ids}))
    seen = {e["entity_id"] for e in opened}
    out = []
    for r in rows:
        link = next((x for x in sorted((x for x in links if x["material_id"] == r["id"]),
                                       key=lambda x: x["status"] != "verified")), None)
        created = srs.parse(r["created_at"]) or now
        out.append(NewFile(id=r["id"], title=r["title"], days_old=max(0, (now - created).days),
                           subject_id=r.get("subject_id"), topic_id=link["topic_id"] if link else None,
                           page=link.get("location_from") if link else None, opened=r["id"] in seen))
    return out


async def _cards(db: Any, context_id: str, now: datetime) -> dict[str | None, Cards]:
    # Pathways count Section 1 work only: cards made from the student's files or written by them are left out
    rows = await sections.filtered(lambda p: db.select_all("revision_cards", p, cap=20_000), {
        "select": "id,subject_id,due,reps,lapses,difficulty,state", "context_id": f"eq.{context_id}",
        "suspended": "is.false", "reps": "gte.1"}, 1, "revision_cards")
    due: dict[str | None, int] = defaultdict(int)
    hard: dict[str | None, int] = defaultdict(int)
    for c in rows:
        when = srs.parse(c["due"])
        if when is not None and when <= now:
            due[c.get("subject_id")] += 1
        if srs.is_difficult(c):
            hard[c.get("subject_id")] += 1
    return {s: Cards(due=due[s], difficult=hard[s]) for s in {*due, *hard}}


async def _likes(db: Any) -> frozenset[str]:
    """Learning styles from Settings; empty when all are on (then there is nothing to prefer)."""
    p = await db.select_one("learning_preferences", {
        "select": "reading_notes,practice_assessment,interactive_visual"}) or {}
    on = {name for name, column in (("reading", "reading_notes"), ("practice", "practice_assessment"),
                                    ("visual", "interactive_visual")) if p.get(column, True)}
    return frozenset() if len(on) == 3 else frozenset(on)


async def read(db: Any, context_id: str, *, focus: str | None = None, now: datetime | None = None) -> Signals:
    now = now or datetime.now(UTC)
    tz, tree, stored, mastery, cards, files, plans, hidden, likes = await asyncio.gather(
        zone(db), maps_repo.course_tree(db, context_id), maps_repo.prerequisites(db, context_id),
        read_mastery(db, context_id), _cards(db, context_id, now), _files(db, context_id, now),
        repo.plans(db, context_id), repo.handled(db, context_id), _likes(db))
    today = now.astimezone(tz).date()
    coming = [p for p in plans if date.fromisoformat(str(p["exam_date"])) >= today]
    exams: dict[str, date] = {}
    for p in coming:  # ordered by date: the first one is the next exam
        exams.setdefault(p["subject_id"], date.fromisoformat(str(p["exam_date"])))
    by_plan: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for t in await repo.tasks(db, [p["id"] for p in coming]):
        if not t.get("done_at"):
            by_plan[t["plan_id"]].append(t)
    todays = []
    for p in coming:
        days = [date.fromisoformat(str(t["day"])) for t in by_plan[p["id"]]]
        todays.append(PlanToday(plan_id=p["id"], title=p["title"], subject_id=p["subject_id"],
                                left=sum(1 for d in days if d == today), missed=sum(1 for d in days if d < today)))
    return Signals(today=today, topics=course_topics(tree, needed_by(tree, stored)), mastery=mastery, cards=cards,
                   subjects={s["id"]: s["name"] for s in tree}, files=files, exams=exams, plans=todays, focus=focus,
                   likes=likes, hidden=hidden)
