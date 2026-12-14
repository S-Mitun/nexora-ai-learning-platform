"""Reads for the Progress hub (RLS: the student's own rows only)."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.core.errors import AppError

logger = logging.getLogger("nexora.analytics")
PART = 100  # ids per request: longer lists do not fit into one address
QUESTION = "id,context_id,subject_id,topic_id,type,level,difficulty,options:data->options"
ANSWER = "id,question_id,response,score,correct,graded_at"


def _in(ids: Any) -> str:
    return f"in.({','.join(sorted(set(ids)))})"


async def by_ids(db: Any, table: str, select: str, column: str, ids: Any, **more: str) -> list[dict[str, Any]]:
    wanted = sorted(set(ids))
    parts = await asyncio.gather(*(db.select_all(table, {"select": select, column: _in(wanted[i:i + PART]), **more})
                                   for i in range(0, len(wanted), PART)))
    return [r for rows in parts for r in rows]


async def optional(db: Any, table: str, params: dict[str, str]) -> list[dict[str, Any]] | None:
    """Rows of a table that another stage adds (labs, exam plans); None while the table is not there."""
    try:
        return await db.select_all(table, params, cap=20_000)
    except AppError as exc:
        logger.info("%s not read: %s", table, exc.code)
        return None


async def course(db: Any, context_id: str, subject_id: str | None = None) -> list[dict[str, Any]]:
    """[{id, name, version_id, units, topics}] of the active syllabuses in syllabus order. Every topic has `status`
    (the student's own mark); a subject without a syllabus has version_id None."""
    where = {"select": "id,name,position", "context_id": f"eq.{context_id}", "archived_at": "is.null",
             "order": "position,name"}
    if subject_id:
        where["id"] = f"eq.{subject_id}"
    subjects = await db.select("subjects", where)
    if not subjects:
        return []
    versions = await db.select("syllabus_versions", {
        "select": "id,subject_id", "is_active": "is.true", "subject_id": _in(s["id"] for s in subjects)})
    version_of = {v["subject_id"]: v["id"] for v in versions}
    units, topics = await asyncio.gather(
        by_ids(db, "syllabus_units", "id,version_id,number,title,position", "version_id", version_of.values(),
               order="position,id"),
        by_ids(db, "syllabus_topics", "id,version_id,unit_id,parent_id,title,position,topic_progress(status)",
               "version_id", version_of.values(), order="position,id"))
    for t in topics:
        mark = t.pop("topic_progress", None)
        rows = mark if isinstance(mark, list) else [mark] if mark else []
        t["status"] = (rows[0].get("status") if rows else None) or "not_started"
    return [{"id": s["id"], "name": s["name"], "version_id": (v := version_of.get(s["id"])),
             "units": [u for u in units if v and u["version_id"] == v],
             "topics": [t for t in topics if v and t["version_id"] == v]} for s in subjects]


async def practice(db: Any, context_id: str, subject_id: str | None = None,
                   ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(questions of the course, the student's graded answers to them, oldest first)."""
    where = {"select": QUESTION, "context_id": f"eq.{context_id}"}
    if subject_id:
        where["subject_id"] = f"eq.{subject_id}"
    questions, answers = await asyncio.gather(
        db.select_all("practice_questions", where, cap=20_000),
        db.select_all("practice_answers", {"select": ANSWER, "graded_by": "neq.pending",
                                           "order": "graded_at.asc,id"}, cap=20_000))
    mine = {q["id"] for q in questions}
    return questions, [a for a in answers if a["question_id"] in mine]


async def cards(db: Any, context_id: str, subject_id: str | None = None) -> list[dict[str, Any]]:
    where = {"select": "id,subject_id,topic_id,state,step,stability,difficulty,due,last_review,reps,suspended",
             "context_id": f"eq.{context_id}"}
    if subject_id:
        where["subject_id"] = f"eq.{subject_id}"
    return await db.select_all("revision_cards", where, cap=20_000)


async def reviews(db: Any, since: str) -> list[dict[str, Any]]:
    return await db.select_all("revision_reviews", {
        "select": "id,card_id,rating,state_before,reviewed_at", "reviewed_at": f"gte.{since}",
        "order": "reviewed_at.asc,id"}, cap=20_000)


async def links(db: Any, topic_ids: list[str]) -> list[dict[str, Any]]:
    """Links between files and these topics that the student did not reject. Files in Trash do not count."""
    if not topic_ids:
        return []
    rows = await by_ids(db, "material_topic_mappings",
                        "id,topic_id,material_id,status,materials!material_topic_mappings_material_id_fkey(deleted_at)",
                        "topic_id", topic_ids, status="neq.rejected")
    return [r for r in rows if not (r.get("materials") or {}).get("deleted_at")]


async def labs(db: Any, context_id: str, since: str, subject_id: str | None = None) -> list[dict[str, Any]] | None:
    where = {"select": "id,subject_id,topic_id,kind,correct,created_at", "context_id": f"eq.{context_id}",
             "created_at": f"gte.{since}"}
    if subject_id:
        where["subject_id"] = f"eq.{subject_id}"
    return await optional(db, "lab_experiments", where)
